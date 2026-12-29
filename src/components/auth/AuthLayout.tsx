import type { ReactNode } from 'react';
import { HardDrive, PlugZap, ShieldCheck } from 'lucide-react';
import { Logo } from '../ui/Logo';

const FEATURES = [
  {
    icon: HardDrive,
    title: 'Conversaciones solo locales',
    description: 'Agentes e historial viven en este equipo. Nunca se envían a la nube.',
  },
  {
    icon: ShieldCheck,
    title: 'Cuenta protegida con Supabase',
    description: 'Supabase solo gestiona tu acceso, tu perfil y la aceptación de términos.',
  },
  {
    icon: PlugZap,
    title: 'MCP, OpenCode y grupos',
    description: 'Herramientas locales y externas con tu aprobación; OpenCode programa en tu proyecto.',
  },
];

function StatusLine({
  dotClass,
  label,
  value,
}: {
  dotClass: string;
  label: string;
  value: string;
}) {
  return (
    <p className="flex items-baseline gap-2">
      <span className={dotClass} aria-hidden="true">
        ●
      </span>
      <span className="text-ink-2">{label}</span>
      <span className="flex-1 overflow-hidden text-ink-4" aria-hidden="true">
        ························
      </span>
      <span className="text-ink-3">{value}</span>
    </p>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside className="relative hidden w-[46%] max-w-[660px] shrink-0 flex-col justify-between overflow-hidden border-r border-line bg-surface p-10 lg:flex xl:p-12">
        <div
          className="pointer-events-none absolute inset-0 bg-dot-grid-soft opacity-50 mask-fade-b"
          aria-hidden="true"
        />
        <div className="relative">
          <Logo size={34} />
        </div>

        <div className="relative my-10 max-w-[470px]">
          <p className="mb-5 font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
            Copiloto de desarrollo · Local-first
          </p>
          <h1 className="text-balance text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink xl:text-[46px]">
            Tu criterio.
            <br />
            Tu contexto.
            <br />
            <span className="text-ink-3">Tu máquina.</span>
          </h1>
          <p className="mt-5 max-w-[420px] text-[14.5px] leading-relaxed text-ink-3 text-pretty">
            Un espacio sobrio para pensar, revisar y construir código. Tus agentes y
            conversaciones se quedan en este dispositivo.
          </p>

          <ul className="mt-9 space-y-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-line-strong bg-panel text-ink-2">
                  <feature.icon className="h-[15px] w-[15px]" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium tracking-[-0.005em] text-ink">
                    {feature.title}
                  </p>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-3">
                    {feature.description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <div className="max-w-[440px] rounded-xl border border-line bg-canvas/85 p-4 font-mono text-[11.5px] leading-[1.8] text-ink-3 shadow-[0_16px_48px_rgba(0,0,0,0.22)]">
            <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-line pb-2.5 text-ink-4">
              <span className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-1.5 w-1.5 rounded-full bg-ink-4" />
                <span className="h-1.5 w-1.5 rounded-full bg-ink-4" />
                <span className="h-1.5 w-1.5 rounded-full bg-accent/80" />
              </span>
              <span className="text-[10px] uppercase tracking-[0.16em]">estado local</span>
            </div>
            <div className="space-y-1">
              <p>
                <span className="text-ink-4">$</span> cognisphere status
              </p>
              <StatusLine dotClass="text-positive" label="agentes" value="en este dispositivo" />
              <StatusLine dotClass="text-positive" label="historial" value="solo local" />
              <StatusLine dotClass="text-ink-3" label="nube" value="solo cuenta y perfil" />
            </div>
          </div>
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-4">
            v0.1 · Local-first · BYOK
          </p>
        </div>
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-6 pt-6 sm:px-8 lg:hidden">
          <Logo size={28} />
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>
        <footer className="px-6 pb-6 text-center sm:px-8 lg:px-12">
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-ink-4">
            Local-first · Sin telemetría · Hecho para desarrolladores
          </p>
        </footer>
      </main>
    </div>
  );
}
