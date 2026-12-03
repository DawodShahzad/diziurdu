import { Episode, Show } from '../types';
import {
  WatchProgressItem,
  isWatchedToCompletion,
  getEpisodeNextAppearOffsetSec
} from './watchProgress';

export type PlaybackButtonMode = 'play' | 'resume' | 'next_episode';

export interface ResolvedShowPlaybackState {
  mode: PlaybackButtonMode;
  isUnavailable?: boolean;
  isSeries: boolean;
  hasMultipleSeasons: boolean;
  targetEpisode: Episode | null;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  progressPercent: number;
  /** Compact tag for badges & progress headers: "S1 E2" (multi-season) or "E2" (single-season) */
  compactTag: string;
  /** Play/Resume button episode text: "S1 E2" (multi-season) or "E2" (single-season) */
  buttonEpisodeLabel: string;
  /** Full button text for Full Size More Info & Stretchable Feed: "Play S1 E1" / "Play E1" / "Resume S1 E2" / "Resume E2" / "Play Next" */
  fullButtonText: string;
  /** Compact button text for Normal / Mobile DetailModal: "Play" / "Resume" / "Play Next" */
  shortButtonText: string;
  /** Next episode display line (name & number, without time left text) */
  nextEpisodeDisplay: string;
}

/**
 * Returns true strictly when a series has more than 1 season.
 * Single-season series (1 season) omit the season number everywhere.
 */
export const hasMultipleSeasons = (show?: Show | null): boolean => {
  if (!show || show.type !== 'series') return false;
  return Array.isArray(show.seasons) && show.seasons.length > 1;
};

/**
 * Compact season/episode label for badges, Keep Watching cards, player header, and progress lines.
 * - Multi-season series: "S1 E2" (or "S1:E2" / "S:1 E:2" if separator requested)
 * - Single-season series: "E2" (always omits season number)
 */
export const formatCompactEpisodeTag = (
  show: Show | null | undefined,
  seasonNumber?: number,
  episodeNumber?: number,
  style: 'space' | 'colon' | 'player' = 'space'
): string => {
  const s = seasonNumber || 1;
  const e = episodeNumber || 1;
  if (!hasMultipleSeasons(show)) {
    return `E${e}`;
  }
  if (style === 'colon') return `S${s}:E${e}`;
  if (style === 'player') return `S:${s} E:${e}`;
  return `S${s} E${e}`;
};

/**
 * Play/Watch/Resume button episode text:
 * - Multi-season series: "S1 E1"
 * - Single-season series: "E1"
 */
export const formatButtonEpisodeLabel = (
  show: Show | null | undefined,
  seasonNumber?: number,
  episodeNumber?: number
): string => {
  const s = seasonNumber || 1;
  const e = episodeNumber || 1;
  return hasMultipleSeasons(show) ? `S${s} E${e}` : `E${e}`;
};

/**
 * Finds the next episode after a given season/episode in a series,
 * advancing into the next season if at the end of the current season.
 */
export const findNextEpisodeInShow = (
  show: Show,
  seasonNumber?: number,
  episodeNumber?: number,
  episodeId?: string
): Episode | null => {
  if (show.type !== 'series' || !show.seasons || show.seasons.length === 0) return null;
  const curSeasonIdx = show.seasons.findIndex(
    (sea) => sea.seasonNumber === (seasonNumber || 1)
  );
  const seasonIdx = curSeasonIdx >= 0 ? curSeasonIdx : 0;
  const curSeason = show.seasons[seasonIdx];
  if (!curSeason || !curSeason.episodes || curSeason.episodes.length === 0) return null;

  const epIdx = curSeason.episodes.findIndex(
    (ep) =>
      (episodeId && ep.id === episodeId) ||
      (episodeNumber !== undefined && ep.episodeNumber === episodeNumber)
  );
  if (epIdx >= 0 && epIdx < curSeason.episodes.length - 1) {
    return curSeason.episodes[epIdx + 1];
  }
  if (epIdx >= 0 && seasonIdx < show.seasons.length - 1) {
    const nextSeason = show.seasons[seasonIdx + 1];
    if (nextSeason?.episodes && nextSeason.episodes.length > 0) {
      return nextSeason.episodes[0];
    }
  }
  return null;
};

/**
 * Finds the exact Episode object matching a WatchProgressItem.
 */
export const findEpisodeFromProgress = (
  show: Show,
  watchProgress?: WatchProgressItem
): Episode | null => {
  if (!watchProgress || !show.seasons || show.seasons.length === 0) return null;
  for (const sea of show.seasons) {
    const match = sea.episodes.find(
      (ep) =>
        (watchProgress.episodeId && ep.id === watchProgress.episodeId) ||
        (watchProgress.episodeNumber !== undefined &&
          ep.episodeNumber === watchProgress.episodeNumber &&
          (!watchProgress.seasonNumber || sea.seasonNumber === watchProgress.seasonNumber))
    );
    if (match) return match;
  }
  return null;
};

/**
 * Unified playback button & watch-state resolver used across Full Size More Info,
 * Normal Modal, Mobile More Info, Stretchable Feed, Keep Watching cards, and Play handlers.
 *
 * Rules enforced:
 * - >= 90% watched on a series episode (or isNextEpisodePrompt === true) switches
 *   from "Resume" to "Play Next" targeting the next episode (with progressPercent = 0, no time left).
 * - Multi-season series show "S1 E1" on buttons and compact badges.
 * - Single-season series show "E1" everywhere.
 */
export const resolveShowPlaybackState = (
  show: Show,
  watchProgress?: WatchProgressItem
): ResolvedShowPlaybackState => {
  const isSeries =
    show.type === 'series' &&
    show.hasEpisodicContent !== false &&
    Boolean(show.seasons && show.seasons.length > 0 && show.seasons[0].episodes.length > 0);
  const multiSeasons = hasMultipleSeasons(show);
  const firstEp = isSeries ? show.seasons![0].episodes[0] : null;

  // 0. If title is explicitly marked Not Available in Admin Panel, always show "Trailer"
  if (show.isAvailable === false) {
    return {
      mode: 'play',
      isUnavailable: true,
      isSeries,
      hasMultipleSeasons: multiSeasons,
      targetEpisode: null,
      seasonNumber: firstEp?.seasonNumber || 1,
      episodeNumber: firstEp?.episodeNumber || 1,
      episodeTitle: '',
      progressPercent: 0,
      compactTag: '',
      buttonEpisodeLabel: '',
      fullButtonText: 'Trailer',
      shortButtonText: 'Trailer',
      nextEpisodeDisplay: ''
    };
  }

  // 1. Check Next Episode Prompt (>= 90% watched already resolved in watchHistory OR progressPercent >= 90)
  if (isSeries && watchProgress) {
    if (watchProgress.isNextEpisodePrompt) {
      const nextEp = findEpisodeFromProgress(show, watchProgress) || firstEp;
      const sNum = nextEp?.seasonNumber || watchProgress.seasonNumber || 1;
      const eNum = nextEp?.episodeNumber || watchProgress.episodeNumber || 1;
      const epTitle = nextEp?.title || watchProgress.episodeTitle || '';
      const compactTag = formatCompactEpisodeTag(show, sNum, eNum, 'space');
      const buttonEpisodeLabel = formatButtonEpisodeLabel(show, sNum, eNum);
      return {
        mode: 'next_episode',
        isSeries: true,
        hasMultipleSeasons: multiSeasons,
        targetEpisode: nextEp,
        seasonNumber: sNum,
        episodeNumber: eNum,
        episodeTitle: epTitle,
        progressPercent: 0,
        compactTag,
        buttonEpisodeLabel,
        fullButtonText: 'Play Next',
        shortButtonText: 'Play Next',
        nextEpisodeDisplay: epTitle ? `${compactTag} "${epTitle}"` : compactTag
      };
    }

    const currentWatchedEp = findEpisodeFromProgress(show, watchProgress);
    const nextAppearOffset = getEpisodeNextAppearOffsetSec(
      currentWatchedEp?.nextEpisodeAppearTime,
      currentWatchedEp?.startTime
    );
    const isCurrentEpFullyWatched =
      Boolean(watchProgress.completed) ||
      isWatchedToCompletion(watchProgress.currentTime, watchProgress.duration, nextAppearOffset);

    if (isCurrentEpFullyWatched) {
      const nextEp = findNextEpisodeInShow(
        show,
        watchProgress.seasonNumber,
        watchProgress.episodeNumber,
        watchProgress.episodeId
      );
      if (nextEp) {
        const sNum = nextEp.seasonNumber || watchProgress.seasonNumber || 1;
        const eNum = nextEp.episodeNumber;
        const epTitle = nextEp.title || '';
        const compactTag = formatCompactEpisodeTag(show, sNum, eNum, 'space');
        const buttonEpisodeLabel = formatButtonEpisodeLabel(show, sNum, eNum);
        return {
          mode: 'next_episode',
          isSeries: true,
          hasMultipleSeasons: multiSeasons,
          targetEpisode: nextEp,
          seasonNumber: sNum,
          episodeNumber: eNum,
          episodeTitle: epTitle,
          progressPercent: 0,
          compactTag,
          buttonEpisodeLabel,
          fullButtonText: 'Play Next',
          shortButtonText: 'Play Next',
          nextEpisodeDisplay: epTitle ? `${compactTag} "${epTitle}"` : compactTag
        };
      }
    }
  }

  // 2. Active Resume state (progress > 0 and not yet promoted to next episode or fully watched movie)
  const isMovieFullyWatched =
    show.type === 'movie' &&
    Boolean(
      watchProgress &&
        (watchProgress.completed ||
          isWatchedToCompletion(watchProgress.currentTime, watchProgress.duration))
    );
  if (watchProgress && watchProgress.progressPercent > 0 && !isMovieFullyWatched) {
    const matchedEp = isSeries ? findEpisodeFromProgress(show, watchProgress) || firstEp : null;
    const sNum = matchedEp?.seasonNumber || watchProgress.seasonNumber || 1;
    const eNum = matchedEp?.episodeNumber || watchProgress.episodeNumber || 1;
    const epTitle = matchedEp?.title || watchProgress.episodeTitle || '';
    const compactTag = formatCompactEpisodeTag(show, sNum, eNum, 'space');
    const buttonEpisodeLabel = formatButtonEpisodeLabel(show, sNum, eNum);
    return {
      mode: 'resume',
      isSeries,
      hasMultipleSeasons: multiSeasons,
      targetEpisode: matchedEp,
      seasonNumber: sNum,
      episodeNumber: eNum,
      episodeTitle: epTitle,
      progressPercent: watchProgress.progressPercent,
      compactTag,
      buttonEpisodeLabel,
      fullButtonText: isSeries ? `Resume ${buttonEpisodeLabel}` : 'Resume',
      shortButtonText: 'Resume',
      nextEpisodeDisplay: epTitle ? `${compactTag} "${epTitle}"` : compactTag
    };
  }

  // 3. Default Play state (unwatched or completed movie)
  const sNum = firstEp?.seasonNumber || 1;
  const eNum = firstEp?.episodeNumber || 1;
  const epTitle = firstEp?.title || '';
  const compactTag = formatCompactEpisodeTag(show, sNum, eNum, 'space');
  const buttonEpisodeLabel = formatButtonEpisodeLabel(show, sNum, eNum);
  return {
    mode: 'play',
    isSeries,
    hasMultipleSeasons: multiSeasons,
    targetEpisode: firstEp,
    seasonNumber: sNum,
    episodeNumber: eNum,
    episodeTitle: epTitle,
    progressPercent: 0,
    compactTag,
    buttonEpisodeLabel,
    fullButtonText: isSeries ? `Play ${buttonEpisodeLabel}` : 'Play',
    shortButtonText: 'Play',
    nextEpisodeDisplay: epTitle ? `${compactTag} "${epTitle}"` : compactTag
  };
};

/**
 * Checks whether a show or movie has playable stream sources on the platform.
 */
export const isShowAvailableToWatch = (show: Show): boolean => {
  if (show.isAvailable === false) return false;
  if (show.type === 'series') {
    if (show.hasEpisodicContent === false) return false;
    return Boolean(
      show.seasons?.some((sea) =>
        sea.episodes?.some((ep) => Boolean(ep.videoUrl && ep.videoUrl.trim().length > 0))
      )
    );
  }
  return Boolean(show.movieStreamEnabled !== false && show.movieStreamUrl && show.movieStreamUrl.trim().length > 0);
};
