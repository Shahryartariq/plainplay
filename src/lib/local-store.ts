/**
 * One JSON value in localStorage, safe to use when storage is blocked, full or
 * holds something unexpected. `sanitize` turns whatever was saved into a T.
 */
export interface LocalStore<T> {
  read(): T;
  write(value: T): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}

export function createLocalStore<T>(key: string, sanitize: (value: unknown) => T): LocalStore<T> {
  let cache: { raw: string | null; value: T } | null = null;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    // Returns the same object until the saved text changes, as useSyncExternalStore needs.
    read() {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        // Storage is blocked.
      }
      if (cache && cache.raw === raw) return cache.value;
      let parsed: unknown;
      try {
        parsed = raw ? JSON.parse(raw) : undefined;
      } catch {
        parsed = undefined;
      }
      cache = { raw, value: sanitize(parsed) };
      return cache.value;
    },
    write(value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Storage is full or blocked. Remembering things is a nice-to-have.
      }
      notify();
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        // Nothing was saved.
      }
      notify();
    },
    subscribe(listener) {
      const onStorage = (e: StorageEvent) => {
        // The key is null when another tab clears everything.
        if (e.key === key || e.key === null) listener();
      };
      listeners.add(listener);
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}
