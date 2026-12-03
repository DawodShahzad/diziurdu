export interface EpisodeProgressItem {
  currentTime: number;
  duration: number;
  progressPercent: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeId?: string;
  episodeTitle?: string;
  updatedAt: number;
  rawVideoTime?: number;
  completed?: boolean;
}

export interface WatchProgressItem {
  showId: string;
  showTitle: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeId?: string;
  episodeTitle?: string;
  videoUrl: string;
  videoSourceType?: string;
  currentTime: number;
  duration: number;
  progressPercent: number;
  updatedAt: number;
  thumbnailUrl?: string;
  completed?: boolean;
  episodesProgress?: Record<string, EpisodeProgressItem>;
  rawVideoTime?: number;
  isNextEpisodePrompt?: boolean;
}

/**
 * Format remaining time in "hm left" style (e.g., "1h 15m left", "10m left").
 */
export function formatProgressTime(currentSec: number, totalSec: number): string {
  const cur = Math.max(0, Math.floor(currentSec || 0));
  const tot = Math.max(0, Math.floor(totalSec || 0));

  if (tot <= 0) {
    return '';
  }

  const remSec = Math.max(0, tot - cur);
  if (remSec === 0) {
    return '0m left';
  }

  const remMins = Math.max(1, Math.round(remSec / 60));
  const remHours = Math.floor(remMins / 60);
  const remM = remMins % 60;

  if (remHours > 0) {
    return remM > 0 ? `${remHours}h ${remM}m left` : `${remHours}h left`;
  }
  return `${remM}m left`;
}

export const WATCH_COMPLETION_REMAINING_SECONDS = 60; // Within last 1 minute of Play Next or end

export function parseProgressTimeToSeconds(val?: string | number | null): number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') return isFinite(val) && val >= 0 ? val : null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = parseFloat(trimmed);
    return isFinite(n) && n >= 0 ? n : null;
  }
  const parts = trimmed.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => isNaN(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function getEpisodeNextAppearOffsetSec(
  nextEpisodeAppearTime?: string | null,
  startTime?: string | null
): number | undefined {
  const appearSec = parseProgressTimeToSeconds(nextEpisodeAppearTime);
  if (appearSec === null || appearSec <= 0) return undefined;
  const startSec = parseProgressTimeToSeconds(startTime) || 0;
  const offset = appearSec - startSec;
  return offset > 0 ? offset : 1;
}

/**
 * Returns true when playback has reached within 1 minute (60s) of the configured Play Next time
 * OR the effective video end (whichever comes first).
 * Falls back to >= 90% for short videos whose target duration is <= 60s.
 */
export function isWatchedToCompletion(
  currentTimeSec?: number,
  effectiveDurationSec?: number,
  nextAppearOffsetSec?: number
): boolean {
  const cur = Number(currentTimeSec || 0);
  const dur = Number(effectiveDurationSec || 0);
  const nextOff = Number(nextAppearOffsetSec || 0);
  const completionTarget =
    dur > 0
      ? nextOff > 0
        ? Math.min(dur, nextOff)
        : dur
      : nextOff > 0
      ? nextOff
      : 0;
  if (completionTarget <= 0 || cur < 0) return false;
  if (completionTarget <= WATCH_COMPLETION_REMAINING_SECONDS) {
    return cur / completionTarget >= 0.9;
  }
  return completionTarget - cur <= WATCH_COMPLETION_REMAINING_SECONDS;
}
