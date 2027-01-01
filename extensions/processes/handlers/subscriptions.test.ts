import { createEventBus, type EventBus } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";

import type { ProcessManager } from "../../../src/manager";
import type { ManagerEvent, ProcessInfo } from "../../../src/types";
import { CHANNELS } from "../../shared/protocol";
import { DEFAULT_CONFIG } from "../config/defaults";
import { registerLogSubscriptions } from "./subscriptions";

function makeInfo(overrides: Partial<ProcessInfo> = {}): ProcessInfo {
  return {
    id: "proc_1",
    name: "dev",
    pid: 123,
    command: "pnpm dev",
    cwd: "/repo",
    startTime: 1000,
    endTime: null,
    status: "running",
    exitCode: null,
    success: null,
    stdoutFile: "/tmp/stdout.log",
    stderrFile: "/tmp/stderr.log",
    endReason: null,
    signal: null,
    errorMessage: null,
    ...overrides,
  };
}

function createFakeManager() {
  const listeners: Array<(event: ManagerEvent) => void> = [];
  const manager = {
    get: vi.fn((id: string) => (id === "proc_1" ? makeInfo({ id }) : null)),
    getCombinedOutput: vi.fn(() => [{ type: "stdout", text: "initial" }]),
    onEvent(listener: (event: ManagerEvent) => void): () => void {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
  } as unknown as ProcessManager;
  const emit = (event: ManagerEvent): void => {
    for (const listener of listeners) listener(event);
  };

  return {
    manager,
    emit,
    emitOutput(...texts: string[]): void {
      emit({
        type: "process_output_changed",
        id: "proc_1",
        appendedText: stdoutLines(...texts),
      });
    },
    end(): void {
      const info = makeInfo({ status: "exited" });
      vi.mocked(manager.get).mockReturnValue(info);
      emit({ type: "process_ended", info });
    },
  };
}

function stdoutLines(...texts: string[]) {
  return texts.map((text) => ({ type: "stdout" as const, text }));
}

function subscribe(
  events: EventBus,
  options: { tailLines?: number } = {},
): unknown {
  const reply = vi.fn();
  events.emit(CHANNELS.LOGS_SUBSCRIBE, {
    subscriberId: "sub_1",
    processId: "proc_1",
    ...options,
    reply,
  });
  return reply.mock.calls[0][0].initialLines;
}

describe("registerLogSubscriptions", () => {
  it("subscribes and returns initial combined output", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const reply = vi.fn();

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      tailLines: 50,
      reply,
    });

    expect(fake.manager.getCombinedOutput).toHaveBeenCalledWith("proc_1", 50);
    expect(reply).toHaveBeenCalledWith({
      ok: true,
      initialLines: [{ type: "stdout", text: "initial" }],
    });
  });

  it("starts a view at the last line sent and continues with later lines", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const chunk = vi.fn();
    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.on(CHANNELS.LOGS_CHUNK, chunk);
    vi.mocked(fake.manager.getCombinedOutput).mockReturnValue(
      stdoutLines("one", "two", "three"),
    );

    fake.emitOutput("one", "two");
    const initialLines = subscribe(events);
    fake.emitOutput("three");

    expect(initialLines).toEqual(stdoutLines("one", "two"));
    expect(chunk).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ lines: stdoutLines("three") }),
    );
  });

  it("limits the initial lines to the requested tail", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);

    fake.emitOutput("one", "two", "three");

    expect(subscribe(events, { tailLines: 2 })).toEqual(
      stdoutLines("two", "three"),
    );
  });

  it("keeps no more sent lines than the configured history", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    registerLogSubscriptions(events, fake.manager, () => ({
      ...DEFAULT_CONFIG,
      output: { ...DEFAULT_CONFIG.output, maxOutputLines: 2 },
    }));

    fake.emitOutput("one");
    fake.emitOutput("two");
    fake.emitOutput("three");

    expect(subscribe(events)).toEqual(stdoutLines("two", "three"));
  });

  it("reads the log file once the process has ended, even after late output", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);

    fake.emitOutput("one");
    fake.end();
    fake.emitOutput("late");

    expect(subscribe(events)).toEqual(stdoutLines("initial"));
  });

  it("rejects unknown processes", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const reply = vi.fn();

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "missing",
      reply,
    });

    expect(reply).toHaveBeenCalledWith({
      ok: false,
      error: "Process not found",
    });
  });

  it("rejects unavailable process logs", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const reply = vi.fn();

    vi.mocked(fake.manager.getCombinedOutput).mockReturnValue(null);

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply,
    });

    expect(reply).toHaveBeenCalledWith({
      ok: false,
      error: "Process logs not found",
    });
  });

  it("emits chunks to matching subscribers only", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const chunk = vi.fn();
    const appendedText = [{ type: "stderr" as const, text: "line" }];

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.on(CHANNELS.LOGS_CHUNK, chunk);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });

    fake.emit({ type: "process_output_changed", id: "other", appendedText });
    fake.emit({ type: "process_output_changed", id: "proc_1", appendedText });

    expect(chunk).toHaveBeenCalledTimes(1);
    expect(chunk).toHaveBeenCalledWith({
      subscriberId: "sub_1",
      processId: "proc_1",
      lines: appendedText,
    });
  });

  it("prepends a visible marker when output lines were dropped", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const chunk = vi.fn();

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.on(CHANNELS.LOGS_CHUNK, chunk);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });

    fake.emit({
      type: "process_output_changed",
      id: "proc_1",
      appendedText: [{ type: "stdout", text: "latest" }],
      droppedLines: 4,
    });

    expect(chunk).toHaveBeenCalledWith({
      subscriberId: "sub_1",
      processId: "proc_1",
      lines: [
        { type: "stderr", text: "… 4 lines dropped (output too fast)" },
        { type: "stdout", text: "latest" },
      ],
    });
  });

  it("purges subscribers when processes end or disappear", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const chunk = vi.fn();
    const appendedText = [{ type: "stdout" as const, text: "line" }];

    registerLogSubscriptions(events, fake.manager, () => DEFAULT_CONFIG);
    events.on(CHANNELS.LOGS_CHUNK, chunk);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });
    fake.emit({ type: "process_ended", info: makeInfo({ id: "proc_1" }) });
    fake.emit({ type: "process_output_changed", id: "proc_1", appendedText });

    expect(chunk).not.toHaveBeenCalled();

    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });
    vi.mocked(fake.manager.get).mockReturnValue(null);
    fake.emit({ type: "processes_changed", reason: "cleared" });
    fake.emit({ type: "process_output_changed", id: "proc_1", appendedText });

    expect(chunk).not.toHaveBeenCalled();
  });

  it("unsubscribes and disposes subscriptions", () => {
    const events = createEventBus();
    const fake = createFakeManager();
    const chunk = vi.fn();
    const appendedText = [{ type: "stdout" as const, text: "line" }];

    const dispose = registerLogSubscriptions(
      events,
      fake.manager,
      () => DEFAULT_CONFIG,
    );
    events.on(CHANNELS.LOGS_CHUNK, chunk);
    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });
    events.emit(CHANNELS.LOGS_UNSUBSCRIBE, { subscriberId: "sub_1" });
    fake.emit({ type: "process_output_changed", id: "proc_1", appendedText });

    expect(chunk).not.toHaveBeenCalled();

    events.emit(CHANNELS.LOGS_SUBSCRIBE, {
      subscriberId: "sub_1",
      processId: "proc_1",
      reply: vi.fn(),
    });
    dispose();
    fake.emit({ type: "process_output_changed", id: "proc_1", appendedText });

    expect(chunk).not.toHaveBeenCalled();
  });
});
