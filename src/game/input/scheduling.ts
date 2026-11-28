export interface Scheduler {
  requestAnimationFrame(callback: (now: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
}

export function createDefaultScheduler(): Scheduler {
  return {
    requestAnimationFrame(cb) {
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(cb);
      }
      const start = Date.now();
      return globalThis.setTimeout(() => cb(start), 16) as unknown as number;
    },
    cancelAnimationFrame(handle) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(handle);
      } else {
        globalThis.clearTimeout(handle);
      }
    },
    setTimeout(cb, delayMs) {
      return globalThis.setTimeout(cb, delayMs) as unknown as number;
    },
    clearTimeout(handle) {
      globalThis.clearTimeout(handle);
    },
  };
}

export class MockScheduler implements Scheduler {
  private rafQueue: Array<{ handle: number; cb: (now: number) => void }> = [];
  private timeoutQueue: Array<{ handle: number; due: number; cb: () => void }> = [];
  private nowMs = 0;
  private nextHandle = 1;

  tick(ms: number): void {
    this.nowMs += ms;
    for (;;) {
      const due = this.timeoutQueue.filter((t) => t.due <= this.nowMs);
      if (due.length === 0) break;
      this.timeoutQueue = this.timeoutQueue.filter((t) => t.due > this.nowMs);
      for (const t of due) {
        t.cb();
      }
    }
  }

  runFrame(): void {
    const queue = [...this.rafQueue];
    this.rafQueue = [];
    for (const item of queue) {
      item.cb(this.nowMs);
    }
  }

  getNow(): number {
    return this.nowMs;
  }

  pendingScheduleCount(): number {
    return this.rafQueue.length + this.timeoutQueue.length;
  }

  requestAnimationFrame(callback: (now: number) => void): number {
    const handle = this.nextHandle++;
    this.rafQueue.push({ handle, cb: callback });
    return handle;
  }

  cancelAnimationFrame(handle: number): void {
    this.rafQueue = this.rafQueue.filter((q) => q.handle !== handle);
  }

  setTimeout(callback: () => void, delayMs: number): number {
    const handle = this.nextHandle++;
    this.timeoutQueue.push({ handle, due: this.nowMs + delayMs, cb: callback });
    return handle;
  }

  clearTimeout(handle: number): void {
    this.timeoutQueue = this.timeoutQueue.filter((t) => t.handle !== handle);
  }
}