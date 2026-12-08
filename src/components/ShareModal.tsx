import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Show } from '../types';
import { X, Link2, Check, MessageCircle, Send, Mail, MoreHorizontal, MoreVertical, ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaImage } from './MediaImage';
import { ShowTitleLogo } from './ShowTitleLogo';
import { resolveShowShareMeta, formatShareOverLinkText, hexToRgbTuple } from '../utils/shareMeta';
import { detectIsMobileDevice } from '../utils/deviceLayout';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';
import { useSheetDragDismiss } from '../utils/useSheetDragDismiss';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  show: Show;
  platformName?: string;
  shareStyle?: 'classic' | 'minimal';
}

// Hollow white WhatsApp icon matching the exact speech-bubble ring + classic filled handset reference
const WhatsAppOutlineIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M12.02 2.25c-5.36 0-9.71 4.34-9.71 9.69 0 1.88.54 3.63 1.47 5.12L2.45 21.7l4.78-1.25c1.43.78 3.06 1.22 4.79 1.22 5.36 0 9.71-4.34 9.71-9.73 0-5.35-4.35-9.69-9.71-9.69z"
      stroke="currentColor"
      strokeWidth="2.05"
      strokeLinejoin="round"
    />
    <path
      fill="currentColor"
      d="M16.58 14.37c-.25-.13-1.48-.73-1.71-.81-.23-.08-.4-.13-.57.12-.17.25-.65.81-.8.98-.15.17-.29.19-.54.06-.25-.13-1.06-.39-2.01-1.24-.74-.66-1.24-1.48-1.39-1.73-.15-.25-.02-.38.11-.51.11-.11.25-.29.38-.44.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.57-1.36-.78-1.87-.2-.49-.41-.42-.57-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1s.9 2.44 1.03 2.61c.13.17 1.77 2.71 4.29 3.8.6.26 1.07.41 1.43.53.6.19 1.15.16 1.58.1.48-.07 1.48-.6 1.69-1.19.21-.59.21-1.09.15-1.19-.07-.11-.23-.17-.48-.3z"
    />
  </svg>
);

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  show,
  platformName = 'Dizi Urdu',
  shareStyle = 'classic'
}) => {
  const [copied, setCopied] = useState(false);
  const [moreToast, setMoreToast] = useState(false);
  const [isMobileView, setIsMobileView] = useState<boolean>(() => detectIsMobileDevice());
  const [isRendered, setIsRendered] = useState<boolean>(isOpen);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const closeTimerRef = useRef<number | null>(null);
  const desktopRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setIsMobileView(detectIsMobileDevice());
    onResize();
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Animate enter / exit cleanly (especially subtle raise-up / raise-down for 2nd desktop style)
  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      setIsRendered(true);
      setIsVisible(false);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setIsVisible(false);
      setIsRendered(false);
    }
  }, [isOpen]);

  const handleAnimatedClose = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    setIsVisible(false);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsRendered(false);
      onClose();
    }, 170);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Lock background scroll cleanly while ShareModal is open (without pausing background preview)
  useEffect(() => {
    if (!isOpen) return;
    acquireScrollLock();

    const lockedEls: Array<{ el: HTMLElement; prevOverflowY: string }> = [];
    document
      .querySelectorAll<HTMLElement>('[data-share-overlay-scroll="true"], [data-modal-open="true"]')
      .forEach((el) => {
        lockedEls.push({ el, prevOverflowY: el.style.overflowY });
        el.style.overflowY = 'hidden';
      });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleAnimatedClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      releaseScrollLock();
      lockedEls.forEach(({ el, prevOverflowY }) => {
        el.style.overflowY = prevOverflowY;
      });
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleAnimatedClose]);

  const { sheetRef, dragY, handleDragBind, sheetDragStyle } = useSheetDragDismiss({
    isOpen: isRendered && isMobileView,
    onDismiss: handleAnimatedClose
  });

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const currentHost = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';

  const slug = show.slug || show.id;
  const shareUrl = `${currentOrigin}/watch/${slug}`;

  const { shareTitle, shareDescription, linkPreviewImage, displayBackdrop, ambianceColor } =
    resolveShowShareMeta(show, platformName, isMobileView);
  const shareOverLinkText = formatShareOverLinkText(show.title, platformName);
  const ogProxyImage = `${currentOrigin}/api/og-image.jpg?slug=${encodeURIComponent(slug)}`;
  const [ambR, ambG, ambB] = hexToRgbTuple(ambianceColor);

  // Sync OpenGraph & Twitter Card meta tags strictly from Admin Panel Link Preview fields
  useEffect(() => {
    if (!isOpen) return;
    const prevTitle = document.title;
    document.title = shareTitle;

    const setMeta = (attrName: string, attrVal: string, contentVal: string) => {
      if (!contentVal) return;
      let el = document.querySelector(`meta[${attrName}="${attrVal}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrVal);
        document.head.appendChild(el);
      }
      el.setAttribute('content', contentVal);
    };

    setMeta('property', 'og:title', shareTitle);
    setMeta('property', 'og:description', shareDescription);
    if (ogProxyImage || linkPreviewImage) {
      const targetOgImg = ogProxyImage || linkPreviewImage;
      setMeta('property', 'og:image', targetOgImg);
      setMeta('property', 'og:image:url', targetOgImg);
      setMeta('property', 'og:image:secure_url', targetOgImg);
      setMeta('property', 'og:image:type', 'image/jpeg');
      setMeta('name', 'twitter:image', targetOgImg);
    }
    setMeta('property', 'og:url', shareUrl);
    setMeta('property', 'og:site_name', platformName || currentHost);
    setMeta('property', 'og:type', 'video.other');
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', shareTitle);
    setMeta('name', 'twitter:description', shareDescription);

    return () => {
      document.title = prevTitle;
    };
  }, [isOpen, shareTitle, shareDescription, linkPreviewImage, shareUrl, platformName, currentHost]);

  if (!isRendered && !isOpen) return null;

  const copyShareUrl = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleCopyLink = async () => {
    await copyShareUrl();
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleMoreOptions = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareOverLinkText,
          url: shareUrl
        });
        return;
      } catch {
        // Fallback silently if user cancels or platform blocks share sheet
      }
    }
    await copyShareUrl();
    setMoreToast(true);
    setTimeout(() => setMoreToast(false), 2200);
  };

  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(
    `${shareOverLinkText}\n${shareUrl}`
  )}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    shareOverLinkText
  )}&url=${encodeURIComponent(shareUrl)}`;
  const emailUrl = `mailto:?subject=${encodeURIComponent(shareOverLinkText)}&body=${encodeURIComponent(
    `${shareOverLinkText}\n${shareUrl}`
  )}`;

  const sharePlatforms = [
    {
      name: 'WhatsApp',
      icon: MessageCircle,
      color: 'bg-[#25D366] hover:bg-[#20ba59]',
      textColor: 'text-white',
      url: whatsappUrl
    },
    {
      name: 'Facebook',
      icon: () => (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      ),
      color: 'bg-[#1877F2] hover:bg-[#166fe5]',
      textColor: 'text-white',
      url: facebookUrl
    },
    {
      name: 'X',
      icon: () => (
        <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
      color: 'bg-zinc-900 hover:bg-zinc-800 border border-white/20',
      textColor: 'text-white',
      url: xUrl
    },
    {
      name: 'Telegram',
      icon: Send,
      color: 'bg-[#0088cc] hover:bg-[#0077b5]',
      textColor: 'text-white',
      url: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareOverLinkText)}`
    },
    {
      name: 'LinkedIn',
      icon: () => (
        <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24">
          <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
        </svg>
      ),
      color: 'bg-[#0077b5] hover:bg-[#006097]',
      textColor: 'text-white',
      url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`
    },
    {
      name: 'Pinterest',
      icon: () => (
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
          <path d="M12 0a12 12 0 0 0-4.37 23.18c-.06-.98-.12-2.48.02-3.55.13-.97.87-3.7.87-3.7s-.22-.44-.22-1.1c0-1.03.6-1.8 1.34-1.8.63 0 .94.47.94 1.04 0 .63-.4 1.58-.61 2.46-.17.74.37 1.35 1.1 1.35 1.32 0 2.34-1.39 2.34-3.4 0-1.78-1.28-3.03-3.1-3.03-2.27 0-3.6 1.7-3.6 3.46 0 .68.26 1.42.59 1.82.06.08.07.15.05.23-.06.24-.19.77-.22.88-.04.14-.12.17-.28.1-1.04-.48-1.69-2-1.69-3.21 0-2.62 1.9-5.02 5.48-5.02 2.88 0 5.11 2.05 5.11 4.79 0 2.85-1.8 5.15-4.3 5.15-.84 0-1.63-.44-1.9-.96l-.52 1.98c-.19.72-.7 1.62-1.04 2.18A12 12 0 1 0 12 0z" />
        </svg>
      ),
      color: 'bg-[#E60023] hover:bg-[#c9001f]',
      textColor: 'text-white',
      url: `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(shareUrl)}&media=${encodeURIComponent(ogProxyImage || linkPreviewImage)}&description=${encodeURIComponent(shareOverLinkText)}`
    },
    {
      name: 'Email',
      icon: Mail,
      color: 'bg-zinc-700 hover:bg-zinc-600',
      textColor: 'text-white',
      url: emailUrl
    }
  ];

  const yearLabel = (show.releaseYear || '').split('-')[0].trim();
  const runtimeLabel =
    show.type === 'series'
      ? show.durationOrSeasons || `${show.seasons?.length || 1} Season${(show.seasons?.length || 1) > 1 ? 's' : ''}`
      : show.durationOrSeasons || 'Movie';
  const primaryGenre = Array.isArray(show.genres) && show.genres.length > 0 ? show.genres.slice(0, 2).join(', ') : '';
  const compactInfoItems = [yearLabel, show.maturityRating, runtimeLabel, primaryGenre].filter(Boolean);

  const scrollDesktopRow = (dir: 'left' | 'right') => {
    const el = desktopRowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -200 : 200, behavior: 'smooth' });
  };

  if (typeof document === 'undefined') return null;

  // =========================================================================
  // 2ND SHARE STYLE ('minimal')
  // =========================================================================
  if (shareStyle === 'minimal') {
    if (!isMobileView) {
      // DESKTOP 2ND SHARE STYLE:
      // Centered dark card, subtle raise-up / raise-down motion (~12px),
      // outside click dismisses, background scroll locked, preview keeps playing.
      return createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Share ${show.title}`}
          onClick={handleAnimatedClose}
          style={{
            backgroundColor: isVisible ? 'rgba(0, 0, 0, 0.52)' : 'rgba(0, 0, 0, 0)',
            transition: 'background-color 180ms ease-out'
          }}
          className="fixed inset-0 z-[260] flex items-center justify-center p-4 select-none backdrop-blur-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              opacity: isVisible ? 1 : 0,
              transform: isVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
              transition: 'opacity 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
            }}
            className="w-full max-w-[540px] rounded-[18px] bg-black border-0 shadow-[0_24px_70px_rgba(0,0,0,0.92)] overflow-hidden text-white"
          >
            {/* Header: Share left, bare X right */}
            <div className="px-6 py-4.5 flex items-center justify-between border-b border-white/[0.12]">
              <h2 className="text-[20px] font-bold tracking-tight text-white">Share</h2>
              <button
                type="button"
                onClick={handleAnimatedClose}
                aria-label="Close Share"
                className="p-1.5 -mr-1.5 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5.5 h-5.5 stroke-[1.75]" />
              </button>
            </div>

            {/* 4 Monochrome Icons Row */}
            <div className="px-8 pt-6 pb-5 grid grid-cols-4 gap-3">
              {/* Email */}
              <a
                href={emailUrl}
                className="flex flex-col items-center gap-2.5 py-1 text-white/90 hover:text-white group cursor-pointer"
              >
                <span className="h-7 flex items-center justify-center transition-transform group-hover:scale-105 group-active:scale-95">
                  <Mail className="w-6 h-6 stroke-[1.75]" />
                </span>
                <span className="text-[13px] font-medium text-white/90 group-hover:text-white">
                  Email
                </span>
              </a>

              {/* Facebook */}
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2.5 py-1 text-white/90 hover:text-white group cursor-pointer"
              >
                <span className="h-7 flex items-center justify-center transition-transform group-hover:scale-105 group-active:scale-95">
                  <svg className="w-6 h-6 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                  </svg>
                </span>
                <span className="text-[13px] font-medium text-white/90 group-hover:text-white">
                  Facebook
                </span>
              </a>

              {/* X */}
              <a
                href={xUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2.5 py-1 text-white/90 hover:text-white group cursor-pointer"
              >
                <span className="h-7 flex items-center justify-center transition-transform group-hover:scale-105 group-active:scale-95">
                  <svg className="w-5.5 h-5.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                </span>
                <span className="text-[13px] font-medium text-white/90 group-hover:text-white">
                  X
                </span>
              </a>

              {/* Whatsapp (transparent white outline icon) */}
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2.5 py-1 text-white/90 hover:text-white group cursor-pointer"
              >
                <span className="h-7 flex items-center justify-center transition-transform group-hover:scale-105 group-active:scale-95">
                  <WhatsAppOutlineIcon className="w-6 h-6" />
                </span>
                <span className="text-[13px] font-medium text-white/90 group-hover:text-white">
                  Whatsapp
                </span>
              </a>
            </div>

            {/* Full-width Copy link CTA */}
            <div className="px-6 pb-6 pt-1">
              <button
                type="button"
                onClick={handleCopyLink}
                className={`w-full py-3 rounded-[10px] text-[15px] font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white/[0.16] hover:bg-white/[0.24] text-white'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-4.5 h-4.5 stroke-[2.5]" />
                    <span>Link copied</span>
                  </>
                ) : (
                  <span>Copy link</span>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      );
    }

    // MOBILE 2ND SHARE STYLE (Hybrid):
    // - Draggable top pill bar
    // - Header: Backdrop 16:9 thumbnail + Show title + website domain + circular X button
    // - Vertical list: WhatsApp (desktop transparent white outline icon), Copy link, More
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${show.title}`}
        onClick={handleAnimatedClose}
        style={{
          backgroundColor: isVisible ? 'rgba(0, 0, 0, 0.58)' : 'rgba(0, 0, 0, 0)',
          transition: 'background-color 200ms ease-out'
        }}
        className="fixed inset-0 z-[260] flex items-end justify-center select-none"
      >
        <div
          ref={sheetRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...sheetDragStyle,
            transform:
              dragY > 0
                ? sheetDragStyle.transform
                : isVisible
                ? 'translate3d(0, 0, 0)'
                : 'translate3d(0, 100%, 0)'
          }}
          className="w-full max-w-[520px] bg-[#16171d] border-t border-white/[0.08] rounded-t-[20px] pt-1.5 pb-[max(env(safe-area-inset-bottom),20px)] shadow-[0_-18px_50px_rgba(0,0,0,0.88)] overflow-hidden"
        >
          {/* Draggable Top Bar Handle */}
          <div
            {...handleDragBind}
            className="w-full pt-1.5 pb-3 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
          >
            <div className="w-10 h-1 rounded-full bg-white/35" />
          </div>

          {/* Hybrid Header: Backdrop 16:9 + Title + Domain + Circular X */}
          <div className="px-4 pb-4 flex items-center gap-3.5 border-b border-white/[0.08]">
            <div className="w-[112px] aspect-video rounded-lg overflow-hidden bg-black shrink-0 border border-white/[0.08] shadow-md">
              <MediaImage
                src={displayBackdrop}
                fallbackTitle={show.title}
                hideFallback={true}
                className="w-full h-full object-cover object-center"
              />
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-[15px] font-bold text-white leading-snug line-clamp-2">
                {show.title}
              </h3>
              <p className="text-[13px] text-zinc-400 mt-0.5 truncate">
                {currentHost}
              </p>
            </div>

            <button
              type="button"
              onClick={handleAnimatedClose}
              aria-label="Close Share"
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 active:scale-90 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Vertical Action List: WhatsApp, Copy link, More */}
          <div className="px-2 pt-2 space-y-0.5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center gap-4 text-white hover:bg-white/[0.07] active:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <span className="w-6 flex items-center justify-center shrink-0 text-white">
                <WhatsAppOutlineIcon className="w-5.5 h-5.5" />
              </span>
              <span className="text-[15px] font-medium text-white">WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center gap-4 text-white hover:bg-white/[0.07] active:bg-white/[0.12] transition-colors cursor-pointer text-left"
            >
              <span className="w-6 flex items-center justify-center shrink-0">
                {copied ? (
                  <Check className="w-5 h-5 text-emerald-400 stroke-[2.4]" />
                ) : (
                  <Link2 className="w-5 h-5 text-white" />
                )}
              </span>
              <span className={`text-[15px] font-medium ${copied ? 'text-emerald-400' : 'text-white'}`}>
                {copied ? 'Link copied' : 'Copy link'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleMoreOptions}
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center gap-4 text-white hover:bg-white/[0.07] active:bg-white/[0.12] transition-colors cursor-pointer text-left"
            >
              <span className="w-6 flex items-center justify-center shrink-0 text-white">
                <MoreVertical className="w-5 h-5" />
              </span>
              <span className="text-[15px] font-medium text-white">
                {moreToast ? 'Link copied' : 'More'}
              </span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // =========================================================================
  // CLASSIC SHARE STYLE ('classic')
  // =========================================================================
  return createPortal(
    <div
      className={`fixed inset-0 z-[260] bg-black/75 backdrop-blur-sm flex justify-center transition-opacity duration-200 ${
        isMobileView ? 'items-end' : 'items-center p-4'
      } ${isVisible ? 'opacity-100' : 'opacity-0'}`}
      onClick={handleAnimatedClose}
    >
      {/* Ambient Popout Card Wrapper */}
      <div
        ref={isMobileView ? sheetRef : undefined}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: `linear-gradient(180deg, rgba(${ambR}, ${ambG}, ${ambB}, 0.24) 0%, rgba(18, 19, 24, 0.96) 52%, #111216 100%)`,
          borderColor: `rgba(${ambR}, ${ambG}, ${ambB}, 0.34)`,
          boxShadow: `0 24px 70px rgba(0, 0, 0, 0.88), 0 0 60px rgba(${ambR}, ${ambG}, ${ambB}, 0.25)`,
          ...(isMobileView
            ? {
                ...sheetDragStyle,
                transform:
                  dragY > 0
                    ? sheetDragStyle.transform
                    : isVisible
                    ? 'translate3d(0, 0, 0)'
                    : 'translate3d(0, 100%, 0)'
              }
            : {
                opacity: isVisible ? 1 : 0,
                transform: isVisible ? 'scale(1)' : 'scale(0.96)',
                transition: 'opacity 180ms ease-out, transform 180ms ease-out'
              })
        }}
        className={`relative w-full border overflow-hidden select-none ${
          isMobileView ? 'max-w-[460px] rounded-t-3xl' : 'max-w-[480px] rounded-2xl'
        }`}
      >
        {/* Mobile Draggable Top Pill Handle */}
        {isMobileView && (
          <div
            {...handleDragBind}
            className="absolute top-0 inset-x-0 z-40 pt-2 pb-2.5 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
          >
            <div className="w-10 h-1 rounded-full bg-white/55 shadow-sm" />
          </div>
        )}

        {/* Soft Admin-Selected Ambiance Glow Behind Artwork & Top Area */}
        <div
          className="pointer-events-none absolute -top-12 inset-x-0 h-64 opacity-70 blur-2xl"
          style={{
            background: `radial-gradient(ellipse 85% 70% at 50% 25%, rgba(${ambR}, ${ambG}, ${ambB}, 0.55) 0%, transparent 78%)`
          }}
        />

        {/* Top Backdrop Hero Card with PNG Logo & Info */}
        <div className="relative w-full aspect-video bg-black overflow-hidden">
          <MediaImage
            src={displayBackdrop}
            fallbackTitle={show.title}
            hideFallback={true}
            className="w-full h-full object-cover object-center"
          />

          {/* Top Close Button */}
          <button
            onClick={handleAnimatedClose}
            className="absolute top-3 right-3 z-30 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer transition-colors border border-white/15"
            aria-label="Close Share Popout"
          >
            <X className="w-4.5 h-4.5" />
          </button>

          {/* Bottom Merge Gradient infused with dark ambiance */}
          <div
            className="absolute inset-x-0 bottom-0 h-32 pointer-events-none z-10"
            style={{
              background: `linear-gradient(to top, rgba(16,17,22,1) 0%, rgba(16,17,22,0.82) 32%, rgba(16,17,22,0.34) 68%, transparent 100%)`
            }}
          />

          {/* Title PNG Logo & Compact Info Overlaid at Bottom Left */}
          <div className="absolute bottom-3.5 left-4 right-4 z-20 flex flex-col items-start gap-1.5 pointer-events-none">
            <ShowTitleLogo
              show={show}
              align="left"
              fallbackSize="sm"
              className="max-h-12 sm:max-h-14 max-w-[230px] sm:max-w-[260px]"
            />

            {compactInfoItems.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap text-xs sm:text-[13px] font-medium text-zinc-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                {compactInfoItems.map((item, idx) => (
                  <React.Fragment key={`${item}-${idx}`}>
                    {idx > 0 && <span className="text-white/50 text-[10px]">•</span>}
                    <span>{item}</span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Share Options Section */}
        <div className="relative z-20 px-4 sm:px-5 pt-2.5 pb-6 md:pb-5 space-y-3.5">
          {/* Header Label + Host/Copied Feedback */}
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold text-zinc-300 tracking-wide">
              Share Title
            </span>
            {(copied || moreToast) && (
              <span className="text-xs font-semibold text-emerald-400 animate-in fade-in duration-150">
                Link copied to clipboard
              </span>
            )}
          </div>

          {/* DESKTOP LAYOUT: Copy Link + More Options moved to upper horizontal scrollable row with all social platforms */}
          {!isMobileView ? (
            <div className="relative group/sharerow">
              <button
                type="button"
                onClick={() => scrollDesktopRow('left')}
                aria-label="Scroll share options left"
                className="absolute -left-2 top-[26px] -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/75 hover:bg-black text-white border border-white/15 flex items-center justify-center opacity-0 group-hover/sharerow:opacity-100 transition-opacity cursor-pointer shadow-lg"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollDesktopRow('right')}
                aria-label="Scroll share options right"
                className="absolute -right-2 top-[26px] -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/75 hover:bg-black text-white border border-white/15 flex items-center justify-center opacity-0 group-hover/sharerow:opacity-100 transition-opacity cursor-pointer shadow-lg"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div
                ref={desktopRowRef}
                onWheel={(e) => {
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && desktopRowRef.current) {
                    desktopRowRef.current.scrollLeft += e.deltaY;
                  }
                }}
                className="flex items-start gap-3.5 overflow-x-auto no-scrollbar py-1 px-0.5 scroll-smooth"
              >
                {/* Copy Link (Upper Row First Option) */}
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-14 group cursor-pointer"
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-95 ${
                      copied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white border border-white/15'
                    }`}
                  >
                    {copied ? <Check className="w-5 h-5 stroke-[2.5]" /> : <Link2 className="w-5 h-5" />}
                  </div>
                  <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white text-center truncate w-full">
                    {copied ? 'Copied' : 'Copy Link'}
                  </span>
                </button>

                {/* More Options (Upper Row Second Option) */}
                <button
                  type="button"
                  onClick={handleMoreOptions}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-14 group cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/15 flex items-center justify-center shadow-md transition-transform active:scale-95">
                    <MoreHorizontal className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white text-center truncate w-full">
                    More Options
                  </span>
                </button>

                {/* Horizontally Scrollable Social Apps */}
                {sharePlatforms.map((item) => {
                  const Icon = item.icon;
                  return (
                    <a
                      key={item.name}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col items-center gap-1.5 shrink-0 w-14 group cursor-pointer"
                    >
                      <div
                        className={`w-12 h-12 rounded-full ${item.color} ${item.textColor} flex items-center justify-center shadow-md active:scale-95 transition-transform`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] text-zinc-300 font-medium text-center truncate w-full group-hover:text-white transition-colors">
                        {item.name}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          ) : (
            /* MOBILE LAYOUT: Horizontal scrollable social options row + Copy Link & More Options action bar below */
            <div className="space-y-4">
              <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar py-1 px-0.5 scroll-smooth">
                {sharePlatforms.map((item) => {
                  const Icon = item.icon;
                  return (
                    <a
                      key={item.name}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col items-center gap-1.5 shrink-0 w-14 group cursor-pointer"
                    >
                      <div
                        className={`w-12 h-12 rounded-full ${item.color} ${item.textColor} flex items-center justify-center shadow-md active:scale-95 transition-transform`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] text-zinc-300 font-medium text-center truncate w-full">
                        {item.name}
                      </span>
                    </a>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`py-2.5 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-95 ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-black hover:bg-zinc-200'
                  }`}
                >
                  {copied ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Link2 className="w-4 h-4" />}
                  <span>{copied ? 'Link Copied' : 'Copy Link'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleMoreOptions}
                  className="py-2.5 px-3.5 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/10 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-95"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <span>More Options</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
