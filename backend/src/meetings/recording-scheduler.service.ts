import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { MeetingRecordingService, recordingConfig } from "./meeting-recording.service.js";

/**
 * Durable scheduling: intent lives in the sessions table, so this loop only
 * has to notice due work. Leases and compare-and-set updates keep several
 * backend instances (or a restart mid-dispatch) from sending duplicate bots.
 */
@Injectable()
export class RecordingSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecordingSchedulerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(@Inject(MeetingRecordingService) private readonly recordings: MeetingRecordingService) {}

  onModuleInit(): void {
    const config = recordingConfig();
    if (!config.botEnabled && !config.desktopEnabled) return;
    const interval = Number(process.env.RECORDING_SCHEDULER_INTERVAL_MS) || 15_000;
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    void this.tick();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const config = recordingConfig();
      if (config.botEnabled) await this.recordings.dispatchDue();
      if (config.botEnabled) await this.recordings.reconcileBots();
      await this.recordings.recoverProcessing();
      if (config.desktopEnabled) await this.recordings.superviseDesktop();
      await this.recordings.purgeAcknowledged();
    } catch (error) {
      this.logger.warn(`Recording scheduler pass failed: ${error instanceof Error ? error.message : error}`);
    } finally {
      this.running = false;
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
