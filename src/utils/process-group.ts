import { listProcesses } from "./process-table";

export function isProcessGroupAlive(pgid: number): boolean {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    return err.code === "EPERM";
  }
}

function descendantGroups(pgid: number): number[] {
  const rows = listProcesses();
  const tree = new Set(
    rows.filter((row) => row.pgid === pgid).map((row) => row.pid),
  );
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of rows) {
      if (tree.has(row.ppid) && !tree.has(row.pid)) {
        tree.add(row.pid);
        grew = true;
      }
    }
  }
  return [
    ...new Set(
      rows
        .filter((row) => row.pgid !== pgid && tree.has(row.pgid))
        .map((row) => row.pgid),
    ),
  ];
}

export function killProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    throw new RangeError("Process group ID must be a positive integer");
  }
  for (const group of descendantGroups(pgid)) {
    try {
      process.kill(-group, signal);
    } catch (_error) {
      void _error;
    }
  }
  process.kill(-pgid, signal);
}
