import { expect, onTestFinished, test, vi } from "vitest";
import { installPackage } from "../fixtures/installed-package";
import { startRpc } from "./harness";

test("runs from an install that only has the package's own dependencies", async () => {
  const installed = installPackage();
  onTestFinished(installed.remove);
  const rpc = await startRpc(
    "installed-package",
    [
      {
        toolCalls: [
          {
            name: "process",
            arguments: { action: "start", name: "worker", command: "echo hi" },
          },
        ],
      },
      { text: "started", waitForProcessEnd: true },
    ],
    installed.root,
  );
  onTestFinished(rpc.stop);

  await rpc.client.promptAndWait("start the process");
  await vi.waitFor(async () => {
    const result = await rpc.client.getMessages();
    expect(JSON.stringify(result)).toContain('"exitCode":0');
  });
});
