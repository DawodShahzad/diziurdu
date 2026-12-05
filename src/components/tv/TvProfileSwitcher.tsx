import React, { useEffect, useState } from 'react';
import { Tv, LogIn, LogOut, ArrowLeft } from 'lucide-react';
import { Show } from '../../types';
import { ShowTitleLogo } from '../ShowTitleLogo';
import { MediaImage } from '../MediaImage';
import { isTvBackKey, isTvConfirmKey } from './types';
import { FallbackAvatarImg } from '../FallbackAvatarImg';

interface TvProfileSwitcherProps {
  isLoggedIn: boolean;
  userName: string;
  userAvatar: string;
  spotlightShow?: Show | null;
  onOpenLogin: () => void;
  onSignOut: () => void;
  onExitTvMode: () => void;
  onClose: () => void;
}

export const TvProfileSwitcher: React.FC<TvProfileSwitcherProps> = ({
  isLoggedIn,
  userName,
  userAvatar,
  spotlightShow,
  onOpenLogin,
  onSignOut,
  onExitTvMode,
  onClose
}) => {
  const menuActions = [
    {
      id: 'auth',
      label: isLoggedIn ? 'Log Out' : 'Log In',
      icon: isLoggedIn ? LogOut : LogIn,
      onRun: () => {
        onClose();
        if (isLoggedIn) {
          onSignOut();
        } else {
          onOpenLogin();
        }
      }
    },
    {
      id: 'exit_tv',
      label: 'Exit TV Mode',
      icon: Tv,
      onRun: onExitTvMode
    },
    {
      id: 'back',
      label: 'Back',
      icon: ArrowLeft,
      onRun: onClose
    }
  ];

  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;

      const isArrow =
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight';
      const isBack = isTvBackKey(e);
      const isConfirm = isTvConfirmKey(e);

      if (!isArrow && !isBack && !isConfirm) return;
      e.preventDefault();
      e.stopPropagation();

      if (isBack) {
        onClose();
        return;
      }

      if (e.key === 'ArrowUp') {
        setFocusedIndex((prev) => (prev - 1 + menuActions.length) % menuActions.length);
      } else if (e.key === 'ArrowDown') {
        setFocusedIndex((prev) => (prev + 1) % menuActions.length);
      } else if (isConfirm) {
        menuActions[focusedIndex]?.onRun();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [focusedIndex, menuActions.length, isLoggedIn, onClose, onExitTvMode, onOpenLogin, onSignOut]);

  const previewBackdrop =
    spotlightShow?.desktopRecommendationBackdropUrl ||
    spotlightShow?.backdropUrl ||
    '';

  return (
    <div className="fixed inset-0 z-[130] bg-[#0a0a0c] text-white flex overflow-hidden select-none animate-in fade-in duration-200">
      {/* Right Full-Bleed Artwork Preview */}
      {previewBackdrop && (
        <div className="absolute inset-y-0 right-0 w-[72%] pointer-events-none">
          <MediaImage
            src={previewBackdrop}
            fallbackTitle={spotlightShow?.title || ''}
            loading="eager"
            className="w-full h-full object-cover object-center opacity-70"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, #0a0a0c 0%, rgba(10,10,12,0.90) 28%, rgba(10,10,12,0.32) 65%, transparent 100%)'
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(0deg, #0a0a0c 0%, transparent 45%, rgba(10,10,12,0.45) 100%)'
            }}
          />
        </div>
      )}

      {/* Left Account Menu Column */}
      <div className="relative z-10 w-[350px] xl:w-[390px] h-full px-12 py-14 flex flex-col justify-center gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full overflow-hidden shrink-0 ring-1 ring-white/25">
            <FallbackAvatarImg
              src={userAvatar}
              isLoggedIn={isLoggedIn}
              alt={userName || 'Account'}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-400">
              {isLoggedIn ? 'Signed In' : 'Guest Mode'}
            </p>
            <h2 className="text-2xl font-bold text-white truncate">
              {isLoggedIn && userName ? userName : 'TV Account'}
            </h2>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {menuActions.map((act, idx) => {
            const Icon = act.icon;
            const isFocused = focusedIndex === idx;
            return (
              <button
                key={act.id}
                type="button"
                tabIndex={-1}
                onClick={act.onRun}
                className={`w-full flex items-center gap-3 px-5 py-3 rounded-xl transition-colors duration-150 text-left cursor-pointer outline-none ${
                  isFocused
                    ? 'bg-white text-black font-bold'
                    : 'bg-white/[0.08] text-zinc-200 font-semibold hover:bg-white/[0.15]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[15px]">{act.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Spotlight Branding */}
      {spotlightShow && (
        <div className="relative z-10 flex-1 flex flex-col justify-end items-start p-16 pointer-events-none">
          <div className="w-[32%] min-w-[240px] max-w-[380px] aspect-[2.5/1] relative mb-3">
            <ShowTitleLogo
              show={spotlightShow}
              fillContainer={true}
              align="left"
              verticalAlign="bottom"
              noShadow={true}
            />
          </div>
          {(spotlightShow.announcementPill || spotlightShow.shortDescription) && (
            <p className="text-base text-zinc-200/90 max-w-lg line-clamp-2 font-medium">
              {spotlightShow.announcementPill || spotlightShow.shortDescription}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
