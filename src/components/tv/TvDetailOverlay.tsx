import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, Info, Layers, Play, Plus, ThumbsUp } from 'lucide-react';
import { Episode, Show, TrailerItem } from '../../types';
import { WatchProgressItem } from '../../utils/watchProgress';
import { resolveShowPlaybackState } from '../../utils/episodeLabel';
import { attachHlsVideo } from '../../utils/hlsHelper';
import { getActiveArtwork } from '../../utils/artworkRotator';
import { ShowTitleLogo } from '../ShowTitleLogo';
import { MediaImage } from '../MediaImage';
import { isTvBackKey, isTvConfirmKey, TvPreviewContinuity } from './types';

interface TvDetailOverlayProps {
  show: Show;
  allShows: Show[];
  watchlist: string[];
  likedShowIds: string[];
  watchHistory: Record<string, WatchProgressItem>;
  isGlobalMuted: boolean;
  isBlockedByForeground: boolean;
  initialPreviewState?: TvPreviewContinuity | null;
  onPlayShow: (show: Show, explicitEpisode?: Episode | null) => void;
  onPlayTrailer?: (show: Show, trailer: TrailerItem) => void;
  onToggleWatchlist: (showId: string) => void;
  onToggleLike: (showId: string) => void;
  onClose: (exitContinuity?: TvPreviewContinuity | null) => void;
}

type DetailScreenMode = 'main' | 'episodes' | 'more_like_this' | 'about';
type MainZone = 'quick' | 'menu';
type AboutTabKey = 'genres' | 'cast' | 'about';

interface CombinedFeedItem {
  kind: 'episode' | 'trailer';
  sectionIdx: number;
  sectionTitle: string;
  badgeText: string;
  title: string;
  synopsis?: string;
  duration?: string;
  thumbnailUrl: string;
  episode?: Episode;
  trailer?: TrailerItem;
}

// Fixed-row geometry so the top white selector frame remains stationary while items glide underneath
const DETAIL_ROW_H = 178;
const DETAIL_ROW_GAP = 16;
const DETAIL_ROW_STRIDE = DETAIL_ROW_H + DETAIL_ROW_GAP;

export const TvDetailOverlay: React.FC<TvDetailOverlayProps> = ({
  show,
  allShows,
  watchlist,
  likedShowIds,
  watchHistory,
  isGlobalMuted,
  isBlockedByForeground,
  initialPreviewState,
  onPlayShow,
  onPlayTrailer,
  onToggleWatchlist,
  onToggleLike,
  onClose
}) => {
  const [currentShow, setCurrentShow] = useState<Show>(show);
  const [screenMode, setScreenMode] = useState<DetailScreenMode>('main');

  // Main screen focus
  const [mainZone, setMainZone] = useState<MainZone>('menu');
  const [quickIdx, setQuickIdx] = useState<number>(0); // 0 = Like, 1 = My List
  const [menuIdx, setMenuIdx] = useState<number>(0);

  // Episodes & More focus
  const [epColumnFocus, setEpColumnFocus] = useState<'seasons' | 'list'>('list');
  const [focusedSectionTabIdx, setFocusedSectionTabIdx] = useState<number>(0);
  const [focusedCombinedIdx, setFocusedCombinedIdx] = useState<number>(0);

  // More Like This focus
  const [focusedSimilarIdx, setFocusedSimilarIdx] = useState<number>(0);

  // About This Series / Movie focus
  const [aboutTabIdx, setAboutTabIdx] = useState<number>(0);

  const hasContinuousHandoff = Boolean(
    initialPreviewState &&
      initialPreviewState.showId === show.id &&
      initialPreviewState.isPlaying !== false &&
      initialPreviewState.currentTime > 0.1
  );

  // Background detail preview video
  const [shouldLoadPreview, setShouldLoadPreview] = useState<boolean>(hasContinuousHandoff);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(hasContinuousHandoff);
  const [isPreviewEnded, setIsPreviewEnded] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeekRef = useRef<number | null>(
    hasContinuousHandoff && initialPreviewState ? initialPreviewState.currentTime : null
  );
  const aboutContentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canResumeHandoff = Boolean(
      initialPreviewState &&
        initialPreviewState.showId === show.id &&
        initialPreviewState.isPlaying !== false &&
        initialPreviewState.currentTime > 0.1
    );
    setCurrentShow(show);
    setScreenMode('main');
    setMainZone('menu');
    setMenuIdx(0);
    setAboutTabIdx(0);
    setShouldLoadPreview(canResumeHandoff);
    setIsVideoPlaying(canResumeHandoff);
    setIsPreviewEnded(false);
    setVideoError(false);
    pendingSeekRef.current =
      canResumeHandoff && initialPreviewState ? initialPreviewState.currentTime : null;
  }, [show, initialPreviewState]);

  const activeArtwork = getActiveArtwork(currentShow);
  const backdropUrl =
    (currentShow.moreInfoBackdropUrl || '').trim() ||
    activeArtwork?.backdropUrl ||
    currentShow.backdropUrl ||
    currentShow.posterLandscapeUrl ||
    '';

  const previewVideoUrl =
    (initialPreviewState?.showId === currentShow.id && initialPreviewState.videoUrl) ||
    currentShow.detailPreviewUrl ||
    currentShow.trailerUrl ||
    currentShow.popoutPreviewUrl ||
    currentShow.hoverPreviewUrl ||
    '';

  const isInWatchlist = watchlist.includes(currentShow.id);
  const isLiked = likedShowIds.includes(currentShow.id);
  const watchProgress = watchHistory[currentShow.id];
  const playbackState = resolveShowPlaybackState(currentShow, watchProgress);

  const seasons = useMemo(
    () => (currentShow.seasons || []).filter((s) => s.episodes && s.episodes.length > 0),
    [currentShow]
  );
  const trailers = useMemo(() => currentShow.trailersAndMore || [], [currentShow]);
  const hasEpisodesOrTrailers = seasons.length > 0 || trailers.length > 0;

  // Build side jump tabs + single continuous vertical feed of ALL seasons + trailers
  const { sideTabs, combinedFeedItems } = useMemo(() => {
    const tabs: Array<{
      label: string;
      sectionHeading: string;
      countLabel: string;
      firstFlatIndex: number;
    }> = [];
    const items: CombinedFeedItem[] = [];

    const hasMultipleSeasons = seasons.length > 1;

    seasons.forEach((sea, sIdx) => {
      const startIndex = items.length;
      const epCount = sea.episodes.length;
      const seasonTitle = sea.title?.trim() || `Season ${sea.seasonNumber}`;
      tabs.push({
        label: hasMultipleSeasons ? seasonTitle : currentShow.title,
        sectionHeading: seasonTitle,
        countLabel: `${epCount} ${epCount === 1 ? 'episode' : 'episodes'}`,
        firstFlatIndex: startIndex
      });

      sea.episodes.forEach((ep) => {
        const badgeText = hasMultipleSeasons
          ? `S${ep.seasonNumber}: E${ep.episodeNumber}`
          : `E${ep.episodeNumber}`;
        items.push({
          kind: 'episode',
          sectionIdx: sIdx,
          sectionTitle: seasonTitle,
          badgeText,
          title: ep.title || `Episode ${ep.episodeNumber}`,
          synopsis: ep.synopsis,
          duration: ep.duration,
          thumbnailUrl: ep.thumbnailUrl || backdropUrl,
          episode: ep
        });
      });
    });

    if (trailers.length > 0) {
      const trailersSectionIdx = tabs.length;
      const startIndex = items.length;
      tabs.push({
        label: 'Trailers & More',
        sectionHeading: 'Trailers & More',
        countLabel: `${trailers.length} ${trailers.length === 1 ? 'video' : 'videos'}`,
        firstFlatIndex: startIndex
      });

      trailers.forEach((t, idx) => {
        items.push({
          kind: 'trailer',
          sectionIdx: trailersSectionIdx,
          sectionTitle: 'Trailers & More',
          badgeText: idx === 0 ? 'Trailer' : `Clip ${idx + 1}`,
          title: t.title,
          synopsis: currentShow.synopsis || currentShow.shortDescription || 'Preview clip',
          duration: t.duration,
          thumbnailUrl: t.thumbnailUrl || currentShow.posterLandscapeUrl || backdropUrl,
          trailer: t
        });
      });
    }

    return { sideTabs: tabs, combinedFeedItems: items };
  }, [seasons, trailers, currentShow, backdropUrl]);

  const similarShows = useMemo(() => {
    const curGenres = new Set((currentShow.genres || []).map((g) => g.toLowerCase()));
    return allShows
      .filter((s) => s.id !== currentShow.id && s.isAvailable !== false)
      .map((s) => {
        const overlap = (s.genres || []).filter((g) => curGenres.has(g.toLowerCase())).length;
        const typeBonus = s.type === currentShow.type ? 1 : 0;
        return { s, score: overlap * 3 + typeBonus };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 14)
      .map((item) => item.s);
  }, [allShows, currentShow]);

  const menuOptions = useMemo(() => {
    const playLabel = playbackState.isUnavailable
      ? 'Watch Trailer'
      : playbackState.mode === 'next_episode'
      ? `Play Next · ${playbackState.buttonEpisodeLabel}`
      : playbackState.fullButtonText;

    const opts: Array<{
      id: 'play' | 'episodes' | 'more_like_this' | 'about';
      label: string;
    }> = [{ id: 'play', label: playLabel }];

    if (hasEpisodesOrTrailers) {
      opts.push({
        id: 'episodes',
        label: seasons.length > 0 ? 'Episodes & More' : 'Trailers & More'
      });
    }
    if (similarShows.length > 0) {
      opts.push({ id: 'more_like_this', label: 'More Like This' });
    }
    opts.push({
      id: 'about',
      label: currentShow.type === 'series' ? 'About This Series' : 'About This Movie'
    });
    return opts;
  }, [playbackState, hasEpisodesOrTrailers, seasons.length, similarShows.length, currentShow.type]);

  const aboutTabs: Array<{ id: AboutTabKey; label: string }> = useMemo(
    () => [
      { id: 'genres', label: 'Genres' },
      { id: 'cast', label: 'Cast' },
      { id: 'about', label: 'About' }
    ],
    []
  );

  // Pre-select current episode in continuous list when opening Episodes & More
  useEffect(() => {
    if (screenMode !== 'episodes') return;
    let initialFlat = 0;
    if (watchProgress && combinedFeedItems.length > 0) {
      const found = combinedFeedItems.findIndex(
        (item) =>
          item.kind === 'episode' &&
          item.episode &&
          ((watchProgress.episodeId && item.episode.id === watchProgress.episodeId) ||
            (watchProgress.episodeNumber !== undefined &&
              item.episode.episodeNumber === watchProgress.episodeNumber &&
              (!watchProgress.seasonNumber ||
                item.episode.seasonNumber === watchProgress.seasonNumber)))
      );
      if (found >= 0) initialFlat = found;
    }
    setFocusedCombinedIdx(initialFlat);
    setFocusedSectionTabIdx(combinedFeedItems[initialFlat]?.sectionIdx ?? 0);
    setEpColumnFocus('list');
  }, [screenMode, currentShow.id]);

  // Reset preview only when switching to another show inside More Like This
  const switchToShow = (nextShow: Show) => {
    pendingSeekRef.current = null;
    setCurrentShow(nextShow);
    setScreenMode('main');
    setMainZone('menu');
    setMenuIdx(0);
    setAboutTabIdx(0);
    setShouldLoadPreview(false);
    setIsVideoPlaying(false);
    setIsPreviewEnded(false);
    setVideoError(false);
  };

  const canPlayPreview = Boolean(
    screenMode === 'main' &&
      !isBlockedByForeground &&
      !isPreviewEnded &&
      previewVideoUrl &&
      !videoError
  );

  useEffect(() => {
    if (!canPlayPreview) {
      setIsVideoPlaying(false);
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
    }, 850);
    return () => window.clearTimeout(timer);
  }, [canPlayPreview, shouldLoadPreview, isGlobalMuted]);

  useEffect(() => {
    if (!shouldLoadPreview || !previewVideoUrl || isPreviewEnded) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const cleanup = attachHlsVideo(videoEl, previewVideoUrl, {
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
  }, [shouldLoadPreview, currentShow.id, previewVideoUrl, isPreviewEnded]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isGlobalMuted;
    }
  }, [isGlobalMuted]);

  // Sync left tab highlight smoothly with focused episode/trailer
  useEffect(() => {
    if (screenMode !== 'episodes') return;
    const activeItem = combinedFeedItems[focusedCombinedIdx];
    if (activeItem) {
      setFocusedSectionTabIdx(activeItem.sectionIdx);
    }
  }, [screenMode, focusedCombinedIdx, combinedFeedItems]);

  const handleRequestClose = () => {
    const v = videoRef.current;
    if (
      currentShow.id === show.id &&
      previewVideoUrl &&
      v &&
      isVideoPlaying &&
      !isPreviewEnded &&
      !v.ended &&
      v.currentTime > 0.1
    ) {
      onClose({
        showId: currentShow.id,
        videoUrl: previewVideoUrl,
        currentTime: v.currentTime,
        isPlaying: true
      });
      return;
    }
    onClose(null);
  };

  const triggerPlayMain = () => {
    if (playbackState.isUnavailable && trailers.length > 0 && onPlayTrailer) {
      onPlayTrailer(currentShow, trailers[0]);
      return;
    }
    onPlayShow(currentShow, playbackState.targetEpisode || undefined);
  };

  // Strict 6-button keyboard navigation when TV Detail Overlay is active
  useEffect(() => {
    if (isBlockedByForeground) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;

      const isArrow =
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown';
      const isBack = isTvBackKey(e);
      const isConfirm = isTvConfirmKey(e);

      if (!isArrow && !isBack && !isConfirm) return;
      e.preventDefault();
      e.stopPropagation();

      if (isBack) {
        if (screenMode !== 'main') {
          setScreenMode('main');
          return;
        }
        handleRequestClose();
        return;
      }

      if (screenMode === 'main') {
        if (mainZone === 'quick') {
          if (e.key === 'ArrowLeft') {
            setQuickIdx(0);
          } else if (e.key === 'ArrowRight') {
            setQuickIdx(1);
          } else if (e.key === 'ArrowDown') {
            setMainZone('menu');
            setMenuIdx(0);
          } else if (isConfirm) {
            if (quickIdx === 0) onToggleLike(currentShow.id);
            else onToggleWatchlist(currentShow.id);
          }
          return;
        }

        // mainZone === 'menu'
        if (e.key === 'ArrowUp') {
          if (menuIdx > 0) {
            setMenuIdx((prev) => prev - 1);
          } else {
            setMainZone('quick');
          }
        } else if (e.key === 'ArrowDown') {
          setMenuIdx((prev) => Math.min(menuOptions.length - 1, prev + 1));
        } else if (isConfirm) {
          const opt = menuOptions[menuIdx];
          if (!opt) return;
          if (opt.id === 'play') {
            triggerPlayMain();
          } else if (opt.id === 'episodes') {
            setScreenMode('episodes');
          } else if (opt.id === 'more_like_this') {
            setFocusedSimilarIdx(0);
            setScreenMode('more_like_this');
          } else if (opt.id === 'about') {
            setAboutTabIdx(0);
            setScreenMode('about');
          }
        }
        return;
      }

      if (screenMode === 'episodes') {
        if (epColumnFocus === 'seasons') {
          if (e.key === 'ArrowUp') {
            const nextTab = Math.max(0, focusedSectionTabIdx - 1);
            setFocusedSectionTabIdx(nextTab);
            if (sideTabs[nextTab]) {
              setFocusedCombinedIdx(sideTabs[nextTab].firstFlatIndex);
            }
          } else if (e.key === 'ArrowDown') {
            const nextTab = Math.min(sideTabs.length - 1, focusedSectionTabIdx + 1);
            setFocusedSectionTabIdx(nextTab);
            if (sideTabs[nextTab]) {
              setFocusedCombinedIdx(sideTabs[nextTab].firstFlatIndex);
            }
          } else if (e.key === 'ArrowRight' || isConfirm) {
            if (combinedFeedItems.length > 0) {
              const target = sideTabs[focusedSectionTabIdx]?.firstFlatIndex ?? focusedCombinedIdx;
              setFocusedCombinedIdx(target);
              setEpColumnFocus('list');
            }
          }
          return;
        }

        // epColumnFocus === 'list'
        if (e.key === 'ArrowUp') {
          setFocusedCombinedIdx((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'ArrowDown') {
          setFocusedCombinedIdx((prev) =>
            Math.min(Math.max(0, combinedFeedItems.length - 1), prev + 1)
          );
        } else if (e.key === 'ArrowLeft') {
          setEpColumnFocus('seasons');
        } else if (isConfirm) {
          const picked = combinedFeedItems[focusedCombinedIdx];
          if (!picked) return;
          if (picked.kind === 'trailer' && picked.trailer && onPlayTrailer) {
            onPlayTrailer(currentShow, picked.trailer);
          } else if (picked.kind === 'episode' && picked.episode) {
            onPlayShow(currentShow, picked.episode);
          }
        }
        return;
      }

      if (screenMode === 'more_like_this') {
        if (e.key === 'ArrowUp') {
          setFocusedSimilarIdx((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'ArrowDown') {
          setFocusedSimilarIdx((prev) =>
            Math.min(Math.max(0, similarShows.length - 1), prev + 1)
          );
        } else if (e.key === 'ArrowLeft') {
          setScreenMode('main');
        } else if (isConfirm) {
          const picked = similarShows[focusedSimilarIdx];
          if (picked) {
            switchToShow(picked);
          }
        }
        return;
      }

      if (screenMode === 'about') {
        if (e.key === 'ArrowUp') {
          setAboutTabIdx((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'ArrowDown') {
          setAboutTabIdx((prev) => Math.min(aboutTabs.length - 1, prev + 1));
        } else if (e.key === 'ArrowLeft') {
          setScreenMode('main');
        } else if (e.key === 'ArrowRight') {
          aboutContentRef.current?.scrollBy({ top: 180, behavior: 'smooth' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [
    isBlockedByForeground,
    screenMode,
    mainZone,
    quickIdx,
    menuIdx,
    menuOptions,
    epColumnFocus,
    focusedSectionTabIdx,
    sideTabs,
    combinedFeedItems,
    focusedCombinedIdx,
    similarShows,
    focusedSimilarIdx,
    aboutTabIdx,
    aboutTabs.length,
    currentShow.id,
    isVideoPlaying,
    isPreviewEnded,
    previewVideoUrl
  ]);

  const runtimeLabel =
    currentShow.type === 'series'
      ? `${seasons.length || 1} ${(seasons.length || 1) === 1 ? 'Season' : 'Seasons'}`
      : currentShow.durationOrSeasons || 'Movie';

  const metaParts = [
    currentShow.releaseYear,
    runtimeLabel,
    currentShow.qualityBadges?.[0] || 'HD',
    currentShow.maturityRating
  ].filter(Boolean);

  const activeEpisodeHeading =
    combinedFeedItems[focusedCombinedIdx]?.sectionTitle ||
    sideTabs[focusedSectionTabIdx]?.sectionHeading ||
    'Episodes';

  const activeAboutKey = aboutTabs[aboutTabIdx]?.id || 'genres';

  return (
    <div className="fixed inset-0 z-[120] bg-[#08080a] text-white overflow-hidden select-none animate-in fade-in duration-200">
      {/* Top-Right ~68% W × 62% H Framed Backdrop + Video Merging Seamlessly Left & Bottom into #08080a */}
      <div
        className={`absolute top-0 right-0 pointer-events-none transition-opacity duration-400 ${
          screenMode === 'main' ? 'w-[68%] h-[62%] opacity-100' : 'w-[68%] h-[62%] opacity-18'
        }`}
        style={{
          maskImage:
            'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 16%, black 34%), linear-gradient(to top, transparent 0%, rgba(0,0,0,0.5) 18%, black 38%)',
          WebkitMaskImage:
            'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 16%, black 34%), linear-gradient(to top, transparent 0%, rgba(0,0,0,0.5) 18%, black 38%)',
          maskComposite: 'intersect',
          WebkitMaskComposite: 'source-in'
        }}
      >
        <MediaImage
          src={backdropUrl}
          fallbackTitle={currentShow.title}
          loading="eager"
          decoding="async"
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-400 ${
            isVideoPlaying && screenMode === 'main' ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {shouldLoadPreview && previewVideoUrl && !isPreviewEnded && !videoError && (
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
              if (canPlayPreview) setIsVideoPlaying(true);
              else videoRef.current?.pause();
            }}
            onEnded={() => {
              setIsPreviewEnded(true);
              setIsVideoPlaying(false);
            }}
            onError={() => {
              setVideoError(true);
              setIsVideoPlaying(false);
            }}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-400 ${
              screenMode === 'main' && isVideoPlaying ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>

      {/* Subtle Soft Left Merge for Crisp Typography (No Right-Side Glare) */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            screenMode === 'main'
              ? 'linear-gradient(90deg, #08080a 0%, rgba(8,8,10,0.88) 28%, rgba(8,8,10,0.18) 46%, transparent 65%)'
              : 'linear-gradient(90deg, #08080a 0%, rgba(8,8,10,0.92) 38%, rgba(8,8,10,0.72) 100%)'
        }}
      />

      {/* ===================================================================== */}
      {/* VIEW 1: MAIN TV WATCH / MORE INFO PAGE                                */}
      {/* ===================================================================== */}
      {screenMode === 'main' && (
        <div className="relative z-10 w-full h-full px-14 xl:px-20 py-14 flex flex-col justify-center">
          <div className="w-[540px] max-w-full flex flex-col items-start">
            <div className="w-[62%] min-w-[240px] max-w-[360px] aspect-[2.5/1] relative mb-4">
              <ShowTitleLogo
                show={currentShow}
                fillContainer={true}
                align="left"
                verticalAlign="bottom"
                noShadow={true}
              />
            </div>

            {metaParts.length > 0 && (
              <div className="flex items-center flex-wrap gap-2 text-sm font-semibold text-zinc-200 mb-3">
                {metaParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-zinc-500">•</span>}
                    <span>{part}</span>
                  </React.Fragment>
                ))}
              </div>
            )}

            {(currentShow.synopsis || currentShow.shortDescription) && (
              <p className="text-[15px] text-zinc-200/90 leading-relaxed line-clamp-3 mb-5">
                {currentShow.synopsis || currentShow.shortDescription}
              </p>
            )}

            {/* Quick Action Icons Row (Like, My List) */}
            <div className="flex items-center gap-3 mb-5">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onToggleLike(currentShow.id)}
                aria-label={isLiked ? 'Unlike' : 'Like'}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer outline-none ${
                  mainZone === 'quick' && quickIdx === 0
                    ? 'bg-white text-black'
                    : isLiked
                    ? 'bg-white/25 text-white'
                    : 'bg-white/12 text-zinc-200 hover:bg-white/20'
                }`}
              >
                <ThumbsUp className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={() => onToggleWatchlist(currentShow.id)}
                aria-label={isInWatchlist ? 'Remove from My List' : 'Add to My List'}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer outline-none ${
                  mainZone === 'quick' && quickIdx === 1
                    ? 'bg-white text-black'
                    : isInWatchlist
                    ? 'bg-white/25 text-white'
                    : 'bg-white/12 text-zinc-200 hover:bg-white/20'
                }`}
              >
                {isInWatchlist ? <Check className="w-4.5 h-4.5" /> : <Plus className="w-4.5 h-4.5" />}
              </button>
            </div>

            {/* Rounded Pill Vertical Menu */}
            <div className="w-[300px] flex flex-col gap-2.5">
              {menuOptions.map((opt, idx) => {
                const isFocused = mainZone === 'menu' && menuIdx === idx;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      if (opt.id === 'play') triggerPlayMain();
                      else if (opt.id === 'episodes') setScreenMode('episodes');
                      else if (opt.id === 'more_like_this') {
                        setFocusedSimilarIdx(0);
                        setScreenMode('more_like_this');
                      } else if (opt.id === 'about') {
                        setAboutTabIdx(0);
                        setScreenMode('about');
                      }
                    }}
                    className={`w-full px-6 py-3 rounded-full flex items-center gap-3 text-left text-[15px] font-bold transition-colors duration-150 cursor-pointer outline-none ${
                      isFocused
                        ? 'bg-white text-black'
                        : 'bg-white/[0.12] text-white/90 hover:bg-white/[0.20]'
                    }`}
                  >
                    {opt.id === 'play' && (
                      <Play
                        className={`w-4 h-4 shrink-0 fill-current ${
                          isFocused ? 'text-black' : 'text-white'
                        }`}
                      />
                    )}
                    {opt.id === 'episodes' && (
                      <Layers
                        className={`w-4 h-4 shrink-0 ${isFocused ? 'text-black' : 'text-white'}`}
                      />
                    )}
                    {opt.id === 'more_like_this' && (
                      <Film
                        className={`w-4 h-4 shrink-0 ${isFocused ? 'text-black' : 'text-white'}`}
                      />
                    )}
                    {opt.id === 'about' && (
                      <Info
                        className={`w-4 h-4 shrink-0 ${isFocused ? 'text-black' : 'text-white'}`}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: EPISODES & MORE (Fixed Top Selector + Sliding Rows Below)     */}
      {/* ===================================================================== */}
      {screenMode === 'episodes' && (
        <div className="relative z-10 w-full h-full px-[52px] xl:px-16 py-10 flex gap-12 overflow-hidden animate-in fade-in duration-150">
          {/* Left Column: Show Logo + Meta + Side Jump Tabs */}
          <div className="w-[300px] xl:w-[340px] shrink-0 flex flex-col pt-3">
            <div className="w-[220px] aspect-[2.5/1] relative mb-3">
              <ShowTitleLogo
                show={currentShow}
                fillContainer={true}
                align="left"
                verticalAlign="bottom"
                noShadow={true}
              />
            </div>

            {metaParts.length > 0 && (
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-zinc-300 mb-7">
                {metaParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-zinc-500">•</span>}
                    <span>{part}</span>
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              {sideTabs.map((tab, idx) => {
                const isActiveSection = focusedSectionTabIdx === idx;
                const isTabFocused = epColumnFocus === 'seasons' && isActiveSection;
                return (
                  <button
                    key={`${tab.label}-${idx}`}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setFocusedSectionTabIdx(idx);
                      setFocusedCombinedIdx(tab.firstFlatIndex);
                      setEpColumnFocus('list');
                    }}
                    className={`w-full px-4 py-2.5 rounded-lg flex items-center justify-between gap-3 text-left text-[15px] transition-colors duration-150 cursor-pointer outline-none ${
                      isTabFocused
                        ? 'bg-white text-black font-bold'
                        : isActiveSection
                        ? 'bg-white/[0.16] text-white font-semibold'
                        : 'bg-transparent text-zinc-300 font-medium hover:text-white'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    <span
                      className={`text-[13px] shrink-0 ${
                        isTabFocused ? 'text-black/80 font-semibold' : 'text-zinc-400'
                      }`}
                    >
                      {tab.countLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Active Section Title + Fixed Top Selector Slot */}
          <div className="flex-1 h-full flex flex-col pt-3 overflow-hidden">
            {/* Section Title Directly Above Fixed Selector */}
            <div className="mb-4 shrink-0">
              <h2 className="text-[20px] xl:text-[22px] font-bold text-white tracking-tight">
                {activeEpisodeHeading}
              </h2>
            </div>

            {/* Viewport Container with Stationary White Selector Box at Top-Left */}
            <div className="relative flex-1 overflow-hidden">
              {epColumnFocus === 'list' && combinedFeedItems.length > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 left-0 w-[280px] xl:w-[308px] aspect-video rounded-[10px] border-[2.5px] border-white pointer-events-none z-20"
                />
              )}

              <div
                style={{
                  transform: `translate3d(0, -${focusedCombinedIdx * DETAIL_ROW_STRIDE}px, 0)`,
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
                className="relative will-change-transform"
              >
                {combinedFeedItems.map((item, idx) => {
                  const isPassed = idx < focusedCombinedIdx;

                  let pct = 0;
                  if (item.kind === 'episode' && item.episode) {
                    const ep = item.episode;
                    const epKey = ep.id || `s${ep.seasonNumber || 1}e${ep.episodeNumber}`;
                    const epProg = watchProgress?.episodesProgress?.[epKey];
                    const isCurrentHistoryEp =
                      watchProgress &&
                      ((watchProgress.episodeId && watchProgress.episodeId === ep.id) ||
                        (watchProgress.episodeNumber === ep.episodeNumber &&
                          (!watchProgress.seasonNumber ||
                            watchProgress.seasonNumber === ep.seasonNumber)));
                    pct =
                      epProg?.progressPercent ??
                      (isCurrentHistoryEp ? watchProgress?.progressPercent || 0 : 0);
                  }

                  return (
                    <div
                      key={`${item.kind}-${idx}-${item.title}`}
                      onClick={() => {
                        setFocusedCombinedIdx(idx);
                        if (item.kind === 'trailer' && item.trailer) {
                          onPlayTrailer?.(currentShow, item.trailer);
                        } else if (item.kind === 'episode' && item.episode) {
                          onPlayShow(currentShow, item.episode);
                        }
                      }}
                      style={{
                        height: `${DETAIL_ROW_H}px`,
                        marginBottom: `${DETAIL_ROW_GAP}px`,
                        opacity: isPassed ? 0 : idx === focusedCombinedIdx ? 1 : 0.72
                      }}
                      className="w-full max-w-[840px] flex items-center gap-6 cursor-pointer transition-opacity duration-200"
                    >
                      {/* Clean 16:9 Thumbnail Box (zero zoom animation) */}
                      <div className="relative w-[280px] xl:w-[308px] aspect-video rounded-[10px] overflow-hidden bg-zinc-900 shrink-0">
                        <MediaImage
                          src={item.thumbnailUrl}
                          fallbackTitle={item.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover object-center"
                        />
                        <div
                          className="absolute inset-x-0 bottom-0 h-1/2 pointer-events-none"
                          style={{
                            background: 'linear-gradient(0deg, rgba(0,0,0,0.75) 0%, transparent 100%)'
                          }}
                        />
                        <span className="absolute bottom-2.5 left-3 z-10 text-[13px] font-bold text-white drop-shadow-sm">
                          {item.badgeText}
                        </span>
                        {pct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-[3.5px] bg-white/30 z-10">
                            <div
                              className="h-full bg-[#e50914]"
                              style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {/* Text Details Directly on Clean Background */}
                      <div className="min-w-0 flex-1 flex flex-col justify-center">
                        <h3 className="text-[17px] font-bold text-white leading-snug truncate">
                          {item.title}
                        </h3>
                        {item.synopsis && (
                          <p className="mt-1.5 text-[14px] text-zinc-300/90 leading-snug line-clamp-3">
                            {item.synopsis}
                          </p>
                        )}
                        {item.duration && (
                          <p className="mt-1.5 text-[13px] font-medium text-zinc-400">
                            ({item.duration})
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: MORE LIKE THIS (Fixed Top Selector + Section Title Above)     */}
      {/* ===================================================================== */}
      {screenMode === 'more_like_this' && (
        <div className="relative z-10 w-full h-full px-[52px] xl:px-16 py-10 flex gap-12 overflow-hidden animate-in fade-in duration-150">
          {/* Left Column */}
          <div className="w-[300px] xl:w-[340px] shrink-0 flex flex-col pt-3">
            <div className="w-[220px] aspect-[2.5/1] relative mb-3">
              <ShowTitleLogo
                show={currentShow}
                fillContainer={true}
                align="left"
                verticalAlign="bottom"
                noShadow={true}
              />
            </div>

            {metaParts.length > 0 && (
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-zinc-300 mb-7">
                {metaParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-zinc-500">•</span>}
                    <span>{part}</span>
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="w-full px-4 py-2.5 rounded-lg bg-white/[0.16] text-white font-semibold flex items-center justify-between gap-3 text-[15px]">
              <span>More Like This</span>
              <span className="text-[13px] text-zinc-300 font-normal">
                {similarShows.length} {similarShows.length === 1 ? 'title' : 'titles'}
              </span>
            </div>
          </div>

          {/* Right Column: Section Title + Fixed Top Selector Slot */}
          <div className="flex-1 h-full flex flex-col pt-3 overflow-hidden">
            <div className="mb-4 shrink-0">
              <h2 className="text-[20px] xl:text-[22px] font-bold text-white tracking-tight">
                More Like This
              </h2>
            </div>

            <div className="relative flex-1 overflow-hidden">
              {similarShows.length > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 left-0 w-[280px] xl:w-[308px] aspect-video rounded-[10px] border-[2.5px] border-white pointer-events-none z-20"
                />
              )}

              <div
                style={{
                  transform: `translate3d(0, -${focusedSimilarIdx * DETAIL_ROW_STRIDE}px, 0)`,
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
                className="relative will-change-transform"
              >
                {similarShows.map((sim, idx) => {
                  const isPassed = idx < focusedSimilarIdx;
                  const simArt = getActiveArtwork(sim);
                  const thumb =
                    (sim.tvFeedBackdropUrl || '').trim() ||
                    (sim.desktopNormalFeed16x9Url || '').trim() ||
                    simArt?.posterLandscapeUrl ||
                    sim.posterLandscapeUrl ||
                    sim.backdropUrl ||
                    '';

                  const simRuntime =
                    sim.type === 'series'
                      ? `${sim.seasons?.length || 1} ${(sim.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
                      : sim.durationOrSeasons || 'Movie';
                  const simMeta = [sim.releaseYear, simRuntime, sim.maturityRating]
                    .filter(Boolean)
                    .join(' • ');

                  return (
                    <div
                      key={sim.id}
                      onClick={() => switchToShow(sim)}
                      style={{
                        height: `${DETAIL_ROW_H}px`,
                        marginBottom: `${DETAIL_ROW_GAP}px`,
                        opacity: isPassed ? 0 : idx === focusedSimilarIdx ? 1 : 0.72
                      }}
                      className="w-full max-w-[840px] flex items-center gap-6 cursor-pointer transition-opacity duration-200"
                    >
                      <div className="relative w-[280px] xl:w-[308px] aspect-video rounded-[10px] overflow-hidden bg-zinc-900 shrink-0">
                        <MediaImage
                          src={thumb}
                          fallbackTitle={sim.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>

                      <div className="min-w-0 flex-1 flex flex-col justify-center">
                        <h3 className="text-[17px] font-bold text-white leading-snug truncate">
                          {sim.title}
                        </h3>
                        {(sim.synopsis || sim.shortDescription) && (
                          <p className="mt-1.5 text-[14px] text-zinc-300/90 leading-snug line-clamp-3">
                            {sim.synopsis || sim.shortDescription}
                          </p>
                        )}
                        {simMeta && (
                          <p className="mt-1.5 text-[13px] font-medium text-zinc-400">
                            ({simMeta})
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: ABOUT THIS SERIES / MOVIE (Two-Column Layout: Genres / Cast / About) */}
      {/* ===================================================================== */}
      {screenMode === 'about' && (
        <div className="relative z-10 w-full h-full px-[52px] xl:px-16 py-10 flex gap-12 overflow-hidden animate-in fade-in duration-150">
          {/* Left Column: Show Logo + Meta + Side Navigation Tabs (Genres, Cast, About) */}
          <div className="w-[300px] xl:w-[340px] shrink-0 flex flex-col pt-3">
            <div className="w-[220px] aspect-[2.5/1] relative mb-3">
              <ShowTitleLogo
                show={currentShow}
                fillContainer={true}
                align="left"
                verticalAlign="bottom"
                noShadow={true}
              />
            </div>

            {metaParts.length > 0 && (
              <div className="flex items-center flex-wrap gap-2 text-[13px] font-semibold text-zinc-300 mb-7">
                {metaParts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-zinc-500">•</span>}
                    <span>{part}</span>
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              {aboutTabs.map((tab, idx) => {
                const isTabFocused = aboutTabIdx === idx;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    tabIndex={-1}
                    onClick={() => setAboutTabIdx(idx)}
                    className={`w-full px-4 py-2.5 rounded-lg flex items-center justify-between gap-3 text-left text-[15px] transition-colors duration-150 cursor-pointer outline-none ${
                      isTabFocused
                        ? 'bg-white text-black font-bold'
                        : 'bg-transparent text-zinc-300 font-medium hover:text-white'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Clean Editorial Details Panel */}
          <div
            ref={aboutContentRef}
            className="flex-1 h-full overflow-y-auto no-scrollbar pt-3 pr-6 max-w-[780px]"
          >
            {activeAboutKey === 'genres' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div>
                  <h2 className="text-[22px] font-bold text-white mb-4">Genres</h2>
                  {currentShow.genres && currentShow.genres.length > 0 ? (
                    <div className="flex flex-wrap gap-2.5">
                      {currentShow.genres.map((g) => (
                        <span
                          key={g}
                          className="px-4 py-2 rounded-full bg-white/[0.10] border border-white/15 text-[15px] font-semibold text-white"
                        >
                          {g}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-zinc-400 text-sm">No genres listed.</p>
                  )}
                </div>

                {currentShow.thisSeriesIs && currentShow.thisSeriesIs.length > 0 && (
                  <div className="pt-2">
                    <h3 className="text-[15px] font-semibold text-zinc-400 uppercase tracking-wider mb-3">
                      This {currentShow.type === 'series' ? 'Series' : 'Movie'} Is
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {currentShow.thisSeriesIs.map((tag) => (
                        <span
                          key={tag}
                          className="px-3.5 py-1.5 rounded-full bg-white/[0.06] text-[14px] font-medium text-zinc-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeAboutKey === 'cast' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <h2 className="text-[22px] font-bold text-white">Cast &amp; Crew</h2>

                {currentShow.director && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Director
                    </p>
                    <p className="text-[16px] font-semibold text-white">{currentShow.director}</p>
                  </div>
                )}

                {currentShow.cast && currentShow.cast.length > 0 ? (
                  <div className="grid grid-cols-2 xl:grid-cols-3 gap-4 pt-1">
                    {currentShow.cast.map((member, idx) => (
                      <div
                        key={`${member.name}-${idx}`}
                        className="flex items-center gap-3.5 p-2.5 rounded-xl bg-white/[0.04]"
                      >
                        <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 shrink-0">
                          {member.profileUrl ? (
                            <img
                              src={member.profileUrl}
                              alt={member.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-sm font-bold text-zinc-400">
                              {member.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-white truncate">
                            {member.name}
                          </p>
                          {member.character && (
                            <p className="text-[13px] text-zinc-400 truncate">
                              {member.character}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-zinc-400 text-sm">Cast details are unavailable.</p>
                )}
              </div>
            )}

            {activeAboutKey === 'about' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <h2 className="text-[22px] font-bold text-white">
                  About {currentShow.title}
                </h2>

                {(currentShow.synopsis || currentShow.shortDescription) && (
                  <p className="text-[16px] text-zinc-200 leading-relaxed">
                    {currentShow.synopsis || currentShow.shortDescription}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-5 pt-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Release Year
                    </p>
                    <p className="text-[15px] font-semibold text-white">
                      {currentShow.releaseYear}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Maturity Rating
                    </p>
                    <p className="text-[15px] font-semibold text-white">
                      {currentShow.maturityRating || 'NR'}
                      {currentShow.maturityDetails ? ` · ${currentShow.maturityDetails}` : ''}
                    </p>
                  </div>

                  {currentShow.imdbRating && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                        IMDb Rating
                      </p>
                      <p className="text-[15px] font-semibold text-white">
                        {currentShow.imdbRating}
                      </p>
                    </div>
                  )}

                  {currentShow.qualityBadges && currentShow.qualityBadges.length > 0 && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                        Video Quality
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {currentShow.qualityBadges.map((b) => (
                          <span
                            key={b}
                            className="px-2 py-0.5 rounded bg-white/15 text-xs font-bold text-white"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
