import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Check,
  Code2,
  FolderOpen,
  GitBranch,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  APPROVAL_POLICY_LABELS,
  MCP_CATEGORY_ORDER,
  MCP_PRESETS,
  MCP_PRESET_STATUS_LABELS,
  buildPresetInstallInput,
  deleteMcpServer,
  getMcpPreset,
  getMcpPresetStatus,
  presetPermissions,
  presetSupportsOneClick,
  searchMcpPresets,
  listMcpServerTools,
  loadMcpServers,
  parseArgsText,
  parseKeyValueText,
  saveMcpServer,
  type McpApprovalPolicy,
  type McpServerInput,
  type McpServerPreset,
  type McpServerPublic,
} from '../../lib/mcpServers';
import { pickProjectFolder } from '../../lib/mcp';
import { getOpenCodeStatus } from '../../lib/opencode';
import { cn, truncate } from '../../lib/utils';
import { isTauri } from '../../lib/tauri';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/Field';
import { Modal } from '../ui/Modal';

interface McpSettingsProps {
  userId: string;
}

interface ServerFormState {
  id?: string;
  presetId: string;
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  argsText: string;
  url: string;
  secret: string;
  envText: string;
  headersText: string;
  approvalPolicy: McpApprovalPolicy;
  enabled: boolean;
  hasExistingSecrets: boolean;
  existingSecretKeys: string[];
  originalTarget?: string;
  clearSecrets: boolean;
}

interface TestState {
  loading: boolean;
  tools?: number;
  error?: string;
}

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
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-ink-3">
          {icon}
        </span>
        <div>
          <h2 className="text-[14px] font-semibold tracking-[-0.012em] text-ink">{title}</h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

function serverTargetSignature(input: {
  presetId: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  url: string;
}): string {
  return [
    input.presetId,
    input.transport,
    input.transport === 'stdio' ? input.command.trim() : '',
    input.transport === 'stdio' ? input.args.join(' ') : '',
    input.transport === 'http' ? input.url.trim().replace(/\/+$/, '') : '',
  ].join('|');
}

function emptyForm(presetId = 'playwright'): ServerFormState {
  const preset = getMcpPreset(presetId);
  return {
    presetId: preset.id,
    name: preset.name,
    transport: preset.transport,
    command: preset.command ?? '',
    argsText: (preset.args ?? []).join(' '),
    url: preset.url ?? '',
    secret: '',
    envText: '',
    headersText: '',
    approvalPolicy: preset.approvalPolicy,
    enabled: true,
    hasExistingSecrets: false,
    existingSecretKeys: [],
    clearSecrets: false,
  };
}

export function McpSettings({ userId }: McpSettingsProps) {
  const toast = useToast();
  const { t } = useI18n();
  const { project, actions } = useWorkspace();
  const [servers, setServers] = useState<McpServerPublic[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ServerFormState>(() => emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<McpServerPublic | null>(null);
  const [testState, setTestState] = useState<Record<string, TestState>>({});
  const [pickerBusy, setPickerBusy] = useState(false);
  const [openCodeAvailable, setOpenCodeAvailable] = useState<boolean | null>(null);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketCategory, setMarketCategory] = useState<(typeof MCP_CATEGORY_ORDER)[number] | 'Todas'>('Todas');
  const [installingId, setInstallingId] = useState<string | null>(null);

  const reload = async () => {
    try {
      const next = await loadMcpServers(userId);
      setServers(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudieron cargar los servidores MCP.');
      setServers((current) => current ?? []);
    }
  };

  useEffect(() => {
    let active = true;
    void loadMcpServers(userId)
      .then((next) => {
        if (active) setServers(next);
      })
      .catch((caught) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : 'No se pudieron cargar los servidores MCP.');
        setServers([]);
      });
    void getOpenCodeStatus().then((status) => {
      if (active) setOpenCodeAvailable(status.available);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const onChanged = () => {
      void reload();
    };
    window.addEventListener('cognisphere:mcp-servers-changed', onChanged);
    return () => window.removeEventListener('cognisphere:mcp-servers-changed', onChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const openNew = (presetId = 'playwright') => {
    setForm(emptyForm(presetId));
    setFormError(null);
    setFormOpen(true);
  };

  const handlePresetClick = (preset: McpServerPreset) => {
    const status = getMcpPresetStatus(preset);
    if (status === 'coming_soon') {
      toast.info(
        `«${preset.name}» estará disponible próximamente${preset.plannedFields?.length ? ` · requiere ${preset.plannedFields.join(', ')}` : ''}.`,
      );
      return;
    }
    openNew(preset.id);
  };

  const handleOneClickInstall = async (preset: McpServerPreset) => {
    if (!presetSupportsOneClick(preset)) {
      openNew(preset.id);
      return;
    }
    const input = buildPresetInstallInput(preset);
    if (!input) {
      openNew(preset.id);
      return;
    }
    if (installingId) return;
    setInstallingId(preset.id);
    try {
      const saved = await saveMcpServer(userId, input);
      await reload();
      toast.success(`«${saved.name}» ${t('mcp.added')}.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo añadir el servidor MCP.');
    } finally {
      setInstallingId(null);
    }
  };

  const openEdit = (server: McpServerPublic) => {
    const preset = getMcpPreset(server.presetId);
    const formPresetId = MCP_PRESETS.some((item) => item.id === server.presetId)
      ? preset.id
      : 'custom';
    setForm({
      id: server.id,
      presetId: formPresetId,
      name: server.name,
      transport: server.transport,
      command: server.command ?? '',
      argsText: server.args.join(' '),
      url: server.url ?? '',
      secret: '',
      envText: '',
      headersText: '',
      approvalPolicy: server.approvalPolicy,
      enabled: server.enabled,
      hasExistingSecrets: server.hasSecrets,
      existingSecretKeys: [...server.envKeys, ...server.headerKeys],
      originalTarget: serverTargetSignature({
        presetId: formPresetId,
        transport: server.transport,
        command: server.command ?? '',
        args: server.args,
        url: server.url ?? '',
      }),
      clearSecrets: false,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const applyPreset = (presetId: string) => {
    const preset = getMcpPreset(presetId);
    setForm((current) => ({
      ...current,
      presetId: preset.id,
      name: preset.id === 'custom' ? current.name : preset.name,
      transport: preset.transport,
      command: preset.command ?? '',
      argsText: (preset.args ?? []).join(' '),
      url: preset.url ?? '',
      approvalPolicy: preset.approvalPolicy,
      secret: '',
      envText: preset.id === 'custom' ? current.envText : '',
      headersText: preset.id === 'custom' ? current.headersText : '',
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const name = form.name.trim();
    if (name.length < 2) {
      setFormError('El nombre debe tener al menos 2 caracteres.');
      return;
    }
    if (form.transport === 'stdio' && !form.command.trim()) {
      setFormError('Indica el comando del servidor MCP (por ejemplo npx o uvx).');
      return;
    }
    if (form.transport === 'http' && !form.url.trim()) {
      setFormError('Indica la URL del servidor MCP HTTP.');
      return;
    }
    const preset = getMcpPreset(form.presetId);
    if (getMcpPresetStatus(preset) === 'coming_soon') {
      setFormError(`«${preset.name}» estará disponible próximamente; elige otro preset o Servidor personalizado.`);
      return;
    }
    const currentTarget = serverTargetSignature({
      presetId: form.presetId,
      transport: form.transport,
      command: form.command,
      args: parseArgsText(form.argsText),
      url: form.url,
    });
    const destinationChanged = Boolean(
      form.id && form.originalTarget !== undefined && form.originalTarget !== currentTarget,
    );
    const clearOldSecrets =
      form.hasExistingSecrets && (destinationChanged || form.clearSecrets);
    let headers: Record<string, string> | undefined;
    let env: Record<string, string> | undefined;
    if (preset.id !== 'custom' && preset.secret) {
      const secretValue = form.secret.trim();
      if (secretValue) {
        const value = `${preset.secret.prefix ?? ''}${secretValue}`;
        if (preset.secret.kind === 'header') {
          headers = { [preset.secret.name]: value };
          env = {};
        } else {
          env = { [preset.secret.name]: value };
          headers = {};
        }
      } else if (clearOldSecrets) {
        headers = {};
        env = {};
      }
    } else if (preset.id === 'custom') {
      const parsedEnv = parseKeyValueText(form.envText);
      const parsedHeaders = parseKeyValueText(form.headersText);
      if (Object.keys(parsedEnv).length > 0) env = parsedEnv;
      if (Object.keys(parsedHeaders).length > 0) headers = parsedHeaders;
      if (clearOldSecrets) {
        if (!env) env = {};
        if (!headers) headers = {};
      }
    } else if (clearOldSecrets) {
      headers = {};
      env = {};
    }
    const payload: McpServerInput = {
      id: form.id,
      presetId: form.presetId,
      name,
      transport: form.transport,
      command: form.transport === 'stdio' ? form.command.trim() : undefined,
      args: form.transport === 'stdio' ? parseArgsText(form.argsText) : [],
      url: form.transport === 'http' ? form.url.trim() : undefined,
      env,
      headers,
      approvalPolicy: form.approvalPolicy,
      enabled: form.enabled,
    };
    setFormError(null);
    setSaving(true);
    try {
      const saved = await saveMcpServer(userId, payload);
      setFormOpen(false);
      await reload();
      toast.success(
        form.id ? `Servidor MCP «${saved.name}» actualizado.` : `Servidor MCP «${saved.name}» añadido.`,
      );
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'No se pudo guardar el servidor MCP.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (server: McpServerPublic) => {
    try {
      await saveMcpServer(userId, {
        id: server.id,
        presetId: server.presetId,
        name: server.name,
        transport: server.transport,
        command: server.command ?? undefined,
        args: server.args,
        url: server.url ?? undefined,
        approvalPolicy: server.approvalPolicy,
        enabled: !server.enabled,
      });
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo actualizar el servidor MCP.');
    }
  };

  const handleTest = async (server: McpServerPublic) => {
    setTestState((current) => ({ ...current, [server.id]: { loading: true } }));
    try {
      const tools = await listMcpServerTools(userId, server.id);
      setTestState((current) => ({
        ...current,
        [server.id]: { loading: false, tools: tools.length },
      }));
      toast.success(`«${server.name}» conectado · ${tools.length} herramientas disponibles.`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'No se pudo conectar con el servidor MCP.';
      setTestState((current) => ({ ...current, [server.id]: { loading: false, error: message } }));
      toast.error(message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteMcpServer(userId, pendingDelete.id);
      toast.success(`Servidor MCP «${pendingDelete.name}» eliminado.`);
      setPendingDelete(null);
      await reload();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo eliminar el servidor MCP.');
      setPendingDelete(null);
    }
  };

  const handlePickProject = async () => {
    if (pickerBusy || !isTauri()) return;
    setPickerBusy(true);
    try {
      const folder = await pickProjectFolder();
      if (folder) {
        actions.setProject(folder);
        toast.success(`Carpeta «${folder.name}» vinculada.`);
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'No se pudo elegir la carpeta.');
    } finally {
      setPickerBusy(false);
    }
  };

  const activeServerCount = (servers ?? []).filter((server) => server.enabled).length;
  const formDestinationChanged = Boolean(
    form.id &&
      form.originalTarget !== undefined &&
      form.originalTarget !==
        serverTargetSignature({
          presetId: form.presetId,
          transport: form.transport,
          command: form.command,
          args: parseArgsText(form.argsText),
          url: form.url,
        }),
  );

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <Heading
        icon={<Wrench className="h-4 w-4" strokeWidth={1.8} />}
        title={t('mcp.marketplaceTitle')}
        description={t('mcp.marketplaceSubtitle')}
        action={
          <Button size="sm" variant="secondary" onClick={() => openNew()}>
            <Plus className="h-3.5 w-3.5" />
            Añadir servidor
          </Button>
        }
      />

      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div className="overflow-hidden rounded-xl border border-line bg-panel/40">
          {[
            {
              name: 'filesystem',
              detail: project ? truncate(project.path, 48) : 'Sin carpeta vinculada',
              icon: FolderOpen,
              active: Boolean(project),
              pill: project ? 'Activo' : 'Sin proyecto',
            },
            {
              name: 'terminal',
              detail: project ? 'bash / shell · aprobación' : 'Requiere proyecto vinculado',
              icon: SquareTerminal,
              active: Boolean(project),
              pill: project ? 'Activo' : 'Sin proyecto',
            },
            {
              name: 'git',
              detail: project ? 'git status · integración local' : 'Requiere proyecto vinculado',
              icon: GitBranch,
              active: Boolean(project),
              pill: project ? 'Activo' : 'Sin proyecto',
            },
            {
              name: 'OpenCode',
              detail: project
                ? 'CLI local · agente de programación'
                : 'CLI local · requiere proyecto vinculado',
              icon: Code2,
              active: openCodeAvailable === true && Boolean(project),
              pill:
                openCodeAvailable === true
                  ? project
                    ? 'Detectado'
                    : 'Sin proyecto'
                  : openCodeAvailable === false
                    ? 'No detectado'
                    : '…',
            },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <div
                key={tool.name}
                className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-3">
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-ink-2">{tool.name}</p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-ink-4" title={tool.detail}>
                    {tool.detail}
                  </p>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em]',
                    tool.active
                      ? 'bg-positive-soft text-positive'
                      : 'border border-line bg-canvas text-ink-4',
                  )}
                >
                  {tool.pill}
                </span>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
            <span className="text-[11.5px] text-ink-4">
              {project ? `Proyecto: ${project.path}` : 'Vincula una carpeta para las herramientas de archivos, terminal y git.'}
            </span>
            <Button size="sm" variant="secondary" onClick={() => void handlePickProject()} loading={pickerBusy} disabled={!isTauri()}>
              <FolderOpen className="h-3.5 w-3.5" />
              {project ? 'Cambiar carpeta' : 'Elegir carpeta'}
            </Button>
          </div>
        </div>

        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <Sparkles className="h-4 w-4 text-accent" />
                {t('mcp.marketplaceTitle')}
                <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                  {MCP_PRESETS.filter((preset) => preset.id !== 'custom').length} servidores
                </span>
              </p>
              <p className="mt-1 max-w-[620px] text-[11.5px] leading-relaxed text-ink-4">
                {t('mcp.marketplaceSubtitle')}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => openNew('custom')}>
              <Plus className="h-3.5 w-3.5" />
              Servidor personalizado
            </Button>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4" />
            <input
              value={marketQuery}
              onChange={(event) => setMarketQuery(event.target.value)}
              placeholder={t('mcp.searchPlaceholder')}
              aria-label="Buscar servidores MCP"
              className="h-10 w-full rounded-xl border border-line-strong bg-[#1c1c1c] pl-9 pr-3 text-[12.5px] text-ink outline-none placeholder:text-ink-4 focus:border-accent/55"
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {(['Todas', ...MCP_CATEGORY_ORDER] as const)
              .filter((category) => category !== 'Personalizado')
              .map((category) => {
                const active = marketCategory === category;
                const count =
                  category === 'Todas'
                    ? MCP_PRESETS.filter((preset) => preset.id !== 'custom').length
                    : MCP_PRESETS.filter(
                        (preset) => preset.id !== 'custom' && preset.category === category,
                      ).length;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setMarketCategory(category)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                      active
                        ? 'border-accent/50 bg-accent-soft text-ink'
                        : 'border-line bg-panel/50 text-ink-3 hover:border-line-strong hover:text-ink',
                    )}
                  >
                    {category === 'Todas' ? t('mcp.allCategories') : category}
                    <span className="font-mono text-[9px] text-ink-4">{count}</span>
                  </button>
                );
              })}
          </div>

          {(() => {
            const installedPresetIds = new Set((servers ?? []).map((server) => server.presetId));
            const results = searchMcpPresets({
              query: marketQuery,
              category: marketCategory,
              installedPresetIds: Array.from(installedPresetIds),
            });
            if (results.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-line-strong bg-panel/30 px-4 py-6 text-center text-[12px] text-ink-4">
                  {t('mcp.noResults')}
                </div>
              );
            }
            return (
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {results.map((preset) => {
                  const status = getMcpPresetStatus(preset);
                  const comingSoon = status === 'coming_soon';
                  const installed = installedPresetIds.has(preset.id);
                  const oneClick = presetSupportsOneClick(preset);
                  const permissions = presetPermissions(preset);
                  return (
                    <div
                      key={preset.id}
                      className={cn(
                        'flex flex-col rounded-xl border p-3.5 transition-colors',
                        installed
                          ? 'border-[#2f4034] bg-positive-soft/25'
                          : 'border-line bg-panel/40 hover:border-line-strong',
                      )}
                      data-mcp-preset={preset.id}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                            <span className="truncate">{preset.name}</span>
                            {preset.featured ? (
                              <span className="rounded border border-[#4a3524] bg-accent-soft/60 px-1.5 py-px font-mono text-[8px] uppercase tracking-[0.06em] text-accent">
                                destacado
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                            {preset.category} · {preset.transport}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.06em]',
                            installed
                              ? 'border-[#2f4034] bg-positive-soft/70 text-positive'
                              : status === 'available'
                                ? 'border-[#2f4034] bg-positive-soft/60 text-positive'
                                : status === 'requires_key'
                                  ? 'border-[#4a3524] bg-accent-soft/60 text-accent'
                                  : 'border-line bg-canvas text-ink-4',
                          )}
                        >
                          {installed ? t('mcp.installed') : MCP_PRESET_STATUS_LABELS[status]}
                        </span>
                      </div>
                      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-3">
                        {preset.description}
                      </p>
                      {(preset.tags ?? []).length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {(preset.tags ?? []).slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] text-ink-4"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {preset.plannedFields?.length ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {preset.plannedFields.map((field) => (
                            <span
                              key={field}
                              className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] text-ink-4"
                            >
                              {field}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-2.5 rounded-lg border border-line bg-canvas/60 px-2.5 py-2">
                        <p className="flex items-center gap-1 font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                          <ShieldCheck className="h-3 w-3" />
                          {t('mcp.permissions')}
                        </p>
                        <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
                          {permissions.join(' · ')}
                        </p>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                        <Button
                          size="sm"
                          variant={comingSoon ? 'secondary' : oneClick && !installed ? 'primary' : 'secondary'}
                          disabled={comingSoon || installingId === preset.id}
                          loading={installingId === preset.id}
                          onClick={() => {
                            if (oneClick && !installed) void handleOneClickInstall(preset);
                            else if (status === 'requires_key' && !installed) openNew(preset.id);
                            else handlePresetClick(preset);
                          }}
                          className="h-7 rounded-lg px-2.5 text-[11px]"
                        >
                          {comingSoon
                            ? t('mcp.comingSoon')
                            : installed
                              ? 'Añadir otro'
                              : oneClick
                                ? t('mcp.install')
                                : t('mcp.configure')}
                        </Button>
                        {preset.sourceUrl && !comingSoon ? (
                          <a
                            href={preset.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10.5px] text-ink-4 underline-offset-2 transition-colors hover:text-ink-2 hover:underline"
                          >
                            Docs
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
              <Wrench className="h-3.5 w-3.5 text-ink-4" />
              Servidores MCP externos
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                {activeServerCount} activos
              </span>
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="mb-3 rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] text-danger-strong"
            >
              {error}
            </p>
          ) : null}

          {servers === null ? (
            <p className="text-[12px] text-ink-4">Cargando servidores MCP…</p>
          ) : servers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-panel/30 p-4">
              <p className="text-[12.5px] font-medium text-ink-2">Sin servidores MCP externos</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                Añade Playwright para navegar y hacer capturas, GitHub para repos/PRs, Context7 para
                documentación actualizada o Fetch para leer páginas web. Los servidores se ejecutan
                en tu equipo y sus credenciales viven en el keychain.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {MCP_PRESETS.filter(
                  (preset) => preset.id !== 'custom' && getMcpPresetStatus(preset) !== 'coming_soon',
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => openNew(preset.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-canvas px-3 py-1.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
                  >
                    <Plus className="h-3 w-3" />
                    {preset.name.replace(' MCP', '')}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {servers.map((server) => {
                const preset = getMcpPreset(server.presetId);
                const state = testState[server.id];
                return (
                  <li
                    key={server.id}
                    className={cn(
                      'rounded-xl border px-3.5 py-3 transition-colors',
                      server.enabled ? 'border-line bg-panel/50' : 'border-line/70 bg-panel/20 opacity-70',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-3">
                          <Wrench className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </span>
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
                          <p className="mt-0.5 break-all font-mono text-[10px] text-ink-4">
                            {server.transport === 'stdio'
                              ? `${server.command ?? ''} ${server.args.join(' ')}`.trim()
                              : server.url}
                          </p>
                          <p className="mt-1 text-[10.5px] text-ink-4">
                            {APPROVAL_POLICY_LABELS[server.approvalPolicy]}
                            {server.hasSecrets
                              ? ` · secretos: ${[...server.envKeys, ...server.headerKeys].join(', ')}`
                              : ' · sin secretos'}
                          </p>
                          {state?.error ? (
                            <p className="mt-1 text-[10.5px] text-danger" role="alert">
                              {state.error}
                            </p>
                          ) : state?.tools !== undefined ? (
                            <p className="mt-1 text-[10.5px] text-positive">
                              Conectado · {state.tools} herramientas
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleTest(server)}
                          disabled={state?.loading}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-line-strong px-2 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
                        >
                          {state?.loading ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          Probar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggle(server)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-line-strong px-2 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                        >
                          {server.enabled ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                          {server.enabled ? 'Desactivar' : 'Activar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(server)}
                          aria-label={`Editar ${server.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 hover:bg-hover hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(server)}
                          aria-label={`Eliminar ${server.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {preset.id !== 'custom' && !server.hasSecrets && preset.secret && !preset.secretOptional ? (
                      <p className="mt-2 text-[10.5px] text-accent">
                        Falta configurar {preset.secretLabel || 'la clave'} (edita el servidor).
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-4">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
          <span>
            Los servidores MCP externos se ejecutan en tu equipo; las herramientas que expongan se
            añaden al router BYOK con la política de permisos elegida. La lectura puede ser
            automática y las escrituras/comandos piden aprobación; puedes cambiarlo por servidor.
            OpenCode conserva además sus propios servidores MCP de su configuración.
          </span>
        </p>
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        size="lg"
        title={form.id ? 'Editar servidor MCP' : 'Añadir servidor MCP'}
        description="Elige un preset o configura cualquier servidor MCP por stdio o Streamable HTTP."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="mcp-server-form" loading={saving}>
              {form.id ? 'Guardar cambios' : 'Guardar servidor'}
            </Button>
          </>
        }
      >
        <form id="mcp-server-form" onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          {formError ? (
            <p role="alert" className="rounded-xl border border-[#4d2b25] bg-danger-soft/70 px-3.5 py-2.5 text-[12px] text-danger-strong">
              {formError}
            </p>
          ) : null}

          <div>
            <label htmlFor="mcp-preset" className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
              Preset
            </label>
            <select
              id="mcp-preset"
              value={form.presetId}
              onChange={(event) => applyPreset(event.target.value)}
              className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-line-strong"
            >
              {MCP_PRESETS.map((preset) => {
                const comingSoon = getMcpPresetStatus(preset) === 'coming_soon';
                return (
                  <option key={preset.id} value={preset.id} disabled={comingSoon}>
                    {preset.name}{comingSoon ? ' · Próximamente' : ''}
                  </option>
                );
              })}
            </select>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
              {getMcpPreset(form.presetId).description}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Nombre"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="Ej. Playwright"
              maxLength={80}
              autoComplete="off"
            />
            <div>
              <label htmlFor="mcp-transport" className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
                Transporte
              </label>
              <select
                id="mcp-transport"
                value={form.transport}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    transport: event.target.value as 'stdio' | 'http',
                  }))
                }
                className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-line-strong"
              >
                <option value="stdio">stdio (comando local)</option>
                <option value="http">HTTP (Streamable HTTP)</option>
              </select>
            </div>
          </div>

          {form.transport === 'stdio' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Comando"
                value={form.command}
                onChange={(event) => setForm((current) => ({ ...current, command: event.target.value }))}
                placeholder="npx"
                hint="npx, uvx, node…"
                autoComplete="off"
              />
              <Input
                label="Argumentos"
                value={form.argsText}
                onChange={(event) => setForm((current) => ({ ...current, argsText: event.target.value }))}
                placeholder="-y @playwright/mcp@latest --headless"
                hint="Separados por espacios"
                autoComplete="off"
              />
            </div>
          ) : (
            <Input
              label="URL"
              value={form.url}
              onChange={(event) => setForm((current) => ({ ...current, url: event.target.value }))}
              placeholder="https://api.githubcopilot.com/mcp/"
              hint="https:// o http://localhost"
              autoComplete="off"
            />
          )}

          {getMcpPreset(form.presetId).secret ? (
            <Input
              label={getMcpPreset(form.presetId).secretLabel || 'Token / API key'}
              type="password"
              value={form.secret}
              onChange={(event) => setForm((current) => ({ ...current, secret: event.target.value }))}
              placeholder={
                form.hasExistingSecrets && !formDestinationChanged && !form.clearSecrets
                  ? 'Dejar en blanco para conservar el secreto actual'
                  : getMcpPreset(form.presetId).secretOptional
                    ? 'Opcional (recomendado)'
                    : 'Pega aquí tu token'
              }
              hint={
                formDestinationChanged && form.hasExistingSecrets
                  ? 'El destino cambió: los secretos anteriores se borrarán; pega el nuevo token si lo necesitas.'
                  : 'Se guarda en el keychain del SO; nunca llega al modelo ni al repo.'
              }
              autoComplete="off"
            />
          ) : form.presetId === 'custom' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="mcp-env" className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
                  Variables de entorno
                </label>
                <textarea
                  id="mcp-env"
                  value={form.envText}
                  onChange={(event) => setForm((current) => ({ ...current, envText: event.target.value }))}
                  rows={3}
                  placeholder={
                    form.existingSecretKeys.length && !formDestinationChanged && !form.clearSecrets
                      ? `Dejar vacío para conservar (${form.existingSecretKeys.join(', ')})`
                      : 'API_KEY=valor\nOTRA=valor'
                  }
                  className="w-full rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 py-2.5 font-mono text-[11.5px] text-ink outline-none placeholder:text-ink-4 focus:border-line-strong"
                />
              </div>
              <div>
                <label htmlFor="mcp-headers" className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
                  Cabeceras HTTP
                </label>
                <textarea
                  id="mcp-headers"
                  value={form.headersText}
                  onChange={(event) => setForm((current) => ({ ...current, headersText: event.target.value }))}
                  rows={3}
                  placeholder="Authorization=Bearer ..."
                  className="w-full rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 py-2.5 font-mono text-[11.5px] text-ink outline-none placeholder:text-ink-4 focus:border-line-strong"
                />
              </div>
            </div>
          ) : null}

          {form.id && form.hasExistingSecrets ? (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3">
              <input
                type="checkbox"
                checked={form.clearSecrets}
                onChange={(event) =>
                  setForm((current) => ({ ...current, clearSecrets: event.target.checked }))
                }
                className="h-4 w-4 accent-[#f2eee5]"
              />
              <span className="text-[12px] leading-relaxed text-ink-3">
                Borrar los secretos guardados al guardar
                {form.secret.trim() || form.envText.trim() || form.headersText.trim()
                  ? ' (salvo los nuevos valores que escribas ahora)'
                  : ''}
                .{' '}
                <span className="text-ink-4">
                  Actuales: {form.existingSecretKeys.join(', ') || 'secretos guardados'}.
                </span>
              </span>
            </label>
          ) : null}

          <div>
            <label htmlFor="mcp-approval" className="mb-1.5 block text-[12.5px] font-medium text-ink-2">
              Permisos de herramientas
            </label>
            <select
              id="mcp-approval"
              value={form.approvalPolicy}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  approvalPolicy: event.target.value as McpApprovalPolicy,
                }))
              }
              className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-line-strong"
            >
              {Object.entries(APPROVAL_POLICY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
              «Lectura auto» usa las anotaciones MCP: las herramientas de solo lectura se ejecutan
              sin interrumpir; el resto pide aprobación. «Siempre» pregunta por todas.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))}
              className="h-4 w-4 accent-[#f2eee5]"
            />
            <span className="text-[12.5px] text-ink-2">Servidor activado</span>
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
        tone="danger"
        title={pendingDelete ? `¿Eliminar «${pendingDelete.name}»?` : '¿Eliminar servidor MCP?'}
        confirmLabel="Eliminar servidor"
        description="Se borrará su configuración y sus secretos del keychain local. Esta acción no se puede deshacer."
      />
    </section>
  );
}
