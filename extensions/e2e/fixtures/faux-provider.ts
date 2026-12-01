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
  responses.map(
    (response) => (context: TranscriptContext) =>
      fauxAssistantMessage([
        ...(response.text === undefined ? [] : [fauxText(response.text)]),
        ...(response.toolCalls ?? []).map((call) =>
          fauxToolCall(call.name, resolveProcessId(call.arguments, context)),
        ),
      ]),
  ),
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

function latestProcessId(context: TranscriptContext): string {
  for (const message of [...context.messages].reverse()) {
    if (message.role !== "toolResult" || message.toolName !== "process")
      continue;
    const details = message.details as
      | { process?: { id?: string } }
      | undefined;
    if (details?.process?.id) return details.process.id;
  }
  throw new Error("No process result is available for $processId");
}

export default function fauxProviderExtension(pi: ExtensionAPI): void {
  pi.registerProvider(faux.provider);
}
