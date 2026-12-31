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
import {
  CHANNELS,
  type ProcessesEndedPayload,
  type ProcessesOutputChangedPayload,
} from "../../shared/protocol";

const ResponsesSchema = Type.Array(
  Type.Object({
    text: Type.Optional(Type.String()),
    waitForProcessEnd: Type.Optional(Type.Boolean()),
    waitForOutput: Type.Optional(Type.Boolean()),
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

const endedProcesses = new Set<string>();
const processEndWaiters = new Map<string, () => void>();
const processesWithOutput = new Set<string>();
const outputWaiters = new Map<string, () => void>();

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
    if (response.waitForOutput) await waitForOutput(context);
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

function latestProcess(context: TranscriptContext): string {
  for (const message of [...context.messages].reverse()) {
    if (message.role !== "toolResult" || message.toolName !== "process")
      continue;
    const details = message.details as
      | { process?: { id?: string } }
      | undefined;
    if (details?.process?.id) return details.process.id;
  }
  throw new Error("No process result is available");
}

function latestProcessId(context: TranscriptContext): string {
  return latestProcess(context);
}

async function waitForProcessEnd(context: TranscriptContext): Promise<void> {
  const id = latestProcess(context);
  if (endedProcesses.has(id)) return;

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      processEndWaiters.delete(id);
      reject(new Error(`Timed out waiting for process ${id} to end`));
    }, 5_000);
    processEndWaiters.set(id, () => {
      clearTimeout(timeout);
      resolve();
    });
    if (!endedProcesses.has(id)) return;
    processEndWaiters.get(id)?.();
  });
}

async function waitForOutput(context: TranscriptContext): Promise<void> {
  const id = latestProcess(context);
  if (processesWithOutput.has(id)) return;

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      outputWaiters.delete(id);
      reject(new Error(`Timed out waiting for output from process ${id}`));
    }, 5_000);
    outputWaiters.set(id, () => {
      clearTimeout(timeout);
      resolve();
    });
    if (processesWithOutput.has(id)) outputWaiters.get(id)?.();
  });
}

export default function fauxProviderExtension(pi: ExtensionAPI): void {
  pi.registerProvider(faux.provider);
  pi.events.on(CHANNELS.ENDED, (payload) => {
    const info = payload as ProcessesEndedPayload;
    endedProcesses.add(info.id);
    processEndWaiters.get(info.id)?.();
    processEndWaiters.delete(info.id);
  });
  pi.events.on(CHANNELS.OUTPUT_CHANGED, (payload) => {
    const info = payload as ProcessesOutputChangedPayload;
    processesWithOutput.add(info.id);
    outputWaiters.get(info.id)?.();
    outputWaiters.delete(info.id);
  });
}
