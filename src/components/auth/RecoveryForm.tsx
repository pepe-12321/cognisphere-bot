import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Mail, MailCheck } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import { isValidEmail } from '../../lib/utils';
import { useAuth } from '../../providers/auth/AuthProvider';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { AuthHeading, FormError, SuccessPanel } from './FormBits';

interface RecoveryFormProps {
  onGoLogin: () => void;
}

export function RecoveryForm({ onGoLogin }: RecoveryFormProps) {
  const { requestPasswordReset, recoveryError, closeRecovery } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    closeRecovery();

    if (!email.trim() || !isValidEmail(email)) {
      setError('Introduce el correo electrónico con el que te registraste.');
      return;
    }

    setSubmitting(true);
    try {
      await requestPasswordReset(email);
      setSentTo(email.trim().toLowerCase());
    } catch (caught) {
      setError(mapAuthError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <SuccessPanel
        icon={<MailCheck className="h-5 w-5" />}
        eyebrow="Correo enviado"
        title="Revisa tu bandeja de entrada"
        action={
          <Button size="lg" fullWidth onClick={onGoLogin}>
            Volver a iniciar sesión
          </Button>
        }
      >
        <p>
          Si existe una cuenta asociada a <span className="font-medium text-ink">{sentTo}</span>,
          recibirás un enlace para restablecer tu contraseña en unos instantes.
        </p>
        <p className="text-[12.5px] text-ink-4">
          El enlace caduca tras un tiempo limitado y solo puede usarse una vez. Al abrirlo se
          reabrirá Cognisphere Bot para que elijas una contraseña nueva. Recuerda revisar spam.
        </p>
      </SuccessPanel>
    );
  }

  return (
    <div className="animate-fade-in">
      <AuthHeading
        eyebrow="Recuperar acceso"
        title="¿Olvidaste tu contraseña?"
        subtitle="Escribe tu correo y te enviaremos un enlace seguro para elegir una contraseña nueva."
      />

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <FormError message={recoveryError ?? error} />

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

        <Button type="submit" size="lg" fullWidth loading={submitting} disabled={submitting}>
          {submitting ? 'Enviando enlace…' : 'Enviar enlace de recuperación'}
          {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
        </Button>
      </form>

      <div className="mt-7 border-t border-line pt-5 text-center">
        <button
          type="button"
          onClick={onGoLogin}
          disabled={submitting}
          className="inline-flex items-center gap-1.5 rounded text-[13px] font-medium text-ink-3 transition-colors hover:text-ink disabled:opacity-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a iniciar sesión
        </button>
      </div>
    </div>
  );
}
