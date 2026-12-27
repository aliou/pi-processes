import { close, fstatSync, ftruncate, openSync, write } from "node:fs";

const WRITE_BATCH_BYTES = 256 * 1024;
const HIGH_WATER_MARK_BYTES = 64 * 1024;

type QueueEntry = string | Buffer | null;

export class ProcessLogWriter {
  private readonly fd: number;
  private readonly marker: Buffer;
  private readonly maxFileBytes: number;
  private projectedBytes: number;
  private publishedBytes = 0;

  markPublished(): void {
    this.publishedBytes = this.projectedBytes;
  }

  get publishedEnd(): number {
    return this.publishedBytes;
  }
  private queue: QueueEntry[] = [];
  private pendingBytes = 0;
  private running = false;
  private acceptsWrites = true;
  private discarded = false;
  private failed = false;
  private closePromise: Promise<void> | null = null;
  private idleWaiters: Array<() => void> = [];
  private drainWaiters: Array<() => void> = [];

  constructor(file: string, marker: string, maxFileBytes: number) {
    this.fd = openSync(file, "a");
    this.marker = Buffer.from(marker);
    this.maxFileBytes = maxFileBytes;
    this.projectedBytes = fstatSync(this.fd).size;
  }

  append(data: string | Buffer): void {
    if (!this.acceptsWrites || this.failed) return;

    const chunk = typeof data === "string" ? data : Buffer.from(data);
    const chunkBytes =
      typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
    if (this.projectedBytes + chunkBytes > this.maxFileBytes) {
      this.queue.push(null);
      this.projectedBytes = this.marker.length;
      // The previous window's byte positions do not apply after rotation.
      this.publishedBytes = 0;
    }
    this.queue.push(chunk);
    this.projectedBytes += chunkBytes;
    this.pendingBytes += chunkBytes;
    void this.drain();
  }

  shouldPause(): boolean {
    return this.pendingBytes >= HIGH_WATER_MARK_BYTES;
  }

  waitForDrain(): Promise<void> {
    if (!this.shouldPause()) return Promise.resolve();
    return new Promise((resolve) => {
      this.drainWaiters.push(resolve);
    });
  }

  flush(): Promise<void> {
    if (!this.running && this.queue.length === 0) return Promise.resolve();
    const flushed = new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve);
    });
    void this.drain();
    return flushed;
  }

  async finish(): Promise<void> {
    this.acceptsWrites = false;
    await this.flush();
    await this.closeDescriptor();
  }

  discard(): void {
    this.acceptsWrites = false;
    this.discarded = true;
    this.queue = [];
    this.pendingBytes = 0;
    this.resolveDrainWaiters();
    this.resolveIdleWaitersIfIdle();
    if (!this.running) void this.closeDescriptor();
  }

  private async drain(): Promise<void> {
    if (this.running || this.discarded || this.failed) return;
    if (this.queue.length === 0) return;

    this.running = true;
    try {
      while (this.queue.length > 0 && !this.discarded && !this.failed) {
        const entry = this.queue.shift();
        if (entry === null) {
          const reset = await this.reset();
          if (!reset) break;
          continue;
        }
        if (entry) await this.writeBatch(entry);
      }
    } finally {
      this.running = false;
      this.resolveDrainWaitersIfReady();
      this.resolveIdleWaitersIfIdle();
      if (this.discarded) void this.closeDescriptor();
    }
  }

  private async reset(): Promise<boolean> {
    const truncated = await truncateDescriptor(this.fd);
    if (!truncated) {
      this.fail();
      return false;
    }
    const marked = await writeAll(this.fd, this.marker);
    if (!marked) {
      this.fail();
      return false;
    }
    return true;
  }

  private async writeBatch(first: string | Buffer): Promise<void> {
    const chunks = [first];
    let batchBytes =
      typeof first === "string" ? Buffer.byteLength(first) : first.length;
    while (this.queue.length > 0 && this.queue[0] !== null) {
      const next = this.queue[0];
      if (!next || batchBytes + next.length > WRITE_BATCH_BYTES) break;
      chunks.push(next);
      batchBytes +=
        typeof next === "string" ? Buffer.byteLength(next) : next.length;
      this.queue.shift();
    }

    const batch = batchBuffer(chunks);
    const written = await writeAll(this.fd, batch);
    this.pendingBytes -= batchBytes;
    if (!written) this.fail();
  }

  private fail(): void {
    this.failed = true;
    this.queue = [];
    this.pendingBytes = 0;
    this.resolveDrainWaiters();
  }

  private resolveDrainWaitersIfReady(): void {
    if (this.shouldPause()) return;
    this.resolveDrainWaiters();
  }

  private resolveDrainWaiters(): void {
    const waiters = this.drainWaiters;
    this.drainWaiters = [];
    for (const resolve of waiters) resolve();
  }

  private resolveIdleWaitersIfIdle(): void {
    if (
      this.running ||
      (this.queue.length > 0 && !this.discarded && !this.failed)
    ) {
      return;
    }
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  private closeDescriptor(): Promise<void> {
    this.closePromise ??= closeFile(this.fd);
    return this.closePromise;
  }
}

function batchBuffer(chunks: Array<string | Buffer>): Buffer {
  if (chunks.every((chunk) => typeof chunk === "string")) {
    return Buffer.from(chunks.join(""));
  }
  return Buffer.concat(
    chunks.map((chunk) =>
      typeof chunk === "string" ? Buffer.from(chunk) : chunk,
    ),
  );
}

function truncateDescriptor(fd: number): Promise<boolean> {
  return new Promise((resolve) => {
    ftruncate(fd, 0, (error) => resolve(error === null));
  });
}

function writeAll(fd: number, data: Buffer): Promise<boolean> {
  return writeFrom(fd, data, 0);
}

function writeFrom(fd: number, data: Buffer, offset: number): Promise<boolean> {
  return new Promise((resolve) => {
    write(
      fd,
      data,
      offset,
      data.length - offset,
      null,
      (error, bytesWritten) => {
        if (error) {
          resolve(false);
          return;
        }
        const nextOffset = offset + bytesWritten;
        if (nextOffset === data.length) {
          resolve(true);
          return;
        }
        if (bytesWritten === 0) {
          resolve(false);
          return;
        }
        resolve(writeFrom(fd, data, nextOffset));
      },
    );
  });
}

function closeFile(fd: number): Promise<void> {
  return new Promise((resolve) => {
    close(fd, () => resolve());
  });
}
