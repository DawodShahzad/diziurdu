import Hls from 'hls.js';

export interface BackendQualityOption {
  id: string;
  standardHeight: number;
  label: string;
  badge?: '4K' | 'HD';
  levelIndex: number;
  rawHeight: number;
  rawWidth: number;
  bitrate: number;
}

export interface BackendAudioTrack {
  id: number;
  name: string;
  lang: string;
}

export interface BackendSubtitleTrack {
  id: string; // 'hls:0' for embedded HLS tracks, 'native:0' for <track> / TextTrack entries
  source: 'hls' | 'native';
  trackIndex: number;
  name: string;
  lang: string;
}

const STANDARD_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144] as const;

/**
 * Maps any backend resolution (including letterboxed / cinemascope / non-exact heights like 1920x800 or 854x478)
 * to the closest commonly recognized standard quality label (4K, 1440p, 1080p, 720p, 480p, 360p, 240p, 144p).
 */
export function mapResolutionToStandardQuality(
  rawHeight?: number,
  rawWidth?: number
): { standardHeight: number; label: string; badge?: '4K' | 'HD' } | null {
  const h = rawHeight && rawHeight > 0 ? rawHeight : 0;
  const w = rawWidth && rawWidth > 0 ? rawWidth : 0;
  // For widescreen/cinemascope (e.g. 1920x800 or 3840x1600), width * 9/16 reveals true resolution tier
  const effectiveH = Math.max(h, w > 0 ? Math.round((w * 9) / 16) : 0);
  if (effectiveH <= 0) return null;

  let closest: number = STANDARD_HEIGHTS[STANDARD_HEIGHTS.length - 1];
  let minDiff = Infinity;
  for (const std of STANDARD_HEIGHTS) {
    const diff = Math.abs(effectiveH - std);
    if (diff < minDiff) {
      minDiff = diff;
      closest = std;
    }
  }

  if (closest === 2160) {
    return { standardHeight: 2160, label: '4K', badge: '4K' };
  }
  if (closest === 1440) {
    return { standardHeight: 1440, label: '1440p', badge: 'HD' };
  }
  if (closest === 1080) {
    return { standardHeight: 1080, label: '1080p', badge: 'HD' };
  }
  return { standardHeight: closest, label: `${closest}p` };
}

export function buildBackendQualityOptions(
  levels: Array<{ height?: number; width?: number; bitrate?: number }>
): BackendQualityOption[] {
  if (!levels || levels.length === 0) return [];
  const bestByStandard = new Map<number, BackendQualityOption>();

  levels.forEach((lvl, idx) => {
    const mapped = mapResolutionToStandardQuality(lvl.height, lvl.width);
    if (!mapped) return;
    const bitrate = lvl.bitrate || 0;
    const existing = bestByStandard.get(mapped.standardHeight);
    if (!existing || bitrate > existing.bitrate) {
      bestByStandard.set(mapped.standardHeight, {
        id: `${mapped.standardHeight}-${idx}`,
        standardHeight: mapped.standardHeight,
        label: mapped.label,
        badge: mapped.badge,
        levelIndex: idx,
        rawHeight: lvl.height || 0,
        rawWidth: lvl.width || 0,
        bitrate
      });
    }
  });

  return Array.from(bestByStandard.values()).sort(
    (a, b) => b.standardHeight - a.standardHeight
  );
}

export function isHlsSource(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.trim().toLowerCase();
  return (
    clean.includes('.m3u8') ||
    clean.includes('/m3u8') ||
    clean.includes('format=m3u8') ||
    clean.includes('type=m3u8') ||
    clean.includes('manifest.m3u8')
  );
}

/**
 * Collects both embedded HLS subtitle tracks (when hls.js is active) AND external <track> / TextTracks
 * without duplicating virtual TextTracks injected internally by hls.js.
 */
export function collectVideoSubtitleTracks(video: HTMLVideoElement | null): {
  tracks: BackendSubtitleTrack[];
  activeId: string | null;
} {
  if (!video) return { tracks: [], activeId: null };
  const hls: Hls | undefined = (video as any).__hlsInstance;
  const tracks: BackendSubtitleTrack[] = [];
  let activeId: string | null = null;

  if (hls && Array.isArray(hls.subtitleTracks)) {
    hls.subtitleTracks.forEach((t: any, idx: number) => {
      const id = `hls:${idx}`;
      tracks.push({
        id,
        source: 'hls',
        trackIndex: idx,
        name: t.name || t.lang || `Subtitle ${idx + 1}`,
        lang: t.lang || ''
      });
      if (hls.subtitleTrack === idx) {
        activeId = id;
      }
    });
  }

  const textTracks = video.textTracks;
  if (textTracks && textTracks.length > 0) {
    if (hls) {
      // Only expose genuine DOM <track> elements when hls.js manages internal virtual TextTracks
      const trackElements = Array.from(video.querySelectorAll('track'));
      for (const el of trackElements) {
        const textTrack = el.track;
        if (!textTrack || (textTrack.kind !== 'subtitles' && textTrack.kind !== 'captions')) continue;
        let idx = -1;
        for (let i = 0; i < textTracks.length; i++) {
          if (textTracks[i] === textTrack) {
            idx = i;
            break;
          }
        }
        if (idx < 0) continue;
        const id = `native:${idx}`;
        tracks.push({
          id,
          source: 'native',
          trackIndex: idx,
          name:
            textTrack.label ||
            el.label ||
            textTrack.language ||
            el.srclang ||
            `Subtitle ${tracks.length + 1}`,
          lang: textTrack.language || el.srclang || ''
        });
        if (!activeId && textTrack.mode === 'showing') {
          activeId = id;
        }
      }
    } else {
      for (let i = 0; i < textTracks.length; i++) {
        const t = textTracks[i];
        if (t.kind === 'subtitles' || t.kind === 'captions') {
          const id = `native:${i}`;
          tracks.push({
            id,
            source: 'native',
            trackIndex: i,
            name: t.label || t.language || `Subtitle ${tracks.length + 1}`,
            lang: t.language || ''
          });
          if (!activeId && t.mode === 'showing') {
            activeId = id;
          }
        }
      }
    }
  }

  return { tracks, activeId };
}

export interface AttachHlsOptions {
  autoPlay?: boolean;
  muted?: boolean;
  startTime?: number;
  defaultQuality?: 'Auto' | '4K' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p' | '144p';
  onLoaded?: () => void;
  onError?: (err: any) => void;
  onLevelsLoaded?: (levels: BackendQualityOption[]) => void;
  onLevelSwitched?: (levelIndex: number) => void;
  onAudioTracksLoaded?: (tracks: BackendAudioTrack[], currentId: number) => void;
  onSubtitleTracksLoaded?: (tracks: BackendSubtitleTrack[], currentId: string | null) => void;
}

/**
 * Attaches a video source (standard MP4/WebM or HLS .m3u8) to an HTML5 video element.
 * Prioritizes hls.js on MSE-capable browsers (Chrome, Edge, Firefox, Desktop Safari)
 * and falls back to native HLS on mobile Safari / iOS.
 * Returns a cleanup function that must be called when the component unmounts or src changes.
 */
export function attachHlsVideo(
  video: HTMLVideoElement | null,
  src: string | undefined | null,
  options?: AttachHlsOptions
): (() => void) | undefined {
  if (!video || !src) return;

  const trimmedSrc = src.trim();
  if (!trimmedSrc) return;

  // Cleanup any previous HLS instance attached to this video element
  if ((video as any).__hlsInstance) {
    try {
      (video as any).__hlsInstance.__pendingQualityCleanup?.();
    } catch {}
    try {
      (video as any).__hlsInstance.destroy();
    } catch {}
    (video as any).__hlsInstance = null;
  }

  if (options?.muted !== undefined) {
    video.muted = options.muted;
    if (options.muted === false) {
      video.volume = 1.0;
    }
  }

  const attemptPlay = () => {
    if (options?.muted === false) {
      video.muted = false;
      video.volume = 1.0;
    }
    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          options?.onLoaded?.();
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          // If browser restricts unmuted autoplay, play muted so visual preview rolls smoothly without black screen
          video.muted = true;
          video.play()
            .then(() => {
              options?.onLoaded?.();
              if (options?.muted === false) {
                const unlockAudio = () => {
                  try {
                    video.muted = false;
                    video.volume = 1.0;
                  } catch {}
                  events.forEach((ev) => window.removeEventListener(ev, unlockAudio, { capture: true }));
                };
                const events = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'];
                events.forEach((ev) => window.addEventListener(ev, unlockAudio, { capture: true, once: true, passive: true }));
              }
            })
            .catch(() => {});
        });
    }
  };

  if (isHlsSource(trimmedSrc)) {
    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 45,
        maxMaxBufferLength: 90,
        maxBufferSize: 60 * 1024 * 1024,
        maxBufferHole: 0.3,
        nudgeMaxRetry: 5,
        startFragPrefetch: true,
        capLevelToPlayerSize: false,
        autoStartLoad: true
      });

      (video as any).__hlsInstance = hls;

      hls.attachMedia(video);

      const emitAudioTracks = () => {
        if (!options?.onAudioTracksLoaded) return;
        const rawTracks = hls.audioTracks || [];
        const tracks: BackendAudioTrack[] = rawTracks.map((t: any, idx: number) => ({
          id: idx,
          name: t.name || t.lang || `Audio ${idx + 1}`,
          lang: t.lang || ''
        }));
        const defaultIdx = rawTracks.findIndex((t: any) => Boolean(t.default));
        const activeIdx =
          typeof hls.audioTrack === 'number' && hls.audioTrack >= 0
            ? hls.audioTrack
            : defaultIdx >= 0
            ? defaultIdx
            : 0;
        options.onAudioTracksLoaded(tracks, tracks.length > 0 ? activeIdx : 0);
      };

      const emitSubtitleTracks = () => {
        if (!options?.onSubtitleTracksLoaded) return;
        const { tracks, activeId } = collectVideoSubtitleTracks(video);
        options.onSubtitleTracksLoaded(tracks, activeId);
      };

      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        hls.loadSource(trimmedSrc);
      });

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const qualityOptions = buildBackendQualityOptions(hls.levels || []);
        options?.onLevelsLoaded?.(qualityOptions);
        emitAudioTracks();
        emitSubtitleTracks();

        if (options?.defaultQuality) {
          setHlsQuality(video, options.defaultQuality);
        } else {
          hls.currentLevel = -1; // Auto ABR by default
        }

        if (options?.startTime && options.startTime > 0) {
          try {
            video.currentTime = options.startTime;
          } catch {}
        }

        if (options?.autoPlay) {
          attemptPlay();
        } else {
          options?.onLoaded?.();
        }
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_ev, data) => {
        options?.onLevelSwitched?.(data.level);
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, emitAudioTracks);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, emitAudioTracks);
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, emitSubtitleTracks);
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, emitSubtitleTracks);

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              try {
                hls.startLoad();
              } catch {}
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              try {
                hls.recoverMediaError();
              } catch {}
              break;
            default:
              try {
                hls.destroy();
              } catch {}
              if ((video as any).__hlsInstance === hls) {
                (video as any).__hlsInstance = null;
              }
              options?.onError?.(data);
              break;
          }
        }
      });

      return () => {
        try {
          (hls as any).__pendingQualityCleanup?.();
        } catch {}
        try {
          hls.destroy();
        } catch {}
        if ((video as any).__hlsInstance === hls) {
          (video as any).__hlsInstance = null;
        }
      };
    }

    // Native HLS support for Safari on iOS / macOS
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = trimmedSrc;
      const handleMeta = () => {
        if (video.videoHeight > 0 || video.videoWidth > 0) {
          const mapped = mapResolutionToStandardQuality(video.videoHeight, video.videoWidth);
          if (mapped) {
            options?.onLevelsLoaded?.([
              {
                id: `native-${mapped.standardHeight}`,
                standardHeight: mapped.standardHeight,
                label: mapped.label,
                badge: mapped.badge,
                levelIndex: 0,
                rawHeight: video.videoHeight,
                rawWidth: video.videoWidth,
                bitrate: 0
              }
            ]);
          }
        }
        if (options?.onSubtitleTracksLoaded) {
          const { tracks, activeId } = collectVideoSubtitleTracks(video);
          options.onSubtitleTracksLoaded(tracks, activeId);
        }
      };
      video.addEventListener('loadedmetadata', handleMeta, { once: true });
      if (options?.startTime && options.startTime > 0) {
        try {
          video.currentTime = options.startTime;
        } catch {}
      }
      if (options?.autoPlay) {
        attemptPlay();
      }
      return () => {
        video.removeEventListener('loadedmetadata', handleMeta);
        try {
          video.removeAttribute('src');
          video.load();
        } catch {}
      };
    }

    video.src = trimmedSrc;
    if (options?.autoPlay) {
      attemptPlay();
    }
    return () => {};
  } else {
    // Direct source (MP4, WebM, etc.) - report ONLY the real native video resolution if detected
    video.src = trimmedSrc;
    if (options?.startTime && options.startTime > 0) {
      try {
        video.currentTime = options.startTime;
      } catch {}
    }

    const handleLoaded = () => {
      options?.onLoaded?.();
    };

    const handleMeta = () => {
      if (video.videoHeight > 0 || video.videoWidth > 0) {
        const mapped = mapResolutionToStandardQuality(video.videoHeight, video.videoWidth);
        if (mapped) {
          options?.onLevelsLoaded?.([
            {
              id: `direct-${mapped.standardHeight}`,
              standardHeight: mapped.standardHeight,
              label: mapped.label,
              badge: mapped.badge,
              levelIndex: 0,
              rawHeight: video.videoHeight,
              rawWidth: video.videoWidth,
              bitrate: 0
            }
          ]);
        }
      }
      if (options?.onSubtitleTracksLoaded) {
        const { tracks, activeId } = collectVideoSubtitleTracks(video);
        options.onSubtitleTracksLoaded(tracks, activeId);
      }
    };

    video.addEventListener('loadedmetadata', handleMeta, { once: true });
    video.addEventListener('loadeddata', handleLoaded, { once: true });
    video.addEventListener('canplay', handleLoaded, { once: true });
    video.addEventListener('playing', handleLoaded, { once: true });

    if (video.readyState >= 1) {
      handleMeta();
    }
    if (video.readyState >= 2) {
      options?.onLoaded?.();
    }

    if (options?.autoPlay) {
      attemptPlay();
    }

    return () => {
      video.removeEventListener('loadedmetadata', handleMeta);
      video.removeEventListener('loadeddata', handleLoaded);
      video.removeEventListener('canplay', handleLoaded);
      video.removeEventListener('playing', handleLoaded);
    };
  }
}

/**
 * Dynamically switches quality on an active HLS video stream without freezing video frames while audio plays.
 * Flushes forward MSE buffers cleanly at the playhead and nudges currentTime once the new level fragment buffers.
 */
export function setHlsQuality(
  video: HTMLVideoElement | null,
  quality: number | 'Auto' | '4K' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p' | '144p',
  onDone?: () => void
): void {
  if (!video) {
    onDone?.();
    return;
  }
  const hls: Hls | undefined = (video as any).__hlsInstance;
  if (!hls || !hls.levels || hls.levels.length === 0) {
    onDone?.();
    return;
  }

  let targetLevel = -1;
  if (typeof quality === 'number') {
    targetLevel = quality;
  } else if (quality === 'Auto') {
    targetLevel = -1;
  } else {
    const targetHeight =
      quality === '4K'
        ? 2160
        : parseInt(quality.replace(/[^0-9]/g, ''), 10) || 720;

    let bestIdx = 0;
    let minDiff = Infinity;
    hls.levels.forEach((lvl, idx) => {
      const mapped = mapResolutionToStandardQuality(lvl.height, lvl.width);
      const eff = mapped ? mapped.standardHeight : lvl.height || 0;
      const diff = Math.abs(eff - targetHeight);
      if (diff < minDiff) {
        minDiff = diff;
        bestIdx = idx;
      }
    });
    targetLevel = bestIdx;
  }

  // Cancel any prior pending quality switch handler
  try {
    (hls as any).__pendingQualityCleanup?.();
  } catch {}

  if (targetLevel < 0) {
    hls.nextLevel = -1;
    hls.currentLevel = -1;
    onDone?.();
    return;
  }

  if (hls.currentLevel === targetLevel && hls.loadLevel === targetLevel) {
    onDone?.();
    return;
  }

  const wasPaused = video.paused;
  const curTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  let finished = false;
  let safetyTimer: number | null = null;

  const cleanupListener = () => {
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    try {
      hls.off(Hls.Events.FRAG_BUFFERED, onFragBuffered);
    } catch {}
    if ((hls as any).__pendingQualityCleanup === cleanupListener) {
      (hls as any).__pendingQualityCleanup = null;
    }
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanupListener();
    onDone?.();
  };

  const onFragBuffered = (_ev: any, data: any) => {
    if (!data?.frag || data.frag.type !== 'main') return;
    if (data.frag.level !== targetLevel) return;
    try {
      if (video.readyState >= 2) {
        const t = Number.isFinite(video.currentTime) ? video.currentTime : curTime;
        video.currentTime = Math.max(0, t + 0.001);
      }
      if (!wasPaused && video.paused) {
        video.play().catch(() => {});
      }
    } catch {}
    finish();
  };

  (hls as any).__pendingQualityCleanup = cleanupListener;
  hls.on(Hls.Events.FRAG_BUFFERED, onFragBuffered);
  safetyTimer = window.setTimeout(finish, 2600);

  try {
    hls.stopLoad();
    hls.nextLevel = targetLevel;
    hls.currentLevel = targetLevel;
    (hls as any).trigger(Hls.Events.BUFFER_FLUSHING, {
      startOffset: Math.max(0, curTime - 0.1),
      endOffset: Infinity,
      type: null
    });
    hls.startLoad(Math.max(0, curTime - 0.25));
  } catch {
    hls.currentLevel = targetLevel;
    finish();
  }
}

export function setHlsAudioTrack(video: HTMLVideoElement | null, trackId: number): void {
  if (!video) return;
  const hls: Hls | undefined = (video as any).__hlsInstance;
  if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
    hls.audioTrack = trackId;
    return;
  }
  const nativeAudioTracks = (video as any).audioTracks;
  if (nativeAudioTracks && nativeAudioTracks.length > 0) {
    for (let i = 0; i < nativeAudioTracks.length; i++) {
      nativeAudioTracks[i].enabled = i === trackId;
    }
  }
}

export function setHlsSubtitleTrack(
  video: HTMLVideoElement | null,
  trackId: string | number | null
): void {
  if (!video) return;
  const hls: Hls | undefined = (video as any).__hlsInstance;
  const textTracks = video.textTracks;

  const disableNativeTracks = () => {
    if (!textTracks || textTracks.length === 0) return;
    if (hls) {
      const trackEls = Array.from(video.querySelectorAll('track'));
      for (const el of trackEls) {
        if (el.track) {
          el.track.mode = 'disabled';
        }
      }
    } else {
      for (let i = 0; i < textTracks.length; i++) {
        const t = textTracks[i];
        if (t.kind === 'subtitles' || t.kind === 'captions') {
          t.mode = 'disabled';
        }
      }
    }
  };

  // Turn subtitles OFF across both HLS and native <track> elements
  if (trackId === null || trackId === '' || (typeof trackId === 'number' && trackId < 0)) {
    if (hls && Array.isArray(hls.subtitleTracks)) {
      hls.subtitleTrack = -1;
      hls.subtitleDisplay = false;
    }
    disableNativeTracks();
    return;
  }

  if (typeof trackId === 'string') {
    if (trackId.startsWith('hls:')) {
      const idx = parseInt(trackId.slice(4), 10);
      disableNativeTracks();
      if (hls && Array.isArray(hls.subtitleTracks) && !isNaN(idx)) {
        hls.subtitleTrack = idx;
        hls.subtitleDisplay = idx >= 0;
      }
      return;
    }
    if (trackId.startsWith('native:')) {
      const idx = parseInt(trackId.slice(7), 10);
      if (hls && Array.isArray(hls.subtitleTracks)) {
        hls.subtitleTrack = -1;
        hls.subtitleDisplay = false;
      }
      disableNativeTracks();
      if (textTracks && !isNaN(idx) && textTracks[idx]) {
        textTracks[idx].mode = 'showing';
      }
      return;
    }
  }

  // Legacy numeric index fallback
  const numIdx = Number(trackId);
  if (hls && hls.subtitleTracks && hls.subtitleTracks.length > 0) {
    disableNativeTracks();
    hls.subtitleTrack = numIdx;
    hls.subtitleDisplay = numIdx >= 0;
    return;
  }
  if (textTracks && textTracks.length > 0) {
    for (let i = 0; i < textTracks.length; i++) {
      const t = textTracks[i];
      if (t.kind === 'subtitles' || t.kind === 'captions') {
        t.mode = i === numIdx ? 'showing' : 'disabled';
      }
    }
  }
}
