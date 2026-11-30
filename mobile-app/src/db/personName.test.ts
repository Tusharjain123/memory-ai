/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { displayNameSql, displayPersonName } from "./personName";

describe("person display names", () => {
  it("hides the storage id of unnamed speakers", () => {
    expect(displayPersonName("Speaker 1 · ef246a00-9f6f-4f9d-889f-9688b1358334", 1)).toBe("Speaker 1");
    expect(displayPersonName("Speaker 1 · ef246a00", true)).toBe("Speaker 1");
  });

  it("leaves real names alone, even with the separator in them", () => {
    expect(displayPersonName("Priya Shah", 0)).toBe("Priya Shah");
    expect(displayPersonName("Ana · Design", 0)).toBe("Ana · Design");
    expect(displayPersonName(null, 1)).toBeNull();
  });

  it("applies the same rule in SQL", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE people (id TEXT, name TEXT, is_placeholder INTEGER)");
    db.exec(`INSERT INTO people VALUES
      ('a','Speaker 1 · ef246a00-9f6f-4f9d-889f-9688b1358334',1),
      ('b','Priya Shah',0),
      ('c','Ana · Design',0),
      ('d','Speaker 2',1)`);
    const rows = db.prepare(`SELECT id, ${displayNameSql("p")} name FROM people p ORDER BY id`).all() as Array<{ name: string }>;
    expect(rows.map((row) => row.name)).toEqual(["Speaker 1", "Priya Shah", "Ana · Design", "Speaker 2"]);
  });
});
