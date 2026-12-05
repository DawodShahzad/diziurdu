/**
 * Tracks playback time for:
 * 1. The most recently hovered feed card preview (unhover + re-hover same card resumes).
 * 2. The most recently active More Info preview (DetailModal desktop/mobile & ShareTitleDesktopPage).
 *    Closing More Info and returning to the same show (without playing any other preview in between),
 *    or watching an episode/movie and returning to More Info, resumes from where it left off.
 * 3. The Single Special Feed preview ("Previews for you").
 *    Scrolling away and returning to the same show (without playing any other preview in between)
 *    resumes from where it left off.
 *    Playing ANY other preview on the page clears the saved position for previous previews.
 */

interface SavedPreview {
  key: string;
  timeSec: number;
}

let savedCardPreview: SavedPreview | null = null;
let savedMoreInfoPreview: SavedPreview | null = null;
let savedSpecialFeedPreview: SavedPreview | null = null;

/** Build canonical key for a show's More Info preview across normal & full-size layouts. */
export const getMoreInfoPreviewKey = (showId: string): string => `more-info::${showId}`;

/** Build canonical key for a show's Single Special Feed preview. */
export const getSpecialSingleFeedPreviewKey = (showId: string): string =>
  `special-single-feed::${showId}`;

/** Record playback timestamp for a hovered card's preview video. */
export const recordCardPreviewTime = (cardKey: string, timeSec: number): void => {
  if (!cardKey || !Number.isFinite(timeSec) || timeSec <= 0.25) return;
  savedCardPreview = { key: cardKey, timeSec };
};

/** Record playback timestamp for a More Info page preview video. */
export const recordMoreInfoPreviewTime = (showId: string, timeSec: number): void => {
  if (!showId || !Number.isFinite(timeSec) || timeSec <= 0.25) return;
  savedMoreInfoPreview = { key: getMoreInfoPreviewKey(showId), timeSec };
};

/** Record playback timestamp for the Single Special Feed preview video. */
export const recordSpecialFeedPreviewTime = (showId: string, timeSec: number): void => {
  if (!showId || !Number.isFinite(timeSec) || timeSec <= 0.25) return;
  savedSpecialFeedPreview = { key: getSpecialSingleFeedPreviewKey(showId), timeSec };
};

/**
 * Notify that ANY preview video on the page has started playing.
 * If a different preview started, clear saved timestamps for other previews so they restart fresh.
 */
export const notifyPreviewStarted = (sourceKey: string): void => {
  if (savedCardPreview && savedCardPreview.key !== sourceKey) {
    savedCardPreview = null;
  }
  if (savedMoreInfoPreview && savedMoreInfoPreview.key !== sourceKey) {
    savedMoreInfoPreview = null;
  }
  if (savedSpecialFeedPreview && savedSpecialFeedPreview.key !== sourceKey) {
    savedSpecialFeedPreview = null;
  }
};

/** Clear saved timestamp for a card (e.g., when its preview reaches the end). */
export const clearCardPreviewTime = (cardKey: string): void => {
  if (savedCardPreview && savedCardPreview.key === cardKey) {
    savedCardPreview = null;
  }
};

/** Clear saved timestamp for a More Info preview (e.g., when its preview reaches the end). */
export const clearMoreInfoPreviewTime = (showId: string): void => {
  const key = getMoreInfoPreviewKey(showId);
  if (savedMoreInfoPreview && savedMoreInfoPreview.key === key) {
    savedMoreInfoPreview = null;
  }
};

/** Clear saved timestamp for the Single Special Feed preview (e.g., when its preview reaches the end). */
export const clearSpecialFeedPreviewTime = (showId?: string): void => {
  if (!savedSpecialFeedPreview) return;
  if (!showId || savedSpecialFeedPreview.key === getSpecialSingleFeedPreviewKey(showId)) {
    savedSpecialFeedPreview = null;
  }
};

/** Get the resumable timestamp (in seconds) for a card, or 0 if it should start fresh. */
export const getResumableCardPreviewTime = (cardKey: string): number => {
  if (savedCardPreview && savedCardPreview.key === cardKey && savedCardPreview.timeSec > 0.25) {
    return savedCardPreview.timeSec;
  }
  return 0;
};

/** Get the resumable timestamp (in seconds) for a More Info preview, or 0 if it should start fresh. */
export const getResumableMoreInfoPreviewTime = (showId: string): number => {
  const key = getMoreInfoPreviewKey(showId);
  if (savedMoreInfoPreview && savedMoreInfoPreview.key === key && savedMoreInfoPreview.timeSec > 0.25) {
    return savedMoreInfoPreview.timeSec;
  }
  return 0;
};

/** Get the resumable timestamp (in seconds) for a Single Special Feed preview, or 0 if it should start fresh. */
export const getResumableSpecialFeedPreviewTime = (showId: string): number => {
  if (!showId) return 0;
  const key = getSpecialSingleFeedPreviewKey(showId);
  if (savedSpecialFeedPreview && savedSpecialFeedPreview.key === key && savedSpecialFeedPreview.timeSec > 0.25) {
    return savedSpecialFeedPreview.timeSec;
  }
  return 0;
};
