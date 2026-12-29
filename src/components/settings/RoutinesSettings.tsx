import { useState, type FormEvent } from 'react';
import {
  Check,
  Clock,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Routine, RoutineDraft } from '../../types';
import { cn, formatDateTime } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';

const INTERVAL_OPTIONS = [
  { value: 15, label: 'Cada 15 minutos' },
  { value: 30, label: 'Cada 30 minutos' },
  { value: 60, label: 'Cada hora' },
  { value: 120, label: 'Cada 2 horas' },
  { value: 180, label: 'Cada 3 horas' },
  { value: 360, label: 'Cada 6 horas' },
  { value: 720, label: 'Cada 12 horas' },
  { value: 1440, label: 'Cada día' },
  { value: 10080, label: 'Cada semana' },
] as const;

export function routineIntervalLabel(minutes: number): string {
  const match = INTERVAL_OPTIONS.find((option) => option.value === minutes);
  if (match) return match.label;
  if (minutes % 1440 === 0) {
    const days = Math.round(minutes / 1440);
    return days === 1 ? 'Cada día' : `Cada ${days} días`;
  }
  if (minutes % 60 === 0) {
    const hours = Math.round(minutes / 60);
    return hours === 1 ? 'Cada hora' : `Cada ${hours} horas`;
  }
  return `Cada ${minutes} minutos`;
}

function nextRunLabel(routine: Routine): string {
  if (!routine.enabled) return 'Pausada';
  const baseline = routine.lastRunAt
    ? Date.parse(routine.lastRunAt)
    : Date.parse(routine.createdAt);
  if (!Number.isFinite(baseline)) return 'Pendiente';
  const next = baseline + routine.intervalMinutes * 60_000;
  const diff = next - Date.now();
  if (diff <= 0) return 'Debe ejecutarse en breve';
  const minutes = Math.ceil(diff / 60_000);
  if (minutes < 60) return `Próxima en ~${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 48) return `Próxima en ~${hours} h`;
  return `Próxima en ~${Math.ceil(hours / 24)} días`;
}

export function RoutinesSettings() {
  const toast = useToast();
  const { routines, agents, actions } = useWorkspace();
  const bots = agents.filter((agent) => agent.kind !== 'group');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Routine | null>(null);
  const [draft, setDraft] = useState<RoutineDraft>({
    name: '',
    agentId: '',
    prompt: '',
    intervalMinutes: 60,
    enabled: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Routine | null>(null);

  const openNew = () => {
    setEditing(null);
    setDraft({
      name: '',
      agentId: bots[0]?.id ?? '',
      prompt: '',
      intervalMinutes: 60,
      enabled: true,
    });
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (routine: Routine) => {
    setEditing(routine);
    setDraft({
      name: routine.name,
      agentId: routine.agentId,
      prompt: routine.prompt,
      intervalMinutes: routine.intervalMinutes,
      enabled: routine.enabled,
    });
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = draft.name.trim();
    const prompt = draft.prompt.trim();
    if (name.length < 2) {
      setError('El nombre de la rutina debe tener al menos 2 caracteres.');
      return;
    }
    if (!draft.agentId || !bots.some((bot) => bot.id === draft.agentId)) {
      setError('Selecciona un bot que ejecute la rutina.');
      return;
    }
    if (!prompt) {
      setError('Escribe la instrucción que ejecutará la rutina.');
      return;
    }
    if (
      routines.some(
        (routine) =>
          routine.id !== editing?.id &&
          routine.agentId === draft.agentId &&
          routine.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
      )
    ) {
      setError('Ese bot ya tiene una rutina con el mismo nombre.');
      return;
    }
    const payload: RoutineDraft = {
      name,
      agentId: draft.agentId,
      prompt,
      intervalMinutes: Number(draft.intervalMinutes) || 60,
      enabled: draft.enabled !== false,
    };
    if (editing) {
      actions.updateRoutine(editing.id, payload);
      toast.success('Rutina actualizada.');
    } else {
      const id = actions.createRoutine(payload);
      if (!id) {
        setError('No se pudo crear la rutina. Revisa los datos e inténtalo de nuevo.');
        return;
      }
      toast.success('Rutina creada. Se ejecutará localmente mientras la app esté abierta.');
    }
    setFormOpen(false);
    setEditing(null);
  };

  const handleRunNow = (routine: Routine) => {
    const started = actions.runRoutineNow(routine.id);
    if (started) {
      toast.success(`Rutina «${routine.name}» lanzada en el chat del bot.`);
    } else {
      toast.error('El bot está ocupado respondiendo ahora mismo. Reinténtalo en unos segundos.');
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <Clock className="h-4 w-4" strokeWidth={1.8} />
            </span>
            Rutinas locales · tareas programadas
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
            Programa instrucciones recurrentes para un bot (por ejemplo, un resumen diario o una
            revisión periódica). Se ejecutan en tu equipo mientras Cognisphere Bot esté abierto.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={openNew} disabled={bots.length === 0}>
          <Plus className="h-3.5 w-3.5" />
          Nueva rutina
        </Button>
      </div>

      <div className="space-y-3 px-5 py-5 sm:px-6">
        {bots.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-4 text-[12px] text-ink-4">
            Crea primero un bot para poder asignarle una rutina.
          </p>
        ) : routines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel/40 p-4">
            <p className="text-[12.5px] font-medium text-ink-2">Sin rutinas todavía</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
              Inspirado en las rutinas de Grok Bot: automatiza trabajo repetitivo sin salir de tu
              espacio local. Una rutina nueva espera su primer intervalo o puedes lanzarla con
              «Ejecutar ahora».
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {routines.map((routine) => {
              const bot = agents.find((agent) => agent.id === routine.agentId);
              return (
                <li
                  key={routine.id}
                  className={cn(
                    'rounded-xl border px-3.5 py-3 transition-colors',
                    routine.enabled
                      ? 'border-line bg-panel/50'
                      : 'border-line/70 bg-panel/20 opacity-70',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                        <span className="break-words">{routine.name}</span>
                        <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                          {routineIntervalLabel(routine.intervalMinutes)}
                        </span>
                        {!routine.enabled ? (
                          <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                            pausada
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-ink-3">
                        Bot: {bot?.name ?? 'Bot eliminado'} · {nextRunLabel(routine)}
                      </p>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[11px] leading-relaxed text-ink-4">
                        {routine.prompt}
                      </p>
                      <p className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-4">
                        {routine.lastRunAt
                          ? `Última ejecución: ${formatDateTime(routine.lastRunAt)}`
                          : 'Sin ejecuciones todavía'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleRunNow(routine)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-line-strong px-2 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                        title="Ejecutar ahora en el chat del bot"
                      >
                        <Play className="h-3 w-3" />
                        Ejecutar ahora
                      </button>
                      <button
                        type="button"
                        onClick={() => actions.setRoutineEnabled(routine.id, !routine.enabled)}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors',
                          routine.enabled
                            ? 'border-line-strong text-ink-3 hover:bg-hover hover:text-ink'
                            : 'border-[#2f4034] text-positive hover:bg-positive-soft/60',
                        )}
                        title={routine.enabled ? 'Pausar rutina' : 'Reanudar rutina'}
                      >
                        {routine.enabled ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                        {routine.enabled ? 'Pausar' : 'Reanudar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(routine)}
                        aria-label={`Editar rutina ${routine.name}`}
                        title="Editar rutina"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(routine)}
                        aria-label={`Eliminar rutina ${routine.name}`}
                        title="Eliminar rutina"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[11.5px] leading-relaxed text-ink-4">
          Las rutinas se ejecutan localmente cada ~15 s mientras la aplicación está abierta y el bot
          no está ocupado; no hay servidor en la nube ni se ejecutan con la app cerrada. Cada
          ejecución consume tu cuota o saldo de los proveedores BYOK/OpenCode que configures. El
          historial queda en la conversación activa del bot con el prefijo «Rutina».
        </p>
      </div>

      <Modal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        size="lg"
        title={editing ? 'Editar rutina' : 'Nueva rutina'}
        description="Elige el bot, la instrucción y cada cuánto debe repetirse. Se ejecutará en el chat activo del bot."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" form="routine-editor-form">
              {editing ? 'Guardar cambios' : 'Crear rutina'}
            </Button>
          </>
        }
      >
        <form id="routine-editor-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-[#4d2b25] bg-danger-soft/70 px-3.5 py-2.5 text-[12px] text-danger-strong"
            >
              {error}
            </p>
          ) : null}
          <Input
            label="Nombre"
            value={draft.name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            placeholder="Ej. Resumen diario del proyecto"
            maxLength={60}
            hint={`${draft.name.length}/60`}
            data-autofocus="true"
            autoComplete="off"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="routine-agent"
                className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
              >
                Bot que la ejecuta
              </label>
              <select
                id="routine-agent"
                value={draft.agentId}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, agentId: event.target.value }))
                }
                className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-accent/55"
              >
                {bots.map((bot) => (
                  <option key={bot.id} value={bot.id}>
                    {bot.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="routine-interval"
                className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
              >
                Frecuencia
              </label>
              <select
                id="routine-interval"
                value={draft.intervalMinutes}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    intervalMinutes: Number(event.target.value),
                  }))
                }
                className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-accent/55"
              >
                {INTERVAL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Textarea
            label="Instrucción de la rutina"
            value={draft.prompt}
            onChange={(event) =>
              setDraft((current) => ({ ...current, prompt: event.target.value }))
            }
            placeholder="Ej. Revisa el estado de Git y los tests del proyecto vinculado. Devuelve un resumen breve con riesgos y próximos pasos. No escribas archivos sin aprobación."
            maxLength={8000}
            hint={`${draft.prompt.length}/8000`}
            rows={7}
            className="min-h-[150px] text-[13px] leading-relaxed"
            autoComplete="off"
          />
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3">
            <input
              type="checkbox"
              checked={draft.enabled !== false}
              onChange={(event) =>
                setDraft((current) => ({ ...current, enabled: event.target.checked }))
              }
              className="h-4 w-4 accent-[#f2eee5]"
            />
            <span className="text-[12.5px] text-ink-2">Rutina activada</span>
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          actions.deleteRoutine(pendingDelete.id);
          toast.success(`Rutina «${pendingDelete.name}» eliminada.`);
          setPendingDelete(null);
        }}
        tone="danger"
        title={pendingDelete ? `¿Eliminar la rutina «${pendingDelete.name}»?` : '¿Eliminar rutina?'}
        confirmLabel="Eliminar rutina"
        description="Se detendrán sus futuras ejecuciones. Los mensajes ya generados permanecen en el historial del bot."
      />
    </section>
  );
}
