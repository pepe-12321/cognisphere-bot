import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FolderOpen,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import {
  getOpenCodeMcpStatus,
  getOpenCodeStatus,
  importOpenCodeMcpServers,
  type OpenCodeMcpServerInfo,
  type OpenCodeMcpStatus,
  type OpenCodeStatus,
} from '../../lib/opencode';
import { loadMcpServers, type McpServerPublic } from '../../lib/mcpServers';
import { cn } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { useToast } from '../ui/Toast';

function Heading({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
          <span className="text-ink-4">{icon}</span>
          {title}
        </h2>
        <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{description}</p>
      </div>
      {action}
    </div>
  );
}

const MCP_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  ready: {
    label: 'Listo',
    className: 'border-[#2f4034] bg-positive-soft/60 text-positive',
  },
  disabled: {
    label: 'Desactivado',
    className: 'border-line bg-canvas text-ink-4',
  },
  'missing-command': {
    label: 'Falta comando',
    className: 'border-[#4a3524] bg-accent-soft/60 text-accent',
  },
  invalid: {
    label: 'Inválido',
    className: 'border-[#4d2b25] bg-danger-soft/60 text-danger',
  },
};

function McpServerRow({ server }: { server: OpenCodeMcpServerInfo }) {
  const meta = MCP_STATUS_META[server.status] ?? MCP_STATUS_META.invalid;
  return (
    <li className="rounded-xl border border-line bg-panel/40 px-3.5 py-3" data-opencode-mcp={server.name}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
            {server.name}
            <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
              {server.transport}
            </span>
            {!server.enabled ? (
              <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                desactivado
              </span>
            ) : null}
          </p>
          <p className="mt-1 break-all font-mono text-[10px] text-ink-4">
            {server.commandDisplay || server.urlHost || '(sin destino)'}
          </p>
          <p className="mt-1 break-all font-mono text-[9.5px] text-ink-4/80" title={server.source}>
            {server.source.split('/').slice(-2).join('/')}
          </p>
          {server.envKeys.length > 0 || server.headerKeys.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {server.envKeys.slice(0, 6).map((key) => (
                <span
                  key={`env-${key}`}
                  className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] text-ink-4"
                >
                  env:{key}
                </span>
              ))}
              {server.headerKeys.slice(0, 6).map((key) => (
                <span
                  key={`header-${key}`}
                  className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] text-ink-4"
                >
                  header:{key}
                </span>
              ))}
            </div>
          ) : null}
          {server.statusDetail ? (
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-danger/90">{server.statusDetail}</p>
          ) : null}
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.06em]',
            meta.className,
          )}
        >
          {meta.label}
        </span>
      </div>
    </li>
  );
}

export function OpenCodeSettings({ userId }: { userId?: string }) {
  const toast = useToast();
  const {
    project,
    opencodeEnabled,
    opencodeShareMcp,
    opencodeModel,
    actions,
  } = useWorkspace();
  const [status, setStatus] = useState<OpenCodeStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [modelDraft, setModelDraft] = useState(opencodeModel);
  const [mcpStatus, setMcpStatus] = useState<OpenCodeMcpStatus | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [cognisphereServers, setCognisphereServers] = useState<McpServerPublic[]>([]);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    setModelDraft(opencodeModel);
  }, [opencodeModel]);

  const saveModel = () => {
    if (modelDraft.trim() !== opencodeModel) actions.setOpenCodeModel(modelDraft);
  };

  const loadMcp = async () => {
    if (mcpBusy) return;
    setMcpBusy(true);
    try {
      const [nextMcp, servers] = await Promise.all([
        getOpenCodeMcpStatus(project?.path ?? null),
        userId ? loadMcpServers(userId).catch(() => []) : Promise.resolve([]),
      ]);
      setMcpStatus(nextMcp);
      setCognisphereServers(servers);
    } finally {
      setMcpBusy(false);
    }
  };

  const refresh = async () => {
    if (checking) return;
    setChecking(true);
    try {
      setStatus(await getOpenCodeStatus());
      await loadMcp();
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let active = true;
    void getOpenCodeStatus().then((result) => {
      if (active) setStatus(result);
    });
    void getOpenCodeMcpStatus(project?.path ?? null).then((result) => {
      if (active) setMcpStatus(result);
    });
    if (userId) {
      void loadMcpServers(userId)
        .then((servers) => {
          if (active) setCognisphereServers(servers);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
    // Solo al montar o cambiar de usuario; el proyecto se actualiza con el botón.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const handleImport = async () => {
    if (importing) return;
    if (!userId) {
      toast.error('Inicia sesión para importar servidores MCP.');
      return;
    }
    setImporting(true);
    try {
      const summary = await importOpenCodeMcpServers(userId, project?.path ?? null);
      setMcpStatus(summary.status);
      const servers = await loadMcpServers(userId).catch(() => null);
      if (servers) setCognisphereServers(servers);
      window.dispatchEvent(new Event('cognisphere:mcp-servers-changed'));
      if (summary.errors.length > 0) {
        toast.error(
          `Importados ${summary.imported} · omitidos ${summary.skipped} · errores: ${summary.errors.slice(0, 2).join(' · ')}`,
        );
      } else if (summary.imported > 0) {
        toast.success(
          `Importados ${summary.imported} MCP de OpenCode a Cognisphere${summary.skipped ? ` · ${summary.skipped} ya existían` : ''}.`,
        );
      } else {
        toast.info(
          summary.skipped > 0
            ? `Los ${summary.skipped} servidores MCP de OpenCode ya estaban importados.`
            : 'No se encontraron servidores MCP en la configuración de OpenCode.',
        );
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudieron importar los MCP.');
    } finally {
      setImporting(false);
    }
  };

  const available = status?.available === true;
  const enabledCognisphereServers = cognisphereServers.filter((server) => server.enabled);
  const openCodeServers = mcpStatus?.servers ?? [];

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel" data-opencode-settings>
      <Heading
        icon={<Terminal className="h-4 w-4" strokeWidth={1.8} />}
        title="OpenCode · agente de programación"
        description="Tus agentes delegan las tareas de código en OpenCode (CLI local) dentro de la carpeta vinculada. Ahora también puedes compartir tus MCP de Cognisphere con OpenCode e importar los MCP de OpenCode a Cognisphere."
        action={
          <button
            type="button"
            onClick={() => actions.setOpenCodeEnabled(!opencodeEnabled)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors',
              opencodeEnabled
                ? 'border-[#2f4034] bg-positive-soft/60 text-positive hover:bg-positive-soft'
                : 'border-line bg-panel text-ink-3 hover:bg-hover hover:text-ink',
            )}
            title={opencodeEnabled ? 'Desactivar delegación a OpenCode' : 'Activar delegación a OpenCode'}
          >
            {opencodeEnabled ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
            {opencodeEnabled ? 'Activado' : 'Desactivado'}
          </button>
        }
      />
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div
          className={cn(
            'flex flex-wrap items-start justify-between gap-3 rounded-xl border px-3.5 py-3',
            available
              ? 'border-[#2f4034] bg-positive-soft/30'
              : 'border-[#4d2b25] bg-danger-soft/40',
          )}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={cn(
                'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                available
                  ? 'border-[#2f4034] bg-positive-soft text-positive'
                  : 'border-[#4d2b25] bg-danger-soft text-danger',
              )}
            >
              <Terminal className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink-2">
                {available
                  ? `OpenCode detectado${status?.version ? ` · ${status.version}` : ''}`
                  : 'OpenCode no detectado'}
              </p>
              <p className="mt-0.5 break-all font-mono text-[10.5px] leading-relaxed text-ink-4">
                {available
                  ? status?.path
                  : status?.message ||
                    'Instala OpenCode y asegúrate de que el comando «opencode» esté en el PATH.'}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void refresh()}
            loading={checking}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Comprobar
          </Button>
        </div>

        {!project ? (
          <p className="rounded-xl border border-line bg-panel/40 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-4">
            <FolderOpen className="mr-1.5 inline h-3.5 w-3.5 text-ink-3" />
            Vincula una carpeta en «Proyecto local» para que OpenCode pueda trabajar dentro de ella.
          </p>
        ) : null}

        {/* Puente MCP Cognisphere → OpenCode */}
        <div
          className={cn(
            'rounded-xl border p-3.5',
            opencodeShareMcp ? 'border-[#2f4034] bg-positive-soft/20' : 'border-line bg-panel/40',
          )}
          data-opencode-bridge
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-[560px]">
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-accent" />
                Compartir mis servidores MCP de Cognisphere con OpenCode
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                Al ejecutar una tarea, Cognisphere genera una configuración temporal privada (0600)
                que fusiona tu configuración de OpenCode con los servidores MCP habilitados aquí y la
                pasa con <code className="font-mono text-ink-3">OPENCODE_CONFIG</code>. OpenCode usa
                esos servidores en la misma sesión y el archivo se borra al terminar. Los secretos
                se inyectan desde Rust y nunca llegan al webview.
              </p>
            </div>
            <button
              type="button"
              onClick={() => actions.setOpenCodeShareMcp(!opencodeShareMcp)}
              aria-pressed={opencodeShareMcp}
              className={cn(
                'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors',
                opencodeShareMcp
                  ? 'border-[#2f4034] bg-positive-soft/60 text-positive hover:bg-positive-soft'
                  : 'border-line bg-panel text-ink-3 hover:bg-hover hover:text-ink',
              )}
            >
              {opencodeShareMcp ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
              {opencodeShareMcp ? 'Compartiendo' : 'Desactivado'}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
              {enabledCognisphereServers.length} MCP de Cognisphere activos
            </span>
            {enabledCognisphereServers.length === 0 ? (
              <button
                type="button"
                onClick={() => document.getElementById('settings-mcp')?.scrollIntoView({ behavior: 'smooth' })}
                className="text-[11px] text-accent underline-offset-2 hover:underline"
              >
                Añade servidores en MCP Marketplace
              </button>
            ) : (
              enabledCognisphereServers.slice(0, 8).map((server) => (
                <span
                  key={server.id}
                  className="max-w-full truncate rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[9.5px] text-ink-3"
                  title={server.name}
                >
                  {server.name}
                </span>
              ))
            )}
            {enabledCognisphereServers.length > 8 ? (
              <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[9.5px] text-ink-4">
                +{enabledCognisphereServers.length - 8} más
              </span>
            ) : null}
          </div>
        </div>

        {/* MCP propios de OpenCode + importación */}
        <div className="rounded-xl border border-line bg-panel/40 p-3.5" data-opencode-mcp-list>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-[560px]">
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                <Wrench className="h-4 w-4 text-ink-3" />
                MCP configurados en OpenCode
                <span className="rounded-full border border-line bg-canvas px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                  {openCodeServers.length}
                </span>
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                Detecta los servidores MCP de tu configuración de OpenCode (
                <code className="font-mono text-ink-3">opencode.json</code> /{' '}
                <code className="font-mono text-ink-3">opencode.jsonc</code>, globales o del
                proyecto) sin mostrar secretos. Puedes importarlos a Cognisphere para usarlos también
                con tus agentes BYOK, con sus credenciales cifradas en el keychain.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void loadMcp()}
                loading={mcpBusy}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </Button>
              <Button
                size="sm"
                onClick={() => void handleImport()}
                loading={importing}
                disabled={!userId || openCodeServers.length === 0 || mcpBusy}
              >
                <Download className="h-3.5 w-3.5" />
                Importar a Cognisphere
              </Button>
            </div>
          </div>

          {mcpStatus && mcpStatus.configFiles.length > 0 ? (
            <p className="mt-2 break-all font-mono text-[9.5px] leading-relaxed text-ink-4/80">
              Config: {mcpStatus.configFiles.join(' · ')}
            </p>
          ) : null}

          {mcpBusy && !mcpStatus ? (
            <p className="mt-3 flex items-center gap-2 text-[11.5px] text-ink-4">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Leyendo configuración MCP de OpenCode…
            </p>
          ) : null}

          {mcpStatus && mcpStatus.warnings.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {mcpStatus.warnings.slice(0, 4).map((warning) => (
                <li key={warning} className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-accent">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          ) : null}

          {mcpStatus && openCodeServers.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-line-strong bg-canvas/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-4">
              No se encontraron servidores MCP en la configuración de OpenCode. Puedes añadirlos con{' '}
              <code className="font-mono text-ink-3">opencode mcp add</code> o editando{' '}
              <code className="font-mono text-ink-3">~/.config/opencode/opencode.json</code>, o
              compartir los de Cognisphere con el puente de arriba.
            </p>
          ) : null}

          {openCodeServers.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {openCodeServers.map((server) => (
                <McpServerRow key={`${server.name}-${server.source}`} server={server} />
              ))}
            </ul>
          ) : null}
        </div>

        <div className="rounded-xl border border-line bg-panel/40 p-3.5">
          <Input
            label="Modelo de OpenCode"
            name="opencode-model"
            placeholder="Automático (config de OpenCode) · ej. openrouter/nvidia/nemotron-3.5-lightning:free"
            value={modelDraft}
            onChange={(event) => setModelDraft(event.target.value)}
            onBlur={saveModel}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                saveModel();
              }
            }}
            maxLength={180}
            optional
            autoComplete="off"
            fieldClassName="max-w-[560px]"
            trailingSlot={
              opencodeModel ? (
                <button
                  type="button"
                  onClick={() => {
                    setModelDraft('');
                    actions.setOpenCodeModel('');
                  }}
                  title="Volver al modelo configurado en OpenCode"
                  aria-label="Usar modelo automático de OpenCode"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              ) : undefined
            }
          />
          <p className="mt-2 text-[11.5px] leading-relaxed text-ink-4">
            Déjalo vacío para respetar la configuración de OpenCode (
            <code className="font-mono text-ink-3">--model</code> no se añade). Si escribes un
            modelo como <code className="font-mono text-ink-3">openrouter/liquid/lfm-3-1.7b:free</code>{' '}
            se pasará a <code className="font-mono text-ink-3">opencode run --model …</code>. Si el
            modelo por defecto apunta a un servidor local apagado (
            <code className="font-mono text-ink-3">ECONNREFUSED</code>) y OpenCode tiene OpenRouter
            configurado, Cognisphere reintenta una vez con un modelo gratuito compatible con
            herramientas.
          </p>
        </div>

        <div className="space-y-1.5 text-[11.5px] leading-relaxed text-ink-4">
          <p>
            <strong className="font-medium text-ink-2">Cómo funciona:</strong> cuando una tarea se
            clasifica como programación y OpenCode está activado, la app te pide aprobación y lanza
            <code className="mx-1 font-mono text-ink-3">opencode run --format json --standalone --auto</code>
            en la carpeta del proyecto. Los textos y herramientas de OpenCode se muestran en el chat
            como tarjetas.
          </p>
          <p>
            <strong className="font-medium text-ink-2">MCP compartido:</strong> con el puente activo,
            los servidores MCP de Cognisphere se añaden como{' '}
            <code className="mx-1 font-mono text-ink-3">cognisphere-*</code> a la configuración
            efectiva de OpenCode para esa ejecución, sin modificar tu{' '}
            <code className="font-mono text-ink-3">opencode.json</code> ni exponer secretos. Si
            prefieres que OpenCode use solo su propia configuración, desactiva el interruptor.
          </p>
          <p>
            Si OpenCode no está disponible o falla, el router continúa automáticamente con tus
            proveedores BYOK. Los modelos BYOK también pueden invocar la herramienta{' '}
            <code className="font-mono text-ink-3">opencode_task</code> cuando hay proyecto vinculado.
          </p>
        </div>
      </div>
    </section>
  );
}
