import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";

import { assert, expect } from "vitest";
import { ProcessManager } from "../manager";
import type { ManagerEvent } from "../types";
import { test } from "./fixtures";
import { collectEvents, waitForEnd } from "./utils";

test("runs a real process and records logs, events, and output", async ({
  cwd,
  addScript,
}) => {
  using manager = new ProcessManager();
  const events = collectEvents(manager);
  addScript("emit-output.sh");

  const info = await manager.start("real-output", "./emit-output.sh", cwd);

  const ended = await waitForEnd(manager, info.id);

  expect(ended).toEqual(
    expect.objectContaining({
      id: info.id,
      status: "exited",
      exitCode: 0,
      success: true,
    }),
  );

  expect(manager.list().map((processInfo) => processInfo.id)).toEqual([
    info.id,
  ]);

  const output = manager.getOutput(info.id, 2);
  assert(output, "output should exist");
  expect(output).toEqual(
    expect.objectContaining({
      stdout: ["unrelated healthcheck ok", "tail"],
      stderr: ["TypeError: broken fixture"],
      status: "exited",
    }),
  );

  const fullOutput = manager.getFullOutput(info.id);
  assert(fullOutput, "full output should exist");
  expect(fullOutput.stdout).toBe(
    "booting fixture service\nserver ready on http://localhost:3000\ncache warmup complete\njob completed\nunrelated healthcheck ok\ntail",
  );
  expect(fullOutput.stderr).toBe("TypeError: broken fixture\n");

  const combined = manager.getCombinedOutput(info.id, 10);
  assert(combined, "combined output should exist");
  expect(combined).toEqual(
    expect.arrayContaining([
      { type: "stdout", text: "server ready on http://localhost:3000" },
      { type: "stdout", text: "job completed" },
      { type: "stdout", text: "tail" },
      { type: "stderr", text: "TypeError: broken fixture" },
    ]),
  );

  const files = manager.getLogFiles(info.id);
  assert(files, "log files should exist");
  expect(existsSync(files.stdoutFile)).toBe(true);
  expect(existsSync(files.stderrFile)).toBe(true);
  expect(existsSync(files.combinedFile)).toBe(true);

  const sizes = manager.getFileSize(info.id);
  assert(sizes, "file sizes should exist");
  expect(sizes.stdout).toBeGreaterThan(0);
  expect(sizes.stderr).toBeGreaterThan(0);

  const outputEvents = events.filter(
    (
      event,
    ): event is Extract<ManagerEvent, { type: "process_output_changed" }> =>
      event.type === "process_output_changed",
  );
  expect(outputEvents.length).toBeGreaterThan(0);
  expect(outputEvents.flatMap((event) => event.appendedText ?? [])).toEqual(
    expect.arrayContaining([
      { type: "stdout", text: "server ready on http://localhost:3000" },
      { type: "stdout", text: "job completed" },
      { type: "stdout", text: "tail" },
      { type: "stderr", text: "TypeError: broken fixture" },
    ]),
  );

  expect(events.some((event) => event.type === "process_started")).toBe(true);
  expect(events.some((event) => event.type === "process_ended")).toBe(true);
});

test("keeps the event loop responsive during high-volume stderr", async ({
  cwd,
  addScript,
}) => {
  using manager = new ProcessManager();
  addScript("stderr-flood.mjs");
  const delays: number[] = [];
  let previous = performance.now();
  const heartbeat = setInterval(() => {
    const now = performance.now();
    delays.push(now - previous - 10);
    previous = now;
  }, 10);

  try {
    const info = await manager.start(
      "stderr-flood",
      "node ./stderr-flood.mjs",
      cwd,
    );
    await waitForEnd(manager, info.id);
    const output = manager.getFullOutput(info.id);
    assert(output, "full output should exist when the process ends");
    expect(output.stderr).toBe("error one\nerror two\n".repeat(160 * 4096));
  } finally {
    clearInterval(heartbeat);
  }

  delays.sort((left, right) => left - right);
  expect(delays.length).toBeGreaterThan(20);
  expect(delays[Math.floor(delays.length * 0.95)]).toBeLessThan(50);
});
