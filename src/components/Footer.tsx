import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Shield,
  Megaphone,
  HelpCircle,
  FileText,
  Lock,
  Tv,
  Check,
  Loader2,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  ExternalLink,
  Info
} from 'lucide-react';
import { DiziLogo } from './DiziLogo';
import { Show } from '../types';
import { useDeviceLayout } from '../utils/deviceLayout';
import { acquireScrollLock, releaseScrollLock } from '../utils/scrollLock';
import { auth, submitSupportMessageToFirestore } from '../firebase';

interface FooterProps {
  shows?: Show[];
  onOpenAccount?: () => void;
  onOpenSettings?: () => void;
  onRequestContent?: () => void;
  onOpenCategories?: () => void;
  onNavigateInternal?: (path: string) => void;
  platformName?: string;
  isMyListPage?: boolean;
  transparentBg?: boolean;
}

type FooterModalTab =
  | null
  | 'dmca'
  | 'promote'
  | 'help'
  | 'privacy'
  | 'terms'
  | 'cookies'
  | 'ways-to-watch'
  | 'legal-notices'
  | 'about'
  | 'contact';

const MAX_MESSAGE_LENGTH = 2000;

export const Footer: React.FC<FooterProps> = ({
  platformName = 'Dizi Urdu',
  transparentBg = false,
  onNavigateInternal
}) => {
  const [activeModal, setActiveModal] = useState<FooterModalTab>(null);
  const [promoteSubmitted, setPromoteSubmitted] = useState(false);

  // DMCA form state
  const [dmcaName, setDmcaName] = useState('');
  const [dmcaEmail, setDmcaEmail] = useState('');
  const [dmcaUrl, setDmcaUrl] = useState('');
  const [dmcaMessage, setDmcaMessage] = useState('');
  const [dmcaSubmitting, setDmcaSubmitting] = useState(false);
  const [dmcaSubmitted, setDmcaSubmitted] = useState(false);
  const [dmcaError, setDmcaError] = useState<string | null>(null);
  const [showDmcaGuidelines, setShowDmcaGuidelines] = useState(false);

  // Contact Us form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const { isMobile } = useDeviceLayout();
  const isSubmitting = dmcaSubmitting || contactSubmitting;

  const openModal = (tab: Exclude<FooterModalTab, null>) => {
    const currentUser = auth.currentUser;
    if (tab === 'dmca') {
      if (!dmcaName && currentUser?.displayName) setDmcaName(currentUser.displayName);
      if (!dmcaEmail && currentUser?.email) setDmcaEmail(currentUser.email);
      setDmcaError(null);
      setDmcaSubmitted(false);
      setShowDmcaGuidelines(false);
    } else if (tab === 'contact') {
      if (!contactName && currentUser?.displayName) setContactName(currentUser.displayName);
      if (!contactEmail && currentUser?.email) setContactEmail(currentUser.email);
      setContactError(null);
      setContactSubmitted(false);
    }
    setActiveModal(tab);
  };

  const closeModal = () => {
    if (isSubmitting) return;
    setActiveModal(null);
    setContactSubmitted(false);
    setDmcaSubmitted(false);
    setPromoteSubmitted(false);
    setDmcaError(null);
    setContactError(null);
  };

  const navigateToFullPage = (targetPath: string) => {
    setActiveModal(null);
    if (onNavigateInternal) {
      onNavigateInternal(targetPath);
    } else if (typeof window !== 'undefined') {
      try {
        window.history.pushState(null, '', targetPath);
        window.dispatchEvent(new PopStateEvent('popstate'));
      } catch {
        window.location.href = targetPath;
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // Lock background page scroll while any footer modal is open, and handle Escape key
  useEffect(() => {
    if (!activeModal) return;
    acquireScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        setActiveModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releaseScrollLock();
    };
  }, [activeModal, isSubmitting]);

  const handleDmcaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dmcaSubmitting) return;

    const cleanName = dmcaName.trim();
    const cleanEmail = dmcaEmail.trim();
    const cleanUrl = dmcaUrl.trim();
    const cleanMessage = dmcaMessage.trim();

    if (!cleanName || !cleanEmail || !cleanUrl || !cleanMessage) {
      setDmcaError('Please complete all required fields before submitting.');
      return;
    }

    setDmcaSubmitting(true);
    setDmcaError(null);
    try {
      await submitSupportMessageToFirestore({
        type: 'dmca',
        name: cleanName,
        email: cleanEmail,
        subject: `DMCA Takedown: ${cleanUrl.slice(0, 140)}`,
        url: cleanUrl,
        message: cleanMessage.slice(0, MAX_MESSAGE_LENGTH)
      });
      setDmcaSubmitted(true);
      setDmcaUrl('');
      setDmcaMessage('');
    } catch (err: any) {
      setDmcaError(
        err?.message && !String(err.message).startsWith('{')
          ? String(err.message)
          : 'Could not submit your DMCA notice right now. Please try again.'
      );
    } finally {
      setDmcaSubmitting(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactSubmitting) return;

    const cleanName = contactName.trim();
    const cleanEmail = contactEmail.trim();
    const cleanSubject = contactSubject.trim();
    const cleanMessage = contactMessage.trim();

    if (!cleanName || !cleanEmail || !cleanSubject || !cleanMessage) {
      setContactError('Please complete all required fields before sending.');
      return;
    }

    setContactSubmitting(true);
    setContactError(null);
    try {
      await submitSupportMessageToFirestore({
        type: 'contact',
        name: cleanName,
        email: cleanEmail,
        subject: cleanSubject,
        url: '',
        message: cleanMessage.slice(0, MAX_MESSAGE_LENGTH)
      });
      setContactSubmitted(true);
      setContactSubject('');
      setContactMessage('');
    } catch (err: any) {
      setContactError(
        err?.message && !String(err.message).startsWith('{')
          ? String(err.message)
          : 'Could not send your message right now. Please try again.'
      );
    } finally {
      setContactSubmitting(false);
    }
  };

  // Compact Mobile Footer rendered at page bottom (ensures legal/privacy links and brand info are accessible on mobile without blocking floating nav)
  const compactMobileFooter = isMobile ? (
    <footer
      className={`relative w-full mt-8 pt-6 px-4 pb-[calc(max(env(safe-area-inset-bottom),16px)+72px)] text-center select-none ${
        transparentBg ? 'bg-transparent' : 'bg-black'
      }`}
    >
      <div className="max-w-md mx-auto flex flex-col items-center gap-2.5">
        <div className="max-w-[115px]">
          <DiziLogo variant="red" size="sm" />
        </div>
        <p className="text-[11px] text-zinc-400 leading-relaxed max-w-[290px]">
          Discover cast, official trailers, and Urdu-dubbed Turkish dramas on {platformName}.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-zinc-400 font-medium pt-0.5">
          <a
            href="/Privacy-Policy"
            onClick={(e) => {
              e.preventDefault();
              openModal('privacy');
            }}
            className="hover:text-white transition-colors underline-offset-2 hover:underline"
          >
            Privacy Policy
          </a>
          <a
            href="/Terms-of-Service"
            onClick={(e) => {
              e.preventDefault();
              openModal('terms');
            }}
            className="hover:text-white transition-colors underline-offset-2 hover:underline"
          >
            Terms of Service
          </a>
          <a
            href="/About"
            onClick={(e) => {
              e.preventDefault();
              openModal('about');
            }}
            className="hover:text-white transition-colors underline-offset-2 hover:underline"
          >
            About
          </a>
          <button
            type="button"
            onClick={() => openModal('contact')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Contact Us
          </button>
          <button
            type="button"
            onClick={() => openModal('dmca')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            DMCA
          </button>
        </div>
        <p className="text-[10px] text-zinc-500 pt-0.5">
          © {new Date().getFullYear()} {platformName}, All Rights Reserved
        </p>
      </div>
    </footer>
  ) : null;

  const isCompactFormModal =
    activeModal === 'dmca' ||
    activeModal === 'contact' ||
    activeModal === 'privacy' ||
    activeModal === 'terms' ||
    activeModal === 'about';
  const dmcaCanSubmit =
    dmcaName.trim().length > 0 &&
    dmcaEmail.trim().length >= 3 &&
    dmcaUrl.trim().length > 0 &&
    dmcaMessage.trim().length > 0 &&
    !dmcaSubmitting;
  const contactCanSubmit =
    contactName.trim().length > 0 &&
    contactEmail.trim().length >= 3 &&
    contactSubject.trim().length > 0 &&
    contactMessage.trim().length > 0 &&
    !contactSubmitting;

  const modalPortal = activeModal ? (
    <div
      className="fixed inset-0 z-[150] bg-black/78 overflow-y-auto no-scrollbar overscroll-contain animate-in fade-in duration-150"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
    >
      <div className="min-h-full w-full flex items-center justify-center p-4 sm:p-8">
        <div
          onClick={(e) => e.stopPropagation()}
          className={`relative w-full ${
            isCompactFormModal ? 'max-w-[490px] p-6 sm:p-7' : 'max-w-3xl p-6 sm:p-8'
          } bg-[#151517] border border-white/[0.09] rounded-[24px] shadow-[0_24px_70px_rgba(0,0,0,0.85)] text-zinc-200 animate-in zoom-in-95 fade-in duration-150`}
        >
          {/* Modal Close Button */}
          <button
            type="button"
            onClick={closeModal}
            disabled={isSubmitting}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>

          {/* 1. DMCA TAKEDOWN NOTICE (Enhanced Monochrome Card matching Request Content) */}
          {activeModal === 'dmca' && (
            <div>
              <div className="text-center mb-5 pt-1 px-6">
                <h3 className="text-xl font-bold text-white tracking-tight">
                  DMCA Takedown
                </h3>
                <p className="text-[13px] text-zinc-400 mt-1">
                  Report copyright infringement under 17 U.S.C. § 512.
                </p>
              </div>

              {dmcaSubmitted ? (
                <div className="py-10 text-center space-y-3 animate-in fade-in zoom-in-95 duration-200">
                  <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mx-auto">
                    <Check className="w-6 h-6 stroke-[2.6]" />
                  </div>
                  <h4 className="text-base font-bold text-white">DMCA Notice Received</h4>
                  <p className="text-xs text-zinc-400 max-w-[300px] mx-auto leading-relaxed">
                    Your takedown notice has been delivered directly to our legal & admin review queue. Verified notices are handled within 24 hours.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={closeModal}
                      className="px-6 py-2.5 rounded-2xl bg-white hover:bg-zinc-200 text-black font-semibold text-xs transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleDmcaSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="Copyright owner / agency"
                      value={dmcaName}
                      onChange={(e) => {
                        setDmcaName(e.target.value);
                        if (dmcaError) setDmcaError(null);
                      }}
                      required
                      className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                    />
                    <input
                      type="email"
                      maxLength={254}
                      placeholder="Official email address"
                      value={dmcaEmail}
                      onChange={(e) => {
                        setDmcaEmail(e.target.value);
                        if (dmcaError) setDmcaError(null);
                      }}
                      required
                      className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                    />
                  </div>

                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Show title or specific URL on diziurdu.com"
                    value={dmcaUrl}
                    onChange={(e) => {
                      setDmcaUrl(e.target.value);
                      if (dmcaError) setDmcaError(null);
                    }}
                    required
                    className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                  />

                  <div>
                    <textarea
                      rows={4}
                      maxLength={MAX_MESSAGE_LENGTH}
                      placeholder="Describe the copyrighted work, statement of good faith, and authorization..."
                      value={dmcaMessage}
                      onChange={(e) => {
                        setDmcaMessage(e.target.value.slice(0, MAX_MESSAGE_LENGTH));
                        if (dmcaError) setDmcaError(null);
                      }}
                      required
                      className="w-full min-h-[120px] resize-none rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3.5 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors leading-relaxed"
                    />
                    <div className="flex items-center justify-between mt-1.5 px-1">
                      <div className="text-[11px] text-red-400 min-h-[16px] pr-2">
                        {dmcaError || ''}
                      </div>
                      <span
                        className={`text-xs font-medium tabular-nums shrink-0 ${
                          dmcaMessage.length >= MAX_MESSAGE_LENGTH ? 'text-red-400' : 'text-zinc-500'
                        }`}
                      >
                        {dmcaMessage.length}/{MAX_MESSAGE_LENGTH}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={!dmcaCanSubmit}
                    className={`w-full py-3.5 rounded-2xl font-semibold text-[15px] flex items-center justify-center gap-2 transition-all ${
                      dmcaCanSubmit
                        ? 'bg-white hover:bg-zinc-200 active:scale-[0.99] text-black cursor-pointer shadow-lg'
                        : 'bg-[#232326] text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {dmcaSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting notice...</span>
                      </>
                    ) : (
                      <span>Submit DMCA Notice</span>
                    )}
                  </button>

                  {/* Collapsible DMCA Legal Guidelines */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowDmcaGuidelines((prev) => !prev)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      <span>DMCA Policy & Designated Agent (dmca@diziurdu.com)</span>
                      {showDmcaGuidelines ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      )}
                    </button>
                    {showDmcaGuidelines && (
                      <div className="mt-2.5 p-4 rounded-2xl bg-[#1c1c1f] border border-white/[0.06] text-xs text-zinc-400 leading-relaxed space-y-2.5">
                        <p>
                          {platformName} respects the intellectual property rights of creators and distributors under 17 U.S.C. § 512.
                        </p>
                        <ol className="list-decimal pl-4 space-y-1 text-zinc-300">
                          <li>Identify the copyrighted work claimed to be infringed.</li>
                          <li>Provide exact show title(s) or URL(s) on diziurdu.com.</li>
                          <li>Include contact details of the copyright owner or authorized agent.</li>
                          <li>Confirm good-faith belief and accuracy under penalty of perjury.</li>
                        </ol>
                        <p className="text-[11px] text-zinc-500">
                          Designated Agent: {platformName} Legal Department • dmca@diziurdu.com • Lahore, Pakistan
                        </p>
                      </div>
                    )}
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 2. PROMOTE WITH US / ADVERTISING */}
          {activeModal === 'promote' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-white">Promote With Us</h3>
                  <p className="text-xs text-zinc-400">Reach millions of passionate Turkish drama enthusiasts across Pakistan & worldwide</p>
                </div>
              </div>

              <div className="text-xs sm:text-sm text-zinc-300 leading-relaxed space-y-4 pt-2">
                <p>
                  Dizi Urdu offers high-impact brand promotion and partnership opportunities for brands looking to connect with a highly engaged audience loving premium entertainment, historical epics, and family television.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-zinc-900 border border-white/5 text-center">
                    <div className="text-xl font-black text-amber-400">85%+</div>
                    <div className="text-[11px] text-zinc-400 mt-1">High-Intent Viewers in Pakistan & Diaspora</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-900 border border-white/5 text-center">
                    <div className="text-xl font-black text-amber-400">4K & HD</div>
                    <div className="text-[11px] text-zinc-400 mt-1">Cinematic Native Video Sponsorships</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-900 border border-white/5 text-center">
                    <div className="text-xl font-black text-amber-400">Multi-Channel</div>
                    <div className="text-[11px] text-zinc-400 mt-1">Web, YouTube, Facebook & Instagram Reach</div>
                  </div>
                </div>

                <h4 className="font-bold text-white text-xs uppercase tracking-wider">Available Advertising Formats:</h4>
                <ul className="list-disc pl-5 space-y-1 text-xs text-zinc-300">
                  <li><strong>Pre-roll & Mid-roll Video Integrations:</strong> Seamless 15s/30s unskippable placements before official trailers and episodes.</li>
                  <li><strong>Featured Brand Takeover:</strong> Hero banner headline sponsorship and curated category feed placements.</li>
                  <li><strong>Social Media Shoutouts:</strong> Co-branded social campaigns across our Facebook, YouTube, Instagram, and X channels.</li>
                </ul>

                <div className="mt-4 p-5 rounded-xl bg-[#1c1c1f] border border-white/[0.08]">
                  <h4 className="font-bold text-white text-sm mb-3">Request Media Kit & Rate Card</h4>
                  {promoteSubmitted ? (
                    <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-emerald-400 text-xs">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      <span>Thank you! Our partnerships manager will contact you at your email with our 2026 Media Kit within 1 business day.</span>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setPromoteSubmitted(true);
                      }}
                      className="space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          placeholder="Brand / Company Name"
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#222225] border border-white/[0.06] text-xs text-white focus:outline-none focus:border-white/20"
                        />
                        <input
                          type="email"
                          placeholder="Business Email"
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#222225] border border-white/[0.06] text-xs text-white focus:outline-none focus:border-white/20"
                        />
                      </div>
                      <input
                        type="tel"
                        placeholder="Phone / WhatsApp (Optional)"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#222225] border border-white/[0.06] text-xs text-white focus:outline-none focus:border-white/20"
                      />
                      <textarea
                        placeholder="Tell us about your brand goals, target dates, or campaign budget..."
                        rows={3}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#222225] border border-white/[0.06] text-xs text-white focus:outline-none focus:border-white/20"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-200 text-black font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        Send Advertising Inquiry
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 3. HELP CENTER */}
          {activeModal === 'help' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500 shrink-0">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-white">Help Center</h3>
                  <p className="text-xs text-zinc-400">Quick playback, audio, and sharing guidance</p>
                </div>
              </div>

              <div className="space-y-3 pt-1 text-xs sm:text-sm text-zinc-300 leading-relaxed">
                <p>
                  For full answers on Urdu dubbing, browser preview audio, watchlist syncing, and title requests, visit the About &amp; FAQ page.
                </p>
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-end">
                <a
                  href="/About"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToFullPage('/About');
                  }}
                  className="inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-full bg-[#0066FF] hover:bg-[#1a75ff] active:scale-[0.98] text-white font-medium text-[17px] leading-none transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
                >
                  <span>Go</span>
                  <ExternalLink className="w-[19px] h-[19px] stroke-[2.2]" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {/* 4. ABOUT (Replaces FAQ modal — concise summary + Go button to /About with FAQ) */}
          {activeModal === 'about' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                  <Info className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">About {platformName}</h3>
                  <p className="text-xs text-zinc-400">Platform overview &amp; FAQ • dizi.dawod.pk</p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                {platformName} curates Turkish dramas, films, cast profiles, and Urdu-dubbed guides for seamless viewing across web, mobile, and TV. Open the full About page to explore platform details and frequently asked questions.
              </p>

              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-4">
                <span className="text-xs text-zinc-400">Open full About &amp; FAQ page</span>
                <a
                  href="/About"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToFullPage('/About');
                  }}
                  className="inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-full bg-[#0066FF] hover:bg-[#1a75ff] active:scale-[0.98] text-white font-medium text-[17px] leading-none transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
                >
                  <span>Go</span>
                  <ExternalLink className="w-[19px] h-[19px] stroke-[2.2]" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {/* 5. PRIVACY POLICY (Concise summary + Go button to /Privacy-Policy) */}
          {activeModal === 'privacy' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">Privacy Policy</h3>
                  <p className="text-xs text-zinc-400">Effective October 2026 • {platformName}</p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                {platformName} collects only the account and viewing preferences needed to sync your profile, watchlist, and playback progress, and never sells your personal information. Read the complete policy on the full page.
              </p>

              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-4">
                <span className="text-xs text-zinc-400">View full Privacy Policy</span>
                <a
                  href="/Privacy-Policy"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToFullPage('/Privacy-Policy');
                  }}
                  className="inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-full bg-[#0066FF] hover:bg-[#1a75ff] active:scale-[0.98] text-white font-medium text-[17px] leading-none transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
                >
                  <span>Go</span>
                  <ExternalLink className="w-[19px] h-[19px] stroke-[2.2]" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {/* 6. TERMS OF SERVICE (Concise summary + Go button to /Terms-of-Service) */}
          {activeModal === 'terms' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">Terms of Service</h3>
                  <p className="text-xs text-zinc-400">Personal streaming terms • {platformName}</p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                Using {platformName} grants a limited license for personal, non-commercial streaming while respecting studio copyrights and third-party stream availability. View the full Terms of Service below.
              </p>

              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-4">
                <span className="text-xs text-zinc-400">View full Terms of Service</span>
                <a
                  href="/Terms-of-Service"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToFullPage('/Terms-of-Service');
                  }}
                  className="inline-flex items-center justify-center gap-2.5 px-7 py-3 rounded-full bg-[#0066FF] hover:bg-[#1a75ff] active:scale-[0.98] text-white font-medium text-[17px] leading-none transition-all cursor-pointer shadow-sm whitespace-nowrap shrink-0"
                >
                  <span>Go</span>
                  <ExternalLink className="w-[19px] h-[19px] stroke-[2.2]" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {/* 6. COOKIE PREFERENCES */}
          {activeModal === 'cookies' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-500 shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-white">Cookie Preferences</h3>
                  <p className="text-xs text-zinc-400">Manage how cookies & local storage enhance your viewing experience</p>
                </div>
              </div>

              <div className="space-y-4 pt-2 text-xs sm:text-sm">
                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] flex items-center justify-between gap-4">
                  <div>
                    <h4 className="font-bold text-white">Essential Cookies & Storage</h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Required for saving your My List watchlist, audio mute settings, and session login.</p>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-md border border-emerald-500/20">Always Active</span>
                </div>

                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] flex items-center justify-between gap-4">
                  <div>
                    <h4 className="font-bold text-white">Performance & Streaming Analytics</h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Enables video buffer monitoring to deliver seamless 4K and 1080p playback.</p>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-md border border-emerald-500/20">Enabled</span>
                </div>
              </div>
            </div>
          )}

          {/* 7. WAYS TO WATCH */}
          {activeModal === 'ways-to-watch' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-500 shrink-0">
                  <Tv className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-white">Ways to Watch {platformName}</h3>
                  <p className="text-xs text-zinc-400">Stream on any screen, anywhere, anytime</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs sm:text-sm">
                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] space-y-1">
                  <h4 className="font-bold text-white">Smart TVs & Android TV</h4>
                  <p className="text-xs text-zinc-400">Open diziurdu.com on your Smart TV browser or cast from your phone using Google Cast / AirPlay in full 4K Ultra HD.</p>
                </div>
                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] space-y-1">
                  <h4 className="font-bold text-white">Laptops & Desktops</h4>
                  <p className="text-xs text-zinc-400">Enjoy cinematic ambient glow mode and Dolby sound on Chrome, Firefox, Safari, or Microsoft Edge.</p>
                </div>
                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] space-y-1">
                  <h4 className="font-bold text-white">Smartphones & Tablets</h4>
                  <p className="text-xs text-zinc-400">Fully responsive mobile design with tap-to-play episodes and full-screen horizontal video support.</p>
                </div>
                <div className="p-4 rounded-xl bg-[#1e1e21] border border-white/[0.06] space-y-1">
                  <h4 className="font-bold text-white">Progressive Web App (PWA)</h4>
                  <p className="text-xs text-zinc-400">Install {platformName} directly onto your home screen for instant 1-tap app launch.</p>
                </div>
              </div>
            </div>
          )}

          {/* 8. LEGAL NOTICES */}
          {activeModal === 'legal-notices' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-zinc-500/10 border border-zinc-500/20 flex items-center justify-center text-zinc-300 shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-white">Legal Notices & Trademark Disclaimers</h3>
                  <p className="text-xs text-zinc-400">{platformName} (diziurdu.com)</p>
                </div>
              </div>

              <div className="text-xs sm:text-sm text-zinc-300 leading-relaxed space-y-3 pt-2">
                <p>
                  All series titles, character names, stills, trademarks, and promotional media are the property of their respective production houses (e.g., Bozdağ Film, Ay Yapım, TRT, Show TV, ATV). {platformName} is an independent platform dedicated to curating and providing Urdu-speaking audiences with educational guides, biographies, official trailers, and legal viewing links.
                </p>
                <p className="text-xs text-zinc-400">
                  For inquiries regarding content syndication or licensing, please contact legal@diziurdu.com.
                </p>
              </div>
            </div>
          )}

          {/* 9. CONTACT US (Enhanced Monochrome Card matching Request Content) */}
          {activeModal === 'contact' && (
            <div>
              <div className="text-center mb-5 pt-1 px-6">
                <h3 className="text-xl font-bold text-white tracking-tight">
                  Contact Us
                </h3>
                <p className="text-[13px] text-zinc-400 mt-1">
                  Questions, feedback, or inquiries — send us a message.
                </p>
              </div>

              {contactSubmitted ? (
                <div className="py-10 text-center space-y-3 animate-in fade-in zoom-in-95 duration-200">
                  <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mx-auto">
                    <Check className="w-6 h-6 stroke-[2.6]" />
                  </div>
                  <h4 className="text-base font-bold text-white">Message Sent</h4>
                  <p className="text-xs text-zinc-400 max-w-[280px] mx-auto leading-relaxed">
                    Your message has been delivered directly to our team. We typically respond within 24 hours.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={closeModal}
                      className="px-6 py-2.5 rounded-2xl bg-white hover:bg-zinc-200 text-black font-semibold text-xs transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="Your name"
                      value={contactName}
                      onChange={(e) => {
                        setContactName(e.target.value);
                        if (contactError) setContactError(null);
                      }}
                      required
                      className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                    />
                    <input
                      type="email"
                      maxLength={254}
                      placeholder="Email address"
                      value={contactEmail}
                      onChange={(e) => {
                        setContactEmail(e.target.value);
                        if (contactError) setContactError(null);
                      }}
                      required
                      className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                    />
                  </div>

                  <input
                    type="text"
                    maxLength={180}
                    placeholder="Subject (e.g. technical issue, feedback, partnership)"
                    value={contactSubject}
                    onChange={(e) => {
                      setContactSubject(e.target.value);
                      if (contactError) setContactError(null);
                    }}
                    required
                    className="w-full rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
                  />

                  <div>
                    <textarea
                      rows={5}
                      maxLength={MAX_MESSAGE_LENGTH}
                      placeholder="Type your message here..."
                      value={contactMessage}
                      onChange={(e) => {
                        setContactMessage(e.target.value.slice(0, MAX_MESSAGE_LENGTH));
                        if (contactError) setContactError(null);
                      }}
                      required
                      className="w-full min-h-[130px] resize-none rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3.5 text-[14px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors leading-relaxed"
                    />
                    <div className="flex items-center justify-between mt-1.5 px-1">
                      <div className="text-[11px] text-red-400 min-h-[16px] pr-2">
                        {contactError || ''}
                      </div>
                      <span
                        className={`text-xs font-medium tabular-nums shrink-0 ${
                          contactMessage.length >= MAX_MESSAGE_LENGTH ? 'text-red-400' : 'text-zinc-500'
                        }`}
                      >
                        {contactMessage.length}/{MAX_MESSAGE_LENGTH}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={!contactCanSubmit}
                    className={`w-full py-3.5 rounded-2xl font-semibold text-[15px] flex items-center justify-center gap-2 transition-all ${
                      contactCanSubmit
                        ? 'bg-white hover:bg-zinc-200 active:scale-[0.99] text-black cursor-pointer shadow-lg'
                        : 'bg-[#232326] text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {contactSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Sending message...</span>
                      </>
                    ) : (
                      <span>Send message</span>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  ) : null;

  if (isMobile) {
    return (
      <>
        {compactMobileFooter}
        {modalPortal && (typeof document !== 'undefined' ? createPortal(modalPortal, document.body) : modalPortal)}
      </>
    );
  }

  // Unified Minimal Desktop Footer: zero divider line, subtle ultra-smooth eased fade into page base color (or transparent when requested)
  return (
    <footer
      className={`relative w-full ${transparentBg ? 'mt-4 bg-transparent' : 'mt-10'} pt-14 px-6 sm:px-8 lg:px-12 pb-10 select-none border-0`}
      style={
        transparentBg
          ? { background: 'transparent' }
          : {
              background:
                'linear-gradient(to top, rgba(0, 0, 0, 0.44) 0%, rgba(0, 0, 0, 0.36) 14%, rgba(0, 0, 0, 0.27) 29%, rgba(0, 0, 0, 0.18) 45%, rgba(0, 0, 0, 0.11) 61%, rgba(0, 0, 0, 0.05) 77%, rgba(0, 0, 0, 0.015) 90%, rgba(0, 0, 0, 0) 100%)'
            }
      }
    >
      <div className="max-w-[1780px] mx-auto flex flex-col md:flex-row md:items-end justify-between gap-6">
        {/* Left: Brand Logo + Copyright */}
        <div className="flex flex-col items-start gap-2.5">
          <div className="flex items-center gap-2 max-w-[150px]">
            <DiziLogo variant="red" size="md" />
          </div>
          <p className="text-xs text-zinc-400 font-normal">
            © {new Date().getFullYear()} {platformName}, All Rights Reserved
          </p>
        </div>

        {/* Right: Social icons above the main footer links */}
        <div className="flex flex-col items-end gap-3.5">
          {/* Clickable Social Icons row (Facebook, Instagram, YouTube, X) */}
          <div className="flex items-center gap-4 text-zinc-300">
            <a
              href="https://facebook.com/diziurdu"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors cursor-pointer"
              aria-label="Facebook"
            >
              <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
            </a>
            <a
              href="https://instagram.com/diziurdu"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors cursor-pointer"
              aria-label="Instagram"
            >
              <svg className="w-4.5 h-4.5 fill-current" viewBox="0 0 24 24"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
            </a>
            <a
              href="https://youtube.com/@diziurdu"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors cursor-pointer"
              aria-label="YouTube"
            >
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
            </a>
            <a
              href="https://x.com/diziurdu"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors cursor-pointer"
              aria-label="X"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
            </a>
          </div>

          {/* Main Footer Links */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400 font-medium">
            <a
              href="/Privacy-Policy"
              onClick={(e) => {
                e.preventDefault();
                openModal('privacy');
              }}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Privacy Policy
            </a>
            <a
              href="/Terms-of-Service"
              onClick={(e) => {
                e.preventDefault();
                openModal('terms');
              }}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Terms of Service
            </a>
            <button onClick={() => openModal('dmca')} className="hover:text-white transition-colors cursor-pointer">
              DMCA Takedown
            </button>
            <button onClick={() => openModal('contact')} className="hover:text-white transition-colors cursor-pointer">
              Contact Us
            </button>
            <a
              href="/About"
              onClick={(e) => {
                e.preventDefault();
                openModal('about');
              }}
              className="hover:text-white transition-colors cursor-pointer"
            >
              About
            </a>
          </div>
        </div>
      </div>

      {/* Portaled Footer Modals (locks background page scroll & uses primary viewport scrollbar space) */}
      {modalPortal && (typeof document !== 'undefined' ? createPortal(modalPortal, document.body) : modalPortal)}
    </footer>
  );
};
