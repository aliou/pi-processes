// biome-ignore lint/plugin/@aliou/biome-plugins/pi-no-node-exec: the timeout test reads the real process table
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { assert, expect, vi } from "vitest";
import { ProcessManager } from "../manager";
import { test } from "./fixtures";
import { collectEvents, waitForEnd } from "./utils";

const escapeGroupBinary = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  ".cache",
  "e2e-fixtures",
  "escape-group",
);

test("reports one clean exit when a process handles SIGTERM", async ({
  cwd,
  addFile,
}) => {
  using manager = new ProcessManager();
  const events = collectEvents(manager);
  addFile(
    "clean-stop.sh",
    '#!/bin/sh\ntrap "exit 0" TERM\necho ready\nwhile true; do sleep 0.1; done\n',
  );
  const info = await manager.start("clean-stop", "sh ./clean-stop.sh", cwd);
  await vi.waitFor(() => {
    expect(manager.getOutput(info.id)?.stdout).toContain("ready");
  });

  const startedAt = Date.now();
  const result = await manager.kill(info.id);
  const elapsed = Date.now() - startedAt;

  expect(result).toEqual({
    ok: true,
    info: expect.objectContaining({
      status: "exited",
      success: true,
      exitCode: 0,
      endReason: "exit",
    }),
  });
  expect(
    events.filter(
      (event) => event.type === "process_ended" && event.info.id === info.id,
    ),
  ).toHaveLength(1);
  expect(elapsed).toBeLessThan(2000);
});

test("a process that exits after a stop timeout ends once and can be cleared", async ({
  cwd,
  addFile,
}) => {
  using manager = new ProcessManager();
  const events = collectEvents(manager);
  addFile(
    "slow-stop.sh",
    'trap "" TERM\necho ready\nwhile [ ! -f release ]; do sleep 0.05; done\n',
  );
  const info = await manager.start("slow-stop", "bash ./slow-stop.sh", cwd);
  await vi.waitFor(() => {
    expect(manager.getOutput(info.id)?.stdout).toContain("ready");
  });

  const result = await manager.kill(info.id, { timeoutMs: 200 });
  expect(result).toMatchObject({ ok: false, reason: "timeout" });

  addFile("release");
  const ended = await waitForEnd(manager, info.id);

  expect(ended).toMatchObject({
    status: "exited",
    success: true,
    exitCode: 0,
    endReason: "exit",
  });
  expect(events.filter((event) => event.type === "process_ended")).toHaveLength(
    1,
  );
  expect(manager.clearFinished()).toBe(1);
});

test("a process whose group outlives the first stop ends once", async ({
  cwd,
}) => {
  using manager = new ProcessManager();
  const events = collectEvents(manager);
  const info = await manager.start(
    "survivor",
    "(trap '' TERM; echo ready; exec sleep 60 >/dev/null 2>&1 </dev/null) & wait",
    cwd,
  );
  await vi.waitFor(() => {
    expect(manager.getOutput(info.id)?.stdout).toContain("ready");
  });

  const stopped = await manager.kill(info.id, { timeoutMs: 300 });
  expect(stopped).toMatchObject({ ok: false, reason: "timeout" });
  expect(events.some((event) => event.type === "process_ended")).toBe(false);

  const forced = await manager.kill(info.id, { signal: "SIGKILL" });
  expect(forced).toMatchObject({ ok: true, info: { status: "killed" } });
  expect(events.filter((event) => event.type === "process_ended")).toHaveLength(
    1,
  );
});

test("stop also ends a command that moved to its own process group", async ({
  cwd,
}) => {
  using manager = new ProcessManager();
  const seconds = `59.${process.pid}`;
  const running = () =>
    execFileSync("ps", ["-A", "-o", "command="], { encoding: "utf8" })
      .split("\n")
      .some((line) => line.trim() === `sleep ${seconds}`);
  const info = await manager.start(
    "timeout-wrapped",
    `timeout 60 sleep ${seconds}; echo done`,
    cwd,
  );
  await vi.waitFor(() => expect(running()).toBe(true));

  const result = await manager.kill(info.id);

  expect(result.ok).toBe(true);
  await vi.waitFor(() => expect(running()).toBe(false));
});

test.skipIf(!existsSync(escapeGroupBinary))(
  "stop also ends a command that escapes with its own process group",
  async ({ cwd }) => {
    using manager = new ProcessManager();
    copyFileSync(escapeGroupBinary, join(cwd, "escape-group"));

    const info = await manager.start("escape-group", "./escape-group", cwd);

    const readPid = (name: string) =>
      Number(readFileSync(join(cwd, name), "utf8").trim());
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    await vi.waitFor(
      () => {
        expect(existsSync(join(cwd, "escape-leader"))).toBe(true);
        expect(existsSync(join(cwd, "escape-child"))).toBe(true);
      },
      { timeout: 5000 },
    );
    const pids = [readPid("escape-leader"), readPid("escape-child")];
    expect(pids.every(alive)).toBe(true);

    const result = await manager.kill(info.id);

    expect(result.ok).toBe(true);
    await vi.waitFor(
      () => expect(pids.every((pid) => !alive(pid))).toBe(true),
      { timeout: 5000 },
    );
  },
);

test("kills a real running process and clears finished logs", async ({
  cwd,
  addScript,
}) => {
  using manager = new ProcessManager();
  const events = collectEvents(manager);
  addScript("wait-for-file.sh");

  const info = await manager.start(
    "kill-target",
    "./wait-for-file.sh never",
    cwd,
  );
  const files = manager.getLogFiles(info.id);
  assert(files, "log files should exist");

  const result = await manager.kill(info.id, {
    signal: "SIGKILL",
  });

  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.info.status).toBe("killed");
  }

  expect(events.some((event) => event.type === "process_ended")).toBe(true);
  expect(manager.clearFinished()).toBe(1);
  expect(manager.get(info.id)).toBeNull();
  expect(existsSync(files.stdoutFile)).toBe(false);
  expect(existsSync(files.stderrFile)).toBe(false);
  expect(existsSync(files.combinedFile)).toBe(false);
});
