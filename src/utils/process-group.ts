// biome-ignore lint/plugin/@aliou/biome-plugins/pi-no-node-exec: src/ is Pi-agnostic; one synchronous ps read of the process table
import { execFileSync } from "node:child_process";

/**
 * Check if a process group is still alive.
 * Uses signal 0 to test existence without actually sending a signal.
 */
export function isProcessGroupAlive(pgid: number): boolean {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    // EPERM: exists, but we can't signal it
    return err.code === "EPERM";
  }
}

/**
 * Groups led by descendants of the group's processes. A wrapper that calls
 * setpgid (`timeout` does) leaves the group, so signalling only -pgid leaves
 * it running. Read before signalling: once its parent dies the leader is
 * reparented to init and can no longer be traced.
 */
function descendantGroups(pgid: number): number[] {
  let rows: number[][];
  try {
    rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], {
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .map((line) => line.trim().split(/\s+/).map(Number));
  } catch {
    return [];
  }
  const tree = new Set(
    rows.filter((row) => row[2] === pgid).map((row) => row[0]),
  );
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows) {
      if (tree.has(ppid) && !tree.has(pid)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  // Only groups whose leader is in the tree, never a foreign group a descendant joined.
  return [
    ...new Set(
      rows
        .filter((row) => row[2] !== pgid && tree.has(row[2]))
        .map((row) => row[2]),
    ),
  ];
}

/**
 * Send a signal to a process group and to the groups its descendants lead.
 * Negative PID targets the process group.
 */
export function killProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    throw new RangeError("Process group ID must be a positive integer");
  }
  for (const group of descendantGroups(pgid)) {
    try {
      process.kill(-group, signal);
    } catch (_error) {
      void _error; // The group already exited.
    }
  }
  process.kill(-pgid, signal);
}
