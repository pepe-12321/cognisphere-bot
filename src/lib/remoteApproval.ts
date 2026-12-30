import { invokeTauri, isTauri } from './tauri';

export interface RemoteApprovalStart {
  token: string;
  url: string;
  expiresInSecs: number;
}

export interface RemoteApprovalPayload {
  title: string;
  description?: string;
  inputPreview?: string;
  exp?: number;
}

export type RemoteApprovalDecision = 'approved' | 'rejected';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array {
  const base64 =
    value.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function generateRemoteApprovalKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function importKey(keyBase64Url: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    base64UrlToBytes(keyBase64Url),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptRemoteApprovalJson(
  value: unknown,
  keyBase64Url: string,
): Promise<string> {
  const key = await importKey(keyBase64Url);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

export async function decryptRemoteApprovalJson<T>(
  cipherText: string,
  keyBase64Url: string,
): Promise<T> {
  const [ivPart, dataPart] = cipherText.split('.');
  if (!ivPart || !dataPart) throw new Error('El formato de la respuesta cifrada no es válido.');
  const key = await importKey(keyBase64Url);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlToBytes(ivPart) },
    key,
    base64UrlToBytes(dataPart),
  );
  return JSON.parse(decoder.decode(plain)) as T;
}

export async function startRemoteApproval(
  payload: RemoteApprovalPayload,
  ttlSecs = 600,
): Promise<{ token: string; url: string; key: string; expiresInSecs: number }> {
  if (!isTauri()) {
    throw new Error('La aprobación remota E2EE está disponible en la app de escritorio.');
  }
  const key = generateRemoteApprovalKey();
  const encrypted = await encryptRemoteApprovalJson(
    { ...payload, exp: Date.now() + ttlSecs * 1000 },
    key,
  );
  const started = await invokeTauri<RemoteApprovalStart>('remote_approval_start', {
    payload: encrypted,
    ttlSecs,
  });
  return {
    token: started.token,
    url: `${started.url}#k=${key}`,
    key,
    expiresInSecs: started.expiresInSecs,
  };
}

export async function pollRemoteApproval(
  token: string,
  key: string,
): Promise<RemoteApprovalDecision | null> {
  const cipher = await invokeTauri<string | null>('remote_approval_poll', { token });
  if (!cipher) return null;
  const parsed = await decryptRemoteApprovalJson<{ decision?: string }>(cipher, key);
  if (parsed.decision !== 'approved' && parsed.decision !== 'rejected') {
    throw new Error('La decisión remota no es válida.');
  }
  return parsed.decision;
}

export async function stopRemoteApproval(token: string): Promise<void> {
  if (!isTauri()) return;
  await invokeTauri<void>('remote_approval_stop', { token }).catch(() => undefined);
}
