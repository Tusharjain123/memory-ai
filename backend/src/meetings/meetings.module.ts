import { Module } from "@nestjs/common";
import { GoogleModule } from "../google/google.module.js";
import { PlanModule } from "../plan/plan.module.js";
import { PlanService } from "../plan/plan.service.js";
import { ProcessingModule } from "../processing/processing.module.js";
import { ProcessingQueueService } from "../processing/processing-queue.service.js";
import { ProcessingResultStore } from "../processing/processing-result.store.js";
import { UploadSessionService } from "../processing/upload-session.service.js";
import { AttendeeBotProvider, attendeeConfigFromEnv } from "./attendee-provider.js";
import { SimulatedBotProvider, type BotProvider } from "./bot-provider.js";
import { MeetingRecordingService, recordingConfig } from "./meeting-recording.service.js";
import { CalendarMeetingResolver, ProviderArtifactFetcher } from "./meeting-resolver.js";
import { RecordingController, RecordingWebhookController } from "./recording.controller.js";
import { RecordingSchedulerService } from "./recording-scheduler.service.js";
import { BOT_PROVIDER, RECORDING_STORE } from "./recording.tokens.js";
import type { RecordingStore } from "./recording.store.js";
import { SupabaseRecordingStore } from "./supabase-recording.store.js";

/** Picks the bot adapter. "off" disables bot dispatch without touching existing recordings. */
export function createBotProvider(env: NodeJS.ProcessEnv = process.env): BotProvider | null {
  const name = env.RECORDING_BOT_PROVIDER?.trim().toLowerCase() || "off";
  if (name === "off") return null;
  if (name === "simulated") {
    if (env.NODE_ENV === "production") throw new Error("RECORDING_BOT_PROVIDER=simulated is not allowed in production");
    return new SimulatedBotProvider();
  }
  if (name === "attendee") return new AttendeeBotProvider(attendeeConfigFromEnv(env));
  throw new Error(`Unknown RECORDING_BOT_PROVIDER "${name}" (use off, simulated or attendee)`);
}

@Module({
  imports: [ProcessingModule, GoogleModule, PlanModule],
  controllers: [RecordingController, RecordingWebhookController],
  providers: [
    CalendarMeetingResolver,
    ProviderArtifactFetcher,
    { provide: RECORDING_STORE, useClass: SupabaseRecordingStore },
    { provide: BOT_PROVIDER, useFactory: () => createBotProvider() },
    {
      provide: MeetingRecordingService,
      inject: [
        RECORDING_STORE,
        BOT_PROVIDER,
        ProcessingQueueService,
        ProcessingResultStore,
        CalendarMeetingResolver,
        ProviderArtifactFetcher,
        UploadSessionService,
        PlanService,
      ],
      useFactory: (
        store: RecordingStore,
        provider: BotProvider | null,
        processing: ProcessingQueueService,
        results: ProcessingResultStore,
        meetings: CalendarMeetingResolver,
        artifacts: ProviderArtifactFetcher,
        uploads: UploadSessionService,
        plans: PlanService,
      ) =>
        new MeetingRecordingService({
          store,
          provider,
          processing,
          results,
          meetings,
          artifacts,
          uploads,
          plans,
          config: recordingConfig(),
        }),
    },
    RecordingSchedulerService,
  ],
})
export class MeetingsModule {}
