import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { Show } from '../../types';
import { getActiveArtwork } from '../../utils/artworkRotator';
import { MediaImage } from '../MediaImage';
import { isTvBackKey, isTvConfirmKey } from './types';

interface TvSearchViewProps {
  shows: Show[];
  isActive: boolean;
  isNavFocused: boolean;
  isBlockedByForeground: boolean;
  onSelectShow: (show: Show) => void;
  onReturnToNav: () => void;
}

type SearchZone = 'keyboard' | 'genres' | 'results';

const KEY_ROWS: string[][] = [
  ['a', 'b', 'c', 'd', 'e', 'f'],
  ['g', 'h', 'i', 'j', 'k', 'l'],
  ['m', 'n', 'o', 'p', 'q', 'r'],
  ['s', 't', 'u', 'v', 'w', 'x'],
  ['y', 'z', '1', '2', '3', '4'],
  ['5', '6', '7', '8', '9', '0']
];

const CURATED_GENRE_CANDIDATES = [
  'Comedies',
  'Comedy',
  'Action',
  'Drama',
  'Kids & Family',
  'Horror',
  'Thriller',
  'Sci-Fi',
  'Documentaries',
  'Documentary',
  'Anime',
  'Romance'
];

export const TvSearchView: React.FC<TvSearchViewProps> = ({
  shows,
  isActive,
  isNavFocused,
  isBlockedByForeground,
  onSelectShow,
  onReturnToNav
}) => {
  const [query, setQuery] = useState<string>('');
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null);
  const [zone, setZone] = useState<SearchZone>('keyboard');

  // Row 0 = [Space (cols 0..2), Delete (cols 3..5)]; Rows 1..6 = KEY_ROWS[row - 1]
  const [kbRow, setKbRow] = useState<number>(1); // default focus on 'a' matching Netflix TV reference
  const [kbCol, setKbCol] = useState<number>(0);
  const [genreIdx, setGenreIdx] = useState<number>(0);
  const [resultIdx, setResultIdx] = useState<number>(0);

  const resultsGridRef = useRef<HTMLDivElement>(null);

  const availableShows = useMemo(
    () => shows.filter((s) => s.isAvailable !== false),
    [shows]
  );

  // Extract up to 6 clean genre filters matching actual catalog shows
  const genresList = useMemo(() => {
    const genreCounts = new Map<string, number>();
    for (const s of availableShows) {
      for (const g of s.genres || []) {
        const clean = g.trim();
        if (clean) {
          genreCounts.set(clean, (genreCounts.get(clean) || 0) + 1);
        }
      }
    }

    const picked: string[] = [];
    for (const candidate of CURATED_GENRE_CANDIDATES) {
      const matched = Array.from(genreCounts.keys()).find(
        (k) => k.toLowerCase() === candidate.toLowerCase()
      );
      if (matched && !picked.includes(matched)) {
        picked.push(matched);
      }
    }
    for (const [g] of Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1])) {
      if (!picked.includes(g)) picked.push(g);
    }
    return picked.slice(0, 6);
  }, [availableShows]);

  // Filtered search results OR recommended catalog when empty
  const displayedShows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let base = availableShows;

    if (selectedGenre) {
      const target = selectedGenre.toLowerCase();
      base = base.filter((s) =>
        (s.genres || []).some((g) => g.trim().toLowerCase() === target)
      );
    }

    if (q) {
      base = base.filter((s) => {
        const titleMatch = s.title.toLowerCase().includes(q);
        const genreMatch = (s.genres || []).some((g) => g.toLowerCase().includes(q));
        const castMatch = (s.cast || []).some((c) => c.name.toLowerCase().includes(q));
        return titleMatch || genreMatch || castMatch;
      });
    } else if (!selectedGenre) {
      // Search recommendations: prioritize recommended & popular titles first
      base = [...base].sort((a, b) => {
        const recDiff = Number(b.is_recommended !== false) - Number(a.is_recommended !== false);
        if (recDiff !== 0) return recDiff;
        const scoreA = a.all_time_score ?? a.points ?? 0;
        const scoreB = b.all_time_score ?? b.points ?? 0;
        return scoreB - scoreA;
      });
    }

    return base.slice(0, 32);
  }, [availableShows, query, selectedGenre]);

  const top10Ids = useMemo(() => {
    const ranked = [...availableShows]
      .sort((a, b) => (b.all_time_score ?? b.points ?? 0) - (a.all_time_score ?? a.points ?? 0))
      .slice(0, 10)
      .map((s) => s.id);
    return new Set(ranked);
  }, [availableShows]);

  // Keep resultIdx clamped cleanly when filter updates
  useEffect(() => {
    setResultIdx((prev) =>
      displayedShows.length > 0 ? Math.min(prev, displayedShows.length - 1) : 0
    );
  }, [displayedShows.length]);

  // Keep focused poster visible inside scrollable 4-col grid
  useEffect(() => {
    if (zone !== 'results' || !resultsGridRef.current) return;
    const card = resultsGridRef.current.querySelector<HTMLElement>(
      `[data-tv-search-idx="${resultIdx}"]`
    );
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [zone, resultIdx]);

  const activateKeyCell = (row: number, col: number) => {
    if (row === 0) {
      if (col < 3) {
        setQuery((prev) => (prev.length > 0 && !prev.endsWith(' ') ? `${prev} ` : prev));
      } else {
        setQuery((prev) => prev.slice(0, -1));
      }
      return;
    }
    const char = KEY_ROWS[row - 1]?.[col];
    if (char) {
      setQuery((prev) => prev + char);
    }
  };

  useEffect(() => {
    if (!isActive || isNavFocused || isBlockedByForeground) return;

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
        onReturnToNav();
        return;
      }

      if (zone === 'keyboard') {
        if (e.key === 'ArrowUp') {
          if (kbRow === 0) {
            onReturnToNav();
          } else {
            setKbRow((r) => r - 1);
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          if (kbRow < KEY_ROWS.length) {
            setKbRow((r) => r + 1);
          } else if (genresList.length > 0) {
            setZone('genres');
            setGenreIdx(0);
          }
          return;
        }
        if (e.key === 'ArrowLeft') {
          if (kbRow === 0) {
            setKbCol(0);
          } else {
            setKbCol((c) => Math.max(0, c - 1));
          }
          return;
        }
        if (e.key === 'ArrowRight') {
          const isRightEdge = kbRow === 0 ? kbCol >= 3 : kbCol >= 5;
          if (!isRightEdge) {
            setKbCol((c) => (kbRow === 0 ? 3 : Math.min(5, c + 1)));
          } else if (displayedShows.length > 0) {
            setZone('results');
            setResultIdx(0);
          }
          return;
        }
        if (isConfirm) {
          activateKeyCell(kbRow, kbCol);
        }
        return;
      }

      if (zone === 'genres') {
        if (e.key === 'ArrowUp') {
          if (genreIdx > 0) {
            setGenreIdx((i) => i - 1);
          } else {
            setZone('keyboard');
            setKbRow(KEY_ROWS.length);
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          setGenreIdx((i) => Math.min(genresList.length - 1, i + 1));
          return;
        }
        if (e.key === 'ArrowRight') {
          if (displayedShows.length > 0) {
            setZone('results');
            setResultIdx(0);
          }
          return;
        }
        if (isConfirm) {
          const picked = genresList[genreIdx];
          if (picked) {
            setSelectedGenre((prev) => (prev === picked ? null : picked));
          }
        }
        return;
      }

      // zone === 'results' (4-column poster grid)
      const COLS = 4;
      if (e.key === 'ArrowLeft') {
        if (resultIdx % COLS === 0) {
          setZone('keyboard');
        } else {
          setResultIdx((i) => Math.max(0, i - 1));
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        setResultIdx((i) => Math.min(Math.max(0, displayedShows.length - 1), i + 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        if (resultIdx < COLS) {
          onReturnToNav();
        } else {
          setResultIdx((i) => i - COLS);
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        setResultIdx((i) => {
          const next = i + COLS;
          return next < displayedShows.length ? next : i;
        });
        return;
      }
      if (isConfirm) {
        const picked = displayedShows[resultIdx];
        if (picked) {
          onSelectShow(picked);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [
    isActive,
    isNavFocused,
    isBlockedByForeground,
    zone,
    kbRow,
    kbCol,
    genreIdx,
    genresList,
    resultIdx,
    displayedShows,
    onSelectShow,
    onReturnToNav
  ]);

  const showKeyboardFocus = isActive && !isNavFocused;

  return (
    <div className="w-full h-full pt-[76px] px-[52px] pb-6 flex gap-10 overflow-hidden select-none">
      {/* Left Column: On-Screen 6-Col Keyboard + Genres */}
      <div className="w-[265px] xl:w-[295px] shrink-0 flex flex-col">
        {/* Top Wide Space & Delete Row */}
        <div className="grid grid-cols-6 gap-[2px] mb-[2px]">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              setZone('keyboard');
              setKbRow(0);
              setKbCol(0);
              activateKeyCell(0, 0);
            }}
            className={`col-span-3 h-[38px] bg-[#202026] flex items-center justify-center text-zinc-200 cursor-pointer outline-none relative ${
              showKeyboardFocus && zone === 'keyboard' && kbRow === 0 && kbCol < 3
                ? 'ring-[2px] ring-white z-10 text-white bg-[#2c2c34]'
                : 'hover:bg-[#2a2a32]'
            }`}
            aria-label="Space"
          >
            {/* Wide bracket spacebar glyph matching TV keyboard reference */}
            <span className="w-6 h-2 border-b-[2px] border-x-[2px] border-current rounded-b-[1px] inline-block mt-1" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              setZone('keyboard');
              setKbRow(0);
              setKbCol(3);
              activateKeyCell(0, 3);
            }}
            className={`col-span-3 h-[38px] bg-[#202026] flex items-center justify-center text-zinc-200 cursor-pointer outline-none relative ${
              showKeyboardFocus && zone === 'keyboard' && kbRow === 0 && kbCol >= 3
                ? 'ring-[2px] ring-white z-10 text-white bg-[#2c2c34]'
                : 'hover:bg-[#2a2a32]'
            }`}
            aria-label="Delete"
          >
            <Delete className="w-4.5 h-4.5" strokeWidth={2} />
          </button>
        </div>

        {/* 6x6 Alphanumeric Key Grid */}
        <div className="grid grid-cols-6 gap-[2px]">
          {KEY_ROWS.map((rowChars, rIdx) => {
            const actualRow = rIdx + 1;
            return rowChars.map((ch, cIdx) => {
              const isFocused =
                showKeyboardFocus &&
                zone === 'keyboard' &&
                kbRow === actualRow &&
                kbCol === cIdx;
              return (
                <button
                  key={`${actualRow}-${ch}`}
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    setZone('keyboard');
                    setKbRow(actualRow);
                    setKbCol(cIdx);
                    activateKeyCell(actualRow, cIdx);
                  }}
                  className={`aspect-square bg-[#202026] flex items-center justify-center text-[17px] font-normal cursor-pointer outline-none relative ${
                    isFocused
                      ? 'ring-[2px] ring-white z-10 text-white bg-[#2d2d35]'
                      : 'text-zinc-200 hover:bg-[#2a2a32]'
                  }`}
                >
                  {ch}
                </button>
              );
            });
          })}
        </div>

        {/* Genre Filters List */}
        {genresList.length > 0 && (
          <div className="mt-5 flex flex-col gap-1.5 items-start">
            {genresList.map((genre, idx) => {
              const isFocused = showKeyboardFocus && zone === 'genres' && genreIdx === idx;
              const isSelected = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    setZone('genres');
                    setGenreIdx(idx);
                    setSelectedGenre((prev) => (prev === genre ? null : genre));
                  }}
                  className={`px-2.5 py-1 rounded text-[15px] text-left transition-colors duration-150 cursor-pointer outline-none ${
                    isFocused
                      ? 'bg-white text-black font-semibold'
                      : isSelected
                      ? 'bg-white/20 text-white font-semibold'
                      : 'text-zinc-300 font-medium hover:text-white'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Column: Live Search Header + 4-Column 3:5 Poster Grid */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 mb-4 shrink-0">
          {query || selectedGenre ? (
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-[22px] font-medium text-white truncate">
                {query ? (
                  <>
                    Search: <span className="font-bold">{query}</span>
                  </>
                ) : (
                  selectedGenre
                )}
              </h2>
              {selectedGenre && query && (
                <span className="px-2.5 py-0.5 rounded bg-white/15 text-xs font-semibold text-white shrink-0">
                  {selectedGenre}
                </span>
              )}
            </div>
          ) : (
            <h2 className="text-[22px] font-medium text-white">
              Your Search Recommendations
            </h2>
          )}
        </div>

        <div
          ref={resultsGridRef}
          className="flex-1 overflow-y-auto no-scrollbar pr-1 pb-6"
        >
          {displayedShows.length > 0 ? (
            <div className="grid grid-cols-4 gap-3.5 p-1">
              {displayedShows.map((show, idx) => {
                const isFocused = showKeyboardFocus && zone === 'results' && resultIdx === idx;
                const activeArtwork = getActiveArtwork(show);
                const posterSrc =
                  show.tvFeedPoster3x5Url ||
                  show.mobileNormalFeed2x3Url ||
                  activeArtwork?.posterVerticalUrl ||
                  show.posterVerticalUrl ||
                  show.posterUrl ||
                  show.backdropUrl ||
                  '';

                return (
                  <button
                    key={show.id}
                    type="button"
                    tabIndex={-1}
                    data-tv-search-idx={idx}
                    onClick={() => {
                      setZone('results');
                      setResultIdx(idx);
                      onSelectShow(show);
                    }}
                    className={`relative aspect-[3/5] rounded-[6px] overflow-hidden bg-zinc-900 text-left cursor-pointer outline-none transition-transform duration-150 ${
                      isFocused ? 'ring-[2.5px] ring-white z-10' : ''
                    }`}
                  >
                    <MediaImage
                      src={posterSrc}
                      fallbackTitle={show.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover object-center"
                    />
                    {top10Ids.has(show.id) && (
                      <div className="absolute top-0 right-0 bg-[#e50914] text-white text-[10px] font-black leading-none px-1.5 py-1 rounded-bl-[4px] text-center">
                        <div>TOP</div>
                        <div className="text-[12px]">10</div>
                      </div>
                    )}
                    {show.announcementPill && (
                      <div className="absolute bottom-2 inset-x-2 flex justify-center pointer-events-none">
                        <span className="px-2 py-0.5 rounded bg-[#e50914] text-white text-[11px] font-bold truncate max-w-full">
                          {show.announcementPill}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="h-[55%] flex flex-col items-center justify-center text-center text-zinc-400">
              <p className="text-lg font-semibold text-white mb-1">No matching titles found</p>
              <p className="text-sm text-zinc-400">
                Try adjusting your search query or clearing the selected genre filter.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
