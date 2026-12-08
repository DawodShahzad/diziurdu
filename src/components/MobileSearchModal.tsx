import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Show, AdminSettings, CategoryItem, ManagedGenreItem } from '../types';
import { Search, ChevronLeft, ChevronRight, X, MoreVertical, SlidersHorizontal, Check } from 'lucide-react';
import { MediaImage } from './MediaImage';
import { SearchAdCard } from './SearchAdCard';
import { DEFAULT_GENRES, GenreItem } from './BrowseByGenreRow';
import { useDeviceLayout } from '../utils/deviceLayout';
import { isShowAvailableToWatch } from '../utils/episodeLabel';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';
import { useSheetDragDismiss } from '../utils/useSheetDragDismiss';

const SEARCH_HISTORY_STORAGE_KEY = 'cineflix_mobile_search_history_v1';
const MAX_SEARCH_HISTORY = 12;

type ContentTypeFilter = 'all' | 'movie' | 'series';
type AvailabilityFilter = 'all' | 'available' | 'unavailable';

interface MobileSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  shows: Show[];
  categories?: CategoryItem[];
  managedGenres?: ManagedGenreItem[];
  watchlist?: string[];
  onToggleWatchlist?: (showId: string) => void;
  onOpenDetails: (show: Show) => void;
  onPlayShow: (show: Show) => void;
  onOpenPosterActionSheet?: (show: Show) => void;
  onSelectGenre?: (genre: GenreItem) => void;
  initialQuery?: string;
  onQueryChange?: (q: string) => void;
  adminSettings?: AdminSettings;
  onNavigateInternal?: (path: string) => void;
}

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, MAX_SEARCH_HISTORY);
    }
  } catch {}
  return [];
}

function saveSearchHistory(items: string[]) {
  try {
    localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_SEARCH_HISTORY)));
  } catch {}
}

export const MobileSearchModal: React.FC<MobileSearchModalProps> = ({
  isOpen,
  onClose,
  shows,
  categories = [],
  managedGenres,
  onOpenDetails,
  onOpenPosterActionSheet,
  onSelectGenre,
  initialQuery = '',
  onQueryChange,
  adminSettings,
  onNavigateInternal
}) => {
  const { isMobile, isLandscape } = useDeviceLayout();
  const isMobileLandscape = isMobile && isLandscape;

  const [query, setQuery] = useState<string>(initialQuery);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(Boolean(initialQuery?.trim()));
  const [activeGenreKeywords, setActiveGenreKeywords] = useState<string[] | null>(null);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const [typeFilter, setTypeFilter] = useState<ContentTypeFilter>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState<boolean>(false);
  const filterSheetDrag = useSheetDragDismiss({
    isOpen: isFilterSheetOpen,
    onDismiss: () => setIsFilterSheetOpen(false)
  });
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [randomSearchAdIdx, setRandomSearchAdIdx] = useState<number>(() => Math.floor(Math.random() * 6));
  const [recSeed, setRecSeed] = useState<number>(() => Math.floor(Math.random() * 1000000));

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollYRef = useRef<number>(0);

  // Sync external initialQuery if opened with a deep link search query
  useEffect(() => {
    if (isOpen && initialQuery && initialQuery !== query) {
      setQuery(initialQuery);
      setIsSubmitted(true);
      setIsInputFocused(false);
    }
  }, [isOpen, initialQuery]);

  // Track virtual keyboard height via visualViewport so scrollable lists clear the lifted bottom navbar + keyboard
  useEffect(() => {
    if (!isOpen || isMobileLandscape || typeof window === 'undefined' || !window.visualViewport) {
      setKeyboardOffset(0);
      return;
    }

    const vv = window.visualViewport;
    const handleViewportUpdate = () => {
      const rawOffset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardOffset(rawOffset > 90 ? rawOffset : 0);
    };

    handleViewportUpdate();
    vv.addEventListener('resize', handleViewportUpdate);
    vv.addEventListener('scroll', handleViewportUpdate);
    window.addEventListener('resize', handleViewportUpdate);
    return () => {
      vv.removeEventListener('resize', handleViewportUpdate);
      vv.removeEventListener('scroll', handleViewportUpdate);
      window.removeEventListener('resize', handleViewportUpdate);
    };
  }, [isOpen, isMobileLandscape]);

  // Body scroll lock while open (IMPORTANT: do NOT auto-focus input on open so Idle state displays first!)
  useEffect(() => {
    if (isOpen) {
      setRandomSearchAdIdx(Math.floor(Math.random() * 6));
      setRecSeed(Math.floor(Math.random() * 1000000));
      setSearchHistory(loadSearchHistory());
      setIsFilterSheetOpen(false);
      setTypeFilter('all');
      setAvailabilityFilter('all');

      if (!initialQuery?.trim()) {
        setIsInputFocused(false);
        setIsSubmitted(false);
        setActiveGenreKeywords(null);
      }

      scrollYRef.current = window.scrollY;
      const scrollY = window.scrollY;
      document.body.dataset.mobileSearchScrollY = String(scrollY);
      acquireScrollLock();
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';

      return () => {
        const stored = document.body.dataset.mobileSearchScrollY;
        const targetY = stored !== undefined && stored !== '' ? parseInt(stored, 10) : scrollYRef.current;
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        delete document.body.dataset.mobileSearchScrollY;
        releaseScrollLock();
        if (typeof targetY === 'number' && !isNaN(targetY)) {
          window.scrollTo(0, targetY);
        }
      };
    } else {
      setQuery('');
      setIsInputFocused(false);
      setIsSubmitted(false);
      setActiveGenreKeywords(null);
      setIsFilterSheetOpen(false);
    }
  }, [isOpen]);

  // Periodically rotate mobile search recommendations while browsing idle state so they evolve over time
  useEffect(() => {
    if (!isOpen || query.trim() || isSubmitted || activeGenreKeywords) return;
    const timer = window.setInterval(() => {
      setRecSeed(Math.floor(Math.random() * 1000000));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isOpen, query, isSubmitted, activeGenreKeywords]);

  const randomRecommendedShows = useMemo(() => {
    const pool = [...shows];
    let state = (recSeed ^ 0x9e3779b9) >>> 0;
    const nextRand = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return pool.slice(0, 8);
  }, [shows, recSeed]);

  const addHistoryTerm = (rawTerm: string) => {
    const clean = rawTerm.trim();
    if (!clean) return;
    setSearchHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        MAX_SEARCH_HISTORY
      );
      saveSearchHistory(next);
      return next;
    });
  };

  const removeHistoryTerm = (term: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item !== term);
      saveSearchHistory(next);
      return next;
    });
  };

  const updateQuery = (next: string, submitted = false, genreKeywords: string[] | null = null) => {
    setQuery(next);
    setIsSubmitted(submitted);
    setActiveGenreKeywords(genreKeywords);
    onQueryChange?.(next);
  };

  const commitSearch = (term: string, genreKeywords: string[] | null = null) => {
    const clean = term.trim();
    if (!clean) return;
    addHistoryTerm(clean);
    updateQuery(clean, true, genreKeywords);
    setIsInputFocused(false);
    setTypeFilter('all');
    setAvailabilityFilter('all');
    inputRef.current?.blur();
  };

  const handleBackToIdle = () => {
    setQuery('');
    setIsSubmitted(false);
    setIsInputFocused(false);
    setActiveGenreKeywords(null);
    setTypeFilter('all');
    setAvailabilityFilter('all');
    onQueryChange?.('');
    inputRef.current?.blur();
  };

  // Horizontal Genres list matching Home Page BrowseByGenreRow
  const displayGenres: GenreItem[] = useMemo(() => {
    if (managedGenres && managedGenres.length > 0) {
      return managedGenres
        .filter((g) => g.enabled !== false)
        .map((g) => ({
          id: g.id,
          name: g.name,
          displayName: g.displayName || g.name.toUpperCase(),
          imageUrl:
            g.imageUrl ||
            'https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=600&q=80',
          keywords: g.keywords && g.keywords.length > 0 ? g.keywords : [g.name.toLowerCase()],
          enabled: g.enabled !== false
        }));
    }

    const list: GenreItem[] = DEFAULT_GENRES.map((g) => ({ ...g }));
    if (categories && categories.length > 0) {
      categories.forEach((cat) => {
        const found = list.find(
          (g) =>
            g.name.toLowerCase() === cat.name.toLowerCase() ||
            cat.name.toLowerCase().includes(g.name.toLowerCase()) ||
            g.name.toLowerCase().includes(cat.name.toLowerCase())
        );
        if (found && cat.imageUrl) {
          found.imageUrl = cat.imageUrl;
        } else if (!found) {
          list.push({
            id: cat.id,
            name: cat.name,
            displayName: cat.name.toUpperCase(),
            imageUrl:
              cat.imageUrl ||
              'https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=600&q=80',
            keywords: cat.genreKeywords || [cat.name.toLowerCase()]
          });
        }
      });
    }
    return list;
  }, [categories, managedGenres]);

  // All search candidates for top-3 text suggestions while typing
  const textSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as string[];

    const sortedShows = [...shows].sort((a, b) => (b.points || 0) - (a.points || 0));
    const seen = new Set<string>();
    const startsWithList: string[] = [];
    const containsList: string[] = [];

    const consider = (raw?: string) => {
      if (!raw) return;
      const clean = raw.trim();
      const lower = clean.toLowerCase();
      if (!clean || seen.has(lower)) return;
      if (lower.startsWith(q)) {
        seen.add(lower);
        startsWithList.push(clean);
      } else if (lower.includes(q)) {
        seen.add(lower);
        containsList.push(clean);
      }
    };

    sortedShows.forEach((s) => {
      consider(s.title);
      consider(s.turkishTitle);
      s.supportingTitles?.forEach(consider);
    });
    sortedShows.forEach((s) => {
      s.genres?.forEach(consider);
      s.categories?.forEach(consider);
      s.cast?.slice(0, 3).forEach((c) => consider(c.name));
    });

    return [...startsWithList, ...containsList].slice(0, 3);
  }, [query, shows]);

  // Raw query matches (supports genre keyword sets or text search across title/turkishTitle/cast/genres/categories/supportingTitles)
  const rawMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as Show[];

    const matches = shows.filter((s) => {
      if (activeGenreKeywords && activeGenreKeywords.length > 0) {
        const lowerGenres = s.genres.map((g) => g.toLowerCase());
        const lowerCats = (s.categories || []).map((c) => c.toLowerCase());
        const kwMatch = activeGenreKeywords.some(
          (kw) =>
            lowerGenres.some((g) => g.includes(kw.toLowerCase())) ||
            lowerCats.some((c) => c.includes(kw.toLowerCase()))
        );
        if (kwMatch) return true;
      }

      const titleMatch = s.title.toLowerCase().includes(q);
      const turkishTitleMatch = Boolean(s.turkishTitle && s.turkishTitle.toLowerCase().includes(q));
      const castMatch = s.cast.some(
        (c) => c.name.toLowerCase().includes(q) || c.character.toLowerCase().includes(q)
      );
      const genreMatch = s.genres.some((g) => g.toLowerCase().includes(q));
      const categoryMatch = Boolean(s.categories && s.categories.some((c) => c.toLowerCase().includes(q)));
      const supportingMatch = Boolean(
        s.supportingTitles && s.supportingTitles.some((st) => st.toLowerCase().includes(q))
      );
      return titleMatch || turkishTitleMatch || castMatch || genreMatch || categoryMatch || supportingMatch;
    });

    matches.sort((a, b) => {
      const aExact = a.title.toLowerCase() === q || a.turkishTitle?.toLowerCase() === q;
      const bExact = b.title.toLowerCase() === q || b.turkishTitle?.toLowerCase() === q;
      if (aExact && !bExact) return -1;
      if (!aExact && bExact) return 1;
      const aStarts = a.title.toLowerCase().startsWith(q);
      const bStarts = b.title.toLowerCase().startsWith(q);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return (b.points || 0) - (a.points || 0);
    });

    return matches;
  }, [query, shows, activeGenreKeywords]);

  // Filtered matches for Submitted Results state
  const filteredResults = useMemo(() => {
    return rawMatches.filter((s) => {
      if (typeFilter !== 'all' && s.type !== typeFilter) return false;
      if (availabilityFilter === 'available' && !isShowAvailableToWatch(s)) return false;
      if (availabilityFilter === 'unavailable' && isShowAvailableToWatch(s)) return false;
      return true;
    });
  }, [rawMatches, typeFilter, availabilityFilter]);

  // Horizontal recommendation rows in State 4 (Submitted Results):
  // Row 1: Similar to <Top Match> (or Similar titles)
  // Row 2: <Top Match> viewers also watched (or Viewers also watched)
  const { primaryAnchorTitle, similarShows, alsoWatchedShows } = useMemo(() => {
    const anchor = filteredResults[0] || rawMatches[0] || null;
    const excludedIds = new Set(filteredResults.slice(0, 6).map((s) => s.id));
    if (anchor) excludedIds.add(anchor.id);

    const anchorGenres = new Set((anchor?.genres || []).map((g) => g.toLowerCase()));
    const anchorCast = new Set((anchor?.cast || []).map((c) => c.name.toLowerCase()));

    const scoredPool = shows
      .filter((s) => !excludedIds.has(s.id))
      .map((s) => {
        let score = 0;
        s.genres.forEach((g) => {
          if (anchorGenres.has(g.toLowerCase())) score += 3;
        });
        s.cast.forEach((c) => {
          if (anchorCast.has(c.name.toLowerCase())) score += 4;
        });
        if (anchor && s.type === anchor.type) score += 1.5;
        score += (s.points || 0) * 0.04;
        return { show: s, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((x) => x.show);

    const similar = scoredPool.slice(0, 10);
    const similarIds = new Set(similar.map((s) => s.id));
    const alsoWatched = [...shows]
      .filter((s) => !similarIds.has(s.id) && (!anchor || s.id !== anchor.id))
      .sort((a, b) => (b.imdbRating || 0) * 10 + (b.points || 0) - ((a.imdbRating || 0) * 10 + (a.points || 0)))
      .slice(0, 10);

    return {
      primaryAnchorTitle: anchor?.title || query.trim(),
      similarShows: similar,
      alsoWatchedShows: alsoWatched
    };
  }, [filteredResults, rawMatches, shows, query]);

  const activeFilterCount = (typeFilter !== 'all' ? 1 : 0) + (availabilityFilter !== 'all' ? 1 : 0);

  // Determine exact visual state (1: Idle, 2: Focused History, 3: Typing, 4: Submitted Results)
  const searchState: 'idle' | 'history' | 'typing' | 'results' =
    query.trim() === ''
      ? isInputFocused
        ? 'history'
        : 'idle'
      : isSubmitted
      ? 'results'
      : 'typing';

  const formatShowMetaText = (show: Show) => {
    const year = show.releaseYear ? show.releaseYear.split('-')[0].trim() : '';
    const extra =
      show.durationOrSeasons?.trim() ||
      (show.type === 'series'
        ? `${show.seasons?.length || 1} ${(show.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
        : '');
    return [year, extra].filter(Boolean).join('  ');
  };

  const renderLandscapeResultCard = (show: Show) => {
    const ratingBadge = show.maturityRating?.trim();
    const metaText = formatShowMetaText(show);

    return (
      <div
        key={show.id}
        data-show-id={show.id}
        onClick={() => {
          onClose();
          onOpenDetails(show);
        }}
        className="flex items-start gap-3 py-2 cursor-pointer active:opacity-80 transition-opacity"
      >
        {/* 16:9 Landscape Thumbnail */}
        <div className="w-[140px] sm:w-[158px] aspect-video rounded-[8px] overflow-hidden shrink-0 bg-[#181920]">
          <MediaImage
            src={show.posterLandscapeUrl || show.backdropUrl || show.posterVerticalUrl}
            fallbackTitle={show.title}
            fallbackClassName="w-full h-full bg-[#181920] flex items-center justify-center p-2 text-center select-none"
            fallbackTextClassName="text-white/90 font-semibold text-xs leading-tight line-clamp-2"
            className="w-full h-full object-cover"
          />
        </div>

        {/* Title + Age Rating Badge + Year / Duration */}
        <div className="flex-1 min-w-0 pt-0.5">
          <p className="text-[15px] font-bold text-white leading-snug line-clamp-2">{show.title}</p>
          <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
            {ratingBadge && (
              <span className="inline-flex items-center justify-center px-1.5 py-[2px] rounded-[4px] bg-[#2f323a] text-white/95 text-[10.5px] font-bold leading-none shrink-0">
                {ratingBadge}
              </span>
            )}
            {metaText && <span className="text-[13px] text-zinc-400 font-normal truncate">{metaText}</span>}
          </div>
        </div>

        {/* Three Dots Menu Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenPosterActionSheet) {
              onOpenPosterActionSheet(show);
            } else {
              onClose();
              onOpenDetails(show);
            }
          }}
          className="p-1.5 -mr-1.5 text-zinc-300 hover:text-white active:scale-90 transition-transform cursor-pointer shrink-0"
          aria-label={`More options for ${show.title}`}
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>
    );
  };

  if (!isOpen) return null;

  const showLeftBackChevronInBox = searchState === 'history' || searchState === 'typing';
  const showRightClearInBox = query.trim().length > 0 && (searchState === 'typing' || searchState === 'results');

  return (
    <div
      className={`fixed top-0 right-0 bottom-0 ${
        isMobileLandscape ? 'left-14' : 'left-0'
      } z-50 bg-black flex flex-col animate-in fade-in duration-150 overscroll-contain`}
      onTouchMove={(e) => {
        e.stopPropagation();
      }}
    >
      {/* Top Header + Search Input (Matches Prime-style mobile search reference screenshots) */}
      <div className="px-4 pt-[max(env(safe-area-inset-top),14px)] pb-3 bg-black sticky top-0 z-20 shrink-0">
        {/* Bold "Search" Heading */}
        <h1 className="text-[26px] font-black text-white tracking-tight leading-none mb-3.5 select-none">
          Search
        </h1>

        {/* Dark Rounded Search Input Box (NO mic button) */}
        <div className="w-full h-[46px] flex items-center bg-[#2c2e35] border border-white/[0.12] rounded-[8px] px-3 gap-2.5">
          {showLeftBackChevronInBox ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleBackToIdle}
              className="p-1 -ml-1 text-zinc-300 hover:text-white active:scale-90 transition-transform cursor-pointer shrink-0"
              aria-label="Back to search home"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.2]" />
            </button>
          ) : searchState === 'idle' ? (
            <Search className="w-5 h-5 text-zinc-300 shrink-0 stroke-[2]" />
          ) : null}

          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            value={query}
            onFocus={() => {
              setIsInputFocused(true);
              if (isSubmitted) {
                setIsSubmitted(false);
              }
            }}
            onChange={(e) => {
              const nextVal = e.target.value;
              setIsInputFocused(true);
              updateQuery(nextVal, false, null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                e.preventDefault();
                commitSearch(query, null);
              }
            }}
            placeholder="Search by actor, title.."
            className="flex-1 min-w-0 bg-transparent text-white placeholder-zinc-400 text-[15.5px] font-normal outline-none"
          />

          {showRightClearInBox && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                updateQuery('', false, null);
                setIsInputFocused(true);
                inputRef.current?.focus();
              }}
              className="p-1 -mr-1 text-zinc-300 hover:text-white active:scale-90 transition-transform cursor-pointer shrink-0"
              aria-label="Clear search"
            >
              <X className="w-5 h-5 stroke-[2]" />
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Content Area (adapts padding when virtual keyboard + lifted navbar are visible) */}
      <div
        style={{
          paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 88}px` : '108px'
        }}
        className="flex-1 overflow-y-auto no-scrollbar overscroll-contain touch-pan-y bg-black"
      >
        {/* ===================================================================== */}
        {/* STATE 1: IDLE — Horizontal Genres Row + 30%-larger 16:9 Recommended   */}
        {/* ===================================================================== */}
        {searchState === 'idle' && (
          <div className="pt-2 space-y-6">
            {/* Horizontal Genres Row (matches Home Page BrowseByGenreRow card styling) */}
            <section className="w-full select-none">
              <div className="px-4 mb-2.5">
                <h2 className="text-[18px] font-bold text-white tracking-tight">Genres</h2>
              </div>
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar px-4 py-0.5 scroll-smooth">
                {displayGenres.map((genre) => {
                  const showLabelAndGlare = adminSettings?.genreCardsShowLabelAndGlareMobile !== false;
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      onClick={() => {
                        if (onSelectGenre) {
                          onSelectGenre(genre);
                        } else {
                          commitSearch(genre.name, genre.keywords);
                        }
                      }}
                      className="relative aspect-square w-[calc((100vw-2rem)/3.22)] sm:w-[138px] max-w-[160px] shrink-0 rounded-lg overflow-hidden bg-[#181818] border-0 cursor-pointer shadow-lg active:scale-95 transition-transform"
                    >
                      <MediaImage
                        src={genre.imageUrl}
                        fallbackTitle={genre.displayName}
                        hideFallback={true}
                        className="w-full h-full object-cover"
                      />
                      {showLabelAndGlare && (
                        <>
                          <div className="absolute inset-0 bg-black/50" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/40" />
                          <div className="absolute inset-0 flex items-center justify-center p-2.5 text-center">
                            <span className="text-white font-bold text-xs xs:text-sm tracking-wider uppercase drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] line-clamp-2 leading-tight">
                              {genre.displayName}
                            </span>
                          </div>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Recommended For You (Old 16:9 mini card style with 30% larger thumbnail) */}
            <section className="px-4">
              <h2 className="text-[18px] font-bold text-white tracking-tight mb-3">
                Recommended For You
              </h2>
              <div className="space-y-2.5">
                {(() => {
                  const recShows = randomRecommendedShows;
                  const canShowSearchAd = Boolean(
                    adminSettings?.searchAdEnabled &&
                      (adminSettings.searchAdLayouts || ['desktop', 'laptop', 'tablet', 'mobile']).includes('mobile') &&
                      (adminSettings.searchAdTitle?.trim() ||
                        adminSettings.searchAdImageUrl?.trim() ||
                        adminSettings.searchAdSubtitle?.trim())
                  );
                  const adPos = canShowSearchAd ? Math.min(recShows.length, randomSearchAdIdx) : -1;
                  const items: React.ReactNode[] = [];

                  recShows.forEach((show, idx) => {
                    if (idx === adPos) {
                      items.push(
                        <SearchAdCard
                          key="mobile-search-rec-ad"
                          variant="mobile_row"
                          imageUrl={adminSettings?.searchAdImageUrl}
                          badgeText={adminSettings?.searchAdBadgeText || 'Ad'}
                          title={adminSettings?.searchAdTitle}
                          subtitle={adminSettings?.searchAdSubtitle}
                          buttonUrl={adminSettings?.searchAdButtonUrl}
                          onNavigateInternal={(path) => {
                            onClose();
                            onNavigateInternal?.(path);
                          }}
                        />
                      );
                    }

                    items.push(
                      <div
                        key={show.id}
                        data-show-id={show.id}
                        onClick={() => {
                          onClose();
                          onOpenDetails(show);
                        }}
                        className="flex items-center gap-3 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] cursor-pointer transition-all active:scale-[0.99]"
                      >
                        {/* 16:9 Thumbnail — 30% larger than old w-24 h-14 (96x56 -> 126x71) */}
                        <div className="w-[126px] aspect-video rounded-md overflow-hidden shrink-0 bg-zinc-900">
                          <MediaImage
                            src={show.posterLandscapeUrl || show.backdropUrl}
                            fallbackTitle={show.title}
                            fallbackClassName="w-full h-full bg-[#181818] flex items-center justify-center p-1.5 text-center select-none"
                            fallbackTextClassName="text-white/95 font-semibold text-[11px] leading-tight line-clamp-2 break-words font-sans"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[14.5px] font-semibold text-white truncate">{show.title}</p>
                          <p className="text-xs text-zinc-400 mt-0.5 truncate">
                            {show.releaseYear.split('-')[0]} • {show.genres[0] || 'Drama'}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-500 mr-0.5 shrink-0" />
                      </div>
                    );
                  });

                  if (canShowSearchAd && adPos >= recShows.length) {
                    items.push(
                      <SearchAdCard
                        key="mobile-search-rec-ad"
                        variant="mobile_row"
                        imageUrl={adminSettings?.searchAdImageUrl}
                        badgeText={adminSettings?.searchAdBadgeText || 'Ad'}
                        title={adminSettings?.searchAdTitle}
                        subtitle={adminSettings?.searchAdSubtitle}
                        buttonUrl={adminSettings?.searchAdButtonUrl}
                        onNavigateInternal={(path) => {
                          onClose();
                          onNavigateInternal?.(path);
                        }}
                      />
                    );
                  }

                  return items;
                })()}
              </div>
            </section>
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 2: INPUT FOCUSED (EMPTY QUERY) — Search History List            */}
        {/* ===================================================================== */}
        {searchState === 'history' && (
          <div className="px-4 pt-1">
            {searchHistory.length > 0 ? (
              <div>
                {searchHistory.map((term) => (
                  <div
                    key={term}
                    className="flex items-center justify-between py-3.5 border-b border-white/20"
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commitSearch(term, null)}
                      className="flex-1 text-left text-[16px] font-normal text-white truncate pr-3 cursor-pointer"
                    >
                      {term}
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => removeHistoryTerm(term)}
                      className="p-1 -mr-1 text-zinc-400 hover:text-white active:scale-90 transition-transform cursor-pointer shrink-0"
                      aria-label={`Remove ${term} from search history`}
                    >
                      <X className="w-5 h-5 stroke-[1.8]" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center">
                <p className="text-sm text-zinc-500">No recent searches</p>
              </div>
            )}
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 3: TYPING — Top 3 Text Suggestions + Live 16:9 Title Cards      */}
        {/* ===================================================================== */}
        {searchState === 'typing' && (
          <div className="px-4 pt-1 space-y-2">
            {/* Top 3 clickable text suggestions */}
            {textSuggestions.length > 0 && (
              <div className="pb-1">
                {textSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitSearch(suggestion, null)}
                    className="w-full text-left py-2.5 text-[16px] font-normal text-zinc-300 hover:text-white active:opacity-75 transition-colors cursor-pointer truncate"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}

            {/* Matching 16:9 landscape title cards */}
            {rawMatches.length > 0 ? (
              <div className="space-y-1.5">
                {rawMatches.slice(0, 20).map((show) => renderLandscapeResultCard(show))}
              </div>
            ) : (
              <div className="py-12 text-center text-zinc-400">
                <p className="text-base font-semibold text-white">No results found for &quot;{query}&quot;</p>
                <p className="text-xs text-zinc-500 mt-1">
                  Try searching with a different actor, genre, or title.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 4: SUBMITTED RESULTS — Results + Filter + Horizontal 16:9 Feeds */}
        {/* ===================================================================== */}
        {searchState === 'results' && (
          <div className="pt-2 space-y-6">
            {/* Results Header + Filter Pill Button */}
            <div className="px-4 flex items-center justify-between gap-3">
              <h2 className="text-[22px] font-extrabold text-white tracking-tight">Results</h2>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(true)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[14px] font-semibold transition-colors cursor-pointer active:scale-95 ${
                  activeFilterCount > 0
                    ? 'bg-white text-black'
                    : 'bg-[#2c2e35] hover:bg-[#383b44] text-white'
                }`}
              >
                <span>Filter</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-black text-white text-[11px] font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Active Filter Summary Chips (if filters applied) */}
            {activeFilterCount > 0 && (
              <div className="px-4 -mt-3 flex items-center flex-wrap gap-2">
                {typeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setTypeFilter('all')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 text-white text-xs font-medium cursor-pointer"
                  >
                    <span>{typeFilter === 'movie' ? 'Movies' : 'Series'}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {availabilityFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setAvailabilityFilter('all')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 text-white text-xs font-medium cursor-pointer"
                  >
                    <span>{availabilityFilter === 'available' ? 'Available to Watch' : 'Not Available'}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Vertical 16:9 Results Cards */}
            <div className="px-4">
              {filteredResults.length > 0 ? (
                <div className="space-y-1.5">
                  {filteredResults.slice(0, 24).map((show) => renderLandscapeResultCard(show))}
                </div>
              ) : (
                <div className="py-10 text-center text-zinc-400">
                  <p className="text-base font-semibold text-white">No matching titles found</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    {activeFilterCount > 0
                      ? 'Try clearing or adjusting your active filters.'
                      : `No results found for "${query}".`}
                  </p>
                </div>
              )}
            </div>

            {/* Horizontal 16:9 Feed Row 1: Similar to <title> (ONLY when matching results exist) */}
            {rawMatches.length > 0 && filteredResults.length > 0 && similarShows.length > 0 && (
              <section className="w-full select-none">
                <div className="px-4 mb-2.5">
                  <h3 className="text-[15.5px] font-medium text-zinc-300 tracking-tight truncate">
                    {primaryAnchorTitle ? `Similar to ${primaryAnchorTitle}` : 'Similar titles'}
                  </h3>
                </div>
                <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar px-4 py-0.5 scroll-smooth">
                  {similarShows.map((s) => (
                    <div
                      key={`sim-${s.id}`}
                      data-show-id={s.id}
                      onClick={() => {
                        onClose();
                        onOpenDetails(s);
                      }}
                      className="w-[172px] sm:w-[196px] shrink-0 cursor-pointer active:scale-95 transition-transform"
                    >
                      <div className="w-full aspect-video rounded-[8px] overflow-hidden bg-[#181920]">
                        <MediaImage
                          src={s.posterLandscapeUrl || s.backdropUrl || s.posterVerticalUrl}
                          fallbackTitle={s.title}
                          fallbackClassName="w-full h-full bg-[#181920] flex items-center justify-center p-2 text-center select-none"
                          fallbackTextClassName="text-white/90 font-semibold text-xs leading-tight line-clamp-2"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Horizontal 16:9 Feed Row 2: <title> viewers also watched (ONLY when matching results exist) */}
            {rawMatches.length > 0 && filteredResults.length > 0 && alsoWatchedShows.length > 0 && (
              <section className="w-full select-none">
                <div className="px-4 mb-2.5">
                  <h3 className="text-[15.5px] font-medium text-zinc-300 tracking-tight truncate">
                    {primaryAnchorTitle ? `${primaryAnchorTitle} viewers also watched` : 'Viewers also watched'}
                  </h3>
                </div>
                <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar px-4 py-0.5 scroll-smooth">
                  {alsoWatchedShows.map((s) => (
                    <div
                      key={`also-${s.id}`}
                      data-show-id={s.id}
                      onClick={() => {
                        onClose();
                        onOpenDetails(s);
                      }}
                      className="w-[172px] sm:w-[196px] shrink-0 cursor-pointer active:scale-95 transition-transform"
                    >
                      <div className="w-full aspect-video rounded-[8px] overflow-hidden bg-[#181920]">
                        <MediaImage
                          src={s.posterLandscapeUrl || s.backdropUrl || s.posterVerticalUrl}
                          fallbackTitle={s.title}
                          fallbackClassName="w-full h-full bg-[#181920] flex items-center justify-center p-2 text-center select-none"
                          fallbackTextClassName="text-white/90 font-semibold text-xs leading-tight line-clamp-2"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Filter Bottom Sheet portaled to document.body at z-[250] so MobileBottomNav never overlaps it */}
      {isFilterSheetOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[250] bg-black/60 flex flex-col justify-end animate-in fade-in duration-150"
          onClick={() => setIsFilterSheetOpen(false)}
        >
          <div
            ref={filterSheetDrag.sheetRef}
            style={filterSheetDrag.sheetDragStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#16171d] border-t border-white/10 rounded-t-3xl px-5 pt-1.5 pb-[max(env(safe-area-inset-bottom),24px)] shadow-2xl animate-in slide-in-from-bottom duration-200 select-none"
          >
            {/* Grab Handle */}
            <div
              {...filterSheetDrag.handleDragBind}
              className="flex justify-center pt-1.5 pb-3 cursor-grab active:cursor-grabbing touch-none select-none"
            >
              <div className="w-10 h-1 rounded-full bg-white/40" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4.5 h-4.5 text-white" />
                <h3 className="text-lg font-bold text-white tracking-tight">Filter Results</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Close filter"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter 1: Content Type */}
            <div className="py-4 space-y-2.5 border-b border-white/[0.08]">
              <p className="text-xs uppercase tracking-wider text-zinc-400 font-semibold">Content Type</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'movie', label: 'Movies' },
                    { id: 'series', label: 'Series' }
                  ] as const
                ).map((opt) => {
                  const selected = typeFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTypeFilter(opt.id)}
                      className={`py-2.5 px-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-white text-black'
                          : 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5 stroke-[2.6]" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filter 2: Availability */}
            <div className="py-4 space-y-2.5">
              <p className="text-xs uppercase tracking-wider text-zinc-400 font-semibold">Availability</p>
              <div className="flex flex-col gap-2">
                {(
                  [
                    { id: 'all', label: 'All Titles' },
                    { id: 'available', label: 'Available to Watch' },
                    { id: 'unavailable', label: 'Not Available' }
                  ] as const
                ).map((opt) => {
                  const selected = availabilityFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAvailabilityFilter(opt.id)}
                      className={`w-full py-2.5 px-3.5 rounded-xl text-sm font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                        selected
                          ? 'bg-white text-black'
                          : 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="w-4 h-4 stroke-[2.6]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="pt-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setAvailabilityFilter('all');
                }}
                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold cursor-pointer active:scale-98 transition-transform"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-white hover:bg-white/90 text-black text-sm font-bold cursor-pointer active:scale-98 transition-transform"
              >
                Apply
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
