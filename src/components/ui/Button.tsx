import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-ink text-[#171717] hover:bg-white active:bg-[#e6e0d4] border border-transparent shadow-[0_1px_0_rgba(255,255,255,0.12)_inset]',
  secondary:
    'border border-line-strong bg-panel text-ink-2 hover:bg-hover hover:text-ink active:bg-raised',
  ghost: 'border border-transparent bg-transparent text-ink-3 hover:bg-hover hover:text-ink',
  danger:
    'border border-[#6b352d] bg-[#3a1f1a] text-danger-strong hover:bg-[#48251f] active:bg-[#3a1f1a]',
  'danger-ghost':
    'border border-transparent bg-transparent text-ink-3 hover:bg-danger-soft hover:text-danger',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 rounded-lg px-2.5 text-[12.5px] gap-1.5',
  md: 'h-10 rounded-[10px] px-4 text-[13.5px] gap-2',
  lg: 'h-11 rounded-[11px] px-5 text-sm gap-2',
  icon: 'h-9 w-9 rounded-[9px]',
  'icon-sm': 'h-7 w-7 rounded-lg',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    fullWidth = false,
    className,
    children,
    disabled,
    type = 'button',
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center font-medium tracking-[-0.005em] transition-[background-color,color,border-color,opacity,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent/70 active:scale-[0.985]',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});
