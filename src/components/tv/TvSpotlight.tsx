import React, { useEffect, useRef, useState } from 'react';
import { Show } from '../../types';
import { WatchProgressItem } from '../../utils/watchProgress';
import { resolveShowPlaybackState } from '../../utils/episodeLabel';
import { attachHlsVideo } from '../../utils/hlsHelper';
import { getActiveArtwork } from '../../utils/artworkRotator';
import { ShowTitleLogo } from '../ShowTitleLogo';
import { MediaImage } from '../MediaImage';
import { TvPreviewContinuity, TvSpotlightButton } from './types';

interface TvSpotlightProps {
  show: Show;
  watchProgress?: WatchProgressItem;
  isSpotlightFocused: boolean;
  focusedButton: TvSpotlightButton;
  isNavFocused: boolean;
  isActiveView: boolean;
  isPreviewPaused: boolean;
  isGlobalMuted: boolean;
  heightPx: number;
  forceSettledByBack?: boolean;
  resumeContinuity?: TvPreviewContinuity | null;
  onClearResumeContinuity?: () => void;
  previewContinuityRef?: React.MutableRefObject<TvPreviewContinuity | null>;
  onPlay: (show: Show) => void;
  onOpenInfo: (show: Show) => void;
}

export const TvSpotlight: React.FC<TvSpotlightProps> = ({
  show,
  watchProgress,
  isSpotlightFocused,
  focusedButton,
  isNavFocused,
  isActiveView,
  isPreviewPaused,
  isGlobalMuted,
  heightPx,
  forceSettledByBack = false,
  resumeContinuity,
  onClearResumeContinuity,
  previewContinuityRef,
  onPlay,
  onOpenInfo
}) => {
  const hasMatchingSeamlessResume = Boolean(
    resumeContinuity &&
      resumeContinuity.showId === show.id &&
      resumeContinuity.isPlaying &&
      resumeContinuity.currentTime > 0.1
  );

  const [shouldLoadPreview, setShouldLoadPreview] = useState<boolean>(hasMatchingSeamlessResume);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(hasMatchingSeamlessResume);
  const [hasPreviewSettled, setHasPreviewSettled] = useState<boolean>(false);
  const [isPreviewEnded, setIsPreviewEnded] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeekRef = useRef<number | null>(
    hasMatchingSeamlessResume && resumeContinuity ? resumeContinuity.currentTime : null
  );
  const wasActiveViewRef = useRef<boolean>(isActiveView);

  const activeArtwork = getActiveArtwork(show);
  const backdropUrl =
    (show.desktopRecommendationBackdropUrl || '').trim() ||
    activeArtwork?.backdropUrl ||
    show.backdropUrl ||
    show.posterLandscapeUrl ||
    '';

  const ambientColor =
    show.desktopRecommendationBackdropAmbiance ||
    show.recommendationBackdropColor ||
    show.ambientColor ||
    '#b45309';

  const playbackState = resolveShowPlaybackState(show, watchProgress);
  const playLabel =
    playbackState.isUnavailable
      ? 'Trailer'
      : playbackState.mode === 'next_episode'
      ? 'Play Next'
      : playbackState.mode === 'resume'
      ? playbackState.fullButtonText
      : 'Play';

  // Reset preview & settle state when show changes
  useEffect(() => {
    const canSeamless = Boolean(
      resumeContinuity &&
        resumeContinuity.showId === show.id &&
        resumeContinuity.isPlaying &&
        resumeContinuity.currentTime > 0.1
    );
    setShouldLoadPreview(canSeamless);
    setIsVideoPlaying(canSeamless);
    setHasPreviewSettled(false);
    setIsPreviewEnded(false);
    setVideoError(false);
    pendingSeekRef.current = canSeamless && resumeContinuity ? resumeContinuity.currentTime : null;
    if (!canSeamless && previewContinuityRef?.current?.showId === show.id) {
      previewContinuityRef.current = null;
    }
  }, [show.id]);

  // Apply seamless resume from TvDetailOverlay without any backdrop flash
  useEffect(() => {
    if (
      resumeContinuity &&
      resumeContinuity.showId === show.id &&
      resumeContinuity.isPlaying &&
      resumeContinuity.currentTime > 0.1
    ) {
      pendingSeekRef.current = resumeContinuity.currentTime;
      setIsPreviewEnded(false);
      setVideoError(false);
      setShouldLoadPreview(true);
      setIsVideoPlaying(true);
      if (videoRef.current) {
        try {
          if (Math.abs(videoRef.current.currentTime - resumeContinuity.currentTime) > 0.35) {
            videoRef.current.currentTime = resumeContinuity.currentTime;
          }
          videoRef.current.muted = isGlobalMuted;
          videoRef.current.play().catch(() => {});
        } catch {}
      }
      onClearResumeContinuity?.();
    }
  }, [resumeContinuity, show.id, isGlobalMuted, onClearResumeContinuity]);

  // Replay spotlight preview fresh whenever user navigates away and returns to Spotlight
  useEffect(() => {
    if (isActiveView && !wasActiveViewRef.current) {
      setIsPreviewEnded(false);
      setHasPreviewSettled(false);
      setShouldLoadPreview(false);
      setVideoError(false);
    }
    wasActiveViewRef.current = isActiveView;
  }, [isActiveView]);

  // Pause and show hero backdrop image whenever Top Nav is focused or Spotlight is inactive
  const canPlayPreview = Boolean(
    isActiveView &&
      !isNavFocused &&
      !isPreviewPaused &&
      !isPreviewEnded &&
      show.trailerUrl &&
      !videoError
  );

  useEffect(() => {
    if (!canPlayPreview) {
      setIsVideoPlaying(false);
      setHasPreviewSettled(false);
      if (videoRef.current && !videoRef.current.paused) {
        try {
          videoRef.current.pause();
        } catch {}
      }
      return;
    }

    if (shouldLoadPreview) {
      if (videoRef.current && videoRef.current.paused) {
        videoRef.current.muted = isGlobalMuted;
        videoRef.current.play().catch(() => {});
      }
      return;
    }

    const timer = window.setTimeout(() => {
      setShouldLoadPreview(true);
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [canPlayPreview, shouldLoadPreview, show.id, isGlobalMuted]);

  // After 4 seconds of active preview playback, fade synopsis & settle logo/info down with 15% logo shrink
  useEffect(() => {
    if (!isVideoPlaying || !canPlayPreview) {
      setHasPreviewSettled(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setHasPreviewSettled(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [isVideoPlaying, canPlayPreview, show.id]);

  // Attach HLS/MP4 stream when loaded
  useEffect(() => {
    if (!shouldLoadPreview || !show.trailerUrl || isPreviewEnded) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const cleanup = attachHlsVideo(videoEl, show.trailerUrl, {
      autoPlay: canPlayPreview,
      muted: isGlobalMuted,
      onError: () => {
        setVideoError(true);
        setIsVideoPlaying(false);
      }
    });

    return () => {
      cleanup?.();
    };
  }, [shouldLoadPreview, show.id, show.trailerUrl, isPreviewEnded]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isGlobalMuted;
    }
  }, [isGlobalMuted]);

  const isSeries = show.type === 'series';
  const runtimeOrSeasons = isSeries
    ? `${show.seasons?.length || 1} ${(show.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
    : show.durationOrSeasons || 'Movie';

  const metaParts = [
    show.genres?.slice(0, 2).join(' · '),
    show.releaseYear,
    runtimeOrSeasons,
    show.maturityRating
  ].filter(Boolean);

  const hasSynopsis = Boolean(show.synopsis || show.shortDescription);
  const isSettled = hasPreviewSettled || forceSettledByBack;

  return (
    <div className="relative w-full pt-[66px] px-[52px] pb-4 overflow-visible select-none">
      {/* Soft wide ambient glow flowing smoothly behind transparent top navbar */}
      <div className="absolute -top-24 inset-x-0 -bottom-10 pointer-events-none z-0 flex items-center justify-center overflow-visible">
        <div
          className="w-full max-w-[1720px] h-[130%] rounded-full blur-[130px] xl:blur-[170px] transition-colors duration-1000 ease-out"
          style={{
            background: `radial-gradient(ellipse 85% 75% at 50% 35%, ${ambientColor} 0%, ${ambientColor}70 38%, ${ambientColor}25 68%, transparent 100%)`,
            opacity: 0.78
          }}
        />
      </div>

      {/* Main Spotlight Frame with crisp grey selector outline */}
      <div
        style={{ height: `${heightPx}px` }}
        className="relative z-10 w-full rounded-[16px] overflow-hidden bg-black border-[1.5px] border-white/25"
      >
        {/* Backdrop Image Layer (always shown cleanly when Top Nav is focused or video not playing) */}
        <MediaImage
          src={backdropUrl}
          fallbackTitle={show.title}
          loading="eager"
          decoding="async"
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ${
            isVideoPlaying && !isNavFocused ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Auto-Playing Video Preview Layer */}
        {shouldLoadPreview && show.trailerUrl && !isPreviewEnded && !videoError && (
          <video
            ref={videoRef}
            poster={pendingSeekRef.current !== null ? undefined : backdropUrl}
            muted={isGlobalMuted}
            playsInline
            controlsList="nodownload nofullscreen noremoteplayback"
            disablePictureInPicture
            onLoadedMetadata={(e) => {
              if (pendingSeekRef.current !== null && pendingSeekRef.current > 0) {
                try {
                  const dur = e.currentTarget.duration;
                  e.currentTarget.currentTime =
                    Number.isFinite(dur) && dur > 1
                      ? Math.min(pendingSeekRef.current, Math.max(0, dur - 0.4))
                      : pendingSeekRef.current;
                } catch {}
                pendingSeekRef.current = null;
              }
            }}
            onPlaying={() => {
              if (canPlayPreview) {
                setIsVideoPlaying(true);
              } else {
                videoRef.current?.pause();
              }
            }}
            onTimeUpdate={(e) => {
              if (previewContinuityRef && show.trailerUrl) {
                previewContinuityRef.current = {
                  showId: show.id,
                  videoUrl: show.trailerUrl,
                  currentTime: e.currentTarget.currentTime,
                  isPlaying: !e.currentTarget.paused && !e.currentTarget.ended
                };
              }
            }}
            onEnded={() => {
              setIsPreviewEnded(true);
              setIsVideoPlaying(false);
              setHasPreviewSettled(false);
              if (previewContinuityRef?.current?.showId === show.id) {
                previewContinuityRef.current = null;
              }
            }}
            onError={() => {
              setVideoError(true);
              setIsVideoPlaying(false);
            }}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 ${
              isVideoPlaying && !isNavFocused ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />
        )}

        {/* Light, Clean Scrim (minimized glare so backdrop & video stay vivid) */}
        <div
          className="absolute inset-0 pointer-events-none z-10"
          style={{
            background:
              'linear-gradient(24deg, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.16) 30%, transparent 56%)'
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none z-10"
          style={{
            background:
              'linear-gradient(0deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.08) 26%, transparent 52%)'
          }}
        />

        {/* Bottom-Left Content */}
        <div className="absolute bottom-7 left-8 xl:bottom-9 xl:left-10 z-20 w-[640px] max-w-[82%] flex flex-col items-start">
          {/* 2.5:1 Desktop-matched Title Logo Frame; shrinks 15% synchronously as it settles down */}
          <div
            className="w-[32%] min-w-[260px] max-w-[440px] aspect-[2.5/1] relative origin-bottom-left"
            style={{
              transform: isSettled ? 'scale(0.85)' : 'scale(1)',
              transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)'
            }}
          >
            <ShowTitleLogo
              show={show}
              fillContainer={true}
              align="left"
              verticalAlign="bottom"
              noShadow={true}
            />
          </div>

          {metaParts.length > 0 && (
            <div className="mt-2.5 flex items-center flex-wrap gap-2 text-[13px] xl:text-[14px] font-semibold text-zinc-200/95">
              {metaParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && <span className="text-zinc-400">•</span>}
                  <span>{part}</span>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Synopsis ("About" lines) fades off & collapses smoothly after 4s or when Back settles spotlight */}
          {hasSynopsis && (
            <div
              className="overflow-hidden max-w-[490px]"
              style={{
                maxHeight: isSettled ? '0px' : '54px',
                opacity: isSettled ? 0 : 1,
                marginTop: isSettled ? '0px' : '8px',
                transition:
                  'max-height 650ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease-out, margin-top 650ms cubic-bezier(0.22, 1, 0.36, 1)'
              }}
            >
              <p className="text-[13px] xl:text-[14px] text-zinc-200/90 leading-snug line-clamp-2 font-normal">
                {show.synopsis || show.shortDescription}
              </p>
            </div>
          )}

          {/* Action Buttons: Exact Desktop HeroRecommendation Play icon/text/size proportions, zero glow */}
          <div
            className={`flex items-center gap-3.5 transition-all duration-200 ${
              isNavFocused
                ? 'opacity-0 translate-y-2 pointer-events-none h-0 overflow-hidden mt-0'
                : 'opacity-100 translate-y-0 mt-4'
            }`}
          >
            <button
              type="button"
              tabIndex={-1}
              onClick={() => onPlay(show)}
              className={`h-[44px] xl:h-[48px] pl-5 pr-6.5 xl:pl-5.5 xl:pr-7 py-0 rounded-full flex items-center justify-center gap-0.5 text-base xl:text-[17px] font-bold tracking-wide leading-none transition-colors duration-150 cursor-pointer outline-none ${
                isSpotlightFocused && focusedButton === 'play'
                  ? 'bg-white text-black'
                  : 'bg-white/25 text-white backdrop-blur-none hover:bg-white/35'
              }`}
            >
              <svg
                className="w-6 h-6 xl:w-6.5 xl:h-6.5 -mr-0.5 shrink-0 fill-current"
                viewBox="0 0 24 24"
              >
                <path d="M6.4 4.18A0.7 0.7 0 0 0 5.35 4.79v14.42a0.7 0.7 0 0 0 1.05 0.61l12.5-7.21a0.7 0.7 0 0 0 0-1.22L6.4 4.18Z" />
              </svg>
              <span className="leading-none whitespace-nowrap">{playLabel}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={() => onOpenInfo(show)}
              className={`h-[44px] xl:h-[48px] px-5.5 xl:px-6 py-0 rounded-full flex items-center justify-center text-base xl:text-[17px] font-semibold leading-none transition-colors duration-150 cursor-pointer outline-none ${
                isSpotlightFocused && focusedButton === 'info'
                  ? 'bg-white text-black'
                  : 'bg-white/25 text-white backdrop-blur-none hover:bg-white/35'
              }`}
            >
              <span className="leading-none whitespace-nowrap">More Info</span>
            </button>
          </div>
        </div>

        {/* Bottom-Right Subtle Announcement Pill */}
        {show.announcementPill && (
          <div className="absolute bottom-7 right-8 xl:bottom-9 xl:right-10 z-20 pointer-events-none">
            <div className="px-4 py-1.5 rounded-lg bg-black/55 backdrop-blur-md text-xs xl:text-[13px] font-semibold text-white/95">
              {show.announcementPill}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
