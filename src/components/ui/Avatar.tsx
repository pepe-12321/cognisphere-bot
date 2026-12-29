import type { AgentColor } from '../../types';
import { AGENT_COLORS } from '../../lib/constants';
import { cn, getInitials } from '../../lib/utils';

const SIZES = {
  xs: 'h-6 w-6 rounded-[7px] text-[9.5px]',
  sm: 'h-8 w-8 rounded-[9px] text-[11px]',
  md: 'h-9 w-9 rounded-[10px] text-[12px]',
  lg: 'h-11 w-11 rounded-xl text-[14px]',
  xl: 'h-14 w-14 rounded-[15px] text-[17px]',
} as const;

interface AvatarProps {
  name: string;
  color?: AgentColor;
  size?: keyof typeof SIZES;
  className?: string;
  /** Avatar de usuario: círculo neutro en lugar de tile de agente. */
  user?: boolean;
}

export function Avatar({ name, color = 'sand', size = 'md', className, user = false }: AvatarProps) {
  if (user) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center border border-line-strong bg-raised font-semibold uppercase tracking-[0.02em] text-ink-2',
          SIZES[size],
          user && 'rounded-full',
          className,
        )}
      >
        {getInitials(name, 2)}
      </span>
    );
  }

  const palette = AGENT_COLORS[color];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center border font-semibold tracking-[0.02em]',
        palette.tile,
        palette.text,
        palette.border,
        SIZES[size],
        className,
      )}
    >
      {getInitials(name, 2)}
    </span>
  );
}
