import { InjectionToken } from '@angular/core';

/** Chave → valor onde o Publicado fica guardado no aparelho (ADR 0021). */
export interface OfflineBackend {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Chaves que começam com `prefix`. */
  keys(prefix: string): Promise<string[]>;
  clear(): Promise<void>;
}

const DB_NAME = 'tramaki-offline';
const STORE = 'entries';

/** IndexedDB com um único store. Erros (cota, modo privado) viram "não salvou", sem quebrar a tela. */
export function indexedDbBackend(factory: IDBFactory): OfflineBackend {
  let opening: Promise<IDBDatabase> | null = null;
  const open = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  const run = async <T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T | undefined> => {
    try {
      const db = await open();
      return await new Promise<T>((resolve, reject) => {
        const request = action(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
      });
    } catch {
      return undefined;
    }
  };
  return {
    get: <T>(key: string) => run<T>('readonly', (store) => store.get(key)),
    set: async (key, value) => void (await run('readwrite', (store) => store.put(value, key))),
    delete: async (key) => void (await run('readwrite', (store) => store.delete(key))),
    keys: async (prefix) => {
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
      return (await run<string[]>('readonly', (store) => store.getAllKeys(range))) ?? [];
    },
    clear: async () => void (await run('readwrite', (store) => store.clear())),
  };
}

/** Em memória: navegador sem IndexedDB e testes unitários (jsdom). */
export function memoryBackend(): OfflineBackend {
  const entries = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(entries.get(key)) as T | undefined,
    set: async (key, value) => void entries.set(key, structuredClone(value)),
    delete: async (key) => void entries.delete(key),
    keys: async (prefix) => [...entries.keys()].filter((key) => key.startsWith(prefix)),
    clear: async () => entries.clear(),
  };
}

export const OFFLINE_BACKEND = new InjectionToken<OfflineBackend>('OFFLINE_BACKEND', {
  providedIn: 'root',
  factory: () =>
    typeof indexedDB === 'undefined' ? memoryBackend() : indexedDbBackend(indexedDB),
});
