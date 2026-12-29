import {
  ArrowUpRight,
  AtSign,
  Bot,
  FileSearch,
  HardDrive,
  ListTree,
  UsersRound,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import type { Agent } from '../../types';
import { BotAvatar } from '../bots/BotAvatar';

interface Suggestion {
  icon: LucideIcon;
  title: string;
  description: string;
  prompt: string;
}

const SUGGESTIONS: Suggestion[] = [
  {
    icon: FileSearch,
    title: 'Revisar y validar',
    description: 'Lee el proveedor de chat y ejecuta las pruebas con tu aprobación.',
    prompt: 'Revisa el archivo src/providers/chat/mockProvider.ts y ejecuta los tests.',
  },
  {
    icon: ListTree,
    title: 'Plan de migración local',
    description: 'Fases, riesgos y criterios para llevar el historial a SQLite.',
    prompt: 'Diséñame un plan para migrar el almacenamiento local a SQLite sin tocar la UI.',
  },
  {
    icon: Waypoints,
    title: 'Arquitectura MCP',
    description: 'Cómo desacoplar la interfaz de los proveedores de herramientas.',
    prompt: '¿Cómo desacoplo la UI de los proveedores MCP usando el contrato ChatProvider?',
  },
];

export function ChatEmptyState({
  agent,
  agents = [],
  onSuggestion,
}: {
  agent: Agent;
  agents?: Agent[];
  onSuggestion: (prompt: string) => void;
}) {
  const isGroup = agent.kind === 'group';
  const members = isGroup
    ? (agent.memberIds ?? [])
        .map((id) => agents.find((item) => item.id === id))
        .filter((item): item is Agent => Boolean(item))
    : [];
  const firstMember = members[0];
  const suggestions: Suggestion[] = isGroup
    ? [
        {
          icon: UsersRound,
          title: 'Reparto de tareas',
          description: 'Los bots se presentan, proponen y se reparten el trabajo.',
          prompt: 'Presentaos y repartid las tareas para revisar el backend del proyecto.',
        },
        {
          icon: ListTree,
          title: 'Revisión en equipo',
          description: 'Cada bot aporta su perspectiva sobre el proyecto.',
          prompt: 'Revisad juntos el proyecto y decid qué riesgos y mejoras priorizar.',
        },
        firstMember
          ? {
              icon: AtSign,
              title: `Mencionar a ${firstMember.name}`,
              description: 'Solo responde el bot mencionado con @Nombre.',
              prompt: `@${firstMember.name} revisa el backend y dime qué falla.`,
            }
          : {
              icon: Bot,
              title: 'Mencionar a un bot',
              description: 'Escribe @Nombre para que responda solo ese bot.',
              prompt: '@Bot revisa el backend y dime qué falla.',
            },
      ]
    : SUGGESTIONS;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col justify-center px-5 py-10 sm:px-8">
        <div className="animate-rise-in">
          <div className="flex items-center gap-3.5">
            <span className="inline-flex animate-bot-pop">
              <BotAvatar variant={agent.avatar} size={58} />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
                {isGroup
                  ? `Chat grupal · ${members.length} ${members.length === 1 ? 'bot' : 'bots'}`
                  : 'Bot local · BYOK'}
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-4">
                {isGroup
                  ? 'Responde el grupo o menciona con @Nombre'
                  : 'Router automático por tarea'}
              </p>
            </div>
          </div>

          <h2 className="mt-6 text-balance text-[28px] font-semibold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[34px]">
            {isGroup ? agent.name : `${agent.name} está listo.`}
            <br />
            <span className="text-ink-3">¿Qué construimos hoy?</span>
          </h2>
          <p className="mt-3.5 max-w-[560px] text-[14px] leading-relaxed text-ink-3 text-pretty">
            {agent.description ||
              (isGroup
                ? 'Todos los bots del grupo ven la conversación y responden en simultáneo. Escribe @Nombre para que responda solo ese bot, @everyone para que respondan todos, o pídeles que se deleguen tareas entre ellos.'
                : 'Pide una revisión, un plan o una explicación técnica. El contexto de esta conversación se guarda solo en tu dispositivo.')}
          </p>

          {isGroup && members.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {members.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => onSuggestion(`@${member.name} `)}
                  title={`Mencionar a ${member.name}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel/70 py-1 pl-1.5 pr-2.5 text-[11.5px] font-medium text-ink-3 transition-colors hover:border-line-strong hover:bg-panel hover:text-ink"
                >
                  <BotAvatar variant={member.avatar} size={20} />
                  <span className="max-w-[140px] truncate">{member.name}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="mt-8">
            <p className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-4">
              Prueba con una tarea
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.title}
                  type="button"
                  onClick={() => onSuggestion(suggestion.prompt)}
                  className="group relative flex min-h-[132px] flex-col items-start rounded-xl border border-line bg-panel/70 p-3.5 text-left transition-[border-color,background-color,transform] duration-150 hover:border-line-strong hover:bg-panel active:scale-[0.99]"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-line-strong bg-canvas text-ink-3 transition-colors group-hover:text-accent">
                    <suggestion.icon className="h-[15px] w-[15px]" strokeWidth={1.8} />
                  </span>
                  <ArrowUpRight className="absolute right-3.5 top-3.5 h-3.5 w-3.5 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100" />
                  <span className="mt-3 text-[12.5px] font-medium tracking-[-0.005em] text-ink-2 group-hover:text-ink">
                    {suggestion.title}
                  </span>
                  <span className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                    {suggestion.description}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-ink-4">
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-positive" strokeWidth={1.8} />
              Historial guardado solo en este equipo
            </span>
            <span className="hidden h-3 w-px bg-line sm:block" aria-hidden="true" />
            <span>
              {isGroup
                ? 'Los bots del grupo ven lo que dicen los demás y pueden pedirse tareas entre ellos'
                : 'Las respuestas usan tus proveedores BYOK con router automático (o modo simulado sin claves)'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
