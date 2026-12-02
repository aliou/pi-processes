import { expect, vi } from "vitest";
import { test } from "../../../src/e2e/fixtures";
import type { ScriptedResponse } from "../fixtures/pi";
import { startRpc } from "./harness";

const notify = {
  logMatches: [{ pattern: "ready", on: "context" }],
};

function startResponses(
  command: string,
  waitForProcessEnd: boolean,
): ScriptedResponse[] {
  return [
    {
      toolCalls: [
        {
          name: "process",
          arguments: {
            action: "start",
            name: "early-watch",
            command,
            notify,
          },
        },
      ],
    },
    { text: "started", waitForProcessEnd },
  ];
}

async function messages(client: {
  getMessages: () => Promise<unknown[]>;
}): Promise<string> {
  const result = await client.getMessages();
  return JSON.stringify(result);
}

function logMatchCount(messages: string): number {
  return (messages.match(/"kind":"log_match"/g) ?? []).length;
}

test("matches early output from a running process exactly once through RPC", async () => {
  const rpc = await startRpc(
    "early-running",
    startResponses("printf 'ready\\n'; sleep 60", false),
  );
  try {
    await rpc.client.promptAndWait("start the process");
    await vi.waitFor(async () => {
      const current = await messages(rpc.client);
      expect(logMatchCount(current)).toBe(1);
    });
    const result = await messages(rpc.client);
    expect(result).toContain('"status":"running"');
  } finally {
    await rpc.stop();
  }
});

test("matches early output before an immediate clean exit exactly once through RPC", async () => {
  const rpc = await startRpc(
    "early-success",
    startResponses("printf 'ready\\n'", true),
  );
  try {
    await rpc.client.promptAndWait("start the process");
    await vi.waitFor(async () => {
      const current = await messages(rpc.client);
      expect(logMatchCount(current)).toBe(1);
    });
    const result = await messages(rpc.client);
    expect(result).toContain('"exitCode":0');
  } finally {
    await rpc.stop();
  }
});

test("matches early output before an immediate failure exactly once through RPC", async () => {
  const rpc = await startRpc(
    "early-failure",
    startResponses("printf 'ready\\n'; exit 7", true),
  );
  try {
    await rpc.client.promptAndWait("start the process");
    await vi.waitFor(async () => {
      const current = await messages(rpc.client);
      expect(logMatchCount(current)).toBe(1);
    });
    const result = await messages(rpc.client);
    expect(result).toContain("exit code 7");
  } finally {
    await rpc.stop();
  }
});
