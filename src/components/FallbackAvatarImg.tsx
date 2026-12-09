import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SIGNED_IN_FALLBACK_AVATAR_URL,
  DEFAULT_TRANSPARENT_AVATAR_URL,
  useResolvedDefaultAvatarUrl,
  useResolvedSignedInFallbackAvatarUrl,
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
 * Renders separate Signed-Out default avatar when signed out (`!isLoggedIn`)
 * and user avatar when signed in (`isLoggedIn`), falling back to the separate
 * Signed-In fallback avatar if the profile image is missing or fails to load.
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
  const signedOutDefaultAvatar = useResolvedDefaultAvatarUrl();
  const signedInErrorFallbackAvatar = useResolvedSignedInFallbackAvatarUrl();

  const builtInTerminalFallback = isLoggedIn
    ? DEFAULT_SIGNED_IN_FALLBACK_AVATAR_URL
    : DEFAULT_TRANSPARENT_AVATAR_URL;
  const configuredFallback = isLoggedIn
    ? (fallbackOverride || '').trim() || signedInErrorFallbackAvatar
    : (fallbackOverride || '').trim() || signedOutDefaultAvatar;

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
    : builtInTerminalFallback;

  const isBuiltInDefault = !isLoggedIn && activeSrc === DEFAULT_TRANSPARENT_AVATAR_URL;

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
        } else if (activeSrc !== builtInTerminalFallback) {
          setPrimaryFailed(true);
          setFallbackFailed(true);
        }
        onError?.(e);
      }}
    />
  );
};
