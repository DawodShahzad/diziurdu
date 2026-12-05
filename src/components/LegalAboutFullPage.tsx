import React, { useState } from 'react';
import { ChevronLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { useDeviceLayout } from '../utils/deviceLayout';

export type LegalAboutPageType = 'privacy' | 'terms' | 'about';

interface LegalAboutFullPageProps {
  page: LegalAboutPageType;
  platformName?: string;
  onNavigate: (path: string) => void;
  onGoHome: () => void;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const LegalAboutFullPage: React.FC<LegalAboutFullPageProps> = ({
  page,
  platformName = 'Dizi Urdu',
  onNavigate,
  onGoHome
}) => {
  const { isMobile } = useDeviceLayout();
  const [openFaqId, setOpenFaqId] = useState<string>('urdu-dubbing');

  const navItems: Array<{ id: LegalAboutPageType; label: string; path: string }> = [
    { id: 'about', label: 'About & FAQ', path: '/About' },
    { id: 'privacy', label: 'Privacy Policy', path: '/Privacy-Policy' },
    { id: 'terms', label: 'Terms of Service', path: '/Terms-of-Service' }
  ];

  const faqItems: FaqItem[] = [
    {
      id: 'urdu-dubbing',
      question: 'How do I watch series and movies in Urdu dubbing?',
      answer: `Open any title on ${platformName}, choose your season and episode, and press Play. Where multiple official streams are available, you can switch players or video sources directly inside the episode view.`
    },
    {
      id: 'muted-preview',
      question: 'Why do background trailer previews start muted?',
      answer:
        'Desktop and mobile browsers block unmuted autoplay until you interact with the page. Tap the speaker icon on any spotlight or card preview to toggle sound across previews.'
    },
    {
      id: 'watchlist-sync',
      question: 'Does my watchlist and watch history sync across devices?',
      answer:
        'Yes. When signed into your account, your My List bookmarks, watch progress, profile avatar, and optional profile PIN lock sync securely across web and paired TV sessions.'
    },
    {
      id: 'share-links',
      question: 'Can I share a specific drama or episode directly with friends?',
      answer:
        'Yes. Opening any show or episode updates your browser address bar with a clean shareable link you can copy and send on WhatsApp, social apps, or messages.'
    },
    {
      id: 'request-title',
      question: 'How can I request a new drama or film?',
      answer:
        'Open the Request Content option from your account or profile menu and enter the title name. Requests go directly to our curation queue for review.'
    }
  ];

  return (
    <article
      className={`min-h-[75vh] w-full ${
        isMobile ? 'bg-black pt-20 pb-12 px-4' : 'bg-[#141414] pt-28 pb-16 px-8'
      } text-zinc-200`}
    >
      <div className="max-w-3xl mx-auto">
        {/* Top Utility & Sibling Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>

          <nav aria-label="Information pages" className="flex items-center gap-6 text-sm">
            {navItems.map((item) => {
              const isActive = page === item.id;
              return (
                <a
                  key={item.id}
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(item.path);
                  }}
                  className={`whitespace-nowrap shrink-0 pb-1 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white font-semibold border-b border-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>

        {/* 1. PRIVACY POLICY FULL VIEW (/Privacy-Policy) */}
        {page === 'privacy' && (
          <div className="pt-10 space-y-10">
            <header className="space-y-3 pb-8 border-b border-white/[0.08]">
              <p className="text-xs text-zinc-400">
                Effective October 2026 · {platformName} · diziurdu.com
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                Privacy Policy
              </h1>
              <p className="text-base text-zinc-300 leading-relaxed max-w-2xl">
                This Privacy Policy explains what limited information {platformName} collects, how it powers your streaming experience, and how your account preferences stay under your control.
              </p>
            </header>

            <div className="space-y-8 text-[15px] text-zinc-300 leading-relaxed max-w-prose">
              <section className="space-y-2.5">
                <h2 className="text-lg font-bold text-white">01. Information We Collect</h2>
                <p>
                  When you sign in using Email or Google Sign-In, we store your basic account identifiers (display name, email address, handle, and selected avatar) alongside your watchlist bookmarks, liked titles, and watch history. When browsing signed out, preferences remain only in local browser storage.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">02. How We Use Your Data</h2>
                <p>
                  We use your account data solely to synchronize My List, Keep Watching progress, profile lock settings, and TV pairing sessions across your devices, as well as to respond when you submit a content request, DMCA notice, or contact inquiry.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">03. Data Security &amp; No Selling</h2>
                <p>
                  {platformName} does not sell, rent, or trade personal user data to third parties. Authentication is handled through Firebase Authentication, and account records are strictly isolated per account session.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">04. Third-Party Video Embeds</h2>
                <p>
                  Trailers and episodes hosted on external platforms (such as YouTube or Dailymotion) are subject to those providers&apos; privacy policies when loaded inside the video player.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">05. Your Controls &amp; Contact</h2>
                <p>
                  You can clear your watchlist or watch history, update your profile details, or permanently delete your account from your account settings at any time. For privacy questions, reach us via the Contact Us form or at support@diziurdu.com.
                </p>
              </section>
            </div>
          </div>
        )}

        {/* 2. TERMS OF SERVICE FULL VIEW (/Terms-of-Service) */}
        {page === 'terms' && (
          <div className="pt-10 space-y-10">
            <header className="space-y-3 pb-8 border-b border-white/[0.08]">
              <p className="text-xs text-zinc-400">
                Updated October 2026 · {platformName} · diziurdu.com
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                Terms of Service
              </h1>
              <p className="text-base text-zinc-300 leading-relaxed max-w-2xl">
                By accessing or streaming on {platformName}, you agree to these Terms of Service governing personal access, account conduct, and intellectual property.
              </p>
            </header>

            <div className="space-y-8 text-[15px] text-zinc-300 leading-relaxed max-w-prose">
              <section className="space-y-2.5">
                <h2 className="text-lg font-bold text-white">01. Personal Use License</h2>
                <p>
                  {platformName} grants you a limited, non-exclusive, non-transferable, revocable license to browse show catalogs, cast profiles, trailers, and streams strictly for personal, non-commercial viewing.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">02. Accounts &amp; Security</h2>
                <p>
                  You are responsible for keeping your sign-in credentials and optional 4-digit profile PIN confidential. Automated scraping, redistribution, or unauthorized commercial embedding of platform streams is prohibited.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">03. Catalog &amp; Stream Availability</h2>
                <p>
                  Series catalogs, video resolutions, Urdu dubbed audio tracks, and episode schedules may change or become unavailable depending on regional rights and third-party hosting availability.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">04. Intellectual Property &amp; DMCA</h2>
                <p>
                  All series titles, trademarks, posters, and production media remain the property of their respective studios and rights holders. Copyright owners may submit removal requests anytime via the DMCA Takedown notice in the footer.
                </p>
              </section>

              <section className="space-y-2.5 pt-6 border-t border-white/[0.06]">
                <h2 className="text-lg font-bold text-white">05. Updates to Terms</h2>
                <p>
                  We may revise these Terms of Service as platform features evolve. Continued use of {platformName} after updates take effect constitutes acceptance of the revised terms.
                </p>
              </section>
            </div>
          </div>
        )}

        {/* 3. ABOUT + FAQ FULL VIEW (/About) */}
        {page === 'about' && (
          <div className="pt-10 space-y-12">
            <header className="space-y-3 pb-8 border-b border-white/[0.08]">
              <p className="text-xs text-zinc-400">
                Platform Overview &amp; Help · {platformName} · diziurdu.com
              </p>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                About {platformName}
              </h1>
              <p className="text-base text-zinc-300 leading-relaxed max-w-2xl">
                {platformName} is a dedicated streaming discovery platform built for Urdu-speaking audiences to explore historical epics, acclaimed Turkish series, cast guides, official trailers, and multi-device playback.
              </p>
            </header>

            <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-10 border-b border-white/[0.08]">
              <div className="space-y-1.5">
                <h2 className="text-sm font-bold text-white">Curated Catalog</h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Organized feeds, genres, Top 10 rankings, and detailed episode lists with cast and trailer guides.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="text-sm font-bold text-white">Multi-Screen Experience</h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Tailored interfaces for mobile phones, desktops, and TV screens with quick pairing support.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="text-sm font-bold text-white">Synced Watchlist</h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Keep your My List, liked titles, and watch history synced privately under your personal profile.
                </p>
              </div>
            </section>

            {/* Integrated FAQ Section */}
            <section id="faq" className="space-y-6">
              <div className="space-y-1.5">
                <h2 className="text-2xl font-bold text-white tracking-tight">
                  Frequently Asked Questions
                </h2>
                <p className="text-sm text-zinc-400">
                  Answers to common questions about playback, accounts, sharing, and title requests.
                </p>
              </div>

              <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
                {faqItems.map((item) => {
                  const isOpen = openFaqId === item.id;
                  return (
                    <div key={item.id} className="py-4">
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? '' : item.id)}
                        aria-expanded={isOpen}
                        className="w-full flex items-center justify-between gap-4 text-left py-1 cursor-pointer group"
                      >
                        <span className="text-[15px] font-semibold text-white group-hover:text-zinc-200 transition-colors">
                          {item.question}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                        )}
                      </button>
                      {isOpen && (
                        <p className="pt-2.5 pr-8 text-sm text-zinc-300 leading-relaxed max-w-prose">
                          {item.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </article>
  );
};
