import type { UserWorkspace } from '../types';
import { invokeTauri, isTauri } from './tauri';

export interface WorkspaceBackup {
  format: 'cognisphere-backup';
  version: 1;
  userId: string;
  exportedAt: string;
  workspace: UserWorkspace;
}

export function createWorkspaceBackup(userId: string, workspace: UserWorkspace): WorkspaceBackup {
  return {
    format: 'cognisphere-backup',
    version: 1,
    userId,
    exportedAt: new Date().toISOString(),
    workspace,
  };
}

export function parseWorkspaceBackup(raw: string): WorkspaceBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('La copia descifrada no contiene un JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El contenido de la copia no es válido.');
  }
  const candidate = parsed as Partial<WorkspaceBackup>;
  if (candidate.format !== 'cognisphere-backup' || candidate.version !== 1) {
    throw new Error('El archivo no es una copia de Cognisphere compatible.');
  }
  if (typeof candidate.userId !== 'string' || !candidate.userId) {
    throw new Error('La copia no identifica al usuario propietario.');
  }
  if (!candidate.workspace || typeof candidate.workspace !== 'object') {
    throw new Error('La copia no contiene un espacio de trabajo válido.');
  }
  return candidate as WorkspaceBackup;
}

export async function exportEncryptedBackup(
  backup: WorkspaceBackup,
  passphrase: string,
): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('Las copias cifradas están disponibles en la app de escritorio.');
  }
  if (passphrase.length < 8) {
    throw new Error('La contraseña de la copia debe tener al menos 8 caracteres.');
  }
  const envelope = await invokeTauri<string>('encrypt_backup_data', {
    passphrase,
    payload: JSON.stringify(backup),
  });
  const date = new Date().toISOString().slice(0, 10);
  return invokeTauri<string | null>('save_backup_file', {
    contents: envelope,
    filename: `cognisphere-${date}.cogni`,
  });
}

export async function chooseAndDecryptBackup(
  passphrase: string,
): Promise<WorkspaceBackup | null> {
  if (!isTauri()) {
    throw new Error('Las copias cifradas están disponibles en la app de escritorio.');
  }
  if (passphrase.length < 8) {
    throw new Error('La contraseña de la copia debe tener al menos 8 caracteres.');
  }
  const envelope = await invokeTauri<string | null>('open_backup_file');
  if (!envelope) return null;
  const payload = await invokeTauri<string>('decrypt_backup_data', {
    passphrase,
    envelope,
  });
  return parseWorkspaceBackup(payload);
}

/** Lee la última copia automática cifrada y devuelve el workspace del usuario. */
export async function loadAutomaticBackupForUser(userId: string): Promise<UserWorkspace | null> {
  if (!isTauri()) return null;
  const raw = await invokeTauri<string | null>('load_local_store_backup');
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const container = parsed as {
    state?: { workspaces?: Record<string, unknown> };
    workspaces?: Record<string, unknown>;
  };
  const workspaces = container.state?.workspaces ?? container.workspaces;
  const candidate = workspaces?.[userId];
  if (!candidate || typeof candidate !== 'object') return null;
  return candidate as UserWorkspace;
}
