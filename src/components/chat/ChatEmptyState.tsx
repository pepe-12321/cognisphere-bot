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
import { useI18n } from '../../lib/useI18n';
import { BotAvatar } from '../bots/BotAvatar';

interface Suggestion {
  icon: LucideIcon;
  title: string;
  description: string;
  prompt: string;
}


export function ChatEmptyState({
  agent,
  agents = [],
  onSuggestion,
}: {
  agent: Agent;
  agents?: Agent[];
  onSuggestion: (prompt: string) => void;
}) {
  const { t } = useI18n();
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
          title: t('chat.groupTasks'),
          description: t('chat.groupTasksDesc'),
          prompt: t('chat.groupTasksPrompt'),
        },
        {
          icon: ListTree,
          title: t('chat.groupReview'),
          description: t('chat.groupReviewDesc'),
          prompt: t('chat.groupReviewPrompt'),
        },
        firstMember
          ? {
              icon: AtSign,
              title: t('chat.groupMention', { name: firstMember.name }),
              description: t('chat.groupMentionDesc'),
              prompt: t('chat.groupMentionPrompt', { name: firstMember.name }),
            }
          : {
              icon: Bot,
              title: t('chat.mentionBot'),
              description: t('chat.mentionBotDesc'),
              prompt: t('chat.mentionBotPrompt'),
            },
      ]
    : [
        {
          icon: FileSearch,
          title: t('chat.review'),
          description: t('chat.reviewDesc'),
          prompt: t('chat.reviewPrompt'),
        },
        {
          icon: ListTree,
          title: t('chat.plan'),
          description: t('chat.planDesc'),
          prompt: t('chat.planPrompt'),
        },
        {
          icon: Waypoints,
          title: t('chat.mcp'),
          description: t('chat.mcpDesc'),
          prompt: t('chat.mcpPrompt'),
        },
      ];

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
                  ? `${t('chat.groupChat')} · ${members.length} ${members.length === 1 ? 'bot' : 'bots'}`
                  : t('chat.botLocal')}
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-4">
                {isGroup ? t('chat.groupRespond') : t('chat.router')}
              </p>
            </div>
          </div>

          <h2 className="mt-6 text-balance text-[28px] font-semibold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[34px]">
            {isGroup ? agent.name : `${agent.name} ${t('chat.ready')}`}
            <br />
            <span className="text-ink-3">{t('chat.askTitle')}</span>
          </h2>
          <p className="mt-3.5 max-w-[560px] text-[14px] leading-relaxed text-ink-3 text-pretty">
            {agent.description || (isGroup ? t('chat.groupDesc') : t('chat.singleDesc'))}
          </p>

          {isGroup && members.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {members.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => onSuggestion(`@${member.name} `)}
                  title={t('chat.groupMention', { name: member.name })}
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
              {t('chat.tryTask')}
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
              {t('chat.historyLocal')}
            </span>
            <span className="hidden h-3 w-px bg-line sm:block" aria-hidden="true" />
            <span>
              {isGroup ? t('chat.groupFooter') : t('chat.singleFooter')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
