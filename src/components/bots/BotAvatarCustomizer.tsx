import { Dices } from 'lucide-react';
import { cn } from '../../lib/utils';
import { BotAvatar } from './BotAvatar';
import {
  BOT_COLOR_PALETTE,
  BOT_EYE_STYLES,
  BOT_SHAPE_LABELS,
  BOT_SHAPES,
  encodeCustomBotAvatar,
  getBotAvatarVariant,
  pickRandomBotAvatar,
  resolveBotColor,
  type BotEyeStyle,
  type BotShape,
} from './botAvatarVariants';

export interface BotAvatarConfig {
  shape: BotShape;
  color: string;
  eyeStyle: BotEyeStyle;
}

export function avatarConfigFromId(id?: string | null): BotAvatarConfig {
  const variant = getBotAvatarVariant(id);
  return { shape: variant.shape, color: variant.color, eyeStyle: variant.eyeStyle ?? 'oval' };
}

export function customAvatarIdFromConfig(config: BotAvatarConfig): string {
  return encodeCustomBotAvatar(config.shape, config.color, config.eyeStyle);
}

interface BotAvatarCustomizerProps {
  value: BotAvatarConfig;
  onChange: (next: BotAvatarConfig) => void;
  className?: string;
}

/**
 * Personalizador visual de mascotas: forma (15), color libre + paleta y ojos.
 * Se usa en el editor de agentes y en Ajustes.
 */
export function BotAvatarCustomizer({ value, onChange, className }: BotAvatarCustomizerProps) {
  const currentColor = resolveBotColor(value.color);

  return (
    <div className={cn('space-y-4 rounded-xl border border-line bg-panel/40 p-3.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-[12px] font-medium text-ink-2">Personalizar mascota</span>
          <span className="mt-0.5 block font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4">
            Forma · color · ojos
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            const random = pickRandomBotAvatar();
            onChange({
              shape: random.shape,
              color: random.color,
              eyeStyle: random.eyeStyle ?? 'oval',
            });
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
        >
          <Dices className="h-3 w-3" />
          Aleatoria
        </button>
      </div>

      <div>
        <span className="mb-1.5 block text-[10.5px] font-medium uppercase tracking-[0.12em] text-ink-4">
          Forma
        </span>
        <div
          role="radiogroup"
          aria-label="Forma de la mascota"
          className="grid grid-cols-5 gap-1.5 sm:grid-cols-8"
        >
          {BOT_SHAPES.map((shape) => {
            const selected = value.shape === shape;
            const label = BOT_SHAPE_LABELS[shape];
            return (
              <button
                key={shape}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`Forma ${label}`}
                title={label}
                onClick={() => onChange({ ...value, shape })}
                className={cn(
                  'flex h-9 items-center justify-center rounded-lg border transition-all duration-150',
                  selected
                    ? 'border-accent/60 bg-accent-soft/60'
                    : 'border-line bg-canvas hover:border-line-strong hover:bg-hover',
                )}
              >
                <BotAvatar
                  shape={shape}
                  color={currentColor}
                  eyeStyle={value.eyeStyle}
                  size={26}
                  animated={false}
                  lookAtCursor={false}
                />
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <span className="mb-1.5 block text-[10.5px] font-medium uppercase tracking-[0.12em] text-ink-4">
            Color
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {BOT_COLOR_PALETTE.map((color) => {
              const selected = currentColor.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => onChange({ ...value, color })}
                  aria-label={`Color ${color}`}
                  aria-pressed={selected}
                  title={color}
                  style={{ backgroundColor: color }}
                  className={cn(
                    'h-6 w-6 rounded-full border transition-transform duration-150 hover:scale-110',
                    selected
                      ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(242,238,229,0.18)]'
                      : 'border-black/20',
                  )}
                />
              );
            })}
            <label
              className="relative inline-flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-line-strong bg-[#1c1c1c] text-[9px] font-semibold text-ink-3 transition-transform duration-150 hover:scale-110"
              title="Color personalizado"
            >
              <span aria-hidden="true">+</span>
              <input
                type="color"
                value={currentColor}
                onChange={(event) => onChange({ ...value, color: event.target.value })}
                aria-label="Color personalizado"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[10.5px] font-medium uppercase tracking-[0.12em] text-ink-4">
            Ojos
          </span>
          <div
            role="radiogroup"
            aria-label="Estilo de ojos de la mascota"
            className="grid grid-cols-3 gap-1.5"
          >
            {BOT_EYE_STYLES.map((style) => {
              const selected = value.eyeStyle === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange({ ...value, eyeStyle: style.id })}
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-[10.5px] font-medium transition-all duration-150',
                    selected
                      ? 'border-accent/60 bg-accent-soft/60 text-ink'
                      : 'border-line bg-canvas text-ink-3 hover:border-line-strong hover:text-ink-2',
                  )}
                >
                  {style.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
