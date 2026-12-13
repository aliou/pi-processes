import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";

import {
  MESSAGE_TYPE_PROCESS_NOTIFICATION,
  MESSAGE_TYPE_PROCESS_NOTIFICATION_LEGACY,
} from "./constants";
import {
  attentionToSendOptions,
  registerLegacyNotificationContextFilter,
  sendProcessNotificationMessage,
} from "./notification-sender";
import type { ProcessNotificationDetails } from "./notifications/types";

const details: ProcessNotificationDetails = {
  kind: "crash",
  processId: "proc_1",
  processName: "test",
  command: "pnpm test",
  timestamp: 123,
  summary: "Process failed.",
  status: "exited",
  exitCode: 1,
  endReason: "exit",
  signal: null,
  attention: "turn",
};

const options = {
  triggerTurn: true,
  deliverAs: "steer" as const,
};

function piWithSendMessage(
  sendMessage: ExtensionAPI["sendMessage"],
): ExtensionAPI {
  return { sendMessage } as ExtensionAPI;
}

describe("attentionToSendOptions", () => {
  it.each([
    ["turn", { triggerTurn: true, deliverAs: "steer" }],
    ["context", { triggerTurn: false }],
    ["ignore", { triggerTurn: false }],
  ] as const)("maps %s attention", (attention, expected) => {
    expect(attentionToSendOptions(attention)).toEqual(expected);
  });
});

describe("sendProcessNotificationMessage", () => {
  it("sends a displayed process notification custom message", () => {
    const sendMessage = vi.fn();

    sendProcessNotificationMessage(
      piWithSendMessage(sendMessage),
      details,
      options,
    );

    expect(sendMessage).toHaveBeenCalledWith(
      {
        customType: MESSAGE_TYPE_PROCESS_NOTIFICATION,
        content: expect.stringContaining(
          '<process_event type="lifecycle" kind="crash" process_id="proc_1" process_name="test" status="exited">',
        ),
        display: true,
        details,
      },
      options,
    );
  });
});

type ContextHandler = (event: {
  messages: unknown[];
}) => { messages: unknown[] } | undefined;

describe("registerLegacyNotificationContextFilter", () => {
  function contextHandler(): ContextHandler {
    let handler: ContextHandler | undefined;
    registerLegacyNotificationContextFilter({
      on: (event: string, h: ContextHandler) => {
        if (event === "context") handler = h;
      },
    } as unknown as ExtensionAPI);
    if (!handler) throw new Error("no context handler");
    return handler;
  }

  const message = (customType: string, d = details) => ({
    role: "custom",
    customType,
    content: "<process_event>",
    display: customType === MESSAGE_TYPE_PROCESS_NOTIFICATION,
    details: d,
    timestamp: 1,
  });

  it("sends each process event to the model once", () => {
    // The copies sendProcessNotificationMessage writes, as pi replays them.
    const sent: Array<{ customType: string }> = [];
    sendProcessNotificationMessage(
      piWithSendMessage((m) => sent.push(m as { customType: string })),
      details,
      options,
    );
    const user = { role: "user", content: "hi", timestamp: 0 };
    const messages = [user, ...sent.map((m) => message(m.customType))];

    expect(contextHandler()({ messages })?.messages).toEqual([
      user,
      message(MESSAGE_TYPE_PROCESS_NOTIFICATION),
    ]);
  });

  it("keeps a legacy message with no current twin", () => {
    const older = message(MESSAGE_TYPE_PROCESS_NOTIFICATION_LEGACY, {
      ...details,
      timestamp: 99,
    });
    const messages = [older, message(MESSAGE_TYPE_PROCESS_NOTIFICATION)];

    expect(contextHandler()({ messages })).toBeUndefined();
  });
});
