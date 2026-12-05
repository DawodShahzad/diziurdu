import type React from 'react';

export type SubtitleTextSize = 'Small' | 'Medium' | 'Large';
export type SubtitleFontFamily =
  | 'Block'
  | 'Typewriter'
  | 'Print'
  | 'Console'
  | 'Casual'
  | 'Cursive'
  | 'Small Caps';
export type SubtitleShadowStyle =
  | 'None'
  | 'Drop Shadow'
  | 'Raised'
  | 'Depressed'
  | 'Uniform';
export type SubtitleBoxColor =
  | 'None'
  | 'Black'
  | 'Black (Semi)'
  | 'White'
  | 'White (Semi)'
  | 'Dark Gray'
  | 'Blue'
  | 'Red';

export interface SubtitleAppearanceSettings {
  textSize: SubtitleTextSize;
  font: SubtitleFontFamily;
  fontColor: string;
  shadow: SubtitleShadowStyle;
  shadowColor: string;
  background: SubtitleBoxColor;
  window: SubtitleBoxColor;
  bottomPaddingLines: number;
}

export const MIN_SUBTITLE_BOTTOM_LINES = 0;
export const MAX_SUBTITLE_BOTTOM_LINES = 5;
export const DEFAULT_SUBTITLE_BOTTOM_LINES = 2;

export const SUBTITLE_APPEARANCE_STORAGE_KEY = 'dizi_subtitle_appearance_v1';
export const SUBTITLE_APPEARANCE_EVENT = 'dizi-subtitle-appearance-change';

export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearanceSettings = {
  textSize: 'Medium',
  font: 'Block',
  fontColor: '#FFFFFF',
  shadow: 'Drop Shadow',
  shadowColor: '#000000',
  background: 'None',
  window: 'None',
  bottomPaddingLines: DEFAULT_SUBTITLE_BOTTOM_LINES
};

export const SUBTITLE_TEXT_SIZES: SubtitleTextSize[] = ['Small', 'Medium', 'Large'];

export const SUBTITLE_FONTS: SubtitleFontFamily[] = [
  'Block',
  'Typewriter',
  'Print',
  'Console',
  'Casual',
  'Cursive',
  'Small Caps'
];

export const SUBTITLE_SHADOWS: SubtitleShadowStyle[] = [
  'None',
  'Drop Shadow',
  'Raised',
  'Depressed',
  'Uniform'
];

export const SUBTITLE_SWATCH_COLORS: { label: string; hex: string }[] = [
  { label: 'White', hex: '#FFFFFF' },
  { label: 'Black', hex: '#000000' },
  { label: 'Yellow', hex: '#FACC15' },
  { label: 'Red', hex: '#EF4444' },
  { label: 'Green', hex: '#22C55E' },
  { label: 'Blue', hex: '#3B82F6' },
  { label: 'Cyan', hex: '#06B6D4' },
  { label: 'Magenta', hex: '#EC4899' }
];

export const SUBTITLE_BOX_COLORS: {
  id: SubtitleBoxColor;
  label: string;
  cssColor: string;
  swatchColor: string;
}[] = [
  { id: 'None', label: 'None', cssColor: 'transparent', swatchColor: 'transparent' },
  { id: 'Black', label: 'Black', cssColor: 'rgba(0, 0, 0, 1)', swatchColor: '#000000' },
  { id: 'Black (Semi)', label: 'Black (Semi)', cssColor: 'rgba(0, 0, 0, 0.55)', swatchColor: 'rgba(0, 0, 0, 0.65)' },
  { id: 'White', label: 'White', cssColor: 'rgba(255, 255, 255, 1)', swatchColor: '#FFFFFF' },
  { id: 'White (Semi)', label: 'White (Semi)', cssColor: 'rgba(255, 255, 255, 0.55)', swatchColor: 'rgba(255, 255, 255, 0.65)' },
  { id: 'Dark Gray', label: 'Dark Gray', cssColor: 'rgba(38, 38, 42, 0.85)', swatchColor: '#27272a' },
  { id: 'Blue', label: 'Blue', cssColor: 'rgba(29, 78, 216, 0.85)', swatchColor: '#1d4ed8' },
  { id: 'Red', label: 'Red', cssColor: 'rgba(185, 28, 28, 0.85)', swatchColor: '#b91c1c' }
];

export function loadSubtitleAppearance(): SubtitleAppearanceSettings {
  try {
    const raw = localStorage.getItem(SUBTITLE_APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SUBTITLE_APPEARANCE };
    const parsed = JSON.parse(raw);
    return {
      textSize: SUBTITLE_TEXT_SIZES.includes(parsed?.textSize)
        ? parsed.textSize
        : DEFAULT_SUBTITLE_APPEARANCE.textSize,
      font: SUBTITLE_FONTS.includes(parsed?.font)
        ? parsed.font
        : DEFAULT_SUBTITLE_APPEARANCE.font,
      fontColor: typeof parsed?.fontColor === 'string' && parsed.fontColor.startsWith('#')
        ? parsed.fontColor
        : DEFAULT_SUBTITLE_APPEARANCE.fontColor,
      shadow: SUBTITLE_SHADOWS.includes(parsed?.shadow)
        ? parsed.shadow
        : DEFAULT_SUBTITLE_APPEARANCE.shadow,
      shadowColor: typeof parsed?.shadowColor === 'string' && parsed.shadowColor.startsWith('#')
        ? parsed.shadowColor
        : DEFAULT_SUBTITLE_APPEARANCE.shadowColor,
      background: SUBTITLE_BOX_COLORS.some((c) => c.id === parsed?.background)
        ? parsed.background
        : DEFAULT_SUBTITLE_APPEARANCE.background,
      window: SUBTITLE_BOX_COLORS.some((c) => c.id === parsed?.window)
        ? parsed.window
        : DEFAULT_SUBTITLE_APPEARANCE.window,
      bottomPaddingLines:
        typeof parsed?.bottomPaddingLines === 'number' && Number.isFinite(parsed.bottomPaddingLines)
          ? Math.max(
              MIN_SUBTITLE_BOTTOM_LINES,
              Math.min(MAX_SUBTITLE_BOTTOM_LINES, Math.round(parsed.bottomPaddingLines * 2) / 2)
            )
          : DEFAULT_SUBTITLE_BOTTOM_LINES
    };
  } catch {
    return { ...DEFAULT_SUBTITLE_APPEARANCE };
  }
}

export function saveSubtitleAppearance(settings: SubtitleAppearanceSettings): void {
  try {
    localStorage.setItem(SUBTITLE_APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(SUBTITLE_APPEARANCE_EVENT, { detail: settings }));
  } catch {}
}

export function resolveFontFamilyCss(font: SubtitleFontFamily): {
  fontFamily: string;
  fontVariant: string;
  fontWeight: number;
} {
  switch (font) {
    case 'Typewriter':
      return {
        fontFamily: '"Courier New", Courier, monospace',
        fontVariant: 'normal',
        fontWeight: 600
      };
    case 'Print':
      return {
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontVariant: 'normal',
        fontWeight: 600
      };
    case 'Console':
      return {
        fontFamily: '"Lucida Console", Monaco, ui-monospace, monospace',
        fontVariant: 'normal',
        fontWeight: 600
      };
    case 'Casual':
      return {
        fontFamily: '"Comic Sans MS", "Trebuchet MS", cursive, sans-serif',
        fontVariant: 'normal',
        fontWeight: 600
      };
    case 'Cursive':
      return {
        fontFamily: '"Brush Script MT", "Segoe Script", cursive',
        fontVariant: 'normal',
        fontWeight: 500
      };
    case 'Small Caps':
      return {
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        fontVariant: 'small-caps',
        fontWeight: 600
      };
    case 'Block':
    default:
      return {
        fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        fontVariant: 'normal',
        fontWeight: 600
      };
  }
}

export function resolveTextShadowCss(
  shadow: SubtitleShadowStyle,
  shadowColor: string
): string {
  const c = shadowColor || '#000000';
  switch (shadow) {
    case 'None':
      return 'none';
    case 'Raised':
      return `0 1px 0 ${c}, 0 2px 0 ${c}, 0 3px 4px ${c}`;
    case 'Depressed':
      return `0 -1px 0 ${c}, 0 -2px 2px ${c}`;
    case 'Uniform':
      return `-1.5px -1.5px 0 ${c}, 1.5px -1.5px 0 ${c}, -1.5px 1.5px 0 ${c}, 1.5px 1.5px 0 ${c}, 0 0 3px ${c}`;
    case 'Drop Shadow':
    default:
      return `0 2px 4px ${c}, 1px 2px 2px ${c}`;
  }
}

export function resolveBoxColorCss(boxColor: SubtitleBoxColor): string {
  return SUBTITLE_BOX_COLORS.find((c) => c.id === boxColor)?.cssColor || 'transparent';
}

export function getSubtitlePreviewStyles(settings: SubtitleAppearanceSettings): {
  windowStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
} {
  const { fontFamily, fontVariant, fontWeight } = resolveFontFamilyCss(settings.font);
  const fontSize =
    settings.textSize === 'Small'
      ? '12px'
      : settings.textSize === 'Large'
      ? '19px'
      : '15px';

  const bgCss = resolveBoxColorCss(settings.background);
  const winCss = resolveBoxColorCss(settings.window);

  return {
    windowStyle: {
      backgroundColor: winCss,
      padding: settings.window !== 'None' ? '6px 12px' : '0px',
      borderRadius: settings.window !== 'None' ? '6px' : '0px',
      display: 'inline-block',
      maxWidth: '94%'
    },
    textStyle: {
      fontFamily,
      fontVariant,
      fontWeight,
      fontSize,
      lineHeight: 1.35,
      color: settings.fontColor || '#FFFFFF',
      textShadow: resolveTextShadowCss(settings.shadow, settings.shadowColor),
      backgroundColor: bgCss,
      padding: settings.background !== 'None' ? '2px 8px' : '0 2px',
      borderRadius: settings.background !== 'None' ? '4px' : '0px',
      boxDecorationBreak: 'clone',
      WebkitBoxDecorationBreak: 'clone'
    }
  };
}

export function resolvePlayerSubtitleStyles(settings: SubtitleAppearanceSettings): {
  fontSizeCss: string;
  windowStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
} {
  const { fontFamily, fontVariant, fontWeight } = resolveFontFamilyCss(settings.font);
  const fontSizeCss =
    settings.textSize === 'Small'
      ? 'clamp(13px, 1.8vw, 18px)'
      : settings.textSize === 'Large'
      ? 'clamp(22px, 3.1vw, 34px)'
      : 'clamp(17px, 2.35vw, 25px)';

  const bgCss = resolveBoxColorCss(settings.background);
  const winCss = resolveBoxColorCss(settings.window);

  return {
    fontSizeCss,
    windowStyle: {
      backgroundColor: winCss,
      padding: settings.window !== 'None' ? '6px 14px' : '0px',
      borderRadius: settings.window !== 'None' ? '8px' : '0px',
      display: 'inline-block',
      maxWidth: '100%'
    },
    textStyle: {
      fontFamily,
      fontVariant,
      fontWeight,
      fontSize: fontSizeCss,
      lineHeight: 1.35,
      color: settings.fontColor || '#FFFFFF',
      textShadow: resolveTextShadowCss(settings.shadow, settings.shadowColor),
      backgroundColor: bgCss,
      padding: settings.background !== 'None' ? '2px 10px' : '0 3px',
      borderRadius: settings.background !== 'None' ? '4px' : '0px',
      boxDecorationBreak: 'clone',
      WebkitBoxDecorationBreak: 'clone'
    }
  };
}

export function buildVideoCueCss(
  settings: SubtitleAppearanceSettings,
  videoClassName = 'dizi-custom-player-video',
  hideNativeOverlay = false
): string {
  if (hideNativeOverlay) {
    return `
      .${videoClassName}::cue {
        color: transparent !important;
        background-color: transparent !important;
        text-shadow: none !important;
        opacity: 0 !important;
      }
    `;
  }

  const { fontFamily, fontVariant, fontWeight } = resolveFontFamilyCss(settings.font);
  const fontSize =
    settings.textSize === 'Small'
      ? 'clamp(13px, 1.8vw, 18px)'
      : settings.textSize === 'Large'
      ? 'clamp(22px, 3.1vw, 34px)'
      : 'clamp(17px, 2.35vw, 25px)';
  const textShadow = resolveTextShadowCss(settings.shadow, settings.shadowColor);
  const bgCss =
    settings.background !== 'None'
      ? resolveBoxColorCss(settings.background)
      : settings.window !== 'None'
      ? resolveBoxColorCss(settings.window)
      : 'transparent';

  return `
    .${videoClassName}::cue {
      font-family: ${fontFamily};
      font-variant: ${fontVariant};
      font-weight: ${fontWeight};
      font-size: ${fontSize};
      color: ${settings.fontColor || '#FFFFFF'};
      text-shadow: ${textShadow};
      background-color: ${bgCss};
      line-height: 1.35;
    }
  `;
}
