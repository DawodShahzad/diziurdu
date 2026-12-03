export type TvTab = 'search' | 'home' | 'movies' | 'series' | 'watchlist';

export type TvFocusArea = 'nav' | 'spotlight' | 'rows' | 'search';

export type TvContentFocus = 'spotlight' | 'rows' | 'search';

export type TvSpotlightButton = 'play' | 'info';

export type TvNavSlot = 'profile' | TvTab;

export interface TvTabMemory {
  focusedArea: TvFocusArea;
  lastContentFocus: TvContentFocus;
  spotlightButton: TvSpotlightButton;
  focusedRowIndex: number;
  rowVirtualColMap: Record<string, number>;
}

export interface TvPreviewContinuity {
  showId: string;
  videoUrl: string;
  currentTime: number;
  isPlaying?: boolean;
}

export const isTvBackKey = (e: KeyboardEvent): boolean => {
  return (
    e.key === 'Escape' ||
    e.key === 'Backspace' ||
    (e.shiftKey && e.key === 'Enter')
  );
};

export const isTvConfirmKey = (e: KeyboardEvent): boolean => {
  return (!e.shiftKey && e.key === 'Enter') || e.key === ' ';
};
