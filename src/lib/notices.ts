export type NoticeTone = 'error' | 'info' | 'success';

export const NOTICE_EVENT = 'cognisphere:notice';

let lastNotice: { key: string; at: number } = { key: '', at: 0 };

/** Aviso global desde capas sin acceso directo al ToastProvider (store, proveedores). */
export function notifyGlobal(
  tone: NoticeTone,
  message: string,
  options: { key?: string; cooldownMs?: number } = {},
): void {
  const key = options.key ?? `${tone}:${message}`;
  const cooldown = options.cooldownMs ?? 2500;
  const now = Date.now();
  if (key === lastNotice.key && now - lastNotice.at < cooldown) return;
  lastNotice = { key, at: now };
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(
    new CustomEvent(NOTICE_EVENT, { detail: { tone, message } }),
  );
}
