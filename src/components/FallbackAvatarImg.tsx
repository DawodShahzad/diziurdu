import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_TRANSPARENT_AVATAR_URL,
  useResolvedDefaultAvatarUrl,
} from '../utils/profiles';

export interface FallbackAvatarImgProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  isLoggedIn?: boolean;
  fallbackOverride?: string;
  /** Extra classes applied ONLY when rendering `/default-avatar.png` (built-in hollow outline default) */
  builtInDefaultClassName?: string;
  /** Extra classes applied ONLY when rendering a custom link or user avatar */
  customAvatarClassName?: string;
  /** Optional callback notifying parent whether `/default-avatar.png` is currently active */
  onIsBuiltInDefaultChange?: (isBuiltIn: boolean) => void;
}

/**
 * Renders user avatar when signed in & valid; falls back to the Admin-configured
 * default/fallback avatar (current transparent PNG or custom URL) when signed out,
 * missing, or failed to load (including Profile PIN screen & navbars), with a final
 * safety fallback to `/default-avatar.png` if a custom URL fails to load.
 */
export const FallbackAvatarImg: React.FC<FallbackAvatarImgProps> = ({
  src,
  isLoggedIn = true,
  fallbackOverride,
  builtInDefaultClassName,
  customAvatarClassName,
  onIsBuiltInDefaultChange,
  alt = 'Profile',
  referrerPolicy = 'no-referrer',
  onError,
  className = '',
  ...imgProps
}) => {
  const adminDefaultAvatar = useResolvedDefaultAvatarUrl();
  const configuredFallback = (fallbackOverride || '').trim() || adminDefaultAvatar;
  const cleanSrc = typeof src === 'string' ? src.trim() : '';
  const primarySrc = isLoggedIn && cleanSrc ? cleanSrc : configuredFallback;

  const [primaryFailed, setPrimaryFailed] = useState<boolean>(false);
  const [fallbackFailed, setFallbackFailed] = useState<boolean>(false);

  useEffect(() => {
    setPrimaryFailed(false);
  }, [primarySrc]);

  useEffect(() => {
    setFallbackFailed(false);
  }, [configuredFallback]);

  const activeSrc = !primaryFailed
    ? primarySrc
    : !fallbackFailed
    ? configuredFallback
    : DEFAULT_TRANSPARENT_AVATAR_URL;

  const isBuiltInDefault = activeSrc === DEFAULT_TRANSPARENT_AVATAR_URL;

  const builtInCallbackRef = useRef(onIsBuiltInDefaultChange);
  builtInCallbackRef.current = onIsBuiltInDefaultChange;

  useEffect(() => {
    builtInCallbackRef.current?.(isBuiltInDefault);
  }, [isBuiltInDefault]);

  const resolvedClassName = [
    className,
    isBuiltInDefault ? builtInDefaultClassName || '' : customAvatarClassName || '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <img
      {...imgProps}
      className={resolvedClassName}
      src={activeSrc}
      alt={alt}
      referrerPolicy={referrerPolicy}
      onError={(e) => {
        if (!primaryFailed && primarySrc !== configuredFallback) {
          setPrimaryFailed(true);
        } else if (activeSrc !== DEFAULT_TRANSPARENT_AVATAR_URL) {
          setPrimaryFailed(true);
          setFallbackFailed(true);
        }
        onError?.(e);
      }}
    />
  );
};
