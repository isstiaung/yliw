import type { RateLimiter, RecordNote, WallpaperStore } from './wallpaper';

/** Cloudflare KV, in memory: for the tests, and for the server the browser tests run against. */
export class MemoryStore implements WallpaperStore {
  readonly records = new Map<string, { value: ArrayBuffer; metadata: RecordNote; expirationTtl: number }>();

  async getWithMetadata(key: string) {
    const record = this.records.get(key);
    return record ? { value: record.value.slice(0), metadata: record.metadata } : { value: null, metadata: null };
  }

  async put(key: string, value: ArrayBuffer | ArrayBufferView, options: { expirationTtl: number; metadata: RecordNote }) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    this.records.set(key, { value: bytes.slice().buffer, ...options });
  }

  async delete(key: string) {
    this.records.delete(key);
  }
}

/** Allows `limit` calls for each key, then refuses until reset. */
export class MemoryLimiter implements RateLimiter {
  private counts = new Map<string, number>();
  constructor(private readonly max: number) {}

  async limit({ key }: { key: string }) {
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return { success: count <= this.max };
  }

  reset() {
    this.counts.clear();
  }
}
