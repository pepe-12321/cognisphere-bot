import { useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react';
import { getOpenCodeStatus, type OpenCodeStatus } from '../../lib/opencode';
import { cn } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';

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

export function OpenCodeSettings() {
  const { project, opencodeEnabled, opencodeModel, actions } = useWorkspace();
  const [status, setStatus] = useState<OpenCodeStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [modelDraft, setModelDraft] = useState(opencodeModel);

  useEffect(() => {
    setModelDraft(opencodeModel);
  }, [opencodeModel]);

  const saveModel = () => {
    if (modelDraft.trim() !== opencodeModel) actions.setOpenCodeModel(modelDraft);
  };

  const refresh = async () => {
    if (checking) return;
    setChecking(true);
    try {
      setStatus(await getOpenCodeStatus());
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let active = true;
    void getOpenCodeStatus().then((result) => {
      if (active) setStatus(result);
    });
    return () => {
      active = false;
    };
  }, []);

  const available = status?.available === true;

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <Heading
        icon={<Terminal className="h-4 w-4" strokeWidth={1.8} />}
        title="OpenCode · agente de programación"
        description="Tus agentes delegan las tareas de código en OpenCode (CLI local) dentro de la carpeta vinculada. OpenCode usa su propia configuración y servidores MCP."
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
            modelo por defecto apunta a un servidor local apagado (<code className="font-mono text-ink-3">ECONNREFUSED</code>)
            y OpenCode tiene OpenRouter configurado, Cognisphere reintenta una vez con un modelo
            gratuito compatible con herramientas.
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
            <strong className="font-medium text-ink-2">MCP de OpenCode:</strong> OpenCode ejecuta con
            su propia configuración (por ejemplo <code className="font-mono text-ink-3">~/.config/opencode/opencode.json</code>)
            y sus servidores MCP configurados; la app actúa como cliente de OpenCode y conserva el
            id de sesión por conversación para continuar el trabajo.
          </p>
          <p>
            Si OpenCode no está disponible o falla, el router continúa automáticamente con tus
            proveedores BYOK. Los modelos BYOK también pueden invocar la herramienta{' '}
            <code className="font-mono text-ink-3">opencode_task</code> cuando hay proyecto
            vinculado.
          </p>
        </div>
      </div>
    </section>
  );
}
