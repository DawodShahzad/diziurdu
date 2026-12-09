import React, { useState, useEffect, useRef } from 'react';
import { Show, CategoryItem } from '../types';
import fullBackupData from '../full_backup.json';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaImage } from './MediaImage';
import { ShowCard } from './ShowCard';
import { WatchProgressItem } from '../utils/watchProgress';
import { useDeviceLayout } from '../utils/deviceLayout';

const INITIAL_CATEGORIES: CategoryItem[] = ((fullBackupData as any)?.categoriesList as CategoryItem[]) || [];
export type { CategoryItem };

interface CategoriesViewProps {
  shows: Show[];
  categories?: CategoryItem[];
  watchlist: string[];
  onToggleWatchlist: (showId: string) => void;
  onOpenDetails: (show: Show) => void;
  onPlayShow: (show: Show) => void;
  onIncrementPoints: (showId: string) => void;
  onCloseCategories?: () => void;
  onSelectCategoryCard?: (category: CategoryItem) => void;
  onCategorySelectionChange?: (category: CategoryItem | null) => void;
  resetKey?: number;
  initialCategory?: CategoryItem | null;
  mobileCategoriesStyle?: 'grid' | 'stacked_cards' | 'featured_squares';
  onOpenTrendingTop10?: () => void;
  trendingCardLandscapeImageUrl?: string;
  trendingCardPortraitImageUrl?: string;
  isMobileTransparentBlur?: boolean;
  isMobileScrolled?: boolean;
  showLabelAndGlareDesktop?: boolean;
  showLabelAndGlareMobile?: boolean;
  detailCardStyle?: 'vertical_hover' | 'landscape_popout';
  isGlobalMuted?: boolean;
  onToggleGlobalMute?: (forcedValue?: boolean) => void;
  onHoverPreviewStart?: () => void;
  onHoverPreviewEnd?: () => void;
  onLongPress?: (show: Show) => void;
  showTop10Badge?: boolean;
  popoutStyle?: 'classic' | 'overlay_red' | 'immersive_fade';
  likedShowIds?: string[];
  onToggleLike?: (showId: string) => void;
  watchHistory?: Record<string, WatchProgressItem>;
}

export const CATEGORIES_DATA: CategoryItem[] = INITIAL_CATEGORIES || [];

export const CategoriesView: React.FC<CategoriesViewProps> = ({
  shows,
  categories,
  watchlist,
  onToggleWatchlist,
  onOpenDetails,
  onPlayShow,
  onIncrementPoints,
  onSelectCategoryCard,
  onCategorySelectionChange,
  resetKey,
  initialCategory,
  mobileCategoriesStyle = 'grid',
  onOpenTrendingTop10,
  trendingCardLandscapeImageUrl,
  trendingCardPortraitImageUrl,
  isMobileTransparentBlur = true,
  isMobileScrolled = false,
  showLabelAndGlareDesktop = true,
  showLabelAndGlareMobile = true,
  detailCardStyle = 'vertical_hover',
  isGlobalMuted,
  onToggleGlobalMute,
  onHoverPreviewStart,
  onHoverPreviewEnd,
  onLongPress,
  showTop10Badge = true,
  popoutStyle = 'classic',
  likedShowIds = [],
  onToggleLike,
  watchHistory
}) => {
  const { isMobile, isLandscape } = useDeviceLayout();
  const isMobileLandscape = isMobile && isLandscape;
  const [selectedCategory, setSelectedCategory] = useState<CategoryItem | null>(initialCategory || null);
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const categoryScrollPosRef = useRef<number>(0);

  const showLabelAndGlare = isMobile ? showLabelAndGlareMobile : showLabelAndGlareDesktop;

  // Sync when initialCategory changes
  useEffect(() => {
    setSelectedCategory(initialCategory || null);
    setTypeFilter('all');
  }, [initialCategory]);

  // Reset typeFilter when switching categories
  useEffect(() => {
    setTypeFilter('all');
  }, [selectedCategory?.id]);

  // Notify parent whenever internal selectedCategory changes
  useEffect(() => {
    onCategorySelectionChange?.(selectedCategory);
  }, [selectedCategory, onCategorySelectionChange]);

  // When resetKey changes (e.g. user re-clicks Categories in filter strip), return to categories list
  useEffect(() => {
    if (resetKey !== undefined && resetKey > 0) {
      setSelectedCategory(null);
      setTypeFilter('all');
    }
  }, [resetKey]);

  // Helper to find shows matching an admin-created category
  const getShowsForCategory = (category: CategoryItem): Show[] => {
    const catNameLower = category.name.toLowerCase();
    const catIdLower = category.id.toLowerCase();

    return shows.filter((s) => {
      // 1. Direct match with checked categories on show:
      if (Array.isArray(s.categories) && s.categories.length > 0) {
        return s.categories.some(
          (c) => c.toLowerCase() === catNameLower || c.toLowerCase() === catIdLower
        );
      }
      // 2. Keyword fallback if show categories not explicitly checked
      const showGenreStr = (s.genres || []).join(' ').toLowerCase();
      const titleStr = s.title.toLowerCase();
      const descStr = (s.shortDescription || '').toLowerCase();
      const kwList =
        category.genreKeywords && category.genreKeywords.length > 0
          ? category.genreKeywords
          : category.name.toLowerCase().split(/[ &,-]+/).filter(Boolean);
      return kwList.some(
        (kw) =>
          showGenreStr.includes(kw.toLowerCase()) ||
          titleStr.includes(kw.toLowerCase()) ||
          descStr.includes(kw.toLowerCase())
      );
    });
  };

  const handleSelectCategory = (cat: CategoryItem) => {
    categoryScrollPosRef.current = window.scrollY;
    setTypeFilter('all');
    setSelectedCategory(cat);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Only display categories from full backup / admin settings with zero mock data
  const activeCategories =
    categories && categories.length > 0
      ? categories
      : INITIAL_CATEGORIES && INITIAL_CATEGORIES.length > 0
      ? INITIAL_CATEGORIES
      : [];

  const filteredCategoryShows = selectedCategory
    ? getShowsForCategory(selectedCategory).filter((s) =>
        typeFilter === 'all' ? true : s.type === typeFilter
      )
    : [];

  return (
    <div
      className={`pb-16 w-full animate-in fade-in duration-300 ${
        isMobile
          ? selectedCategory
            ? 'pt-14 px-2.5 sm:px-4'
            : 'pt-2 sm:pt-4 px-3 sm:px-4 pb-28'
          : selectedCategory
          ? 'pt-24 lg:pt-28 px-8 xl:px-12'
          : 'pt-36 lg:pt-40 px-8 xl:px-12 pb-28'
      }`}
    >
      {/* Category Detail View */}
      {selectedCategory ? (
        <div className="pt-2">
          {/* Mobile Fixed Top Corner Back Button ONLY (no category name next to back button) */}
          {isMobile && (
            <div
              style={
                isMobileTransparentBlur
                  ? {
                      backgroundColor: isMobileScrolled ? 'rgba(18, 19, 24, 0.48)' : 'rgba(18, 19, 24, 0.64)',
                      backdropFilter: 'blur(24px) saturate(175%)',
                      WebkitBackdropFilter: 'blur(24px) saturate(175%)',
                      borderBottom: 'none'
                    }
                  : { backgroundColor: '#000000' }
              }
              className={`fixed top-0 ${isMobileLandscape ? 'left-14 right-0' : 'inset-x-0'} z-50 pt-[env(safe-area-inset-top)] min-h-[calc(56px+env(safe-area-inset-top))] px-4 flex items-center justify-between ${isMobileTransparentBlur ? 'border-0' : 'border-b border-white/10'} select-none transition-colors duration-200`}
            >
              <button
                onClick={() => {
                  setSelectedCategory(null);
                  onCategorySelectionChange?.(null);
                  window.scrollTo({ top: categoryScrollPosRef.current || 0, behavior: 'instant' });
                }}
                className="p-1 -ml-1.5 text-white hover:text-white/80 active:scale-90 transition-transform cursor-pointer shrink-0"
                aria-label="Back to categories"
              >
                <ChevronLeft className="w-7 h-7 stroke-[2.2]" />
              </button>
            </div>
          )}

          {/* Category Name ONLY + All / Movies / Series Filter Bar */}
          <div className="mb-6 select-none">
            <h1 className={`${isMobile ? 'text-2xl mt-2 mb-3.5' : 'text-2xl lg:text-3xl mb-4'} font-black text-white tracking-tight truncate`}>
              {selectedCategory.name}
            </h1>

            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'series', label: 'Series' }
                ] as const
              ).map((pill) => {
                const isActive = typeFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setTypeFilter(pill.id)}
                    className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white text-black shadow-sm'
                        : 'text-zinc-200 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredCategoryShows.length > 0 ? (
            detailCardStyle === 'landscape_popout' ? (
              isMobile ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {filteredCategoryShows.map((show) => (
                    <div
                      key={show.id}
                      data-show-id={show.id}
                      onClick={() => onOpenDetails(show)}
                      className="aspect-video rounded-md overflow-hidden bg-[#12131a] border-0 shadow cursor-pointer active:scale-95 transition-transform"
                    >
                      <MediaImage
                        src={show.posterLandscapeUrl || show.backdropUrl || show.posterVerticalUrl}
                        fallbackSrcs={[show.backdropUrl, show.backdropUrl2, show.posterVerticalUrl, show.posterUrl]}
                        fallbackTitle={show.title}
                        fallbackClassName="w-full h-full bg-[#12131a] flex items-center justify-center p-2.5 text-center select-none"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 md:gap-6">
                  {filteredCategoryShows.map((show) => (
                    <ShowCard
                      key={show.id}
                      show={show}
                      cardSize="full"
                      aspectRatio="16:9"
                      isInWatchlist={watchlist.includes(show.id)}
                      onToggleWatchlist={onToggleWatchlist}
                      onOpenDetails={(s) => onOpenDetails(s)}
                      onPlay={onPlayShow}
                      onIncrementPoints={onIncrementPoints}
                      isGlobalMuted={isGlobalMuted}
                      onToggleGlobalMute={onToggleGlobalMute}
                      onHoverPreviewStart={onHoverPreviewStart}
                      onHoverPreviewEnd={onHoverPreviewEnd}
                      onLongPress={onLongPress}
                      showTop10Badge={showTop10Badge}
                      popoutStyle={popoutStyle}
                      isLiked={likedShowIds.includes(show.id)}
                      onToggleLike={onToggleLike}
                      watchProgress={watchHistory?.[show.id]}
                    />
                  ))}
                </div>
              )
            ) : (
              <div
                className={`grid ${
                  isMobile
                    ? 'grid-cols-3 gap-2 sm:gap-2.5'
                    : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 lg:gap-5'
                }`}
              >
                {filteredCategoryShows.map((show) => (
                  <div
                    key={show.id}
                    data-show-id={show.id}
                    onClick={() => onOpenDetails(show)}
                    className={`aspect-[2/3] ${
                      isMobile
                        ? 'rounded-md bg-[#111] active:scale-95 transition-transform'
                        : 'rounded-[10px] bg-[#12131a] shadow-[0_14px_34px_rgba(0,0,0,0.75)] transition-transform duration-300 ease-out hover:scale-[1.05]'
                    } overflow-hidden border-0 cursor-pointer`}
                  >
                    <MediaImage
                      src={
                        isMobile
                          ? show.mobileNormalFeed2x3Url || show.posterVerticalUrl || show.posterUrl || show.posterLandscapeUrl
                          : show.posterVerticalUrl || show.posterUrl || show.posterLandscapeUrl
                      }
                      fallbackSrcs={[show.posterVerticalUrl, show.posterUrl, show.posterLandscapeUrl, show.backdropUrl]}
                      fallbackTitle={show.title}
                      fallbackClassName={`w-full h-full ${isMobile ? 'bg-[#111]' : 'bg-[#12131a]'} flex items-center justify-center p-2.5 text-center select-none`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="py-16 text-center text-zinc-400 text-sm">
              No titles found in {selectedCategory.name}.
            </div>
          )}
        </div>
      ) : (
        /* Main Categories View (always renders Trending Top 10 as 1st card; zero border colors & zero hover zoom) */
        <div className="w-full">
          {(() => {
            const topTrendingShows = [...shows]
              .sort((a, b) => (b.points || 0) - (a.points || 0))
              .slice(0, 4);
            const trendingPrimaryImg =
              topTrendingShows[0]?.backdropUrl ||
              topTrendingShows[0]?.posterLandscapeUrl ||
              topTrendingShows[0]?.posterVerticalUrl ||
              '';
            const trendingCollage = topTrendingShows
              .map((s) => s.posterLandscapeUrl || s.backdropUrl || s.posterVerticalUrl)
              .filter(Boolean);

            const customTrendingLandscape = (trendingCardLandscapeImageUrl || '').trim();
            const customTrendingPortrait = (trendingCardPortraitImageUrl || '').trim();
            const trendingDesktopImg = customTrendingLandscape || trendingPrimaryImg;
            const trendingMobilePortraitImg =
              customTrendingPortrait ||
              customTrendingLandscape ||
              topTrendingShows[0]?.posterVerticalUrl ||
              trendingPrimaryImg;

            return (
              <>
                {/* Mobile Stacked Landscape Cards Option */}
                {isMobile && mobileCategoriesStyle === 'stacked_cards' && (
                  <div className="space-y-3 pb-4">
                    {/* 1st Card: Trending -> Opens Top 10 Page */}
                    {onOpenTrendingTop10 && (
                      <div
                        key="stacked-trending-top10"
                        onClick={() => onOpenTrendingTop10()}
                        className="relative w-full h-[106px] rounded-[10px] overflow-hidden bg-[#141416] border-0 flex items-center justify-between cursor-pointer active:scale-[0.985] transition-transform duration-200 shadow-lg"
                      >
                        <div className={`absolute ${showLabelAndGlare ? 'right-0 top-0 bottom-0 w-[64%]' : 'inset-0 w-full'} overflow-hidden pointer-events-none`}>
                          {customTrendingLandscape ? (
                            <MediaImage
                              src={customTrendingLandscape}
                              fallbackTitle="Trending"
                              hideFallback={true}
                              className="w-full h-full object-cover object-center"
                            />
                          ) : trendingCollage.length >= 2 ? (
                            <div className="w-full h-full grid grid-cols-2 grid-rows-2 gap-1 rotate-[-10deg] scale-125 opacity-90">
                              {[0, 1, 2, 3].map((slotIdx) => (
                                <div key={slotIdx} className="w-full h-full overflow-hidden rounded-[3px] bg-zinc-900">
                                  <img
                                    src={trendingCollage[slotIdx % trendingCollage.length]}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                              ))}
                            </div>
                          ) : trendingPrimaryImg ? (
                            <MediaImage
                              src={trendingPrimaryImg}
                              fallbackTitle="Trending"
                              hideFallback={true}
                              className="w-full h-full object-cover object-center"
                            />
                          ) : (
                            <div
                              className="w-full h-full"
                              style={{
                                background:
                                  'linear-gradient(135deg, rgba(220,18,30,0.65) 0%, rgba(16,66,210,0.65) 100%)'
                              }}
                            />
                          )}
                          {showLabelAndGlare && (
                            <div
                              className="absolute inset-0 pointer-events-none"
                              style={{
                                background:
                                  'linear-gradient(90deg, #141416 0%, rgba(20,20,22,0.92) 18%, rgba(20,20,22,0.45) 52%, rgba(0,0,0,0.22) 100%)'
                              }}
                            />
                          )}
                        </div>

                        {showLabelAndGlare && (
                          <>
                            <div className="relative z-10 flex-1 pl-4 pr-3 py-3 min-w-0 max-w-[60%]">
                              <h3 className="text-white font-bold text-[17px] tracking-tight truncate leading-snug drop-shadow">
                                Trending
                              </h3>
                              <p className="text-zinc-400 text-[12px] font-medium truncate mt-0.5 leading-snug">
                                Top 10 Series & Movies
                              </p>
                            </div>

                            <div className="relative z-10 pr-3.5 shrink-0">
                              <div className="w-7 h-7 rounded-full bg-zinc-900/80 flex items-center justify-center text-white/90 shadow-md">
                                <ChevronRight className="w-4 h-4 stroke-[2.2]" />
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {activeCategories.map((cat) => {
                      const matchedShows = getShowsForCategory(cat);
                      const subtitleText =
                        cat.description?.trim() ||
                        (matchedShows.length > 0
                          ? Array.from(new Set(matchedShows.flatMap((s) => s.genres || [])))
                              .slice(0, 3)
                              .join(', ')
                          : `${cat.name} Collection`);
                      const collageImages = [
                        ...matchedShows.slice(0, 4).map((s) => s.posterLandscapeUrl || s.backdropUrl || s.posterVerticalUrl),
                        cat.imageUrl
                      ].filter(Boolean);

                      return (
                        <div
                          key={`stacked-${cat.id}`}
                          onClick={() => {
                            handleSelectCategory(cat);
                            if (onSelectCategoryCard) {
                              onSelectCategoryCard(cat);
                            }
                          }}
                          className="relative w-full h-[106px] rounded-[10px] overflow-hidden bg-[#141416] border-0 flex items-center justify-between cursor-pointer active:scale-[0.985] transition-transform duration-200 shadow-lg"
                        >
                          {/* Artwork Zone */}
                          <div className={`absolute ${showLabelAndGlare ? 'right-0 top-0 bottom-0 w-[64%]' : 'inset-0 w-full'} overflow-hidden pointer-events-none`}>
                            {cat.narrowLandscapeUrl ? (
                              <MediaImage
                                src={cat.narrowLandscapeUrl}
                                fallbackTitle={cat.name}
                                hideFallback={true}
                                className="w-full h-full object-cover object-center"
                              />
                            ) : collageImages.length >= 2 ? (
                              <div className="w-full h-full grid grid-cols-2 grid-rows-2 gap-1 rotate-[-10deg] scale-125 opacity-90">
                                {[0, 1, 2, 3].map((slotIdx) => (
                                  <div key={slotIdx} className="w-full h-full overflow-hidden rounded-[3px] bg-zinc-900">
                                    <img
                                      src={collageImages[slotIdx % collageImages.length]}
                                      alt=""
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <MediaImage
                                src={cat.imageUrl}
                                fallbackTitle={cat.name}
                                hideFallback={true}
                                className="w-full h-full object-cover object-center"
                              />
                            )}

                            {showLabelAndGlare && (
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                  background:
                                    'linear-gradient(90deg, #141416 0%, rgba(20,20,22,0.92) 18%, rgba(20,20,22,0.45) 52%, rgba(0,0,0,0.22) 100%)'
                                }}
                              />
                            )}
                          </div>

                          {showLabelAndGlare && (
                            <>
                              <div className="relative z-10 flex-1 pl-4 pr-3 py-3 min-w-0 max-w-[60%]">
                                <h3 className="text-white font-bold text-[17px] tracking-tight truncate leading-snug drop-shadow">
                                  {cat.name}
                                </h3>
                                <p className="text-zinc-400 text-[12px] font-medium truncate mt-0.5 leading-snug">
                                  {subtitleText}
                                </p>
                              </div>

                              <div className="relative z-10 pr-3.5 shrink-0">
                                <div className="w-7 h-7 rounded-full bg-zinc-900/80 flex items-center justify-center text-white/90 shadow-md">
                                  <ChevronRight className="w-4 h-4 stroke-[2.2]" />
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Mobile Featured Rectangle Trending + Squarish 2-Column Cards Option */}
                {isMobile && mobileCategoriesStyle === 'featured_squares' && (
                  <div className="grid grid-cols-2 gap-3 pb-4">
                    {/* 1st Card: Wide Rectangle Trending Card spanning 2 columns */}
                    {onOpenTrendingTop10 && (
                      <div
                        key="featured-trending-top10"
                        onClick={() => onOpenTrendingTop10()}
                        className="col-span-2 relative w-full aspect-[2.15/1] rounded-[20px] overflow-hidden bg-[#16171d] border-0 cursor-pointer shadow-lg active:scale-[0.985] transition-transform duration-200"
                      >
                        {trendingDesktopImg ? (
                          <MediaImage
                            src={trendingDesktopImg}
                            fallbackTitle="Trending"
                            hideFallback={true}
                            className="w-full h-full object-cover object-center"
                          />
                        ) : (
                          <div
                            className="w-full h-full"
                            style={{
                              background:
                                'radial-gradient(ellipse 90% 80% at 85% 15%, rgba(220,18,30,0.72), transparent 72%), radial-gradient(ellipse 90% 80% at 15% 90%, rgba(16,80,235,0.72), #090b14 78%)'
                            }}
                          />
                        )}

                        {showLabelAndGlare && (
                          <>
                            <div
                              className="absolute inset-0 pointer-events-none"
                              style={{
                                background:
                                  'linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.44) 42%, rgba(0,0,0,0.06) 76%, transparent 100%)'
                              }}
                            />

                            <div className="absolute inset-x-0 bottom-0 p-3.5 sm:p-4 z-10 flex items-end justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-white font-extrabold text-[18px] tracking-tight leading-tight truncate drop-shadow">
                                  Trending
                                </h3>
                                <p className="text-white/80 text-[12px] font-medium leading-snug truncate mt-0.5">
                                  Top 10 Series &amp; Movies
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 text-white/90 stroke-[2.4] shrink-0 mb-0.5" />
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Other Categories: Squarish 2-column rounded cards */}
                    {activeCategories.map((cat) => {
                      const matchedShows = getShowsForCategory(cat);
                      const subtitleText =
                        cat.description?.trim() ||
                        (matchedShows.length > 0
                          ? Array.from(new Set(matchedShows.flatMap((s) => s.genres || [])))
                              .slice(0, 2)
                              .join(', ')
                          : `${cat.name} Collection`);

                      return (
                        <div
                          key={`sq-${cat.id}`}
                          onClick={() => {
                            handleSelectCategory(cat);
                            if (onSelectCategoryCard) {
                              onSelectCategoryCard(cat);
                            }
                          }}
                          className="relative w-full aspect-square rounded-[20px] overflow-hidden bg-[#16171d] border-0 cursor-pointer shadow-lg active:scale-[0.975] transition-transform duration-200"
                        >
                          <MediaImage
                            src={cat.imageUrl}
                            fallbackTitle={cat.name}
                            hideFallback={true}
                            className="w-full h-full object-cover object-center"
                          />

                          {showLabelAndGlare && (
                            <>
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                  background:
                                    'linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.44) 44%, rgba(0,0,0,0.06) 76%, transparent 100%)'
                                }}
                              />

                              <div className="absolute inset-x-0 bottom-0 p-3.5 z-10 flex items-end justify-between gap-1.5">
                                <div className="min-w-0">
                                  <h3 className="text-white font-extrabold text-[17px] tracking-tight leading-tight truncate drop-shadow">
                                    {cat.name}
                                  </h3>
                                  <p className="text-white/80 text-[11.5px] font-medium leading-snug truncate mt-0.5">
                                    {subtitleText}
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 text-white/90 stroke-[2.4] shrink-0 mb-0.5" />
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Grid Categories View (Desktop always; Mobile when mobileCategoriesStyle === 'grid') */}
                {(!isMobile ||
                  (mobileCategoriesStyle !== 'stacked_cards' && mobileCategoriesStyle !== 'featured_squares')) && (
                  <div
                    className={`grid ${
                      isMobile
                        ? 'grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3'
                        : 'grid-cols-3 lg:grid-cols-4 gap-4 lg:gap-5'
                    }`}
                  >
                    {/* 1st Card: Trending -> Opens Top 10 Page (no border, no hover zoom) */}
                    {onOpenTrendingTop10 && (
                      <div
                        key="category-trending-top10"
                        onClick={() => onOpenTrendingTop10()}
                        className={`relative ${
                          isMobile ? 'aspect-[2/3] bg-black' : 'aspect-[16/9] bg-[#16171d]'
                        } w-full rounded-2xl overflow-hidden border-0 cursor-pointer shadow-md transition-transform duration-200 active:scale-95`}
                      >
                        {(isMobile ? trendingMobilePortraitImg : trendingDesktopImg) ? (
                          <MediaImage
                            src={isMobile ? trendingMobilePortraitImg : trendingDesktopImg}
                            fallbackTitle="Trending"
                            hideFallback={true}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div
                            className="w-full h-full"
                            style={{
                              background:
                                'radial-gradient(ellipse 90% 80% at 85% 15%, rgba(220,18,30,0.72), transparent 72%), radial-gradient(ellipse 90% 80% at 15% 90%, rgba(16,80,235,0.72), #090b14 78%)'
                            }}
                          />
                        )}

                        {showLabelAndGlare && (
                          <>
                            {/* Subtle Red-to-Blue Trending Ambient Tint */}
                            <div
                              className="absolute inset-0 pointer-events-none"
                              style={{
                                background:
                                  'linear-gradient(135deg, rgba(210,16,28,0.28) 0%, rgba(0,0,0,0.18) 52%, rgba(14,72,224,0.34) 100%)'
                              }}
                            />

                            {/* Dark Gradient Overlay for bottom text legibility */}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />

                            <div
                              className="absolute inset-0 pointer-events-none z-10"
                              style={{
                                background:
                                  'radial-gradient(ellipse 80% 70% at 50% 100%, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.3) 45%, rgba(0,0,0,0.05) 75%, transparent 100%)'
                              }}
                            />

                            <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:bottom-3 sm:left-3 sm:right-3 z-20 flex items-end">
                              <h3 className="text-white font-extrabold text-xs sm:text-sm md:text-base tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] line-clamp-2 leading-tight">
                                Trending
                              </h3>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {activeCategories.map((cat) => (
                      <div
                        key={cat.id}
                        onClick={() => {
                          handleSelectCategory(cat);
                          if (onSelectCategoryCard) {
                            onSelectCategoryCard(cat);
                          }
                        }}
                        className={`relative ${
                          isMobile ? 'aspect-[2/3] bg-black' : 'aspect-[16/9] bg-[#16171d]'
                        } w-full rounded-2xl overflow-hidden border-0 cursor-pointer shadow-md transition-transform duration-200 active:scale-95`}
                      >
                        {/* Category Background Image (never zooms on hover, never shows border) */}
                        <MediaImage
                          src={cat.imageUrl}
                          fallbackTitle={cat.name}
                          hideFallback={true}
                          className="w-full h-full object-cover"
                        />

                        {showLabelAndGlare && (
                          <>
                            {/* Dark Gradient Overlay for bottom text legibility */}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />

                            {/* Glare overlay */}
                            <div
                              className="absolute inset-0 pointer-events-none z-10"
                              style={{
                                background:
                                  'radial-gradient(ellipse 80% 70% at 50% 100%, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.3) 45%, rgba(0,0,0,0.05) 75%, transparent 100%)'
                              }}
                            />

                            {/* Category Title at Bottom in White */}
                            <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:bottom-3 sm:left-3 sm:right-3 z-20 flex items-end">
                              <h3 className="text-white font-extrabold text-xs sm:text-sm md:text-base tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] line-clamp-2 leading-tight">
                                {cat.name}
                              </h3>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
