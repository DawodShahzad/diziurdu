import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MoreVertical } from 'lucide-react';
import { Episode, Show, DetailsOriginMeta } from '../types';
import { ShowCard } from './ShowCard';
import { MediaImage } from './MediaImage';
import { ShowTitleLogo } from './ShowTitleLogo';
import { useDeviceLayout } from '../utils/deviceLayout';

interface StartFromFirstEpisodeRowProps {
  shows: Show[];
  selectedShowIds?: string[];
  onPlayEpisode: (show: Show, episode: Episode) => void;
  onOpenDetails?: (show: Show, originMeta?: DetailsOriginMeta) => void;
  onOpenPosterActionSheet?: (show: Show) => void;
  watchlist?: string[];
  onToggleWatchlist?: (showId: string) => void;
  onIncrementPoints?: (showId: string) => void;
  desktopPopoutStyle?: 'classic' | 'overlay_red' | 'immersive_fade';
  deferInitialLoad?: boolean;
}

const getFirstEpisode = (show: Show): Episode | null => {
  if (!show.seasons || show.seasons.length === 0) return null;
  const s1 =
    show.seasons.find((s) => s.seasonNumber === 1 && s.episodes && s.episodes.length > 0) ||
    show.seasons.find((s) => s.episodes && s.episodes.length > 0);
  if (!s1 || !s1.episodes || s1.episodes.length === 0) return null;
  return (
    s1.episodes.find((ep) => ep.episodeNumber === 1) ||
    s1.episodes[0] ||
    null
  );
};

const FIRST_EP_SHUFFLE_STORAGE_KEY = 'cineflix_first_ep_random_10_v1';
const TEN_MINUTES_MS = 10 * 60 * 1000;

const fisherYatesShuffle = <T,>(arr: T[]): T[] => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

let hasStartEp1RowLoaded = false;
const cachedStartEp1Indices = new Set<number>([0, 1, 2, 3, 4]);

export const StartFromFirstEpisodeRow: React.FC<StartFromFirstEpisodeRowProps> = ({
  shows,
  selectedShowIds,
  onPlayEpisode,
  onOpenDetails,
  onOpenPosterActionSheet,
  watchlist = [],
  onToggleWatchlist,
  onIncrementPoints,
  desktopPopoutStyle = 'classic',
  deferInitialLoad = true
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { isMobile, isLandscape } = useDeviceLayout();
  const isMobileLandscape = isMobile && isLandscape;
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [navBox, setNavBox] = useState<{ top: number; height: number } | null>(null);
  const [isRowInViewport, setIsRowInViewport] = useState(hasStartEp1RowLoaded || !deferInitialLoad);
  const [loadedIndices, setLoadedIndices] = useState<Set<number>>(() => new Set(cachedStartEp1Indices));

  // Respect admin-picked selectedShowIds when provided; otherwise show 10 random series shuffled every 10 min
  const items = useMemo(() => {
    const eligibleSeries = shows.filter((s) => {
      if (s.type !== 'series') return false;
      if (s.isAvailable === false) return false;
      return Boolean(getFirstEpisode(s));
    });

    if (eligibleSeries.length === 0) return [];

    const byId = new Map<string, Show>(eligibleSeries.map((s) => [s.id, s]));
    let selectedShows: Show[] = [];

    if (Array.isArray(selectedShowIds) && selectedShowIds.length > 0) {
      selectedShows = selectedShowIds
        .map((id) => byId.get(id))
        .filter((s): s is Show => Boolean(s));
    }

    if (selectedShows.length === 0) {
      try {
        const raw = localStorage.getItem(FIRST_EP_SHUFFLE_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { timestamp?: number; ids?: string[] };
          if (
            typeof parsed.timestamp === 'number' &&
            Array.isArray(parsed.ids) &&
            Date.now() - parsed.timestamp < TEN_MINUTES_MS
          ) {
            const validFromCache = parsed.ids
              .map((id) => byId.get(id))
              .filter((s): s is Show => Boolean(s));
            if (validFromCache.length > 0) {
              selectedShows = validFromCache.slice(0, 10);
              if (selectedShows.length < 10 && eligibleSeries.length > selectedShows.length) {
                const existingIds = new Set(selectedShows.map((s) => s.id));
                const remaining = fisherYatesShuffle(
                  eligibleSeries.filter((s) => !existingIds.has(s.id))
                );
                selectedShows = [...selectedShows, ...remaining].slice(0, 10);
              }
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }
    }

    if (selectedShows.length === 0) {
      selectedShows = fisherYatesShuffle(eligibleSeries).slice(0, 10);
      try {
        localStorage.setItem(
          FIRST_EP_SHUFFLE_STORAGE_KEY,
          JSON.stringify({
            timestamp: Date.now(),
            ids: selectedShows.map((s) => s.id)
          })
        );
      } catch {
        // Ignore storage write errors
      }
    }

    return selectedShows
      .map((show) => {
        const ep = getFirstEpisode(show);
        if (!ep) return null;
        return { show, episode: ep };
      })
      .filter((item): item is { show: Show; episode: Episode } => Boolean(item));
  }, [shows, selectedShowIds]);

  // Feed-by-feed vertical gating (cached once loaded)
  useEffect(() => {
    if (isRowInViewport) {
      hasStartEp1RowLoaded = true;
      return;
    }
    const el = rowRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          hasStartEp1RowLoaded = true;
          setIsRowInViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px 0px', threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRowInViewport]);

  // Horizontal in-view card loading gating
  useEffect(() => {
    if (!isRowInViewport) return;
    const container = scrollRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setLoadedIndices((prev) => {
          let changed = false;
          const next = new Set(prev);
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              const rawIdx = (entry.target as HTMLElement).dataset.epCardIndex;
              if (rawIdx !== undefined) {
                const idx = Number(rawIdx);
                if (!next.has(idx)) {
                  next.add(idx);
                  cachedStartEp1Indices.add(idx);
                  changed = true;
                }
              }
            }
          });
          return changed ? next : prev;
        });
      },
      { root: container, rootMargin: '0px 120px 0px 120px', threshold: 0.01 }
    );

    const nodes = container.querySelectorAll('[data-ep-card-index]');
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [isRowInViewport, items.length]);

  const updateNavBox = () => {
    const el = scrollRef.current;
    const parentEl = el?.parentElement;
    if (!el || !parentEl) return;
    const thumbEl = (el.querySelector('[data-card-thumb="true"]') ||
      el.querySelector('[data-show-card="true"]')) as HTMLElement | null;
    if (!thumbEl) return;
    const parentRect = parentEl.getBoundingClientRect();
    const thumbRect = thumbEl.getBoundingClientRect();
    const height = Math.round(thumbRect.height);
    if (height > 0) {
      setNavBox({ top: Math.round(thumbRect.top - parentRect.top), height });
    }
  };

  const checkScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 10);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 10);
    updateNavBox();
  };

  useEffect(() => {
    checkScroll();
    const rafId = requestAnimationFrame(checkScroll);
    const el = scrollRef.current;
    if (!el) return () => cancelAnimationFrame(rafId);

    const handleWheel = (e: WheelEvent) => {
      if (isMobile) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      const firstCard = (el.querySelector('[data-card-thumb="true"]') || el.querySelector('[data-show-card="true"]')) as HTMLElement | null;
      if (!firstCard) return;
      const cardRect = firstCard.getBoundingClientRect();
      const y = e.clientY;
      const overhang = document.querySelector('.preview-popup') ? 160 : 0;
      if (y < cardRect.top - overhang || y > cardRect.bottom + overhang) {
        e.preventDefault();
      }
    };

    const ro = new ResizeObserver(checkScroll);
    ro.observe(el);
    const firstThumb = (el.querySelector('[data-card-thumb="true"]') || el.querySelector('[data-show-card="true"]')) as HTMLElement | null;
    if (firstThumb) ro.observe(firstThumb);
    el.addEventListener('scroll', checkScroll, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('resize', checkScroll);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      el.removeEventListener('scroll', checkScroll);
      el.removeEventListener('wheel', handleWheel);
      window.removeEventListener('resize', checkScroll);
    };
  }, [items.length, isRowInViewport, isMobile]);

  const handleScroll = (dir: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const step = el.clientWidth * 0.78;
    el.scrollBy({ left: dir === 'left' ? -step : step, behavior: 'smooth' });
  };

  if (items.length === 0) return null;

  return (
    <section
      ref={rowRef}
      data-feed-strip="true"
      className={`relative group/epstrip w-full select-none z-0 ${
        isMobileLandscape ? 'my-1.5' : 'my-2 sm:my-3'
      }`}
    >
      {/* Title tightly above row */}
      <div className="relative z-20 w-full pl-2.5 sm:pl-4 md:pl-8 xl:pl-12 pr-2.5 sm:pr-4 md:pr-8 xl:pr-12 mb-1 sm:mb-1.5">
        {!isRowInViewport ? (
          <div className="w-52 h-5 sm:h-6 rounded skeleton-wave" />
        ) : (
          <h3
            className={
              isMobileLandscape
                ? 'text-[13.5px] font-normal text-white/95 tracking-tight'
                : 'text-[15px] sm:text-base md:text-[17px] font-semibold text-white/95 tracking-tight'
            }
          >
            Start from the 1st Episode
          </h3>
        )}
      </div>

      {!isRowInViewport ? (
        <div className="flex items-start gap-2.5 sm:gap-2.5 md:gap-3 lg:gap-4 overflow-hidden pl-2.5 sm:pl-4 md:pl-8 xl:pl-12 pr-3.5 sm:pr-4 md:pr-8 xl:pr-12 py-1">
          {Array.from({ length: isMobile ? 3 : 5 }).map((_, i) => (
            <div
              key={`ep-skel-${i}`}
              className={`shrink-0 ${
                isMobile
                  ? isMobileLandscape
                    ? 'w-[240px]'
                    : 'w-[calc((100vw-24px)/1.6)]'
                  : 'w-[calc((100vw-20px)/2.12)] sm:w-[265px] md:w-[290px] lg:w-[calc((100vw-112px)/4.05)] max-w-[340px]'
              }`}
            >
              <div
                className="w-full aspect-video rounded-[8px] md:rounded-[10px] skeleton-wave"
                style={{ animationDelay: `${i * 150}ms` }}
              />
            </div>
          ))}
        </div>
      ) : isMobile ? (
        /* MOBILE LAYOUT:
           - 16:9 card sized to show 1 full card + 60% of 2nd card on screen (portrait)
           - Crisp unboxed white episode time in bottom-right with reduced bottom padding
           - Below card: show PNG logo in fixed 2.5:1 frame at 80% card width + three dots on right
           - Clicking card directly plays Episode 1 */
        <div className="relative w-full">
          <div
            ref={scrollRef}
            className="flex items-start gap-2.5 overflow-x-auto no-scrollbar pl-2.5 pr-4 py-1"
          >
            {items.map(({ show, episode }, index) => {
              const epThumb = episode.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl || '';
              const epDuration = episode.duration || '48m';
              const deferImage = !loadedIndices.has(index);

              return (
                <div
                  key={`mobile-ep1-${show.id}-${episode.id}`}
                  data-ep-card-index={index}
                  className={`shrink-0 flex flex-col ${
                    isMobileLandscape ? 'w-[250px]' : 'w-[calc((100vw-24px)/1.6)]'
                  }`}
                >
                  {/* 16:9 Episode Thumbnail Card -> Direct Play Episode 1 */}
                  <div
                    data-card-thumb="true"
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onIncrementPoints?.(show.id);
                      onPlayEpisode(show, episode);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onIncrementPoints?.(show.id);
                        onPlayEpisode(show, episode);
                      }
                    }}
                    className="relative w-full aspect-video rounded-[8px] overflow-hidden bg-[#181818] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <MediaImage
                      src={epThumb}
                      fallbackTitle={show.title}
                      deferLoad={deferImage}
                      skeletonDelayMs={index * 120}
                      className="w-full h-full object-cover"
                    />
                    {/* Subtle bottom edge vignette so white duration stays readable without a box */}
                    <div
                      className="absolute inset-x-0 bottom-0 h-10 pointer-events-none z-10"
                      style={{
                        background:
                          'linear-gradient(to top, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)'
                      }}
                    />
                    {/* Episode Duration bottom-right without any background color */}
                    <span className="absolute bottom-1 right-2 z-20 pointer-events-none text-[13px] font-semibold text-white leading-none tracking-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                      {epDuration}
                    </span>
                  </div>

                  {/* Below Card: Show Logo Frame (+15% width, -15% height, non-2.5:1, zero left spacing, equal top & bottom spacing) + Three Dots on Right */}
                  <div className="flex items-center justify-between gap-1.5 py-1.5 pl-0 pr-0">
                    <div
                      onClick={() => {
                        onIncrementPoints?.(show.id);
                        onPlayEpisode(show, episode);
                      }}
                      className="relative flex-1 min-w-0 max-w-[92%] h-[50px] overflow-hidden flex items-center justify-start cursor-pointer"
                    >
                      <ShowTitleLogo
                        show={show}
                        fillContainer={true}
                        align="left"
                        verticalAlign="center"
                        noShadow={true}
                        isSmall={true}
                        fallbackSize="xs"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenPosterActionSheet) {
                          onOpenPosterActionSheet(show);
                        } else if (onOpenDetails) {
                          onOpenDetails(show);
                        }
                      }}
                      className="p-1.5 -mr-1.5 text-zinc-400 hover:text-white active:scale-90 transition-all cursor-pointer shrink-0"
                      aria-label={`More options for ${show.title}`}
                    >
                      <MoreVertical className="w-4.5 h-4.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* DESKTOP & TABLET LAYOUT: clicking card directly plays Episode 1 */
        <div className="relative w-full">
          {canScrollLeft && (
            <button
              onClick={() => handleScroll('left')}
              aria-label="Scroll left"
              style={{
                top: navBox ? `${navBox.top}px` : '4px',
                height: navBox ? `${navBox.height}px` : 'calc(100% - 8px)',
                background: 'linear-gradient(to right, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.42) 45%, rgba(0, 0, 0, 0.14) 76%, rgba(0, 0, 0, 0) 100%)'
              }}
              className="group/nav absolute left-0 z-30 w-12 sm:w-14 md:w-16 rounded-none text-white flex items-center justify-start pl-1.5 sm:pl-2 cursor-pointer border-0 opacity-0 group-hover/epstrip:opacity-100 transition-opacity duration-200 select-none"
            >
              <ChevronLeft className="w-8 h-8 stroke-[2.5] drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)] group-active/nav:scale-75 transition-transform duration-100" />
            </button>
          )}

          {canScrollRight && (
            <button
              onClick={() => handleScroll('right')}
              aria-label="Scroll right"
              style={{
                top: navBox ? `${navBox.top}px` : '4px',
                height: navBox ? `${navBox.height}px` : 'calc(100% - 8px)',
                background: 'linear-gradient(to left, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.42) 45%, rgba(0, 0, 0, 0.14) 76%, rgba(0, 0, 0, 0) 100%)'
              }}
              className="group/nav absolute right-0 z-30 w-12 sm:w-14 md:w-16 rounded-none text-white flex items-center justify-end pr-1.5 sm:pr-2 cursor-pointer border-0 opacity-0 group-hover/epstrip:opacity-100 transition-opacity duration-200 select-none"
            >
              <ChevronRight className="w-8 h-8 stroke-[2.5] drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)] group-active/nav:scale-75 transition-transform duration-100" />
            </button>
          )}

          <div
            ref={scrollRef}
            className="flex items-start gap-2 sm:gap-2.5 md:gap-3 lg:gap-4 overflow-x-auto no-scrollbar pl-2.5 sm:pl-4 md:pl-8 xl:pl-12 pr-3.5 sm:pr-4 md:pr-8 xl:pr-12 py-1"
          >
            {items.map(({ show, episode }, index) => {
              const epThumb = episode.thumbnailUrl || show.posterLandscapeUrl || show.backdropUrl || '';
              const epDuration = episode.duration || '48m';
              const deferImage = !loadedIndices.has(index);

              return (
                <div
                  key={`ep1-${show.id}-${episode.id}`}
                  data-ep-card-index={index}
                  className="shrink-0"
                >
                  <ShowCard
                    show={show}
                    isFirst={index === 0}
                    isLast={index === items.length - 1}
                    isInWatchlist={watchlist.includes(show.id)}
                    onToggleWatchlist={(id) => onToggleWatchlist?.(id)}
                    onOpenDetails={(s, meta) => {
                      if (onOpenDetails) {
                        onOpenDetails(s, meta);
                      } else {
                        onPlayEpisode(s, episode);
                      }
                    }}
                    onPlay={(s) => onPlayEpisode(s, episode)}
                    onIncrementPoints={(id) => onIncrementPoints?.(id)}
                    customPopoutPreviewUrl={show.firstEpisodeTrailerUrl}
                    disableVideoPreview={!show.firstEpisodeTrailerUrl?.trim()}
                    directPlayOnClick={true}
                    popoutStyle={desktopPopoutStyle}
                    customPosterUrl={epThumb}
                    durationChip={epDuration}
                    showOverlayLogoOnCard={true}
                    deferImageLoad={deferImage}
                    skeletonDelayMs={index * 150}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
