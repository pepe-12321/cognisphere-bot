import { useState, type FormEvent } from 'react';
import {
  Check,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Skill, SkillDraft } from '../../types';
import { SKILL_TOOL_OPTIONS } from '../../lib/constants';
import { cn } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';

const EMPTY_DRAFT: SkillDraft = {
  name: '',
  description: '',
  instructions: '',
  toolNames: [],
  enabled: true,
};

export function SkillsSettings() {
  const toast = useToast();
  const { skills, actions } = useWorkspace();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Skill | null>(null);
  const [draft, setDraft] = useState<SkillDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Skill | null>(null);

  const openNew = () => {
    setEditing(null);
    setDraft(EMPTY_DRAFT);
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (skill: Skill) => {
    setEditing(skill);
    setDraft({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      toolNames: [...(skill.toolNames ?? [])],
      enabled: skill.enabled,
    });
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = draft.name.trim();
    const instructions = draft.instructions.trim();
    if (name.length < 2) {
      setError('El nombre de la habilidad debe tener al menos 2 caracteres.');
      return;
    }
    if (!instructions) {
      setError('Escribe las instrucciones de la habilidad.');
      return;
    }
    if (
      skills.some(
        (skill) =>
          skill.id !== editing?.id &&
          skill.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
      )
    ) {
      setError('Ya existe una habilidad con ese nombre.');
      return;
    }
    const payload: SkillDraft = {
      name,
      description: draft.description.trim(),
      instructions,
      toolNames: draft.toolNames ?? [],
      enabled: draft.enabled !== false,
    };
    if (editing) {
      actions.updateSkill(editing.id, payload);
      toast.success('Habilidad actualizada.');
    } else {
      const id = actions.createSkill(payload);
      if (!id) {
        setError('No se pudo crear la habilidad. Revisa el nombre y vuelve a intentarlo.');
        return;
      }
      toast.success('Habilidad creada y compartida con todos tus bots.');
    }
    setFormOpen(false);
    setEditing(null);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <Sparkles className="h-4 w-4" strokeWidth={1.8} />
            </span>
            Habilidades · instrucciones reutilizables
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
            Guarda procesos, reglas y formatos de salida una sola vez. Todos tus bots las reciben
            en su system prompt y pueden aplicarlas cuando sean relevantes o al mencionarlas con
            @Nombre.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={openNew}>
          <Plus className="h-3.5 w-3.5" />
          Nueva habilidad
        </Button>
      </div>

      <div className="space-y-3 px-5 py-5 sm:px-6">
        {skills.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-panel/40 p-4">
            <p className="text-[12.5px] font-medium text-ink-2">Sin habilidades todavía</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
              Idea inspirada en Grok Bot y OpenBot: convierte una tarea que funciona en un proceso
              reutilizable. Ejemplo: «Revisión de PR» con pasos, criterios de aceptación y reglas
              de aprobación.
            </p>
            <Button size="sm" className="mt-3" onClick={openNew}>
              <Plus className="h-3.5 w-3.5" />
              Crear mi primera habilidad
            </Button>
          </div>
        ) : (
          <ul className="space-y-2">
            {skills.map((skill) => (
              <li
                key={skill.id}
                className={cn(
                  'rounded-xl border px-3.5 py-3 transition-colors',
                  skill.enabled
                    ? 'border-line bg-panel/50'
                    : 'border-line/70 bg-panel/20 opacity-70',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                      <span className="break-words">{skill.name}</span>
                      {!skill.enabled ? (
                        <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                          desactivada
                        </span>
                      ) : null}
                    </p>
                    {skill.description ? (
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-3">
                        {skill.description}
                      </p>
                    ) : null}
                    {(skill.toolNames ?? []).length > 0 ? (
                      <p className="mt-1 flex flex-wrap gap-1">
                        {(skill.toolNames ?? []).map((toolName) => (
                          <span
                            key={toolName}
                            className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[9px] text-ink-4"
                          >
                            {toolName}
                          </span>
                        ))}
                      </p>
                    ) : null}
                    <p className="mt-1.5 line-clamp-2 whitespace-pre-wrap text-[11px] leading-relaxed text-ink-4">
                      {skill.instructions}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => actions.setSkillEnabled(skill.id, !skill.enabled)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors',
                        skill.enabled
                          ? 'border-line-strong text-ink-3 hover:bg-hover hover:text-ink'
                          : 'border-[#2f4034] text-positive hover:bg-positive-soft/60',
                      )}
                      title={skill.enabled ? 'Desactivar habilidad' : 'Activar habilidad'}
                    >
                      {skill.enabled ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                      {skill.enabled ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(skill)}
                      aria-label={`Editar ${skill.name}`}
                      title="Editar habilidad"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(skill)}
                      aria-label={`Eliminar ${skill.name}`}
                      title="Eliminar habilidad"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11.5px] leading-relaxed text-ink-4">
          Las habilidades se guardan solo en tu espacio local cifrado, se incluyen en las copias de
          seguridad y nunca se envían a Supabase. El contenido se inyecta en el prompt de todos los
          bots (hasta 12 habilidades activas, con un límite de texto para no inflar el contexto).
        </p>
      </div>

      <Modal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        size="lg"
        title={editing ? 'Editar habilidad' : 'Nueva habilidad'}
        description="Describe cuándo usarla, los pasos, cómo validar el resultado y qué requiere aprobación."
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
            <Button type="submit" form="skill-editor-form">
              {editing ? 'Guardar cambios' : 'Crear habilidad'}
            </Button>
          </>
        }
      >
        <form id="skill-editor-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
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
            placeholder="Ej. Revisión de PR"
            maxLength={60}
            hint={`${draft.name.length}/60`}
            data-autofocus="true"
            autoComplete="off"
          />
          <Input
            label="Cuándo usarla"
            value={draft.description}
            onChange={(event) =>
              setDraft((current) => ({ ...current, description: event.target.value }))
            }
            placeholder="Ej. Cuando el usuario pida revisar un pull request o un diff"
            maxLength={240}
            hint={`${draft.description.length}/240`}
            optional
            autoComplete="off"
          />
          <Textarea
            label="Instrucciones"
            value={draft.instructions}
            onChange={(event) =>
              setDraft((current) => ({ ...current, instructions: event.target.value }))
            }
            placeholder={'1. Cuándo aplicarla\n2. Entradas necesarias\n3. Pasos y reglas de decisión\n4. Cómo validar el resultado\n5. Formato de salida\n6. Qué requiere aprobación'}
            maxLength={6000}
            hint={`${draft.instructions.length}/6000`}
            rows={9}
            className="min-h-[180px] font-mono text-[12.5px] leading-relaxed"
            autoComplete="off"
          />
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-ink-2">
                Herramientas que necesita esta habilidad
                <span className="ml-1.5 font-normal text-ink-4">Opcional</span>
              </span>
              {(draft.toolNames ?? []).length > 0 ? (
                <button
                  type="button"
                  onClick={() => setDraft((current) => ({ ...current, toolNames: [] }))}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
                >
                  Quitar todas
                </button>
              ) : null}
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {SKILL_TOOL_OPTIONS.map((option) => {
                const checked = (draft.toolNames ?? []).includes(option.id);
                return (
                  <label
                    key={option.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel/40 px-2.5 py-2 text-[12px] text-ink-3"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          toolNames: event.target.checked
                            ? Array.from(new Set([...(current.toolNames ?? []), option.id]))
                            : (current.toolNames ?? []).filter((id) => id !== option.id),
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[#f2eee5]"
                    />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    <span className="font-mono text-[9px] text-ink-4">{option.id}</span>
                  </label>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-4">
              Si una habilidad declara herramientas, los bots que la tengan concedida las cargarán
              dinámicamente cuando la habilidad aplique o mediante <code className="font-mono text-ink-3">search_tools</code>.
              Las herramientas no declaradas por ninguna habilidad siguen disponibles para todos.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3">
            <input
              type="checkbox"
              checked={draft.enabled !== false}
              onChange={(event) =>
                setDraft((current) => ({ ...current, enabled: event.target.checked }))
              }
              className="h-4 w-4 accent-[#f2eee5]"
            />
            <span className="text-[12.5px] text-ink-2">
              Habilidad activada (se incluye en el prompt de los bots)
            </span>
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          actions.deleteSkill(pendingDelete.id);
          toast.success(`Habilidad «${pendingDelete.name}» eliminada.`);
          setPendingDelete(null);
        }}
        tone="danger"
        title={pendingDelete ? `¿Eliminar «${pendingDelete.name}»?` : '¿Eliminar habilidad?'}
        confirmLabel="Eliminar habilidad"
        description="Los bots dejarán de recibir estas instrucciones. Esta acción no se puede deshacer."
      />
    </section>
  );
}
