import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("migration journal parity", () => {
  it("has a journal entry for every SQL migration and a file for every entry", () => {
    const dir = "server/db/migrations";
    const journal = JSON.parse(readFileSync(`${dir}/meta/_journal.json`, "utf8")) as {
      entries: Array<{ tag: string; when: number }>;
    };
    const files = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.replace(/\.sql$/, ""));
    const tags = journal.entries.map((entry) => entry.tag);
    expect(new Set(files)).toEqual(new Set(tags));
    expect(new Set(tags).size).toBe(tags.length);
    const times = journal.entries.map((entry: { when: number }) => entry.when);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const prefix of ["0037", "0040"]) {
      expect(readdirSync(`${dir}/meta`)).toContain(`${prefix}_snapshot.json`);
    }
  });
});
