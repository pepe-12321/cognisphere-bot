import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Check,
  Cpu,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { ByokAccountPublic } from '../../lib/byok';
import {
  BYOK_PRESETS,
  TASK_LABELS,
  deleteByokAccount,
  detectByokProvider,
  getByokPreset,
  loadByokAccounts,
  rankByokCandidates,
  saveByokAccount,
  type TaskKind,
} from '../../lib/byok';
import { cn } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { ModelStatsPanel } from './ModelStatsPanel';

interface ByokSettingsProps {
  userId: string;
  secretBackend?: string | null;
}

interface AccountFormState {
  id?: string;
  providerId: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  hasExistingKey: boolean;
  keyHint: string;
  originalProviderId?: string;
  originalBaseUrl?: string;
}

const TASK_ORDER: TaskKind[] = ['code', 'review', 'plan', 'general'];

function emptyForm(providerId = 'openrouter'): AccountFormState {
  const preset = getByokPreset(providerId);
  return {
    providerId: preset.id,
    name: preset.id === 'custom' ? '' : preset.name,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.models[0] ?? '',
    hasExistingKey: false,
    keyHint: '',
  };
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

export function ByokSettings({ userId, secretBackend }: ByokSettingsProps) {
  const toast = useToast();
  const { fastMode, actions } = useWorkspace();
  const [accounts, setAccounts] = useState<ByokAccountPublic[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<AccountFormState>(() => emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ByokAccountPublic | null>(null);
  const [toggleBusy, setToggleBusy] = useState<string | null>(null);

  const reload = async () => {
    try {
      const next = await loadByokAccounts(userId);
      setAccounts(next);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'No se pudieron cargar tus proveedores BYOK.',
      );
      setAccounts((current) => current ?? []);
    }
  };

  useEffect(() => {
    let active = true;
    void loadByokAccounts(userId)
      .then((next) => {
        if (active) setAccounts(next);
      })
      .catch((caught) => {
        if (!active) return;
        setError(
          caught instanceof Error ? caught.message : 'No se pudieron cargar tus proveedores BYOK.',
        );
        setAccounts([]);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const openNew = () => {
    setForm(emptyForm());
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (account: ByokAccountPublic) => {
    const preset = getByokPreset(account.providerId);
    const formProviderId = preset.id === account.providerId ? preset.id : 'custom';
    setForm({
      id: account.id,
      providerId: formProviderId,
      name: account.name,
      baseUrl: account.baseUrl,
      apiKey: '',
      model: account.models[0] ?? getByokPreset(formProviderId).models[0] ?? '',
      hasExistingKey: account.hasKey,
      keyHint: account.keyHint,
      originalProviderId: formProviderId,
      originalBaseUrl: account.baseUrl,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handlePresetChange = (providerId: string) => {
    const preset = getByokPreset(providerId);
    setForm((current) => ({
      ...current,
      providerId: preset.id,
      name: preset.id === 'custom' ? current.name : preset.name,
      baseUrl: preset.id === 'custom' ? current.baseUrl : preset.baseUrl,
      model: preset.id === 'custom' ? current.model : (preset.models[0] ?? ''),
    }));
  };

  const handleApiKeyChange = (value: string) => {
    setForm((current) => {
      if (current.id) return { ...current, apiKey: value };
      const detected = detectByokProvider(value);
      if (!detected || detected === current.providerId) {
        return { ...current, apiKey: value };
      }
      const preset = getByokPreset(detected);
      return {
        ...current,
        apiKey: value,
        providerId: preset.id,
        name: preset.name,
        baseUrl: preset.baseUrl,
        model: preset.models[0] ?? '',
      };
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const preset = getByokPreset(form.providerId);
    const name = form.name.trim() || (preset.id === 'custom' ? 'Proveedor personalizado' : preset.name);
    const baseUrl = form.baseUrl.trim();
    const primaryModel = form.model.trim();
    const models = primaryModel ? [primaryModel] : [];
    if (name.length < 2) {
      setFormError('El nombre debe tener al menos 2 caracteres.');
      return;
    }
    if (!baseUrl) {
      setFormError('Introduce la URL base del proveedor en Opciones avanzadas.');
      return;
    }
    if (!primaryModel) {
      setFormError('Elige un modelo o escribe su identificador.');
      return;
    }
    const normalizeUrl = (value: string) => value.trim().replace(/\/+$/, '');
    const destinationChanged = Boolean(
      form.id &&
        ((form.originalProviderId ?? form.providerId) !== form.providerId ||
          normalizeUrl(form.originalBaseUrl ?? form.baseUrl) !== normalizeUrl(baseUrl)),
    );
    const typingKey = form.apiKey.trim().length > 0;
    if (form.id && form.hasExistingKey && destinationChanged && !typingKey) {
      setFormError(
        'Has cambiado el proveedor o la URL base. Vuelve a introducir la API key para no reutilizar la clave anterior con otro destino.',
      );
      return;
    }
    const canKeepExistingKey = Boolean(form.id && form.hasExistingKey && !destinationChanged);
    if (preset.requiresKey && !typingKey && !canKeepExistingKey) {
      setFormError('Introduce la API key del proveedor.');
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      const existing = form.id
        ? (accounts ?? []).find((account) => account.id === form.id)
        : undefined;
      const saved = await saveByokAccount(userId, {
        id: form.id,
        providerId: form.providerId,
        name,
        baseUrl,
        apiKey: typingKey ? form.apiKey.trim() : undefined,
        models,
        enabled: existing ? existing.enabled : true,
      });
      setFormOpen(false);
      await reload();
      toast.success(
        form.id ? `Proveedor «${saved.name}» actualizado.` : `Proveedor «${saved.name}» añadido.`,
      );
    } catch (caught) {
      setFormError(
        caught instanceof Error ? caught.message : 'No se pudo guardar el proveedor BYOK.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (account: ByokAccountPublic) => {
    if (toggleBusy) return;
    setToggleBusy(account.id);
    try {
      await saveByokAccount(userId, {
        id: account.id,
        providerId: account.providerId,
        name: account.name,
        baseUrl: account.baseUrl,
        models: account.models,
        enabled: !account.enabled,
      });
      await reload();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : 'No se pudo actualizar el proveedor.',
      );
    } finally {
      setToggleBusy(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteByokAccount(userId, pendingDelete.id);
      toast.success(`Proveedor «${pendingDelete.name}» eliminado.`);
      setPendingDelete(null);
      await reload();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : 'No se pudo eliminar el proveedor.',
      );
      setPendingDelete(null);
    }
  };

  const enabledAccounts = (accounts ?? []).filter((account) => account.enabled);
  const hasActive = enabledAccounts.length > 0;
  const keyBackendLabel =
    secretBackend === 'keychain'
      ? 'el keychain del sistema operativo'
      : secretBackend === 'archivo_cifrado'
        ? 'un archivo local cifrado (0600)'
        : 'el almacén local seguro';
  const normalizeUrl = (value: string) => value.trim().replace(/\/+$/, '');
  const destinationChanged = Boolean(
    form.id &&
      form.hasExistingKey &&
      ((form.originalProviderId ?? form.providerId) !== form.providerId ||
        normalizeUrl(form.originalBaseUrl ?? form.baseUrl) !== normalizeUrl(form.baseUrl)),
  );
  const activePreset = getByokPreset(form.providerId);
  const detectedProviderId = !form.id ? detectByokProvider(form.apiKey) : null;
  const detectedPreset = detectedProviderId ? getByokPreset(detectedProviderId) : null;
  const modelOptions =
    form.model && !activePreset.models.includes(form.model)
      ? [form.model, ...activePreset.models]
      : activePreset.models;

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <Heading
        icon={<Cpu className="h-4 w-4" strokeWidth={1.8} />}
        title="BYOK · Proveedores y claves"
        description="Trae tus propias claves de cualquier proveedor. El router elige automáticamente modelo y proveedor para cada tarea."
        action={
          <Button size="sm" variant="secondary" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" />
            Añadir proveedor
          </Button>
        }
      />
      <div className="space-y-4 px-5 py-5 sm:px-6">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-panel/40 px-3.5 py-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#4a3524] bg-accent-soft/70 text-accent">
              <Zap className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-ink-2">
                Modo rápido
                <span className="ml-2 rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                  {fastMode ? 'activado' : 'desactivado'}
                </span>
              </p>
              <p className="mt-0.5 max-w-[520px] text-[11.5px] leading-relaxed text-ink-4">
                Prioriza los modelos que respondieron rápido, descarta antes los que se cuelgan
                (timeout de 12 s para el primer token), reduce el prompt/historial enviado y limita
                los reintentos. Recomendado con modelos gratuitos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => actions.setFastMode(!fastMode)}
            aria-pressed={fastMode}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors',
              fastMode
                ? 'border-[#2f4034] bg-positive-soft/60 text-positive hover:bg-positive-soft'
                : 'border-line bg-panel text-ink-3 hover:bg-hover hover:text-ink',
            )}
            title={fastMode ? 'Desactivar modo rápido' : 'Activar modo rápido'}
          >
            {fastMode ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
            {fastMode ? 'Activado' : 'Desactivado'}
          </button>
        </div>

        {accounts === null ? (
          <p className="text-[12px] text-ink-4">Cargando proveedores BYOK…</p>
        ) : accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel/40 p-4">
            <p className="text-[12.5px] font-medium text-ink-2">Sin claves configuradas</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-3">
              No hay credenciales preconfiguradas: la app es estrictamente BYOK. Añade tu primera
              clave (OpenRouter, OpenAI, Anthropic, Gemini, Groq, DeepSeek, Ollama local o cualquier
              endpoint compatible) y el router empezará a repartir las tareas automáticamente.
            </p>
            <Button size="sm" className="mt-3" onClick={openNew}>
              <KeyRound className="h-3.5 w-3.5" />
              Añadir mi primera clave
            </Button>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {accounts.map((account) => {
              const preset = getByokPreset(account.providerId);
              return (
                <li
                  key={account.id}
                  className={cn(
                    'rounded-xl border px-3.5 py-3 transition-colors',
                    account.enabled
                      ? 'border-line bg-panel/50'
                      : 'border-line/70 bg-panel/20 opacity-70',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border',
                          account.enabled
                            ? 'border-[#2f4034] bg-positive-soft text-positive'
                            : 'border-line bg-canvas text-ink-4',
                        )}
                      >
                        <Cpu className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                          {account.name}
                          <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                            {preset.name}
                          </span>
                          {!account.enabled ? (
                            <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                              desactivado
                            </span>
                          ) : null}
                        </p>
                        {account.providerId === 'custom' || preset.local ? (
                          <p className="mt-0.5 break-all font-mono text-[10.5px] text-ink-4">
                            {account.baseUrl}
                          </p>
                        ) : null}
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-ink-4">
                          <KeyRound className="h-3 w-3" />
                          {account.hasKey
                            ? `Clave ${account.keyHint} · guardada en ${keyBackendLabel}`
                            : 'Sin clave (proveedor local o sin auth)'}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleToggle(account)}
                        disabled={toggleBusy !== null}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors disabled:opacity-50',
                          account.enabled
                            ? 'border-line-strong text-ink-3 hover:bg-hover hover:text-ink'
                            : 'border-[#2f4034] text-positive hover:bg-positive-soft/60',
                        )}
                        title={account.enabled ? 'Desactivar proveedor' : 'Activar proveedor'}
                      >
                        {account.enabled ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                        {account.enabled ? 'Desactivar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(account)}
                        aria-label={`Editar ${account.name}`}
                        title="Editar proveedor"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(account)}
                        aria-label={`Eliminar ${account.name}`}
                        title="Eliminar proveedor"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 pl-10">
                    {account.models.slice(0, 8).map((model) => (
                      <span
                        key={model}
                        className="max-w-full truncate rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[9.5px] text-ink-3"
                        title={model}
                      >
                        {model}
                      </span>
                    ))}
                    {account.models.length > 8 ? (
                      <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[9.5px] text-ink-4">
                        +{account.models.length - 8} más
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="rounded-xl border border-line bg-panel/40 p-3.5">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Cpu className="h-3.5 w-3.5 text-accent" />
            Router automático por tarea
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
            Clasifica cada petición y ordena todos tus modelos disponibles por adecuación. Reparte
            la carga entre proveedores, rota claves y hace fallback automático si un modelo falla o
            está limitado.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {TASK_ORDER.map((task) => {
              const top = hasActive ? rankByokCandidates(enabledAccounts, task, 0)[0] : undefined;
              return (
                <div
                  key={task}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas/60 px-2.5 py-2"
                >
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4">
                    {TASK_LABELS[task]}
                  </span>
                  <span
                    className="min-w-0 truncate font-mono text-[10px] text-ink-3"
                    title={top ? `${top.account.name} · ${top.model}` : undefined}
                  >
                    {top ? `${top.account.name} · ${top.model}` : 'Sin proveedor activo'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <ModelStatsPanel />

        <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-4">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
          <span>
            Las claves se guardan por cuenta de usuario en el keychain del sistema operativo
            (Keychain/Credential Manager/Secret Service) y, si no está disponible, en un archivo
            local cifrado AES-256-GCM. Las peticiones HTTP salen desde Rust: la clave nunca se
            expone al webview, no se incluye en backups ni en el repositorio.
          </span>
        </p>
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        size="lg"
        title={form.id ? 'Editar proveedor BYOK' : 'Añadir una API'}
        description="Elige proveedor, modelo y pega tu API key. Nada más."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="byok-account-form" loading={saving}>
              {form.id ? 'Guardar cambios' : 'Guardar'}
            </Button>
          </>
        }
      >
        <form id="byok-account-form" onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          {formError ? (
            <p
              role="alert"
              className="rounded-xl border border-[#4d2b25] bg-danger-soft/70 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
            >
              {formError}
            </p>
          ) : null}

          <div>
            <label
              htmlFor="byok-preset"
              className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
            >
              Proveedor
            </label>
            <select
              id="byok-preset"
              value={form.providerId}
              onChange={(event) => handlePresetChange(event.target.value)}
              className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none transition-colors hover:border-[#423d34] focus:border-accent/55 focus:ring-[3px] focus:ring-accent/10"
            >
              {BYOK_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
              {activePreset.description}
            </p>
          </div>

          {form.providerId === 'custom' ? (
            <Input
              label="URL base"
              value={form.baseUrl}
              onChange={(event) =>
                setForm((current) => ({ ...current, baseUrl: event.target.value }))
              }
              placeholder="https://api.example.com/v1"
              hint="Sin /chat/completions"
              autoComplete="off"
            />
          ) : null}

          <div>
            <label
              htmlFor="byok-model-select"
              className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
            >
              Modelo
            </label>
            {form.providerId === 'custom' || activePreset.models.length === 0 ? (
              <Input
                label=""
                aria-label="Modelo"
                value={form.model}
                onChange={(event) =>
                  setForm((current) => ({ ...current, model: event.target.value }))
                }
                placeholder="Escribe el ID del modelo"
                autoComplete="off"
              />
            ) : (
              <select
                id="byok-model-select"
                value={form.model}
                onChange={(event) =>
                  setForm((current) => ({ ...current, model: event.target.value }))
                }
                className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none transition-colors hover:border-[#423d34] focus:border-accent/55 focus:ring-[3px] focus:ring-accent/10"
              >
                {modelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            )}
          </div>

          <Input
            label="API key"
            type="password"
            value={form.apiKey}
            onChange={(event) => handleApiKeyChange(event.target.value)}
            placeholder={
              form.hasExistingKey && !destinationChanged
                ? `Dejar en blanco para conservar ${form.keyHint}`
                : activePreset.requiresKey
                  ? 'Pega aquí tu API key'
                  : 'Opcional para proveedores locales'
            }
            hint={
              destinationChanged
                ? 'Al cambiar de proveedor o de URL base debes introducir de nuevo la API key.'
                : 'Se guarda en el keychain del SO; nunca vuelve al webview ni al repo.'
            }
            autoComplete="off"
          />

          {detectedPreset && detectedProviderId === form.providerId && !form.id ? (
            <p className="-mt-2 flex items-center gap-1.5 text-[11px] leading-relaxed text-positive">
              <Check className="h-3 w-3 shrink-0" />
              Proveedor detectado automáticamente: {detectedPreset.name}.
            </p>
          ) : null}

          <p className="flex items-start gap-2 rounded-xl border border-line bg-panel/40 px-3 py-2.5 text-[11px] leading-relaxed text-ink-4">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
            <span>
              Eso es todo: Cognisphere guarda la clave en el keychain del sistema y usa este
              proveedor y modelo para tus respuestas.
            </span>
          </p>
        </form>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
        tone="danger"
        title={pendingDelete ? `¿Eliminar «${pendingDelete.name}»?` : '¿Eliminar proveedor?'}
        confirmLabel="Eliminar proveedor"
        description={
          <>
            Se borrará su clave del keychain local y dejará de usarse en el router automático. Esta
            acción no se puede deshacer y no afecta a otros usuarios del equipo.
          </>
        }
      />
    </section>
  );
}
