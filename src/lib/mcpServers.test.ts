import { describe, expect, it } from 'vitest';
import {
  MCP_PRESETS,
  getMcpPresetStatus,
  mcpWireToolName,
  parseArgsText,
  parseKeyValueText,
} from './mcpServers';

describe('mcpServers · parsers de configuración', () => {
  it('parsea argumentos respetando comillas y escapes', () => {
    expect(parseArgsText('-y @playwright/mcp@latest --headless')).toEqual([
      '-y',
      '@playwright/mcp@latest',
      '--headless',
    ]);
    expect(parseArgsText('"/home/user/My Folder/server.js" --flag \'valor con espacios\'')).toEqual([
      '/home/user/My Folder/server.js',
      '--flag',
      'valor con espacios',
    ]);
    expect(parseArgsText('"dice \\"hola\\""')).toEqual(['dice "hola"']);
    expect(parseArgsText('   ')).toEqual([]);
  });

  it('parsea variables y cabeceras clave=valor ignorando líneas inválidas', () => {
    expect(parseKeyValueText('API_KEY=abc\nTOKEN = x=y\nsin_igual\n= vacio')).toEqual({
      API_KEY: 'abc',
      TOKEN: 'x=y',
    });
  });

  it('expone el catálogo de presets con estados claros', () => {
    const ids = MCP_PRESETS.map((preset) => preset.id);
    for (const expected of [
      'sequential-thinking',
      'memory',
      'brave-search',
      'postgres',
      'sqlite',
      'github',
      'github-issues',
      'linear',
      'notion',
      'slack',
      'discord',
      'telegram',
      'computer-use',
    ]) {
      expect(ids).toContain(expected);
    }
    expect(getMcpPresetStatus(MCP_PRESETS.find((preset) => preset.id === 'memory')!)).toBe('available');
    expect(getMcpPresetStatus(MCP_PRESETS.find((preset) => preset.id === 'brave-search')!)).toBe('requires_key');
    expect(getMcpPresetStatus(MCP_PRESETS.find((preset) => preset.id === 'linear')!)).toBe('coming_soon');
    expect(getMcpPresetStatus(MCP_PRESETS.find((preset) => preset.id === 'postgres')!)).toBe('coming_soon');
  });

  it('genera nombres de herramienta válidos y acotados a 64 caracteres', () => {
    const wire = mcpWireToolName('mcp_1234567890abcdef', 'very/long.tool-name');
    expect(wire.startsWith('mcp__')).toBe(true);
    expect(wire.length).toBeLessThanOrEqual(64);
    expect(wire).not.toMatch(/[^a-zA-Z0-9_-]/);
  });
});
