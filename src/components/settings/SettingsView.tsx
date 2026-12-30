import { useEffect, useState, type ReactNode } from 'react';
import {
  Bot,
  Download,
  Eye,
  FileCheck2,
  Globe2,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import type { UserWorkspace } from '../../types';
import { mapAuthError } from '../../lib/authErrors';
import {
  chooseAndDecryptBackup,
  createWorkspaceBackup,
  exportEncryptedBackup,
  loadAutomaticBackupForUser,
} from '../../lib/backup';
import { APP_VERSION, LIMITS, TERMS_VERSION } from '../../lib/constants';
import { formatDate, formatDateTime } from '../../lib/utils';
import { invokeTauri, isTauri } from '../../lib/tauri';
import { useAuth } from '../../providers/auth/AuthProvider';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { useToast } from '../ui/Toast';
import { BotAvatar } from '../bots/BotAvatar';
import { BotAvatarGallery } from '../bots/BotAvatarGallery';
import {
  avatarConfigFromId,
  BotAvatarCustomizer,
  customAvatarIdFromConfig,
} from '../bots/BotAvatarCustomizer';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/Field';
import { TermsModal } from '../legal/TermsModal';
import { PrivacyModal } from '../legal/PrivacyModal';
import { AgentTemplatesSettings } from './AgentTemplatesSettings';
import { ByokSettings } from './ByokSettings';
import { McpSettings } from './McpSettings';
import { OpenCodeSettings } from './OpenCodeSettings';
import { RoutinesSettings } from './RoutinesSettings';
import { SkillsSettings } from './SkillsSettings';
import { AgentLabSettings } from './AgentLabSettings';
import { ConnectorsSettings } from './ConnectorsSettings';
import { LocalModelsSettings } from './LocalModelsSettings';
import { TeamWorkspaceSettings } from './TeamWorkspaceSettings';

interface SettingsViewProps {
  onBack: () => void;
  onOpenSidebar: () => void;
}

function SectionHeading({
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

export function SettingsView({ onBack, onOpenSidebar }: SettingsViewProps) {
  const { profile, user, updateProfile, signOut } = useAuth();
  const { workspace, currentAgent, silentTools, language, actions } = useWorkspace();
  const { t } = useI18n();
  const toast = useToast();

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [securityInfo, setSecurityInfo] = useState<{
    secretBackend: string;
    masterKeyBackend: string;
    encryption: string;
    automaticBackup: boolean;
  } | null>(null);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | 'auto' | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    workspace: UserWorkspace;
    label: string;
  } | null>(null);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
  }, [profile?.full_name]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invokeTauri<{
      secretBackend: string;
      masterKeyBackend: string;
      encryption: string;
      automaticBackup: boolean;
    }>('security_status')
      .then((status) => {
        if (active) setSecurityInfo(status);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const email = profile?.email || user?.email || '';
  const dirty = fullName.trim() !== (profile?.full_name ?? '').trim();
  const agentCount = workspace.agents.length;
  const conversationCount = workspace.conversations.length;
  const messageCount = workspace.conversations.reduce(
    (total, conversation) => total + conversation.messages.length,
    0,
  );

  const handleSaveProfile = async () => {
    const clean = fullName.trim();
    if (!clean) {
      setProfileError('El nombre no puede estar vacío.');
      return;
    }
    if (savingProfile) return;
    setProfileError(null);
    setSavingProfile(true);
    try {
      await updateProfile(clean);
      toast.success('Perfil actualizado.');
    } catch (error) {
      setProfileError(mapAuthError(error));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleClearLocalData = () => {
    actions.clearWorkspace();
    setClearOpen(false);
    toast.success('Datos locales eliminados de este dispositivo.');
  };

  const handleExportBackup = async () => {
    if (!user || backupBusy) return;
    if (backupPassphrase.length < 8) {
      setBackupError('La contraseña de la copia debe tener al menos 8 caracteres.');
      return;
    }
    setBackupError(null);
    setBackupBusy('export');
    try {
      const backup = createWorkspaceBackup(user.id, workspace);
      const savedPath = await exportEncryptedBackup(backup, backupPassphrase);
      if (savedPath) {
        toast.success('Copia cifrada exportada correctamente.');
      }
    } catch (error) {
      setBackupError(
        error instanceof Error ? error.message : 'No se pudo exportar la copia de seguridad.',
      );
    } finally {
      setBackupBusy(null);
    }
  };

  const handleImportBackup = async () => {
    if (!user || backupBusy) return;
    if (backupPassphrase.length < 8) {
      setBackupError('La contraseña de la copia debe tener al menos 8 caracteres.');
      return;
    }
    setBackupError(null);
    setBackupBusy('import');
    try {
      const backup = await chooseAndDecryptBackup(backupPassphrase);
      if (!backup) return;
      if (backup.userId !== user.id) {
        throw new Error(
          'La copia pertenece a otra cuenta de usuario y no se puede restaurar en esta sesión.',
        );
      }
      setPendingRestore({
        workspace: backup.workspace,
        label: `Copia cifrada del ${formatDateTime(backup.exportedAt)}`,
      });
    } catch (error) {
      setBackupError(
        error instanceof Error ? error.message : 'No se pudo importar la copia de seguridad.',
      );
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreAutomatic = async () => {
    if (!user || backupBusy) return;
    setBackupError(null);
    setBackupBusy('auto');
    try {
      const restored = await loadAutomaticBackupForUser(user.id);
      if (!restored) {
        throw new Error('No hay una copia automática disponible para tu cuenta.');
      }
      setPendingRestore({ workspace: restored, label: 'Copia automática local' });
    } catch (error) {
      setBackupError(
        error instanceof Error ? error.message : 'No se pudo leer la copia automática.',
      );
    } finally {
      setBackupBusy(null);
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    const ok = actions.restoreWorkspace(pendingRestore.workspace);
    if (ok) {
      toast.success('Espacio local restaurado. Tus bots y chats están de vuelta.');
      setBackupPassphrase('');
    } else {
      toast.error('La copia no contiene un espacio válido para tu cuenta.');
    }
    setPendingRestore(null);
  };

  const secretBackendLabel =
    securityInfo?.secretBackend === 'keychain'
      ? 'el keychain del sistema operativo'
      : securityInfo?.secretBackend === 'archivo_cifrado'
        ? 'un archivo local cifrado (0600)'
        : 'el almacenamiento local';
  const masterKeyLabel =
    securityInfo?.masterKeyBackend === 'keychain'
      ? 'el keychain del sistema operativo'
      : securityInfo?.masterKeyBackend === 'archivo'
        ? 'un archivo local con permisos 0600'
        : 'el almacenamiento local';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await signOut();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <header className="relative flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-line bg-canvas px-3 sm:px-5">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Abrir menú lateral"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="pointer-events-none absolute left-1/2 flex max-w-[58%] -translate-x-1/2 items-center gap-2">
          <BotAvatar variant={currentAgent?.avatar ?? 'azul-blob'} size={22} animated={false} />
          <span className="truncate text-[12.5px] font-medium text-ink-2">
            {t('settings.title')} <span className="text-ink-4">· Cognisphere Bot</span>
          </span>
          <span className="hidden rounded border border-line bg-panel px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-4 sm:inline">
            Local
          </span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="ml-auto inline-flex h-8 items-center rounded-full border border-line-strong bg-panel px-3.5 text-[12px] font-medium text-ink transition-colors hover:bg-hover"
        >
          {t('settings.back')}
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[820px] px-5 py-6 sm:px-7 sm:py-7">
          <div id="settings-top" className="mb-5 scroll-mt-4">
            <h1 className="text-[21px] font-semibold tracking-[-0.02em] text-ink">{t('settings.title')}</h1>
            <p className="mt-1 max-w-[560px] text-[12.5px] leading-relaxed text-ink-3">
              Configura tu entorno local-first, modelos, MCP y herramientas.
            </p>
          </div>

          <div className="space-y-4">
            {/* Perfil */}
            <section className="overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<UserRound className="h-4 w-4" strokeWidth={1.8} />}
                title="Perfil"
                description="Supabase solo almacena tu nombre, correo y la aceptación de los términos."
              />
              <div className="space-y-5 px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-center gap-3.5">
                  <Avatar user name={fullName || email || 'Usuario'} size="xl" />
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-ink">
                      {profile?.full_name || 'Sin nombre'}
                    </p>
                    <p className="mt-0.5 truncate text-[12.5px] text-ink-3">{email}</p>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] tabular-nums text-ink-4">
                      Miembro desde {formatDate(profile?.created_at)}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Nombre completo"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    maxLength={LIMITS.fullName}
                    disabled={savingProfile}
                    autoComplete="name"
                    error={profileError}
                  />
                  <Input
                    label="Correo electrónico"
                    value={email}
                    disabled
                    readOnly
                    hint="Gestionado por Supabase Auth"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11.5px] leading-relaxed text-ink-4">
                    El correo no se puede cambiar desde esta versión.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => void handleSaveProfile()}
                    loading={savingProfile}
                    disabled={!dirty || savingProfile}
                  >
                    Guardar perfil
                  </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/60 px-3.5 py-3">
                  <div className="flex items-start gap-2.5">
                    <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
                    <div>
                      <p className="text-[12.5px] font-medium text-ink-2">
                        Términos y Condiciones · versión {profile?.terms_version || TERMS_VERSION}
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed tabular-nums text-ink-4">
                        {profile?.terms_accepted_at
                          ? `Aceptados el ${formatDateTime(profile.terms_accepted_at)}`
                          : 'Aceptación pendiente.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setTermsOpen(true)}>
                      Ver términos
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setPrivacyOpen(true)}>
                      Ver privacidad
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            {/* Idioma e onboarding */}
            <section className="overflow-hidden rounded-xl border border-line bg-panel" data-language-section>
              <SectionHeading
                icon={<Globe2 className="h-4 w-4" strokeWidth={1.8} />}
                title={t('settings.language')}
                description={t('settings.languageHint')}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
                <div className="flex items-center gap-2">
                  {(['es', 'en'] as const).map((code) => {
                    const active = language === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => actions.setLanguage(code)}
                        aria-pressed={active}
                        className={
                          active
                            ? 'rounded-lg border border-accent/50 bg-accent-soft/50 px-3 py-1.5 text-[12px] font-medium text-ink'
                            : 'rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink'
                        }
                      >
                        {code === 'es' ? 'Español' : 'English'}
                      </button>
                    );
                  })}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    actions.setOnboardingCompleted(false);
                    onBack();
                    toast.info('Onboarding reiniciado.');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('onboarding.replay')}
                </Button>
              </div>
            </section>

            {/* Experiencia de chat: herramientas silenciosas */}
            <section className="overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<Eye className="h-4 w-4" strokeWidth={1.8} />}
                title="Experiencia de chat"
                description="Decide cuánto detalle de las herramientas quieres ver mientras el bot trabaja."
              />
              <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-6">
                <div className="min-w-0 max-w-[560px]">
                  <p className="text-[12.5px] font-medium text-ink-2">
                    Modo silencioso de herramientas
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-4">
                    Oculta el panel de actividad durante la respuesta y muestra solo un indicador
                    sutil de «Procesando…». Las aprobaciones pendientes y los errores siguen
                    visibles. Cada bot puede heredar este ajuste o sobrescribirlo en su editor.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => actions.setSilentTools(!silentTools)}
                  aria-pressed={silentTools}
                  className={
                    silentTools
                      ? 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#2f4034] bg-positive-soft/60 px-2.5 text-[11.5px] font-medium text-positive transition-colors hover:bg-positive-soft'
                      : 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-[11.5px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink'
                  }
                >
                  {silentTools ? 'Activado' : 'Desactivado'}
                </button>
              </div>
            </section>

            {/* Almacenamiento local */}
            <section id="settings-storage" className="scroll-mt-4 overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<HardDrive className="h-4 w-4" strokeWidth={1.8} />}
                title="Almacenamiento local"
                description="Agentes, prompts, conversaciones y mensajes viven solo en este dispositivo, cifrados en reposo (AES-256-GCM)."
                action={
                  <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[#2f4034] bg-positive-soft/50 px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-positive sm:inline-flex">
                    <Lock className="h-2.5 w-2.5" />
                    cifrado
                  </span>
                }
              />
              <div className="space-y-5 px-5 py-5 sm:px-6">
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { label: 'Agentes', value: agentCount },
                    { label: 'Conversaciones', value: conversationCount },
                    { label: 'Mensajes', value: messageCount },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-line bg-panel/60 px-3.5 py-3"
                    >
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-4">
                        {stat.label}
                      </p>
                      <p className="mt-1.5 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-ink-2">
                      {isTauri()
                        ? 'Archivo local cifrado AES-256-GCM · permisos 0600'
                        : 'Almacenamiento local del navegador (modo desarrollo)'}
                    </p>
                    <p className="mt-0.5 max-w-[520px] text-[11.5px] leading-relaxed text-ink-4">
                      Cada cuenta de Supabase tiene su propio espacio local aislado: los bots, chats
                      y la carpeta que crees no se incluyen en la app distribuida ni afectan a otros
                      usuarios del equipo. Nada se sincroniza con Supabase; al limpiar estos datos,
                      el historial y tus agentes se eliminan del espacio activo, pero la copia
                      automática cifrada se conserva y puede restaurarse desde «Copias de
                      seguridad».
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setClearOpen(true)}
                    disabled={agentCount === 0 && conversationCount === 0 && messageCount === 0}
                    className="border-[#4a2b25] text-danger hover:border-[#5c352d] hover:bg-danger-soft hover:text-danger-strong"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpiar datos locales
                  </Button>
                </div>
              </div>
            </section>

            {/* Copias de seguridad cifradas */}
            <section className="overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<Download className="h-4 w-4" strokeWidth={1.8} />}
                title="Copias de seguridad"
                description="Exporta o restaura tu espacio local con contraseña (Argon2id + AES-256-GCM). Solo incluye tu cuenta."
              />
              <div className="space-y-4 px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-3.5 py-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />
                    <div>
                      <p className="text-[12.5px] font-medium text-ink-2">Copia automática local</p>
                      <p className="mt-0.5 max-w-[460px] text-[11.5px] leading-relaxed text-ink-4">
                        Antes de cada guardado se conserva la versión anterior cifrada. Restaurarla
                        reemplaza tu espacio actual; tus otros usuarios locales no se tocan.
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRestoreAutomatic()}
                    loading={backupBusy === 'auto'}
                    disabled={!isTauri() || backupBusy !== null}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restaurar última
                  </Button>
                </div>

                <Input
                  label="Contraseña de la copia"
                  type="password"
                  value={backupPassphrase}
                  onChange={(event) => setBackupPassphrase(event.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  hint="Argon2id + AES-256-GCM · se usa solo en tu equipo"
                  autoComplete="new-password"
                  disabled={!isTauri() || backupBusy !== null}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => void handleExportBackup()}
                    loading={backupBusy === 'export'}
                    disabled={!isTauri() || backupBusy !== null || backupPassphrase.length < 8}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Exportar copia cifrada
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleImportBackup()}
                    loading={backupBusy === 'import'}
                    disabled={!isTauri() || backupBusy !== null || backupPassphrase.length < 8}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Importar y restaurar
                  </Button>
                  <span className="text-[11px] text-ink-4">
                    Formato <code>.cogni</code>
                  </span>
                </div>

                {backupError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
                  >
                    {backupError}
                  </p>
                ) : null}

                {!isTauri() ? (
                  <p className="text-[11.5px] leading-relaxed text-ink-4">
                    En el navegador (modo desarrollo) las copias con diálogo nativo no están
                    disponibles; usa la app de escritorio.
                  </p>
                ) : null}
              </div>
            </section>

            {/* Avatares de bots */}
            <div id="settings-agents" className="scroll-mt-4">
            <section className="overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<Bot className="h-4 w-4" strokeWidth={1.8} />}
                title="Mascotas de los bots"
                description="Elige la mascota del agente activo. Todas las variantes son SVG locales, ligeros y animados."
                action={
                  <span className="hidden shrink-0 rounded-full border border-line bg-panel px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4 sm:inline">
                    {currentAgent ? currentAgent.name : 'Sin agente'}
                  </span>
                }
              />
              <div className="px-5 py-5 sm:px-6">
                <BotAvatarGallery
                  selectedId={currentAgent?.avatar ?? null}
                  onSelect={
                    currentAgent
                      ? (variant) => {
                          actions.setAgentAvatar(currentAgent.id, variant.id);
                          toast.success(`Mascota de ${currentAgent.name} actualizada.`);
                        }
                      : undefined
                  }
                />
                {currentAgent ? (
                  <BotAvatarCustomizer
                    className="mt-4"
                    value={avatarConfigFromId(currentAgent.avatar)}
                    onChange={(config) =>
                      actions.setAgentAvatar(currentAgent.id, customAvatarIdFromConfig(config))
                    }
                  />
                ) : null}
                <p className="mt-3 text-[11.5px] leading-relaxed text-ink-4">
                  Haz clic en una mascota predefinida o crea tu propia combinación de forma, color y
                  ojos para el agente activo. Cada bot conserva su elección en el almacenamiento
                  local; las mascotas parpadean, se inclinan y siguen el cursor al pasar por encima.
                </p>
              </div>
            </section>
            <div className="mt-4">
              <AgentTemplatesSettings />
            </div>
            </div>

            {/* BYOK: proveedores, claves y router automático */}
            <div id="settings-byok" className="scroll-mt-4">
              {user ? <ByokSettings userId={user.id} secretBackend={securityInfo?.secretBackend ?? null} /> : null}
            </div>

            {/* Modelos locales (Ollama / LM Studio) */}
            <div id="settings-local-models" className="scroll-mt-4">
              {user ? <LocalModelsSettings userId={user.id} /> : null}
            </div>

            {/* MCP local + servidores externos */}
            <div id="settings-mcp" className="scroll-mt-4">
              {user ? <McpSettings userId={user.id} /> : null}
            </div>

            {/* OpenCode: delegación de programación */}
            <div id="settings-opencode" className="scroll-mt-4">
              {user ? <OpenCodeSettings userId={user.id} /> : <OpenCodeSettings />}
            </div>

            {/* Habilidades reutilizables (inspirado en Grok Bot / OpenBot) */}
            <div id="settings-skills" className="scroll-mt-4">
              <SkillsSettings />
            </div>

            {/* Rutinas locales programadas */}
            <div id="settings-routines" className="scroll-mt-4">
              <RoutinesSettings />
            </div>

            {/* Agent Lab: evaluación y replay local */}
            <div id="settings-agent-lab" className="scroll-mt-4">
              {user ? <AgentLabSettings userId={user.id} /> : null}
            </div>

            {/* Conectores de notificaciones */}
            <div id="settings-connectors" className="scroll-mt-4">
              <ConnectorsSettings />
            </div>

            {/* Espacios de equipo cifrados */}
            <div id="settings-team" className="scroll-mt-4">
              <TeamWorkspaceSettings />
            </div>

            {/* Seguridad y sesión */}
            <section id="settings-security" className="scroll-mt-4 overflow-hidden rounded-xl border border-line bg-panel">
              <SectionHeading
                icon={<ShieldCheck className="h-4 w-4" strokeWidth={1.8} />}
                title="Sesión y seguridad"
                description="Tu sesión se guarda localmente y se renueva con Supabase Auth."
              />
              <div className="space-y-4 px-5 py-5 sm:px-6">
                <div className="flex items-start gap-3 rounded-xl border border-line bg-panel/60 px-3.5 py-3">
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ink-2">
                      Cifrado local y claves de API
                      <span className="rounded border border-[#2f4034] bg-positive-soft/60 px-1.5 py-px font-mono text-[8.5px] uppercase tracking-[0.08em] text-positive">
                        {securityInfo?.encryption ?? 'aes-256-gcm'}
                      </span>
                    </p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
                      {isTauri()
                        ? `Tu workspace y tu sesión se cifran en reposo; la clave maestra vive en ${masterKeyLabel}. Las claves BYOK de tus proveedores viven en ${secretBackendLabel}. Las copias automáticas y manuales también van cifradas y nunca pasan por Supabase.`
                        : 'En la app de escritorio, el workspace, la sesión y las copias se cifran en reposo (AES-256-GCM) y las claves BYOK de tus proveedores viven en el keychain del sistema operativo. En navegador se usa almacenamiento de desarrollo no cifrado.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-[12.5px] font-medium text-ink-2">Cerrar sesión</p>
                    <p className="mt-0.5 text-[11.5px] text-ink-4">
                      Tus agentes y chats permanecen guardados en este dispositivo para tu próxima
                      sesión.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSignOut()}
                    loading={signingOut}
                    disabled={signingOut}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
                  </Button>
                </div>
              </div>
            </section>
          </div>

          <p className="mt-7 text-center font-mono text-[10px] uppercase tracking-[0.13em] text-ink-4">
            Cognisphere Bot v{APP_VERSION} · Local-first · Los chats nunca se envían a Supabase
          </p>
        </div>
      </div>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} closeLabel="Cerrar" />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} closeLabel="Cerrar" />

      <ConfirmDialog
        open={pendingRestore !== null}
        onCancel={() => setPendingRestore(null)}
        onConfirm={handleConfirmRestore}
        tone="danger"
        title="¿Restaurar esta copia de seguridad?"
        confirmLabel="Restaurar copia"
        description={
          <>
            <p>
              Se reemplazarán tus agentes, conversaciones, mascotas y carpeta vinculada actuales por
              el contenido de{' '}
              <strong className="font-medium text-ink-2">{pendingRestore?.label}</strong>.
            </p>
            <p className="mt-2.5">
              Solo afecta a tu cuenta en este dispositivo; los datos de otros usuarios locales no se
              modifican. Esta acción no se puede deshacer.
            </p>
          </>
        }
      />

      <ConfirmDialog
        open={clearOpen}
        onCancel={() => setClearOpen(false)}
        onConfirm={handleClearLocalData}
        tone="danger"
        title="¿Limpiar todos los datos locales?"
        confirmLabel="Limpiar datos locales"
        description={
          <>
            <p>
              Se eliminarán <strong className="font-medium text-ink-2">{agentCount}</strong>{' '}
              {agentCount === 1 ? 'agente' : 'agentes'},{' '}
              <strong className="font-medium text-ink-2">{conversationCount}</strong>{' '}
              {conversationCount === 1 ? 'conversación' : 'conversaciones'} y{' '}
              <strong className="font-medium text-ink-2">{messageCount}</strong>{' '}
              {messageCount === 1 ? 'mensaje' : 'mensajes'} de este dispositivo.
            </p>
            <p className="mt-2.5">
              Esta acción no se puede deshacer. Tu cuenta, tu perfil y la aceptación de los
              términos en Supabase no se modifican.
            </p>
          </>
        }
      />
    </div>
  );
}
