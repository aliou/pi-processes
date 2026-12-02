import type {
  CustomEntry,
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { arr, compile, obj, type Static, str } from "@earendil-works/pi-schema";

import { MESSAGE_TYPE_PROCESSES_STOPPED } from "../constants";

const StoppedProcessSchema = obj({
  name: str(),
  command: str(),
});

const ProcessesStoppedDataSchema = obj({
  processes: arr(StoppedProcessSchema),
});

const stoppedDataValidator = compile(ProcessesStoppedDataSchema);

export type StoppedProcessRecord = Static<typeof StoppedProcessSchema>;

export type ProcessesStoppedDetails = Static<typeof ProcessesStoppedDataSchema>;

export function appendStoppedProcessesEntry(
  pi: ExtensionAPI,
  processes: StoppedProcessRecord[],
): void {
  try {
    pi.appendEntry(MESSAGE_TYPE_PROCESSES_STOPPED, { processes });
  } catch {
    return;
  }
}

export function registerStoppedNoticeHook(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    const entry = findUnconsumedStoppedEntry(ctx);
    if (!entry) return;

    const details = parseStoppedProcesses(entry.data);
    if (details.processes.length === 0) return;

    pi.sendMessage<ProcessesStoppedDetails>(
      {
        customType: MESSAGE_TYPE_PROCESSES_STOPPED,
        content: summary(details.processes.length),
        display: true,
        details,
      },
      { triggerTurn: false },
    );
  });
}

function summary(count: number): string {
  const noun = count === 1 ? "process" : "processes";
  return `[processes] ${count} background ${noun} stopped when the previous session ended.`;
}

function parseStoppedProcesses(data: unknown): ProcessesStoppedDetails {
  if (stoppedDataValidator.check(data)) {
    return data;
  }
  return { processes: [] };
}

function findUnconsumedStoppedEntry(
  ctx: ExtensionContext,
): CustomEntry | undefined {
  let stopped: CustomEntry | undefined;
  let consumed = false;

  for (const entry of ctx.sessionManager.getBranch()) {
    if (
      entry.type === "custom" &&
      entry.customType === MESSAGE_TYPE_PROCESSES_STOPPED
    ) {
      stopped = entry;
      consumed = false;
    } else if (
      stopped &&
      entry.type === "custom_message" &&
      entry.customType === MESSAGE_TYPE_PROCESSES_STOPPED
    ) {
      consumed = true;
    }
  }

  return stopped && !consumed ? stopped : undefined;
}
