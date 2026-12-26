import type { EventBus } from "@earendil-works/pi-coding-agent";
import {
  CHANNELS,
  type LogsChunkPayload,
  type LogsSubscribePayload,
  type LogsUnsubscribePayload,
} from "../shared/protocol";
export type ProcessLogLine = { type: "stdout" | "stderr"; text: string };

export interface LogsConnection {
  initialLines: ProcessLogLine[];
  onChunk: (callback: (lines: ProcessLogLine[]) => void) => () => void;
  unsubscribe: () => void;
}

type ChunkHandler = (chunk: LogsChunkPayload) => void;

// Cached tabs and the dock share one listener on the same event bus.
const dispatchers = new WeakMap<
  EventBus,
  { handlers: Map<string, ChunkHandler>; dispose: () => void }
>();

function listenForChunks(
  events: EventBus,
  subscriberId: string,
  handler: ChunkHandler,
): () => void {
  let dispatcher = dispatchers.get(events);
  if (!dispatcher) {
    const handlers = new Map<string, ChunkHandler>();
    const dispose = events.on(CHANNELS.LOGS_CHUNK, (raw) => {
      const chunk = raw as LogsChunkPayload;
      handlers.get(chunk.subscriberId)?.(chunk);
    });
    dispatcher = { handlers, dispose };
    dispatchers.set(events, dispatcher);
  }
  dispatcher.handlers.set(subscriberId, handler);
  return () => {
    dispatcher.handlers.delete(subscriberId);
    if (dispatcher.handlers.size === 0) {
      dispatchers.delete(events);
      dispatcher.dispose();
    }
  };
}

export function connectToProcessLogs(
  events: EventBus,
  processId: string,
  opts: { tailLines?: number } = {},
): LogsConnection | { ok: false; error: string } {
  const subscriberId = `processes-logs-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let initialLines: ProcessLogLine[] = [];
  let error: string | null = null;
  let replied = false;
  let disposed = false;
  const chunkCallbacks = new Set<(lines: ProcessLogLine[]) => void>();

  let disposeChunkListener: (() => void) | undefined;

  const payload: LogsSubscribePayload = {
    subscriberId,
    processId,
    tailLines: opts.tailLines,
    reply: (result) => {
      replied = true;
      if (result.ok) {
        initialLines = result.initialLines;
      } else {
        error = result.error;
      }
    },
  };

  events.emit(CHANNELS.LOGS_SUBSCRIBE, payload);

  if (!replied) {
    return {
      ok: false,
      error: "processes core extension did not reply to log subscription",
    };
  }
  if (error) {
    return { ok: false, error };
  }

  return {
    initialLines,
    onChunk: (callback) => {
      if (disposed) return () => {};
      disposeChunkListener ??= listenForChunks(
        events,
        subscriberId,
        (chunk) => {
          if (chunk.processId !== processId) return;
          for (const cb of chunkCallbacks) cb(chunk.lines);
        },
      );
      chunkCallbacks.add(callback);
      return () => chunkCallbacks.delete(callback);
    },
    unsubscribe: () => {
      if (disposed) return;
      disposed = true;
      chunkCallbacks.clear();
      disposeChunkListener?.();
      const unsubscribePayload: LogsUnsubscribePayload = { subscriberId };
      events.emit(CHANNELS.LOGS_UNSUBSCRIBE, unsubscribePayload);
    },
  };
}
