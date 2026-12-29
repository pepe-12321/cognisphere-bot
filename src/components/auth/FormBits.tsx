import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AlertCircle, Check, Eye, EyeOff, Minus } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '../../lib/constants';
import { cn } from '../../lib/utils';
import { Input, type InputProps } from '../ui/Field';

export function AuthHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
}) {
  return (
    <div className="mb-7">
      {eyebrow ? (
        <p className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.18em] text-accent">
          {eyebrow}
        </p>
      ) : null}
      <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.028em] text-ink sm:text-[30px]">
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink-3 text-pretty">{subtitle}</p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-[#4d2b25] bg-danger-soft/80 px-3.5 py-3 text-[12.5px] leading-relaxed text-danger-strong"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <p>{message}</p>
    </div>
  );
}

type PasswordInputProps = Omit<InputProps, 'type' | 'trailingSlot'> &
  Pick<InputHTMLAttributes<HTMLInputElement>, 'autoComplete'>;

export function PasswordInput(props: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      {...props}
      type={visible ? 'text' : 'password'}
      trailingSlot={
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      }
    />
  );
}

export function PasswordRequirements({ password }: { password: string }) {
  const checks = [
    { ok: password.length >= PASSWORD_MIN_LENGTH, label: `Al menos ${PASSWORD_MIN_LENGTH} caracteres` },
    { ok: /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(password) && /\d/.test(password), label: 'Letras y números' },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5" aria-label="Requisitos de contraseña">
      {checks.map((item) => (
        <li
          key={item.label}
          className={cn(
            'flex items-center gap-1.5 text-[11.5px] transition-colors',
            item.ok ? 'text-positive' : 'text-ink-4',
          )}
        >
          {item.ok ? (
            <Check className="h-3 w-3" strokeWidth={2.4} />
          ) : (
            <Minus className="h-3 w-3" />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function SuccessPanel({
  icon,
  eyebrow,
  title,
  children,
  action,
  secondaryAction,
}: {
  icon: ReactNode;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  return (
    <div className="animate-rise-in">
      <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-[13px] border border-line-strong bg-panel text-accent">
        {icon}
      </div>
      {eyebrow ? (
        <p className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.18em] text-accent">
          {eyebrow}
        </p>
      ) : null}
      <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.028em] text-ink sm:text-[30px]">
        {title}
      </h1>
      <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-ink-3 text-pretty">
        {children}
      </div>
      {action ? <div className="mt-7 space-y-2.5">{action}</div> : null}
      {secondaryAction ? <div className="mt-4">{secondaryAction}</div> : null}
    </div>
  );
}
