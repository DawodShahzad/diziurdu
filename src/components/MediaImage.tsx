import React, { useEffect, useRef, useState } from 'react';

interface MediaImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallbackSrcs?: (string | undefined | null)[];
  fallbackTitle: string;
  fallbackClassName?: string;
  fallbackTextClassName?: string;
  hideFallback?: boolean;
  imageRef?: React.RefObject<HTMLImageElement | null>;
  deferLoad?: boolean;
  skeletonClassName?: string;
  skeletonDelayMs?: number;
}

const loadedImageUrlCache = new Set<string>();
const failedImageUrlCache = new Set<string>();

export const MediaImage: React.FC<MediaImageProps> = ({
  src,
  fallbackSrcs,
  fallbackTitle,
  alt,
  className = 'w-full h-full object-cover',
  fallbackClassName,
  fallbackTextClassName,
  hideFallback = false,
  imageRef,
  deferLoad = false,
  skeletonClassName,
  skeletonDelayMs,
  referrerPolicy = 'no-referrer',
  onError,
  onLoad,
  style,
  ...rest
}) => {
  const candidates = React.useMemo(() => {
    const raw = [src, ...(fallbackSrcs || [])];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of raw) {
      const clean = typeof item === 'string' ? item.trim() : '';
      if (clean && !seen.has(clean) && !failedImageUrlCache.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    }
    return list;
  }, [src, fallbackSrcs]);

  const candidatesKey = candidates.join('|');
  const [candidateIdx, setCandidateIdx] = useState<number>(0);
  const cleanSrc = candidates[candidateIdx] || '';
  const alreadyCached = Boolean(cleanSrc && loadedImageUrlCache.has(cleanSrc));
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(alreadyCached);
  const internalRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setCandidateIdx(0);
    setHasError(false);
    const first = candidates[0] || '';
    setIsLoaded(Boolean(first && loadedImageUrlCache.has(first)));
  }, [candidatesKey, deferLoad]);

  const advanceOrFail = (failedUrl: string, event?: React.SyntheticEvent<HTMLImageElement>) => {
    if (failedUrl) failedImageUrlCache.add(failedUrl);
    if (candidateIdx + 1 < candidates.length) {
      const nextUrl = candidates[candidateIdx + 1];
      setCandidateIdx((idx) => idx + 1);
      setIsLoaded(Boolean(nextUrl && loadedImageUrlCache.has(nextUrl)));
      setHasError(false);
    } else {
      setHasError(true);
      if (event) onError?.(event);
    }
  };

  useEffect(() => {
    if (deferLoad || !cleanSrc) return;
    const el = internalRef.current;
    if (el && el.complete) {
      if (el.naturalWidth === 0) {
        advanceOrFail(cleanSrc);
      } else {
        loadedImageUrlCache.add(cleanSrc);
        setIsLoaded(true);
      }
    }
  }, [cleanSrc, deferLoad]);

  const showFallback = !cleanSrc || hasError;

  if (deferLoad && !alreadyCached) {
    return (
      <div
        className={
          skeletonClassName ||
          'w-full h-full skeleton-wave rounded-[inherit]'
        }
        style={{
          ...style,
          animationDelay: skeletonDelayMs ? `${skeletonDelayMs}ms` : undefined
        }}
      />
    );
  }

  if (showFallback) {
    if (hideFallback) {
      return null;
    }

    const baseFallback =
      fallbackClassName ||
      `${className.includes('absolute') ? 'absolute inset-0 ' : ''}w-full h-full bg-[#181818] flex items-center justify-center p-3 text-center select-none`;

    return (
      <div className={baseFallback} style={style}>
        <span
          className={
            fallbackTextClassName ||
            'text-white/95 font-semibold text-xs sm:text-sm md:text-base leading-snug line-clamp-3 break-words font-sans drop-shadow-sm'
          }
        >
          {fallbackTitle}
        </span>
      </div>
    );
  }

  const revealImage = (img: HTMLImageElement, event: React.SyntheticEvent<HTMLImageElement>) => {
    if (img.naturalWidth === 0) {
      advanceOrFail(cleanSrc, event);
      return;
    }
    const markReady = () => {
      if (cleanSrc) loadedImageUrlCache.add(cleanSrc);
      setIsLoaded(true);
    };
    if (loadedImageUrlCache.has(cleanSrc)) {
      setIsLoaded(true);
    } else if (typeof img.decode === 'function') {
      img
        .decode()
        .then(markReady)
        .catch(markReady);
    } else {
      markReady();
    }
    onLoad?.(event);
  };

  return (
    <>
      {!isLoaded && (
        <div
          className={
            skeletonClassName ||
            'absolute inset-0 w-full h-full skeleton-wave pointer-events-none'
          }
          style={{
            animationDelay: skeletonDelayMs ? `${skeletonDelayMs}ms` : undefined
          }}
        />
      )}
      <img
        ref={(node) => {
          (internalRef as React.MutableRefObject<HTMLImageElement | null>).current = node;
          if (imageRef) {
            (imageRef as React.MutableRefObject<HTMLImageElement | null>).current = node;
          }
        }}
        src={cleanSrc}
        alt={alt ?? fallbackTitle}
        referrerPolicy={referrerPolicy}
        decoding="async"
        className={className}
        style={{
          ...style,
          opacity: isLoaded ? (style?.opacity ?? 1) : 0,
          transition: style?.transition ? `${style.transition}, opacity 200ms ease-out` : 'opacity 200ms ease-out'
        }}
        onLoad={(e) => revealImage(e.currentTarget, e)}
        onError={(e) => advanceOrFail(cleanSrc, e)}
        {...rest}
      />
    </>
  );
};
