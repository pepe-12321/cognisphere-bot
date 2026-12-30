import type { UserWorkspace } from '../types';
import { invokeTauri, isTauri } from './tauri';
import {
  buildWorkspaceBundle,
  parseWorkspaceBundle,
  type WorkspaceBundle,
} from './workspaceBundle';

/** Construye el paquete de equipo portable (sin conversaciones, memoria ni secretos). */
export function createTeamBundle(workspace: UserWorkspace): WorkspaceBundle {
  return buildWorkspaceBundle(
    workspace.agents,
    workspace.skills ?? [],
    workspace.routines ?? [],
  );
}

export function downloadTeamBundle(
  bundle: WorkspaceBundle,
  filename = `cognisphere-team-${new Date().toISOString().slice(0, 10)}.cognisphere-team`,
): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function encryptTeamBundle(bundle: WorkspaceBundle, passphrase: string): Promise<string> {
  if (!isTauri()) {
    throw new Error('El cifrado de equipos está disponible en la app de escritorio.');
  }
  if (passphrase.length < 8) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  return invokeTauri<string>('encrypt_backup_data', {
    passphrase,
    payload: JSON.stringify(bundle),
  });
}

export async function decryptTeamBundle(envelope: string, passphrase: string): Promise<WorkspaceBundle> {
  if (!isTauri()) {
    throw new Error('El descifrado de equipos está disponible en la app de escritorio.');
  }
  if (passphrase.length < 8) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  const payload = await invokeTauri<string>('decrypt_backup_data', {
    passphrase,
    envelope,
  });
  return parseWorkspaceBundle(payload);
}
