import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadModule() {
  vi.resetModules();
  return import('./supabase');
}

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('configuración de Supabase', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('muestra la app sin configurar si faltan las variables de entorno', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(false);
    expect(mod.supabase).toBeNull();
    expect(mod.supabaseConfig.error).toContain('VITE_SUPABASE_URL');
  });

  it('rechaza claves que contengan service_role', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'service_role_clave_secreta');

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(false);
    expect(mod.supabase).toBeNull();
    expect(mod.supabaseConfig.error).toMatch(/service_role/);
  });

  it('rechaza un JWT con role service_role en el payload', async () => {
    const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
      role: 'service_role',
    })}.firma-demo`;
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', token);

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(false);
    expect(mod.supabaseConfig.error).toMatch(/service_role/);
  });

  it('exige https fuera de localhost', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_demo');

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(false);
    expect(mod.supabaseConfig.error).toContain('https://');
  });

  it('acepta http://localhost para desarrollo local', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:54321/');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_demo');

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(true);
    expect(mod.supabase).not.toBeNull();
    expect(mod.supabaseConfig.url).toBe('http://localhost:54321');
    expect(mod.supabaseConfig.error).toBeNull();
  });

  it('acepta una URL https con publishable key y normaliza la barra final', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co/');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_demo_key');

    const mod = await loadModule();
    expect(mod.isSupabaseConfigured).toBe(true);
    expect(mod.supabase).not.toBeNull();
    expect(mod.supabaseConfig.url).toBe('https://demo.supabase.co');
    expect(mod.supabaseConfig.error).toBeNull();
  });

  it('interpreta los proveedores OAuth habilitados de /auth/v1/settings', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_demo');

    const mod = await loadModule();
    expect(
      mod.parseOAuthProviderAvailability({
        external: { google: true, github: true, email: true },
      }),
    ).toEqual({ google: true, github: true });
    expect(mod.parseOAuthProviderAvailability({ external: { google: 'true' } })).toEqual({
      google: false,
      github: false,
    });
    expect(mod.parseOAuthProviderAvailability(null)).toEqual({
      google: false,
      github: false,
    });
  });
});
