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
