import { useRef, useState } from 'react';
import { Download, Lock, Upload, UsersRound } from 'lucide-react';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { applyWorkspaceBundle } from '../../lib/bundleApply';
import {
  createTeamBundle,
  decryptTeamBundle,
  encryptTeamBundle,
} from '../../lib/teamWorkspace';
import { isTauri } from '../../lib/tauri';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';

function downloadEnvelope(envelope: string, filename: string) {
  const blob = new Blob([envelope], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function TeamWorkspaceSettings() {
  const toast = useToast();
  const { t } = useI18n();
  const { workspace, agents, skills, actions } = useWorkspace();
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    if (busy) return;
    setError(null);
    try {
      const bundle = createTeamBundle(workspace);
      const envelope = await encryptTeamBundle(bundle, passphrase);
      const filename = `cognisphere-team-${new Date().toISOString().slice(0, 10)}.cognisphere-team`;
      downloadEnvelope(envelope, filename);
      toast.success(
        `Espacio de equipo cifrado exportado: ${bundle.bots.length} bots, ${bundle.skills.length} habilidades y ${bundle.routines?.length ?? 0} rutinas.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo exportar el espacio de equipo.');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (busy) return;
    setError(null);
    setBusy('import');
    try {
      const envelope = await file.text();
      if (envelope.length > 10 * 1024 * 1024) {
        throw new Error('El archivo de equipo es demasiado grande.');
      }
      const bundle = await decryptTeamBundle(envelope, passphrase);
      const result = applyWorkspaceBundle(bundle, { agents, skills, actions });
      toast.success(
        `Espacio de equipo importado: ${result.createdBots} bots, ${result.createdSkills} habilidades y ${result.createdRoutines} rutinas.`,
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'No se pudo importar el espacio de equipo. Revisa la contraseña.',
      );
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel" data-team-workspace>
      <div className="flex items-start gap-3 border-b border-line px-4 py-3.5 sm:px-5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-ink-3">
          <UsersRound className="h-4 w-4" strokeWidth={1.8} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-semibold tracking-[-0.012em] text-ink">{t('team.title')}</h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{t('team.description')}</p>
        </div>
      </div>
      <div className="space-y-3 px-5 py-5 sm:px-6">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
          >
            {error}
          </p>
        ) : null}
        <Input
          label="Contraseña para cifrar/descifrar el espacio"
          type="password"
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          placeholder="Mínimo 8 caracteres"
          hint="Argon2id + AES-256-GCM · el espacio viaja cifrado; compártelo por el canal que prefieras."
          autoComplete="new-password"
          disabled={!isTauri() || busy !== null}
        />
        {!isTauri() ? (
          <p className="text-[11.5px] leading-relaxed text-ink-4">
            El cifrado de espacios de equipo usa el motor local de la app de escritorio. En el
            navegador (modo desarrollo) no está disponible.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => void handleExport()}
            loading={busy === 'export'}
            disabled={!isTauri() || busy !== null || passphrase.length < 8}
          >
            <Download className="h-3.5 w-3.5" />
            {t('team.export')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".cognisphere-team,.cogni,.enc,application/octet-stream"
            className="sr-only"
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            loading={busy === 'import'}
            disabled={!isTauri() || busy !== null || passphrase.length < 8}
          >
            <Upload className="h-3.5 w-3.5" />
            {t('team.import')}
          </Button>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-4">
            <Lock className="h-3 w-3 text-positive" />
            {t('team.syncHint')}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-ink-4">
          El paquete incluye bots (identidad, prompt, autonomía y habilidades), skills y rutinas.
          Excluye conversaciones, memoria aprendida, conectores, claves API y rutas locales. Puedes
          guardarlo en una carpeta compartida o en Git para sincronización manual opt-in.
        </p>
      </div>
    </section>
  );
}
