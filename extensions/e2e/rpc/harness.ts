import { RpcClient } from "@earendil-works/pi-coding-agent";
import { createPiSandbox, type ScriptedResponse } from "../fixtures/pi";

export async function startRpc(name: string, responses: ScriptedResponse[]) {
  const sandbox = createPiSandbox(name);
  sandbox.setResponses(responses);
  const client = new RpcClient({
    cliPath: sandbox.cliPath,
    cwd: sandbox.cwd,
    env: sandbox.env,
    provider: "faux",
    model: "faux-1",
    args: [
      ...sandbox.extensionArgs,
      "--no-session",
      "--no-mcp",
      "--no-skills",
      "--no-prompt-templates",
      "--no-themes",
      "--no-context-files",
      "--tools",
      "process",
    ],
  });

  try {
    await client.start();
  } catch (error) {
    await client.stop();
    sandbox.cleanup();
    throw error;
  }

  return {
    client,
    sandbox,
    async stop() {
      await client.stop();
      sandbox.cleanup();
    },
  };
}
