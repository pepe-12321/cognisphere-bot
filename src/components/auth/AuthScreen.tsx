import { useEffect, useState } from 'react';
import type { AuthView } from '../../types';
import { useAuth } from '../../providers/auth/AuthProvider';
import { TermsModal } from '../legal/TermsModal';
import { PrivacyModal } from '../legal/PrivacyModal';
import { AuthLayout } from './AuthLayout';
import { LoginForm } from './LoginForm';
import { RecoveryForm } from './RecoveryForm';
import { RegisterForm } from './RegisterForm';

export function AuthScreen() {
  const { recoveryError, closeRecovery, clearOAuthError } = useAuth();
  const [view, setView] = useState<AuthView>(recoveryError ? 'recover' : 'login');
  const [termsOpen, setTermsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  useEffect(() => {
    if (recoveryError) setView('recover');
  }, [recoveryError]);

  const goTo = (next: AuthView) => {
    setView(next);
    clearOAuthError();
    if (recoveryError) closeRecovery();
  };

  return (
    <>
      <AuthLayout>
        {view === 'login' ? (
          <LoginForm
            key="login"
            onGoRegister={() => goTo('register')}
            onGoRecover={() => goTo('recover')}
            onOpenTerms={() => setTermsOpen(true)}
            onOpenPrivacy={() => setPrivacyOpen(true)}
          />
        ) : null}
        {view === 'register' ? (
          <RegisterForm
            key="register"
            onGoLogin={() => goTo('login')}
            openTerms={() => setTermsOpen(true)}
            openPrivacy={() => setPrivacyOpen(true)}
          />
        ) : null}
        {view === 'recover' ? (
          <RecoveryForm key="recover" onGoLogin={() => goTo('login')} />
        ) : null}
      </AuthLayout>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </>
  );
}
