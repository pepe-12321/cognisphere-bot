import { describe, expect, it } from 'vitest';
import {
  getOpenCodeMcpStatus,
  openCodeToolKind,
  openCodeToolTarget,
} from './opencode';

describe('opencode', () => {
  it('en navegador devuelve un aviso controlado para el estado MCP', async () => {
    const status = await getOpenCodeMcpStatus('/tmp/proyecto');
    expect(status.servers).toEqual([]);
    expect(status.configFiles).toEqual([]);
    expect(status.warnings.length).toBeGreaterThan(0);
  });

  it('clasifica herramientas y objetivos de OpenCode', () => {
    expect(openCodeToolKind('bash')).toBe('run_command');
    expect(openCodeToolKind('edit')).toBe('write_file');
    expect(openCodeToolKind('grep')).toBe('search');
    expect(openCodeToolKind('custom_tool')).toBe('generic');
    expect(openCodeToolTarget({ filePath: 'src/app.ts', command: 'ls' })).toBe('ls');
    expect(openCodeToolTarget({ filePath: 'src/app.ts' })).toBe('src/app.ts');
    expect(openCodeToolTarget(null)).toBeUndefined();
  });
});
