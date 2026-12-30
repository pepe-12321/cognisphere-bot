import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('window', {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  },
});

const {
  BYOK_PRESETS,
  deleteByokAccount,
  detectByokProvider,
  detectTask,
  getByokPreset,
  loadByokAccounts,
  parseModelsText,
  rankByokCandidates,
  resetRouterCursorForTests,
  saveByokAccount,
  scoreModelForTask,
} = await import('./byok');

describe('BYOK · presets y router automático', () => {
  beforeEach(() => {
    store.clear();
    resetRouterCursorForTests();
  });

  it('incluye presets de múltiples proveedores y un preset personalizado', () => {
    const ids = BYOK_PRESETS.map((preset) => preset.id);
    expect(ids).toContain('openrouter');
    expect(ids).toContain('openai');
    expect(ids).toContain('anthropic');
    expect(ids).toContain('gemini');
    expect(ids).toContain('groq');
    expect(ids).toContain('ollama');
    expect(ids).toContain('custom');
    for (const preset of BYOK_PRESETS) {
      if (preset.id === 'custom') continue;
      expect(
        preset.baseUrl.startsWith('https://') || preset.baseUrl.startsWith('http://localhost'),
      ).toBe(true);
      expect(preset.models.length).toBeGreaterThan(0);
    }
    expect(getByokPreset('openrouter').baseUrl).toBe('https://openrouter.ai/api/v1');
    expect(getByokPreset('nope').id).toBe('custom');
  });

  it('detecta el proveedor por prefijo de API key', () => {
    expect(detectByokProvider('sk-or-v1-abc123')).toBe('openrouter');
    expect(detectByokProvider('sk-ant-api03-abc123')).toBe('anthropic');
    expect(detectByokProvider('sk-proj-abc123')).toBe('openai');
    expect(detectByokProvider('AIzaSyA123456789012345678901234567890')).toBe('gemini');
    expect(detectByokProvider('gsk_123456789012345678901234')).toBe('groq');
    expect(detectByokProvider('xai-1234567890abcdef')).toBe('xai');
    expect(detectByokProvider('sk-ambiguous-key')).toBeNull();
    expect(detectByokProvider('')).toBeNull();
  });

  it('clasifica tareas y ordena modelos según el tipo de tarea', () => {
    const review = detectTask(
      { name: 'Revisor', systemPrompt: 'Encuentras bugs y riesgos de seguridad.' },
      'Revisa este archivo',
    );
    expect(review).toBe('review');
    const plan = detectTask(
      { name: 'Arquitecto', systemPrompt: 'Diseñas sistemas y planes.' },
      'Plan de migración',
    );
    expect(plan).toBe('plan');
    const code = detectTask({ name: 'Dev', systemPrompt: 'Ayuda general' }, 'Escribe una función en TypeScript');
    expect(code).toBe('code');
    expect(detectTask({ name: 'Chat', systemPrompt: 'Responde en español' }, 'Hola, ¿qué tal?')).toBe(
      'general',
    );
    expect(
      detectTask(
        { name: 'Ayudante', description: 'Revisas bugs y seguridad del backend', systemPrompt: '' },
        'Mira esto',
      ),
    ).toBe('review');
    expect(scoreModelForTask('claude-opus-4-1', 'review')).toBeGreaterThan(
      scoreModelForTask('claude-haiku-4-5', 'review'),
    );
    expect(scoreModelForTask('openrouter/auto', 'code')).toBeGreaterThan(5);
  });

  it('reparte candidatos entre proveedores y rota en empate', () => {
    const base = {
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      hasKey: true,
      keyHint: '••••1234',
      enabled: true,
      createdAt: '0',
    };
    const accounts = [
      { ...base, id: 'a', name: 'Cuenta A', models: ['gpt-5'] },
      { ...base, id: 'b', name: 'Cuenta B', providerId: 'custom', models: ['gpt-5'] },
    ];
    const ranked0 = rankByokCandidates(accounts, 'review', 0);
    const ranked1 = rankByokCandidates(accounts, 'review', 1);
    expect(ranked0).toHaveLength(2);
    expect(new Set(ranked0.map((candidate) => candidate.account.id))).toEqual(new Set(['a', 'b']));
    expect(ranked0[0].account.id).not.toBe(ranked1[0].account.id);
    expect(rankByokCandidates([{ ...accounts[0], enabled: false }], 'review')).toEqual([]);
  });

  it('parsea modelos desde texto libre', () => {
    expect(parseModelsText('gpt-4o-mini, gpt-4o\ngpt-4o-mini\n\n')).toEqual([
      'gpt-4o-mini',
      'gpt-4o',
    ]);
  });

  it('en modo navegador guarda, lista sin exponer la clave, desactiva y elimina', async () => {
    const created = await saveByokAccount('user-1', {
      providerId: 'custom',
      name: 'Mi proveedor',
      baseUrl: 'https://example.com/v1/',
      apiKey: 'clave-super-secreta-1234',
      models: ['modelo-a', 'modelo-b'],
      enabled: true,
    });
    expect(created.id).toBeTruthy();
    expect(created.baseUrl).toBe('https://example.com/v1');
    expect(created.hasKey).toBe(true);
    expect(created.keyHint).toBe('••••1234');
    expect(JSON.stringify(created)).not.toContain('clave-super-secreta');
    const listed = await loadByokAccounts('user-1');
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe('Mi proveedor');
    expect(await loadByokAccounts('user-2')).toEqual([]);

    await saveByokAccount('user-1', {
      id: created.id,
      providerId: 'custom',
      name: 'Mi proveedor',
      baseUrl: 'https://example.com/v1',
      models: ['modelo-a'],
      enabled: false,
    });
    expect((await loadByokAccounts('user-1'))[0].enabled).toBe(false);
    await deleteByokAccount('user-1', created.id);
    expect(await loadByokAccounts('user-1')).toEqual([]);
  });
});
