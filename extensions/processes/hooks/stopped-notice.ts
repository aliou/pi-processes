import type {
  CustomEntry,
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { arr, compile, obj, type Static, str } from "@earendil-works/pi-schema";

import { MESSAGE_TYPE_PROCESSES_STOPPED } from "../constants";
import {
  escapeXmlAttribute,
  escapeXmlText,
} from "../notifications/render-content";

const StoppedProcessSchema = obj({
  id: str(),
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

    const content = summary(details.processes);
    pi.sendMessage<ProcessesStoppedDetails>(
      {
        customType: MESSAGE_TYPE_PROCESSES_STOPPED,
        content,
        display: true,
        details,
      },
      { triggerTurn: false },
    );
  });
}

const MAX_COMMAND_LENGTH = 120;

function truncateCommand(command: string): string {
  return command.length > MAX_COMMAND_LENGTH
    ? `${command.slice(0, MAX_COMMAND_LENGTH)}…`
    : command;
}

function summary(processes: StoppedProcessRecord[]): string {
  const lines = processes.map((proc) => {
    const attrs = ` id="${escapeXmlAttribute(proc.id)}" name="${escapeXmlAttribute(proc.name)}"`;
    return `  <process${attrs}>${escapeXmlText(truncateCommand(proc.command))}</process>`;
  });
  return [
    `<process_event type="stopped" count="${processes.length}">`,
    ...lines,
    "</process_event>",
  ].join("\n");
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
