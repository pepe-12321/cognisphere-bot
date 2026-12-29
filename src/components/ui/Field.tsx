import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/utils';

const CONTROL_BASE =
  'w-full rounded-[11px] border border-line-strong bg-[#1c1c1c] text-[14px] text-ink shadow-[0_1px_0_rgba(255,255,255,0.02)_inset] transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-ink-4 hover:border-[#423d34] focus:border-accent/55 focus:bg-[#202020] focus:outline-none focus:ring-[3px] focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-50';

interface FieldShellProps {
  id: string;
  label?: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

function FieldShell({ id, label, hint, error, optional, children, className }: FieldShellProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label ? (
        <div className="flex items-baseline justify-between gap-3">
          <label
            htmlFor={id}
            className="text-[12.5px] font-medium tracking-[-0.005em] text-ink-2"
          >
            {label}
            {optional ? <span className="ml-1.5 font-normal text-ink-4">Opcional</span> : null}
          </label>
          {hint ? <span className="text-[11.5px] tabular-nums text-ink-4">{hint}</span> : null}
        </div>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] leading-relaxed text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  leadingIcon?: ReactNode;
  trailingSlot?: ReactNode;
  fieldClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    hint,
    error,
    optional,
    leadingIcon,
    trailingSlot,
    className,
    fieldClassName,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <FieldShell
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      className={fieldClassName}
    >
      <div className="relative">
        {leadingIcon ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4">
            {leadingIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={cn(
            CONTROL_BASE,
            'h-11 px-3.5',
            leadingIcon && 'pl-10',
            trailingSlot && 'pr-11',
            error && 'border-danger/50 focus:border-danger/70 focus:ring-danger/10',
            className,
          )}
          {...props}
        />
        {trailingSlot ? (
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
            {trailingSlot}
          </div>
        ) : null}
      </div>
    </FieldShell>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  fieldClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { id, label, hint, error, optional, className, fieldClassName, ...props },
  ref,
) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  return (
    <FieldShell
      id={textareaId}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      className={fieldClassName}
    >
      <textarea
        ref={ref}
        id={textareaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${textareaId}-error` : undefined}
        className={cn(
          CONTROL_BASE,
          'min-h-[96px] resize-y px-3.5 py-3 leading-relaxed',
          error && 'border-danger/50 focus:border-danger/70 focus:ring-danger/10',
          className,
        )}
        {...props}
      />
    </FieldShell>
  );
});
