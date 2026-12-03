import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Show } from '../types';

interface ShowTitleLogoProps {
  show: Show;
  className?: string;
  isSmall?: boolean;
  /** When true, prefers show.centralLogoUrl and falls back to show.titleLogoUrl (used on 2:3 Recommendation & Modern Rank) */
  useCentralLogo?: boolean;
  /** Horizontal alignment inside the 2.5:1 logo box */
  align?: 'left' | 'center';
  /** Vertical alignment inside fillContainer boxes */
  verticalAlign?: 'bottom' | 'center';
  /** When true, fills parent fixed-aspect (2.5:1) container with w-full h-full object-contain */
  fillContainer?: boolean;
  /** When true, removes drop shadow and text shadow from the rendered logo */
  noShadow?: boolean;
  /** Optional text sizing preset when rendering the stylized typographic fallback */
  fallbackSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Optional callback fired when a custom PNG title logo finishes loading */
  onImageLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
}

interface TitleLogoOrTextProps {
  logoUrl?: string | null;
  title: string;
  subtext?: string;
  className?: string;
  imgClassName?: string;
  textClassName?: string;
  align?: 'left' | 'center';
  verticalAlign?: 'bottom' | 'center';
  fillContainer?: boolean;
  noShadow?: boolean;
  isSmall?: boolean;
  fallbackSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  onImageLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
}

const getStaticFallbackSizeClasses = (
  size: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | undefined,
  isSmall: boolean,
  hasCustomMaxHeight: boolean
): string => {
  if (size === 'xs' || isSmall) return 'text-sm sm:text-base leading-[1.08]';
  if (size === 'sm') return 'text-base sm:text-lg md:text-xl leading-[1.06]';
  if (size === 'md') return 'text-xl sm:text-2xl md:text-3xl leading-[1.04]';
  if (size === 'lg') return 'text-2xl sm:text-3xl md:text-4xl lg:text-[42px] leading-[1.02]';
  if (size === 'xl') return 'text-3xl sm:text-4xl md:text-5xl lg:text-[54px] leading-[1.0]';
  if (hasCustomMaxHeight) return 'text-lg sm:text-xl md:text-2xl leading-[1.05]';
  return 'text-2xl sm:text-3xl md:text-4xl leading-[1.02]';
};

interface AutoFitTitleProps {
  title: string;
  align: 'left' | 'center';
  verticalAlign: 'bottom' | 'center';
  fillContainer: boolean;
  noShadow: boolean;
  isSmall: boolean;
  fallbackSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  hasCustomMaxHeight: boolean;
  className: string;
  textClassName?: string;
}

const AutoFitTitleFallback: React.FC<AutoFitTitleProps> = ({
  title,
  align,
  verticalAlign,
  fillContainer,
  noShadow,
  isSmall,
  fallbackSize,
  hasCustomMaxHeight,
  className,
  textClassName
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [fittedFontPx, setFittedFontPx] = useState<number | null>(null);
  const [measuredSmallFrame, setMeasuredSmallFrame] = useState<boolean>(
    isSmall || fallbackSize === 'xs' || fallbackSize === 'sm'
  );
  const [needsClamp, setNeedsClamp] = useState<boolean>(false);

  const cleanTitle = (title || '').trim();
  const isSingleWord = cleanTitle.length > 0 && !/\s/.test(cleanTitle);

  useLayoutEffect(() => {
    if (!fillContainer) {
      setFittedFontPx(null);
      setMeasuredSmallFrame(isSmall || fallbackSize === 'xs' || fallbackSize === 'sm');
      setNeedsClamp(false);
      return;
    }

    const container = containerRef.current;
    const textEl = textRef.current;
    if (!container || !textEl || !cleanTitle) return;

    const LINE_HEIGHT = 1.06;

    const computeFit = () => {
      const rect = container.getBoundingClientRect();
      const maxW = Math.floor(rect.width) - 2;
      const maxH = Math.floor(rect.height) - 2;
      if (maxW < 16 || maxH < 12) return;

      const smallFrame =
        isSmall ||
        fallbackSize === 'xs' ||
        fallbackSize === 'sm' ||
        maxH <= 50;
      setMeasuredSmallFrame(smallFrame);

      // Apply exact measurement styling before binary search
      textEl.style.fontWeight = smallFrame ? '400' : '600';
      textEl.style.lineHeight = String(LINE_HEIGHT);
      textEl.style.display = 'block';
      textEl.style.webkitLineClamp = 'unset';
      textEl.style.overflow = 'visible';
      textEl.style.whiteSpace = isSingleWord ? 'nowrap' : 'normal';
      textEl.style.wordBreak = 'normal';
      textEl.style.overflowWrap = 'normal';
      textEl.style.width = isSingleWord ? 'auto' : '100%';

      const minPx = 9;
      // Allow short/small titles to scale up generously to fill the height of the title frame
      const maxPx = Math.min(76, Math.max(minPx, Math.floor(maxH * 0.88)));

      let lo = minPx;
      let hi = maxPx;
      let best = minPx;

      const fitsAt = (px: number): boolean => {
        textEl.style.fontSize = `${px}px`;
        const sw = textEl.scrollWidth;
        const sh = textEl.scrollHeight;
        // Must never overflow container width (prevents any word breaking into letters)
        if (sw > maxW + 0.5) return false;
        // Must stay inside container height
        if (sh > maxH + 0.5) return false;
        // Max 1 line for single-word titles, max 2 lines for multi-word titles
        const maxLines = isSingleWord ? 1 : 2;
        const allowedHeight = px * LINE_HEIGHT * (maxLines + 0.35);
        if (sh > allowedHeight) return false;
        return true;
      };

      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (fitsAt(mid)) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      // Check if even at minimum font size a very long multi-word title exceeds 2 lines
      textEl.style.fontSize = `${best}px`;
      const overflowed =
        !isSingleWord &&
        (textEl.scrollHeight > maxH + 1 ||
          textEl.scrollHeight > best * LINE_HEIGHT * 2.35);

      setFittedFontPx(best);
      setNeedsClamp(overflowed);
    };

    computeFit();

    const ro = new ResizeObserver(() => {
      computeFit();
    });
    ro.observe(container);

    // Re-run once web fonts finish loading so measurements use the final font metrics
    let cancelled = false;
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      (document as any).fonts.ready.then(() => {
        if (!cancelled) computeFit();
      });
    }

    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [fillContainer, cleanTitle, isSingleWord, isSmall, fallbackSize]);

  const alignContainerClasses =
    align === 'center' ? 'items-center text-center' : 'items-start text-left';
  const verticalContainerClasses =
    verticalAlign === 'center' ? 'justify-center' : 'justify-end';

  const weightClass = measuredSmallFrame ? 'font-normal' : 'font-semibold';
  const staticSizeClasses = getStaticFallbackSizeClasses(
    fallbackSize,
    isSmall,
    hasCustomMaxHeight
  );

  return (
    <div
      ref={containerRef}
      className={`flex flex-col ${alignContainerClasses} ${verticalContainerClasses} ${
        fillContainer ? 'absolute inset-0 w-full h-full overflow-hidden px-0.5 py-0.5' : 'max-w-full overflow-hidden'
      } select-none origin-bottom-left ${className}`}
    >
      <span
        ref={textRef}
        className={
          textClassName ||
          `font-display ${weightClass} tracking-[-0.02em] bg-gradient-to-b from-white via-[#f7f7f8] to-[#c9c9d0] bg-clip-text text-transparent ${
            fillContainer ? '' : `${staticSizeClasses} line-clamp-2`
          }`
        }
        style={{
          fontSize: fillContainer && fittedFontPx ? `${fittedFontPx}px` : undefined,
          lineHeight: fillContainer ? 1.06 : undefined,
          wordBreak: 'normal',
          overflowWrap: 'normal',
          hyphens: 'none',
          WebkitHyphens: 'none',
          whiteSpace: isSingleWord ? 'nowrap' : 'normal',
          textWrap: isSingleWord ? undefined : ('balance' as any),
          width: fillContainer && !isSingleWord ? '100%' : undefined,
          maxWidth: '100%',
          ...(needsClamp
            ? {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
                overflow: 'hidden'
              }
            : {}),
          filter: noShadow ? 'none' : 'drop-shadow(0 3px 12px rgba(0,0,0,0.85))'
        }}
      >
        {cleanTitle}
      </span>
    </div>
  );
};

export const TitleLogoOrText: React.FC<TitleLogoOrTextProps> = ({
  logoUrl,
  title,
  className = '',
  imgClassName,
  textClassName,
  align = 'left',
  verticalAlign = 'bottom',
  fillContainer = false,
  noShadow = false,
  isSmall = false,
  fallbackSize,
  onImageLoad
}) => {
  const cleanLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : '';
  const [imgFailed, setImgFailed] = useState<boolean>(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [cleanLogoUrl]);

  useEffect(() => {
    if (!cleanLogoUrl) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth === 0) {
      setImgFailed(true);
    }
  }, [cleanLogoUrl]);

  const hasCustomMaxHeight = className.includes('max-h-') || className.includes('h-');
  const hasCustomMaxWidth = className.includes('max-w-') || className.includes('w-');
  const shadowClass = noShadow ? '' : 'drop-shadow-[0_6px_22px_rgba(0,0,0,0.88)]';

  const objectPositionClass =
    verticalAlign === 'center'
      ? align === 'center'
        ? 'object-center'
        : 'object-left'
      : align === 'center'
      ? 'object-bottom'
      : 'object-bottom-left';

  if (cleanLogoUrl && !imgFailed) {
    if (imgClassName) {
      return (
        <img
          ref={imgRef}
          src={cleanLogoUrl}
          alt={title}
          loading="eager"
          decoding="async"
          {...({ fetchPriority: 'high' } as any)}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth === 0) {
              setImgFailed(true);
              return;
            }
            onImageLoad?.(e);
          }}
          onError={() => setImgFailed(true)}
          className={imgClassName}
        />
      );
    }

    if (fillContainer) {
      return (
        <img
          ref={imgRef}
          src={cleanLogoUrl}
          alt={title}
          loading="eager"
          decoding="async"
          {...({ fetchPriority: 'high' } as any)}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth === 0) {
              setImgFailed(true);
              return;
            }
            onImageLoad?.(e);
          }}
          onError={() => setImgFailed(true)}
          className={`absolute inset-0 block w-full h-full max-w-full max-h-full object-contain ${objectPositionClass} select-none ${shadowClass} ${className}`}
        />
      );
    }

    const defaultSizes = `${
      hasCustomMaxHeight ? '' : 'max-h-20 sm:max-h-24 md:max-h-28 lg:max-h-32 xl:max-h-36'
    } ${
      hasCustomMaxWidth ? '' : 'max-w-[260px] sm:max-w-[320px] md:max-w-[380px] xl:max-w-[420px]'
    }`;

    return (
      <img
        ref={imgRef}
        src={cleanLogoUrl}
        alt={title}
        loading="eager"
        decoding="async"
        {...({ fetchPriority: 'high' } as any)}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) {
            setImgFailed(true);
            return;
          }
          onImageLoad?.(e);
        }}
        onError={() => setImgFailed(true)}
        className={`block ${defaultSizes} object-contain ${objectPositionClass} select-none ${shadowClass} origin-bottom-left ${className}`}
      />
    );
  }

  return (
    <AutoFitTitleFallback
      title={title}
      align={align}
      verticalAlign={verticalAlign}
      fillContainer={fillContainer}
      noShadow={noShadow}
      isSmall={isSmall}
      fallbackSize={fallbackSize}
      hasCustomMaxHeight={hasCustomMaxHeight}
      className={className}
      textClassName={textClassName}
    />
  );
};

export const ShowTitleLogo: React.FC<ShowTitleLogoProps> = ({
  show,
  className = '',
  isSmall = false,
  useCentralLogo = false,
  align = 'left',
  verticalAlign = 'bottom',
  fillContainer = false,
  noShadow = false,
  fallbackSize,
  onImageLoad
}) => {
  const resolvedLogoUrl = useCentralLogo
    ? show.centralLogoUrl || show.titleLogoUrl
    : show.titleLogoUrl;

  return (
    <TitleLogoOrText
      logoUrl={resolvedLogoUrl}
      title={show.title}
      className={className}
      isSmall={isSmall}
      align={align}
      verticalAlign={verticalAlign}
      fillContainer={fillContainer}
      noShadow={noShadow}
      fallbackSize={fallbackSize}
      onImageLoad={onImageLoad}
    />
  );
};
