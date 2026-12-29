import { cn } from '../../lib/utils';

export function TypingIndicator({
  className,
  label = 'Escribiendo',
}: {
  className?: string;
  label?: string;
}) {
  return (
    <div
      className={cn('inline-flex items-center gap-2.5 py-1 text-[12.5px] text-ink-3', className)}
      role="status"
      aria-live="polite"
    >
      <span
        className="relative flex h-5 w-5 items-center justify-center rounded-full border border-[#3b4a45]"
        aria-hidden="true"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-[#6fc8b6]" />
      </span>
      <span>{label}…</span>
    </div>
  );
}
