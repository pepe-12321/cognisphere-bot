import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import {
  OAUTH_PROVIDERS,
  oauthProviderLabel,
  type OAuthProvider,
} from '../../lib/oauth';
import { isTauri } from '../../lib/tauri';
import { useAuth } from '../../providers/auth/AuthProvider';
import { FormError } from './FormBits';
import { OAuthProviderIcon } from './OAuthIcons';

interface OAuthButtonsProps {
  /** Deshabilita los botones mientras hay otro formulario enviándose. */
  disabled?: boolean;
  /** Nota para la pantalla de registro sobre la aceptación posterior de términos. */
  termsNote?: boolean;
}

export function OAuthButtons({ disabled = false, termsNote = false }: OAuthButtonsProps) {
  const {
    signInWithOAuth,
    oauthPendingProvider,
    oauthError,
    cancelOAuth,
    clearOAuthError,
  } = useAuth();
  const [starting, setStarting] = useState<OAuthProvider | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const desktop = isTauri();
  const busy = disabled || starting !== null || oauthPendingProvider !== null;
  const waitingProvider = desktop && starting === null ? oauthPendingProvider : null;
  const displayedError = localError ?? oauthError;

  const handleOAuth = async (provider: OAuthProvider) => {
    if (busy) return;
    setLocalError(null);
    clearOAuthError();
    setStarting(provider);
    try {
      await signInWithOAuth(provider);
    } catch (caught) {
      setLocalError(mapAuthError(caught));
    } finally {
      setStarting(null);
    }
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Continuar con un proveedor">
        {OAUTH_PROVIDERS.map((provider) => {
          const isStarting = starting === provider.id;
          return (
            <button
              key={provider.id}
              type="button"
              onClick={() => void handleOAuth(provider.id)}
              disabled={busy}
              aria-label={`Continuar con ${provider.label}`}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-panel px-2 text-[12.5px] font-medium text-ink-2 transition-[background-color,color,border-color,opacity] duration-150 hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isStarting ? (
                <Loader2 className="h-[15px] w-[15px] animate-spin" aria-hidden="true" />
              ) : (
                <OAuthProviderIcon provider={provider.id} className="h-[15px] w-[15px]" />
              )}
              <span>{provider.label}</span>
            </button>
          );
        })}
      </div>

      {waitingProvider ? (
        <div
          role="status"
          className="mt-3 rounded-xl border border-line bg-panel px-3.5 py-3 text-[12px] leading-relaxed text-ink-3"
        >
          <p className="flex items-start gap-2">
            <Loader2
              className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-accent"
              aria-hidden="true"
            />
            <span>
              Completa el inicio de sesión con{' '}
              <span className="font-medium text-ink-2">
                {oauthProviderLabel(waitingProvider)}
              </span>{' '}
              en tu navegador. Al autorizar, volverás automáticamente a la app.
            </span>
          </p>
          <button
            type="button"
            onClick={cancelOAuth}
            className="mt-2 rounded text-[11.5px] font-medium text-ink-3 underline decoration-line-strong underline-offset-2 transition-colors hover:text-accent-strong"
          >
            Cancelar
          </button>
        </div>
      ) : null}

      {displayedError ? (
        <div className="mt-3">
          <FormError message={displayedError} />
        </div>
      ) : null}

      {termsNote ? (
        <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-4">
          Con Google o GitHub te pediremos aceptar los Términos y Condiciones en el siguiente
          paso.
        </p>
      ) : null}
    </div>
  );
}
