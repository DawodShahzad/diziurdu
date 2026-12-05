import React, { useState, useEffect } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { DiziLogo } from './DiziLogo';
import { ProfileLockIcon, ProfilePencilIcon } from './ProfileIcons';
import { ProfileLockScreen } from './ProfileLockScreen';
import {
  AccountProfile,
  MAX_ACCOUNT_PROFILES,
  MANAGE_PROFILES_BG_STYLE
} from '../utils/profiles';
import { FallbackAvatarImg } from './FallbackAvatarImg';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';

interface ManageProfilesPageProps {
  isOpen: boolean;
  profiles: AccountProfile[];
  activeProfileId: string;
  platformName?: string;
  customLogoUrl?: string;
  useCustomLogo?: boolean;
  canClose?: boolean;
  initialEditMode?: boolean;
  onClose: () => void;
  onSelectProfile: (profileId: string) => void;
  onEditProfile: (profile: AccountProfile) => void;
  onAddProfile: () => void;
}

export const ManageProfilesPage: React.FC<ManageProfilesPageProps> = ({
  isOpen,
  profiles,
  activeProfileId,
  platformName = 'Dizi Urdu',
  customLogoUrl,
  useCustomLogo = false,
  canClose = true,
  initialEditMode = false,
  onClose,
  onSelectProfile,
  onEditProfile,
  onAddProfile
}) => {
  const [isEditMode, setIsEditMode] = useState<boolean>(initialEditMode);
  const [unlockingProfile, setUnlockingProfile] = useState<AccountProfile | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsEditMode(initialEditMode);
      setUnlockingProfile(null);
    }
  }, [isOpen, initialEditMode]);

  useEffect(() => {
    if (!isOpen) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const canAddMore = profiles.length < MAX_ACCOUNT_PROFILES;

  const handleProfileClick = (profile: AccountProfile) => {
    if (isEditMode) {
      onEditProfile(profile);
      return;
    }

    if (profile.pinEnabled && profile.pinCode) {
      setUnlockingProfile(profile);
      return;
    }

    onSelectProfile(profile.id);
  };

  return (
    <div
      style={MANAGE_PROFILES_BG_STYLE}
      className="fixed inset-0 z-[190] text-white min-h-screen overflow-y-auto no-scrollbar flex flex-col font-sans select-none animate-in fade-in duration-200"
    >
      {/* Top Bar: Brand Logo Left + Optional Cross Close Right */}
      <header className="w-full px-6 sm:px-10 lg:px-14 pt-6 sm:pt-7 pb-4 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => {
            if (canClose) onClose();
          }}
          className={`flex items-center gap-2 focus:outline-none ${canClose ? 'cursor-pointer' : 'cursor-default'}`}
          aria-label={platformName}
        >
          {useCustomLogo && customLogoUrl ? (
            <img
              src={customLogoUrl}
              alt={platformName}
              referrerPolicy="no-referrer"
              className="h-8 sm:h-9 w-auto object-contain"
            />
          ) : (
            <DiziLogo variant="red" size="md" />
          )}
        </button>

        {canClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-6 h-6 stroke-[2]" />
          </button>
        )}
      </header>

      {/* Main Centered Profiles Picker */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 sm:px-10 pt-2 pb-16">
        <h1 className="text-[30px] sm:text-[40px] md:text-[46px] font-bold text-white tracking-tight text-center mb-9 sm:mb-12">
          Who&apos;s watching?
        </h1>

        {/* Circular Profiles Row (Max 5) */}
        <div className="flex flex-wrap items-start justify-center gap-x-6 gap-y-8 sm:gap-x-8 md:gap-x-10 max-w-[960px] mx-auto">
          {profiles.slice(0, MAX_ACCOUNT_PROFILES).map((profile) => {
            const isActive = profile.id === activeProfileId;
            return (
              <div
                key={profile.id}
                className="group w-[108px] sm:w-[130px] md:w-[144px] flex flex-col items-center"
              >
                <div className="relative w-[108px] h-[108px] sm:w-[130px] sm:h-[130px] md:w-[144px] md:h-[144px]">
                  <button
                    type="button"
                    onClick={() => handleProfileClick(profile)}
                    className={`relative w-full h-full rounded-full overflow-hidden bg-zinc-900 cursor-pointer focus:outline-none transition-all duration-200 ${
                      isEditMode
                        ? 'ring-2 ring-white/25 group-hover:ring-white/90'
                        : isActive
                        ? 'ring-2 ring-white/70 group-hover:ring-[3px] group-hover:ring-white'
                        : 'ring-0 group-hover:ring-[3px] group-hover:ring-white'
                    }`}
                    aria-label={isEditMode ? `Edit ${profile.name}` : `Select ${profile.name}`}
                  >
                    <FallbackAvatarImg
                      src={profile.avatarUrl}
                      isLoggedIn={true}
                      alt={profile.name}
                      className={`w-full h-full object-cover transition-all duration-200 ${
                        isEditMode
                          ? 'brightness-[0.38] group-hover:brightness-[0.48]'
                          : 'group-hover:scale-[1.03]'
                      }`}
                    />

                    {/* Centered Edit Pencil inside avatar in Edit Mode */}
                    {isEditMode && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <ProfilePencilIcon className="w-7 h-7 sm:w-8 sm:h-8 text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] transition-transform duration-200 group-hover:scale-110" />
                      </div>
                    )}
                  </button>

                  {/* Padlock icon next to profile avatar when Profile Lock is ON */}
                  {profile.pinEnabled && !isEditMode && (
                    <div
                      className="absolute -bottom-0.5 -right-1 pointer-events-none flex items-center justify-center"
                      title="Profile Locked"
                    >
                      <ProfileLockIcon className="w-5 h-5 sm:w-[22px] sm:h-[22px] text-zinc-200 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]" />
                    </div>
                  )}
                </div>

                {/* Profile Name: Strictly constrained to avatar width with ellipsis if longer */}
                <button
                  type="button"
                  onClick={() => handleProfileClick(profile)}
                  title={profile.name}
                  className="mt-3.5 w-full text-center text-[15px] sm:text-[17px] font-medium text-zinc-300 group-hover:text-white transition-colors truncate px-0.5 cursor-pointer"
                >
                  {profile.name}
                </button>
              </div>
            );
          })}

          {/* Empty '+' Slot when fewer than 5 profiles: light opacity, ZERO blur */}
          {canAddMore && (
            <div className="group w-[108px] sm:w-[130px] md:w-[144px] flex flex-col items-center">
              <button
                type="button"
                onClick={onAddProfile}
                className="w-[108px] h-[108px] sm:w-[130px] sm:h-[130px] md:w-[144px] md:h-[144px] rounded-full bg-white/[0.12] hover:bg-white/[0.2] backdrop-blur-none flex items-center justify-center transition-colors duration-200 cursor-pointer focus:outline-none"
                aria-label="Add Profile"
              >
                <Plus className="w-11 h-11 sm:w-12 sm:h-12 text-white/90 stroke-[1.75] transition-transform duration-200 group-hover:scale-105" />
              </button>
              <button
                type="button"
                onClick={onAddProfile}
                className="mt-3.5 w-full text-center text-[15px] sm:text-[17px] font-medium text-zinc-300 group-hover:text-white transition-colors truncate px-0.5 cursor-pointer"
              >
                Add Profile
              </button>
            </div>
          )}
        </div>

        {/* Bottom Action Button: 'Edit' (normal) / '✓ Done' (edit mode) */}
        <div className="mt-11 sm:mt-14">
          {isEditMode ? (
            <button
              type="button"
              onClick={() => setIsEditMode(false)}
              className="inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-full bg-white hover:bg-zinc-200 text-black text-[15px] font-bold tracking-tight transition-colors shadow-xl cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[2.8]" />
              <span>Done</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsEditMode(true)}
              className="inline-flex items-center justify-center gap-2.5 px-7 py-2.5 rounded-full bg-black/30 hover:bg-white/10 border border-white/30 hover:border-white/70 text-white text-[15px] font-semibold tracking-tight transition-all cursor-pointer"
            >
              <ProfilePencilIcon className="w-4 h-4 text-white" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </main>

      {/* Per-Profile PIN Unlock Overlay when clicking a locked profile */}
      {unlockingProfile && (
        <div className="fixed inset-0 z-[240]">
          <button
            type="button"
            onClick={() => setUnlockingProfile(null)}
            className="fixed top-5 right-5 z-[300] w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Back to profiles"
          >
            <X className="w-5 h-5" />
          </button>
          <ProfileLockScreen
            userAvatar={unlockingProfile.avatarUrl}
            userName={unlockingProfile.name}
            platformName={platformName}
            customLogoUrl={customLogoUrl}
            expectedPin={unlockingProfile.pinCode}
            skipGlobalStorageWrite={true}
            onUnlockSuccess={() => {
              const targetId = unlockingProfile.id;
              setUnlockingProfile(null);
              onSelectProfile(targetId);
            }}
            onResetLock={() => setUnlockingProfile(null)}
          />
        </div>
      )}
    </div>
  );
};
