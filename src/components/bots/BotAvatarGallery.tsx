import { cn } from '../../lib/utils';
import { BotAvatar } from './BotAvatar';
import {
  BOT_AVATAR_VARIANTS,
  type BotAvatarVariant,
} from './botAvatarVariants';

interface BotAvatarGalleryProps {
  selectedId?: string | null;
  onSelect?: (variant: BotAvatarVariant) => void;
  size?: number;
  className?: string;
}

/**
 * Preview en grid de todas las variantes de mascotas.
 * Si se pasa `onSelect`, cada tarjeta se puede pulsar para asignar la variante.
 */
export function BotAvatarGallery({
  selectedId,
  onSelect,
  size = 44,
  className,
}: BotAvatarGalleryProps) {
  return (
    <div className={cn('grid grid-cols-3 gap-2 sm:grid-cols-5', className)}>
      {BOT_AVATAR_VARIANTS.map((variant) => {
        const selected = selectedId === variant.id;
        const content = (
          <>
            <BotAvatar variant={variant.id} size={size} animated={false} />
            <span className="block w-full truncate text-center text-[10.5px] font-medium text-ink-3">
              {variant.name}
            </span>
          </>
        );
        const baseClass = cn(
          'group flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 transition-[background-color,border-color,transform] duration-150',
          selected
            ? 'border-accent/60 bg-accent-soft/60'
            : 'border-line bg-panel/50',
        );

        if (!onSelect) {
          return (
            <div key={variant.id} className={baseClass} title={`${variant.name} · ${variant.shape}`}>
              {content}
            </div>
          );
        }

        return (
          <button
            key={variant.id}
            type="button"
            onClick={() => onSelect(variant)}
            aria-pressed={selected}
            aria-label={`Elegir avatar ${variant.name}`}
            title={`${variant.name} · ${variant.shape}`}
            className={cn(
              baseClass,
              'cursor-pointer hover:border-line-strong hover:bg-hover active:scale-[0.98]',
            )}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
