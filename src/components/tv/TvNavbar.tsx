import React from 'react';
import { Search } from 'lucide-react';
import { DiziLogo } from '../DiziLogo';
import { TvFocusArea, TvNavSlot, TvTab } from './types';
import { FallbackAvatarImg } from '../FallbackAvatarImg';

interface TvNavbarProps {
  activeTab: TvTab;
  focusedArea: TvFocusArea;
  focusedNavSlot: TvNavSlot;
  isTransparent: boolean;
  isLoggedIn?: boolean;
  userAvatar: string;
  userName?: string;
  platformName: string;
  useCustomLogo?: boolean;
  customLogoUrl?: string;
  onSelectNavSlot?: (slot: TvNavSlot) => void;
}

const NAV_TABS: Array<{ id: Exclude<TvTab, 'search'>; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'watchlist', label: 'My List' }
];

export const TvNavbar: React.FC<TvNavbarProps> = ({
  activeTab,
  focusedArea,
  focusedNavSlot,
  isTransparent,
  isLoggedIn = true,
  userAvatar,
  userName,
  platformName,
  useCustomLogo,
  customLogoUrl,
  onSelectNavSlot
}) => {
  const isNavFocused = focusedArea === 'nav';
  const isProfileFocused = isNavFocused && focusedNavSlot === 'profile';
  const isSearchCurrent = activeTab === 'search';
  const isSearchFocused = isNavFocused && focusedNavSlot === 'search';

  return (
    <header
      className={`absolute top-0 inset-x-0 z-40 h-[66px] px-[52px] flex items-center justify-between select-none transition-colors duration-300 ${
        isTransparent
          ? 'bg-transparent'
          : 'bg-gradient-to-b from-[#0a0a0c] via-[#0a0a0c]/92 to-[#0a0a0c]/75 backdrop-blur-sm'
      }`}
    >
      {/* Left: Circular Profile Avatar WITHOUT downward arrow */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => onSelectNavSlot?.('profile')}
          aria-label={userName ? `${userName} Profile` : 'Profile'}
          className={`relative w-9 h-9 rounded-full overflow-hidden transition-transform duration-150 cursor-pointer outline-none ${
            isProfileFocused
              ? 'ring-[2.5px] ring-white scale-110'
              : 'ring-1 ring-white/25 opacity-95 hover:opacity-100'
          }`}
        >
          <FallbackAvatarImg
            src={userAvatar}
            isLoggedIn={isLoggedIn}
            alt={userName || 'Profile'}
            className="w-full h-full object-cover"
          />
        </button>
      </div>

      {/* Center: Search icon pill + Home, Movies, Series, My List */}
      <nav aria-label="TV Navigation" className="flex items-center gap-2">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => onSelectNavSlot?.('search')}
          aria-label="Search"
          className={`w-10 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer outline-none ${
            isSearchFocused
              ? 'bg-white text-black'
              : isSearchCurrent
              ? 'bg-white/[0.18] text-white'
              : 'bg-transparent text-white/80 hover:text-white'
          }`}
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>

        {NAV_TABS.map((tab) => {
          const isCurrentTab = activeTab === tab.id;
          const isFocusedPill = isNavFocused && focusedNavSlot === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              tabIndex={-1}
              onClick={() => onSelectNavSlot?.(tab.id)}
              className={`px-5 py-1.5 rounded-full text-[15px] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer outline-none ${
                isFocusedPill
                  ? 'bg-white text-black font-semibold'
                  : isCurrentTab
                  ? 'bg-white/[0.18] text-white font-semibold'
                  : 'bg-transparent text-white/80 font-medium hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Brand Logo */}
      <div className="flex items-center justify-end shrink-0 min-w-[36px]">
        {useCustomLogo && customLogoUrl ? (
          <img
            src={customLogoUrl}
            alt={platformName}
            referrerPolicy="no-referrer"
            className="h-7 w-auto max-w-[120px] object-contain"
          />
        ) : (
          <DiziLogo variant="red" size="sm" className="h-7 w-auto" />
        )}
      </div>
    </header>
  );
};
