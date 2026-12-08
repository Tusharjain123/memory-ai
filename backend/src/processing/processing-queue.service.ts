import {
  ForbiddenException,
  Injectable,
  Logger,
  BadRequestException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { ProcessingJobState, ProcessingPreview } from "../contracts";
import { PushNotifier } from "../notifications/push-notifier.service.js";
import { Job, Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { stat } from "node:fs/promises";
import { hostname } from "node:os";
import { audioHoldMicros, durationFromBytes, transcriptHoldMicros } from "../billing/estimate.js";
import { UsageMeter, usageCostMicros, withUsageMeter } from "../billing/usage-meter.js";
import { billingEnabled, WalletService } from "../wallet/wallet.service.js";
import { roundUpToToken } from "../wallet/money.js";
import { DeepgramService, type DeepgramResult } from "./deepgram.service.js";
import { OllamaService } from "./ollama.service.js";
import { TempAudioService } from "./temp-audio.service.js";
import { ProcessingResultStore } from "./processing-result.store.js";
import { createProcessingJobId } from "./job-capability.js";
import { signResumeReceipt, verifyResumeReceipt } from "./resume-receipt.js";
import { describeErrorCause } from "./fetch-with-timeout.js";
import { speakerLabel } from "./speaker-label.js";
import { nameSpeakers, type SpeakerTurn } from "./speaker-timeline.js";

/** Who pays for a job and how much was reserved up front. */
export type JobBilling = { userId: string; holdMicros: number };

/** Fields shared by every job kind. */
type JobCommon = {
  billing?: JobBilling;
  /**
   * Set when the job failed after its transcript was ready: the exact JSON
   * the app is handed (and later sends back) to retry without speech-to-text.
   */
  failedTranscript?: { json: string; carriedMicros: number };
  /**
   * How long the finished result is kept for pickup. Meeting recordings use a
   * longer window because nobody may be watching when they finish.
   */
  resultTtlMs?: number;
};

type AudioProcessingJob = JobCommon & {
  kind?: "audio";
  audioPath: string;
  directory: string;
  mimetype: string;
  keyterms?: string[];
  durationMs?: number;
  /** Calendar attendees for the recording, used as speaker hints. */
  attendees?: string[];
  /** Who spoke when (meeting bot captions), used to name diarized speakers. */
  speakerTurns?: SpeakerTurn[];
  preview?: ProcessingPreview;
};

/** Already-transcribed text (e.g. a Google Meet transcript); skips Deepgram. */
type TranscriptProcessingJob = JobCommon & {
  kind: "transcript";
  /** Shown in the wallet history next to the charge. */
  title?: string;
  transcript: DeepgramResult;
  preview?: ProcessingPreview;
  /**
   * Speech-to-text already done by the failed job this one resumes. It was
   * never charged there (failed jobs release their hold), so it is held and
   * settled here, and only when the memory is delivered.
   */
  carriedMicros?: number;
};

export type ProcessingJob = AudioProcessingJob | TranscriptProcessingJob;

const PREVIEW_TRANSCRIPT_CHARS = 1_500;

export function transcriptPreview(
  utterances: Array<{ speaker: number; text: string }>,
  rawTranscript: string,
  speakerNames?: readonly string[],
): string {
  const text = utterances.length
    ? utterances.map((item) => `${speakerLabel(item.speaker, speakerNames)}: ${item.text.trim()}`).join("\n")
    : rawTranscript.trim();
  return text.length > PREVIEW_TRANSCRIPT_CHARS
    ? `${text.slice(0, PREVIEW_TRANSCRIPT_CHARS).trimEnd()}…`
    : text;
}

export type ProcessingJobStored = {
  stored: true;
};

export const RESULT_TTL_MS = 4 * 60 * 60_000;

/** What the app sends back to retry from a kept transcript. */
export type ResumeRequest = { transcript: string; carriedMicros: number; receipt: string };
const SWEEP_INTERVAL_MS = 5 * 60_000;

export function processingQueueName(
  scope = process.env.PROCESSING_QUEUE_SCOPE?.trim() || hostname(),
): string {
  const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `conversation-processing-${safeScope}`;
}

@Injectable()
export class ProcessingQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProcessingQueueService.name);
  private connection?: Redis;
  private queue?: Queue<ProcessingJob, ProcessingJobStored>;
  private worker?: Worker<ProcessingJob, ProcessingJobStored>;
  private sweepTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly deepgram: DeepgramService,
    private readonly ollama: OllamaService,
    private readonly tempAudio: TempAudioService,
    private readonly results: ProcessingResultStore,
    private readonly wallet: WalletService,
    @Optional() private readonly notifier?: PushNotifier,
  ) {}

  onModuleInit(): void {
    const connection = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    this.connection = connection;
    const queueName = processingQueueName();
    this.queue = new Queue(queueName, { connection });
    this.worker = new Worker<ProcessingJob, ProcessingJobStored>(
      queueName,
      (job: Job<ProcessingJob, ProcessingJobStored>) => this.runJob(job),
      {
        connection,
        concurrency: Number(process.env.PROCESSING_CONCURRENCY ?? 2),
      },
    );
    this.worker.on("failed", (job, error) => {
      // Covers stalled/crashed jobs too; same idempotency key as runJob's release, so never doubled.
      if (job) void this.releaseHold(job);
      const cause = describeErrorCause(error);
      this.logger.error(
        `Processing job ${job?.id ?? "unknown"} failed: ${error.message}${
          cause ? ` (${cause})` : ""
        }`,
      );
    });
    this.runResultSweep();
    this.sweepTimer = setInterval(() => {
      this.runResultSweep();
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  /** Worker body; public for tests. Meters provider usage and settles the hold. */
  async runJob(job: Job<ProcessingJob, ProcessingJobStored>): Promise<ProcessingJobStored> {
    const meter = new UsageMeter();
    const ready: { transcript?: DeepgramResult } = {};
    let stored: ProcessingJobStored;
    try {
      stored = await withUsageMeter(meter, () => this.process(job, ready));
    } catch (error) {
      await this.releaseHold(job);
      // Recorded before the job is marked failed, so the app's next poll gets it.
      if (ready.transcript) await this.keepFailedTranscript(job, ready.transcript, meter);
      throw error;
    }
    await this.settleHold(job, meter);
    return stored;
  }

  /** Best effort: without it the app simply uploads the audio again. */
  private async keepFailedTranscript(
    job: Job<ProcessingJob, ProcessingJobStored>,
    transcript: DeepgramResult,
    meter: UsageMeter,
  ): Promise<void> {
    if (!job.data.billing) return;
    const carried = job.data.kind === "transcript" ? job.data.carriedMicros ?? 0 : 0;
    // Only the speech-to-text this job did; failed LLM calls stay free, as before.
    const audioMicros = usageCostMicros({ ...meter.usage, llmPromptTokens: 0, llmOutputTokens: 0, embedTokens: 0 });
    try {
      await job.updateData({
        ...job.data,
        failedTranscript: { json: JSON.stringify(transcript), carriedMicros: carried + audioMicros },
      });
    } catch (error) {
      this.logger.warn(`Could not keep the transcript of failed job ${job.id}: ${error instanceof Error ? error.message : error}`);
    }
  }

  /**
   * Re-run understanding on a transcript the app kept from a failed job,
   * instead of uploading and transcribing the audio again. The receipt
   * proves the server produced this exact text and cost for this user.
   */
  async resumeFromTranscript(request: ResumeRequest, userId: string): Promise<string> {
    if (!verifyResumeReceipt(userId, request.carriedMicros, request.transcript, request.receipt)) {
      throw new BadRequestException("This saved transcript can't be used. Upload the recording again.");
    }
    let transcript: DeepgramResult;
    try {
      transcript = JSON.parse(request.transcript) as DeepgramResult;
    } catch {
      throw new BadRequestException("This saved transcript can't be used. Upload the recording again.");
    }
    return this.enqueue(
      { kind: "transcript", transcript, carriedMicros: request.carriedMicros },
      { userId },
    );
  }

  private async settleHold(job: Job<ProcessingJob, ProcessingJobStored>, meter: UsageMeter): Promise<void> {
    const billing = job.data.billing;
    if (!billing) return;
    // Whole tokens, rounded up: at most 1 token above the metered cost.
    const carried = job.data.kind === "transcript" ? job.data.carriedMicros ?? 0 : 0;
    const actualMicros = roundUpToToken(meter.costMicros() + carried);
    try {
      const { chargedMicros } = await this.wallet.settle({
        userId: billing.userId,
        jobId: String(job.id),
        holdMicros: billing.holdMicros,
        actualMicros,
        metadata: {
          kind: job.data.kind ?? "audio",
          title: job.data.preview?.title ?? (job.data.kind === "transcript" ? job.data.title : undefined),
          usage: meter.usage,
          ...(carried ? { carriedMicros: carried } : {}),
        },
      });
      this.logger.log(`Job ${job.id} charged ${chargedMicros} micros (held ${billing.holdMicros})`);
    } catch (error) {
      // The memory is already delivered; a failed settlement leaves the (larger) hold in place.
      this.logger.error(`Could not settle charge for job ${job.id}: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async releaseHold(job: Job<ProcessingJob, ProcessingJobStored>): Promise<void> {
    const billing = job.data.billing;
    if (!billing) return;
    await this.wallet
      .release(billing.userId, String(job.id), billing.holdMicros, { reason: "processing_failed" })
      .catch((error: unknown) => {
        this.logger.error(`Could not release hold for job ${job.id}: ${error instanceof Error ? error.message : error}`);
      });
  }

  private async process(
    job: Job<ProcessingJob, ProcessingJobStored>,
    ready: { transcript?: DeepgramResult },
  ): Promise<ProcessingJobStored> {
    const data = job.data;
    if (data.kind === "transcript") {
      ready.transcript = data.transcript;
      return this.understandAndStore(job, data.transcript);
    }
    try {
      await job.updateProgress(15);
      const attendees = data.attendees ?? [];
      const diarized = await this.deepgram.transcribe(
        data.audioPath,
        data.mimetype,
        {
          keyterms: [...(data.keyterms ?? []), ...attendees],
          ...(data.durationMs && data.durationMs > 0
            ? { durationSec: data.durationMs / 1000 }
            : {}),
          onPrepProgress: async (percent) => {
            await job.updateProgress(percent);
          },
          onProgress: async (completed, total) => {
            await job.updateProgress(25 + Math.round((completed / total) * 45));
          },
        },
      );
      const named = data.speakerTurns?.length ? nameSpeakers(diarized, data.speakerTurns) : diarized;
      const transcript = attendees.length ? { ...named, speakerHints: attendees } : named;
      ready.transcript = transcript;
      return await this.understandAndStore(job, transcript);
    } finally {
      await this.tempAudio.remove(data.directory);
    }
  }

  private async understandAndStore(
    job: Job<ProcessingJob, ProcessingJobStored>,
    transcript: DeepgramResult,
  ): Promise<ProcessingJobStored> {
    // Transcript is ready: let the app show it while the LLM passes run.
    let preview: ProcessingPreview = {
      transcript: transcriptPreview(
        transcript.utterances,
        transcript.rawTranscript,
        transcript.speakerNames,
      ),
    };
    await job.updateData({ ...job.data, preview });
    await job.updateProgress(70);
    let stagesDone = 0;
    const result = await this.ollama.assemble(transcript, {
      onStage: async (event) => {
        stagesDone += 1;
        if (event.stage === "insights") {
          preview = { ...preview, title: event.title, summary: event.summary };
          await job.updateData({ ...job.data, preview });
        }
        await job.updateProgress(70 + stagesDone * 12);
      },
    });
    await job.updateProgress(96);
    await this.results.save(String(job.id), result, job.data.resultTtlMs ?? RESULT_TTL_MS);
    await job.updateProgress(100);
    // "Memory ready" push to the owner's phones; best effort, never blocks or fails the job.
    const owner = job.data.billing?.userId;
    if (owner && this.notifier) {
      void this.notifier.memoryReady(owner, {
        jobId: String(job.id),
        title: result.title,
        reviewCount: (result.commitments?.length ?? 0) + (result.memoryCandidates?.length ?? 0),
      });
    }
    return { stored: true };
  }

  async sweepExpiredResults(): Promise<void> {
    const jobs = this.queue
      ? Promise.all([
          this.queue.clean(RESULT_TTL_MS, 1_000, "completed"),
          this.queue.clean(RESULT_TTL_MS, 1_000, "failed"),
        ])
      : Promise.resolve();
    await Promise.all([jobs, this.results.sweepExpired()]);
  }

  private runResultSweep(): void {
    void this.sweepExpiredResults().catch((error: unknown) => {
      this.logger.warn(
        `Temporary result cleanup failed: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    });
  }

  /**
   * Queue AI work. With a payer, the estimated cost is reserved first (402 when
   * the wallet can't cover it) and settled to the metered cost when the job ends.
   */
  async enqueue(
    data: ProcessingJob,
    payer?: { userId: string },
    options: { jobId?: string } = {},
  ): Promise<string> {
    if (!this.queue) throw new ServiceUnavailableException("Processing queue is unavailable");
    // A caller-chosen id makes retries of the same work idempotent: BullMQ
    // ignores a second add with the same id and wallet holds are keyed by it.
    const jobId = options.jobId ?? createProcessingJobId();
    if (options.jobId) {
      const existing = await this.queue.getJob(jobId);
      if (existing) {
        if (data.kind !== "transcript") await this.tempAudio.remove(data.directory);
        return String(existing.id);
      }
    }
    let billing: JobBilling | undefined;
    try {
      if (payer && billingEnabled()) {
        const holdMicros = await this.estimateHold(data);
        await this.wallet.hold(payer.userId, jobId, holdMicros, { kind: data.kind ?? "audio" });
        billing = { userId: payer.userId, holdMicros };
      }
    } catch (error) {
      if (data.kind !== "transcript") await this.tempAudio.remove(data.directory);
      throw error;
    }
    try {
      const job = await this.queue.add("process", { ...data, ...(billing ? { billing } : {}) }, {
        jobId,
        attempts: 1,
        removeOnComplete: { age: RESULT_TTL_MS / 1_000, count: 100 },
        removeOnFail: { age: RESULT_TTL_MS / 1_000, count: 100 },
      });
      return String(job.id);
    } catch (error) {
      if (billing) await this.wallet.release(billing.userId, jobId, billing.holdMicros).catch(() => undefined);
      if (data.kind !== "transcript") await this.tempAudio.remove(data.directory);
      throw error;
    }
  }

  private async estimateHold(data: ProcessingJob): Promise<number> {
    if (data.kind === "transcript") {
      return transcriptHoldMicros(data.transcript.rawTranscript.length) + roundUpToToken(data.carriedMicros ?? 0);
    }
    let durationSec = data.durationMs && data.durationMs > 0 ? data.durationMs / 1000 : 0;
    if (!durationSec) {
      const size = await stat(data.audioPath).then((info) => info.size).catch(() => 0);
      durationSec = durationFromBytes(size);
    }
    return audioHoldMicros(durationSec);
  }

  /** Throws 403 when a signed-in caller polls someone else's job. */
  async assertOwner(jobId: string, userId: string): Promise<void> {
    const job = await this.queue?.getJob(jobId);
    const owner = job?.data.billing?.userId;
    if (owner && owner !== userId) throw new ForbiddenException("This processing job belongs to another account");
  }

  async state(jobId: string): Promise<ProcessingJobState> {
    if (!this.queue) throw new ServiceUnavailableException("Processing queue is unavailable");
    const job = await this.queue.getJob(jobId);
    if (!job) return { status: "failed", jobId, error: "Processing job expired or was not found" };
    const state = await job.getState();
    if (state === "completed") {
      const result = await this.results.take(jobId);
      await job.remove();
      if (!result) {
        return { status: "failed", jobId, error: "Processing job expired or was not found" };
      }
      return { status: "complete", jobId, result };
    }
    if (state === "failed") {
      const error = job.failedReason || "Processing failed";
      const resume = this.resumeFor(job);
      // A job with a kept transcript stays until its normal cleanup, so a
      // poll response lost on a bad connection can be fetched again.
      if (!resume) await job.remove();
      return resume ? { status: "failed", jobId, error, resume } : { status: "failed", jobId, error };
    }
    if (state === "active") {
      const progress = typeof job.progress === "number" ? job.progress : 0;
      return job.data.preview
        ? { status: "processing", jobId, progress, preview: job.data.preview }
        : { status: "processing", jobId, progress };
    }
    return { status: "queued", jobId };
  }

  /** The kept transcript and its signed receipt, for the job's owner. */
  private resumeFor(job: Job<ProcessingJob, ProcessingJobStored>): ResumeRequest | null {
    const kept = job.data.failedTranscript;
    const userId = job.data.billing?.userId;
    if (!kept || !userId) return null;
    const receipt = signResumeReceipt(userId, kept.carriedMicros, kept.json);
    return receipt ? { transcript: kept.json, carriedMicros: kept.carriedMicros, receipt } : null;
  }

  /**
   * Read-only job state for callers that acknowledge delivery separately
   * (meeting recordings). Unlike state(), it never deletes the result.
   */
  async peekState(jobId: string): Promise<ProcessingJobState> {
    if (!this.queue) throw new ServiceUnavailableException("Processing queue is unavailable");
    const job = await this.queue.getJob(jobId);
    const state = job ? await job.getState() : "missing";
    if (state === "completed" || state === "missing") {
      // Completed jobs are cleaned from Redis before their stored result expires.
      const result = await this.results.peek(jobId);
      if (result) return { status: "complete", jobId, result };
      return { status: "failed", jobId, error: "Processing job expired or was not found" };
    }
    if (state === "failed") {
      return { status: "failed", jobId, error: job?.failedReason || "Processing failed" };
    }
    if (state === "active" && job) {
      const progress = typeof job.progress === "number" ? job.progress : 0;
      return job.data.preview
        ? { status: "processing", jobId, progress, preview: job.data.preview }
        : { status: "processing", jobId, progress };
    }
    return { status: "queued", jobId };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    await this.worker?.close();
    await this.queue?.close();
    await this.connection?.quit();
  }
}
