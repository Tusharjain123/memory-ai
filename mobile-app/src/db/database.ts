import * as SQLite from "expo-sqlite";
import {
  DATABASE_NAME,
  MIGRATION_1,
  MIGRATION_2,
  MIGRATION_3,
  MIGRATION_4,
  MIGRATION_5,
  MIGRATION_6,
  MIGRATION_7,
  MIGRATION_8,
  MIGRATION_9,
  MIGRATION_10,
  MIGRATION_11,
  MIGRATION_12,
  MIGRATION_13,
  MIGRATION_14,
  MIGRATION_15,
  MIGRATION_16,
  MIGRATION_17,
  MIGRATION_18,
  MIGRATION_19,
  SCHEMA_VERSION,
} from "./schema";
import { APP_NAME } from "../config/brand";

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= initializeDatabase();
  return databasePromise;
}

/**
 * All callers share one connection, where BEGIN cannot nest. Background
 * knowledge indexing writes in transactions while the user may be saving or
 * reviewing, so transactions are queued instead of colliding.
 */
export function serializeTransactions<T extends Pick<SQLite.SQLiteDatabase, "withTransactionAsync">>(database: T): T {
  const original = database.withTransactionAsync.bind(database);
  let tail: Promise<unknown> = Promise.resolve();
  database.withTransactionAsync = (task: () => Promise<void>) => {
    const run = tail.then(() => original(task));
    tail = run.catch(() => undefined);
    return run;
  };
  return database;
}

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = serializeTransactions(await SQLite.openDatabaseAsync(DATABASE_NAME));
  const result = await database.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  let version = result?.user_version ?? 0;
  if (version < 1) {
    await database.execAsync(MIGRATION_1);
    await database.execAsync("PRAGMA user_version = 1");
    version = 1;
  }
  if (version < 2) {
    await database.execAsync(MIGRATION_2);
    await database.execAsync("PRAGMA user_version = 2");
    version = 2;
  }
  if (version < 3) {
    await database.execAsync(MIGRATION_3);
    await database.execAsync("PRAGMA user_version = 3");
    version = 3;
  }
  if (version < 4) {
    await database.execAsync(MIGRATION_4);
    await database.execAsync("PRAGMA user_version = 4");
    version = 4;
  }
  if (version < 5) {
    await database.execAsync(MIGRATION_5);
    await database.execAsync("PRAGMA user_version = 5");
    version = 5;
  }
  if (version < 6) {
    await database.execAsync(MIGRATION_6);
    await database.execAsync("PRAGMA user_version = 6");
    version = 6;
  }
  if (version < 7) {
    await database.execAsync(MIGRATION_7);
    await database.execAsync("PRAGMA user_version = 7");
    version = 7;
  }
  if (version < 8) {
    await database.execAsync(MIGRATION_8);
    await database.execAsync("PRAGMA user_version = 8");
    version = 8;
  }
  if (version < 9) {
    await database.execAsync(MIGRATION_9);
    await database.execAsync("PRAGMA user_version = 9");
    version = 9;
  }
  if (version < 10) {
    await database.execAsync(MIGRATION_10);
    await database.execAsync("PRAGMA user_version = 10");
    version = 10;
  }
  if (version < 11) {
    await database.execAsync(MIGRATION_11);
    await database.execAsync("PRAGMA user_version = 11");
    version = 11;
  }
  if (version < 12) {
    await runTableRebuildMigration(database, MIGRATION_12, 12);
    version = 12;
  }
  if (version < 13) {
    await database.execAsync(MIGRATION_13);
    await database.execAsync("PRAGMA user_version = 13");
    version = 13;
  }
  if (version < 14) {
    await database.execAsync(MIGRATION_14);
    await database.execAsync("PRAGMA user_version = 14");
    version = 14;
  }
  if (version < 15) {
    await database.execAsync(MIGRATION_15);
    await database.execAsync("PRAGMA user_version = 15");
    version = 15;
  }
  if (version < 16) {
    await database.execAsync(MIGRATION_16);
    await database.execAsync("PRAGMA user_version = 16");
    version = 16;
  }
  if (version < 17) {
    await database.execAsync(MIGRATION_17);
    await database.execAsync("PRAGMA user_version = 17");
    version = 17;
  }
  if (version < 18) {
    await database.execAsync(MIGRATION_18);
    await database.execAsync("PRAGMA user_version = 18");
    version = 18;
  }
  if (version < 19) {
    await database.execAsync(MIGRATION_19);
    await database.execAsync("PRAGMA user_version = 19");
    version = 19;
  }
  if (version > SCHEMA_VERSION) {
    throw new Error(`This database was created by a newer version of ${APP_NAME}`);
  }
  return database;
}

/**
 * Runs a migration that drops/recreates a referenced table. Foreign keys must
 * be OFF (a DROP would otherwise cascade-delete child rows), and the PRAGMA is
 * ignored inside a transaction, so it is toggled outside one. The version bump
 * is inside the transaction so a crash leaves the old schema untouched.
 */
async function runTableRebuildMigration(
  database: SQLite.SQLiteDatabase,
  sql: string,
  targetVersion: number,
): Promise<void> {
  const foreignKeys = await database.getFirstAsync<{ foreign_keys: number }>("PRAGMA foreign_keys");
  await database.execAsync("PRAGMA foreign_keys = OFF");
  try {
    await database.execAsync("BEGIN");
    try {
      await database.execAsync(sql);
      await database.execAsync(`PRAGMA user_version = ${targetVersion}`);
      await database.execAsync("COMMIT");
    } catch (cause) {
      await database.execAsync("ROLLBACK").catch(() => undefined);
      throw cause;
    }
  } finally {
    if (foreignKeys?.foreign_keys) await database.execAsync("PRAGMA foreign_keys = ON");
  }
}
