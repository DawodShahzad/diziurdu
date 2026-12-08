import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChevronLeft, SkipForward } from 'lucide-react';
import { VideoSourceType } from '../types';
import { detectIsMobileDevice } from '../utils/deviceLayout';
import {
  enterMobileImmersiveLandscape,
  exitMobileImmersiveLandscape,
  lockDeviceLandscape,
  lockDevicePortrait
} from '../utils/orientationLock';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';
import { TitleLogoOrText } from './ShowTitleLogo';

interface EmbedPlayerModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  videoUrl: string;
  videoSourceType?: VideoSourceType;
  startTime?: string;
  endTime?: string;
  playerBgImageUrl?: string;
  titleLogoUrl?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  hasMultipleSeasons?: boolean;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
  onClose: (skipHistoryBack?: boolean) => void;
  dailymotionScriptUrl?: string;
  backdropDarkness?: number;
  backdropBlur?: number;
  onProgressUpdate?: (currentTime: number, duration: number, rawVideoTime?: number) => void;
  initialCurrentTime?: number;
  autoFullscreenLandscapeOnMobile?: boolean;
  isEpisodePlayback?: boolean;
}

export function parseTimeToSeconds(timeStr?: string): number | null {
  if (!timeStr) return null;
  const trimmed = timeStr.trim();
  if (!trimmed) return null;

  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => parseFloat(p));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return Math.round(parts[0] * 60 + parts[1]);
    }
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
  }

  const num = parseFloat(trimmed);
  return isNaN(num) ? null : Math.round(num);
}

export function extractDailymotionScriptSrc(raw?: string): string {
  if (!raw) return 'https://geo.dailymotion.com/libs/player/x8lr5.js';
  const match = raw.match(/src=["']([^"']+)["']/i);
  if (match) return match[1].trim();
  return raw.trim();
}

export function extractDailymotionPlayerId(scriptUrl?: string): string {
  if (!scriptUrl) return 'x8lr5';
  const clean = extractDailymotionScriptSrc(scriptUrl);
  const match = clean.match(/player\/([a-zA-Z0-9]+)\.js/i);
  return match ? match[1] : 'x8lr5';
}

export function extractDailymotionVideoId(url: string): string {
  const trimmed = (url || '').trim();
  const match = trimmed.match(/(?:dailymotion\.com\/(?:video\/|embed\/video\/)|dai\.ly\/|player\/[a-zA-Z0-9]+\.html\?video=)([a-zA-Z0-9]+)/i);
  if (match) return match[1];
  if (!trimmed.includes('/') && /^[a-zA-Z0-9]+$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed;
}

export function isEmbedVideo(url?: string, type?: VideoSourceType): boolean {
  if (!url) return false;
  if (type === 'youtube' || type === 'dailymotion') return true;
  return (
    url.includes('youtube.com') ||
    url.includes('youtu.be') ||
    url.includes('dailymotion.com') ||
    url.includes('dai.ly')
  );
}

export function getEmbedSourceInfo(
  url: string,
  type?: VideoSourceType,
  startTime?: string,
  endTime?: string,
  dailymotionScriptUrl?: string,
  initialCurrentTime?: number
): { src: string; provider: 'youtube' | 'dailymotion' | 'web'; videoId?: string; playerId?: string; effectiveSeekSec: number } {
  const trimmed = (url || '').trim();
  const startSec = parseTimeToSeconds(startTime) || 0;
  const endSec = parseTimeToSeconds(endTime);

  // Determine the exact frame to start or resume from
  let effectiveSeekSec = startSec;
  if (initialCurrentTime !== undefined && initialCurrentTime > 0) {
    if (initialCurrentTime >= startSec) {
      effectiveSeekSec = Math.floor(initialCurrentTime);
    } else {
      effectiveSeekSec = Math.floor(startSec + initialCurrentTime);
    }
  }

  if (type === 'youtube' || trimmed.includes('youtube.com') || trimmed.includes('youtu.be')) {
    let id = trimmed;
    const match = trimmed.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
    if (match) {
      id = match[1];
    }
    const params = new URLSearchParams();
    params.set('autoplay', '1');
    params.set('rel', '0');
    params.set('modestbranding', '1');
    params.set('playsinline', '1');
    params.set('controls', '1');
    params.set('fs', '1');
    params.set('enablejsapi', '1');
    if (typeof window !== 'undefined' && window.location?.origin) {
      params.set('origin', window.location.origin);
    }
    if (effectiveSeekSec > 0) {
      params.set('start', String(effectiveSeekSec));
    }
    if (endSec !== null && endSec > 0) {
      params.set('end', String(endSec));
    }
    return {
      src: `https://www.youtube.com/embed/${id}?${params.toString()}`,
      provider: 'youtube',
      videoId: id,
      effectiveSeekSec
    };
  }

  if (type === 'dailymotion' || trimmed.includes('dailymotion.com') || trimmed.includes('dai.ly')) {
    const id = extractDailymotionVideoId(trimmed);
    const rawPlayerId = extractDailymotionPlayerId(dailymotionScriptUrl);
    const playerId = rawPlayerId && rawPlayerId !== 'x1o1xe' && rawPlayerId !== 'default' ? rawPlayerId : 'x8lr5';
    const params = new URLSearchParams();
    params.set('autoplay', '1');
    params.set('mute', '0');
    params.set('queue-autoplay-next', '1');
    params.set('api', 'postMessage');
    params.set('playsinline', '1');
    if (effectiveSeekSec > 0) {
      params.set('start', String(effectiveSeekSec));
      params.set('startTime', String(effectiveSeekSec));
    }

    return {
      src: `https://geo.dailymotion.com/player/${playerId}.html?video=${id}&${params.toString()}`,
      provider: 'dailymotion',
      videoId: id,
      playerId,
      effectiveSeekSec
    };
  }

  return {
    src: trimmed,
    provider: 'web',
    effectiveSeekSec
  };
}

export const EmbedPlayerModal: React.FC<EmbedPlayerModalProps> = ({
  isOpen,
  title,
  subtitle,
  videoUrl,
  videoSourceType,
  startTime,
  endTime,
  playerBgImageUrl,
  titleLogoUrl,
  seasonNumber,
  episodeNumber,
  hasMultipleSeasons = true,
  hasNextEpisode,
  onNextEpisode,
  onClose,
  dailymotionScriptUrl = 'https://geo.dailymotion.com/libs/player/x8lr5.js',
  backdropDarkness,
  backdropBlur,
  onProgressUpdate,
  initialCurrentTime,
  autoFullscreenLandscapeOnMobile = false,
  isEpisodePlayback = false
}) => {
  const modalRootRef = useRef<HTMLDivElement>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dailymotionPlayerRef = useRef<any>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const ytIframeIdRef = useRef<string>(`dizi-yt-embed-${Math.random().toString(36).slice(2, 9)}`);
  const ytPlayerRef = useRef<any>(null);
  const [sdkFailed, setSdkFailed] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => detectIsMobileDevice());
  const [viewportDims, setViewportDims] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 1280, h: 720 }
  );
  const [mobileOrientationOverride, setMobileOrientationOverride] = useState<'landscape' | 'vertical'>('landscape');
  const mobileOrientationOverrideRef = useRef<'landscape' | 'vertical'>('landscape');
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(false);
  const [isCursorHidden, setIsCursorHidden] = useState<boolean>(false);
  const [isClosing, setIsClosing] = useState<boolean>(false);
  const isClosingRef = useRef<boolean>(false);
  const closeTimerRef = useRef<number | null>(null);
  const cursorHideTimerRef = useRef<number | null>(null);

  // Absolute video playback tracker: captures REAL time reported by YouTube/Dailymotion
  const lastRealVideoTimeRef = useRef<number>(initialCurrentTime || parseTimeToSeconds(startTime) || 0);
  const lastRealDurationRef = useRef<number>(0);
  const playerStateRef = useRef<number>(-1);
  const lastProviderTimeMsgAtRef = useRef<number>(0);
  const hasConfirmedPlaybackRef = useRef<boolean>(false);
  const openedAtMsRef = useRef<number>(Date.now());
  const openedInitialTimeRef = useRef<number>(initialCurrentTime || parseTimeToSeconds(startTime) || 0);
  const ytAutoplayKickTimerRef = useRef<number | null>(null);
  const dmAutoplayKickTimerRef = useRef<number | null>(null);
  const hadEnteredNativeFullscreenRef = useRef<boolean>(false);
  const [ytMutedAutoplayNotice, setYtMutedAutoplayNotice] = useState<boolean>(false);

  const onProgressUpdateRef = useRef(onProgressUpdate);
  useEffect(() => {
    onProgressUpdateRef.current = onProgressUpdate;
  }, [onProgressUpdate]);

  useEffect(() => {
    mobileOrientationOverrideRef.current = mobileOrientationOverride;
  }, [mobileOrientationOverride]);

  // Reset tracked playback position when switching videos/episodes
  useEffect(() => {
    if (!isOpen) return;
    const initSec = initialCurrentTime || parseTimeToSeconds(startTime) || 0;
    lastRealVideoTimeRef.current = initSec;
    openedInitialTimeRef.current = initSec;
    lastRealDurationRef.current = 0;
    playerStateRef.current = -1;
    lastProviderTimeMsgAtRef.current = 0;
    hasConfirmedPlaybackRef.current = false;
    openedAtMsRef.current = Date.now();
    setYtMutedAutoplayNotice(false);
    if (ytAutoplayKickTimerRef.current) {
      window.clearTimeout(ytAutoplayKickTimerRef.current);
      ytAutoplayKickTimerRef.current = null;
    }
    if (dmAutoplayKickTimerRef.current) {
      window.clearTimeout(dmAutoplayKickTimerRef.current);
      dmAutoplayKickTimerRef.current = null;
    }
  }, [isOpen, videoUrl, startTime, initialCurrentTime]);

  const sendYouTubeWidgetHandshake = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
        '*'
      );
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
        '*'
      );
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onReady'] }),
        '*'
      );
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*'
      );
    } catch {}
  }, []);

  const kickEmbedAutoplay = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const isDmEmbed =
      videoSourceType === 'dailymotion' ||
      videoUrl.includes('dailymotion.com') ||
      videoUrl.includes('dai.ly');
    if (isDmEmbed) {
      try {
        win.postMessage(JSON.stringify({ command: 'play', parameters: [] }), '*');
        win.postMessage('play', '*');
      } catch {}
      if (!dmAutoplayKickTimerRef.current) {
        dmAutoplayKickTimerRef.current = window.setTimeout(() => {
          dmAutoplayKickTimerRef.current = null;
          if (isClosingRef.current || hasConfirmedPlaybackRef.current || lastProviderTimeMsgAtRef.current > 0) {
            return;
          }
          try {
            const w = iframeRef.current?.contentWindow;
            if (w) {
              w.postMessage(JSON.stringify({ command: 'muted', parameters: [true] }), '*');
              w.postMessage(JSON.stringify({ command: 'play', parameters: [] }), '*');
              w.postMessage('muted:true', '*');
              w.postMessage('play', '*');
              setYtMutedAutoplayNotice(true);
            }
          } catch {}
        }, 750);
      }
      return;
    }

    sendYouTubeWidgetHandshake();
    if (!ytAutoplayKickTimerRef.current) {
      ytAutoplayKickTimerRef.current = window.setTimeout(() => {
        ytAutoplayKickTimerRef.current = null;
        if (isClosingRef.current) return;
        const p = ytPlayerRef.current;
        const st =
          typeof p?.getPlayerState === 'function' ? p.getPlayerState() : playerStateRef.current;
        if (st === -1 || st === 5 || !hasConfirmedPlaybackRef.current) {
          try {
            p?.mute?.();
            p?.playVideo?.();
            const w = iframeRef.current?.contentWindow;
            w?.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
            w?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
            setYtMutedAutoplayNotice(true);
          } catch {}
        }
      }, 750);
    }
  }, [videoSourceType, videoUrl, sendYouTubeWidgetHandshake]);

  // Derive episode-relative progress from real video playback position and admin start/end times
  const emitCalculatedProgress = useCallback(
    (realVideoTime: number, realVideoDuration: number, forceAllow = false) => {
      if (realVideoTime < 0) return;
      if (!forceAllow && !hasConfirmedPlaybackRef.current) return;

      const startSec = parseTimeToSeconds(startTime) || 0;
      const endSec = parseTimeToSeconds(endTime);

      let epDuration = 0;
      if (endSec && endSec > startSec) {
        epDuration = endSec - startSec;
      } else if (realVideoDuration > startSec) {
        epDuration = realVideoDuration - startSec;
      } else if (realVideoDuration > 0) {
        epDuration = realVideoDuration;
      } else {
        // Metadata hasn't loaded yet — never fabricate a fake duration or overwrite saved progress
        return;
      }

      // Current time within this episode:
      const epCurrentTime = Math.max(0, realVideoTime - startSec);
      const cappedCurrentTime = epDuration > 0 ? Math.min(epDuration, epCurrentTime) : epCurrentTime;

      onProgressUpdateRef.current?.(cappedCurrentTime, epDuration, realVideoTime);
    },
    [startTime, endTime]
  );

  // Ensure YouTube IFrame API script is available
  useEffect(() => {
    if (!isOpen) return;
    if (typeof window !== 'undefined' && !(window as any).YT) {
      const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existingScript) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        const firstScriptTag = document.getElementsByTagName('script')[0];
        firstScriptTag?.parentNode?.insertBefore(tag, firstScriptTag);
      }
    }
  }, [isOpen]);

  // YouTube Real-Time Player & postMessage Listener (NO fake wall-clock ticker!)
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    const startSecNum = parseTimeToSeconds(startTime) || 0;
    const endSecNum = parseTimeToSeconds(endTime) || 0;

    const isTransientPreSeekZero = (cur: number): boolean =>
      openedInitialTimeRef.current > startSecNum + 5 &&
      cur <= startSecNum + 2 &&
      Date.now() - openedAtMsRef.current < 4000;

    const noteRealProviderPosition = (cur: number, dur: number, state?: number) => {
      if (dur > 0) {
        lastRealDurationRef.current = dur;
      }
      if (isTransientPreSeekZero(cur)) {
        return false;
      }
      lastRealVideoTimeRef.current = cur;
      lastProviderTimeMsgAtRef.current = Date.now();
      const movedFromOpen = Math.abs(cur - openedInitialTimeRef.current) >= 2;
      const elapsedSinceOpen = Date.now() - openedAtMsRef.current;
      if (
        state === 0 ||
        movedFromOpen ||
        (state === 1 && cur > startSecNum + 3 && elapsedSinceOpen >= 2000)
      ) {
        hasConfirmedPlaybackRef.current = true;
      }
      return true;
    };

    // 1. Listen for postMessage from YouTube & Dailymotion iframe to track real playback time
    const handleWindowMessage = (e: MessageEvent) => {
      try {
        let data = e.data;
        if (typeof data === 'string') {
          try {
            data = JSON.parse(data);
          } catch {
            // Dailymotion URL-encoded format: e.g. "event=timeupdate&time=12.34&duration=120" or "event=video_timechange&time=..."
            if (data.includes('timeupdate') || data.includes('timechange') || data.includes('time=') || data.includes('videoTime=')) {
              try {
                const params = new URLSearchParams(data);
                const t = params.get('videoTime') || params.get('time') || params.get('position');
                const d = params.get('videoDuration') || params.get('duration');
                if (t) {
                  const sec = parseFloat(t);
                  const durSec = d ? parseFloat(d) : 0;
                  if (!isNaN(sec) && sec >= 0) {
                    const accepted = noteRealProviderPosition(
                      Math.floor(sec),
                      !isNaN(durSec) && durSec > 0 ? Math.floor(durSec) : 0,
                      1
                    );
                    if (accepted) {
                      emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
                    }
                  }
                }
              } catch {}
            }
            return;
          }
        }

        if (!data || typeof data !== 'object') return;

        // YouTube format: handles both initialDelivery and infoDelivery (including nested progressState)
        if ((data.event === 'infoDelivery' || data.event === 'initialDelivery') && data.info) {
          const info = data.info;
          const ytCur =
            typeof info.currentTime === 'number' && !isNaN(info.currentTime)
              ? info.currentTime
              : typeof info.progressState?.current === 'number' && !isNaN(info.progressState.current)
              ? info.progressState.current
              : null;
          const ytDur =
            typeof info.duration === 'number' && info.duration > 0
              ? info.duration
              : typeof info.progressState?.duration === 'number' && info.progressState.duration > 0
              ? info.progressState.duration
              : 0;

          if (typeof info.playerState === 'number') {
            playerStateRef.current = info.playerState;
          }
          if (ytDur > 0) {
            lastRealDurationRef.current = ytDur;
          }
          if (ytCur !== null && ytCur >= 0) {
            noteRealProviderPosition(ytCur, ytDur, playerStateRef.current);
          }
          if (typeof info.playerState === 'number') {
            if (info.playerState === 0) {
              hasConfirmedPlaybackRef.current = true;
              const endPos = Math.max(
                lastRealVideoTimeRef.current,
                endSecNum > startSecNum ? endSecNum : lastRealDurationRef.current
              );
              if (endPos > 0) {
                lastRealVideoTimeRef.current = endPos;
                emitCalculatedProgress(Math.floor(endPos), Math.floor(lastRealDurationRef.current), true);
              }
            } else if (info.playerState === 2 && lastRealVideoTimeRef.current >= 0) {
              emitCalculatedProgress(
                Math.floor(lastRealVideoTimeRef.current),
                Math.floor(lastRealDurationRef.current)
              );
            }
          }
          return;
        }

        // Dailymotion formats: event can be 'video_timechange', 'timechange', 'player_timeupdate', 'timeupdate'
        const dmTime =
          typeof data.videoTime === 'number'
            ? data.videoTime
            : typeof data.time === 'number'
            ? data.time
            : typeof data.position === 'number'
            ? data.position
            : typeof data.state?.videoTime === 'number'
            ? data.state.videoTime
            : typeof data.state?.time === 'number'
            ? data.state.time
            : typeof data.data?.videoTime === 'number'
            ? data.data.videoTime
            : typeof data.data?.time === 'number'
            ? data.data.time
            : null;

        const dmDuration =
          typeof data.videoDuration === 'number'
            ? data.videoDuration
            : typeof data.duration === 'number'
            ? data.duration
            : typeof data.state?.videoDuration === 'number'
            ? data.state.videoDuration
            : typeof data.state?.duration === 'number'
            ? data.state.duration
            : typeof data.data?.videoDuration === 'number'
            ? data.data.videoDuration
            : 0;

        if (data.event === 'video_end' || data.event === 'end' || data.event === 'playback_end') {
          hasConfirmedPlaybackRef.current = true;
          const endPos = Math.max(
            lastRealVideoTimeRef.current,
            endSecNum > startSecNum ? endSecNum : dmDuration || lastRealDurationRef.current
          );
          if (dmDuration > 0) lastRealDurationRef.current = Math.floor(dmDuration);
          if (endPos > 0) {
            lastRealVideoTimeRef.current = Math.floor(endPos);
            emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current, true);
          }
          return;
        }

        if (dmTime !== null && !isNaN(dmTime) && dmTime >= 0) {
          const accepted = noteRealProviderPosition(
            Math.floor(dmTime),
            dmDuration > 0 ? Math.floor(dmDuration) : 0,
            1
          );
          if (accepted) {
            emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
          }
        }
      } catch {}
    };

    window.addEventListener('message', handleWindowMessage);

    // 2. Wrap iframe with YT.Player instance when ready
    const initYtPlayer = () => {
      if (!isMounted || !iframeRef.current || ytPlayerRef.current) return;
      const YT = (window as any).YT;
      if (YT && YT.Player) {
        try {
          ytPlayerRef.current = new YT.Player(iframeRef.current, {
            events: {
              onReady: (ev: any) => {
                sendYouTubeWidgetHandshake();
                try {
                  ev?.target?.playVideo?.();
                } catch {}
                if (detectIsMobileDevice() && !ytAutoplayKickTimerRef.current) {
                  ytAutoplayKickTimerRef.current = window.setTimeout(() => {
                    ytAutoplayKickTimerRef.current = null;
                    if (!isMounted || isClosingRef.current) return;
                    const st =
                      typeof ev?.target?.getPlayerState === 'function'
                        ? ev.target.getPlayerState()
                        : playerStateRef.current;
                    if (st === -1 || st === 5) {
                      try {
                        ev?.target?.mute?.();
                        ev?.target?.playVideo?.();
                        iframeRef.current?.contentWindow?.postMessage(
                          JSON.stringify({ event: 'command', func: 'mute', args: [] }),
                          '*'
                        );
                        iframeRef.current?.contentWindow?.postMessage(
                          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
                          '*'
                        );
                        setYtMutedAutoplayNotice(true);
                      } catch {}
                    }
                  }, 600);
                }
              },
              onStateChange: (event: any) => {
                if (!isMounted) return;
                try {
                  const state = event.data;
                  playerStateRef.current = state;
                  const cur = event.target.getCurrentTime();
                  const dur = event.target.getDuration();
                  if (typeof dur === 'number' && dur > 0) {
                    lastRealDurationRef.current = dur;
                  }
                  if (state === 0) {
                    hasConfirmedPlaybackRef.current = true;
                    const endPos = Math.max(
                      typeof cur === 'number' && !isNaN(cur) ? cur : 0,
                      endSecNum > startSecNum ? endSecNum : lastRealDurationRef.current
                    );
                    if (endPos > 0) {
                      lastRealVideoTimeRef.current = endPos;
                      emitCalculatedProgress(Math.floor(endPos), Math.floor(lastRealDurationRef.current), true);
                    }
                    return;
                  }
                  if (typeof cur === 'number' && !isNaN(cur) && cur >= 0) {
                    const accepted = noteRealProviderPosition(cur, dur > 0 ? dur : 0, state);
                    if (accepted && (state === 1 || state === 2)) {
                      emitCalculatedProgress(Math.floor(cur), Math.floor(lastRealDurationRef.current));
                    }
                  }
                } catch {}
              }
            }
          });
        } catch {}
      }
    };

    if ((window as any).YT && (window as any).YT.Player) {
      initYtPlayer();
    } else {
      const prevOnReady = (window as any).onYouTubeIframeAPIReady;
      (window as any).onYouTubeIframeAPIReady = () => {
        if (prevOnReady) prevOnReady();
        initYtPlayer();
      };
    }

    // Immediate handshake shortly after mount so YouTube starts streaming infoDelivery right away
    const handshakeTimer1 = window.setTimeout(sendYouTubeWidgetHandshake, 400);
    const handshakeTimer2 = window.setTimeout(sendYouTubeWidgetHandshake, 1500);

    // Helper to query latest real video time and persist progress
    const flushLatestProgress = () => {
      const p = ytPlayerRef.current;
      if (p && typeof p.getCurrentTime === 'function') {
        try {
          const cur = p.getCurrentTime();
          const dur = typeof p.getDuration === 'function' ? p.getDuration() : 0;
          const state = typeof p.getPlayerState === 'function' ? p.getPlayerState() : playerStateRef.current;
          if (typeof state === 'number') playerStateRef.current = state;
          if (typeof cur === 'number' && !isNaN(cur) && cur >= 0) {
            noteRealProviderPosition(cur, dur > 0 ? dur : 0, state);
          }
        } catch {}
      }

      const dm = dailymotionPlayerRef.current;
      if (dm && typeof dm.getState === 'function') {
        try {
          const res = dm.getState();
          if (res && typeof res.then === 'function') {
            res.then((st: any) => {
              if (st && typeof st.videoTime === 'number' && !isNaN(st.videoTime) && st.videoTime >= 0) {
                const dur = typeof st.videoDuration === 'number' && st.videoDuration > 0 ? st.videoDuration : 0;
                const accepted = noteRealProviderPosition(st.videoTime, dur, 1);
                if (accepted) {
                  emitCalculatedProgress(Math.floor(st.videoTime), Math.floor(lastRealDurationRef.current));
                }
              }
            }).catch(() => {});
          } else if (res && typeof res.videoTime === 'number' && !isNaN(res.videoTime) && res.videoTime >= 0) {
            const dur = typeof res.videoDuration === 'number' && res.videoDuration > 0 ? res.videoDuration : 0;
            noteRealProviderPosition(res.videoTime, dur, 1);
          }
        } catch {}
      }

      if (hasConfirmedPlaybackRef.current && lastRealVideoTimeRef.current >= 0) {
        emitCalculatedProgress(
          Math.floor(lastRealVideoTimeRef.current),
          Math.floor(lastRealDurationRef.current)
        );
      }
    };

    // 3. Dedicated 5-Second Reliable Progress Saver (no broken float modulo check!)
    const saveEveryFiveSecondsInterval = window.setInterval(() => {
      // Re-ping iframe widget channel if we haven't heard from provider yet
      if (Date.now() - lastProviderTimeMsgAtRef.current > 4000) {
        sendYouTubeWidgetHandshake();
        if (iframeRef.current?.contentWindow) {
          try {
            iframeRef.current.contentWindow.postMessage('{"command":"getTime"}', '*');
            iframeRef.current.contentWindow.postMessage('api:getState', '*');
          } catch {}
        }
      }

      // Persist progress every 5 seconds while playing, buffering, or unknown initial autoplay state
      if (
        playerStateRef.current === 1 ||
        playerStateRef.current === 3 ||
        playerStateRef.current === -1
      ) {
        flushLatestProgress();
      }
    }, 5000);

    // 4. Fallback 1-second playback clock ONLY when cross-origin iframe messages haven't arrived in >2.5s
    const playbackTimer = window.setInterval(() => {
      const hasRecentRealTime = Date.now() - lastProviderTimeMsgAtRef.current < 2500;
      const elapsedSinceOpen = Date.now() - openedAtMsRef.current;
      const hasKnownDuration = lastRealDurationRef.current > 0 || endSecNum > startSecNum;
      if (
        !hasRecentRealTime &&
        elapsedSinceOpen >= 2500 &&
        hasKnownDuration &&
        lastRealVideoTimeRef.current >= 0 &&
        (playerStateRef.current === 1 || playerStateRef.current === -1)
      ) {
        lastRealVideoTimeRef.current = Math.floor(lastRealVideoTimeRef.current) + 1;
        if (lastRealVideoTimeRef.current - openedInitialTimeRef.current >= 4) {
          hasConfirmedPlaybackRef.current = true;
        }
      }
    }, 1000);

    // Flush immediately if user backgrounds app, switches tab, or closes page
    const handleVisibilityOrUnload = () => {
      if (document.hidden) {
        flushLatestProgress();
      }
    };
    const handlePageHide = () => {
      flushLatestProgress();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      isMounted = false;
      window.clearTimeout(handshakeTimer1);
      window.clearTimeout(handshakeTimer2);
      if (ytAutoplayKickTimerRef.current) {
        window.clearTimeout(ytAutoplayKickTimerRef.current);
        ytAutoplayKickTimerRef.current = null;
      }
      if (dmAutoplayKickTimerRef.current) {
        window.clearTimeout(dmAutoplayKickTimerRef.current);
        dmAutoplayKickTimerRef.current = null;
      }
      window.clearInterval(saveEveryFiveSecondsInterval);
      window.clearInterval(playbackTimer);
      window.removeEventListener('message', handleWindowMessage);
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);

      // On unmount/close: capture the exact frame user was at
      flushLatestProgress();
      ytPlayerRef.current = null;
    };
  }, [isOpen, videoUrl, videoSourceType, startTime, endTime, emitCalculatedProgress, sendYouTubeWidgetHandshake]);

  // Real device screen orientation lock & immersive status-bar hiding on mobile episode/movie playback
  useEffect(() => {
    if (!isOpen) {
      hadEnteredNativeFullscreenRef.current = false;
      return;
    }
    setMobileOrientationOverride('landscape');
    mobileOrientationOverrideRef.current = 'landscape';

    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      hadEnteredNativeFullscreenRef.current = true;
    }

    const shouldLockLandscapeOnOpen = Boolean(
      isMobile && (isEpisodePlayback || episodeNumber !== undefined || autoFullscreenLandscapeOnMobile)
    );
    if (shouldLockLandscapeOnOpen) {
      if (autoFullscreenLandscapeOnMobile) {
        enterMobileImmersiveLandscape(document.documentElement, true);
      } else {
        lockDeviceLandscape(modalRootRef.current, false).catch(() => {});
      }
    }

    return () => {
      if (shouldLockLandscapeOnOpen) {
        exitMobileImmersiveLandscape();
      }
    };
  }, [isOpen, isMobile, isEpisodePlayback, episodeNumber, autoFullscreenLandscapeOnMobile]);

  const handleToggleDeviceOrientation = useCallback(() => {
    const nextOrientation: 'landscape' | 'vertical' =
      mobileOrientationOverrideRef.current === 'landscape' ? 'vertical' : 'landscape';
    setMobileOrientationOverride(nextOrientation);
    mobileOrientationOverrideRef.current = nextOrientation;
    if (nextOrientation === 'vertical') {
      lockDevicePortrait().catch(() => {});
    } else {
      lockDeviceLandscape(modalRootRef.current, true).catch(() => {});
    }
  }, []);



  // Dynamic Dailymotion SDK Player integration
  useEffect(() => {
    if (!isOpen || !videoUrl) return;

    const isDm =
      videoSourceType === 'dailymotion' ||
      videoUrl.includes('dailymotion.com') ||
      videoUrl.includes('dai.ly');

    if (!isDm) return;

    const cleanScriptSrc = extractDailymotionScriptSrc(dailymotionScriptUrl);
    const playerId = extractDailymotionPlayerId(cleanScriptSrc);
    const videoId = extractDailymotionVideoId(videoUrl);

    const startSec = parseTimeToSeconds(startTime) || 0;
    let effectiveSeekSec = startSec;
    if (initialCurrentTime !== undefined && initialCurrentTime > 0) {
      if (initialCurrentTime >= startSec) {
        effectiveSeekSec = Math.floor(initialCurrentTime);
      } else {
        effectiveSeekSec = Math.floor(startSec + initialCurrentTime);
      }
    }

    if (!videoId) return;

    let isMounted = true;

    let attempts = 0;
    const initDmPlayer = () => {
      if (!isMounted) return;
      const dm = (window as any).dailymotion;
      if (dm && dm.createPlayer && containerRef.current) {
        const container = containerRef.current;
        container.innerHTML = '';
        const targetId = 'dm-player-slot-' + Math.random().toString(36).substring(2, 9);
        container.id = targetId;
        dm.createPlayer(targetId, {
          video: videoId,
          player: playerId,
          params: {
            autoplay: true,
            mute: false,
            ...(effectiveSeekSec > 0 ? { startTime: effectiveSeekSec } : {})
          }
        })
          .then((playerInstance: any) => {
            if (isMounted) {
              dailymotionPlayerRef.current = playerInstance;
              setSdkFailed(false);

              if (effectiveSeekSec > 0 && typeof playerInstance.seek === 'function') {
                try {
                  playerInstance.seek(effectiveSeekSec);
                } catch {}
              }

              const handleDmTime = (ev: any) => {
                const t =
                  typeof ev?.videoTime === 'number'
                    ? ev.videoTime
                    : typeof ev?.time === 'number'
                    ? ev.time
                    : typeof ev?.state?.videoTime === 'number'
                    ? ev.state.videoTime
                    : typeof ev?.position === 'number'
                    ? ev.position
                    : typeof ev === 'number'
                    ? ev
                    : null;
                const d =
                  typeof ev?.videoDuration === 'number'
                    ? ev.videoDuration
                    : typeof ev?.duration === 'number'
                    ? ev.duration
                    : typeof ev?.state?.videoDuration === 'number'
                    ? ev.state.videoDuration
                    : typeof playerInstance?.duration === 'number'
                    ? playerInstance.duration
                    : 0;

                if (t !== null && !isNaN(t) && t >= 0) {
                  lastRealVideoTimeRef.current = Math.floor(t);
                  if (d > 0) lastRealDurationRef.current = Math.floor(d);
                  emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
                }
              };

              // Official Dailymotion Web Player SDK events: VIDEO_TIMECHANGE, etc.
              const dmEvents = (window as any).dailymotion?.events || {};
              const eventList = [
                dmEvents.VIDEO_TIMECHANGE || 'video_timechange',
                'video_timechange',
                'timechange',
                dmEvents.PLAYER_TIMEUPDATE || 'player_timeupdate',
                'player_timeupdate',
                'timeupdate',
                dmEvents.VIDEO_START || 'video_start',
                'video_start',
                dmEvents.VIDEO_PLAY || 'video_play',
                'video_play',
                dmEvents.VIDEO_PAUSE || 'video_pause',
                'video_pause',
                dmEvents.VIDEO_END || 'video_end',
                'video_end'
              ];

              eventList.forEach((evName) => {
                try {
                  playerInstance.on(evName, handleDmTime);
                } catch {}
              });

              // Poll player state regularly every 2.5 seconds to guarantee persistent storage sync
              const dmSyncInterval = setInterval(() => {
                if (!isMounted) {
                  clearInterval(dmSyncInterval);
                  return;
                }
                try {
                  if (typeof playerInstance.getState === 'function') {
                    const st = playerInstance.getState();
                    if (st && typeof st.then === 'function') {
                      st.then((s: any) => {
                        if (s) handleDmTime(s);
                      }).catch(() => {});
                    } else if (st) {
                      handleDmTime(st);
                    }
                  } else if (typeof playerInstance.videoTime === 'number') {
                    handleDmTime({ videoTime: playerInstance.videoTime });
                  } else if (lastRealVideoTimeRef.current >= 0) {
                    emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
                  }
                } catch {
                  if (lastRealVideoTimeRef.current >= 0) {
                    emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
                  }
                }
              }, 2500);
            }
          })
          .catch((err: any) => {
            console.warn('Dailymotion createPlayer error, falling back to iframe', err);
            if (isMounted) setSdkFailed(true);
          });
      } else if (attempts < 40) {
        attempts++;
        setTimeout(initDmPlayer, 100);
      } else {
        if (isMounted) setSdkFailed(true);
      }
    };

    let scriptTag = document.querySelector(`script[src="${cleanScriptSrc}"]`) as HTMLScriptElement;

    if (!(window as any).dailymotion) {
      if (!scriptTag) {
        scriptTag = document.createElement('script');
        scriptTag.src = cleanScriptSrc;
        scriptTag.async = true;
        scriptTag.onload = initDmPlayer;
        scriptTag.onerror = () => {
          if (isMounted) setSdkFailed(true);
        };
        document.head.appendChild(scriptTag);
      } else {
        scriptTag.addEventListener('load', initDmPlayer);
      }
    } else {
      initDmPlayer();
    }

    return () => {
      isMounted = false;
      if (dailymotionPlayerRef.current && dailymotionPlayerRef.current.destroy) {
        try {
          dailymotionPlayerRef.current.destroy();
        } catch {}
      }
      dailymotionPlayerRef.current = null;
    };
  }, [isOpen, videoUrl, videoSourceType, startTime, initialCurrentTime, dailymotionScriptUrl, emitCalculatedProgress]);

  // Reset close state on open/video change
  useEffect(() => {
    setIsClosing(false);
    isClosingRef.current = false;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen, videoUrl]);

  // Focus outer player root on desktop load so keyboard shortcuts (F, Esc, N) always work immediately
  useEffect(() => {
    if (isOpen && !isMobile) {
      const raf = requestAnimationFrame(() => {
        try {
          modalRootRef.current?.focus({ preventScroll: true });
        } catch {}
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isOpen, isMobile, videoUrl]);

  // Close handler: capture final frame progress and play smooth exit slide before unmounting
  const triggerAnimatedClose = useCallback((skipHistoryBack = false) => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);

    // Capture final real position from YT.Player if available
    const startSecOnClose = parseTimeToSeconds(startTime) || 0;
    const p = ytPlayerRef.current;
    if (p && typeof p.getCurrentTime === 'function') {
      try {
        p.pauseVideo?.();
        const cur = p.getCurrentTime();
        const dur = typeof p.getDuration === 'function' ? p.getDuration() : 0;
        if (typeof dur === 'number' && dur > 0) {
          lastRealDurationRef.current = dur;
        }
        const isPreSeekBlip =
          openedInitialTimeRef.current > startSecOnClose + 5 &&
          cur <= startSecOnClose + 2 &&
          Date.now() - openedAtMsRef.current < 4000;
        if (typeof cur === 'number' && !isNaN(cur) && cur >= 0 && !isPreSeekBlip) {
          lastRealVideoTimeRef.current = cur;
          if (Math.abs(cur - openedInitialTimeRef.current) >= 2) {
            hasConfirmedPlaybackRef.current = true;
          }
        }
      } catch {}
    }
    // Capture final real position from Dailymotion if available
    const dm = dailymotionPlayerRef.current;
    if (dm) {
      try {
        dm.pause?.();
        if (typeof dm.getState === 'function') {
          const st = dm.getState();
          if (st && typeof st.then === 'function') {
            st.then((s: any) => {
              if (s && typeof s.videoTime === 'number' && !isNaN(s.videoTime) && s.videoTime >= 0) {
                const dur = s.videoDuration ? Math.floor(s.videoDuration) : 0;
                if (dur > 0) lastRealDurationRef.current = dur;
                const isPreSeekBlip =
                  openedInitialTimeRef.current > startSecOnClose + 5 &&
                  s.videoTime <= startSecOnClose + 2 &&
                  Date.now() - openedAtMsRef.current < 4000;
                if (!isPreSeekBlip) {
                  lastRealVideoTimeRef.current = Math.floor(s.videoTime);
                  if (Math.abs(s.videoTime - openedInitialTimeRef.current) >= 2) {
                    hasConfirmedPlaybackRef.current = true;
                  }
                  if (hasConfirmedPlaybackRef.current) {
                    emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
                  }
                }
              }
            }).catch(() => {});
          } else if (st && typeof st.videoTime === 'number') {
            if (st.videoDuration) lastRealDurationRef.current = Math.floor(st.videoDuration);
            const isPreSeekBlip =
              openedInitialTimeRef.current > startSecOnClose + 5 &&
              st.videoTime <= startSecOnClose + 2 &&
              Date.now() - openedAtMsRef.current < 4000;
            if (!isPreSeekBlip) {
              lastRealVideoTimeRef.current = Math.floor(st.videoTime);
              if (Math.abs(st.videoTime - openedInitialTimeRef.current) >= 2) {
                hasConfirmedPlaybackRef.current = true;
              }
            }
          }
        } else if (typeof dm.videoTime === 'number') {
          lastRealVideoTimeRef.current = Math.floor(dm.videoTime);
        }
      } catch {}
    }
    if (hasConfirmedPlaybackRef.current && lastRealVideoTimeRef.current >= 0) {
      emitCalculatedProgress(lastRealVideoTimeRef.current, lastRealDurationRef.current);
    }

    closeTimerRef.current = window.setTimeout(() => {
      exitMobileImmersiveLandscape();
      onClose(skipHistoryBack);
    }, 265);
  }, [emitCalculatedProgress, onClose, startTime]);

  const handleModalClose = useCallback(() => {
    triggerAnimatedClose(false);
  }, [triggerAnimatedClose]);

  const { src, provider } = getEmbedSourceInfo(
    videoUrl,
    videoSourceType,
    startTime,
    endTime,
    dailymotionScriptUrl,
    initialCurrentTime
  );

  const isDirectFullscreenEmbed = Boolean(
    isOpen &&
      autoFullscreenLandscapeOnMobile &&
      (isEpisodePlayback || episodeNumber !== undefined) &&
      (provider === 'youtube' || provider === 'dailymotion' || provider === 'web')
  );

  // Track viewport size and mobile device state across portrait, landscape & fullscreen transitions
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(detectIsMobileDevice());
      setViewportDims({ w: window.innerWidth, h: window.innerHeight });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    document.addEventListener('fullscreenchange', handleResize);
    document.addEventListener('webkitfullscreenchange', handleResize as EventListener);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      document.removeEventListener('fullscreenchange', handleResize);
      document.removeEventListener('webkitfullscreenchange', handleResize as EventListener);
      screenOrientation?.removeEventListener?.('change', handleResize);
    };
  }, []);

  // Track native browser fullscreen state, lock mobile to landscape, and go straight back when user presses Back out of fullscreen
  useEffect(() => {
    if (!isOpen) {
      setIsNativeFullscreen(false);
      return;
    }
    const handleFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsNativeFullscreen(fsActive);
      if (fsActive) {
        hadEnteredNativeFullscreenRef.current = true;
      }
      if (isMobile && !isClosingRef.current) {
        if (fsActive) {
          // Always keep landscape when fullscreen is active
          setMobileOrientationOverride('landscape');
          mobileOrientationOverrideRef.current = 'landscape';
          lockDeviceLandscape(null, false).catch(() => {});
        } else if (
          hadEnteredNativeFullscreenRef.current &&
          (isDirectFullscreenEmbed || autoFullscreenLandscapeOnMobile)
        ) {
          // Hardware Back gesture exited fullscreen -> immediately return to previous page cleanly
          triggerAnimatedClose(false);
        } else if (
          mobileOrientationOverrideRef.current === 'landscape' &&
          (isEpisodePlayback || episodeNumber !== undefined)
        ) {
          lockDeviceLandscape(null, false).catch(() => {});
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange as EventListener);
    };
  }, [isOpen, isMobile, isDirectFullscreenEmbed, autoFullscreenLandscapeOnMobile, isEpisodePlayback, episodeNumber, triggerAnimatedClose]);

  // Reset inactivity timer & wake cursor immediately
  const wakeCursorActivity = useCallback(() => {
    setIsCursorHidden(false);
    if (cursorHideTimerRef.current) {
      window.clearTimeout(cursorHideTimerRef.current);
    }
    cursorHideTimerRef.current = window.setTimeout(() => {
      setIsCursorHidden(true);
    }, 5000);
  }, []);

  // Hide cursor after 5 seconds of inactivity whenever in fullscreen (native fullscreen OR direct fullscreen design)
  useEffect(() => {
    const shouldTrackCursor = isOpen && (isNativeFullscreen || isDirectFullscreenEmbed) && !isClosing;
    if (!shouldTrackCursor) {
      setIsCursorHidden(false);
      if (cursorHideTimerRef.current) {
        window.clearTimeout(cursorHideTimerRef.current);
        cursorHideTimerRef.current = null;
      }
      return;
    }

    wakeCursorActivity();
    window.addEventListener('mousemove', wakeCursorActivity, true);
    window.addEventListener('pointermove', wakeCursorActivity, true);
    window.addEventListener('mousedown', wakeCursorActivity, true);
    window.addEventListener('touchstart', wakeCursorActivity, true);
    window.addEventListener('keydown', wakeCursorActivity, true);
    document.addEventListener('fullscreenchange', wakeCursorActivity);

    return () => {
      window.removeEventListener('mousemove', wakeCursorActivity, true);
      window.removeEventListener('pointermove', wakeCursorActivity, true);
      window.removeEventListener('mousedown', wakeCursorActivity, true);
      window.removeEventListener('touchstart', wakeCursorActivity, true);
      window.removeEventListener('keydown', wakeCursorActivity, true);
      document.removeEventListener('fullscreenchange', wakeCursorActivity);
      if (cursorHideTimerRef.current) {
        window.clearTimeout(cursorHideTimerRef.current);
        cursorHideTimerRef.current = null;
      }
    };
  }, [isOpen, isNativeFullscreen, isDirectFullscreenEmbed, isClosing, wakeCursorActivity]);

  // Browser/device system Back listener: plays exact closing slide animation instead of instant flash
  useEffect(() => {
    if (!isOpen) return;
    const onSystemBack = (e: Event) => {
      e.preventDefault();
      triggerAnimatedClose(true);
    };
    window.addEventListener('dizi-player-system-back', onSystemBack);
    return () => window.removeEventListener('dizi-player-system-back', onSystemBack);
  }, [isOpen, triggerAnimatedClose]);

  // Keyboard shortcuts: Escape to close, N for next episode, F to fullscreen playerBox/modalRoot (preserving native YT & DM controls + cursor hiding)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        e.preventDefault();
        handleModalClose();
      } else if ((e.key === 'n' || e.key === 'N') && hasNextEpisode && onNextEpisode) {
        onNextEpisode();
      } else if ((e.key === 'f' || e.key === 'F') && !isMobile && provider === 'dailymotion') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        } else {
          const targetEl = isDirectFullscreenEmbed
            ? (modalRootRef.current || playerBoxRef.current)
            : (playerBoxRef.current || modalRootRef.current);
          if (targetEl && typeof targetEl.requestFullscreen === 'function') {
            targetEl.requestFullscreen().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isMobile, provider, isDirectFullscreenEmbed, hasNextEpisode, onNextEpisode, handleModalClose]);

  // Lock body/html scroll via shared ref-counted scrollLock
  useEffect(() => {
    if (!isOpen) return;
    acquireScrollLock();
    const prevScrollbarGutter = document.documentElement.style.scrollbarGutter;
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => {
      releaseScrollLock();
      document.documentElement.style.scrollbarGutter = prevScrollbarGutter;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const darknessPercent = backdropDarkness !== undefined ? backdropDarkness : 35;
  const darknessDecimal = Math.max(0, Math.min(100, darknessPercent)) / 100;
  const blurAmountPx = backdropBlur !== undefined ? backdropBlur : 0;
  const isCssRotatedLandscape = Boolean(
    isMobile && isDirectFullscreenEmbed && viewportDims.h > viewportDims.w
  );

  // Full landscape presentation: if mobile OS rotation lock prevents native landscape, rotate 90deg full-viewport cleanly
  if (isDirectFullscreenEmbed) {
    return (
      <div
        className="fixed inset-0 z-[250] overflow-hidden select-none bg-black"
        style={{
          backgroundColor: isClosing ? 'rgba(0, 0, 0, 0)' : '#000000',
          transition: 'background-color 260ms cubic-bezier(0.22, 1, 0.36, 1)'
        }}
      >
        <div
          ref={modalRootRef}
          tabIndex={-1}
          style={
            isCssRotatedLandscape
              ? {
                  position: 'fixed',
                  top: '50%',
                  left: '50%',
                  width: `${viewportDims.h}px`,
                  height: `${viewportDims.w}px`,
                  transform: isClosing
                    ? 'translate(-50%, -50%) rotate(90deg) translate3d(100%, 0, 0)'
                    : 'translate(-50%, -50%) rotate(90deg)',
                  transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                  cursor: isCursorHidden ? 'none' : undefined
                }
              : {
                  transform: isClosing ? 'translate3d(100vw, 0, 0)' : 'translate3d(0, 0, 0)',
                  transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                  cursor: isCursorHidden ? 'none' : undefined
                }
          }
          className={`${
            isCssRotatedLandscape ? '' : 'fixed inset-0 w-full h-full'
          } bg-black m-0 p-0 border-0 rounded-none overflow-hidden outline-none select-none flex items-center justify-center animate-in fade-in duration-200 ${
            isCursorHidden ? 'cursor-none [&_*]:!cursor-none' : ''
          }`}
        >
          <div
            ref={playerBoxRef}
            className="relative bg-black w-full h-full"
          >
            {/* Transparent inactivity cursor-hide shield so OS pointer hides reliably over cross-origin YouTube/Dailymotion iframes */}
            {isCursorHidden && (
              <div
                onMouseMove={wakeCursorActivity}
                onPointerMove={wakeCursorActivity}
                onMouseDown={wakeCursorActivity}
                onTouchStart={wakeCursorActivity}
                className="absolute inset-0 z-40 cursor-none bg-transparent"
              />
            )}

            <iframe
              id={ytIframeIdRef.current}
              ref={iframeRef}
              key={src}
              src={src}
              title={title}
              aria-label={title}
              data-no-tooltip="true"
              scrolling="no"
              onLoad={() => {
                kickEmbedAutoplay();
                if (!isMobile) {
                  try {
                    modalRootRef.current?.focus({ preventScroll: true });
                  } catch {}
                }
              }}
              className={`w-full h-full border-0 outline-none block ${isCursorHidden ? 'cursor-none' : ''}`}
              referrerPolicy="no-referrer-when-downgrade"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
            />
            {ytMutedAutoplayNotice && (provider === 'youtube' || provider === 'dailymotion') && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  try {
                    if (provider === 'dailymotion') {
                      iframeRef.current?.contentWindow?.postMessage(
                        JSON.stringify({ command: 'muted', parameters: [false] }),
                        '*'
                      );
                      iframeRef.current?.contentWindow?.postMessage(
                        JSON.stringify({ command: 'play', parameters: [] }),
                        '*'
                      );
                      iframeRef.current?.contentWindow?.postMessage('muted:false', '*');
                    } else {
                      ytPlayerRef.current?.unMute?.();
                      ytPlayerRef.current?.playVideo?.();
                      iframeRef.current?.contentWindow?.postMessage(
                        JSON.stringify({ event: 'command', func: 'unMute', args: [] }),
                        '*'
                      );
                    }
                  } catch {}
                  setYtMutedAutoplayNotice(false);
                }}
                className="absolute top-3 right-3 z-50 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/80 text-white text-xs font-semibold border border-white/25 cursor-pointer"
              >
                Tap to Unmute
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[250] overflow-hidden select-none"
      style={{
        backgroundColor: isClosing ? 'rgba(0, 0, 0, 0)' : 'rgba(0, 0, 0, 0.34)',
        transition: 'background-color 260ms cubic-bezier(0.22, 1, 0.36, 1)'
      }}
    >
      <div
        ref={modalRootRef}
        tabIndex={-1}
        style={{
          transform: isClosing ? 'translate3d(0, 100%, 0)' : 'translate3d(0, 0, 0)',
          transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          cursor: isNativeFullscreen && isCursorHidden ? 'none' : undefined
        }}
        className={`relative w-full h-full flex flex-col justify-between bg-black overflow-hidden outline-none select-none animate-in fade-in duration-300 ${
          isNativeFullscreen && isCursorHidden ? 'cursor-none [&_*]:!cursor-none' : ''
        }`}
      >
        {/* 1. Immersive Atmospheric Backdrop Image */}
        {playerBgImageUrl ? (
          <div
            className="absolute inset-0 z-0 bg-cover bg-center transition-all duration-700 pointer-events-none"
            style={{
              backgroundImage: `url(${playerBgImageUrl})`,
              filter: `blur(${blurAmountPx}px)`
            }}
          >
            <div
              className="absolute inset-0 transition-colors duration-500"
              style={{
                backgroundColor: `rgba(0, 0, 0, ${darknessDecimal})`
              }}
            />
          </div>
        ) : (
          <div
            className="absolute inset-0 z-0 transition-colors duration-500 pointer-events-none"
            style={{
              backgroundColor: `rgba(0, 0, 0, ${darknessDecimal})`
            }}
          />
        )}

        {/* 2. Top Header Navigation Bar */}
        <header className="relative z-40 w-full px-4 sm:px-8 py-3 sm:py-4 flex items-center justify-between pointer-events-auto shrink-0 select-none">
          {/* Left: Back Button (+ Title PNG Logo on Desktop) */}
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 z-20">
            <button
              onClick={handleModalClose}
              className="p-1.5 -ml-1.5 text-white hover:text-white/80 flex items-center justify-center transition-transform active:scale-90 cursor-pointer shrink-0"
              aria-label="Back to details"
            >
              <ChevronLeft className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.2]" />
            </button>

            {/* Desktop-only Title Logo beside back button */}
            <div className="hidden sm:flex items-center min-w-0">
              <TitleLogoOrText
                logoUrl={titleLogoUrl}
                title={title}
                align="left"
                verticalAlign="center"
                fallbackSize="sm"
                imgClassName="h-10 sm:h-12 md:h-14 lg:h-16 w-auto max-w-[200px] md:max-w-[260px] object-contain object-left select-none drop-shadow-md"
              />
            </div>
          </div>

          {/* Center Mobile Layout: Enlarged Title PNG Logo and Season/Episode text centered */}
          <div className="sm:hidden absolute left-1/2 -translate-x-1/2 flex flex-col items-center justify-center max-w-[55vw] pointer-events-none select-none z-10 text-center">
            <TitleLogoOrText
              logoUrl={titleLogoUrl}
              title={title}
              align="center"
              verticalAlign="center"
              fallbackSize="xs"
              imgClassName="h-9 xs:h-11 sm:h-13 w-auto max-w-[160px] xs:max-w-[200px] object-contain object-center select-none drop-shadow-md"
            />
            {(seasonNumber !== undefined || episodeNumber !== undefined) && (
              <span className="text-white/95 font-bold text-[11px] xs:text-xs tracking-wider drop-shadow-md mt-0.5 whitespace-nowrap">
                {hasMultipleSeasons ? `S:${seasonNumber || 1} E:${episodeNumber || 1}` : `E${episodeNumber || 1}`}
              </span>
            )}
          </div>

          {/* Center Desktop Layout: Season & Episode Teller (S:1 E:1 or E1 for single-season) */}
          {(seasonNumber !== undefined || episodeNumber !== undefined) && (
            <div className="hidden sm:block absolute left-1/2 -translate-x-1/2 text-white font-bold text-sm sm:text-base md:text-lg tracking-wider drop-shadow-md pointer-events-none select-none z-10">
              {hasMultipleSeasons ? `S:${seasonNumber || 1} E:${episodeNumber || 1}` : `E${episodeNumber || 1}`}
            </div>
          )}

          {/* Right: Mobile Device Orientation Toggle Button + Next >| Pill Button */}
          <div className="flex items-center justify-end gap-2 z-20">
            {isMobile && (
              <button
                type="button"
                onClick={handleToggleDeviceOrientation}
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/15 flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
                aria-label={
                  mobileOrientationOverride === 'landscape'
                    ? 'Switch device to vertical orientation'
                    : 'Switch device to landscape orientation'
                }
              >
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none">
                  <g transform="rotate(-45 12 12)">
                    <rect x="8.5" y="4.5" width="7" height="15" rx="1.4" stroke="currentColor" strokeWidth="1.9" />
                  </g>
                  <path
                    d="M14.5 3.6A8.5 8.5 0 0 1 20.6 10.6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path d="M15.4 2.2L12.9 3.6L15.1 5.3Z" fill="currentColor" />
                  <path
                    d="M9.5 20.4A8.5 8.5 0 0 1 3.4 13.4"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path d="M8.6 21.8L11.1 20.4L8.9 18.7Z" fill="currentColor" />
                </svg>
              </button>
            )}
            {hasNextEpisode && onNextEpisode && (
              <button
                onClick={onNextEpisode}
                className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-1.5 sm:py-2 rounded-full bg-white/20 hover:bg-white/30 active:scale-95 text-white text-xs sm:text-sm font-semibold transition-all cursor-pointer shadow-lg backdrop-blur-md border border-white/15 shrink-0"
                aria-label="Next Episode"
              >
                <span>Next</span>
                <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-white" />
              </button>
            )}
          </div>
        </header>

        {/* 3. Centered Video Player Screen */}
        <div className="relative z-30 flex-1 w-full flex items-center justify-center min-h-0 overflow-hidden p-3 sm:p-5 md:p-6 lg:p-8">
          <div
            className="relative w-full flex items-center justify-center max-w-[360px] xs:max-w-[440px] sm:max-w-[560px] md:max-w-[640px] lg:max-w-[680px]"
            style={{ maxHeight: 'calc(65vh)' }}
          >
            <div
              ref={playerBoxRef}
              className={`relative w-full overflow-hidden bg-black flex items-center justify-center ${
                isNativeFullscreen
                  ? 'w-screen h-screen rounded-none border-0 shadow-none'
                  : 'aspect-[16/9] rounded-[18px] sm:rounded-[22px] border border-white/10 shadow-2xl'
              } ${isNativeFullscreen && isCursorHidden ? 'cursor-none [&_*]:!cursor-none' : ''}`}
              style={
                isNativeFullscreen
                  ? undefined
                  : {
                      clipPath: 'inset(0 round 20px)',
                      WebkitClipPath: 'inset(0 round 20px)',
                      borderRadius: '20px',
                      WebkitMaskImage: '-webkit-radial-gradient(white, black)',
                      transform: 'translateZ(0)',
                      isolation: 'isolate'
                    }
              }
            >
              {/* Transparent inactivity cursor-hide shield while fullscreened so OS cursor hides over YouTube & Dailymotion */}
              {isNativeFullscreen && isCursorHidden && (
                <div
                  onMouseMove={wakeCursorActivity}
                  onPointerMove={wakeCursorActivity}
                  onMouseDown={wakeCursorActivity}
                  className="absolute inset-0 z-40 cursor-none bg-transparent"
                />
              )}

              <iframe
                id={ytIframeIdRef.current}
                ref={iframeRef}
                key={src}
                src={src}
                title={title}
                aria-label={title}
                data-no-tooltip="true"
                scrolling="no"
                onLoad={() => {
                  sendYouTubeWidgetHandshake();
                  if (!isMobile) {
                    try {
                      modalRootRef.current?.focus({ preventScroll: true });
                    } catch {}
                  }
                }}
                className={`w-full h-full border-0 outline-none block overflow-hidden ${
                  isNativeFullscreen ? 'rounded-none' : 'rounded-[18px] sm:rounded-[22px]'
                } ${isNativeFullscreen && isCursorHidden ? 'cursor-none' : ''}`}
                style={
                  isNativeFullscreen
                    ? undefined
                    : {
                        borderRadius: '20px',
                        clipPath: 'inset(0 round 20px)',
                        WebkitClipPath: 'inset(0 round 20px)',
                        transform: 'translateZ(0)'
                      }
                }
                referrerPolicy="no-referrer-when-downgrade"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
