import { describe, expect, it } from "vitest";
import { parseProcessTable } from "./process-table";

describe("parseProcessTable", () => {
  it("parses normal rows into objects", () => {
    expect(parseProcessTable("1 0 1\n42 1 40\n")).toEqual([
      { pid: 1, ppid: 0, pgid: 1 },
      { pid: 42, ppid: 1, pgid: 40 },
    ]);
  });

  it("tolerates extra whitespace and padding", () => {
    expect(parseProcessTable("   7    2    5   \n\t9 4 6\t")).toEqual([
      { pid: 7, ppid: 2, pgid: 5 },
      { pid: 9, ppid: 4, pgid: 6 },
    ]);
  });

  it("skips rows with a wrong field count", () => {
    expect(parseProcessTable("1 0\n1 2 3 4\n1 2 3\n")).toEqual([
      { pid: 1, ppid: 2, pgid: 3 },
    ]);
  });

  it("skips rows with non-numeric fields", () => {
    expect(parseProcessTable("a b c\n1 2 x\n1 -2 3\nTIME COMMAND\n")).toEqual(
      [],
    );
  });

  it("returns [] for empty and whitespace-only output", () => {
    expect(parseProcessTable("")).toEqual([]);
    expect(parseProcessTable("  \n \n")).toEqual([]);
  });
});
