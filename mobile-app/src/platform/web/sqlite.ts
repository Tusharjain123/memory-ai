/**
 * Web build of expo-sqlite's async API, backed by a SQLite file the desktop
 * shell owns (only the subset this app uses).
 */
import { desktopInvoke } from "../desktop";

type Bind = string | number | boolean | null;
type RunResult = { lastInsertRowId: number; changes: number };

function binds(params: unknown[]): Bind[] {
  const flat = params.length === 1 && Array.isArray(params[0]) ? (params[0] as unknown[]) : params;
  return flat.map((value) => {
    if (value === undefined) return null;
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    throw new Error(`Unsupported SQLite value: ${typeof value}`);
  });
}

export class SQLiteDatabase {
  constructor(readonly databaseName: string) {}

  execAsync(source: string): Promise<void> {
    return desktopInvoke("db_exec", { sql: source });
  }

  runAsync(source: string, ...params: unknown[]): Promise<RunResult> {
    return desktopInvoke<RunResult>("db_run", { sql: source, params: binds(params) });
  }

  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    return desktopInvoke<T[]>("db_all", { sql: source, params: binds(params) });
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const rows = await desktopInvoke<T[]>("db_all", { sql: source, params: binds(params), limit: 1 });
    return rows[0] ?? null;
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await this.execAsync("BEGIN");
    try {
      await task();
      await this.execAsync("COMMIT");
    } catch (cause) {
      await this.execAsync("ROLLBACK").catch(() => undefined);
      throw cause;
    }
  }
}

export async function openDatabaseAsync(databaseName: string): Promise<SQLiteDatabase> {
  await desktopInvoke("db_open", { name: databaseName });
  return new SQLiteDatabase(databaseName);
}
