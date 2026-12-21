/**
 * Vitest setup: make `localStorage` usable in jsdom component tests.
 *
 * Node >= 22 defines an experimental `localStorage` global that evaluates to
 * undefined unless `--localstorage-file` is passed, and it shadows jsdom's
 * real storage inside vitest's VM context (jsdom itself is fine — a bare
 * JSDOM with the default URL provides Storage). Component tests persist
 * workloads through localStorage, so provide an in-memory implementation
 * whenever the host global is missing or inert. No-op for node-environment
 * tests, which never touch storage.
 */
if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  const memoryLocalStorage = {
    get length(): number {
      return store.size;
    },
    key(index: number): string | null {
      return [...store.keys()][index] ?? null;
    },
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: memoryLocalStorage,
    writable: true,
    configurable: true,
  });
}
