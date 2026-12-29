import { useEffect } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { APP_NAME, TERMS_VERSION } from './lib/constants';
import { flushLocalStore } from './lib/localStore';
import { isSupabaseConfigured } from './lib/supabase';
import { AuthProvider, useAuth } from './providers/auth/AuthProvider';
import { WorkspaceProvider } from './providers/workspace/WorkspaceProvider';
import { AuthScreen } from './components/auth/AuthScreen';
import { ResetPasswordScreen } from './components/auth/ResetPasswordScreen';
import { SupabaseSetupScreen } from './components/auth/SupabaseSetupScreen';
import { TermsAcceptanceGate } from './components/auth/TermsAcceptanceGate';
import { AppShell } from './components/layout/AppShell';
import { Button } from './components/ui/Button';
import { Logo, LogoMark } from './components/ui/Logo';
import { ToastProvider } from './components/ui/Toast';

function BootScreen({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6 text-ink">
      <div className="flex flex-col items-center gap-4 text-center">
        <LogoMark size={40} className="animate-pulse text-ink-2" />
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-accent">{APP_NAME}</p>
          <p className="mt-1.5 text-[13px] text-ink-3" role="status">
            {label}
          </p>
        </div>
      </div>
    </div>
  );
}

function ProfileErrorScreen() {
  const { profileError, refreshProfile, signOut } = useAuth();
  return (
    <div className="relative flex min-h-screen flex-col bg-canvas text-ink">
      <header className="px-6 py-5 sm:px-10">
        <Logo size={30} />
      </header>
      <main className="flex flex-1 items-center justify-center px-5 pb-20">
        <div className="w-full max-w-[480px] rounded-2xl border border-line-strong bg-surface p-6 text-center shadow-[0_28px_90px_rgba(0,0,0,0.35)] sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#4d2b25] bg-danger-soft text-danger">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.18em] text-danger">
            Error de perfil
          </p>
          <h1 className="mt-2.5 text-[24px] font-semibold tracking-[-0.03em] text-ink">
            No pudimos cargar tu perfil
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-3 text-pretty">
            {profileError ||
              'Revisa tu conexión e inténtalo de nuevo. Si el problema continúa, comprueba que la migración de la tabla profiles esté aplicada en Supabase.'}
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button onClick={refreshProfile}>
              <RefreshCw className="h-4 w-4" />
              Reintentar
            </Button>
            <Button variant="secondary" onClick={() => void signOut()}>
              Cerrar sesión
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}

function AppContent() {
  const {
    sessionChecked,
    session,
    user,
    profile,
    profileStatus,
    recoveryMode,
    oauthCallbackBusy,
  } = useAuth();

  useEffect(() => {
    const onPageHide = () => flushLocalStore();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushLocalStore();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (!isSupabaseConfigured) {
    return <SupabaseSetupScreen />;
  }

  if (!sessionChecked) {
    return <BootScreen label="Comprobando tu sesión local…" />;
  }

  if (oauthCallbackBusy) {
    return <BootScreen label="Completando inicio de sesión…" />;
  }

  if (recoveryMode && session) {
    return <ResetPasswordScreen />;
  }

  if (!session || !user) {
    return <AuthScreen />;
  }

  if (profileStatus === 'loading' || profileStatus === 'idle') {
    return <BootScreen label="Cargando tu perfil…" />;
  }

  if (profileStatus === 'error' || !profile) {
    return <ProfileErrorScreen />;
  }

  const needsTermsAcceptance =
    !profile.terms_accepted_at || profile.terms_version !== TERMS_VERSION;

  if (needsTermsAcceptance) {
    return <TermsAcceptanceGate />;
  }

  return (
    <WorkspaceProvider userId={user.id}>
      <AppShell />
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
}
