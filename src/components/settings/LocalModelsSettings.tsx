import { useState } from 'react';
import { Check, Cpu, HardDrive, RefreshCw, Server } from 'lucide-react';
import {
  detectLocalModels,
  formatBytes,
  localModelIds,
  type LocalModelsReport,
  type LocalServer,
} from '../../lib/localModels';
import { saveByokAccount } from '../../lib/byok';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { cn } from '../../lib/utils';
import { useI18n } from '../../lib/useI18n';

interface LocalModelsSettingsProps {
  userId: string;
}

export function LocalModelsSettings({ userId }: LocalModelsSettingsProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [report, setReport] = useState<LocalModelsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const detect = async () => {
    setLoading(true);
    try {
      const next = await detectLocalModels();
      setReport(next);
    } finally {
      setLoading(false);
    }
  };

  const addServer = async (kind: 'ollama' | 'lmstudio', server: LocalServer) => {
    const models = localModelIds(server);
    if (models.length === 0) {
      toast.error('El servidor no expone modelos todavía.');
      return;
    }
    setAdding(kind);
    try {
      const saved = await saveByokAccount(userId, {
        providerId: kind,
        name: kind === 'ollama' ? 'Ollama (local)' : 'LM Studio (local)',
        baseUrl: `${server.baseUrl.replace(/\/+$/, '')}/v1`,
        models,
        enabled: true,
      });
      toast.success(`«${saved.name}» añadido a BYOK con ${models.length} modelos.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo añadir el proveedor local.');
    } finally {
      setAdding(null);
    }
  };

  const servers: Array<{ kind: 'ollama' | 'lmstudio'; label: string; server: LocalServer }> = report
    ? [
        { kind: 'ollama', label: 'Ollama', server: report.ollama },
        { kind: 'lmstudio', label: 'LM Studio', server: report.lmStudio },
      ]
    : [];

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel" data-local-models>
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <Cpu className="h-4 w-4" strokeWidth={1.8} />
            </span>
            {t('localModels.title')}
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
            {t('localModels.description')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void detect()} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          {t('localModels.detect')}
        </Button>
      </div>
      <div className="space-y-3 px-5 py-5 sm:px-6">
        {report ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[11px] text-ink-4">
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5" />
              {t('localModels.hardware')}: {report.hardware.cpuCores} CPU
              {report.hardware.totalMemoryMb > 0
                ? ` · ${(report.hardware.totalMemoryMb / 1024).toFixed(1)} GB RAM`
                : ''}
              {` · ${report.hardware.platform}`}
            </span>
          </p>
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong bg-panel/30 px-3.5 py-3 text-[11.5px] text-ink-4">
            Pulsa «Detectar modelos locales» para comprobar si Ollama (puerto 11434) o LM Studio
            (puerto 1234) están activos en tu equipo.
          </p>
        )}
        {report && servers.every((entry) => !entry.server.available) ? (
          <p className="text-[11.5px] text-ink-4">{t('localModels.notFound')}</p>
        ) : null}
        {servers.map(({ kind, label, server }) => {
          const models = localModelIds(server);
          return (
            <div
              key={kind}
              className={cn(
                'rounded-xl border p-3.5',
                server.available ? 'border-[#2f4034] bg-positive-soft/20' : 'border-line bg-panel/30',
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                    <Server className="h-3.5 w-3.5 text-ink-4" />
                    {label}
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em]',
                        server.available
                          ? 'border-[#2f4034] bg-positive-soft/70 text-positive'
                          : 'border-line bg-canvas text-ink-4',
                      )}
                    >
                      {server.available ? `${models.length} modelos` : 'No detectado'}
                    </span>
                  </p>
                  <p className="mt-0.5 break-all font-mono text-[10px] text-ink-4">
                    {server.baseUrl}
                  </p>
                  {!server.available && server.error ? (
                    <p className="mt-1 text-[10.5px] text-ink-4">{server.error}</p>
                  ) : null}
                </div>
                {server.available ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={adding === kind}
                    disabled={adding !== null || models.length === 0}
                    onClick={() => void addServer(kind, server)}
                    className="h-7 rounded-lg px-2.5 text-[11px]"
                  >
                    <Check className="h-3 w-3" />
                    {t('localModels.use')}
                  </Button>
                ) : null}
              </div>
              {models.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {server.models.slice(0, 16).map((model) => (
                    <span
                      key={model.id}
                      className="max-w-full truncate rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[9.5px] text-ink-3"
                      title={
                        model.sizeBytes
                          ? `${model.id} · ${formatBytes(model.sizeBytes)}`
                          : model.id
                      }
                    >
                      {model.id}
                      {model.sizeBytes ? ` · ${formatBytes(model.sizeBytes)}` : ''}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
