import type { EventBus } from "@earendil-works/pi-coding-agent";

import type { ProcessManager } from "../../../src/manager";
import { LIVE_STATUSES } from "../../../src/types";
import { buildDroppedOutputLine, trimToBudget } from "../../shared/line-buffer";
import {
  CHANNELS,
  type LogsChunkPayload,
  type LogsSubscribePayload,
  type LogsUnsubscribePayload,
} from "../../shared/protocol";
import type { ProcessProtocolConfig } from "../config";

interface LogSubscriber {
  subscriberId: string;
  processId: string;
}

export function registerLogSubscriptions(
  events: EventBus,
  manager: ProcessManager,
  getConfig: () => ProcessProtocolConfig,
): () => void {
  const subscribers = new Map<string, LogSubscriber>();
  const sentLines = new Map<string, LogsChunkPayload["lines"]>();

  const rememberSentLines = (
    processId: string,
    lines: LogsChunkPayload["lines"],
  ) => {
    const process = manager.get(processId);
    if (!process || !LIVE_STATUSES.has(process.status)) return;
    const { maxOutputLines, maxOutputBytes } = getConfig().output;
    const history = [...(sentLines.get(processId) ?? []), ...lines];
    sentLines.set(
      processId,
      trimToBudget(history, maxOutputLines, maxOutputBytes),
    );
  };

  const disposeSubscribe = events.on(CHANNELS.LOGS_SUBSCRIBE, (payload) => {
    const request = payload as LogsSubscribePayload;

    const processInfo = manager.get(request.processId);

    if (!processInfo) {
      request.reply({ ok: false, error: "Process not found" });
      return;
    }

    const tailLines = request.tailLines ?? 100;
    const initialLines =
      sentLines.get(request.processId)?.slice(-tailLines) ??
      manager.getCombinedOutput(request.processId, tailLines);

    if (!initialLines) {
      request.reply({ ok: false, error: "Process logs not found" });
      return;
    }

    subscribers.set(request.subscriberId, {
      subscriberId: request.subscriberId,
      processId: request.processId,
    });

    request.reply({ ok: true, initialLines });
  });

  const disposeUnsubscribe = events.on(CHANNELS.LOGS_UNSUBSCRIBE, (payload) => {
    const request = payload as LogsUnsubscribePayload;

    subscribers.delete(request.subscriberId);
  });

  const disposeManager = manager.onEvent((event) => {
    if (event.type === "process_ended") {
      removeSubscribersForProcess(subscribers, event.info.id);
      sentLines.delete(event.info.id);
      return;
    }

    if (event.type === "processes_changed") {
      removeStaleSubscribers(subscribers, manager);
      return;
    }

    if (event.type !== "process_output_changed") return;
    const lines = [
      ...(event.droppedLines
        ? [buildDroppedOutputLine(event.droppedLines)]
        : []),
      ...(event.appendedText ?? []),
    ];
    if (lines.length === 0) return;
    rememberSentLines(event.id, lines);

    for (const subscriber of subscribers.values()) {
      if (subscriber.processId !== event.id) continue;

      events.emit(CHANNELS.LOGS_CHUNK, {
        subscriberId: subscriber.subscriberId,
        processId: subscriber.processId,
        lines,
      });
    }
  });

  return () => {
    disposeSubscribe();
    disposeUnsubscribe();
    disposeManager();
    subscribers.clear();
    sentLines.clear();
  };
}

function removeSubscribersForProcess(
  subscribers: Map<string, LogSubscriber>,
  processId: string,
): void {
  for (const [subscriberId, subscriber] of subscribers.entries()) {
    if (subscriber.processId === processId) subscribers.delete(subscriberId);
  }
}

function removeStaleSubscribers(
  subscribers: Map<string, LogSubscriber>,
  manager: ProcessManager,
): void {
  for (const [subscriberId, subscriber] of subscribers.entries()) {
    if (!manager.get(subscriber.processId)) subscribers.delete(subscriberId);
  }
}
