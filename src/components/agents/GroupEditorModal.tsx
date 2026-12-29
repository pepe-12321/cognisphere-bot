import { useEffect, useState, type FormEvent } from 'react';
import { Check, Dices, HardDrive, UsersRound } from 'lucide-react';
import type { Agent, GroupDraft } from '../../types';
import { LIMITS } from '../../lib/constants';
import { cn } from '../../lib/utils';
import { BotAvatar } from '../bots/BotAvatar';
import { BotAvatarGallery } from '../bots/BotAvatarGallery';
import {
  avatarConfigFromId,
  BotAvatarCustomizer,
  customAvatarIdFromConfig,
} from '../bots/BotAvatarCustomizer';
import { pickRandomBotAvatar } from '../bots/botAvatarVariants';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { Modal } from '../ui/Modal';

export const MAX_GROUP_MEMBERS = 8;

interface GroupEditorModalProps {
  open: boolean;
  group?: Agent | null;
  /** Todos los agentes del espacio; solo se muestran los bots. */
  agents: Agent[];
  onClose: () => void;
  onSave: (draft: GroupDraft) => void;
  defaultAvatarId?: string;
}

const EMPTY_DRAFT: GroupDraft = {
  name: '',
  description: '',
  avatar: 'azul-blob',
  memberIds: [],
};

export function GroupEditorModal({
  open,
  group,
  agents,
  onClose,
  onSave,
  defaultAvatarId,
}: GroupEditorModalProps) {
  const isEditing = Boolean(group);
  const bots = agents.filter((agent) => agent.kind !== 'group');
  const [draft, setDraft] = useState<GroupDraft>(() => ({
    ...EMPTY_DRAFT,
    avatar: defaultAvatarId ?? EMPTY_DRAFT.avatar,
  }));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(
      group
        ? {
            name: group.name,
            description: group.description,
            avatar: group.avatar,
            memberIds: (group.memberIds ?? []).filter((id) =>
              bots.some((bot) => bot.id === id),
            ),
          }
        : {
            ...EMPTY_DRAFT,
            avatar: defaultAvatarId ?? pickRandomBotAvatar().id,
            memberIds: [],
          },
    );
    setError(null);
    // `bots` se deriva de `agents`; solo debe reinicializar al abrir/cambiar grupo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, group, defaultAvatarId]);

  const toggleMember = (botId: string) => {
    setDraft((current) => {
      const selected = current.memberIds.includes(botId);
      if (!selected && current.memberIds.length >= MAX_GROUP_MEMBERS) {
        setError(`Un grupo puede tener hasta ${MAX_GROUP_MEMBERS} bots.`);
        return current;
      }
      setError(null);
      return {
        ...current,
        memberIds: selected
          ? current.memberIds.filter((id) => id !== botId)
          : [...current.memberIds, botId],
      };
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (name.length < 2) {
      setError('El nombre del grupo debe tener al menos 2 caracteres.');
      return;
    }
    if (
      agents.some(
        (agent) =>
          agent.kind === 'group' &&
          agent.id !== group?.id &&
          agent.name.trim().toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
      )
    ) {
      setError('Ya existe un grupo con ese nombre. Usa un nombre distinto.');
      return;
    }
    if (draft.memberIds.length === 0) {
      setError('Añade al menos un bot al grupo.');
      return;
    }
    setError(null);
    onSave({
      name,
      description: draft.description.trim(),
      avatar: draft.avatar,
      memberIds: draft.memberIds,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isEditing ? 'Editar grupo' : 'Nuevo grupo'}
      description={
        isEditing
          ? 'Cambia el nombre, la mascota o los bots que participan en este chat grupal.'
          : 'Reúne varios bots en un chat. Todos ven lo que dicen los demás y pueden colaborar entre ellos.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="group-editor-form" disabled={bots.length === 0}>
            {isEditing ? 'Guardar cambios' : 'Crear grupo'}
          </Button>
        </>
      }
    >
      <form id="group-editor-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="flex items-start gap-3.5 rounded-xl border border-line bg-panel/60 p-3.5">
          <span className="mt-0.5 inline-flex animate-bot-pop">
            <BotAvatar variant={draft.avatar} size={48} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[13.5px] font-semibold text-ink">
                {draft.name.trim() || 'Tu nuevo grupo'}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                <UsersRound className="h-2.5 w-2.5" />
                Chat grupal
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-ink-4">
              {draft.description.trim() ||
                `${draft.memberIds.length} de ${bots.length} bots seleccionados`}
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
          label="Nombre del grupo"
          name="group-name"
          placeholder="Ej. Equipo de backend"
          value={draft.name}
          onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          maxLength={LIMITS.agentName}
          hint={`${draft.name.length}/${LIMITS.agentName}`}
          data-autofocus="true"
          autoComplete="off"
        />

        <Input
          label="Descripción"
          name="group-description"
          placeholder="Para qué sirve este grupo"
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
            <span className="text-[12.5px] font-medium text-ink-2">
              Bots del grupo
              <span className="ml-1.5 font-normal tabular-nums text-ink-4">
                {draft.memberIds.length}/{MAX_GROUP_MEMBERS}
              </span>
            </span>
            {draft.memberIds.length > 0 ? (
              <button
                type="button"
                onClick={() => setDraft((current) => ({ ...current, memberIds: [] }))}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              >
                Quitar todos
              </button>
            ) : null}
          </div>

          {bots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line-strong px-3.5 py-5 text-center">
              <p className="text-[12.5px] font-medium text-ink-2">Primero crea algún bot</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                Los grupos se forman con bots de tu espacio local.
              </p>
            </div>
          ) : (
            <ul className="max-h-[212px] space-y-1.5 overflow-y-auto pr-1">
              {bots.map((bot) => {
                const selected = draft.memberIds.includes(bot.id);
                return (
                  <li key={bot.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={selected}
                      onClick={() => toggleMember(bot.id)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
                        selected
                          ? 'border-line-strong bg-raised'
                          : 'border-line bg-panel/40 hover:border-line-strong hover:bg-panel',
                      )}
                    >
                      <BotAvatar variant={bot.avatar} size={30} className="shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-ink-2">
                          {bot.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-ink-4">
                          {bot.description || bot.systemPrompt.trim() || 'Bot local'}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                          selected
                            ? 'border-ink bg-ink text-[#151515]'
                            : 'border-line-strong bg-canvas text-transparent',
                        )}
                        aria-hidden="true"
                      >
                        <Check className="h-3 w-3" strokeWidth={2.5} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-ink-2">Mascota del grupo</span>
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
          <div className="max-h-[176px] overflow-y-auto pr-1">
            <BotAvatarGallery
              selectedId={draft.avatar}
              onSelect={(variant) => setDraft((current) => ({ ...current, avatar: variant.id }))}
              size={38}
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
          <UsersRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
          <p>
            <strong className="font-medium text-ink-2">Cómo funciona el grupo.</strong> Cuando
            escribes sin mencionar a nadie, responden todos los bots en orden y cada uno ve lo que
            dijeron los anteriores. Si escribes <span className="font-mono text-ink-3">@Nombre</span>{' '}
            solo responde ese bot. También puedes pedirle a un bot que avise o delegue en otro con
            la herramienta de mensajería entre agentes.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-panel/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-4">
          <HardDrive className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
          <p>
            El grupo, sus miembros y su historial se guardan únicamente en tu almacenamiento local
            cifrado. Supabase nunca los recibe.
          </p>
        </div>
      </form>
    </Modal>
  );
}
