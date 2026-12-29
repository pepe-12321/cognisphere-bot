import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Profile } from '../../types';
import { parseAuthCallbackUrl } from '../../lib/authUrls';
import { LIMITS, TERMS_VERSION } from '../../lib/constants';
import {
  getEmailConfirmationRedirectUrl,
  getOAuthRedirectUrl,
  type OAuthProvider,
} from '../../lib/oauth';
import { fetchOAuthProviderAvailability, supabase } from '../../lib/supabase';
import { invokeTauri, isTauri } from '../../lib/tauri';
import { useWorkspaceStore } from '../../store/workspaceStore';

export interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
}

export interface SignUpResult {
  needsEmailConfirmation: boolean;
  email: string;
}

type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error';

interface AuthContextValue {
  sessionChecked: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileStatus: ProfileStatus;
  profileError: string | null;
  recoveryMode: boolean;
  recoveryError: string | null;
  oauthPendingProvider: OAuthProvider | null;
  oauthCallbackBusy: boolean;
  oauthError: string | null;

  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<SignUpResult>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<void>;
  cancelOAuth: () => void;
  clearOAuthError: () => void;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  updateProfile: (fullName: string) => Promise<void>;
  acceptTerms: () => Promise<void>;
  refreshProfile: () => void;
  closeRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const handledRecoveryCodes = new Set<string>();
const handledOAuthCodes = new Set<string>();
const PROFILE_COLUMNS = 'id,email,full_name,terms_accepted_at,terms_version,created_at';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** URL a la que Supabase redirige tras el correo de recuperación. */
export function getRecoveryRedirectUrl(): string {
  const explicit = import.meta.env.VITE_AUTH_REDIRECT_URL?.trim();
  if (explicit) return explicit;
  if (isTauri()) return 'cognisphere://auth/reset-password';
  return `${window.location.origin}/reset-password`;
}

async function fetchProfileWithRetry(userId: string): Promise<Profile | null> {
  if (!supabase) return null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) return data as Profile;
    if (error) lastError = error;
    if (attempt < 2) await wait(280);
  }
  if (lastError) throw lastError;
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessionChecked, setSessionChecked] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('idle');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [oauthPendingProvider, setOAuthPendingProvider] = useState<OAuthProvider | null>(null);
  const [oauthCallbackBusy, setOAuthCallbackBusy] = useState(false);
  const [oauthError, setOAuthError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  // ── Sesión + listener de auth ────────────────────────────────────────────
  useEffect(() => {
    mountedRef.current = true;
    if (!supabase) {
      setSessionChecked(true);
      return () => {
        mountedRef.current = false;
      };
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setSessionChecked(true);
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      if (event === 'SIGNED_IN' && nextSession) {
        setOAuthPendingProvider(null);
        setOAuthError(null);
      }
      if (event === 'SIGNED_OUT') {
        setRecoveryMode(false);
        setProfile(null);
        setProfileStatus('idle');
        setProfileError(null);
        setOAuthPendingProvider(null);
        setOAuthError(null);
        setOAuthCallbackBusy(false);
      }
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mountedRef.current) return;
        setSession(data.session ?? null);
        setSessionChecked(true);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setSessionChecked(true);
      });

    return () => {
      mountedRef.current = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // ── Deep links / URLs de retorno (recuperación y OAuth) ──────────────────
  useEffect(() => {
    if (!supabase) return;

    // Ojo: no usar una variable local `cancelled` para el canje. En StrictMode
    // el efecto se ejecuta, se limpia y se vuelve a ejecutar: el canje en curso
    // pertenece a la primera ejecución y debe seguir actualizando el estado
    // mientras el componente siga montado. Los sets `handled*Codes` evitan
    // canjear el mismo código dos veces y `mountedRef` protege el estado.
    const handleUrl = async (rawUrl: string) => {
      const parsed = parseAuthCallbackUrl(rawUrl);
      if (!parsed) return;

      const cleanupUrl = () => {
        if (parsed.cleanUrl) {
          window.history.replaceState({}, document.title, '/');
        }
      };

      if (!parsed.code) {
        if (!mountedRef.current) return;
        if (parsed.kind === 'recovery') {
          setRecoveryMode(false);
          setRecoveryError(parsed.errorMessage ?? 'El enlace de recuperación no es válido.');
        } else {
          setOAuthPendingProvider(null);
          setOAuthError(parsed.errorMessage ?? 'No se pudo completar el inicio de sesión.');
        }
        cleanupUrl();
        return;
      }

      const code = parsed.code;

      if (parsed.kind === 'recovery') {
        if (handledRecoveryCodes.has(code)) return;
        handledRecoveryCodes.add(code);
        try {
          const { error } = await supabase!.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (mountedRef.current) {
            setRecoveryError(null);
            setRecoveryMode(true);
          }
        } catch (error) {
          handledRecoveryCodes.delete(code);
          console.warn('[Cognisphere] No se pudo canjear el código de recuperación.', error);
          if (mountedRef.current) {
            setRecoveryMode(false);
            setRecoveryError(
              'El enlace de recuperación no es válido o ha caducado. Solicita uno nuevo.',
            );
          }
        } finally {
          cleanupUrl();
        }
        return;
      }

      // Callback OAuth (Google, GitHub)
      if (handledOAuthCodes.has(code)) return;
      handledOAuthCodes.add(code);
      if (mountedRef.current) setOAuthCallbackBusy(true);
      try {
        const { error } = await supabase!.auth.exchangeCodeForSession(code);
        if (error) throw error;
        if (mountedRef.current) {
          setOAuthError(null);
          setOAuthPendingProvider(null);
        }
      } catch (error) {
        handledOAuthCodes.delete(code);
        console.warn('[Cognisphere] No se pudo canjear el código OAuth.', error);
        if (mountedRef.current) {
          setOAuthPendingProvider(null);
          setOAuthError(
            'No se pudo completar el inicio de sesión con el proveedor. El enlace pudo caducar; inténtalo de nuevo.',
          );
        }
      } finally {
        if (mountedRef.current) setOAuthCallbackBusy(false);
        cleanupUrl();
      }
    };

    // Navegador (dev): URL de retorno /reset-password?code=... o /auth/callback?code=...
    if (!isTauri()) {
      if (parseAuthCallbackUrl(window.location.href)) {
        void handleUrl(window.location.href);
      }
      return;
    }

    // Escritorio (Tauri): enlaces cognisphere://auth/reset-password y
    // cognisphere://auth/callback.
    let unlisten: (() => void) | null = null;
    let disposed = false;
    (async () => {
      try {
        const deepLink = await import('@tauri-apps/plugin-deep-link');
        const initialUrls = await deepLink.getCurrent();
        if (disposed) return;
        if (initialUrls) {
          for (const url of initialUrls) await handleUrl(url);
        }
        if (disposed) return;
        unlisten = await deepLink.onOpenUrl((urls) => {
          for (const url of urls) void handleUrl(url);
        });
        if (disposed) {
          unlisten();
          unlisten = null;
        }
      } catch (error) {
        console.warn('[Cognisphere] Deep links no disponibles.', error);
      }
    })();

    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }, []);

  // ── Perfil (Supabase solo guarda datos de cuenta y términos) ─────────────
  const userId = session?.user?.id ?? null;

  useEffect(() => {
    if (!supabase) return;
    if (!userId) {
      setProfile(null);
      setProfileStatus('idle');
      setProfileError(null);
      return;
    }

    let cancelled = false;
    setProfileStatus('loading');
    setProfileError(null);

    fetchProfileWithRetry(userId)
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setProfile(null);
          setProfileStatus('error');
          setProfileError(
            'No encontramos tu perfil en Supabase. Comprueba que la migración SQL se haya aplicado correctamente.',
          );
          return;
        }
        setProfile(result);
        setProfileStatus('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn('[Cognisphere] Error al cargar el perfil.', error);
        setProfile(null);
        setProfileStatus('error');
        setProfileError('No pudimos cargar tu perfil. Revisa tu conexión e inténtalo de nuevo.');
      });

    return () => {
      cancelled = true;
    };
  }, [userId, profileReloadKey]);

  const requireClient = useCallback(() => {
    if (!supabase) throw new Error('Supabase no está configurado.');
    return supabase;
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const client = requireClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;
      setSession(data.session ?? null);
    },
    [requireClient],
  );

  const signUp = useCallback(
    async ({ fullName, email, password }: SignUpInput): Promise<SignUpResult> => {
      const client = requireClient();
      const acceptedAt = new Date().toISOString();
      const { data, error } = await client.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          emailRedirectTo: getEmailConfirmationRedirectUrl(
            isTauri(),
            undefined,
            import.meta.env.VITE_EMAIL_CONFIRM_REDIRECT_URL,
          ),
          data: {
            full_name: fullName.trim().slice(0, LIMITS.fullName),
            terms_version: TERMS_VERSION,
            terms_accepted_at: acceptedAt,
          },
        },
      });
      if (error) throw error;

      // El trigger `handle_new_user` ya inserta el perfil con estos metadatos.
      // Si hay sesión inmediata (confirmación de email desactivada), reforzamos
      // los campos de términos mediante RLS; un fallo aquí no bloquea el alta.
      if (data.session && data.user) {
        const { error: updateError } = await client
          .from('profiles')
          .update({ terms_accepted_at: acceptedAt, terms_version: TERMS_VERSION })
          .eq('id', data.user.id);
        if (updateError) {
          console.warn('[Cognisphere] No se pudo reforzar la aceptación de términos.', updateError);
        }
        setSession(data.session);
      }

      return {
        needsEmailConfirmation: !data.session,
        email: email.trim().toLowerCase(),
      };
    },
    [requireClient],
  );

  const signInWithOAuth = useCallback(
    async (provider: OAuthProvider) => {
      const client = requireClient();
      setOAuthError(null);
      setOAuthPendingProvider(provider);
      try {
        const availability = await fetchOAuthProviderAvailability();
        if (!availability[provider]) {
          throw new Error(`Unsupported provider: provider is not enabled (${provider})`);
        }
        const { data, error } = await client.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: getOAuthRedirectUrl(isTauri()),
            skipBrowserRedirect: true,
          },
        });
        if (error) throw error;
        if (!data?.url) throw new Error('OAuth error: authorization URL missing');
        if (isTauri()) {
          await invokeTauri<void>('open_auth_url', { url: data.url });
        } else {
          setOAuthPendingProvider(null);
          window.location.assign(data.url);
        }
      } catch (error) {
        if (mountedRef.current) setOAuthPendingProvider(null);
        throw error;
      }
    },
    [requireClient],
  );

  const cancelOAuth = useCallback(() => {
    setOAuthPendingProvider(null);
  }, []);

  const clearOAuthError = useCallback(() => {
    setOAuthError(null);
  }, []);

  const signOut = useCallback(async () => {
    useWorkspaceStore.getState().cancelAllStreams();
    setRecoveryMode(false);
    setRecoveryError(null);
    setOAuthPendingProvider(null);
    setOAuthError(null);
    setOAuthCallbackBusy(false);

    if (supabase) {
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        }
      } catch {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
    }

    setSession(null);
    setProfile(null);
    setProfileStatus('idle');
    setProfileError(null);
  }, []);

  const requestPasswordReset = useCallback(
    async (email: string) => {
      const client = requireClient();
      const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: getRecoveryRedirectUrl(),
      });
      if (error) throw error;
    },
    [requireClient],
  );

  const updatePassword = useCallback(
    async (password: string) => {
      const client = requireClient();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      setRecoveryMode(false);
      setRecoveryError(null);
    },
    [requireClient],
  );

  const updateProfile = useCallback(
    async (fullName: string) => {
      const client = requireClient();
      if (!userId) throw new Error('Sesión no disponible.');
      const clean = fullName.trim().slice(0, LIMITS.fullName);
      if (!clean) throw new Error('El nombre no puede estar vacío.');
      const { data, error } = await client
        .from('profiles')
        .update({ full_name: clean })
        .eq('id', userId)
        .select(PROFILE_COLUMNS)
        .single();
      if (error) throw error;
      setProfile(data as Profile);
    },
    [requireClient, userId],
  );

  const acceptTerms = useCallback(async () => {
    const client = requireClient();
    if (!userId) throw new Error('Sesión no disponible.');
    const acceptedAt = new Date().toISOString();
    const { data, error } = await client
      .from('profiles')
      .update({ terms_accepted_at: acceptedAt, terms_version: TERMS_VERSION })
      .eq('id', userId)
      .select(PROFILE_COLUMNS)
      .single();
    if (error) throw error;
    setProfile(data as Profile);
  }, [requireClient, userId]);

  const refreshProfile = useCallback(() => {
    setProfileReloadKey((key) => key + 1);
  }, []);

  const closeRecovery = useCallback(() => {
    setRecoveryMode(false);
    setRecoveryError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      sessionChecked,
      session,
      user: session?.user ?? null,
      profile,
      profileStatus,
      profileError,
      recoveryMode,
      recoveryError,
      oauthPendingProvider,
      oauthCallbackBusy,
      oauthError,
      signIn,
      signUp,
      signInWithOAuth,
      cancelOAuth,
      clearOAuthError,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfile,
      acceptTerms,
      refreshProfile,
      closeRecovery,
    }),
    [
      sessionChecked,
      session,
      profile,
      profileStatus,
      profileError,
      recoveryMode,
      recoveryError,
      oauthPendingProvider,
      oauthCallbackBusy,
      oauthError,
      signIn,
      signUp,
      signInWithOAuth,
      cancelOAuth,
      clearOAuthError,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfile,
      acceptTerms,
      refreshProfile,
      closeRecovery,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return context;
}
