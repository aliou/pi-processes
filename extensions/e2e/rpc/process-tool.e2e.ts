import type { JsonObject } from "@earendil-works/pi-ai";
import { expect, test } from "vitest";
import { startRpc } from "./harness";

function processCall(arguments_: JsonObject) {
  return { name: "process", arguments: arguments_ };
}

test("runs the process tool lifecycle through real Pi RPC", async () => {
  const rpc = await startRpc("tool-lifecycle", [
    {
      toolCalls: [
        processCall({
          action: "start",
          name: "rpc-worker",
          command: "./emit-output.sh",
        }),
      ],
    },
    { toolCalls: [processCall({ action: "list" })] },
    {
      waitForProcessEnd: true,
      toolCalls: [
        processCall({ action: "output", id: "$processId", tailLines: 20 }),
      ],
    },
    { toolCalls: [processCall({ action: "clear" })] },
    { text: "lifecycle complete" },
  ]);
  try {
    rpc.sandbox.addScript("emit-output.sh");
    await rpc.client.promptAndWait("run the process lifecycle");
    const result = await rpc.client.getMessages();
    const messages = JSON.stringify(result);
    expect(messages).toContain("server ready on http://localhost:3000");
    expect(messages).toContain("TypeError: broken fixture");
    expect(messages).toContain('"cleared":1');
    expect(messages).toContain("lifecycle complete");
  } finally {
    await rpc.stop();
  }
});
