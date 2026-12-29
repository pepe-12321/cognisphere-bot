import { useState, type FormEvent } from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import { isValidEmail } from '../../lib/utils';
import { useAuth } from '../../providers/auth/AuthProvider';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { AuthHeading, FormError, PasswordInput } from './FormBits';
import { OAuthButtons } from './OAuthButtons';

interface LoginFormProps {
  onGoRegister: () => void;
  onGoRecover: () => void;
  onOpenTerms?: () => void;
  onOpenPrivacy?: () => void;
}

export function LoginForm({ onGoRegister, onGoRecover, onOpenTerms, onOpenPrivacy }: LoginFormProps) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (!email.trim() || !isValidEmail(email)) {
      setError('Introduce un correo electrónico válido.');
      return;
    }
    if (!password) {
      setError('Introduce tu contraseña.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (caught) {
      setError(mapAuthError(caught));
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <AuthHeading
        eyebrow="Acceso"
        title="Bienvenido de nuevo"
        subtitle="Entra en tu espacio local. Tus agentes y conversaciones te esperan en este dispositivo."
      />

      <OAuthButtons disabled={submitting} />

      <div className="my-5 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-4">
          o con tu correo
        </span>
        <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <FormError message={error} />

        <Input
          label="Correo electrónico"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="tu@correo.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          leadingIcon={<Mail className="h-4 w-4" />}
          disabled={submitting}
          autoFocus
        />

        <div className="space-y-1.5">
          <PasswordInput
            label="Contraseña"
            name="password"
            autoComplete="current-password"
            placeholder="Tu contraseña"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={submitting}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onGoRecover}
              disabled={submitting}
              className="rounded text-[12px] font-medium text-ink-3 transition-colors hover:text-accent-strong disabled:opacity-50"
            >
              ¿Olvidaste tu contraseña?
            </button>
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          disabled={submitting}
          className="mt-1"
        >
          {submitting ? 'Iniciando sesión…' : 'Iniciar sesión'}
          {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
        </Button>
      </form>

      <div className="mt-7 border-t border-line pt-5 text-center">
        <p className="text-[13px] text-ink-3">
          ¿Aún no tienes cuenta?{' '}
          <button
            type="button"
            onClick={onGoRegister}
            disabled={submitting}
            className="rounded font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent-strong hover:decoration-accent/50 disabled:opacity-50"
          >
            Crear una cuenta
          </button>
        </p>
      </div>

      <div className="mt-5 flex items-center justify-center gap-3 text-[11px] text-ink-4">
        {onOpenTerms ? (
          <button
            type="button"
            onClick={onOpenTerms}
            className="rounded transition-colors hover:text-ink-2"
          >
            Términos y Condiciones
          </button>
        ) : null}
        {onOpenTerms && onOpenPrivacy ? <span aria-hidden="true">·</span> : null}
        {onOpenPrivacy ? (
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="rounded transition-colors hover:text-ink-2"
          >
            Política de Privacidad
          </button>
        ) : null}
      </div>

      <p className="mt-5 flex items-center justify-center gap-2 text-center font-mono text-[10px] uppercase tracking-[0.13em] text-ink-4">
        <span className="h-1 w-1 rounded-full bg-positive" aria-hidden="true" />
        Tus chats nunca salen de este equipo
      </p>
    </div>
  );
}
