import { useEffect, useState } from 'react';
import {
  Bot,
  Clock,
  Code2,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FolderOpen,
  FolderPlus,
  GitBranch,
  HardDrive,
  Inbox,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquarePen,
  SquareTerminal,
  Trash2,
  UsersRound,
  Wrench,
  X,
} from 'lucide-react';
import type { Agent } from '../../types';
import { getOpenCodeStatus } from '../../lib/opencode';
import { useAuth } from '../../providers/auth/AuthProvider';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { cn, truncate } from '../../lib/utils';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../bots/BotAvatar';
import { LogoMark } from '../ui/Logo';
import { useToast } from '../ui/Toast';

interface SidebarProps {
  activeView: 'chat' | 'settings';
  onOpenSettings: () => void;
  onBackToChat?: () => void;
  onSettingsSection?: (sectionId: string) => void;
  onNewChat: () => void;
  onOpenSearch: () => void;
  onSelectAgent: (agentId: string) => void;
  onNewAgent: () => void;
  onNewGroup: () => void;
  onEditAgent: (agent: Agent) => void;
  onRequestDeleteAgent: (agent: Agent) => void;
  onLinkProject: () => void;
  onCloseMobile?: () => void;
}

interface SettingsNavItem {
  labelKey: string;
  sectionId?: string;
  action?: 'back' | 'settings';
  icon: typeof Settings;
}

const SETTINGS_GROUPS: Array<{ titleKey: string; items: SettingsNavItem[] }> = [
  {
    titleKey: 'settings.navApp',
    items: [
      { labelKey: 'settings.navGeneral', action: 'back', icon: SquarePen },
      { labelKey: 'settings.navApp', action: 'settings', icon: Settings },
    ],
  },
  {
    titleKey: 'settings.navCore',
    items: [
      { labelKey: 'settings.navAgents', sectionId: 'settings-agents', icon: Bot },
      { labelKey: 'settings.navModels', sectionId: 'settings-byok', icon: Cpu },
      { labelKey: 'settings.navMcp', sectionId: 'settings-mcp', icon: Wrench },
      { labelKey: 'settings.navSkills', sectionId: 'settings-skills', icon: Sparkles },
      { labelKey: 'settings.navRoutines', sectionId: 'settings-routines', icon: Clock },
      { labelKey: 'settings.navLab', sectionId: 'settings-agent-lab', icon: Sparkles },
      { labelKey: 'settings.navConnectors', sectionId: 'settings-connectors', icon: Inbox },
      { labelKey: 'settings.navTeam', sectionId: 'settings-team', icon: UsersRound },
      { labelKey: 'settings.navStorage', sectionId: 'settings-storage', icon: HardDrive },
      { labelKey: 'settings.navSecurity', sectionId: 'settings-security', icon: ShieldCheck },
    ],
  },
];

export function Sidebar({
  activeView,
  onOpenSettings,
  onBackToChat,
  onSettingsSection,
  onNewChat,
  onOpenSearch,
  onSelectAgent,
  onNewAgent,
  onNewGroup,
  onEditAgent,
  onRequestDeleteAgent,
  onLinkProject,
  onCloseMobile,
}: SidebarProps) {
  const { profile, user } = useAuth();
  const { workspace, agents, currentAgent, project, actions } = useWorkspace();
  const { t } = useI18n();
  const toast = useToast();
  const [settingsQuery, setSettingsQuery] = useState('');
  const [openCodeAvailable, setOpenCodeAvailable] = useState<boolean | null>(null);
  const [menuAgentId, setMenuAgentId] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);

  const displayName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Usuario';
  const email = profile?.email || user?.email || '';
  const sortedAgents = [...agents].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)),
  );
  const visibleAgents = sortedAgents.filter((agent) => !agent.hidden);
  const hiddenAgents = sortedAgents.filter((agent) => agent.hidden);
  const featuredAgents = visibleAgents.slice(0, 3);
  const bots = agents.filter((agent) => agent.kind !== 'group');

  useEffect(() => {
    if (!menuAgentId) return;
    const closeMenu = () => setMenuAgentId(null);
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, [menuAgentId]);

  useEffect(() => {
    if (activeView !== 'settings' || openCodeAvailable !== null) return;
    let active = true;
    void getOpenCodeStatus().then((status) => {
      if (active) setOpenCodeAvailable(status.available);
    });
    return () => {
      active = false;
    };
  }, [activeView, openCodeAvailable]);

  const query = settingsQuery.trim().toLowerCase();

  const renderAgentRow = (agent: Agent) => {
    const isActive = agent.id === currentAgent?.id && activeView === 'chat';
    const agentConversations = workspace.conversations.filter(
      (conversation) => conversation.agentId === agent.id,
    ).length;
    const isGroup = agent.kind === 'group';
    const menuOpen = menuAgentId === agent.id;
    const menuItemClass =
      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-ink-3 transition-colors hover:bg-hover hover:text-ink';
    return (
      <li key={agent.id} className="group relative">
        <button
          type="button"
          onClick={() => {
            setMenuAgentId(null);
            onSelectAgent(agent.id);
          }}
          aria-current={isActive ? 'true' : undefined}
          className={cn(
            'flex w-full items-center gap-3 rounded-xl py-2 pl-2.5 pr-[40px] text-left transition-colors duration-150',
            isActive ? 'bg-raised' : 'hover:bg-panel',
          )}
        >
          <BotAvatar variant={agent.avatar} size={30} className="shrink-0" />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                'flex items-center gap-1.5 text-[13px] font-medium',
                isActive ? 'text-ink' : 'text-ink-2',
              )}
            >
              {agent.pinned ? (
                <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="Fijado" />
              ) : null}
              <span className="truncate">{agent.name}</span>
              {isGroup ? (
                <UsersRound className="h-3 w-3 shrink-0 text-ink-4" aria-label="Grupo" />
              ) : null}
              {agent.hidden ? (
                <span className="rounded border border-line bg-canvas px-1 py-px font-mono text-[8px] uppercase tracking-[0.06em] text-ink-4">
                  oculto
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 block truncate text-[11px] leading-snug text-ink-4">
              {agent.description
                ? truncate(agent.description, 38)
                : isGroup
                  ? `Grupo · ${(agent.memberIds ?? []).length} ${
                      (agent.memberIds ?? []).length === 1 ? 'bot' : 'bots'
                    }`
                  : `${agentConversations} ${agentConversations === 1 ? 'chat' : 'chats'} local${agentConversations === 1 ? '' : 'es'}`}
            </span>
          </span>
        </button>

        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              setMenuAgentId(menuOpen ? null : agent.id);
            }}
            aria-label={`Acciones de ${agent.name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Más acciones"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-hover hover:text-ink"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </div>

        {menuOpen ? (
          <div
            role="menu"
            aria-label={`Acciones de ${agent.name}`}
            onPointerDown={(event) => event.stopPropagation()}
            className="absolute right-1.5 top-[calc(100%-2px)] z-40 w-48 rounded-xl border border-line-strong bg-panel p-1 shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
          >
            {!isGroup ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    actions.setAgentPinned(agent.id, !agent.pinned);
                    toast.success(
                      agent.pinned
                        ? `«${agent.name}» ya no está fijado.`
                        : `«${agent.name}» fijado arriba.`,
                    );
                    setMenuAgentId(null);
                  }}
                  className={menuItemClass}
                >
                  {agent.pinned ? (
                    <PinOff className="h-3.5 w-3.5" />
                  ) : (
                    <Pin className="h-3.5 w-3.5" />
                  )}
                  {agent.pinned ? 'Desfijar' : 'Fijar arriba'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    actions.setAgentHidden(agent.id, !agent.hidden);
                    toast.success(
                      agent.hidden
                        ? `«${agent.name}» vuelve a la lista principal.`
                        : `«${agent.name}» ocultado de la lista principal.`,
                    );
                    setMenuAgentId(null);
                  }}
                  className={menuItemClass}
                >
                  {agent.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {agent.hidden ? 'Mostrar en la lista' : 'Ocultar del sidebar'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const copyId = actions.duplicateAgent(agent.id);
                    if (copyId) {
                      toast.success(`Bot duplicado a partir de «${agent.name}».`);
                    } else {
                      toast.error('No se pudo duplicar el bot.');
                    }
                    setMenuAgentId(null);
                  }}
                  className={menuItemClass}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicar bot
                </button>
              </>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuAgentId(null);
                onEditAgent(agent);
              }}
              className={menuItemClass}
            >
              <Pencil className="h-3.5 w-3.5" />
              {isGroup ? 'Editar grupo' : 'Editar bot'}
            </button>
            <div className="my-1 h-px bg-line" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuAgentId(null);
                onRequestDeleteAgent(agent);
              }}
              className={cn(menuItemClass, 'text-danger hover:bg-danger-soft hover:text-danger')}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isGroup ? 'Eliminar grupo' : 'Eliminar bot'}
            </button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-line bg-surface">
      {activeView === 'settings' ? (
        <>
          <div className="flex h-[60px] shrink-0 items-center gap-2 px-4">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4"
                aria-hidden="true"
              />
              <input
                value={settingsQuery}
                onChange={(event) => setSettingsQuery(event.target.value)}
                placeholder={t('nav.settingsSearch')}
                aria-label="Buscar ajustes"
                className="h-9 w-full rounded-lg border border-line bg-panel pl-8 pr-2.5 text-[12.5px] text-ink outline-none placeholder:text-ink-4 focus:border-line-strong"
              />
            </div>
            <button
              type="button"
              onClick={onNewAgent}
              aria-label="Nuevo agente"
              title="Nuevo agente"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-panel text-ink-2 transition-colors hover:bg-hover hover:text-ink"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1">
            {SETTINGS_GROUPS.map((group) => {
              const items = group.items.filter(
                (item) => !query || t(item.labelKey).toLowerCase().includes(query),
              );
              if (items.length === 0) return null;
              const groupTitle = t(group.titleKey);
              return (
                <div key={group.titleKey} className="mb-4">
                  <p className="mb-1.5 px-3 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-ink-4">
                    {groupTitle}
                  </p>
                  <nav className="space-y-0.5" aria-label={groupTitle}>
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = item.action === 'settings';
                      return (
                        <button
                          key={item.labelKey}
                          type="button"
                          onClick={() => {
                            if (item.action === 'back') {
                              onBackToChat?.();
                            } else if (item.action === 'settings') {
                              onSettingsSection?.('settings-top');
                            } else if (item.sectionId) {
                              onSettingsSection?.(item.sectionId);
                            }
                            onCloseMobile?.();
                          }}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors',
                            active
                              ? 'bg-raised text-ink'
                              : 'text-ink-3 hover:bg-panel hover:text-ink-2',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                          <span className="truncate">{t(item.labelKey)}</span>
                        </button>
                      );
                    })}
                  </nav>
                </div>
              );
            })}

            <div className="mb-1">
              <p className="mb-1.5 px-3 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-ink-4">
                {t('nav.tools')}
              </p>
              <div className="space-y-0.5">
                {[
                  { label: 'filesystem', icon: FolderOpen, active: Boolean(project) },
                  { label: 'terminal', icon: SquareTerminal, active: Boolean(project) },
                  { label: 'git', icon: GitBranch, active: Boolean(project) },
                  {
                    label: 'OpenCode',
                    icon: Code2,
                    active: Boolean(project) && openCodeAvailable !== false,
                  },
                ].map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.label}
                      type="button"
                      onClick={() => {
                        onSettingsSection?.('settings-mcp');
                        onCloseMobile?.();
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-ink-3 transition-colors hover:bg-panel hover:text-ink-2"
                    >
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                      <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          tool.active ? 'bg-ink-3' : 'bg-ink-4/50',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 px-4">
            <LogoMark size={24} className={onCloseMobile ? 'hidden sm:inline-flex' : ''} />
            {onCloseMobile ? (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Cerrar menú"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink lg:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenSearch();
                  onCloseMobile?.();
                }}
                aria-label="Buscar en chats, bots y ajustes"
                title="Búsqueda global (Ctrl+K)"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line-strong bg-panel text-ink-2 transition-colors hover:bg-hover hover:text-ink"
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewChat();
                  onCloseMobile?.();
                }}
                disabled={!currentAgent}
                aria-label="Nuevo chat"
                title="Nuevo chat"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line-strong bg-panel text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {featuredAgents.length > 0 ? (
              <div className="mb-3 grid grid-cols-3 gap-2">
                {featuredAgents.map((agent) => {
                  const active = agent.id === currentAgent?.id;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => onSelectAgent(agent.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'group flex flex-col items-center gap-2 rounded-2xl px-2 pb-2.5 pt-2.5 text-center transition-colors',
                        active ? 'bg-raised' : 'hover:bg-panel',
                      )}
                    >
                      <span className="flex h-[74px] w-[74px] items-center justify-center rounded-[19px] bg-[#2b2b2b]">
                        <BotAvatar variant={agent.avatar} size={54} />
                      </span>
                      <span className="flex w-full items-center justify-center gap-1 text-center">
                        {agent.kind === 'group' ? (
                          <UsersRound
                            className="h-2.5 w-2.5 shrink-0 text-ink-4"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="min-w-0 truncate text-[11.5px] font-medium text-ink-2">
                          {agent.name}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            <section aria-label="Agentes locales">
              <div className="mb-1 flex items-center justify-between px-2.5">
                <h2 className="font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-ink-4">
                  {t('nav.bots')}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    onNewAgent();
                    onCloseMobile?.();
                  }}
                  aria-label="Nuevo agente"
                  title="Nuevo agente"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-4 transition-colors hover:bg-hover hover:text-ink"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {bots.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onNewGroup();
                    onCloseMobile?.();
                  }}
                  className="mb-2 flex w-full items-center gap-2 rounded-xl border border-dashed border-line-strong px-2.5 py-2 text-left text-[12px] font-medium text-ink-3 transition-colors hover:border-[#454545] hover:bg-panel hover:text-ink"
                >
                  <UsersRound className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  <span className="min-w-0 flex-1 truncate">{t('nav.createGroup')}</span>
                  <Plus className="h-3.5 w-3.5 shrink-0 text-ink-4" />
                </button>
              ) : null}

              {agents.length === 0 ? (
                <div className="mx-1 rounded-xl border border-dashed border-line-strong px-3.5 py-5 text-center">
                  <p className="text-[12.5px] font-medium text-ink-2">{t('nav.noAgents')}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                    {t('nav.noAgentsHint')}
                  </p>
                </div>
              ) : (
                <>
                  {visibleAgents.length > 0 ? (
                    <ul className="space-y-0.5">{visibleAgents.map(renderAgentRow)}</ul>
                  ) : (
                    <p className="mx-1 rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-[11.5px] text-ink-4">
                      Todos tus bots están ocultos.
                    </p>
                  )}
                  {hiddenAgents.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowHidden((value) => !value)}
                      className="mt-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11.5px] font-medium text-ink-4 transition-colors hover:bg-panel hover:text-ink-2"
                      aria-expanded={showHidden}
                    >
                      {showHidden ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      {showHidden
                        ? 'Ocultar bots ocultos'
                        : `Mostrar ${hiddenAgents.length} ${hiddenAgents.length === 1 ? 'bot oculto' : 'bots ocultos'}`}
                    </button>
                  ) : null}
                  {showHidden && hiddenAgents.length > 0 ? (
                    <ul className="mt-1 space-y-0.5">{hiddenAgents.map(renderAgentRow)}</ul>
                  ) : null}
                </>
              )}
            </section>
          </div>

          <div className="shrink-0 space-y-2 border-t border-line p-3">
            <button
              type="button"
              onClick={() => {
                onLinkProject();
                onCloseMobile?.();
              }}
              title={project ? project.path : 'Vincular una carpeta local'}
              className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left transition-colors hover:bg-panel"
            >
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                  project
                    ? 'border-[#2f4034] bg-positive-soft text-positive'
                    : 'border-line bg-panel text-ink-4',
                )}
              >
                {project ? (
                  <FolderOpen className="h-4 w-4" strokeWidth={1.8} />
                ) : (
                  <FolderPlus className="h-4 w-4" strokeWidth={1.8} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-ink-2">
                  {project ? project.name : t('chat.localProject')}
                </span>
                <span className="mt-0.5 block truncate font-mono text-[10px] text-ink-4">
                  {project ? truncate(project.path, 30) : t('nav.linkFolder')}
                </span>
              </span>
            </button>
          </div>
        </>
      )}

      <div className="shrink-0 border-t border-line p-3">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile?.();
          }}
          aria-current={activeView === 'settings' ? 'page' : undefined}
          className={cn(
            'group flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors',
            activeView === 'settings' ? 'bg-raised' : 'hover:bg-panel',
          )}
        >
          <Avatar user name={displayName} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-medium text-ink-2">
              {displayName}
            </span>
            <span className="mt-0.5 block truncate text-[10.5px] text-ink-4" title={email}>
              {email}
            </span>
          </span>
          <Settings
            className={cn(
              'h-4 w-4 shrink-0 transition-colors',
              activeView === 'settings' ? 'text-ink-2' : 'text-ink-4 group-hover:text-ink-2',
            )}
            strokeWidth={1.8}
          />
        </button>
      </div>
    </aside>
  );
}
