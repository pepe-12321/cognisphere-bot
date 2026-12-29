import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, LogOut } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import { PASSWORD_MIN_LENGTH } from '../../lib/constants';
import { useAuth } from '../../providers/auth/AuthProvider';
import { Button } from '../ui/Button';
import { AuthLayout } from './AuthLayout';
import {
  AuthHeading,
  FormError,
  PasswordInput,
  PasswordRequirements,
} from './FormBits';

export function ResetPasswordScreen() {
  const { updatePassword, signOut, profile } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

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

    setSubmitting(true);
    try {
      await updatePassword(password);
      // AuthProvider desactiva recoveryMode y la app muestra el espacio de trabajo.
    } catch (caught) {
      setError(mapAuthError(caught));
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    await signOut();
  };

  return (
    <AuthLayout>
      <div className="animate-fade-in">
        <AuthHeading
          eyebrow="Enlace verificado"
          title="Elige una contraseña nueva"
          subtitle={
            <>
              Tu identidad está confirmada
              {profile?.email ? (
                <>
                  {' '}
                  como <span className="font-medium text-ink-2">{profile.email}</span>
                </>
              ) : null}
              . Al guardarla entrarás directamente en tu espacio local.
            </>
          }
        />

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          <FormError message={error} />

          <div className="space-y-1.5">
            <PasswordInput
              label="Nueva contraseña"
              name="new-password"
              autoComplete="new-password"
              placeholder="Mínimo 8 caracteres"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
              autoFocus
            />
            <PasswordRequirements password={password} />
          </div>

          <PasswordInput
            label="Confirma la nueva contraseña"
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

          <Button type="submit" size="lg" fullWidth loading={submitting} disabled={submitting}>
            {submitting ? 'Actualizando contraseña…' : 'Guardar contraseña y entrar'}
            {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
          </Button>
        </form>

        <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-line bg-panel/60 px-3.5 py-3 text-[12px] leading-relaxed text-ink-4">
          <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-3" />
          <p>
            Usa una contraseña que no reutilices en otros servicios. Se guardará cifrada y
            gestionada por Supabase Auth; nunca la almacenamos en los archivos de la app.
          </p>
        </div>

        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={submitting || signingOut}
            className="inline-flex items-center gap-1.5 rounded text-[12.5px] font-medium text-ink-4 transition-colors hover:text-ink-2 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            {signingOut ? 'Cerrando sesión…' : 'Cancelar y cerrar sesión'}
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
