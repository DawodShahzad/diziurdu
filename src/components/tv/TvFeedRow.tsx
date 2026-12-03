import React, { useEffect, useRef, useState } from 'react';
import { Show } from '../../types';
import { FeedRow } from '../../utils/feedEngine';
import { WatchProgressItem, formatProgressTime } from '../../utils/watchProgress';
import { formatCompactEpisodeTag } from '../../utils/episodeLabel';
import { getActiveArtwork } from '../../utils/artworkRotator';
import { attachHlsVideo } from '../../utils/hlsHelper';
import { ShowTitleLogo } from '../ShowTitleLogo';
import { MediaImage } from '../MediaImage';
import { TvPreviewContinuity } from './types';

export const TV_ROW_LEFT_PAD = 52;
export const TV_ROW_GAP = 10;
export const TV_ROW_TITLE_BLOCK_H = 38;
export const TV_ROW_INFO_BLOCK_H = 84;

interface TvFeedRowProps {
  row: FeedRow;
  isActiveRow: boolean;
  isRowFocused: boolean;
  isDulled?: boolean;
  focusedVirtualCol: number;
  cardHeight: number;
  suppressHorizontalAnim?: boolean;
  watchHistory: Record<string, WatchProgressItem>;
  isPreviewPaused: boolean;
  isGlobalMuted: boolean;
  resumeContinuity?: TvPreviewContinuity | null;
  onClearResumeContinuity?: () => void;
  previewContinuityRef?: React.MutableRefObject<TvPreviewContinuity | null>;
  onSelectCard?: (virtualCol: number, show: Show) => void;
}

interface TvFocusedPreviewProps {
  show: Show;
  posterUrl: string;
  isActive: boolean;
  isPaused: boolean;
  isGlobalMuted: boolean;
  resumeContinuity?: TvPreviewContinuity | null;
  onClearResumeContinuity?: () => void;
  previewContinuityRef?: React.MutableRefObject<TvPreviewContinuity | null>;
}

const TvFocusedCardPreview: React.FC<TvFocusedPreviewProps> = ({
  show,
  posterUrl,
  isActive,
  isPaused,
  isGlobalMuted,
  resumeContinuity,
  onClearResumeContinuity,
  previewContinuityRef
}) => {
  const hasSeamlessResume = Boolean(
    isActive &&
      resumeContinuity &&
      resumeContinuity.showId === show.id &&
      resumeContinuity.isPlaying &&
      resumeContinuity.currentTime > 0.1
  );

  const [shouldLoad, setShouldLoad] = useState<boolean>(hasSeamlessResume);
  const [isPlaying, setIsPlaying] = useState<boolean>(hasSeamlessResume);
  const [hasError, setHasError] = useState<boolean>(false);
  const [hasEnded, setHasEnded] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeekRef = useRef<number | null>(
    hasSeamlessResume && resumeContinuity ? resumeContinuity.currentTime : null
  );

  const previewUrl =
    (resumeContinuity?.showId === show.id && resumeContinuity.videoUrl) ||
    show.popoutPreviewUrl ||
    show.hoverPreviewUrl ||
    show.trailerUrl ||
    '';

  useEffect(() => {
    const canSeamless = Boolean(
      isActive &&
        resumeContinuity &&
        resumeContinuity.showId === show.id &&
        resumeContinuity.isPlaying &&
        resumeContinuity.currentTime > 0.1
    );
    setShouldLoad(canSeamless);
    setIsPlaying(canSeamless);
    setHasError(false);
    setHasEnded(false);
    pendingSeekRef.current = canSeamless && resumeContinuity ? resumeContinuity.currentTime : null;
  }, [show.id, isActive]);

  useEffect(() => {
    if (
      isActive &&
      resumeContinuity &&
      resumeContinuity.showId === show.id &&
      resumeContinuity.isPlaying &&
      resumeContinuity.currentTime > 0.1
    ) {
      pendingSeekRef.current = resumeContinuity.currentTime;
      setHasError(false);
      setHasEnded(false);
      setShouldLoad(true);
      setIsPlaying(true);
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
  }, [isActive, resumeContinuity, show.id, isGlobalMuted, onClearResumeContinuity]);

  const canPlay = Boolean(isActive && !isPaused && !hasError && !hasEnded && previewUrl);

  useEffect(() => {
    if (!canPlay) {
      setIsPlaying(false);
      if (videoRef.current && !videoRef.current.paused) {
        try {
          videoRef.current.pause();
        } catch {}
      }
      return;
    }

    if (shouldLoad) {
      if (videoRef.current && videoRef.current.paused) {
        videoRef.current.muted = isGlobalMuted;
        videoRef.current.play().catch(() => {});
      }
      return;
    }

    const timer = window.setTimeout(() => {
      setShouldLoad(true);
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [canPlay, shouldLoad, isGlobalMuted]);

  useEffect(() => {
    if (!shouldLoad || !previewUrl || hasEnded) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const cleanup = attachHlsVideo(videoEl, previewUrl, {
      autoPlay: canPlay,
      muted: isGlobalMuted,
      onError: () => {
        setHasError(true);
        setIsPlaying(false);
      }
    });
    return () => {
      cleanup?.();
    };
  }, [shouldLoad, previewUrl, hasEnded]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isGlobalMuted;
    }
  }, [isGlobalMuted]);

  if (!shouldLoad || !previewUrl || hasError || hasEnded) {
    return null;
  }

  return (
    <video
      ref={videoRef}
      poster={pendingSeekRef.current !== null ? undefined : posterUrl}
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
        if (canPlay) setIsPlaying(true);
        else videoRef.current?.pause();
      }}
      onTimeUpdate={(e) => {
        if (previewContinuityRef && previewUrl) {
          previewContinuityRef.current = {
            showId: show.id,
            videoUrl: previewUrl,
            currentTime: e.currentTarget.currentTime,
            isPlaying: !e.currentTarget.paused && !e.currentTarget.ended
          };
        }
      }}
      onEnded={() => {
        setHasEnded(true);
        setIsPlaying(false);
        if (previewContinuityRef?.current?.showId === show.id) {
          previewContinuityRef.current = null;
        }
      }}
      onError={() => {
        setHasError(true);
        setIsPlaying(false);
      }}
      className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 z-[5] ${
        isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    />
  );
};

interface TvOpenedCardBackdropProps {
  src: string;
  title: string;
  openW: number;
  cardHeight: number;
  isSlotOpened: boolean;
}

/**
 * Renders the opened 16:9 backdrop locked cleanly to card height (`cardHeight`) & left edge (`left: 0`)
 * with ZERO zoom in/out during horizontal expand/collapse:
 * - If source image natural aspect <= 16:9 (~1.79): stays static & crisp (no slide animation).
 * - If source image natural aspect > 16:9: sticks left edge flush and slides gently toward center.
 */
const TvOpenedCardBackdrop: React.FC<TvOpenedCardBackdropProps> = ({
  src,
  title,
  openW,
  cardHeight,
  isSlotOpened
}) => {
  const [naturalAspect, setNaturalAspect] = useState<number | null>(null);
  const [shouldSlideToCenter, setShouldSlideToCenter] = useState<boolean>(false);

  const isWiderThan16x9 = naturalAspect !== null && naturalAspect > 1.8;

  useEffect(() => {
    setNaturalAspect(null);
    setShouldSlideToCenter(false);
  }, [src]);

  useEffect(() => {
    if (!isSlotOpened || !isWiderThan16x9) {
      setShouldSlideToCenter(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShouldSlideToCenter(true);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [isSlotOpened, isWiderThan16x9, src]);

  const wideRenderW =
    isWiderThan16x9 && naturalAspect ? Math.round(cardHeight * naturalAspect) : openW;
  const maxPanX = Math.max(0, wideRenderW - openW);
  const centerShiftX = Math.round(maxPanX / 2);

  return (
    <div
      style={{
        width: `${openW}px`,
        height: `${cardHeight}px`,
        left: 0,
        top: 0
      }}
      className={`absolute overflow-hidden transition-opacity duration-250 ${
        isSlotOpened ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <img
        src={src}
        alt={title}
        referrerPolicy="no-referrer"
        loading={isSlotOpened ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={(e) => {
          const nw = e.currentTarget.naturalWidth;
          const nh = e.currentTarget.naturalHeight;
          if (nw > 0 && nh > 0) {
            setNaturalAspect(nw / nh);
          }
        }}
        style={
          isWiderThan16x9
            ? {
                width: `${wideRenderW}px`,
                height: `${cardHeight}px`,
                maxWidth: 'none',
                transform: `translate3d(${shouldSlideToCenter ? -centerShiftX : 0}px, 0, 0)`,
                transition: 'transform 850ms cubic-bezier(0.22, 1, 0.36, 1)'
              }
            : {
                width: `${openW}px`,
                height: `${cardHeight}px`
              }
        }
        className={isWiderThan16x9 ? 'block object-cover object-left' : 'block object-cover object-center'}
      />
    </div>
  );
};

export const TvFeedRow: React.FC<TvFeedRowProps> = ({
  row,
  isActiveRow,
  isRowFocused,
  isDulled = false,
  focusedVirtualCol,
  cardHeight,
  suppressHorizontalAnim = false,
  watchHistory,
  isPreviewPaused,
  isGlobalMuted,
  resumeContinuity,
  onClearResumeContinuity,
  previewContinuityRef,
  onSelectCard
}) => {
  const isContinueWatching =
    row.id === 'feed-continue-watching' || row.categoryKey === 'continue_watching';
  const isTop10 = Boolean(row.showRankNumbers);
  const len = row.shows.length;

  // Closed card exact 3:5 vertical ratio; opened card exact 16:9 ratio
  const closedW = Math.round(cardHeight * (3 / 5));
  const openW = Math.round(cardHeight * (16 / 9));
  const gapPx = isTop10 ? Math.max(54, Math.round(cardHeight * 0.24)) : TV_ROW_GAP;

  // Forward-only cyclic: ArrowRight wraps indefinitely, ArrowLeft stops at 0
  const isCyclicForward = !isTop10 && len >= 2;
  const anchorVirtualCol = isCyclicForward
    ? Math.max(0, focusedVirtualCol)
    : Math.max(0, Math.min(focusedVirtualCol, Math.max(0, len - 1)));

  const wrapShowIdx = (vIdx: number): number => {
    if (len <= 0) return 0;
    return ((vIdx % len) + len) % len;
  };

  const focusedShow = len > 0 ? row.shows[wrapShowIdx(anchorVirtualCol)] : undefined;

  // Render window: at anchorVirtualCol === 0 show NO card on left edge; when > 0 keep col-1 peeking at left gutter
  const visibleSlots: number[] = [];
  if (len > 0) {
    if (isCyclicForward) {
      const startSlot = Math.max(0, anchorVirtualCol - 2);
      for (let v = startSlot; v <= anchorVirtualCol + 7; v++) {
        visibleSlots.push(v);
      }
    } else {
      for (let i = 0; i < len; i++) {
        visibleSlots.push(i);
      }
    }
  }

  const getShowWatchProgress = (show: Show): WatchProgressItem | undefined => {
    return watchHistory[show.id];
  };

  const renderOpenedInfo = () => {
    if (!isActiveRow || !focusedShow) return null;
    const progress = getShowWatchProgress(focusedShow);

    if (isContinueWatching && progress) {
      const remLabel = formatProgressTime(progress.currentTime, progress.duration);
      const isSeries = focusedShow.type === 'series' && progress.episodeNumber !== undefined;
      const epTag = isSeries
        ? formatCompactEpisodeTag(
            focusedShow,
            progress.seasonNumber || 1,
            progress.episodeNumber,
            'space'
          )
        : '';
      const epLine = isSeries
        ? progress.episodeTitle
          ? `${epTag} · ${progress.episodeTitle}`
          : epTag
        : focusedShow.title;

      return (
        <div
          style={{ width: `${openW}px`, maxWidth: `${openW}px` }}
          className="pt-2.5 transition-opacity duration-200"
        >
          {epLine && (
            <p className="text-[14px] font-semibold text-zinc-200 truncate">{epLine}</p>
          )}
          {remLabel && <p className="text-[14px] font-bold text-white mt-0.5">{remLabel}</p>}
        </div>
      );
    }

    const runtimeOrSeasons =
      focusedShow.type === 'series'
        ? `${focusedShow.seasons?.length || 1} ${(focusedShow.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
        : focusedShow.durationOrSeasons || 'Movie';

    const metaParts = [
      focusedShow.genres?.slice(0, 2).join(', '),
      focusedShow.releaseYear,
      runtimeOrSeasons,
      focusedShow.maturityRating
    ].filter(Boolean);

    return (
      <div
        key={focusedShow.id}
        style={{ width: `${openW}px`, maxWidth: `${openW}px` }}
        className="pt-2.5 animate-in fade-in duration-200"
      >
        {metaParts.length > 0 && (
          <div className="flex items-center flex-wrap gap-2 text-[13.5px] font-bold text-white truncate">
            {metaParts.map((part, idx) => (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && <span className="text-zinc-400">•</span>}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </div>
        )}
        {(focusedShow.synopsis || focusedShow.shortDescription) && (
          <p className="mt-1 text-[13.5px] text-zinc-300/90 leading-snug line-clamp-2">
            {focusedShow.synopsis || focusedShow.shortDescription}
          </p>
        )}
      </div>
    );
  };

  return (
    <section
      className={`relative w-full select-none transition-all duration-300 ${
        isDulled ? 'opacity-[0.42] brightness-[0.78]' : 'opacity-100 brightness-100'
      }`}
    >
      <style>{`
        @keyframes tvOpenedLogoFadeSettle {
          0% {
            opacity: 0;
            transform: translate3d(10px, 0, 0);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        .tv-opened-logo-enter {
          animation: tvOpenedLogoFadeSettle 420ms cubic-bezier(0.22, 1, 0.36, 1) 110ms both;
        }
      `}</style>

      {/* Row Title */}
      <div
        style={{ height: `${TV_ROW_TITLE_BLOCK_H}px`, paddingLeft: `${TV_ROW_LEFT_PAD}px` }}
        className="flex items-end pb-2.5"
      >
        <h2
          className={`text-[18px] xl:text-[20px] font-bold tracking-tight transition-colors duration-200 leading-none ${
            isActiveRow ? 'text-white' : 'text-zinc-300'
          }`}
        >
          {row.title}
        </h2>
      </div>

      {/* Borderless Horizontal Track + Per-Row Selector */}
      <div
        className="relative w-full overflow-visible"
        style={{ height: `${cardHeight}px` }}
      >
        {/* Row owns its selector border so Up/Down brings the selector cleanly with the row */}
        {isRowFocused && len > 0 && (
          <div
            aria-hidden="true"
            style={{
              left: `${TV_ROW_LEFT_PAD}px`,
              top: 0,
              width: `${openW}px`,
              height: `${cardHeight}px`
            }}
            className="absolute rounded-[8px] border-[2.5px] border-white pointer-events-none z-[28]"
          />
        )}

        {visibleSlots.map((vIdx) => {
          const showIdx = wrapShowIdx(vIdx);
          const show = row.shows[showIdx];
          if (!show) return null;

          const isPastLeft = vIdx < anchorVirtualCol;
          const isImmediateLeftPeek =
            anchorVirtualCol > 0 && vIdx === anchorVirtualCol - 1;
          const isSlotOpened = isActiveRow && vIdx === anchorVirtualCol;
          const isSlotPreviewActive = isRowFocused && isSlotOpened;
          const cardWidth = isSlotOpened ? openW : closedW;
          const anchorCardW = isActiveRow ? openW : closedW;

          let xPos = TV_ROW_LEFT_PAD;
          if (isPastLeft) {
            xPos = TV_ROW_LEFT_PAD + (vIdx - anchorVirtualCol) * (closedW + gapPx);
          } else if (vIdx > anchorVirtualCol) {
            xPos =
              TV_ROW_LEFT_PAD +
              anchorCardW +
              gapPx +
              (vIdx - anchorVirtualCol - 1) * (closedW + gapPx);
          }

          const activeArtwork = getActiveArtwork(show);
          const portraitSrc =
            (show.tvFeedPoster3x5Url || '').trim() ||
            (show.mobileNormalFeed2x3Url || '').trim() ||
            activeArtwork?.posterVerticalUrl ||
            show.posterVerticalUrl ||
            show.posterUrl ||
            show.backdropUrl ||
            '';
          const landscapeSrc =
            (show.tvFeedBackdropUrl || '').trim() ||
            (show.desktopNormalFeed16x9Url || '').trim() ||
            activeArtwork?.posterLandscapeUrl ||
            show.posterLandscapeUrl ||
            activeArtwork?.backdropUrl ||
            show.backdropUrl ||
            portraitSrc;

          const progress = isContinueWatching ? getShowWatchProgress(show) : undefined;
          const progressPct = progress
            ? Math.max(3, Math.min(100, progress.progressPercent || 0))
            : 0;

          const rankNum = showIdx + 1;
          const showCardVisible = !isPastLeft || isImmediateLeftPeek;

          return (
            <div
              key={isCyclicForward ? `${row.id}-v-${vIdx}` : `${row.id}-t-${vIdx}`}
              onClick={() => onSelectCard?.(vIdx, show)}
              style={{
                width: `${cardWidth}px`,
                height: `${cardHeight}px`,
                opacity: showCardVisible ? 1 : 0,
                pointerEvents: showCardVisible ? 'auto' : 'none',
                transform: `translate3d(${xPos}px, 0, 0)`,
                transition: suppressHorizontalAnim
                  ? 'none'
                  : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), width 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out'
              }}
              className="absolute top-0 left-0 cursor-pointer overflow-visible"
            >
              {/* Top 10 Crisp Thin Outlined Rank Numeral (Netflix Top 10 TV reference proportions) */}
              {isTop10 && (
                <div
                  aria-hidden="true"
                  className="absolute bottom-0 pointer-events-none select-none z-[1] flex items-end justify-end"
                  style={{
                    right: 'calc(100% - 3px)',
                    height: `${Math.round(cardHeight * 0.72)}px`,
                    width: `${rankNum >= 10 ? gapPx + 8 : gapPx - 8}px`
                  }}
                >
                  <svg
                    viewBox={rankNum >= 10 ? '0 0 88 136' : '0 0 54 136'}
                    preserveAspectRatio="xMaxYMax meet"
                    className="h-full w-full overflow-visible"
                  >
                    <text
                      x={rankNum >= 10 ? 86 : 52}
                      y={128}
                      textAnchor="end"
                      fill="#0a0a0c"
                      stroke={
                        isSlotOpened
                          ? 'rgba(255,255,255,0.48)'
                          : 'rgba(255,255,255,0.28)'
                      }
                      strokeWidth="1.35"
                      vectorEffect="non-scaling-stroke"
                      fontFamily="'Arial Narrow', 'Roboto Condensed', Inter, system-ui, -apple-system, sans-serif"
                      fontWeight="700"
                      fontSize={rankNum >= 10 ? '114' : '128'}
                      letterSpacing={rankNum >= 10 ? '-6' : '-2'}
                    >
                      {rankNum}
                    </text>
                  </svg>
                </div>
              )}

              {/* Borderless Card Surface (3:5 closed <-> 16:9 opened) */}
              <div className="relative z-[2] w-full h-full rounded-[8px] overflow-hidden bg-zinc-900">
                {/* 3:5 Vertical Closed Poster */}
                <MediaImage
                  src={portraitSrc}
                  fallbackTitle={show.title}
                  loading="lazy"
                  decoding="async"
                  className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-250 ${
                    isSlotOpened ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  }`}
                />

                {/* 16:9 Opened Card Backdrop (zero zoom in/out, height filled, width check) */}
                <TvOpenedCardBackdrop
                  src={landscapeSrc}
                  title={show.title}
                  openW={openW}
                  cardHeight={cardHeight}
                  isSlotOpened={isSlotOpened}
                />

                {/* Delayed Live Preview Video inside Opened Focused Card */}
                {isSlotOpened && (
                  <TvFocusedCardPreview
                    show={show}
                    posterUrl={landscapeSrc}
                    isActive={isSlotPreviewActive}
                    isPaused={isPreviewPaused}
                    isGlobalMuted={isGlobalMuted}
                    resumeContinuity={resumeContinuity}
                    onClearResumeContinuity={onClearResumeContinuity}
                    previewContinuityRef={previewContinuityRef}
                  />
                )}

                {/* Minimal Bottom Gradient Scrim (reduced glare) */}
                <div
                  className={`absolute inset-x-0 bottom-0 h-[46%] pointer-events-none z-10 transition-opacity duration-300 ${
                    isSlotOpened ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    background:
                      'linear-gradient(0deg, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.14) 50%, transparent 100%)'
                  }}
                />

                {isSlotOpened && (
                  <>
                    <div
                      key={`logo-${show.id}-${vIdx}`}
                      style={{
                        width: '24%',
                        maxWidth: '24%',
                        height: '20%',
                        maxHeight: '20%',
                        left: '3.2%',
                        bottom: '5.5%'
                      }}
                      className="absolute z-20 pointer-events-none tv-opened-logo-enter"
                    >
                      <ShowTitleLogo
                        show={show}
                        fillContainer={true}
                        align="left"
                        verticalAlign="bottom"
                        noShadow={true}
                      />
                    </div>
                    {show.announcementPill && (
                      <div
                        style={{ right: '3%', bottom: '5.5%' }}
                        className="absolute z-20 pointer-events-none"
                      >
                        <span className="px-2.5 py-1 rounded bg-black/70 backdrop-blur-sm border border-white/15 text-[11px] font-semibold text-white/95 inline-block">
                          {show.announcementPill}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {/* Continue Watching Red Progress Line */}
                {isContinueWatching && progress && (
                  <div className="absolute inset-x-0 bottom-0 h-[4px] bg-white/30 z-30 pointer-events-none">
                    <div
                      className="h-full bg-[#e50914] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Card Metadata Block Below Active Row (strictly capped to opened card width) */}
      <div
        style={{
          paddingLeft: `${TV_ROW_LEFT_PAD}px`,
          height: isActiveRow ? `${TV_ROW_INFO_BLOCK_H}px` : '12px',
          opacity: isActiveRow ? 1 : 0,
          transition: suppressHorizontalAnim
            ? 'none'
            : 'height 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out'
        }}
        className="overflow-hidden"
      >
        {renderOpenedInfo()}
      </div>
    </section>
  );
};
