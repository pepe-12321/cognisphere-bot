import { useEffect, useState, type FormEvent } from 'react';
import { Brain, Cpu, Dices, HardDrive, Sparkles, X } from 'lucide-react';
import type { Agent, AgentDraft, AgentMemory, Skill } from '../../types';
import { LIMITS } from '../../lib/constants';
import { buildAgentIdentityPrompt } from '../../lib/agentPrompt';
import { BotAvatar } from '../bots/BotAvatar';
import { BotAvatarGallery } from '../bots/BotAvatarGallery';
import {
  avatarConfigFromId,
  BotAvatarCustomizer,
  customAvatarIdFromConfig,
} from '../bots/BotAvatarCustomizer';
import { AUTONOMY_LEVELS, AUTONOMY_META, normalizeAutonomy } from '../../lib/autonomy';
import { pickRandomBotAvatar } from '../bots/botAvatarVariants';
import { Button } from '../ui/Button';
import { Input, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';

interface AgentEditorModalProps {
  open: boolean;
  agent?: Agent | null;
  onClose: () => void;
  onSave: (draft: AgentDraft) => void;
  defaultAvatarId?: string;
  /** Nombres de otros bots del espacio para impedir duplicados ambiguos. */
  existingNames?: string[];
  /** Memoria local viva del bot (se actualiza al borrar recuerdos). */
  memories?: AgentMemory[];
  onDeleteMemory?: (memoryId: string) => void;
  /** Biblioteca de habilidades del espacio para conceder permisos por bot. */
  skills?: Skill[];
}

const EMPTY_DRAFT: AgentDraft = {
  name: '',
  description: '',
  systemPrompt: '',
  color: 'amber',
  avatar: 'azul-blob',
  silentTools: undefined,
  autonomy: 'assisted',
};

export function AgentEditorModal({
  open,
  agent,
  onClose,
  onSave,
  defaultAvatarId,
  existingNames = [],
  memories = [],
  onDeleteMemory,
  skills = [],
}: AgentEditorModalProps) {
  const isEditing = Boolean(agent);
  const [draft, setDraft] = useState<AgentDraft>(() => ({
    ...EMPTY_DRAFT,
    avatar: defaultAvatarId ?? EMPTY_DRAFT.avatar,
  }));
  const [error, setError] = useState<string | null>(null);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setDraft(
      agent
        ? {
            name: agent.name,
            description: agent.description,
            systemPrompt: agent.systemPrompt,
            color: agent.color,
            avatar: agent.avatar,
            silentTools: agent.silentTools,
            autonomy: normalizeAutonomy(agent.autonomy),
          }
        : {
            ...EMPTY_DRAFT,
            avatar: defaultAvatarId ?? pickRandomBotAvatar().id,
          },
    );
    setSelectedSkillIds(
      agent
        ? agent.skillIds === undefined
          ? skills.map((skill) => skill.id)
          : agent.skillIds.filter((id) => skills.some((skill) => skill.id === id))
        : [],
    );
    setError(null);
    // `skills` se lee al abrir/cambiar de agente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, agent, defaultAvatarId]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (name.length < 2) {
      setError('El nombre debe tener al menos 2 caracteres.');
      return;
    }
    if (
      existingNames.some(
        (existing) => existing.trim().toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
      )
    ) {
      setError('Ya existe un bot con ese nombre. Usa un nombre distinto para evitar ambigüedad.');
      return;
    }
    setError(null);
    onSave({
      name,
      description: draft.description.trim(),
      systemPrompt: draft.systemPrompt.trim(),
      color: draft.color,
      avatar: draft.avatar,
      skillIds: selectedSkillIds,
      silentTools: draft.silentTools,
      autonomy: normalizeAutonomy(draft.autonomy),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isEditing ? 'Editar agente' : 'Nuevo agente'}
      description={
        isEditing
          ? 'Ajusta su identidad y mascota. El router BYOK elegirá el modelo según la tarea.'
          : 'Define un nombre, una personalidad y elige su mascota. El router BYOK elegirá el proveedor y modelo según la tarea.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="agent-editor-form">
            {isEditing ? 'Guardar cambios' : 'Crear agente'}
          </Button>
        </>
      }
    >
      <form id="agent-editor-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="flex items-start gap-3.5 rounded-xl border border-line bg-panel/60 p-3.5">
          <span className="mt-0.5 inline-flex animate-bot-pop">
            <BotAvatar variant={draft.avatar} size={48} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[13.5px] font-semibold text-ink">
                {draft.name.trim() || 'Tu nuevo agente'}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                <Cpu className="h-2.5 w-2.5" />
                Router BYOK
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-ink-4">
              {draft.description.trim() ||
                'La descripción aparecerá en la barra lateral para identificar su rol.'}
            </p>
          </div>
        </div>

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
          name="agent-name"
          placeholder="Ej. Revisor de seguridad"
          value={draft.name}
          onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          maxLength={LIMITS.agentName}
          hint={`${draft.name.length}/${LIMITS.agentName}`}
          data-autofocus="true"
          autoComplete="off"
        />

        <Input
          label="Descripción"
          name="agent-description"
          placeholder="Qué hace y cuándo usar este agente"
          value={draft.description}
          onChange={(event) =>
            setDraft((current) => ({ ...current, description: event.target.value }))
          }
          maxLength={LIMITS.agentDescription}
          hint={`${draft.description.length}/${LIMITS.agentDescription}`}
          optional
          autoComplete="off"
        />

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-ink-2">Mascota del agente</span>
            <button
              type="button"
              onClick={() =>
                setDraft((current) => ({ ...current, avatar: pickRandomBotAvatar().id }))
              }
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
            >
              <Dices className="h-3 w-3" />
              Aleatoria
            </button>
          </div>
          <div className="max-h-[224px] overflow-y-auto pr-1">
            <BotAvatarGallery
              selectedId={draft.avatar}
              onSelect={(variant) => setDraft((current) => ({ ...current, avatar: variant.id }))}
              size={40}
            />
          </div>
          <BotAvatarCustomizer
            className="mt-3"
            value={avatarConfigFromId(draft.avatar)}
            onChange={(config) =>
              setDraft((current) => ({
                ...current,
                avatar: customAvatarIdFromConfig(config),
              }))
            }
          />
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-4">
          <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
          <p>
            <strong className="font-medium text-ink-2">Modelo automático (BYOK).</strong> El router
            clasifica cada tarea (código, revisión, planificación o general) y elige el mejor modelo
            disponible entre tus proveedores configurados en Ajustes → BYOK. No hay modelo fijo por
            agente ni claves preconfiguradas. Tu nombre y descripción forman siempre la base de su
            system prompt; aquí solo añades personalidad o instrucciones extra.
          </p>
        </div>

        <div className="rounded-xl border border-line bg-panel/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12.5px] font-medium text-ink-2">
              Habilidades de este bot
              <span className="ml-1.5 font-normal tabular-nums text-ink-4">
                {selectedSkillIds.length}/{skills.length}
              </span>
            </p>
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
              Permisos por bot
            </span>
          </div>
          {skills.length === 0 ? (
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
              No hay habilidades en la biblioteca. Créalas en Ajustes → Habilidades y asígnalas a
              los bots que deban usarlas.
            </p>
          ) : (
            <ul className="mt-2.5 max-h-[150px] space-y-1.5 overflow-y-auto pr-1">
              {skills.map((skill) => {
                const checked = selectedSkillIds.includes(skill.id);
                return (
                  <li key={skill.id}>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-canvas/60 px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          setSelectedSkillIds((current) =>
                            event.target.checked
                              ? Array.from(new Set([...current, skill.id]))
                              : current.filter((id) => id !== skill.id),
                          )
                        }
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#f2eee5]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink-2">
                          {skill.name}
                          {!skill.enabled ? (
                            <span className="rounded border border-line bg-panel px-1.5 py-px font-mono text-[8px] uppercase tracking-[0.08em] text-ink-4">
                              desactivada
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-4">
                          {skill.description || 'Instrucciones reutilizables'}
                          {(skill.toolNames ?? []).length > 0
                            ? ` · Herramientas: ${(skill.toolNames ?? []).join(', ')}`
                            : ''}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-ink-4">
            El bot solo recibe en su prompt las habilidades marcadas aquí. Si una habilidad declara
            herramientas, estas se cargan dinámicamente cuando la habilidad aplica o mediante{' '}
            <span className="font-mono text-ink-3">search_tools</span>.
          </p>
        </div>

        <div>
          <label
            htmlFor="agent-tool-mode"
            className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
          >
            Panel de herramientas
          </label>
          <select
            id="agent-tool-mode"
            value={
              draft.silentTools === undefined
                ? 'inherit'
                : draft.silentTools
                  ? 'silent'
                  : 'show'
            }
            onChange={(event) => {
              const value = event.target.value;
              setDraft((current) => ({
                ...current,
                silentTools: value === 'inherit' ? undefined : value === 'silent',
              }));
            }}
            className="h-11 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3.5 text-[13px] text-ink outline-none focus:border-accent/55"
          >
            <option value="inherit">Heredar ajuste global</option>
            <option value="show">Mostrar actividad de herramientas</option>
            <option value="silent">Modo silencioso (solo progreso y errores)</option>
          </select>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
            En modo silencioso las herramientas se ocultan durante la respuesta; las aprobaciones
            pendientes y los errores siguen siendo visibles.
          </p>
        </div>

        <div>
          <label
            htmlFor="agent-autonomy"
            className="mb-1.5 block text-[12.5px] font-medium text-ink-2"
          >
            Autonomía del bot
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            {AUTONOMY_LEVELS.map((level) => {
              const meta = AUTONOMY_META[level];
              const active = normalizeAutonomy(draft.autonomy) === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => setDraft((current) => ({ ...current, autonomy: level }))}
                  aria-pressed={active}
                  className={
                    active
                      ? 'rounded-xl border border-accent/50 bg-accent-soft/50 p-3 text-left'
                      : 'rounded-xl border border-line bg-panel/40 p-3 text-left transition-colors hover:border-line-strong'
                  }
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-ink">{meta.label}</span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                      {meta.short}
                    </span>
                  </span>
                  <span className="mt-1 block text-[10.5px] leading-relaxed text-ink-4">
                    {meta.description}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
            Los niveles Asistido y Autónomo añaden más pasos de herramienta por turno y una
            directiva de resolución autónoma al prompt del bot. Las acciones sensibles siguen
            quedando registradas en el panel de herramientas.
          </p>
        </div>

        <Textarea
          label="Instrucciones adicionales"
          name="agent-system-prompt"
          placeholder="Ej. Eres un ingeniero de software senior. Respondes con ejemplos breves y priorizas la claridad…"
          value={draft.systemPrompt}
          onChange={(event) =>
            setDraft((current) => ({ ...current, systemPrompt: event.target.value }))
          }
          maxLength={LIMITS.agentSystemPrompt}
          hint={`${draft.systemPrompt.length}/${LIMITS.agentSystemPrompt}`}
          optional
          rows={5}
          className="min-h-[112px] font-mono text-[12.5px] leading-relaxed"
        />

        <div className="rounded-xl border border-line bg-canvas/50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.12em] text-ink-4">
              Identidad y rol · vista previa del system prompt
            </span>
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
              Automático
            </span>
          </div>
          <pre className="mt-2.5 max-h-[156px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[#1b1b1b] px-3 py-2.5 font-mono text-[11px] leading-relaxed text-ink-3">
            {buildAgentIdentityPrompt({
              name: draft.name,
              description: draft.description,
              systemPrompt: draft.systemPrompt,
            })}
          </pre>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-4">
            El prompt final siempre incluye tu nombre y descripción, más el conocimiento de las
            herramientas disponibles (MCP local y externo, OpenCode y mensajería entre bots). Los
            cambios de nombre o descripción actualizan el prompt automáticamente.
          </p>
        </div>

        {isEditing ? (
          <div className="rounded-xl border border-line bg-panel/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                <Brain className="h-3.5 w-3.5 text-accent" />
                Memoria local del bot
                <span className="font-normal tabular-nums text-ink-4">({memories.length})</span>
              </p>
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                remember / forget_memory
              </span>
            </div>
            {memories.length === 0 ? (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-4">
                Sin recuerdos todavía. Pídele en el chat «recuerda que…» y los guardará aquí para
                futuras conversaciones.
              </p>
            ) : (
              <ul className="mt-2.5 max-h-[150px] space-y-1.5 overflow-y-auto pr-1">
                {memories.map((memory) => (
                  <li
                    key={memory.id}
                    className="flex items-start gap-2 rounded-lg border border-line bg-canvas/60 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-3"
                  >
                    <span className="min-w-0 flex-1 break-words">{memory.content}</span>
                    {onDeleteMemory ? (
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(memory.id)}
                        aria-label={`Borrar recuerdo: ${memory.content}`}
                        title="Borrar recuerdo"
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-4 transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-4">
          <HardDrive className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
          <p>
            Este agente, su mascota y su prompt se guardan únicamente en tu almacenamiento local
            cifrado. Supabase nunca los recibe; tus claves BYOK viven en el keychain del sistema
            operativo.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-ink-4">
          <Sparkles className="h-3 w-3" />
          <span>
            {isEditing
              ? 'Los chats existentes conservan su historial; el nuevo prompt aplica a partir de ahora.'
              : 'Podrás editarlo, cambiar su mascota o eliminarlo cuando quieras desde la barra lateral.'}
          </span>
        </div>
      </form>
    </Modal>
  );
}
