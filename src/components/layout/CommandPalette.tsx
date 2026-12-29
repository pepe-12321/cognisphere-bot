import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bot,
  Clock,
  FolderOpen,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { cn, truncate } from '../../lib/utils';
import { Modal } from '../ui/Modal';

type ResultGroup = 'Acciones' | 'Bots y grupos' | 'Conversaciones' | 'Habilidades' | 'Rutinas' | 'Ajustes';

interface PaletteResult {
  id: string;
  group: ResultGroup;
  label: string;
  sub: string;
  icon: ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectAgent: (agentId: string) => void;
  onSelectConversation: (agentId: string, conversationId: string) => void;
  onOpenSettings: (sectionId: string) => void;
  onNewAgent: () => void;
  onNewGroup: () => void;
  onNewChat: () => void;
  onOpenProject: () => void;
}

function makeSnippet(content: string, needle: string): string {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (!needle || clean.length <= 90) return truncate(clean, 90);
  const index = clean.toLocaleLowerCase('es').indexOf(needle);
  if (index < 0) return truncate(clean, 90);
  const start = Math.max(0, index - 32);
  const slice = clean.slice(start, start + 90);
  return `${start > 0 ? '…' : ''}${slice}${start + 90 < clean.length ? '…' : ''}`;
}

export function CommandPalette({
  open,
  onClose,
  onSelectAgent,
  onSelectConversation,
  onOpenSettings,
  onNewAgent,
  onNewGroup,
  onNewChat,
  onOpenProject,
}: CommandPaletteProps) {
  const { workspace, agents, skills, routines } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    const needle = query.trim().toLocaleLowerCase('es');
    const matches = (...values: Array<string | null | undefined>) =>
      !needle || values.some((value) => (value ?? '').toLocaleLowerCase('es').includes(needle));
    const items: PaletteResult[] = [];

    const agentById = new Map(agents.map((agent) => [agent.id, agent]));
    for (const agent of agents) {
      if (!matches(agent.name, agent.description, agent.kind === 'group' ? 'grupo' : 'bot')) {
        continue;
      }
      const members = (agent.memberIds ?? []).length;
      items.push({
        id: `agent:${agent.id}`,
        group: 'Bots y grupos',
        label: agent.name,
        sub:
          agent.kind === 'group'
            ? `Grupo · ${members} ${members === 1 ? 'bot' : 'bots'}${agent.description ? ` · ${agent.description}` : ''}`
            : `Bot · ${agent.description || 'Sin descripción'}`,
        icon:
          agent.kind === 'group' ? (
            <UsersRound className="h-3.5 w-3.5" />
          ) : (
            <Bot className="h-3.5 w-3.5" />
          ),
        run: () => onSelectAgent(agent.id),
      });
    }

    let conversationMatches = 0;
    for (const conversation of workspace.conversations) {
      if (conversationMatches >= 10) break;
      const owner = agentById.get(conversation.agentId);
      const titleMatch = matches(conversation.title);
      const matchedMessage = needle
        ? [...conversation.messages].reverse().find((message) => matches(message.content))
        : undefined;
      if (!titleMatch && !matchedMessage) continue;
      conversationMatches += 1;
      const preview = matchedMessage
        ? makeSnippet(matchedMessage.content, needle)
        : makeSnippet(
            [...conversation.messages].reverse().find((message) => message.content.trim())
              ?.content ?? 'Sin mensajes todavía',
            needle,
          );
      items.push({
        id: `conversation:${conversation.id}`,
        group: 'Conversaciones',
        label: conversation.title || 'Nuevo chat',
        sub: `${owner?.name ?? 'Agente'} · ${preview}`,
        icon: <MessageSquare className="h-3.5 w-3.5" />,
        run: () => onSelectConversation(conversation.agentId, conversation.id),
      });
    }

    for (const skill of skills) {
      if (!matches(skill.name, skill.description, skill.instructions, 'habilidad skill')) continue;
      items.push({
        id: `skill:${skill.id}`,
        group: 'Habilidades',
        label: skill.name,
        sub: `${skill.enabled ? 'Habilidad activa' : 'Habilidad desactivada'} · ${skill.description || 'Instrucciones reutilizables'}`,
        icon: <Sparkles className="h-3.5 w-3.5" />,
        run: () => onOpenSettings('settings-skills'),
      });
    }

    for (const routine of routines) {
      if (!matches(routine.name, routine.prompt, 'rutina routine')) continue;
      const owner = agentById.get(routine.agentId);
      items.push({
        id: `routine:${routine.id}`,
        group: 'Rutinas',
        label: routine.name,
        sub: `Rutina ${routine.enabled ? 'activa' : 'pausada'} · ${owner?.name ?? 'Bot'} · ${truncate(routine.prompt, 70)}`,
        icon: <Clock className="h-3.5 w-3.5" />,
        run: () => onOpenSettings('settings-routines'),
      });
    }

    const actions: Array<PaletteResult> = [
      {
        id: 'action:new-chat',
        group: 'Acciones',
        label: 'Nuevo chat',
        sub: 'Abrir una conversación nueva con el agente activo',
        icon: <Plus className="h-3.5 w-3.5" />,
        run: onNewChat,
      },
      {
        id: 'action:new-agent',
        group: 'Acciones',
        label: 'Nuevo agente',
        sub: 'Crear un bot local con nombre, descripción y mascota',
        icon: <Bot className="h-3.5 w-3.5" />,
        run: onNewAgent,
      },
      {
        id: 'action:new-group',
        group: 'Acciones',
        label: 'Nuevo grupo de bots',
        sub: 'Crear un chat grupal con varios bots',
        icon: <UsersRound className="h-3.5 w-3.5" />,
        run: onNewGroup,
      },
      {
        id: 'action:project',
        group: 'Acciones',
        label: 'Proyecto local',
        sub: 'Vincular o cambiar la carpeta del proyecto',
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        run: onOpenProject,
      },
    ];
    for (const action of actions) {
      if (matches(action.label, action.sub, 'accion')) items.push(action);
    }

    const settingsSections: Array<[string, string, string, string]> = [
      ['settings-top', 'Ajustes generales', 'Perfil, almacenamiento y copias', 'ajustes settings'],
      ['settings-agents', 'Mascotas de los bots', 'Cambiar avatar del agente activo', 'mascota avatar'],
      ['settings-byok', 'Modelos y BYOK', 'Proveedores, claves y router automático', 'byok modelos proveedores claves'],
      ['settings-mcp', 'MCP local y servidores', 'Herramientas locales y servidores MCP externos', 'mcp herramientas servidores'],
      ['settings-opencode', 'OpenCode', 'Modelo y delegación de programación', 'opencode programar'],
      ['settings-skills', 'Habilidades', 'Instrucciones reutilizables para todos los bots', 'habilidades skills'],
      ['settings-routines', 'Rutinas', 'Tareas programadas locales', 'rutinas routines'],
      ['settings-storage', 'Almacenamiento y copias', 'Exportar, importar y restaurar copias', 'almacenamiento backups copias'],
      ['settings-security', 'Privacidad y seguridad', 'Cifrado local y sesión', 'seguridad privacidad cifrado'],
    ];
    for (const [id, label, sub, aliases] of settingsSections) {
      if (!matches(label, sub, aliases)) continue;
      items.push({
        id,
        group: 'Ajustes',
        label,
        sub,
        icon: <Settings className="h-3.5 w-3.5" />,
        run: () => onOpenSettings(id),
      });
    }

    return items;
  }, [
    agents,
    onNewAgent,
    onNewChat,
    onNewGroup,
    onOpenProject,
    onOpenSettings,
    onSelectAgent,
    onSelectConversation,
    query,
    routines,
    skills,
    workspace.conversations,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runResult = (result: PaletteResult | undefined) => {
    if (!result) return;
    onClose();
    result.run();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Búsqueda global"
      description="Encuentra bots, grupos, conversaciones, mensajes, habilidades, rutinas, ajustes y acciones. Atajo: Ctrl/Cmd + K."
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((index) => Math.min(results.length - 1, index + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((index) => Math.max(0, index - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                runResult(results[activeIndex]);
              }
            }}
            placeholder="Escribe para buscar en todo tu espacio local…"
            aria-label="Buscar en Cognisphere"
            data-autofocus="true"
            autoComplete="off"
            className="h-11 w-full rounded-xl border border-line-strong bg-[#1c1c1c] pl-10 pr-3 text-[14px] text-ink outline-none placeholder:text-ink-4 focus:border-accent/55 focus:ring-[3px] focus:ring-accent/10"
          />
        </div>

        {results.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-8 text-center text-[12.5px] text-ink-4">
            Sin resultados para «{query.trim()}». Prueba con el nombre de un bot, una conversación,
            una habilidad o un ajuste.
          </p>
        ) : (
          <ul className="max-h-[430px] space-y-1 overflow-y-auto pr-1" role="listbox" aria-label="Resultados">
            {results.map((result, index) => (
              <li key={result.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runResult(result)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                    index === activeIndex
                      ? 'border-line-strong bg-raised'
                      : 'border-transparent hover:border-line hover:bg-panel/70',
                  )}
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-3">
                    {result.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[12.5px] font-medium text-ink-2">
                        {result.label}
                      </span>
                      <span className="rounded border border-line bg-canvas px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-4">
                        {result.group}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-ink-4">
                      {result.sub}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
