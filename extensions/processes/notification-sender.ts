import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
  MESSAGE_TYPE_PROCESS_NOTIFICATION,
  MESSAGE_TYPE_PROCESS_NOTIFICATION_LEGACY,
} from "./constants";
import { buildProcessNotificationContent } from "./notifications/render-content";
import type {
  Attention,
  ProcessNotificationDetails,
} from "./notifications/types";

export interface ProcessNotificationSendOptions {
  triggerTurn: boolean;
  deliverAs?: "steer";
}

/**
 * Maps a notification attention level to Pi send-message options.
 *
 * `turn` wakes or steers the agent. Context-level notifications persist
 * immediately as displayed custom messages without triggering a turn. While a
 * turn is running, pi holds them and appends once every tool result of the
 * turn is in, so they never split a tool call from its result.
 */
export function attentionToSendOptions(
  attention: Attention,
): ProcessNotificationSendOptions {
  switch (attention) {
    case "turn":
      return { triggerTurn: true, deliverAs: "steer" };
    case "context":
      return { triggerTurn: false };
    case "ignore":
      return { triggerTurn: false };
  }
}

export function sendProcessNotificationMessage(
  pi: ExtensionAPI,
  details: ProcessNotificationDetails,
  options: ProcessNotificationSendOptions,
): void {
  pi.sendMessage<ProcessNotificationDetails>(
    {
      customType: MESSAGE_TYPE_PROCESS_NOTIFICATION,
      content: buildProcessNotificationContent(details),
      display: true,
      details,
    },
    options,
  );
  pi.sendMessage<ProcessNotificationDetails>(
    {
      customType: MESSAGE_TYPE_PROCESS_NOTIFICATION_LEGACY,
      content: buildProcessNotificationContent(details),
      display: false,
      details,
    },
    { triggerTurn: false },
  );
}

const eventKey = (
  message: { role: string; customType?: unknown; details?: unknown },
  customType: string,
) => {
  if (message.role !== "custom" || message.customType !== customType)
    return undefined;
  const details = message.details as ProcessNotificationDetails | undefined;
  return details && `${details.processId}:${details.kind}:${details.timestamp}`;
};

/**
 * Keeps the legacy copy in the session for third-party readers but out of the
 * model's context, so the model reads each event once. A legacy message with
 * no current twin (sessions from before the rename) stays in context.
 */
export function registerLegacyNotificationContextFilter(
  pi: ExtensionAPI,
): void {
  pi.on("context", (event) => {
    const current = new Set(
      event.messages.map((m) => eventKey(m, MESSAGE_TYPE_PROCESS_NOTIFICATION)),
    );
    const messages = event.messages.filter((m) => {
      const key = eventKey(m, MESSAGE_TYPE_PROCESS_NOTIFICATION_LEGACY);
      return key === undefined || !current.has(key);
    });
    if (messages.length !== event.messages.length) return { messages };
  });
}
