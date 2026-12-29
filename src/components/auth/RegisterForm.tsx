import { useState, type FormEvent } from 'react';
import { ArrowRight, Mail, MailCheck, User } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import { LIMITS, PASSWORD_MIN_LENGTH, TERMS_VERSION } from '../../lib/constants';
import { isValidEmail } from '../../lib/utils';
import { useAuth } from '../../providers/auth/AuthProvider';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import {
  AuthHeading,
  FormError,
  PasswordInput,
  PasswordRequirements,
  SuccessPanel,
} from './FormBits';
import { OAuthButtons } from './OAuthButtons';

interface RegisterFormProps {
  onGoLogin: () => void;
  openTerms: () => void;
  openPrivacy: () => void;
}

export function RegisterForm({ onGoLogin, openTerms, openPrivacy }: RegisterFormProps) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Escribe tu nombre completo (al menos 2 caracteres).');
      return;
    }
    if (!email.trim() || !isValidEmail(email)) {
      setError('Introduce un correo electrónico válido.');
      return;
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
      return;
    }
    if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(password) || !/\d/.test(password)) {
      setError('La contraseña debe incluir al menos una letra y un número.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (!acceptedTerms) {
      setError('Debes aceptar los Términos y Condiciones para crear tu cuenta.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signUp({
        fullName: fullName.trim().slice(0, LIMITS.fullName),
        email,
        password,
      });
      if (result.needsEmailConfirmation) {
        setPendingEmail(result.email);
        setSubmitting(false);
      }
      // Si Supabase devuelve sesión, AuthProvider actualiza el estado y la app entra directamente.
    } catch (caught) {
      setError(mapAuthError(caught));
      setSubmitting(false);
    }
  };

  if (pendingEmail) {
    return (
      <SuccessPanel
        icon={<MailCheck className="h-5 w-5" />}
        eyebrow="Registro casi listo"
        title="Confirma tu correo"
        action={
          <Button size="lg" fullWidth onClick={onGoLogin}>
            Volver a iniciar sesión
          </Button>
        }
      >
        <p>
          Hemos enviado un enlace de verificación a{' '}
          <span className="font-medium text-ink">{pendingEmail}</span>. Ábrelo para activar tu
          cuenta y después inicia sesión en la app.
        </p>
        <p className="text-[12.5px] text-ink-4">
          ¿No lo encuentras? Revisa la carpeta de spam o correo no deseado. Tu aceptación de los
          Términos (versión {TERMS_VERSION}) ya quedó registrada en tu perfil.
        </p>
      </SuccessPanel>
    );
  }

  return (
    <div className="animate-fade-in">
      <AuthHeading
        eyebrow="Nueva cuenta"
        title="Crea tu espacio"
        subtitle="Supabase solo guarda tu cuenta y tu perfil. Los agentes y el historial se quedan en este dispositivo."
      />

      <OAuthButtons disabled={submitting} termsNote />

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
          label="Nombre completo"
          name="name"
          autoComplete="name"
          placeholder="Ada Lovelace"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          leadingIcon={<User className="h-4 w-4" />}
          maxLength={LIMITS.fullName}
          disabled={submitting}
          autoFocus
        />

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
        />

        <div className="space-y-1.5">
          <PasswordInput
            label="Contraseña"
            name="new-password"
            autoComplete="new-password"
            placeholder="Crea una contraseña segura"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={submitting}
          />
          <PasswordRequirements password={password} />
        </div>

        <PasswordInput
          label="Repite la contraseña"
          name="confirm-password"
          autoComplete="new-password"
          placeholder="Vuelve a escribirla"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          disabled={submitting}
          error={
            confirmPassword.length > 0 && confirmPassword !== password
              ? 'Las contraseñas todavía no coinciden.'
              : null
          }
        />

        <div className="rounded-xl border border-line bg-panel/60 px-3.5 py-3">
          <div className="flex items-start gap-2.5">
            <input
              id="accept-terms"
              type="checkbox"
              checked={acceptedTerms}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
              disabled={submitting}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#e3a36a] disabled:cursor-not-allowed"
            />
            <label
              htmlFor="accept-terms"
              className="cursor-pointer select-none text-[12.5px] leading-relaxed text-ink-3"
            >
              He leído y acepto los{' '}
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  openTerms();
                }}
                className="font-medium text-ink underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-accent-strong hover:decoration-accent/50"
              >
                Términos y Condiciones
              </button>{' '}
              (versión {TERMS_VERSION}) y la{' '}
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  openPrivacy();
                }}
                className="font-medium text-ink underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-accent-strong hover:decoration-accent/50"
              >
                Política de Privacidad
              </button>
              , incluido el tratamiento local de mis conversaciones descrito en ellos.
            </label>
          </div>
        </div>

        <Button type="submit" size="lg" fullWidth loading={submitting} disabled={submitting}>
          {submitting ? 'Creando tu cuenta…' : 'Crear cuenta'}
          {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
        </Button>
      </form>

      <div className="mt-7 border-t border-line pt-5 text-center">
        <p className="text-[13px] text-ink-3">
          ¿Ya tienes una cuenta?{' '}
          <button
            type="button"
            onClick={onGoLogin}
            disabled={submitting}
            className="rounded font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent-strong hover:decoration-accent/50 disabled:opacity-50"
          >
            Inicia sesión
          </button>
        </p>
      </div>
    </div>
  );
}
