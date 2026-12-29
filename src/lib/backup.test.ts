import { describe, expect, it } from 'vitest';
import { createWorkspaceBackup, parseWorkspaceBackup } from './backup';
import type { UserWorkspace } from '../types';

const workspace: UserWorkspace = {
  initialized: true,
  agents: [],
  conversations: [],
  activeAgentId: null,
  activeConversationByAgent: {},
  project: null,
};

describe('backup · formato de copia de seguridad', () => {
  it('crea una copia identificada por usuario y la vuelve a parsear', () => {
    const backup = createWorkspaceBackup('user-1', workspace);
    expect(backup.format).toBe('cognisphere-backup');
    expect(backup.version).toBe(1);
    expect(backup.userId).toBe('user-1');
    expect(parseWorkspaceBackup(JSON.stringify(backup))).toEqual(backup);
  });

  it('rechaza archivos que no son copias válidas', () => {
    expect(() => parseWorkspaceBackup('no-json')).toThrow(/JSON/);
    expect(() => parseWorkspaceBackup(JSON.stringify({ format: 'otra-cosa', version: 1 }))).toThrow(
      /compatible/,
    );
    expect(() =>
      parseWorkspaceBackup(
        JSON.stringify({
          format: 'cognisphere-backup',
          version: 1,
          userId: '',
          workspace,
        }),
      ),
    ).toThrow(/propietario/);
    expect(() =>
      parseWorkspaceBackup(
        JSON.stringify({
          format: 'cognisphere-backup',
          version: 1,
          userId: 'user-1',
          workspace: null,
        }),
      ),
    ).toThrow(/espacio de trabajo/);
  });
});
