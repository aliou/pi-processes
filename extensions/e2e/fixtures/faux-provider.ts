import { readFileSync } from "node:fs";
import type { JsonObject, TranscriptContext } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";

const ResponsesSchema = Type.Array(
  Type.Object({
    text: Type.Optional(Type.String()),
    waitForProcessEnd: Type.Optional(Type.Boolean()),
    toolCalls: Type.Optional(
      Type.Array(
        Type.Object({
          name: Type.String(),
          arguments: Type.Record(Type.String(), Type.Any()),
        }),
      ),
    ),
  }),
);

const responseFile = process.env.PI_PROCESSES_E2E_RESPONSES;
if (!responseFile) throw new Error("PI_PROCESSES_E2E_RESPONSES is required");
const responses = Value.Parse(
  ResponsesSchema,
  JSON.parse(readFileSync(responseFile, "utf8")),
);
const faux = fauxProvider({
  provider: "faux",
  models: [{ id: "faux-1", reasoning: false }],
});
faux.setResponses(
  responses.map((response) => async (context: TranscriptContext) => {
    if (response.waitForProcessEnd) await waitForProcessEnd(context);
    return fauxAssistantMessage([
      ...(response.text === undefined ? [] : [fauxText(response.text)]),
      ...(response.toolCalls ?? []).map((call) =>
        fauxToolCall(call.name, resolveProcessId(call.arguments, context)),
      ),
    ]);
  }),
);

function resolveProcessId(
  args: JsonObject,
  context: TranscriptContext,
): JsonObject {
  return JSON.parse(
    JSON.stringify(args, (_key, value) =>
      value === "$processId" ? latestProcessId(context) : value,
    ),
  ) as JsonObject;
}

function latestProcess(context: TranscriptContext) {
  for (const message of [...context.messages].reverse()) {
    if (message.role !== "toolResult" || message.toolName !== "process")
      continue;
    const details = message.details as
      | { process?: { id?: string; pid?: number } }
      | undefined;
    if (details?.process?.id && details.process.pid !== undefined)
      return { id: details.process.id, pid: details.process.pid };
  }
  throw new Error("No process result is available");
}

function latestProcessId(context: TranscriptContext): string {
  return latestProcess(context).id;
}

async function waitForProcessEnd(context: TranscriptContext): Promise<void> {
  const { id, pid } = latestProcess(context);
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for process ${id} to end`);
}

export default function fauxProviderExtension(pi: ExtensionAPI): void {
  pi.registerProvider(faux.provider);
}
