/// <reference types="node" />
/**
 * Test-only stand-in for expo-sqlite's async database API, backed by Node's
 * built-in SQLite (which, like expo-sqlite, ships with FTS5). Lets tests run
 * the real migrations and SQL instead of asserting on SQL strings.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

type Bind = string | number | null | boolean | Uint8Array | undefined;

function normalize(params: Bind[]): SQLInputValue[] {
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    return value;
  });
}

export class NodeSqliteDatabase {
  readonly raw: DatabaseSync;
  private transactionDepth = 0;

  constructor(path = ":memory:") {
    this.raw = new DatabaseSync(path);
  }

  async execAsync(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async runAsync(sql: string, ...params: Bind[]): Promise<{ changes: number; lastInsertRowId: number }> {
    const result = this.raw.prepare(sql).run(...normalize(params));
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  }

  async getAllAsync<T>(sql: string, ...params: Bind[]): Promise<T[]> {
    return this.raw.prepare(sql).all(...normalize(params)) as T[];
  }

  async getFirstAsync<T>(sql: string, ...params: Bind[]): Promise<T | null> {
    return (this.raw.prepare(sql).get(...normalize(params)) as T | undefined) ?? null;
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    // Like expo-sqlite, a nested BEGIN is an error; surfacing it here catches
    // code that would fail on device.
    if (this.transactionDepth > 0) throw new Error("cannot start a transaction within a transaction");
    this.transactionDepth += 1;
    this.raw.exec("BEGIN");
    try {
      await task();
      this.raw.exec("COMMIT");
    } catch (cause) {
      this.raw.exec("ROLLBACK");
      throw cause;
    } finally {
      this.transactionDepth -= 1;
    }
  }
}
