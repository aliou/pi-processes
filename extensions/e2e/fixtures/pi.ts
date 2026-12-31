import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { JsonObject } from "@earendil-works/pi-ai";

export type ScriptedResponse = {
  text?: string;
  waitForProcessEnd?: boolean;
  toolCalls?: Array<{
    name: string;
    arguments: JsonObject;
  }>;
};

const fixturesDir = fileURLToPath(new URL(".", import.meta.url));
export const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const scriptDir = fileURLToPath(
  new URL("../../../src/e2e/scripts", import.meta.url),
);

export function createPiSandbox(name: string, packageRoot: string) {
  const root = mkdtempSync(join(tmpdir(), `pi-processes-${name}-`));
  const cwd = join(root, "cwd");
  const agentDir = join(root, "agent");
  const responseFile = join(root, "responses.json");
  mkdirSync(cwd);
  mkdirSync(agentDir);
  writeFileSync(responseFile, "[]");

  return {
    cwd,
    agentDir,
    cliPath: join(
      repoRoot,
      "node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js",
    ),
    extensionArgs: [
      "--no-extensions",
      "--extension",
      join(fixturesDir, "faux-provider.ts"),
      "--extension",
      join(packageRoot, "extensions/processes/index.ts"),
      "--extension",
      join(packageRoot, "extensions/processes-logs/index.ts"),
      "--extension",
      join(packageRoot, "extensions/processes-dock/index.ts"),
    ],
    env: {
      PI_CODING_AGENT_DIR: agentDir,
      PI_PROCESSES_E2E_RESPONSES: responseFile,
      PI_OFFLINE: "1",
      PI_TELEMETRY: "0",
      TERM: "xterm-256color",
    },
    setResponses(responses: ScriptedResponse[]) {
      writeFileSync(responseFile, JSON.stringify(responses));
    },
    addFile(name: string, content = "") {
      writeFileSync(join(cwd, name), content);
    },
    addScript(name: string) {
      const source = join(scriptDir, name);
      const destination = join(cwd, name);
      copyFileSync(source, destination);
      chmodSync(destination, statSync(source).mode);
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export type PiSandbox = ReturnType<typeof createPiSandbox>;
