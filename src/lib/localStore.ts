import type { StateStorage } from 'zustand/middleware';
import { notifyGlobal } from './notices';
import { invokeTauri, isTauri } from './tauri';

/**
 * Persistencia del espacio de trabajo (agentes + conversaciones).
 *
 * - En Tauri: archivo JSON en el directorio de datos locales de la app,
 *   escrito por comandos Rust con permisos 0600. Nunca sale del dispositivo.
 * - En navegador (solo desarrollo): localStorage.
 *
 * Las escrituras en Tauri se agrupan para no golpear el disco en cada token
 * durante el streaming.
 */

const WRITE_DEBOUNCE_MS = 420;

let pendingValue: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let writeChain: Promise<void> = Promise.resolve();

function flushPending(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (pendingValue === null) return writeChain;

  const value = pendingValue;
  pendingValue = null;

  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      try {
        await invokeTauri<void>('save_local_store', { contents: value });
      } catch (error) {
        console.error('[Cognisphere] No se pudo guardar el almacenamiento local.', error);
        const detail = error instanceof Error ? error.message : String(error ?? '');
        const extra = (detail || 'Revisa el espacio en disco y los permisos.')
          .replace(/\s+/g, ' ')
          .slice(0, 200);
        notifyGlobal('error', `No se pudieron guardar los cambios locales. ${extra}`, {
          key: 'persistence-error',
          cooldownMs: 9000,
        });
      }
    });

  return writeChain;
}

function scheduleWrite(value: string): void {
  pendingValue = value;
  if (debounceTimer) return;
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void flushPending();
  }, WRITE_DEBOUNCE_MS);
}

const tauriWorkspaceStorage: StateStorage = {
  async getItem(_name: string): Promise<string | null> {
    await flushPending();
    const result = await invokeTauri<string | null>('load_local_store');
    return typeof result === 'string' && result.length > 0 ? result : null;
  },
  setItem(_name: string, value: string): void {
    scheduleWrite(value);
  },
  async removeItem(_name: string): Promise<void> {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pendingValue = null;
    await writeChain.catch(() => undefined);
    await invokeTauri<void>('clear_local_store');
  },
};

const browserWorkspaceStorage: StateStorage = {
  getItem(name: string): string | null {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name: string, value: string): void {
    try {
      window.localStorage.setItem(name, value);
    } catch (error) {
      console.error('[Cognisphere] No se pudo guardar en localStorage.', error);
    }
  },
  removeItem(name: string): void {
    try {
      window.localStorage.removeItem(name);
    } catch (error) {
      console.error('[Cognisphere] No se pudo limpiar localStorage.', error);
    }
  },
};

export function getWorkspaceStorage(): StateStorage {
  return isTauri() ? tauriWorkspaceStorage : browserWorkspaceStorage;
}

/** Fuerza el volcado de cambios pendientes (p. ej. al ocultar la ventana). */
export function flushLocalStore(): void {
  if (isTauri()) void flushPending();
}
