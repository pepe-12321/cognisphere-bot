import { describe, expect, it } from 'vitest';
import {
  BOT_AVATAR_VARIANTS,
  BOT_EYE_STYLES,
  BOT_SHAPES,
  encodeCustomBotAvatar,
  getBotAvatarVariant,
  isBotAvatarVariantId,
  parseCustomBotAvatar,
  pickBotAvatarForSeed,
  pickRandomBotAvatar,
  pickUnusedBotAvatar,
  resolveBotColor,
} from './botAvatarVariants';

describe('BotAvatar · variantes', () => {
  it('incluye la colección de referencia (16 estilos) y al menos 40 variantes', () => {
    for (const id of [
      'carbon-circle',
      'coral-asymmetric',
      'azul-cloud',
      'mandarina-flower',
      'naranja-hex',
      'topo-square',
      'menta-pill',
      'pizarra-drop',
      'uva-star',
      'azul-fish',
      'fuego-flower',
      'fucsia-triangle',
      'verde-hex',
      'mostaza-pentagon',
      'turquesa-wave',
      'grafito-pebble',
    ]) {
      expect(BOT_AVATAR_VARIANTS.some((variant) => variant.id === id)).toBe(true);
    }
    expect(BOT_AVATAR_VARIANTS.length).toBeGreaterThanOrEqual(41);
  });

  it('incluye al menos 15 combinaciones únicas de forma + color', () => {
    expect(BOT_AVATAR_VARIANTS.length).toBeGreaterThanOrEqual(15);
    const ids = new Set(BOT_AVATAR_VARIANTS.map((variant) => variant.id));
    expect(ids.size).toBe(BOT_AVATAR_VARIANTS.length);
    const combinations = new Set(
      BOT_AVATAR_VARIANTS.map((variant) => `${variant.shape}:${variant.color}`),
    );
    expect(combinations.size).toBe(BOT_AVATAR_VARIANTS.length);
    expect(BOT_SHAPES.length).toBeGreaterThanOrEqual(10);
    for (const variant of BOT_AVATAR_VARIANTS) {
      expect(variant.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(BOT_SHAPES).toContain(variant.shape);
    }
  });

  it('resuelve colores por nombre, hex o fallback', () => {
    expect(resolveBotColor('azul')).toBe('#3b82f6');
    expect(resolveBotColor('NARANJA')).toBe('#f97316');
    expect(resolveBotColor('#abc')).toBe('#abc');
    expect(resolveBotColor('no-existe')).toBe('#e3a36a');
    expect(resolveBotColor(undefined)).toBe('#e3a36a');
  });

  it('genera variantes aleatorias y deterministas por semilla', () => {
    expect(pickBotAvatarForSeed('agente-1')).toEqual(pickBotAvatarForSeed('agente-1'));
    expect(pickRandomBotAvatar()).toHaveProperty('shape');
    expect(getBotAvatarVariant('no-existe')).toEqual(BOT_AVATAR_VARIANTS[0]);
    expect(getBotAvatarVariant('rosa-flower').shape).toBe('flower');
  });

  it('reparte mascotas evitando las ya usadas', () => {
    const used = BOT_AVATAR_VARIANTS.slice(0, 3).map((variant) => variant.id);
    const next = pickUnusedBotAvatar(used);
    expect(used).not.toContain(next.id);
    const allUsed = BOT_AVATAR_VARIANTS.map((variant) => variant.id);
    expect(BOT_AVATAR_VARIANTS).toContainEqual(pickUnusedBotAvatar(allUsed, 'seed'));
  });

  it('codifica y parsea combinaciones personalizadas (forma, color, ojos)', () => {
    const id = encodeCustomBotAvatar('star', 'D946EF', 'round');
    const tilted = encodeCustomBotAvatar('fish', '0b8fe6', 'tilt');
    expect(parseCustomBotAvatar(tilted)?.eyeStyle).toBe('tilt');
    expect(isBotAvatarVariantId(id)).toBe(true);
    expect(parseCustomBotAvatar(id)).toMatchObject({
      shape: 'star',
      color: '#d946ef',
      eyeStyle: 'round',
      custom: true,
    });
    expect(getBotAvatarVariant(id).shape).toBe('star');
    expect(BOT_EYE_STYLES.map((style) => style.id)).toEqual(['oval', 'round', 'wide', 'tilt']);
    expect(isBotAvatarVariantId('custom:noexiste:123456:oval')).toBe(false);
    expect(isBotAvatarVariantId('otro-id')).toBe(false);
  });
});
