import {
  closeSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trimIncompleteUtf8Suffix } from "../utils/buffer";
import type { ProcessLogPaths } from "./internal-types";
import { MAX_LOG_FILE_BYTES, MAX_TAIL_READ_BYTES } from "./limits";
import { ProcessLogWriter } from "./process-log-writer";

const TAIL_CHUNK_BYTES = 64 * 1024;
const MAX_FULL_FILE_BYTES = MAX_TAIL_READ_BYTES * 8;
const TAIL_TRUNCATION_PREFIX = "[… truncated] ";
const STDOUT_TRUNCATION_MARKER =
  "[log truncated at 64 MB — earlier output discarded]\n";
const STDERR_TRUNCATION_MARKER =
  "[log truncated at 64 MB — earlier output discarded]\n";
const COMBINED_TRUNCATION_MARKER =
  "2:[log truncated at 64 MB — earlier output discarded]\n";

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
 */
export class ProcessLogStore {
  private logDir: string | null = null;
  private readonly explicitLogDir: string | undefined;
  private readonly maxFileBytes: number;
  private readonly writers = new Map<string, ProcessLogWriter>();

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

    const paths = { stdoutFile, stderrFile, combinedFile };
    try {
      this.writers.set(
        stdoutFile,
        new ProcessLogWriter(
          stdoutFile,
          STDOUT_TRUNCATION_MARKER,
          this.maxFileBytes,
        ),
      );
      this.writers.set(
        stderrFile,
        new ProcessLogWriter(
          stderrFile,
          STDERR_TRUNCATION_MARKER,
          this.maxFileBytes,
        ),
      );
      this.writers.set(
        combinedFile,
        new ProcessLogWriter(
          combinedFile,
          COMBINED_TRUNCATION_MARKER,
          this.maxFileBytes,
        ),
      );
    } catch (error) {
      this.discardWriters(paths);
      throw error;
    }

    return paths;
  }

  appendStdout(file: string, data: Buffer): void {
    this.writers.get(file)?.append(data);
  }

  appendStderr(file: string, data: Buffer): void {
    this.writers.get(file)?.append(data);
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
    this.writers.get(file)?.append(data);
  }

  appendErrorLine(file: string, message: string): void {
    this.writers.get(file)?.append(`${message}\n`);
  }

  flush(paths: ProcessLogPaths): Promise<void> {
    return Promise.all(
      this.writersFor(paths).map((writer) => writer.flush()),
    ).then(() => undefined);
  }

  finish(paths: ProcessLogPaths): Promise<void> {
    return Promise.all(
      this.writersFor(paths).map((writer) => writer.finish()),
    ).then(() => undefined);
  }

  shouldPause(paths: ProcessLogPaths, source: "stdout" | "stderr"): boolean {
    const rawFile = source === "stdout" ? paths.stdoutFile : paths.stderrFile;
    return Boolean(
      this.writers.get(rawFile)?.shouldPause() ||
        this.writers.get(paths.combinedFile)?.shouldPause(),
    );
  }

  waitForDrain(
    paths: ProcessLogPaths,
    source: "stdout" | "stderr",
  ): Promise<void> {
    const rawFile = source === "stdout" ? paths.stdoutFile : paths.stderrFile;
    return Promise.all([
      this.writers.get(rawFile)?.waitForDrain(),
      this.writers.get(paths.combinedFile)?.waitForDrain(),
    ]).then(() => undefined);
  }

  markCombinedPublished(file: string): void {
    this.writers.get(file)?.markPublished();
  }

  readTailLines(filePath: string, lines: number, end = Infinity): string[] {
    if (lines <= 0) return [];

    let fd: number | undefined;
    try {
      fd = openSync(filePath, "r");
      const size = Math.min(fstatSync(fd).size, end);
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
    options?: { publishedOnly?: boolean },
  ): Array<{ type: "stdout" | "stderr"; text: string }> {
    const end = options?.publishedOnly
      ? this.writers.get(combinedFile)?.publishedEnd
      : undefined;
    const rawLines = this.readTailLines(combinedFile, tailLines, end);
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
    try {
      return {
        stdout: statSync(paths.stdoutFile).size,
        stderr: statSync(paths.stderrFile).size,
      };
    } catch (_error) {
      return { stdout: 0, stderr: 0 };
    }
  }

  removeLogs(paths: ProcessLogPaths): void {
    this.discardWriters(paths);
    try {
      rmSync(paths.stdoutFile, { force: true });
      rmSync(paths.stderrFile, { force: true });
      rmSync(paths.combinedFile, { force: true });
    } catch (_error) {
      void _error; // Intentionally ignored
    }
  }

  cleanup(): void {
    for (const writer of this.writers.values()) writer.discard();
    this.writers.clear();
    if (!this.logDir) return;
    try {
      rmSync(this.logDir, { recursive: true, force: true });
    } catch (_error) {
      void _error; // Intentionally ignored
    }
    this.logDir = null;
  }

  [Symbol.dispose](): void {
    this.cleanup();
  }

  private writersFor(paths: ProcessLogPaths): ProcessLogWriter[] {
    return [paths.stdoutFile, paths.stderrFile, paths.combinedFile].flatMap(
      (file) => {
        const writer = this.writers.get(file);
        return writer ? [writer] : [];
      },
    );
  }

  private discardWriters(paths: ProcessLogPaths): void {
    for (const file of [
      paths.stdoutFile,
      paths.stderrFile,
      paths.combinedFile,
    ]) {
      this.writers.get(file)?.discard();
      this.writers.delete(file);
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
