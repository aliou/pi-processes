// biome-ignore lint/plugin/@aliou/biome-plugins/pi-no-node-exec: src/ is Pi-agnostic; one synchronous ps read of the process table
import { execFileSync } from "node:child_process";

export type ProcessRow = { pid: number; ppid: number; pgid: number };

export function parseProcessTable(output: string): ProcessRow[] {
  return output
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(
      (fields): fields is [string, string, string] =>
        fields.length === 3 && fields.every((field) => /^\d+$/.test(field)),
    )
    .map(([pid, ppid, pgid]) => ({
      pid: Number(pid),
      ppid: Number(ppid),
      pgid: Number(pgid),
    }));
}

export function listProcesses(): ProcessRow[] {
  try {
    return parseProcessTable(
      execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], {
        encoding: "utf8",
      }),
    );
  } catch {
    return [];
  }
}
