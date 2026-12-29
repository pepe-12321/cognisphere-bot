import { cn } from '../../lib/utils';

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="10.25" className="fill-panel" />
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.25"
        className="stroke-line-strong"
        strokeWidth="1.5"
      />
      <circle cx="20" cy="20" r="9.25" stroke="currentColor" strokeWidth="1.5" />
      <ellipse cx="20" cy="20" rx="4.2" ry="9.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M11.2 18.6H28.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="26.3" cy="13.8" r="2.4" fill="#E3A36A" stroke="#1d1d1d" strokeWidth="1.3" />
    </svg>
  );
}

export function Logo({
  size = 30,
  className,
  showBeta = false,
}: {
  size?: number;
  className?: string;
  showBeta?: boolean;
}) {
  return (
    <div className={cn('flex items-center gap-2.5 text-ink', className)}>
      <LogoMark size={size} />
      <span className="flex items-baseline gap-2">
        <span className="text-[15px] font-semibold tracking-[-0.02em]">Cognisphere</span>
        <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.18em] text-ink-4">
          Bot
        </span>
        {showBeta ? (
          <span className="rounded border border-line-strong bg-panel px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.12em] text-ink-3">
            v0.1
          </span>
        ) : null}
      </span>
    </div>
  );
}
