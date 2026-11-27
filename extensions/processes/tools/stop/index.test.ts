import { describe, expect, it, vi } from "vitest";

import type { ProcessManager } from "../../../../src/manager";
import type { ProcessInfo } from "../../../../src/types";
import { createNotificationRegistry } from "../../notifications/registry";
import { executeStop } from ".";

const processInfo: ProcessInfo = {
  id: "proc_1",
  name: "dev",
  pid: 123,
  command: "pnpm dev",
  cwd: "/repo",
  startTime: 1000,
  endTime: 2000,
  status: "killed",
  exitCode: null,
  success: false,
  stdoutFile: "/tmp/stdout.log",
  stderrFile: "/tmp/stderr.log",
  endReason: "signal",
  signal: null,
  errorMessage: null,
};

describe("executeStop", () => {
  it("returns the kill result", async () => {
    const kill = vi.fn(async () => ({ ok: true as const, info: processInfo }));
    const manager = { kill } as unknown as ProcessManager;
    const registry = createNotificationRegistry();

    const result = await executeStop(
      { action: "stop", id: "proc_1" },
      manager,
      registry,
    );

    expect(result).toEqual({
      action: "stop",
      result: { ok: true, info: processInfo },
    });
  });

  it("throws when id is missing", async () => {
    const manager = { kill: vi.fn() } as unknown as ProcessManager;
    const registry = createNotificationRegistry();

    await expect(
      executeStop({ action: "stop" }, manager, registry),
    ).rejects.toThrow(/requires id/);
  });
});
