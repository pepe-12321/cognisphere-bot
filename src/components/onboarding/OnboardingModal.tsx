import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Globe2, Rocket, Sparkles, X } from 'lucide-react';
import type { Agent } from '../../types';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { translate, type AppLanguage } from '../../lib/i18n';
import { BotAvatar } from '../bots/BotAvatar';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { cn } from '../../lib/utils';

const GUIDED_PROMPTS: Record<AppLanguage, string> = {
  es: 'Revisa el archivo src/providers/chat/mockProvider.ts y ejecuta los tests con mi aprobación.',
  en: 'Review the file src/providers/chat/mockProvider.ts and run the tests with my approval.',
};

export function OnboardingModal() {
  const { workspace, agents, currentAgent, actions } = useWorkspace();
  const { language, t } = useI18n();
  const open = workspace.onboardingCompleted === false;
  const [step, setStep] = useState(0);
  const [selectedLanguage, setSelectedLanguage] = useState<AppLanguage>(language);
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);

  const bots = agents.filter((agent) => agent.kind !== 'group').slice(0, 6);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setSelectedLanguage(language);
    setSelectedBotId(currentAgent?.kind !== 'group' ? currentAgent?.id ?? null : null);
  }, [open, language, currentAgent]);

  const selectedBot: Agent | null =
    bots.find((bot) => bot.id === selectedBotId) ?? bots[0] ?? null;

  const finish = (launchPrompt: boolean) => {
    const bot = selectedBot;
    actions.setOnboardingCompleted(true);
    if (launchPrompt && bot) {
      actions.setActiveAgent(bot.id);
      actions.startNewChat();
      actions.sendMessage(GUIDED_PROMPTS[selectedLanguage]);
    }
  };

  const changeLanguage = (next: AppLanguage) => {
    setSelectedLanguage(next);
    actions.setLanguage(next);
  };

  if (!open) return null;

  const steps = [
    t('onboarding.stepLanguage'),
    t('onboarding.stepBot'),
    t('onboarding.stepFirst'),
  ];

  return (
    <Modal
      open={open}
      onClose={() => finish(false)}
      size="xl"
      title={t('onboarding.title')}
      description={t('onboarding.subtitle')}
      footer={
        <>
          <button
            type="button"
            onClick={() => finish(false)}
            className="mr-auto text-[11.5px] text-ink-4 underline-offset-2 transition-colors hover:text-ink-2 hover:underline"
          >
            {t('onboarding.skip')}
          </button>
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep((value) => value - 1)}>
              <ArrowLeft className="h-4 w-4" />
              {t('onboarding.back')}
            </Button>
          ) : null}
          {step < 2 ? (
            <Button onClick={() => setStep((value) => value + 1)}>
              {t('onboarding.next')}
              <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => finish(false)}>
                {t('onboarding.finish')}
              </Button>
              <Button onClick={() => finish(true)} disabled={!selectedBot}>
                <Rocket className="h-4 w-4" />
                {t('onboarding.tryPrompt')}
              </Button>
            </>
          )}
        </>
      }
    >
      <div data-onboarding>
        <div className="mb-5 flex items-center gap-2">
          {steps.map((label, index) => (
            <div key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[10px]',
                  index === step
                    ? 'border-accent/50 bg-accent-soft text-accent'
                    : index < step
                      ? 'border-[#2f4034] bg-positive-soft text-positive'
                      : 'border-line bg-panel text-ink-4',
                )}
              >
                {index < step ? <Check className="h-3 w-3" /> : index + 1}
              </span>
              <span
                className={cn(
                  'truncate text-[11.5px] font-medium',
                  index === step ? 'text-ink' : 'text-ink-4',
                )}
              >
                {label}
              </span>
              {index < 2 ? <span className="h-px flex-1 bg-line" aria-hidden="true" /> : null}
            </div>
          ))}
        </div>

        {step === 0 ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
              <Globe2 className="h-4 w-4 text-accent" />
              {t('onboarding.language')}
            </div>
            <p className="text-[12px] leading-relaxed text-ink-3">{t('onboarding.languageHint')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['es', 'en'] as const).map((code) => {
                const active = selectedLanguage === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => changeLanguage(code)}
                    aria-pressed={active}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition-colors',
                      active
                        ? 'border-accent/50 bg-accent-soft/50'
                        : 'border-line bg-panel/40 hover:border-line-strong',
                    )}
                  >
                    <span>
                      <span className="block text-[13px] font-semibold text-ink">
                        {code === 'es' ? 'Español' : 'English'}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-ink-4">
                        {translate(code, 'onboarding.subtitle')}
                      </span>
                    </span>
                    {active ? <Check className="h-4 w-4 shrink-0 text-accent" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-3">
            <p className="text-[12px] leading-relaxed text-ink-3">{t('onboarding.chooseBot')}</p>
            {bots.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line-strong bg-panel/30 p-4 text-[12px] text-ink-4">
                Crea tu primer bot desde la barra lateral para continuar.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {bots.map((bot) => {
                  const active = selectedBot?.id === bot.id;
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onClick={() => setSelectedBotId(bot.id)}
                      aria-pressed={active}
                      className={cn(
                        'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors',
                        active
                          ? 'border-accent/50 bg-accent-soft/40'
                          : 'border-line bg-panel/40 hover:border-line-strong',
                      )}
                    >
                      <BotAvatar variant={bot.avatar} size={38} />
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-semibold text-ink">{bot.name}</span>
                        <span className="mt-0.5 line-clamp-2 block text-[11px] leading-relaxed text-ink-4">
                          {bot.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-ink-4">{t('onboarding.botHint')}</p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-line bg-panel/40 p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2f4034] bg-positive-soft text-positive">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-ink">{t('onboarding.ready')}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-3">
                  {t('onboarding.readyHint')}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-line bg-[#1b1b1b] p-3.5">
              <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4">
                {t('onboarding.tryPromptHint')}
              </p>
              <p className="mt-2 font-mono text-[11.5px] leading-relaxed text-ink-2">
                “{GUIDED_PROMPTS[selectedLanguage]}”
              </p>
              {selectedBot ? (
                <p className="mt-2.5 flex items-center gap-2 text-[11px] text-ink-4">
                  <BotAvatar variant={selectedBot.avatar} size={20} />
                  {selectedBot.name}
                </p>
              ) : null}
            </div>
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-4">
              <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-4" />
              Puedes cerrar el onboarding ahora y explorar por tu cuenta; siempre podrás repetirlo
              desde Ajustes.
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
