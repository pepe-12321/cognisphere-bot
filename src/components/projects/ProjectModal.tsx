import { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  FileText,
  FolderOpen,
  FolderPlus,
  GitBranch,
  ListTree,
  Search,
  ShieldCheck,
  SquareTerminal,
  Unplug,
  Wrench,
} from 'lucide-react';
import { MCP_TOOLS, pickProjectFolder, validateProjectFolder } from '../../lib/mcp';
import { isTauri } from '../../lib/tauri';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { Modal } from '../ui/Modal';

interface ProjectModalProps {
  open: boolean;
  onClose: () => void;
}

const TOOL_ICONS = {
  list_files: ListTree,
  read_file: FileText,
  write_file: Wrench,
  search_text: Search,
  run_command: SquareTerminal,
  git_status: GitBranch,
  opencode_task: Code2,
} as const;

export function ProjectModal({ open, onClose }: ProjectModalProps) {
  const { project, actions } = useWorkspace();
  const toast = useToast();
  const [manualPath, setManualPath] = useState(project?.path ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktop = isTauri();

  useEffect(() => {
    if (open) {
      setManualPath(project?.path ?? '');
      setError(null);
    }
  }, [open, project?.path]);

  const linkFolder = async (path: string) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const folder = await validateProjectFolder(path);
      actions.setProject(folder);
      toast.success(`Carpeta «${folder.name}» vinculada. MCP local activo.`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'No se pudo vincular la carpeta.';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const handlePick = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;
      actions.setProject(folder);
      toast.success(`Carpeta «${folder.name}» vinculada. MCP local activo.`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'No se pudo abrir el selector.';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = () => {
    actions.setProject(null);
    setManualPath('');
    toast.success('Carpeta desvinculada. Las herramientas MCP quedan inactivas.');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Proyecto local"
      description="Vincula una carpeta del equipo para que los agentes puedan explorar y trabajar con ella mediante las herramientas MCP integradas en la app."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      <div className="space-y-5">
        {project ? (
          <div className="rounded-xl border border-[#2e4034] bg-positive-soft/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#2f4034] bg-positive-soft text-positive">
                  <FolderOpen className="h-4 w-4" strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink">
                    {project.name}
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#2f4034] bg-panel px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.1em] text-positive">
                      <Check className="h-2.5 w-2.5" /> activo
                    </span>
                  </p>
                  <p
                    className="mt-1 break-all font-mono text-[10.5px] leading-relaxed text-ink-3"
                    title={project.path}
                  >
                    {project.path}
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="danger-ghost"
                onClick={handleUnlink}
                className="shrink-0"
              >
                <Unplug className="h-3.5 w-3.5" />
                Desvincular
              </Button>
            </div>
            <p className="mt-3 flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-4">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
              Solo las herramientas MCP pueden tocar esta carpeta, siempre dentro de su ruta. Las
              escrituras y comandos se muestran como tarjeta y esperan tu aprobación.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel/40 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-line bg-panel text-ink-3">
                <FolderPlus className="h-4 w-4" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">Ninguna carpeta vinculada</p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-3">
                  Elige una carpeta del equipo para activar las herramientas MCP locales (leer,
                  listar, buscar, escribir archivos, git y comandos). Los chats y el proyecto se
                  guardan solo en tu espacio local; otros usuarios no los ven.
                </p>
              </div>
            </div>
          </div>
        )}

        {desktop ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button onClick={() => void handlePick()} loading={busy}>
              <FolderPlus className="h-4 w-4" />
              {project ? 'Cambiar carpeta…' : 'Elegir carpeta…'}
            </Button>
            <span className="text-[11.5px] text-ink-4">
              Se abrirá el selector nativo de tu sistema operativo.
            </span>
          </div>
        ) : (
          <form
            className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              void linkFolder(manualPath);
            }}
          >
            <div className="min-w-0 flex-1">
              <Input
                label="Ruta de la carpeta (modo navegador)"
                value={manualPath}
                onChange={(event) => setManualPath(event.target.value)}
                placeholder="/ruta/a/tu/proyecto"
                hint="En la app de escritorio se usa el selector nativo."
              />
            </div>
            <Button type="submit" loading={busy} disabled={!manualPath.trim()}>
              Vincular
            </Button>
          </form>
        )}

        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
          >
            {error}
          </p>
        ) : null}

        <div>
          <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-4">
            Herramientas MCP incluidas en la app · {MCP_TOOLS.length}
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {MCP_TOOLS.map((tool) => {
              const Icon = TOOL_ICONS[tool.name];
              return (
                <li
                  key={tool.name}
                  className="flex items-start gap-2.5 rounded-xl border border-line bg-panel/50 px-3 py-2.5"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-3">
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink-2">
                      {tool.label}
                      <span
                        className={
                          tool.requiresApproval
                            ? 'rounded border border-[#4a3524] bg-accent-soft/60 px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-accent'
                            : 'rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4'
                        }
                      >
                        {tool.requiresApproval ? 'Aprobación' : 'Solo lectura'}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-ink-4">
                      {tool.description}
                    </p>
                    <p className="mt-1 font-mono text-[9.5px] text-ink-4/80">{tool.name}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
