import { useState } from 'react';
import { HardDrive, LogOut, ShieldCheck, Wrench } from 'lucide-react';
import { mapAuthError } from '../../lib/authErrors';
import { APP_NAME, TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../../lib/constants';
import { useAuth } from '../../providers/auth/AuthProvider';
import { TermsModal } from '../legal/TermsModal';
import { Button } from '../ui/Button';
import { Logo } from '../ui/Logo';
import { FormError } from './FormBits';

const POINTS = [
  {
    icon: HardDrive,
    title: 'Tus chats se quedan aquí',
    description: 'Agentes, prompts e historial se guardan solo en el almacenamiento local de este equipo.',
  },
  {
    icon: ShieldCheck,
    title: 'Supabase solo gestiona tu cuenta',
    description: 'En la nube únicamente viven tu correo, tu nombre y la aceptación de estos términos.',
  },
  {
    icon: Wrench,
    title: 'Herramientas bajo tu control',
    description: 'MCP local y externo, OpenCode y grupos de bots. Las escrituras y comandos requieren tu aprobación.',
  },
];

export function TermsAcceptanceGate() {
  const { profile, acceptTerms, signOut } = useAuth();
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);

  const isUpdate = Boolean(profile?.terms_accepted_at && profile.terms_version !== TERMS_VERSION);

  const handleAccept = async () => {
    if (!accepted || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await acceptTerms();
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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-canvas text-ink">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[340px] bg-dot-grid-soft opacity-50 mask-fade-b"
        aria-hidden="true"
      />
      <header className="relative flex items-center justify-between px-6 py-5 sm:px-10">
        <Logo size={30} />
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-4">
          {APP_NAME} · v0.1
        </span>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-5 pb-16 pt-4 sm:px-8">
        <div className="w-full max-w-[540px] rounded-2xl border border-line-strong bg-surface p-6 shadow-[0_28px_90px_rgba(0,0,0,0.35)] animate-rise-in sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#4a3524] bg-accent-soft text-accent">
              <ShieldCheck className="h-[18px] w-[18px]" />
            </div>
            <span className="rounded-full border border-line bg-panel px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-4">
              Versión {TERMS_VERSION}
            </span>
          </div>

          <p className="mt-6 font-mono text-[10.5px] uppercase tracking-[0.18em] text-accent">
            {isUpdate ? 'Términos actualizados' : 'Un último paso'}
          </p>
          <h1 className="mt-3 text-[26px] font-semibold leading-[1.15] tracking-[-0.028em] text-ink sm:text-[29px]">
            {isUpdate ? 'Revisa y acepta los nuevos Términos' : 'Antes de empezar, lo importante en claro'}
          </h1>
          <p className="mt-3 text-[13.5px] leading-relaxed text-ink-3 text-pretty">
            {isUpdate
              ? `Hemos actualizado los Términos y Condiciones a la versión ${TERMS_VERSION}. Para seguir usando ${APP_NAME}, necesitamos registrar tu aceptación.`
              : `Para crear tu espacio en ${APP_NAME} necesitamos registrar que has leído y aceptas los Términos y Condiciones (versión ${TERMS_VERSION}, vigente desde el ${TERMS_EFFECTIVE_DATE}).`}
          </p>

          <ul className="mt-5 space-y-3.5 rounded-xl border border-line bg-panel/70 p-4">
            {POINTS.map((point) => (
              <li key={point.title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-3">
                  <point.icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                </span>
                <div>
                  <p className="text-[13px] font-medium text-ink-2">{point.title}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-ink-4">{point.description}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5 space-y-3">
            <FormError message={error} />

            <div className="flex items-start gap-2.5">
              <input
                id="gate-accept-terms"
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                disabled={submitting}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#e3a36a]"
              />
              <label
                htmlFor="gate-accept-terms"
                className="cursor-pointer select-none text-[12.5px] leading-relaxed text-ink-3"
              >
                He leído y acepto los{' '}
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    setTermsOpen(true);
                  }}
                  className="font-medium text-ink underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-accent-strong"
                >
                  Términos y Condiciones
                </button>{' '}
                (versión {TERMS_VERSION}).
              </label>
            </div>

            <Button
              size="lg"
              fullWidth
              onClick={() => void handleAccept()}
              loading={submitting}
              disabled={!accepted || submitting}
            >
              {submitting ? 'Guardando aceptación…' : 'Aceptar y continuar'}
            </Button>

            <div className="flex flex-col items-center gap-2 pt-1">
              <p className="text-center text-[11px] leading-relaxed text-ink-4">
                Se guardará la versión {TERMS_VERSION} y la fecha y hora de aceptación en tu perfil
                de Supabase
                {profile?.email ? ` (${profile.email})` : ''}.
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={submitting || signingOut}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[12px] font-medium text-ink-4 transition-colors hover:text-ink-2 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                {signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
              </button>
            </div>
          </div>
        </div>
      </main>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}
