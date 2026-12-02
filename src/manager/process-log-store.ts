import {
  appendFileSync,
  closeSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  truncateSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trimIncompleteUtf8Suffix } from "../utils/buffer";
import type { ProcessLogPaths } from "./internal-types";
import { MAX_LOG_FILE_BYTES, MAX_TAIL_READ_BYTES } from "./limits";

const TAIL_CHUNK_BYTES = 64 * 1024;
const MAX_FULL_FILE_BYTES = MAX_TAIL_READ_BYTES * 8;
const TAIL_TRUNCATION_PREFIX = "[… truncated] ";
const STDOUT_TRUNCATION_MARKER =
  "[log truncated at 64 MB — earlier output discarded]\n";
const STDERR_TRUNCATION_MARKER =
  "[log truncated at 64 MB — earlier output discarded]\n";
const COMBINED_TRUNCATION_MARKER =
  "2:[log truncated at 64 MB — earlier output discarded]\n";
const MAX_PENDING_WRITE_BYTES = 1024 * 1024;

interface PendingWrite {
  chunks: Array<string | Buffer>;
  bytes: number;
  truncate: boolean;
}

/**
 * Stores process log files on disk and enforces a per-file size cap.
 *
 * The log directory is created lazily: constructing a store without an
 * explicit `logDir` does not touch the filesystem, so a session that never
 * starts a process leaves no temp directory behind. An explicit `logDir` is
 * also no longer created eagerly at construction; it is created on first use.
 *
 * Each file holds a single window of history. When a file exceeds
 * {@link MAX_LOG_FILE_BYTES} it is truncated to zero and writing restarts
 * from a marker line, so `stdout.log`, `stderr.log`, and `combined.log` can
 * hold different windows of history after a breach. `combined.log` is what
 * the UI reads; the per-stream files are what the agent greps.
 *
 * Appends are queued in memory and written with one synchronous append per
 * file per event-loop turn, or as soon as a file has
 * {@link MAX_PENDING_WRITE_BYTES} queued. Reads through the store, `flush()`,
 * and `removeLogs()` settle the queue first, so store reads always include
 * every accepted append. Direct file readers can lag by at most one turn.
 */
export class ProcessLogStore {
  private logDir: string | null = null;
  private readonly explicitLogDir: string | undefined;
  private readonly maxFileBytes: number;
  private readonly fileBytes = new Map<string, number>();
  private readonly pendingWrites = new Map<string, PendingWrite>();
  private scheduledFlush: NodeJS.Immediate | null = null;

  constructor(logDir?: string, options?: { maxFileBytes?: number }) {
    this.explicitLogDir = logDir;
    this.maxFileBytes = options?.maxFileBytes ?? MAX_LOG_FILE_BYTES;
  }

  private ensureLogDir(): string {
    if (this.logDir) return this.logDir;
    if (this.explicitLogDir) {
      mkdirSync(this.explicitLogDir, { recursive: true });
      this.logDir = this.explicitLogDir;
      return this.logDir;
    }
    const tempParent = tmpdir();
    mkdirSync(tempParent, { recursive: true });
    this.logDir = mkdtempSync(join(tempParent, "pi-processes-"));
    return this.logDir;
  }

  getLogDir(): string {
    return this.ensureLogDir();
  }

  createLogs(processId: string): ProcessLogPaths {
    const dir = this.ensureLogDir();
    const stdoutFile = join(dir, `${processId}-stdout.log`);
    const stderrFile = join(dir, `${processId}-stderr.log`);
    const combinedFile = join(dir, `${processId}-combined.log`);

    // `appendFileSync("", ...)` does not truncate, so a reused explicit logDir
    // can hold pre-existing content. Seed the counters from the actual file
    // sizes so the cap accounts for those bytes.
    appendFileSync(stdoutFile, "");
    appendFileSync(stderrFile, "");
    appendFileSync(combinedFile, "");
    this.fileBytes.set(stdoutFile, this.sizeOf(stdoutFile));
    this.fileBytes.set(stderrFile, this.sizeOf(stderrFile));
    this.fileBytes.set(combinedFile, this.sizeOf(combinedFile));

    return { stdoutFile, stderrFile, combinedFile };
  }

  appendStdout(file: string, data: Buffer): void {
    this.appendCapped(file, data, STDOUT_TRUNCATION_MARKER);
  }

  appendStderr(file: string, data: Buffer): void {
    this.appendCapped(file, data, STDERR_TRUNCATION_MARKER);
  }

  appendCombinedLine(
    file: string,
    source: "stdout" | "stderr",
    line: string,
  ): void {
    const tag = source === "stdout" ? "1" : "2";
    const data = `${tag}:${line}\n`;
    // The marker must carry a stream tag, or getCombinedOutput will parse it
    // as untagged stdout. Use the stderr tag so it renders with the warning
    // tone in the dock and overlay.
    this.appendCapped(file, data, COMBINED_TRUNCATION_MARKER);
  }

  appendErrorLine(file: string, message: string): void {
    this.appendCapped(file, `${message}\n`, STDERR_TRUNCATION_MARKER);
  }

  readTailLines(filePath: string, lines: number): string[] {
    if (lines <= 0) return [];
    this.flushFile(filePath);

    let fd: number | undefined;
    try {
      fd = openSync(filePath, "r");
      const size = fstatSync(fd).size;
      if (size === 0) return [];

      const buffer = Buffer.allocUnsafe(Math.min(size, MAX_TAIL_READ_BYTES));
      let bufferStart = buffer.length;
      let position = size;
      let bytesRead = 0;
      let newlineCount = 0;

      while (
        position > 0 &&
        bytesRead < MAX_TAIL_READ_BYTES &&
        newlineCount <= lines
      ) {
        const length = Math.min(
          TAIL_CHUNK_BYTES,
          position,
          MAX_TAIL_READ_BYTES - bytesRead,
        );
        position -= length;
        bufferStart -= length;
        readExact(fd, buffer, bufferStart, length, position);
        bytesRead += length;
        newlineCount += countNewlines(
          buffer.subarray(bufferStart, bufferStart + length),
        );
      }

      let populated: Buffer<ArrayBufferLike> = buffer.subarray(bufferStart);
      const startedMidFile = position > 0;
      let partialFirstLine: Buffer | undefined;
      if (startedMidFile) {
        const firstNewline = populated.indexOf(0x0a);
        if (firstNewline === -1) {
          populated = alignUtf8Start(populated);
          const suffix = decodeUtf8Bounded(populated, MAX_TAIL_READ_BYTES);
          return [`${TAIL_TRUNCATION_PREFIX}${suffix}`];
        }
        // The read began in the middle of a logical line. Dropping through
        // its newline also removes any partial UTF-8 code point at the start.
        const partial = alignUtf8Start(populated.subarray(0, firstNewline));
        if (partial.length > 0) {
          partialFirstLine = partial;
        }
        populated = populated.subarray(firstNewline + 1);
      }

      const rawLines = tailLineBuffersNewestFirst(populated, lines);
      if (partialFirstLine && rawLines.length < lines) {
        rawLines.push(partialFirstLine);
      }

      const decodedNewestFirst: string[] = [];
      let remainingBytes = MAX_TAIL_READ_BYTES;
      for (
        let index = 0;
        index < rawLines.length && remainingBytes > 0;
        index++
      ) {
        const rawLine = rawLines[index];
        const decoded = decodeUtf8Bounded(rawLine, remainingBytes);
        const marked =
          partialFirstLine && rawLine === partialFirstLine
            ? `${TAIL_TRUNCATION_PREFIX}${decoded}`
            : decoded;
        decodedNewestFirst.push(marked);
        remainingBytes -= Buffer.byteLength(decoded);
      }
      return decodedNewestFirst.reverse();
    } catch (_error) {
      return [];
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  readFullFile(filePath: string): string {
    this.flushFile(filePath);
    try {
      const size = statSync(filePath).size;
      if (size > MAX_FULL_FILE_BYTES) {
        const marker = `[… truncated, see ${filePath}]\n`;
        const markerBytes = Buffer.byteLength(marker);
        const suffix = this.readFileSuffix(
          filePath,
          Math.max(0, MAX_FULL_FILE_BYTES - markerBytes),
        );
        return marker + suffix;
      }
      return readFileSync(filePath, "utf-8");
    } catch (_error) {
      return "";
    }
  }

  getCombinedOutput(
    combinedFile: string,
    tailLines: number,
  ): Array<{ type: "stdout" | "stderr"; text: string }> {
    const rawLines = this.readTailLines(combinedFile, tailLines);
    return rawLines.map((line) => {
      if (line.startsWith("2:")) {
        return { type: "stderr" as const, text: line.slice(2) };
      }
      return {
        type: "stdout" as const,
        text: line.startsWith("1:") ? line.slice(2) : line,
      };
    });
  }

  getFileSize(paths: ProcessLogPaths): { stdout: number; stderr: number } {
    this.flushFile(paths.stdoutFile);
    this.flushFile(paths.stderrFile);
    try {
      return {
        stdout: statSync(paths.stdoutFile).size,
        stderr: statSync(paths.stderrFile).size,
      };
    } catch (_error) {
      return { stdout: 0, stderr: 0 };
    }
  }

  flush(): void {
    this.cancelScheduledFlush();
    for (const file of [...this.pendingWrites.keys()]) {
      this.flushFile(file);
    }
  }

  removeLogs(paths: ProcessLogPaths): void {
    this.pendingWrites.delete(paths.stdoutFile);
    this.pendingWrites.delete(paths.stderrFile);
    this.pendingWrites.delete(paths.combinedFile);
    try {
      rmSync(paths.stdoutFile, { force: true });
      rmSync(paths.stderrFile, { force: true });
      rmSync(paths.combinedFile, { force: true });
    } catch (_error) {
      void _error; // Intentionally ignored
    }
  }

  cleanup(): void {
    this.cancelScheduledFlush();
    this.pendingWrites.clear();
    if (!this.logDir) return;
    try {
      rmSync(this.logDir, { recursive: true, force: true });
    } catch (_error) {
      void _error; // Intentionally ignored
    }
    this.logDir = null;
    this.fileBytes.clear();
  }

  [Symbol.dispose](): void {
    this.cleanup();
  }

  /**
   * Queue `data` for `file`, enforcing the per-file size cap. When the cap
   * would be exceeded, queued data for the file is discarded and the file is
   * marked for truncation, restarting from `marker` followed by `data`. Each
   * file is capped independently, so the per-stream and combined files can
   * hold different windows of history after a breach.
   */
  private appendCapped(
    file: string,
    data: string | Buffer,
    marker: string,
  ): void {
    const size = Buffer.byteLength(data);
    const current = this.fileBytes.get(file) ?? 0;
    const pending = this.pendingWriteFor(file);
    if (current + size > this.maxFileBytes) {
      pending.chunks = [marker];
      pending.bytes = Buffer.byteLength(marker);
      pending.truncate = true;
      this.fileBytes.set(file, pending.bytes);
    }
    this.pushChunk(pending, data);
    pending.bytes += size;
    this.fileBytes.set(file, (this.fileBytes.get(file) ?? 0) + size);

    if (pending.bytes >= MAX_PENDING_WRITE_BYTES) {
      this.flushFile(file);
      return;
    }
    this.scheduleFlush();
  }

  private pendingWriteFor(file: string): PendingWrite {
    const existing = this.pendingWrites.get(file);
    if (existing) return existing;
    const created: PendingWrite = { chunks: [], bytes: 0, truncate: false };
    this.pendingWrites.set(file, created);
    return created;
  }

  private pushChunk(pending: PendingWrite, data: string | Buffer): void {
    const last = pending.chunks.length - 1;
    const previous = pending.chunks[last];
    if (typeof data === "string" && typeof previous === "string") {
      pending.chunks[last] = previous + data;
      return;
    }
    pending.chunks.push(data);
  }

  private scheduleFlush(): void {
    if (this.scheduledFlush) return;
    this.scheduledFlush = setImmediate(() => {
      this.scheduledFlush = null;
      this.flush();
    });
  }

  private cancelScheduledFlush(): void {
    if (!this.scheduledFlush) return;
    clearImmediate(this.scheduledFlush);
    this.scheduledFlush = null;
  }

  /**
   * Write queued data for `file` with a single append. Returns silently on
   * any fs error, matching the best-effort logging behavior; the failed
   * batch is dropped rather than retried.
   */
  private flushFile(file: string): void {
    const pending = this.pendingWrites.get(file);
    if (!pending) return;
    this.pendingWrites.delete(file);
    try {
      if (pending.truncate) truncateSync(file, 0);
      appendFileSync(
        file,
        Buffer.concat(
          pending.chunks.map((chunk) =>
            typeof chunk === "string" ? Buffer.from(chunk) : chunk,
          ),
        ),
      );
    } catch (_error) {
      void _error;
    }
  }

  private sizeOf(file: string): number {
    try {
      return statSync(file).size;
    } catch (_error) {
      return 0;
    }
  }

  private readFileSuffix(filePath: string, maxBytes: number): string {
    let fd: number | undefined;
    try {
      fd = openSync(filePath, "r");
      const size = fstatSync(fd).size;
      const length = Math.min(size, maxBytes);
      const buffer = Buffer.allocUnsafe(length);
      readExact(fd, buffer, 0, length, size - length);
      return decodeUtf8Bounded(alignUtf8Start(buffer), maxBytes);
    } catch (_error) {
      return "";
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
}

function countNewlines(buffer: Buffer): number {
  let count = 0;
  for (const byte of buffer) {
    if (byte === 0x0a) count++;
  }
  return count;
}

function alignUtf8Start(buffer: Buffer): Buffer {
  let start = 0;
  while (start < buffer.length && (buffer[start] & 0xc0) === 0x80) start++;
  return buffer.subarray(start);
}

function readExact(
  fd: number,
  buffer: Buffer,
  offset: number,
  length: number,
  position: number,
): void {
  let total = 0;
  while (total < length) {
    const count = readSync(
      fd,
      buffer,
      offset + total,
      length - total,
      position + total,
    );
    if (count === 0) throw new Error("Unexpected end of log file");
    total += count;
  }
}

function tailLineBuffersNewestFirst(buffer: Buffer, count: number): Buffer[] {
  if (buffer.length === 0 || count <= 0) return [];

  const result: Buffer[] = [];
  let end = buffer.length;
  if (buffer[end - 1] === 0x0a) end--;

  while (result.length < count && end >= 0) {
    const newline = end > 0 ? buffer.lastIndexOf(0x0a, end - 1) : -1;
    const start = newline + 1;
    let lineEnd = end;
    if (lineEnd > start && buffer[lineEnd - 1] === 0x0d) lineEnd--;
    result.push(buffer.subarray(start, lineEnd));
    if (newline === -1) break;
    end = newline;
  }

  return result;
}

function decodeUtf8Bounded(buffer: Buffer, maxOutputBytes: number): string {
  if (buffer.length === 0 || maxOutputBytes <= 0) return "";

  const decoder = new TextDecoder("utf-8");
  const parts: string[] = [];
  let remaining = maxOutputBytes;

  for (let offset = 0; offset < buffer.length && remaining > 0; ) {
    const end = Math.min(buffer.length, offset + TAIL_CHUNK_BYTES);
    const text = decoder.decode(buffer.subarray(offset, end), {
      stream: end < buffer.length,
    });
    const textBytes = Buffer.byteLength(text);
    if (textBytes <= remaining) {
      parts.push(text);
      remaining -= textBytes;
    } else {
      const prefix = trimIncompleteUtf8Suffix(
        Buffer.from(text).subarray(0, remaining),
      );
      parts.push(prefix.toString("utf-8"));
      remaining = 0;
    }
    offset = end;
  }

  return parts.join("");
}
