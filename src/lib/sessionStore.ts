import type { SupportedStorage } from '@supabase/supabase-js';
import { invokeTauri, isTauri } from './tauri';

/**
 * Almacenamiento de la sesión de Supabase Auth.
 *
 * En Tauri se guarda en un archivo dedicado dentro del directorio de datos de
 * la app con permisos 0600 (propietario: lectura/escritura). El archivo es un
 * mapa JSON llave → valor porque Supabase también guarda ahí el verificador
 * PKCE además de la sesión. En navegador (desarrollo) usa localStorage.
 */

let tauriCache: Record<string, string> | null = null;
let loadPromise: Promise<Record<string, string>> | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function loadTauriMap(): Promise<Record<string, string>> {
  if (tauriCache) return tauriCache;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const raw = await invokeTauri<string | null>('load_auth_session');
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            tauriCache = parsed as Record<string, string>;
          }
        }
      } catch (error) {
        console.error('[Cognisphere] No se pudo leer la sesión local.', error);
      }
      tauriCache ??= {};
      return tauriCache;
    })();
  }
  return loadPromise;
}

function persistTauriMap(): Promise<void> {
  const snapshot = JSON.stringify(tauriCache ?? {});
  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      try {
        await invokeTauri<void>('save_auth_session', { contents: snapshot });
      } catch (error) {
        console.error('[Cognisphere] No se pudo guardar la sesión local.', error);
      }
    });
  return writeChain;
}

const tauriSessionStorage: SupportedStorage = {
  async getItem(key: string): Promise<string | null> {
    const map = await loadTauriMap();
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    const map = await loadTauriMap();
    map[key] = value;
    await persistTauriMap();
  },
  async removeItem(key: string): Promise<void> {
    const map = await loadTauriMap();
    delete map[key];
    await persistTauriMap();
  },
};

const browserSessionStorage: SupportedStorage = {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      console.error('[Cognisphere] No se pudo guardar la sesión en localStorage.', error);
    }
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      console.error('[Cognisphere] No se pudo limpiar la sesión de localStorage.', error);
    }
  },
};

export function getSupabaseAuthStorage(): SupportedStorage {
  return isTauri() ? tauriSessionStorage : browserSessionStorage;
}
