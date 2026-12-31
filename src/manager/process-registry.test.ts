import { ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { ManagedProcessRecord } from "./internal-types";
import { ProcessRegistry } from "./process-registry";

function makeRecord(
  id: string,
  overrides: Partial<ManagedProcessRecord> = {},
): ManagedProcessRecord {
  return {
    id,
    name: id,
    pid: 1234,
    command: "echo hi",
    cwd: "/tmp",
    startTime: 0,
    endTime: null,
    status: "running",
    exitCode: null,
    success: null,
    stdoutFile: "/tmp/stdout.log",
    stderrFile: "/tmp/stderr.log",
    endReason: null,
    signal: null,
    errorMessage: null,
    combinedFile: "/tmp/combined.log",
    child: new ChildProcess(),
    stdin: null,
    stdinClosed: false,
    lastSignalSent: null,
    completionSequence: null,
    stdoutPendingLine: Buffer.alloc(0),
    stderrPendingLine: Buffer.alloc(0),
    stdoutLineOverflowed: false,
    stderrLineOverflowed: false,
    appendedLines: [],
    droppedLineCount: 0,
    ...overrides,
  };
}

describe("ProcessRegistry", () => {
  it("lists processes in insertion order independently of start times", () => {
    using registry = new ProcessRegistry();
    registry.add(makeRecord("proc_1", { startTime: 100 }));
    registry.add(makeRecord("proc_2", { startTime: 100 }));
    registry.add(makeRecord("proc_3", { startTime: 50 }));

    expect(registry.list().map((process) => process.id)).toEqual([
      "proc_1",
      "proc_2",
      "proc_3",
    ]);
  });

  it("reports whether any process is live", () => {
    using registry = new ProcessRegistry();
    expect(registry.hasAliveishProcesses()).toBe(false);

    registry.add(makeRecord("proc_1", { status: "exited" }));
    expect(registry.hasAliveishProcesses()).toBe(false);

    registry.add(makeRecord("proc_2", { status: "terminating" }));
    expect(registry.hasAliveishProcesses()).toBe(true);
  });

  it("iterates only live processes in insertion order", () => {
    using registry = new ProcessRegistry();
    registry.add(makeRecord("proc_1"));
    registry.add(makeRecord("proc_2", { status: "exited" }));
    registry.add(makeRecord("proc_3", { status: "terminating" }));

    const alive: string[] = [];
    registry.forEachAlive((id) => alive.push(id));

    expect(alive).toEqual(["proc_1", "proc_3"]);
  });
});
