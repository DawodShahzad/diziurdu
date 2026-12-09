import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Show, NotificationItem, AdminSettings, SettingsSheetLinkItem } from '../types';
import { resolveShowPlaybackState } from '../utils/episodeLabel';
import {
  X,
  Bell,
  Settings,
  Edit3,
  ChevronLeft,
  Play,
  ChevronRight,
  HelpCircle,
  LogOut,
  Trash2,
  MessageSquarePlus,
  Check,
  Pencil,
  MoreVertical,
  Mail,
  Phone,
  Lock,
  AlertCircle,
  Fingerprint,
  UserPlus,
  ArrowLeft,
  Loader2,
  MessageCircle,
  Globe,
  Info,
  ThumbsUp,
  History
} from 'lucide-react';
import { PROFILE_AVATAR_GROUPS } from './AccountModal';
import { ProfileLockScreen } from './ProfileLockScreen';
import { EmptyListCard } from './EmptyListCard';
import { MediaImage } from './MediaImage';
import { PROFILE_EDIT_BG_STYLE, AVATAR_SELECTOR_BG_STYLE } from './EditProfilePage';
import { getDefaultHelpCenterItems, getDefaultAboutSocialItems } from './AppSettingsModal';
import { isFingerprintUnlockEnabled, registerNativeFingerprint, setFingerprintUnlockEnabled } from '../utils/biometricUnlock';
import { formatProgressTime } from '../utils/watchProgress';
import { useDeviceLayout } from '../utils/deviceLayout';
import {
  hasUnseenNotifications,
  markNotificationsSeen
} from '../utils/notificationState';
import { FallbackAvatarImg } from './FallbackAvatarImg';
import { useSheetDragDismiss } from '../utils/useSheetDragDismiss';
import fullBackupData from '../full_backup.json';
import { auth, hasPasswordProvider } from '../firebase';
import {
  disableCloudProfilePin,
  checkUsernameAvailability,
  saveCloudUsername,
} from '../services/backendSync';

interface MobileProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  shows?: Show[];
  userName: string;
  userAvatar: string;
  userHandle?: string;
  userEmail?: string;
  userWhatsapp?: string;
  googlePhotoUrl?: string;
  watchHistory?: Record<string, any>;
  onOpenPosterActionSheet?: (show: Show) => void;
  watchlistShows: Show[];
  continueWatchingShows: Show[];
  likedShows?: Show[];
  onRemoveFromWatchlist: (showId: string) => void;
  onRemoveFromContinueWatching?: (showId: string) => void;
  onToggleLike?: (showId: string) => void;
  onClearWatchlist?: () => void;
  onClearWatchHistory?: () => void;
  onOpenDetails: (show: Show) => void;
  onPlayShow: (show: Show) => void;
  notifications: NotificationItem[];
  onUpdateNotifications?: (notifs: NotificationItem[]) => void;
  onOpenShowById?: (showId: string) => void;
  onOpenAccountModal?: () => void;
  onOpenAppSettings?: () => void;
  onRequestContent?: () => void;
  onOpenDownloadModal?: () => void;
  onOpenAdminPanel?: () => void;
  onToggleAuth?: () => void;
  onOpenCreateAccount?: () => void;
  isLoggedIn?: boolean;
  onSelectAvatar?: (avatarUrl: string) => void;
  onUpdateUserName?: (name: string) => void;
  onUpdateUserHandle?: (handle: string) => void;
  onUpdateUserEmail?: (email: string) => void;
  onUpdateUserWhatsapp?: (whatsapp: string) => void;
  onDeleteAccount?: (
    reauthPassword?: string
  ) => Promise<{ ok: boolean; error?: string; requiresPassword?: boolean }>;
  onProfileEditOpenChange?: (isOpen: boolean) => void;
  adminSettings?: AdminSettings;
  platformName?: string;
}

export const MobileProfileModal: React.FC<MobileProfileModalProps> = ({
  isOpen,
  onClose,
  shows = [],
  userName,
  userAvatar,
  userHandle,
  userEmail,
  userWhatsapp,
  googlePhotoUrl = '',
  watchHistory,
  onOpenPosterActionSheet,
  watchlistShows,
  continueWatchingShows,
  likedShows = [],
  onRemoveFromWatchlist,
  onRemoveFromContinueWatching,
  onToggleLike,
  onClearWatchlist,
  onClearWatchHistory,
  onOpenDetails,
  onPlayShow,
  notifications,
  onUpdateNotifications,
  onOpenShowById,
  onOpenAccountModal,
  onOpenAppSettings,
  onRequestContent,
  onToggleAuth,
  onOpenCreateAccount,
  isLoggedIn = true,
  onSelectAvatar,
  onUpdateUserName,
  onUpdateUserHandle,
  onUpdateUserEmail,
  onUpdateUserWhatsapp,
  onDeleteAccount,
  onProfileEditOpenChange,
  adminSettings,
  platformName = 'Dizi Urdu'
}) => {
  const { isMobile, isLandscape } = useDeviceLayout();
  const isMobileLandscape = isMobile && isLandscape;
  const [isNotificationsViewOpen, setIsNotificationsViewOpen] = useState<boolean>(false);
  const [isAboutViewOpen, setIsAboutViewOpen] = useState<boolean>(false);
  const [seeAllView, setSeeAllView] = useState<'none' | 'continue-watching' | 'my-list' | 'liked'>('none');
  const [isPlaylistEditMode, setIsPlaylistEditMode] = useState<boolean>(false);
  const [isPlaylistMenuOpen, setIsPlaylistMenuOpen] = useState<boolean>(false);

  const [isEditPopoutOpen, setIsEditPopoutOpen] = useState<boolean>(false);
  const [isEditPageScrolled, setIsEditPageScrolled] = useState<boolean>(false);
  const [failedSelectorAvatars, setFailedSelectorAvatars] = useState<Record<string, boolean>>({});

  const resolveMobileGroupLogoUrl = (group: any): string | null => {
    if (group?.logoUrl && typeof group.logoUrl === 'string' && group.logoUrl.trim()) {
      return group.logoUrl.trim();
    }
    const groupShowId = (group?.showId || '').toString().trim();
    const groupTitleNorm = (group?.showTitle || group?.title || group?.seriesTitle || '').toString().trim().toLowerCase();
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

  // Reset scroll indicator whenever edit profile view opens or switches
  useEffect(() => {
    setIsEditPageScrolled(false);
  }, [isEditPopoutOpen]);

  const [editProfileView, setEditProfileView] = useState<'fields' | 'choose-avatar'>('fields');
  const [tempUserName, setTempUserName] = useState<string>(userName || '');
  const [tempUserHandle, setTempUserHandle] = useState<string>(userHandle || '');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameHint, setUsernameHint] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [tempUserPhone, setTempUserPhone] = useState<string>(userWhatsapp || '');
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState<string>(userAvatar);
  const usernameCheckSeqRef = useRef<number>(0);

  // Delete Account Modal State
  const [isDeleteAccountOpen, setIsDeleteAccountOpen] = useState<boolean>(false);
  const [deletePasswordInput, setDeletePasswordInput] = useState<string>('');
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState<boolean>(false);
  const [activeInfoSheet, setActiveInfoSheet] = useState<'none' | 'help' | 'about'>('none');
  const helpSheetDrag = useSheetDragDismiss({
    isOpen: activeInfoSheet === 'help',
    onDismiss: () => setActiveInfoSheet('none')
  });
  const aboutSheetDrag = useSheetDragDismiss({
    isOpen: activeInfoSheet === 'about',
    onDismiss: () => setActiveInfoSheet('none')
  });

  const helpCenterItems: SettingsSheetLinkItem[] =
    adminSettings?.helpCenterItems && adminSettings.helpCenterItems.length > 0
      ? adminSettings.helpCenterItems
      : getDefaultHelpCenterItems(platformName);

  const aboutSocialItems: SettingsSheetLinkItem[] =
    adminSettings?.aboutSocialItems && adminSettings.aboutSocialItems.length > 0
      ? adminSettings.aboutSocialItems
      : getDefaultAboutSocialItems(platformName);

  const helpCenterSubtitle = adminSettings?.helpCenterSubtitle || 'WhatsApp or email support';
  const aboutSectionSubtitle = adminSettings?.aboutSectionSubtitle || 'Socials and website';
  const aboutSheetHeadingSubtitle =
    adminSettings?.aboutSheetHeadingSubtitle || 'Find us across the web.';

  const normalizeSheetHref = (rawUrl: string): string => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return '#';
    if (/^(https?:|mailto:|tel:)/i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  };

  const renderSheetLinkIcon = (item: SettingsSheetLinkItem, variant: 'help' | 'about') => {
    if (item.iconUrl && item.iconUrl.trim()) {
      return (
        <img
          src={item.iconUrl.trim()}
          alt={item.title}
          referrerPolicy="no-referrer"
          className="w-10 h-10 object-contain shrink-0 rounded-xl"
        />
      );
    }
    const lower = `${item.title} ${item.url}`.toLowerCase();
    if (lower.includes('whatsapp') || lower.includes('wa.me')) {
      return (
        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center shrink-0 shadow-md">
          <MessageCircle className="w-5 h-5 text-white fill-white/20" />
        </div>
      );
    }
    if (lower.includes('mail') || lower.includes('email')) {
      return (
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-zinc-100 to-zinc-300 flex items-center justify-center shrink-0 shadow-md">
          <Mail className="w-5 h-5 text-zinc-900" />
        </div>
      );
    }
    if (lower.includes('instagram')) {
      return (
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 flex items-center justify-center shrink-0 shadow-md">
          <span className="text-white font-black text-xs tracking-tighter">IG</span>
        </div>
      );
    }
    if (lower.includes('linkedin')) {
      return (
        <div className="w-10 h-10 rounded-xl bg-[#0a66c2] flex items-center justify-center shrink-0 shadow-md">
          <span className="text-white font-black text-sm">in</span>
        </div>
      );
    }
    if (lower.includes('youtube')) {
      return (
        <div className="w-10 h-10 rounded-xl bg-[#e50914] flex items-center justify-center shrink-0 shadow-md">
          <span className="text-white font-black text-xs">YT</span>
        </div>
      );
    }
    return (
      <div
        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-md ${
          variant === 'help'
            ? 'bg-gradient-to-br from-sky-500 to-blue-600'
            : 'bg-gradient-to-br from-rose-500 to-red-600'
        }`}
      >
        <Globe className="w-5 h-5 text-white" />
      </div>
    );
  };

  // Profile Lock (4-Digit PIN) State for Mobile Profile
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
  const [pinToast, setPinToast] = useState<string | null>(null);

  const normalizeMobileGroups = (list: any[]) =>
    list.map((g) => {
      const raw = (g?.title || g?.showTitle || '').toString().trim();
      if (raw.toLowerCase() === 'classical') {
        return { ...g, title: 'Specials', showTitle: 'Specials' };
      }
      return g;
    });

  const [adminGroups, setAdminGroups] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('cineflix_profile_picture_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return normalizeMobileGroups(parsed);
      }
    } catch {}
    const fromBackup = (fullBackupData as any)?.profilePictureGroups;
    if (Array.isArray(fromBackup) && fromBackup.length > 0) return normalizeMobileGroups(fromBackup);
    return normalizeMobileGroups(PROFILE_AVATAR_GROUPS);
  });

  useEffect(() => {
    const handleStorage = () => {
      try {
        const saved = localStorage.getItem('cineflix_profile_picture_groups');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) setAdminGroups(normalizeMobileGroups(parsed));
        }
      } catch {}
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    setTempUserName(userName || '');
    setSelectedAvatarUrl(userAvatar);
    const cleanExisting = (userHandle || '').replace(/^@+/, '');
    setTempUserHandle(cleanExisting);
    setUsernameStatus(
      cleanExisting && /^[a-zA-Z0-9]{1,15}$/.test(cleanExisting) ? 'available' : 'idle'
    );
    setUsernameHint(null);
    setTempUserPhone(userWhatsapp || '');
  }, [userName, userAvatar, userHandle, userWhatsapp]);

  useEffect(() => {
    if (!isEditPopoutOpen) return;
    const clean = tempUserHandle.trim().replace(/^@+/, '');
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
  }, [tempUserHandle, isEditPopoutOpen, userHandle]);

  useEffect(() => {
    onProfileEditOpenChange?.(isEditPopoutOpen);
    if (isEditPopoutOpen) {
      try {
        setIsProfileLockEnabled(localStorage.getItem('dizi_profile_lock_enabled') === 'true');
      } catch {}
    } else {
      setEditProfileView('fields');
    }
    return () => {
      onProfileEditOpenChange?.(false);
    };
  }, [isEditPopoutOpen, onProfileEditOpenChange]);

  const handleSaveProfileEdit = async () => {
    if (isSavingProfile) return;
    const cleanName = tempUserName.trim();
    const cleanHandle = tempUserHandle.trim().replace(/^@+/, '');
    const cleanPhone = tempUserPhone.trim();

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

    onUpdateUserName?.(cleanName);
    onUpdateUserHandle?.(cleanHandle);
    onUpdateUserWhatsapp?.(cleanPhone);

    if (selectedAvatarUrl) {
      onSelectAvatar?.(selectedAvatarUrl);
      try {
        localStorage.setItem('cineflix_user_avatar', selectedAvatarUrl);
      } catch {}
    }
    try {
      localStorage.setItem('cineflix_user_name', cleanName);
      localStorage.setItem('cineflix_user_handle', cleanHandle);
      localStorage.setItem('cineflix_user_whatsapp', cleanPhone);
      localStorage.removeItem('cineflix_user_phone');
      localStorage.removeItem('cineflix_user_password');
    } catch {}
    setIsEditPopoutOpen(false);
  };

  const handleConfirmMobileDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount || isDeletingAccount) return;
    setDeleteAccountError(null);
    setIsDeletingAccount(true);
    try {
      const res = await onDeleteAccount(deletePasswordInput || undefined);
      if (!res.ok) {
        setDeleteAccountError(res.error || 'Could not delete account.');
        return;
      }
      setIsDeleteAccountOpen(false);
      setIsEditPopoutOpen(false);
      onClose();
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRendered, setIsRendered] = useState<boolean>(isOpen);
  const [slidePhase, setSlidePhase] = useState<'entering' | 'open' | 'exiting'>(
    isOpen ? 'open' : 'exiting'
  );
  const touchStartYRef = useRef<number | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setIsRendered(true);
      setSlidePhase('entering');
      setIsNotificationsViewOpen(false);
      setIsAboutViewOpen(false);
      setSeeAllView('none');
      setIsPlaylistEditMode(false);
      setIsPlaylistMenuOpen(false);
      setDragY(0);
      setIsDragging(false);
      touchStartYRef.current = null;
      let innerRaf = 0;
      const outerRaf = requestAnimationFrame(() => {
        innerRaf = requestAnimationFrame(() => {
          setSlidePhase('open');
        });
      });
      return () => {
        cancelAnimationFrame(outerRaf);
        cancelAnimationFrame(innerRaf);
      };
    }

    setDragY(0);
    setIsDragging(false);
    touchStartYRef.current = null;
    if (isRendered) {
      setSlidePhase('exiting');
      const timer = window.setTimeout(() => {
        setIsRendered(false);
      }, 265);
      return () => {
        window.clearTimeout(timer);
      };
    }
    return undefined;
  }, [isOpen, isRendered]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0].clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - touchStartYRef.current;
    if (deltaY > 0) {
      setDragY(deltaY);
    } else {
      setDragY(0);
    }
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return;
    const modalHeight = modalRef.current?.offsetHeight || window.innerHeight;
    // Dismiss if pulled down > 30% of modal height
    if (dragY > modalHeight * 0.3) {
      onClose();
    }
    setDragY(0);
    setIsDragging(false);
    touchStartYRef.current = null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    touchStartYRef.current = e.clientY;
    setIsDragging(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (touchStartYRef.current === null) return;
      const deltaY = moveEvent.clientY - touchStartYRef.current;
      setDragY(deltaY > 0 ? deltaY : 0);
    };

    const onMouseUp = (upEvent: MouseEvent) => {
      if (touchStartYRef.current !== null) {
        const deltaY = upEvent.clientY - touchStartYRef.current;
        const modalHeight = modalRef.current?.offsetHeight || window.innerHeight;
        if (deltaY > modalHeight * 0.3) {
          onClose();
        }
      }
      setDragY(0);
      setIsDragging(false);
      touchStartYRef.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const hasUnreadNotifs = hasUnseenNotifications(notifications);

  useEffect(() => {
    if (isNotificationsViewOpen && notifications.length > 0 && hasUnreadNotifs) {
      const seenList = markNotificationsSeen(notifications);
      onUpdateNotifications?.(seenList);
    }
  }, [isNotificationsViewOpen, hasUnreadNotifs, notifications, onUpdateNotifications]);

  if (!isRendered) return null;

  const handleNotifClick = (notif: NotificationItem) => {
    const updated = markNotificationsSeen(notifications).map((n) =>
      n.id === notif.id ? { ...n, unread: false } : n
    );
    if (onUpdateNotifications) {
      onUpdateNotifications(updated);
    }
    if (onOpenShowById && notif.showId) {
      onClose();
      onOpenShowById(notif.showId);
    }
  };

  return (
    <div
      ref={modalRef}
      style={{
        transform:
          dragY > 0
            ? `translate3d(0, ${dragY}px, 0)`
            : slidePhase === 'open'
            ? 'translate3d(0, 0, 0)'
            : 'translate3d(100%, 0, 0)',
        transition: isDragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
      }}
      className={`fixed top-0 right-0 bottom-0 ${isMobileLandscape ? 'left-14' : 'left-0'} z-50 bg-black flex flex-col justify-start overflow-hidden will-change-transform`}
    >
      {/* Floating PIN Toast */}
      {pinToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[160] bg-[#1e1f24] border border-white/20 text-white px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 text-xs font-bold animate-in fade-in duration-200">
          <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
          <span>{pinToast}</span>
        </div>
      )}

      {/* Floating Back Button & Pill Title (hidden inside dedicated Playlist views which render their own gradient playlist top bar) */}
      {seeAllView === 'none' && (
        <button
          onClick={() => {
            if (isAboutViewOpen || isNotificationsViewOpen) {
              setIsAboutViewOpen(false);
              setIsNotificationsViewOpen(false);
            } else {
              onClose();
            }
          }}
          className="absolute top-[calc(env(safe-area-inset-top)+12px)] left-3 z-40 h-9 w-9 bg-transparent text-white hover:text-white/80 flex items-center justify-center cursor-pointer transition-transform active:scale-90"
          aria-label="Back"
        >
          <ChevronLeft className="w-7 h-7 stroke-[2.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
        </button>
      )}

      {(isAboutViewOpen || isNotificationsViewOpen) && (
        <div className="absolute top-[calc(env(safe-area-inset-top)+14px)] inset-x-0 flex justify-center pointer-events-none z-30">
          <span className="text-sm font-bold text-white tracking-tight px-3.5 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 shadow pointer-events-auto">
            {isAboutViewOpen ? `About ${platformName}` : 'Notifications'}
          </span>
        </div>
      )}

      {/* DEDICATED PLAYLIST PAGES: Liked, My List, & Watch History */}
      {seeAllView !== 'none' ? (() => {
        const isLikedPage = seeAllView === 'liked';
        const isMyListPage = seeAllView === 'my-list';
        const playlistShows = isLikedPage
          ? likedShows
          : isMyListPage
          ? watchlistShows
          : continueWatchingShows;

        const pageTitle = isLikedPage ? 'Liked' : isMyListPage ? 'My List' : 'Watch History';
        const countLabel = `${playlistShows.length} ${playlistShows.length === 1 ? 'title' : 'titles'}`;
        const pageDescription = isLikedPage
          ? 'Shows and films you liked will appear here.'
          : isMyListPage
          ? 'Saved dramas and movies in your personal watchlist.'
          : 'Recently watched episodes and films will appear here.';

        const headerGradientStyle: React.CSSProperties = isLikedPage
          ? {
              background:
                'radial-gradient(ellipse 92% 95% at 62% 24%, rgba(217, 132, 232, 0.56) 0%, rgba(126, 34, 206, 0.78) 46%, rgba(36, 10, 48, 0.94) 78%, #000000 100%), linear-gradient(180deg, #7e22ce 0%, #4c1d95 45%, #000000 100%)'
            }
          : {
              background:
                'radial-gradient(ellipse 92% 95% at 58% 24%, rgba(165, 180, 224, 0.48) 0%, rgba(67, 81, 140, 0.78) 46%, rgba(16, 20, 40, 0.94) 78%, #000000 100%), linear-gradient(180deg, #4b578f 0%, #242b4d 45%, #000000 100%)'
            };

        const badgeGradientStyle: React.CSSProperties = isLikedPage
          ? { background: 'linear-gradient(145deg, #a78bfa 0%, #e879f9 50%, #ec4899 100%)' }
          : isMyListPage
          ? { background: 'linear-gradient(145deg, #93a8f4 0%, #5b72d9 52%, #3b52b8 100%)' }
          : { background: 'linear-gradient(145deg, #7dd3fc 0%, #4f46e5 55%, #312e81 100%)' };

        const formatMetaText = (s: Show) => {
          const year = s.releaseYear ? s.releaseYear.split('-')[0].trim() : '';
          const extra =
            s.durationOrSeasons?.trim() ||
            (s.type === 'series'
              ? `${s.seasons?.length || 1} ${(s.seasons?.length || 1) === 1 ? 'Season' : 'Seasons'}`
              : '');
          return [year, extra].filter(Boolean).join('  ');
        };

        const handleRemoveItem = (showId: string) => {
          if (isLikedPage) {
            onToggleLike?.(showId);
          } else if (isMyListPage) {
            onRemoveFromWatchlist(showId);
          } else if (onRemoveFromContinueWatching) {
            onRemoveFromContinueWatching(showId);
          } else if (onClearWatchHistory) {
            onClearWatchHistory();
          }
        };

        const canClearAll =
          playlistShows.length > 0 &&
          ((isMyListPage && Boolean(onClearWatchlist)) ||
            (!isLikedPage && !isMyListPage && Boolean(onClearWatchHistory)));

        return (
          <div className="flex-1 overflow-y-auto no-scrollbar bg-black pb-28">
            {/* Ambient Gradient Top Playlist Header (flows edge-to-edge under status bar) */}
            <div style={headerGradientStyle} className="w-full pt-[calc(env(safe-area-inset-top)+8px)] pb-5 px-4 relative">
              {/* Top Nav Row: Back Arrow on left, Three Dots menu on right */}
              <div className="flex items-center justify-between -mx-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaylistMenuOpen(false);
                    setIsPlaylistEditMode(false);
                    setSeeAllView('none');
                  }}
                  className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
                  aria-label="Back to Profile"
                >
                  <ArrowLeft className="w-6 h-6 stroke-[2]" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsPlaylistMenuOpen((prev) => !prev)}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
                    aria-label="List options"
                  >
                    <MoreVertical className="w-5.5 h-5.5" />
                  </button>

                  {isPlaylistMenuOpen && (
                    <div className="absolute right-1 top-11 z-40 w-44 rounded-xl bg-[#1c1d22] border border-white/10 shadow-2xl py-1.5 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaylistMenuOpen(false);
                          setIsPlaylistEditMode((prev) => !prev);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-zinc-300" />
                        <span>{isPlaylistEditMode ? 'Done Editing' : 'Edit List'}</span>
                      </button>
                      {canClearAll && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsPlaylistMenuOpen(false);
                            setIsPlaylistEditMode(false);
                            if (isMyListPage) {
                              onClearWatchlist?.();
                            } else {
                              onClearWatchHistory?.();
                            }
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear All</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Playlist Square Icon + Title + Count */}
              <div className="flex items-center gap-4 mt-3">
                <div
                  style={badgeGradientStyle}
                  className="w-[64px] h-[64px] rounded-[12px] shadow-[0_10px_26px_rgba(0,0,0,0.45)] flex items-center justify-center shrink-0"
                >
                  {isLikedPage ? (
                    <ThumbsUp className="w-8 h-8 text-white fill-white" />
                  ) : isMyListPage ? (
                    <div className="w-9 h-9 rounded-full bg-white flex items-center justify-center shadow">
                      <Check className="w-5.5 h-5.5 text-[#3b52b8] stroke-[3]" />
                    </div>
                  ) : (
                    <History className="w-8 h-8 text-white stroke-[2.3]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h2 className="text-[24px] font-extrabold text-white tracking-tight leading-tight truncate">
                    {pageTitle}
                  </h2>
                  <p className="text-[13px] font-medium text-white/75 mt-1">
                    {countLabel}
                  </p>
                </div>
              </div>

              {/* Concise Playlist Description */}
              <p className="text-[13px] text-white/75 leading-snug mt-3.5">
                {pageDescription}
              </p>

              {/* Bottom Controls Row: Left Status Badge + Large White Circular Pencil FAB on Right */}
              <div className="flex items-center justify-between mt-4 pt-1">
                <div
                  className="w-10 h-10 rounded-full bg-white/[0.12] flex items-center justify-center"
                  aria-hidden="true"
                >
                  <div className="w-5 h-5 rounded-full bg-white flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-black stroke-[3]" />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsPlaylistMenuOpen(false);
                    setIsPlaylistEditMode((prev) => !prev);
                  }}
                  className={`w-14 h-14 rounded-full bg-white hover:bg-zinc-100 text-black shadow-[0_8px_24px_rgba(0,0,0,0.55)] flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                    isPlaylistEditMode ? 'ring-4 ring-white/25' : ''
                  }`}
                  aria-label={isPlaylistEditMode ? 'Done editing' : 'Edit list'}
                >
                  {isPlaylistEditMode ? (
                    <Check className="w-6 h-6 stroke-[2.6] text-black" />
                  ) : (
                    <Pencil className="w-5.5 h-5.5 stroke-[2.2] text-black" />
                  )}
                </button>
              </div>
            </div>

            {/* List Body on Pure Black (MobileSearchModal-style 16:9 landscape rows) */}
            <div className="px-4 pt-2 space-y-0.5 bg-black">
              {playlistShows.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white/[0.03] text-center my-4">
                  <p className="text-sm font-medium text-white">
                    {isLikedPage
                      ? 'No liked titles yet'
                      : isMyListPage
                      ? 'Your list is empty'
                      : 'No titles in watch history'}
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">
                    {isLikedPage
                      ? 'Tap Like on any drama or movie to find it here.'
                      : isMyListPage
                      ? 'Tap + My List on any title to save it here.'
                      : 'Shows and movies you start watching will appear here.'}
                  </p>
                </div>
              ) : (
                playlistShows.map((show) => {
                  const ratingBadge = show.maturityRating?.trim();
                  const metaText = formatMetaText(show);
                  const prog = !isLikedPage && !isMyListPage && watchHistory ? watchHistory[show.id] : undefined;
                  const progPct = prog?.progressPercent && prog.progressPercent > 0 ? prog.progressPercent : 0;

                  return (
                    <div
                      key={`playlist-${seeAllView}-${show.id}`}
                      onClick={() => {
                        onClose();
                        onOpenDetails(show);
                      }}
                      className="flex items-center gap-3 py-2 cursor-pointer active:opacity-80 transition-opacity"
                    >
                      {/* 16:9 Landscape Thumbnail */}
                      <div className="relative w-[140px] sm:w-[158px] aspect-video rounded-[8px] overflow-hidden shrink-0 bg-[#181920]">
                        <MediaImage
                          src={show.posterLandscapeUrl || show.backdropUrl || show.posterVerticalUrl}
                          fallbackSrcs={[show.backdropUrl, show.backdropUrl2, show.posterVerticalUrl, show.posterUrl]}
                          fallbackTitle={show.title}
                          fallbackClassName="w-full h-full bg-[#181920] flex items-center justify-center p-2 text-center select-none"
                          fallbackTextClassName="text-white/90 font-semibold text-xs leading-tight line-clamp-2"
                          className="w-full h-full object-cover"
                        />
                        {!isLikedPage && !isMyListPage && progPct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/25 overflow-hidden pointer-events-none">
                            <div
                              className="h-full bg-white"
                              style={{ width: `${Math.min(100, Math.max(4, progPct))}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {/* Title + Age Rating Pill + Metadata */}
                      <div className="flex-1 min-w-0">
                        <p className="text-[15px] font-bold text-white leading-snug line-clamp-2">
                          {show.title}
                        </p>
                        <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                          {ratingBadge && (
                            <span className="inline-flex items-center justify-center px-1.5 py-[2px] rounded-[4px] bg-[#2f323a] text-white/95 text-[10.5px] font-bold leading-none shrink-0">
                              {ratingBadge}
                            </span>
                          )}
                          {metaText && (
                            <span className="text-[13px] text-zinc-400 font-normal truncate">
                              {metaText}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right Action Button: Play in normal mode, Bin remove in edit mode */}
                      {isPlaylistEditMode ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveItem(show.id);
                          }}
                          className="w-11 h-11 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-400 flex items-center justify-center active:scale-90 transition-all cursor-pointer shrink-0"
                          aria-label={`Remove ${show.title}`}
                        >
                          <Trash2 className="w-4.5 h-4.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onPlayShow(show);
                          }}
                          className="w-11 h-11 rounded-full bg-white/[0.09] hover:bg-white/[0.16] text-white flex items-center justify-center active:scale-90 transition-all cursor-pointer shrink-0"
                          aria-label={`Play ${show.title}`}
                        >
                          <Play className="w-4.5 h-4.5 fill-white text-white ml-0.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })() : isAboutViewOpen ? (
        /* SUBVIEW 3: ABOUT */
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-16 pb-14 space-y-5">
          <div className="p-5 rounded-2xl bg-gradient-to-br from-red-950/40 via-[#181818] to-black border border-red-500/20 text-center space-y-2.5 shadow-xl">
            <h1 className="text-2xl font-black text-white font-display tracking-tight flex items-center justify-center gap-1.5">
              <span>Dizi</span>
              <span className="text-red-500">Urdu</span>
            </h1>
            <p className="text-xs text-zinc-300 leading-relaxed max-w-sm mx-auto">
              Your premier portal for premium Turkish drama serials and movies, professionally subtitled and dubbed in Urdu.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 text-center space-y-1">
            <p className="text-xs font-semibold text-white">Need help or inquiries?</p>
            <p className="text-xs text-red-400 font-medium">support@diziurdu.tv</p>
            <p className="text-[10px] text-zinc-500 pt-1">© 2026 Dizi Urdu. All Rights Reserved.</p>
          </div>
        </div>
      ) : isNotificationsViewOpen ? (
        /* SUBVIEW 4: NOTIFICATIONS */
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-16 pb-14">
          {notifications.length === 0 ? (
            <div className="py-16 text-center">
              <Bell className="w-10 h-10 text-zinc-500 mx-auto mb-3 opacity-60" />
              <p className="text-sm font-medium text-white">No notifications yet</p>
              <p className="text-xs text-zinc-400 mt-1">We will notify you when new episodes or shows arrive.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {notifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => handleNotifClick(notif)}
                  className="flex items-center gap-3.5 cursor-pointer active:opacity-80 transition-opacity"
                >
                  {notif.thumbnailUrl ? (
                    <div className="w-[116px] aspect-video rounded-[6px] overflow-hidden bg-zinc-900 shrink-0">
                      <img
                        src={notif.thumbnailUrl}
                        alt={notif.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-[116px] aspect-video rounded-[6px] bg-zinc-900 text-zinc-400 flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h5 className="text-[15px] font-bold text-white leading-snug line-clamp-1">{notif.title}</h5>
                    <p className="text-[13.5px] text-zinc-400 mt-0.5 line-clamp-2 leading-snug">{notif.description}</p>
                    <span className="text-[12px] text-zinc-500 mt-1 block">{notif.timeAgo}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* MAIN PROFILE SCREEN */
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3.5 pb-24 space-y-4">
          {/* Top Title: Positioned directly next to transparent sticky Back button; scrolls naturally away on scroll */}
          <div className="pl-9 h-9 flex items-center">
            <h1 className="text-[22px] font-extrabold text-white tracking-tight leading-none">Profile</h1>
          </div>

          {/* Main Profile Card when logged in, OR Login / Sign Up buttons when signed out */}
          {isLoggedIn ? (
            <div className="relative rounded-2xl bg-[#141416] border border-white/[0.06] p-4 shadow-xl flex items-center justify-between">
              <div className="flex items-center gap-3.5 min-w-0">
                {/* Profile Avatar on Left (Circular) */}
                <FallbackAvatarImg
                  src={selectedAvatarUrl || userAvatar}
                  isLoggedIn={isLoggedIn}
                  alt={userName || 'Guest'}
                  className="w-16 h-16 rounded-full object-cover shadow-lg border-0 shrink-0"
                />

                {/* Name & handle */}
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
                    {userName || 'Guest Profile'}
                  </h3>
                  {(tempUserHandle || userHandle) && (
                    <div className="text-xs text-zinc-400 font-medium flex items-center gap-1 mt-0.5 truncate">
                      <span className="truncate">
                        @{(tempUserHandle || userHandle || '').replace(/^@/, '')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Edit Pencil Icon Button on Right: opens edit profile popout */}
              <button
                onClick={() => {
                  setEditProfileView('fields');
                  setIsEditPopoutOpen(true);
                }}
                className="p-2.5 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer shrink-0"
                aria-label="Edit Profile"
              >
                <Edit3 className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onToggleAuth?.();
                }}
                className="flex-1 py-3 rounded-full bg-[#e50914] hover:bg-[#f41924] active:scale-[0.98] text-white font-bold text-sm transition-all cursor-pointer shadow-[0_8px_22px_rgba(229,9,20,0.35)]"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onOpenCreateAccount) {
                    onOpenCreateAccount();
                  } else {
                    onToggleAuth?.();
                  }
                }}
                className="flex-1 py-3 rounded-full bg-white/[0.1] hover:bg-white/[0.16] active:scale-[0.98] text-white font-bold text-sm transition-all cursor-pointer"
              >
                Sign Up
              </button>
            </div>
          )}

          {/* Keep Watching Section */}
          {continueWatchingShows.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-sm font-bold text-white tracking-tight">
                  Keep Watching
                </h4>
                {/* See All Element */}
                <button
                  onClick={() => {
                    setIsPlaylistEditMode(false);
                    setIsPlaylistMenuOpen(false);
                    setSeeAllView('continue-watching');
                  }}
                  className="text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>See All</span>
                  <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-3 px-3">
                {continueWatchingShows.map((show) => {
                  const prog = watchHistory ? watchHistory[show.id] : undefined;
                  const playback = resolveShowPlaybackState(show, prog);
                  const isNextEp = playback.mode === 'next_episode';
                  const progPercent = isNextEp
                    ? 0
                    : prog?.progressPercent && prog.progressPercent > 0
                    ? prog.progressPercent
                    : 35;
                  const remainingText = isNextEp
                    ? ''
                    : prog?.duration && prog?.currentTime !== undefined && prog.duration > prog.currentTime
                    ? formatProgressTime(prog.currentTime, prog.duration)
                    : '24m left';

                  return (
                    <div
                      key={`cw-${show.id}`}
                      className="shrink-0 w-[calc((100vw-28px)/2.18)] sm:w-[215px] select-none"
                    >
                      {/* 16:9 Thumbnail with slightly smaller radius + bottom progress bar */}
                      <div
                        onClick={() => {
                          onClose();
                          onPlayShow(show);
                        }}
                        className="relative w-full aspect-video rounded-[7px] overflow-hidden bg-[#181920] border-0 cursor-pointer shadow-md group active:scale-98 transition-transform"
                      >
                        <MediaImage
                          src={show.posterLandscapeUrl || show.backdropUrl || show.posterVerticalUrl}
                          fallbackSrcs={[show.backdropUrl, show.backdropUrl2, show.posterVerticalUrl, show.posterUrl]}
                          fallbackTitle={show.title}
                          fallbackClassName="w-full h-full bg-[#181920] flex items-center justify-center p-2 text-center select-none"
                          fallbackTextClassName="text-white/90 font-semibold text-xs leading-tight line-clamp-2"
                          className="w-full h-full object-cover"
                        />
                        {/* Mobile layout: Progress bar at bottom of thumbnail (0% empty track for Start now) */}
                        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 overflow-hidden z-20 pointer-events-none">
                          <div
                            className="h-full bg-white transition-all duration-300"
                            style={{ width: `${isNextEp ? 0 : Math.min(100, Math.max(0, progPercent))}%` }}
                          />
                        </div>
                      </div>

                      {/* Beneath card: E1 / S1 E1 + time left (or "Start now" when >=90% watched of previous episode) */}
                      <div className="flex items-center justify-between pt-1.5 px-0.5 select-none">
                        <div className="flex items-center gap-2 min-w-0">
                          {isNextEp ? (
                            <>
                              <span className="font-bold text-white text-[13px] tracking-tight shrink-0">
                                {playback.compactTag || 'Next'}
                              </span>
                              <span className="text-zinc-300 font-normal text-[13px] truncate">
                                Start now
                              </span>
                            </>
                          ) : (
                            <>
                              {(show.type === 'series' || (show.seasons && show.seasons.length > 0)) && (
                                <span className="font-bold text-white text-[13px] tracking-tight shrink-0">
                                  {playback.compactTag}
                                </span>
                              )}
                              {remainingText && (
                                <span className="text-zinc-400 font-normal text-[13px] truncate">
                                  {remainingText}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenPosterActionSheet) {
                              onOpenPosterActionSheet(show);
                            }
                          }}
                          className="p-1 -mr-1 text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                          aria-label="More options"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div className="shrink-0 w-2" />
              </div>
            </div>
          ) : (
            <EmptyListCard compact variant="continue_watching" />
          )}

          {/* My List Section (Normal 2:3 feed style, or EmptyListCard when empty) */}
          {watchlistShows.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-sm font-bold text-white tracking-tight">
                  My List
                </h4>
                <button
                  onClick={() => {
                    setIsPlaylistEditMode(false);
                    setIsPlaylistMenuOpen(false);
                    setSeeAllView('my-list');
                  }}
                  className="text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>See All</span>
                  <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -mx-3 px-3">
                {watchlistShows.map((show) => (
                  <div
                    key={`wl-${show.id}`}
                    onClick={() => {
                      onClose();
                      onOpenDetails(show);
                    }}
                    className="relative shrink-0 w-[calc((100vw-24px)/3.22)] sm:w-[140px] aspect-[2/3] rounded-[6px] overflow-hidden bg-[#14151b] border-0 cursor-pointer shadow-md active:scale-98 transition-transform"
                  >
                    <MediaImage
                      src={show.posterVerticalUrl || show.posterUrl || show.posterLandscapeUrl}
                      fallbackSrcs={[show.posterUrl, show.posterLandscapeUrl, show.backdropUrl]}
                      fallbackTitle={show.title}
                      fallbackClassName="w-full h-full bg-[#14151b] flex items-center justify-center p-2 text-center select-none"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
                <div className="shrink-0 w-2" />
              </div>
            </div>
          ) : (
            <EmptyListCard compact variant="my_list" />
          )}

          {/* Series & Films You've Liked Section */}
          {likedShows.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-sm font-bold text-white tracking-tight">
                  Series &amp; Films You&apos;ve Liked
                </h4>
                <button
                  onClick={() => {
                    setIsPlaylistEditMode(false);
                    setIsPlaylistMenuOpen(false);
                    setSeeAllView('liked');
                  }}
                  className="text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>See All</span>
                  <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -mx-3 px-3">
                {likedShows.map((show) => (
                  <div
                    key={`liked-${show.id}`}
                    onClick={() => {
                      onClose();
                      onOpenDetails(show);
                    }}
                    className="relative shrink-0 w-[calc((100vw-24px)/3.22)] sm:w-[140px] aspect-[2/3] rounded-[6px] overflow-hidden bg-[#14151b] border-0 cursor-pointer shadow-md active:scale-98 transition-transform"
                  >
                    <MediaImage
                      src={show.posterVerticalUrl || show.posterUrl || show.posterLandscapeUrl}
                      fallbackSrcs={[show.posterUrl, show.posterLandscapeUrl, show.backdropUrl]}
                      fallbackTitle={show.title}
                      fallbackClassName="w-full h-full bg-[#14151b] flex items-center justify-center p-2 text-center select-none"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
                <div className="shrink-0 w-2" />
              </div>
            </div>
          ) : (
            <EmptyListCard compact variant="liked" />
          )}

          {/* Menu Buttons */}
          <div className="space-y-2.5 pt-2">
            {onOpenAppSettings && (
              <button
                onClick={() => {
                  onClose();
                  onOpenAppSettings();
                }}
                className="w-full flex items-center justify-between p-4 rounded-2xl bg-[#141416] hover:bg-[#1c1c20] text-white cursor-pointer transition-colors border border-white/[0.04]"
              >
                <div className="flex items-center gap-3.5">
                  <Settings className="w-5 h-5 text-zinc-300" />
                  <span className="text-sm font-semibold text-white">App Settings</span>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>
            )}

            {/* Request Content, Help Center & About Platform Grouped Options */}
            <div className="rounded-2xl bg-[#141416] border border-white/[0.05] overflow-hidden divide-y divide-white/[0.06]">
              {/* Request Content Button (opens directly inside Profile tab without closing Profile) */}
              <button
                type="button"
                onClick={() => {
                  if (onRequestContent) {
                    onRequestContent();
                  } else {
                    setActiveInfoSheet('about');
                  }
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] text-white cursor-pointer transition-colors text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0 pr-3">
                  <MessageSquarePlus className="w-5 h-5 text-zinc-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white leading-snug">Request Content</p>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">Movie, series, or episode request</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
              </button>

              {/* Help Center Button */}
              <button
                type="button"
                onClick={() => setActiveInfoSheet('help')}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] text-white cursor-pointer transition-colors text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0 pr-3">
                  <HelpCircle className="w-5 h-5 text-zinc-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white leading-snug">Help center</p>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">{helpCenterSubtitle}</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
              </button>

              {/* About Platform Button */}
              <button
                type="button"
                onClick={() => setActiveInfoSheet('about')}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/[0.04] active:bg-white/[0.08] text-white cursor-pointer transition-colors text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0 pr-3">
                  <Info className="w-5 h-5 text-zinc-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white leading-snug">About {platformName}</p>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">{aboutSectionSubtitle}</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
              </button>
            </div>

            {/* Sign Out button only when signed in (when signed out, Login & Sign Up are shown above) */}
            {isLoggedIn && onToggleAuth && (
              <button
                onClick={() => {
                  onClose();
                  onToggleAuth();
                }}
                className="w-full flex items-center justify-between p-4 rounded-2xl bg-[#141416] hover:bg-[#1c1c20] text-white cursor-pointer transition-colors border border-white/[0.04]"
              >
                <div className="flex items-center gap-3.5">
                  <LogOut className="w-5 h-5 text-zinc-300" />
                  <span className="text-sm font-semibold text-white">Sign Out</span>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Sheet: Contact Support (Help Center) */}
      {activeInfoSheet === 'help' && typeof document !== 'undefined' && createPortal(
        <div
          onClick={() => setActiveInfoSheet('none')}
          className="fixed inset-0 z-[140] bg-black/72 flex items-end justify-center animate-in fade-in duration-150 select-none"
        >
          <div
            ref={helpSheetDrag.sheetRef}
            style={helpSheetDrag.sheetDragStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#151517] border-t border-white/[0.08] rounded-t-[26px] px-4 pt-1.5 pb-[max(env(safe-area-inset-bottom),28px)] shadow-[0_-18px_50px_rgba(0,0,0,0.85)] animate-in slide-in-from-bottom duration-200"
          >
            <div
              {...helpSheetDrag.handleDragBind}
              className="w-full pt-1.5 pb-4 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
            >
              <div className="w-10 h-1 rounded-full bg-white/30" />
            </div>
            <h3 className="text-[19px] font-bold text-white text-center tracking-tight mb-5">
              Contact support
            </h3>

            <div className="space-y-1.5 max-h-[60vh] overflow-y-auto no-scrollbar">
              {helpCenterItems.map((item) => {
                const href = normalizeSheetHref(item.url);
                const isExternal = /^https?:/i.test(href);
                return (
                  <a
                    key={item.id}
                    href={href}
                    target={isExternal ? '_blank' : undefined}
                    rel={isExternal ? 'noopener noreferrer' : undefined}
                    className="flex items-center gap-4 px-3.5 py-3.5 rounded-2xl hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
                  >
                    {renderSheetLinkIcon(item, 'help')}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-white leading-snug truncate">
                        {item.title}
                      </p>
                      {item.subtitle && (
                        <p className="text-[13px] text-zinc-400 mt-0.5 truncate">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Mobile Bottom Sheet: About Platform (Socials & Website) */}
      {activeInfoSheet === 'about' && typeof document !== 'undefined' && createPortal(
        <div
          onClick={() => setActiveInfoSheet('none')}
          className="fixed inset-0 z-[140] bg-black/72 flex items-end justify-center animate-in fade-in duration-150 select-none"
        >
          <div
            ref={aboutSheetDrag.sheetRef}
            style={aboutSheetDrag.sheetDragStyle}
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#151517] border-t border-white/[0.08] rounded-t-[26px] px-4 pt-1.5 pb-[max(env(safe-area-inset-bottom),28px)] shadow-[0_-18px_50px_rgba(0,0,0,0.85)] animate-in slide-in-from-bottom duration-200"
          >
            <div
              {...aboutSheetDrag.handleDragBind}
              className="w-full pt-1.5 pb-4 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
            >
              <div className="w-10 h-1 rounded-full bg-white/30" />
            </div>
            <div className="text-center mb-5 px-2">
              <h3 className="text-[19px] font-bold text-white tracking-tight">
                About {platformName}
              </h3>
              <p className="text-[13px] text-zinc-400 mt-1">
                {aboutSheetHeadingSubtitle}
              </p>
            </div>

            <div className="space-y-1.5 max-h-[60vh] overflow-y-auto no-scrollbar">
              {aboutSocialItems.map((item) => {
                const href = normalizeSheetHref(item.url);
                const isExternal = /^https?:/i.test(href);
                return (
                  <a
                    key={item.id}
                    href={href}
                    target={isExternal ? '_blank' : undefined}
                    rel={isExternal ? 'noopener noreferrer' : undefined}
                    className="flex items-center justify-between gap-3.5 px-3.5 py-3.5 rounded-2xl hover:bg-white/[0.09] active:bg-white/[0.13] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      {renderSheetLinkIcon(item, 'about')}
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-white leading-snug truncate">
                          {item.title}
                        </p>
                        {item.subtitle && (
                          <p className="text-[13px] text-zinc-400 mt-0.5 truncate">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4.5 h-4.5 text-zinc-500 shrink-0" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Full-Screen Mobile Edit Profile & Avatar Selector Pages (Portaled to body so in mobile landscape they cover the left-14 sidebar too) */}
      {isLoggedIn && isEditPopoutOpen && typeof document !== 'undefined' && createPortal(
        editProfileView === 'fields' ? (
          <div
            onScroll={(e) => setIsEditPageScrolled(e.currentTarget.scrollTop > 12)}
            style={PROFILE_EDIT_BG_STYLE}
            className="fixed inset-0 z-[180] text-white overflow-y-auto no-scrollbar flex flex-col font-sans select-none animate-in fade-in duration-150"
          >
            {/* Sticky Top Bar: Platform-style ChevronLeft Back Button + Title on left, Save Button on right (no divider line on scroll) */}
            <header
              className={`sticky top-0 z-40 w-full pt-[calc(env(safe-area-inset-top)+10px)] pb-3 px-4 flex items-center justify-between gap-3 shrink-0 transition-colors duration-200 ${
                isEditPageScrolled ? 'bg-[#0c0406]/92' : 'bg-transparent'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsEditPopoutOpen(false)}
                  className="h-10 w-10 -ml-2 bg-transparent text-white hover:text-white/80 flex items-center justify-center cursor-pointer transition-transform active:scale-90 shrink-0"
                  aria-label="Back"
                >
                  <ChevronLeft className="w-7 h-7 stroke-[2.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
                </button>
                <h1 className="text-[21px] font-bold text-white tracking-tight font-display truncate">
                  Edit Profile
                </h1>
              </div>

              <button
                type="button"
                disabled={isSavingProfile}
                onClick={() => void handleSaveProfileEdit()}
                style={{
                  backgroundColor: 'rgba(22, 163, 74, 0.68)',
                  backdropFilter: 'none',
                  WebkitBackdropFilter: 'none'
                }}
                className="w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg active:scale-95 disabled:opacity-60 transition-transform cursor-pointer shrink-0"
                aria-label="Save Profile"
              >
                {isSavingProfile ? (
                  <Loader2 className="w-4.5 h-4.5 animate-spin" />
                ) : (
                  <Check className="w-5 h-5 stroke-[2.8]" />
                )}
              </button>
            </header>

            {/* Main Content Matching Netflix Mobile Edit Profile Structure */}
            <div className="flex-1 w-full max-w-[480px] mx-auto px-4 pt-3 pb-[max(env(safe-area-inset-bottom),36px)] space-y-5">
              {/* Centered Circular Avatar with Centered White Pencil Icon matching Desktop Edit Profile */}
              <div className="flex flex-col items-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditPageScrolled(false);
                    setEditProfileView('choose-avatar');
                  }}
                  className="group relative w-28 h-28 rounded-full overflow-hidden bg-black/50 block cursor-pointer active:scale-95 transition-transform focus:outline-none shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
                  aria-label="Edit avatar"
                >
                  <FallbackAvatarImg
                    src={selectedAvatarUrl || userAvatar}
                    isLoggedIn={true}
                    alt="Profile Avatar"
                    className="w-full h-full object-cover brightness-[0.82] group-active:brightness-[0.72] transition-all duration-200"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/15">
                    <Pencil className="w-7 h-7 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] stroke-[2.2]" />
                  </div>
                </button>
              </div>

              {/* Centered Profile Name Input Box */}
              <div className="w-full max-w-[300px] mx-auto">
                <input
                  type="text"
                  value={tempUserName}
                  onChange={(e) => setTempUserName(e.target.value)}
                  placeholder="Profile name"
                  className="w-full rounded-lg bg-white/[0.11] border border-white/[0.08] focus:border-white/40 px-4 py-3.5 text-base font-medium text-white placeholder-zinc-400 outline-none transition-colors"
                />
              </div>

              {/* Stacked Sleek Dark Rounded Option Cards */}
              <div className="space-y-3 pt-1">
                {/* 1. Profile Lock (4-Digit PIN) */}
                <div className="rounded-xl bg-white/[0.07] border border-white/[0.06] px-4 py-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Lock className="w-5 h-5 text-zinc-200 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[15px] font-bold text-white leading-snug">Profile lock</p>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {isProfileLockEnabled ? 'On · 4-digit PIN active' : 'Off'}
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
                      className={`relative inline-flex h-6.5 w-11.5 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        isProfileLockEnabled ? 'bg-[#2563eb]' : 'bg-zinc-600'
                      }`}
                      role="switch"
                      aria-checked={isProfileLockEnabled}
                      aria-label="Toggle Profile Lock PIN"
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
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
                        className="text-xs text-zinc-200 hover:text-white font-semibold underline underline-offset-2 cursor-pointer"
                      >
                        Change PIN
                      </button>
                    </div>
                  )}
                </div>

                {/* 2. Fingerprint Unlock */}
                <div className="rounded-xl bg-white/[0.07] border border-white/[0.06] px-4 py-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Fingerprint className="w-5 h-5 text-zinc-200 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[15px] font-bold text-white leading-snug">Fingerprint unlock</p>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {isFingerprintEnabled
                            ? 'On · Unlock with fingerprint sensor'
                            : 'Unlock profile with mobile fingerprint'}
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
                          setPinToast('Fingerprint unlock turned off');
                          setTimeout(() => setPinToast(null), 3000);
                        } else {
                          setIsBiometricSetupBusy(true);
                          try {
                            const res = await registerNativeFingerprint(tempUserName || userName || 'Guest');
                            if (res.ok) {
                              setIsFingerprintEnabled(true);
                              setPinToast(res.message || 'Fingerprint unlock enabled');
                            } else {
                              setPinToast(res.message || 'Fingerprint setup cancelled');
                            }
                            setTimeout(() => setPinToast(null), 3000);
                          } finally {
                            setIsBiometricSetupBusy(false);
                          }
                        }
                      }}
                      className={`relative inline-flex h-6.5 w-11.5 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                        isFingerprintEnabled ? 'bg-[#2563eb]' : 'bg-zinc-600'
                      }`}
                      role="switch"
                      aria-checked={isFingerprintEnabled}
                      aria-label="Toggle Fingerprint Unlock"
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          isFingerprintEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {isFingerprintEnabled && !isProfileLockEnabled && (
                    <p className="text-[11px] text-amber-400/90 pt-1">
                      Enable Profile lock above to prompt on startup.
                    </p>
                  )}
                </div>

                {/* 3. Unique Username Card */}
                <div className="rounded-xl bg-white/[0.07] border border-white/[0.06] px-4 py-3.5 space-y-1.5">
                  <div className="flex items-center gap-3.5">
                    <span className="w-5 text-center text-lg font-bold text-zinc-300 shrink-0 select-none">@</span>
                    <div className="flex-1 min-w-0">
                      <label className="text-[15px] font-bold text-white block leading-snug">
                        Username
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        value={tempUserHandle.replace(/^@+/, '')}
                        onChange={(e) => setTempUserHandle(e.target.value.replace(/^@+/, '').slice(0, 15))}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        className="w-full text-xs text-zinc-200 placeholder-zinc-500 bg-transparent focus:outline-none focus:text-white mt-0.5"
                        placeholder="username (max 15)"
                      />
                    </div>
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
                    <p className="text-[11px] text-rose-400 font-medium pl-8">{usernameHint}</p>
                  )}
                </div>

                {/* 4. Read-Only Email Card */}
                <div className="rounded-xl bg-white/[0.05] border border-white/[0.05] px-4 py-3.5 flex items-center gap-3.5">
                  <Mail className="w-5 h-5 text-zinc-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-bold text-white leading-snug">
                      Email
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5 truncate select-text">
                      {userEmail || 'Not linked'}
                    </p>
                  </div>
                </div>

                {/* 5. Phone / WhatsApp Card */}
                <div className="rounded-xl bg-white/[0.07] border border-white/[0.06] px-4 py-3.5 flex items-center gap-3.5">
                  <Phone className="w-5 h-5 text-zinc-200 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <label className="text-[15px] font-bold text-white block leading-snug">
                      Phone number
                    </label>
                    <input
                      type="tel"
                      value={tempUserPhone}
                      onChange={(e) => setTempUserPhone(e.target.value)}
                      className="w-full text-xs text-zinc-300 placeholder-zinc-500 bg-transparent focus:outline-none focus:text-white mt-0.5"
                      placeholder="+1 (555) 000-0000"
                    />
                  </div>
                </div>

                {/* 7. Delete My Account Card */}
                <div className="rounded-xl bg-red-950/25 border border-red-500/25 px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Trash2 className="w-5 h-5 text-red-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-white leading-snug">
                        Delete my account
                      </p>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Permanently delete your online account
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
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 disabled:opacity-40 text-xs font-bold text-white transition-colors cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* FULL-SCREEN MOBILE AVATAR SELECTOR (Choose Icon)
             - Portaled to body so in mobile landscape it covers the left-14 sidebar too
             - Sticky top bar with platform-style ChevronLeft back button
             - Crisp white outer border ring around already-selected circular avatar, borderless unselected */
          <div
            onScroll={(e) => setIsEditPageScrolled(e.currentTarget.scrollTop > 12)}
            style={AVATAR_SELECTOR_BG_STYLE}
            className="fixed inset-0 z-[185] text-white overflow-y-auto no-scrollbar flex flex-col font-sans select-none animate-in fade-in duration-150"
          >
            {/* Sticky Top Bar: Platform-style ChevronLeft Back Button + "Choose Icon" */}
            <header
              className={`sticky top-0 z-40 w-full pt-[calc(env(safe-area-inset-top)+10px)] pb-3 px-4 flex items-center gap-2 shrink-0 transition-colors duration-200 ${
                isEditPageScrolled ? 'bg-[#090305]/92 border-b border-white/[0.06]' : 'bg-transparent'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setIsEditPageScrolled(false);
                  setEditProfileView('fields');
                }}
                className="h-10 w-10 -ml-2 bg-transparent text-white hover:text-white/80 flex items-center justify-center cursor-pointer transition-transform active:scale-90 shrink-0"
                aria-label="Back to Edit Profile"
              >
                <ChevronLeft className="w-7 h-7 stroke-[2.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
              </button>
              <h1 className="text-[21px] font-bold text-white tracking-tight font-display truncate">
                Choose Icon
              </h1>
            </header>

            {/* Avatar Collection Rows with Identical Vertical Rhythm */}
            <div className="flex-1 pt-2 pb-[max(env(safe-area-inset-bottom),36px)] space-y-7">
              {(() => {
                const baseVisible = adminGroups.filter((g: any) => g && g.enabled !== false && !g.isHidden);
                const cleanGooglePhoto = (googlePhotoUrl || '').trim();
                let groupsWithGoogle = baseVisible;
                if (cleanGooglePhoto) {
                  let addedToSpecials = false;
                  groupsWithGoogle = baseVisible.map((g: any) => {
                    const raw = (g.showTitle || g.title || '').toString().trim().toLowerCase();
                    if (raw === 'specials' || raw === 'classical') {
                      addedToSpecials = true;
                      const prevImages = Array.isArray(g.images) ? g.images : [];
                      const nextImages = prevImages.includes(cleanGooglePhoto)
                        ? prevImages
                        : [...prevImages, cleanGooglePhoto];
                      return { ...g, title: 'Specials', showTitle: 'Specials', images: nextImages };
                    }
                    return g;
                  });
                  if (!addedToSpecials) {
                    groupsWithGoogle = [
                      ...groupsWithGoogle,
                      {
                        id: 'group-specials-google',
                        title: 'Specials',
                        showTitle: 'Specials',
                        images: [cleanGooglePhoto],
                        enabled: true,
                      },
                    ];
                  }
                }
                return groupsWithGoogle;
              })().map((group: any, gIdx: number) => {
                  const rawTitle = group.showTitle || group.title || group.seriesTitle || 'Profile Icons';
                  const title = rawTitle.toString().trim().toLowerCase() === 'classical' ? 'Specials' : rawTitle;
                  const logoUrl = resolveMobileGroupLogoUrl(group);
                  const avatars: { url: string; name: string }[] = Array.isArray(group.images)
                    ? group.images.map((img: string, i: number) => ({ url: img, name: `${title} #${i + 1}` }))
                    : Array.isArray(group.characters)
                    ? group.characters.map((c: any) => ({ url: c.avatarUrl || c.url, name: c.name || title }))
                    : [];

                  if (avatars.length === 0) return null;

                  return (
                    <section key={group.id || gIdx} className="w-full">
                      {/* Uniform Fixed-Height Title / Logo Slot */}
                      <div className="h-11 px-4 mb-2.5 flex items-center justify-start">
                        {logoUrl ? (
                          <img
                            src={logoUrl}
                            alt={title}
                            referrerPolicy="no-referrer"
                            className="max-h-10 max-w-[78vw] w-auto h-auto object-contain object-left"
                          />
                        ) : (
                          <h2 className="text-[19px] font-bold text-white tracking-tight leading-none font-display truncate">
                            {title}
                          </h2>
                        )}
                      </div>

                      {/* Horizontal Scrollable Row of Circular Avatars (crisp white outer ring on selected, borderless unselected) */}
                      <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar px-4 py-1.5 scroll-smooth">
                        {avatars.map((item, cIdx) => {
                          const isPicked = (selectedAvatarUrl || userAvatar) === item.url;
                          const isBroken = Boolean(failedSelectorAvatars[item.url]);
                          return (
                            <button
                              key={cIdx}
                              type="button"
                              onClick={() => {
                                setSelectedAvatarUrl(item.url);
                                onSelectAvatar?.(item.url);
                                try {
                                  localStorage.setItem('cineflix_user_avatar', item.url);
                                } catch {}
                                setIsEditPageScrolled(false);
                                setEditProfileView('fields');
                              }}
                              className={`relative w-[98px] h-[98px] aspect-square shrink-0 rounded-full cursor-pointer active:scale-95 transition-transform focus:outline-none ${
                                isPicked
                                  ? 'p-[3px] border-[2.5px] border-white bg-black'
                                  : 'p-0 border-0 bg-black'
                              }`}
                              aria-label={`Select ${item.name}`}
                              aria-pressed={isPicked}
                            >
                              <div className="w-full h-full rounded-full overflow-hidden bg-black">
                                {!isBroken && item.url && (
                                  <img
                                    src={item.url}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setFailedSelectorAvatars((prev) =>
                                        prev[item.url] ? prev : { ...prev, [item.url]: true }
                                      )
                                    }
                                    className="w-full h-full object-cover"
                                  />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
            </div>
          </div>
        ),
        document.body
      )}

      {/* PIN Setup / Change Modal (Portaled above Edit Profile z-[180]) */}
      {isPinSetupModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[210]">
          <ProfileLockScreen
            userAvatar={selectedAvatarUrl || userAvatar}
            userName={userName || 'Guest Profile'}
            userEmail={userEmail}
            isSettingUp={true}
            onUnlockSuccess={() => {}}
            onPinConfigured={() => {
              setIsProfileLockEnabled(true);
              setIsPinSetupModalOpen(false);
              setPinToast('Profile lock enabled with 4-digit PIN');
              setTimeout(() => setPinToast(null), 3000);
            }}
            onCancelSetup={() => setIsPinSetupModalOpen(false)}
          />
        </div>,
        document.body
      )}

      {/* Disable PIN Prompt Modal (Portaled above Edit Profile z-[180]) */}
      {isPinDisablePromptOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[210] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#161618] border border-zinc-700 rounded-2xl p-5 shadow-2xl space-y-4">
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
                inputMode="numeric"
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
                      setPinToast('Profile lock disabled');
                      setTimeout(() => setPinToast(null), 3000);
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
                    setPinToast('Profile lock disabled');
                    setTimeout(() => setPinToast(null), 3000);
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
        </div>,
        document.body
      )}

      {/* Mobile Delete My Account Confirmation Modal */}
      {isDeleteAccountOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[210] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmMobileDeleteAccount}
            className="w-full max-w-sm bg-[#161618] border border-red-500/35 rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 text-red-400">
              <Trash2 className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-white">Delete Online Account?</h4>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              This permanently removes your online account, watch history, watchlist, likes, and profile PIN. You can sign up again later using the same Google ID or email.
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
        </div>,
        document.body
      )}
    </div>
  );
};
