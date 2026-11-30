import "reflect-metadata";
import multipart from "@fastify/multipart";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: true, bodyLimit: 55 * 1024 * 1024 }),
    // Payment webhooks are verified against the exact bytes Dodo signed.
    { rawBody: true },
  );
  await app.register(multipart, {
    limits: { files: 1, fileSize: 55 * 1024 * 1024 },
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  // The desktop app is a browser origin (tauri://localhost). Default CORS only allows
  // GET/HEAD/POST, which silently blocked every PUT/PATCH/DELETE from it ("Load failed"),
  // e.g. deleting the cloud copy. Auth is a bearer token, not cookies.
  app.enableCors({ methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] });
  await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
}

void bootstrap();
