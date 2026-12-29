import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SESSION_STORAGE_KEY } from './constants';
import type { OAuthProvider } from './oauth';
import { getSupabaseAuthStorage } from './sessionStore';

export interface SupabaseConfigCheck {
  configured: boolean;
  url: string;
  error: string | null;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function validateKey(key: string): string | null {
  if (!key) return 'Falta la publishable key (o anon key) de Supabase.';
  if (/service_role/i.test(key)) {
    return 'La clave configurada parece ser service_role. Nunca uses una clave secreta en la app.';
  }
  const payload = decodeJwtPayload(key);
  if (payload?.role === 'service_role') {
    return 'La clave configurada es service_role. Usa únicamente la publishable/anon key.';
  }
  return null;
}

function readConfig(): SupabaseConfigCheck {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const rawKey = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();

  if (!rawUrl || !rawKey) {
    return {
      configured: false,
      url: '',
      error: 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en tu archivo .env.local.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { configured: false, url: '', error: 'VITE_SUPABASE_URL no es una URL válida.' };
  }

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHostname(parsed.hostname))) {
    return {
      configured: false,
      url: '',
      error: 'VITE_SUPABASE_URL debe usar https:// (o http://localhost para desarrollo local).',
    };
  }

  const keyError = validateKey(rawKey);
  if (keyError) return { configured: false, url: '', error: keyError };

  return { configured: true, url: `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}`, error: null };
}

export const supabaseConfig = readConfig();

function createSupabaseClient(): SupabaseClient | null {
  if (!supabaseConfig.configured) return null;
  const key = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();

  try {
    return createClient(supabaseConfig.url, key, {
      auth: {
        storage: getSupabaseAuthStorage(),
        storageKey: SESSION_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
      global: {
        headers: {
          'x-application-name': 'cognisphere-bot',
        },
      },
    });
  } catch (error) {
    console.error('[Cognisphere] No se pudo inicializar Supabase.', error);
    return null;
  }
}

export const supabase: SupabaseClient | null = createSupabaseClient();
export const isSupabaseConfigured = supabase !== null;

export type OAuthProviderAvailability = Record<OAuthProvider, boolean>;

/** Extrae los proveedores OAuth habilitados de la respuesta de `/auth/v1/settings`. */
export function parseOAuthProviderAvailability(payload: unknown): OAuthProviderAvailability {
  const record =
    payload && typeof payload === 'object' ? (payload as { external?: unknown }).external : null;
  const external =
    record && typeof record === 'object' ? (record as Record<string, unknown>) : {};
  return {
    google: external.google === true,
    github: external.github === true,
  };
}

/**
 * Consulta los proveedores OAuth habilitados en el proyecto de Supabase.
 * Evita abrir el navegador hacia un proveedor que aún no está configurado.
 */
export async function fetchOAuthProviderAvailability(): Promise<OAuthProviderAvailability> {
  if (!supabaseConfig.configured) throw new Error('Supabase no está configurado.');
  const key = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();

  let response: Response;
  try {
    response = await fetch(`${supabaseConfig.url}/auth/v1/settings`, {
      method: 'GET',
      headers: { apikey: key, Accept: 'application/json' },
    });
  } catch {
    throw new Error('Failed to fetch');
  }
  if (!response.ok) {
    throw new Error(`Supabase settings error ${response.status}`);
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return parseOAuthProviderAvailability(payload);
}
