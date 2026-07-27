/**
 * Cache generica con TTL e invalidazione. Driver di default **in-memory**;
 * l'interfaccia è compatibile con un adapter Redis (stessi metodi async) da
 * innestare in produzione senza cambiare i chiamanti.
 */

export interface Cache<V> {
  get(key: string): Promise<V | undefined>;
  set(key: string, value: V, ttlMs?: number): Promise<void>;
  invalidate(key: string): Promise<void>;
  clear(): Promise<void>;
}

interface Entry<V> {
  value: V;
  expiresAt: number; // 0 = mai
}

export class InMemoryCache<V> implements Cache<V> {
  private store = new Map<string, Entry<V>>();
  private readonly defaultTtlMs: number;
  constructor(defaultTtlMs = 5 * 60 * 1000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  async get(key: string): Promise<V | undefined> {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.expiresAt !== 0 && Date.now() >= e.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return e.value;
  }

  async set(key: string, value: V, ttlMs = this.defaultTtlMs): Promise<void> {
    this.store.set(key, { value, expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0 });
  }

  async invalidate(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}
