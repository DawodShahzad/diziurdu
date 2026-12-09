import React, { useState, useRef, useEffect } from 'react';
import {
  Pencil,
  Mail,
  Phone,
  Lock,
  Check,
  X,
  AlertCircle,
  Fingerprint,
  Trash2,
  Loader2
} from 'lucide-react';
import { FallbackAvatarImg } from './FallbackAvatarImg';
import { ProfileLockScreen } from './ProfileLockScreen';
import {
  isFingerprintUnlockEnabled,
  registerNativeFingerprint,
  setFingerprintUnlockEnabled
} from '../utils/biometricUnlock';
import { Show } from '../types';
import fullBackupData from '../full_backup.json';
import { auth, hasPasswordProvider } from '../firebase';
import {
  disableCloudProfilePin,
  checkUsernameAvailability,
  saveCloudUsername,
} from '../services/backendSync';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';

const INITIAL_PROFILE_PICTURE_GROUPS = ((fullBackupData as any)?.profilePictureGroups) || [];

// Shared Desktop / Mobile Edit Profile deep burgundy-to-black ambiance
export const PROFILE_EDIT_BG_STYLE: React.CSSProperties = {
  backgroundColor: '#000000',
  backgroundImage:
    'radial-gradient(ellipse 92% 54% at 50% 0%, rgba(108, 12, 22, 0.52) 0%, rgba(52, 6, 12, 0.28) 46%, rgba(0, 0, 0, 0) 82%)'
};

// Slightly reduced crimson intensity for Avatar Selector so show PNG logos stand out cleanly
export const AVATAR_SELECTOR_BG_STYLE: React.CSSProperties = {
  backgroundColor: '#000000',
  backgroundImage:
    'radial-gradient(ellipse 88% 46% at 50% 0%, rgba(88, 10, 18, 0.30) 0%, rgba(42, 5, 10, 0.14) 46%, rgba(0, 0, 0, 0) 78%)'
};

interface EditProfilePageProps {
  isOpen: boolean;
  onClose: () => void;
  userAvatar: string;
  userName: string;
  userHandle: string;
  userEmail: string;
  userWhatsapp: string;
  googlePhotoUrl?: string;
  platformName?: string;
  shows?: Show[];
  onSaveProfile: (updated: {
    avatar: string;
    name: string;
    handle: string;
    email: string;
    whatsapp: string;
  }) => void;
  onDeleteAccount?: (
    reauthPassword?: string
  ) => Promise<{ ok: boolean; error?: string; requiresPassword?: boolean }>;
}

export const EditProfilePage: React.FC<EditProfilePageProps> = ({
  isOpen,
  onClose,
  userAvatar,
  userName,
  userHandle,
  userEmail,
  userWhatsapp,
  googlePhotoUrl = '',
  platformName = 'Dizi Urdu',
  shows = [],
  onSaveProfile,
  onDeleteAccount
}) => {
  const [view, setView] = useState<'edit' | 'choose-icon'>('edit');
  const [avatar, setAvatar] = useState<string>(userAvatar);
  const [name, setName] = useState<string>(userName || '');
  const [handle, setHandle] = useState<string>(userHandle || '');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameHint, setUsernameHint] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [whatsapp, setWhatsapp] = useState<string>(userWhatsapp || '');
  const [isScrolled, setIsScrolled] = useState<boolean>(false);
  const [failedSelectorAvatars, setFailedSelectorAvatars] = useState<Record<string, boolean>>({});
  const usernameCheckSeqRef = useRef<number>(0);

  // Delete Account Modal State
  const [isDeleteAccountOpen, setIsDeleteAccountOpen] = useState<boolean>(false);
  const [deletePasswordInput, setDeletePasswordInput] = useState<string>('');
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState<boolean>(false);

  // Profile Lock State
  const [isProfileLockEnabled, setIsProfileLockEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dizi_profile_lock_enabled') === 'true';
    } catch {
      return false;
    }
  });
  const [isFingerprintEnabled, setIsFingerprintEnabled] = useState<boolean>(() => isFingerprintUnlockEnabled());
  const [isBiometricSetupBusy, setIsBiometricSetupBusy] = useState<boolean>(false);
  const [isPinSetupModalOpen, setIsPinSetupModalOpen] = useState<boolean>(false);
  const [isPinDisablePromptOpen, setIsPinDisablePromptOpen] = useState<boolean>(false);
  const [disablePinInput, setDisablePinInput] = useState<string>('');
  const [disablePinError, setDisablePinError] = useState<string>('');
  const [isDisablePinBusy, setIsDisablePinBusy] = useState<boolean>(false);

  // Keep local form synchronized when page opens
  useEffect(() => {
    if (isOpen) {
      setAvatar(userAvatar);
      setName(userName || '');
      const cleanExisting = (userHandle || '').replace(/^@+/, '');
      setHandle(cleanExisting);
      setUsernameStatus(
        cleanExisting && /^[a-zA-Z0-9]{1,15}$/.test(cleanExisting) ? 'available' : 'idle'
      );
      setUsernameHint(null);
      setWhatsapp(userWhatsapp || '');
      setIsScrolled(false);
      setView('edit');
      try {
        setIsProfileLockEnabled(localStorage.getItem('dizi_profile_lock_enabled') === 'true');
      } catch {}
    }
  }, [isOpen, userAvatar, userName, userHandle, userWhatsapp]);

  // Live debounced backend username uniqueness check
  useEffect(() => {
    if (!isOpen) return;
    const clean = handle.trim().replace(/^@+/, '');
    if (!clean) {
      setUsernameStatus('idle');
      setUsernameHint(null);
      return;
    }
    if (clean.length > 15 || !/^[a-zA-Z0-9]{1,15}$/.test(clean)) {
      setUsernameStatus('invalid');
      setUsernameHint('Use 1–15 letters or numbers only.');
      return;
    }
    const savedNorm = (userHandle || '').trim().replace(/^@+/, '').toLowerCase();
    if (savedNorm && clean.toLowerCase() === savedNorm) {
      setUsernameStatus('available');
      setUsernameHint(null);
      return;
    }
    setUsernameStatus('checking');
    setUsernameHint(null);
    const seq = ++usernameCheckSeqRef.current;
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(clean).then((res) => {
        if (seq !== usernameCheckSeqRef.current) return;
        if (!res.valid) {
          setUsernameStatus('invalid');
          setUsernameHint(res.reason || 'Use 1–15 letters or numbers only.');
        } else if (res.available) {
          setUsernameStatus('available');
          setUsernameHint(null);
        } else {
          setUsernameStatus('taken');
          setUsernameHint(res.reason || 'This username is already taken.');
        }
      });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [handle, isOpen, userHandle]);

  // Prevent double scrollbars: lock body and html scroll via shared ref-counted scrollLock
  useEffect(() => {
    if (!isOpen) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [isOpen]);

  const [adminGroups] = useState<any[]>(() => {
    const normalize = (list: any[]) =>
      list.map((g) => {
        const raw = (g?.title || g?.showTitle || '').toString().trim();
        if (raw.toLowerCase() === 'classical') {
          return { ...g, title: 'Specials', showTitle: 'Specials' };
        }
        return g;
      });
    try {
      const saved = localStorage.getItem('cineflix_profile_picture_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return normalize(parsed);
      }
    } catch {}
    return normalize(INITIAL_PROFILE_PICTURE_GROUPS || []);
  });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleOpenChooseIcon = () => {
    setView('choose-icon');
    setIsScrolled(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  const handleSelectIcon = (iconUrl: string) => {
    setAvatar(iconUrl);
    try {
      localStorage.setItem('cineflix_user_avatar', iconUrl);
    } catch {}
    onSaveProfile({
      avatar: iconUrl,
      name: name.trim(),
      handle: (userHandle || '').trim().replace(/^@+/, ''),
      email: userEmail,
      whatsapp: whatsapp.trim()
    });
    setSaveToast('Profile avatar updated');
    setTimeout(() => setSaveToast(null), 2200);
    setView('edit');
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isSavingProfile) return;
    const cleanHandle = handle.trim().replace(/^@+/, '');

    if (cleanHandle) {
      if (cleanHandle.length > 15 || !/^[a-zA-Z0-9]{1,15}$/.test(cleanHandle)) {
        setUsernameStatus('invalid');
        setUsernameHint('Use 1–15 letters or numbers only.');
        return;
      }
      if (usernameStatus === 'taken') {
        setUsernameHint('This username is already taken.');
        return;
      }
      if (auth.currentUser) {
        setIsSavingProfile(true);
        try {
          const saved = await saveCloudUsername(cleanHandle);
          if (!saved.ok) {
            setUsernameStatus('taken');
            setUsernameHint(saved.error || 'This username is already taken.');
            return;
          }
          setUsernameStatus('available');
          setUsernameHint(null);
        } finally {
          setIsSavingProfile(false);
        }
      }
    }

    onSaveProfile({
      avatar,
      name: name.trim(),
      handle: cleanHandle,
      email: userEmail,
      whatsapp: whatsapp.trim()
    });
    onClose();
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount || isDeletingAccount) return;
    setDeleteAccountError(null);
    setIsDeletingAccount(true);
    try {
      const res = await onDeleteAccount(deletePasswordInput || undefined);
      if (!res.ok) {
        setDeleteAccountError(res.error || 'Could not delete account. Please try again.');
        return;
      }
      setIsDeleteAccountOpen(false);
      onClose();
    } finally {
      setIsDeletingAccount(false);
    }
  };

  // Resolve a show's PNG title logo for avatar collections linked to a title
  const resolveGroupLogoUrl = (group: any): string | null => {
    if (group.logoUrl && typeof group.logoUrl === 'string' && group.logoUrl.trim()) {
      return group.logoUrl.trim();
    }
    const groupShowId = (group.showId || '').toString().trim();
    const groupTitleNorm = (group.showTitle || group.title || '').toString().trim().toLowerCase();
    const matchedShow = shows.find((s) => {
      if (groupShowId && s.id === groupShowId) return true;
      if (!groupTitleNorm) return false;
      return (
        s.title.trim().toLowerCase() === groupTitleNorm ||
        (s.turkishTitle && s.turkishTitle.trim().toLowerCase() === groupTitleNorm)
      );
    });
    if (matchedShow && (matchedShow.titleLogoUrl || matchedShow.centralLogoUrl)) {
      return matchedShow.titleLogoUrl || matchedShow.centralLogoUrl || null;
    }
    return null;
  };

  const baseVisibleGroups = adminGroups.filter(
    (group) => group && group.enabled !== false && !group.isHidden && Array.isArray(group.images) && group.images.length > 0
  );

  const visibleGroups = (() => {
    const cleanGooglePhoto = (googlePhotoUrl || '').trim();
    if (!cleanGooglePhoto) return baseVisibleGroups;
    let appended = false;
    const mapped = baseVisibleGroups.map((group) => {
      const rawTitle = (group.title || group.showTitle || '').toString().trim().toLowerCase();
      if (rawTitle === 'specials' || rawTitle === 'classical') {
        appended = true;
        const nextImages = group.images.includes(cleanGooglePhoto)
          ? group.images
          : [...group.images, cleanGooglePhoto];
        return { ...group, title: 'Specials', showTitle: 'Specials', images: nextImages };
      }
      return group;
    });
    if (!appended) {
      mapped.push({
        id: 'group-specials-google',
        title: 'Specials',
        showTitle: 'Specials',
        sourceType: 'custom',
        type: 'custom',
        images: [cleanGooglePhoto],
        enabled: true,
      });
    }
    return mapped;
  })();

  // =========================================================================
  // VIEW 1: DESKTOP SELECT AVATAR
  // Same burgundy-to-black palette (slightly reduced so PNG title logos pop),
  // circular avatars with no border color, dull hover effect with zero zoom.
  // =========================================================================
  if (view === 'choose-icon') {
    return (
      <div
        ref={scrollContainerRef}
        style={AVATAR_SELECTOR_BG_STYLE}
        className="fixed inset-0 z-[100] text-white min-h-screen overflow-y-auto no-scrollbar flex flex-col font-sans select-none animate-in fade-in duration-150"
      >
        <div className="w-full max-w-[1320px] mx-auto px-6 sm:px-10 lg:px-14 pt-8 pb-20">
          {/* Header Row: "Select Avatar" left + minimalist X close right */}
          <div className="flex items-center justify-between mb-12 sm:mb-14">
            <h1 className="text-[28px] sm:text-[34px] font-bold text-white tracking-tight leading-none font-display">
              Select Avatar
            </h1>
            <button
              type="button"
              onClick={() => setView('edit')}
              className="p-2 -mr-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              aria-label="Close avatar picker"
            >
              <X className="w-6 h-6 stroke-[1.75]" />
            </button>
          </div>

          {/* Two-Column Avatar Collection Rows */}
          <div className="space-y-14 sm:space-y-16">
            {visibleGroups.map((group) => {
              const logoUrl = resolveGroupLogoUrl(group);
              const label = group.title || group.showTitle || 'Specials';
              return (
                <div
                  key={group.id}
                  className="flex flex-col md:flex-row md:items-start gap-6 md:gap-10"
                >
                  {/* Left Column: Show PNG Logo OR Clean Section Title (aligned strictly with Row 1 of avatars) */}
                  <div className="w-full md:w-[220px] lg:w-[250px] shrink-0 flex items-center md:h-[144px]">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt={label}
                        referrerPolicy="no-referrer"
                        className="max-h-[76px] max-w-[205px] w-auto object-contain object-left"
                      />
                    ) : (
                      <h2 className="text-2xl sm:text-[30px] font-bold text-white tracking-tight leading-tight font-display">
                        {label}
                      </h2>
                    )}
                  </div>

                  {/* Right Column: Circular Avatars Grid (crisp white outer border ring on selected avatar, borderless unselected, subtle dull hover, zero zoom) */}
                  <div className="flex-1 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-5 gap-6 sm:gap-7">
                    {group.images.map((imgUrl: string, idx: number) => {
                      const isSelected = avatar === imgUrl;
                      const isBroken = Boolean(failedSelectorAvatars[imgUrl]);
                      return (
                        <button
                          key={`${group.id}-${idx}`}
                          type="button"
                          onClick={() => handleSelectIcon(imgUrl)}
                          className={`group relative w-full max-w-[144px] aspect-square rounded-full cursor-pointer focus:outline-none transition-colors ${
                            isSelected
                              ? 'p-[3px] border-[2.5px] border-white bg-black'
                              : 'p-0 border-0 bg-black'
                          }`}
                          aria-label={`Select ${label} avatar ${idx + 1}`}
                          aria-pressed={isSelected}
                        >
                          <div className="w-full h-full rounded-full overflow-hidden bg-black">
                            {!isBroken && imgUrl && (
                              <img
                                src={imgUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedSelectorAvatars((prev) =>
                                    prev[imgUrl] ? prev : { ...prev, [imgUrl]: true }
                                  )
                                }
                                className="w-full h-full object-cover transition-[filter,opacity] duration-150 group-hover:brightness-[0.72]"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: DESKTOP EDIT PROFILE
  // - Deep burgundy-to-black ambiance matching reference screenshots
  // - NO top navbar; "Edit profile" placed top-left in logo slot & scrolls naturally
  // - Top-right X + Green Tick button stick at exact same screen position on scroll,
  //   gaining a lower-opacity dark/green background with NO blur
  // =========================================================================
  return (
    <div
      ref={scrollContainerRef}
      onScroll={(e) => {
        setIsScrolled(e.currentTarget.scrollTop > 12);
      }}
      style={PROFILE_EDIT_BG_STYLE}
      className="fixed inset-0 z-[100] text-white min-h-screen overflow-y-auto no-scrollbar flex flex-col font-sans select-none animate-in fade-in duration-150"
    >
      {/* Floating Sticky Top-Right Controls: X + Green Tick (constant opacity at top and bottom, NO blur) */}
      <div className="fixed top-6 right-6 sm:right-10 z-40 flex items-center gap-3 pointer-events-auto">
        <button
          type="button"
          onClick={onClose}
          style={{
            backgroundColor: 'rgba(22, 22, 26, 0.56)',
            backdropFilter: 'none',
            WebkitBackdropFilter: 'none'
          }}
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/90 hover:text-white transition-colors cursor-pointer"
          aria-label="Close Edit Profile"
        >
          <X className="w-5 h-5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          disabled={isSavingProfile}
          onClick={() => void handleSave()}
          className="w-11 h-11 rounded-full bg-white hover:bg-zinc-100 active:scale-95 flex items-center justify-center text-emerald-600 disabled:opacity-60 transition-all shadow-lg cursor-pointer"
          aria-label="Save Profile Changes"
        >
          {isSavingProfile ? (
            <Loader2 className="w-5 h-5 text-emerald-600 animate-spin" />
          ) : (
            <Check className="w-5.5 h-5.5 text-emerald-600 stroke-[3]" />
          )}
        </button>
      </div>

      {/* Floating Save Toast Notification */}
      {saveToast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-[#1a1012] border border-white/15 text-white px-5 py-2.5 rounded-full shadow-2xl flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top duration-200">
          <Check className="w-4 h-4 text-emerald-400 stroke-[3]" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* Top-Left Non-Sticky "Edit profile" Title (placed where logo used to be; scrolls naturally with page) */}
      <div className="w-full px-6 sm:px-10 pt-7 pb-2 shrink-0">
        <h1 className="text-[28px] sm:text-[32px] font-bold text-white tracking-tight leading-none font-display">
          Edit profile
        </h1>
      </div>

      {/* Main Centered Edit Profile Content */}
      <main className="flex-1 w-full max-w-[760px] mx-auto px-5 sm:px-8 pt-6 pb-20">
        <form onSubmit={handleSave} className="w-full flex flex-col items-center space-y-6">
          {/* Top Horizontal Profile Identity Card: Avatar + White Edit Badge on Left, Profile Name & Profile Handle Side-by-Side */}
          <div className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.09] px-6 py-6 sm:px-7 sm:py-7">
            <div className="flex flex-col sm:flex-row items-center sm:items-center gap-6 sm:gap-7">
              {/* Circular Avatar with Circular White Pencil Badge at Bottom-Right */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={handleOpenChooseIcon}
                  className="group relative w-24 h-24 sm:w-[104px] sm:h-[104px] rounded-full cursor-pointer block focus:outline-none"
                  title="Select Avatar"
                  aria-label="Select Avatar"
                >
                  <div className="w-full h-full rounded-full overflow-hidden bg-transparent ring-1 ring-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.65)] flex items-center justify-center">
                    <FallbackAvatarImg
                      src={avatar}
                      isLoggedIn={true}
                      alt="Profile Avatar"
                      className="w-full h-full object-cover group-hover:brightness-90 transition-[filter] duration-150"
                    />
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white text-black flex items-center justify-center shadow-[0_6px_16px_rgba(0,0,0,0.55)] group-hover:scale-105 transition-transform">
                    <Pencil className="w-4 h-4 stroke-[2.3]" />
                  </span>
                </button>
              </div>

              {/* Profile Name + Profile Handle Inputs Side-by-Side */}
              <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                {/* Profile Name */}
                <div className="space-y-2">
                  <label className="text-xs font-medium text-zinc-400 block">Profile Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Profile name"
                    className="w-full rounded-xl bg-white/[0.04] border border-white/[0.12] focus:border-white/35 px-4 py-3 text-[15px] font-semibold text-white placeholder-zinc-500 outline-none transition-colors"
                  />
                </div>

                {/* Profile Handle */}
                <div className="space-y-2">
                  <label className="text-xs font-medium text-zinc-400 block">Profile Handle</label>
                  <div className="flex items-center gap-2 rounded-xl bg-white/[0.04] border border-white/[0.12] focus-within:border-white/35 px-4 py-3 transition-colors">
                    <span className="text-[15px] font-semibold text-zinc-400 select-none">@</span>
                    <input
                      type="text"
                      maxLength={15}
                      value={handle.replace(/^@+/, '')}
                      onChange={(e) => setHandle(e.target.value.replace(/^@+/, '').slice(0, 15))}
                      placeholder="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full text-[15px] font-semibold text-white placeholder-zinc-500 bg-transparent outline-none"
                    />
                    <div className="shrink-0 flex items-center justify-center">
                      {usernameStatus === 'checking' && (
                        <Loader2 className="w-4 h-4 text-zinc-400 animate-spin" />
                      )}
                      {usernameStatus === 'available' && (
                        <span className="w-5 h-5 rounded-full bg-emerald-500/20 flex items-center justify-center">
                          <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
                        </span>
                      )}
                      {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                        <span className="w-5 h-5 rounded-full bg-rose-500/20 flex items-center justify-center">
                          <X className="w-3.5 h-3.5 text-rose-400 stroke-[3]" />
                        </span>
                      )}
                    </div>
                  </div>
                  {usernameHint && (
                    <p className="text-[11px] text-rose-400 font-medium px-0.5">{usernameHint}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 1: ACCOUNT DETAILS Dark Translucent Card */}
          <div className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.09] p-6 space-y-4">
            <h2 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
              Account Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Phone Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-400 block">Phone Number</label>
                <div className="flex items-center gap-2.5 rounded-xl bg-black/35 border border-white/[0.1] focus-within:border-white/35 px-3.5 py-3 transition-colors">
                  <Phone className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="+1 (555) 000-0000"
                    className="w-full text-sm font-semibold text-white placeholder-zinc-500 bg-transparent outline-none truncate"
                  />
                </div>
              </div>

              {/* Read-Only Email */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-400 block">Email</label>
                <div className="flex items-center gap-2.5 rounded-xl bg-black/25 border border-white/[0.07] px-3.5 py-3">
                  <Mail className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span className="text-sm font-semibold text-zinc-300 truncate select-text">
                    {userEmail || 'Not linked'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Security Card (Profile Lock & Fingerprint Unlock) */}
          <div className="w-full rounded-2xl bg-white/[0.04] border border-white/[0.09] divide-y divide-white/[0.08]">
            {/* Profile Lock (4-Digit PIN) */}
            <div className="p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-white/[0.07] flex items-center justify-center shrink-0">
                    <Lock className="w-4.5 h-4.5 text-zinc-200" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">Profile Lock</p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {isProfileLockEnabled
                        ? 'On · 4-digit PIN active'
                        : 'Require a 4-digit PIN to open this profile'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (isProfileLockEnabled) {
                      setDisablePinInput('');
                      setDisablePinError('');
                      setIsPinDisablePromptOpen(true);
                    } else {
                      setIsPinSetupModalOpen(true);
                    }
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    isProfileLockEnabled ? 'bg-[#2563eb]' : 'bg-zinc-600'
                  }`}
                  role="switch"
                  aria-checked={isProfileLockEnabled}
                  aria-label="Toggle Profile Lock"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                      isProfileLockEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {isProfileLockEnabled && (
                <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setIsPinSetupModalOpen(true)}
                    className="text-xs text-zinc-200 hover:text-white font-semibold underline underline-offset-2 transition-colors cursor-pointer"
                  >
                    Change PIN
                  </button>
                </div>
              )}
            </div>

            {/* Fingerprint Unlock */}
            <div className="p-6 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-white/[0.07] flex items-center justify-center shrink-0">
                    <Fingerprint className="w-5 h-5 text-zinc-200" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">Fingerprint Unlock</p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Unlock profile with your mobile fingerprint sensor
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isBiometricSetupBusy}
                  onClick={async () => {
                    if (isFingerprintEnabled) {
                      setFingerprintUnlockEnabled(false);
                      setIsFingerprintEnabled(false);
                      setSaveToast('Fingerprint unlock disabled');
                      setTimeout(() => setSaveToast(null), 3000);
                    } else {
                      setIsBiometricSetupBusy(true);
                      try {
                        const res = await registerNativeFingerprint(name || 'Profile', platformName);
                        if (res.ok) {
                          setIsFingerprintEnabled(true);
                          setSaveToast(res.message || 'Fingerprint unlock enabled');
                        } else {
                          setSaveToast(res.message || 'Fingerprint setup cancelled');
                        }
                        setTimeout(() => setSaveToast(null), 3000);
                      } finally {
                        setIsBiometricSetupBusy(false);
                      }
                    }
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    isFingerprintEnabled ? 'bg-[#2563eb]' : 'bg-zinc-600'
                  }`}
                  role="switch"
                  aria-checked={isFingerprintEnabled}
                  aria-label="Toggle Fingerprint Unlock"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                      isFingerprintEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {isFingerprintEnabled && !isProfileLockEnabled && (
                <p className="text-[11px] text-amber-400/90 pt-1">
                  Enable Profile Lock (4-Digit PIN) above to prompt on startup.
                </p>
              )}
            </div>
          </div>

          {/* Section 3: Delete My Account */}
          <div className="w-full rounded-2xl bg-red-950/20 border border-red-500/20 p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-red-500/15 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4.5 h-4.5 text-red-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white">Delete My Account</p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Permanently delete your online account, watch history, and profile data. You can sign up again later with the same Google ID or email.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!auth.currentUser || !onDeleteAccount}
                onClick={() => {
                  setDeletePasswordInput('');
                  setDeleteAccountError(null);
                  setIsDeleteAccountOpen(true);
                }}
                className="shrink-0 px-4 py-2.5 rounded-xl bg-red-600/90 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Delete My Account
              </button>
            </div>
          </div>
        </form>
      </main>

      {/* PIN Setup / Change Modal */}
      {isPinSetupModalOpen && (
        <ProfileLockScreen
          userAvatar={avatar}
          userName={name}
          userEmail={userEmail}
          platformName={platformName}
          isSettingUp={true}
          onUnlockSuccess={() => {}}
          onPinConfigured={() => {
            setIsProfileLockEnabled(true);
            setIsPinSetupModalOpen(false);
            setSaveToast('Profile lock enabled with 4-digit PIN');
            setTimeout(() => setSaveToast(null), 3000);
          }}
          onCancelSetup={() => setIsPinSetupModalOpen(false)}
        />
      )}

      {/* Disable PIN Prompt Modal */}
      {isPinDisablePromptOpen && (
        <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#161924] border border-zinc-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-red-500">
              <Lock className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-white">Disable Profile Lock</h4>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Enter your current 4-digit PIN to turn off profile lock.
            </p>
            <div>
              <input
                type="password"
                maxLength={4}
                value={disablePinInput}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                  setDisablePinInput(val);
                  setDisablePinError('');
                }}
                placeholder="4-digit PIN"
                className="w-full tracking-widest text-center text-lg font-mono bg-zinc-900 border border-zinc-700 focus:border-white text-white rounded-xl py-2 px-3 outline-none"
              />
              {disablePinError && (
                <p className="text-xs text-red-400 font-semibold mt-1.5 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{disablePinError}</span>
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsPinDisablePromptOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDisablePinBusy}
                onClick={async () => {
                  if (disablePinInput.length !== 4) {
                    setDisablePinError('Please enter your 4-digit PIN.');
                    return;
                  }
                  if (auth.currentUser) {
                    setIsDisablePinBusy(true);
                    try {
                      const res = await disableCloudProfilePin(disablePinInput);
                      if (!res.ok) {
                        setDisablePinError(res.error || 'Incorrect PIN. Please try again.');
                        return;
                      }
                      try {
                        localStorage.setItem('dizi_profile_lock_enabled', 'false');
                        localStorage.removeItem('dizi_profile_lock_pin');
                      } catch {}
                      setIsProfileLockEnabled(false);
                      setIsPinDisablePromptOpen(false);
                      setSaveToast('Profile lock disabled');
                      setTimeout(() => setSaveToast(null), 3000);
                    } finally {
                      setIsDisablePinBusy(false);
                    }
                    return;
                  }
                  const stored = localStorage.getItem('dizi_profile_lock_pin') || '';
                  if (disablePinInput === stored) {
                    try {
                      localStorage.setItem('dizi_profile_lock_enabled', 'false');
                      localStorage.removeItem('dizi_profile_lock_pin');
                    } catch {}
                    setIsProfileLockEnabled(false);
                    setIsPinDisablePromptOpen(false);
                    setSaveToast('Profile lock disabled');
                    setTimeout(() => setSaveToast(null), 3000);
                  } else {
                    setDisablePinError('Incorrect PIN. Please try again.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shadow"
              >
                {isDisablePinBusy ? 'Verifying...' : 'Turn Off Lock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete My Account Confirmation Modal */}
      {isDeleteAccountOpen && (
        <div className="fixed inset-0 z-[150] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmDeleteAccount}
            className="w-full max-w-sm bg-[#161924] border border-red-500/35 rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 text-red-400">
              <Trash2 className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-white">Delete Online Account?</h4>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              This permanently removes your online account, watch history, watchlist, likes, and profile PIN. You can create a fresh account again later using the same Google account or email.
            </p>
            {hasPasswordProvider() && (
              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1">
                  Enter Account Password to Confirm
                </label>
                <input
                  type="password"
                  value={deletePasswordInput}
                  onChange={(e) => setDeletePasswordInput(e.target.value)}
                  placeholder="Account password"
                  autoFocus
                  className="w-full bg-zinc-900 border border-zinc-700 focus:border-red-400 text-white rounded-xl py-2.5 px-3.5 text-sm outline-none"
                />
              </div>
            )}
            {deleteAccountError && (
              <p className="text-xs text-red-400 font-semibold flex items-center gap-1.5 bg-red-500/10 rounded-lg py-2 px-3">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{deleteAccountError}</span>
              </p>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setIsDeleteAccountOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isDeletingAccount}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shadow"
              >
                {isDeletingAccount ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
