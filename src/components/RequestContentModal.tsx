import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Check, Loader2, LogIn } from 'lucide-react';
import { auth, submitContentRequestToFirestore } from '../firebase';
import { useSheetDragDismiss } from '../utils/useSheetDragDismiss';

interface RequestContentModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
  userHandle?: string;
  isLoggedIn?: boolean;
  onOpenLogin?: () => void;
}

const MAX_REQUEST_LENGTH = 500;

export const RequestContentModal: React.FC<RequestContentModalProps> = ({
  isOpen,
  onClose,
  userName,
  userHandle,
  isLoggedIn = false,
  onOpenLogin
}) => {
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const requestSheetDrag = useSheetDragDismiss({
    isOpen,
    onDismiss: onClose,
    disabled: isSubmitting
  });

  if (!isOpen) return null;

  const isSignedInWithFirebase = Boolean(auth.currentUser) && isLoggedIn;
  const trimmed = message.trim();
  const canSubmit = trimmed.length > 0 && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed || isSubmitting) return;

    if (!auth.currentUser) {
      setErrorMsg('Please sign in first so your request reaches our curation team.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
      await submitContentRequestToFirestore({
        message: trimmed.slice(0, MAX_REQUEST_LENGTH),
        userName: userName || auth.currentUser.displayName || 'Viewer',
        userHandle: userHandle || '',
        platform: isMobileViewport ? 'mobile' : 'desktop'
      });
      setIsSubmitted(true);
      setTimeout(() => {
        setIsSubmitted(false);
        setMessage('');
        setErrorMsg(null);
        onClose();
      }, 1600);
    } catch (err: any) {
      setErrorMsg(
        err?.message && !String(err.message).startsWith('{')
          ? String(err.message)
          : 'Could not send your request right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const formBody = isSubmitted ? (
    <div className="py-10 text-center space-y-3 animate-in fade-in zoom-in-95 duration-200">
      <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center mx-auto">
        <Check className="w-6 h-6 stroke-[2.6]" />
      </div>
      <h4 className="text-base font-bold text-white">Request Sent</h4>
      <p className="text-xs text-zinc-400 max-w-[260px] mx-auto leading-relaxed">
        Your content request has been delivered directly to our team.
      </p>
    </div>
  ) : (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <textarea
          rows={5}
          maxLength={MAX_REQUEST_LENGTH}
          placeholder="Movie, series, episode, or drama name..."
          value={message}
          onChange={(e) => {
            setMessage(e.target.value.slice(0, MAX_REQUEST_LENGTH));
            if (errorMsg) setErrorMsg(null);
          }}
          autoFocus
          className="w-full min-h-[138px] resize-none rounded-2xl bg-[#222225] border border-white/[0.06] focus:border-white/20 px-4 py-3.5 text-[15px] text-white placeholder:text-zinc-500 focus:outline-none transition-colors leading-relaxed"
        />
        <div className="flex items-center justify-between mt-1.5 px-1">
          <div className="text-[11px] text-red-400 min-h-[16px] pr-2">
            {errorMsg || ''}
          </div>
          <span
            className={`text-xs font-medium tabular-nums shrink-0 ${
              message.length >= MAX_REQUEST_LENGTH ? 'text-red-400' : 'text-zinc-500'
            }`}
          >
            {message.length}/{MAX_REQUEST_LENGTH}
          </span>
        </div>
      </div>

      {!isSignedInWithFirebase && onOpenLogin ? (
        <div className="space-y-2.5">
          <p className="text-xs text-zinc-400 text-center">
            Sign in to submit your content request directly to our library queue.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLogin();
            }}
            className="w-full py-3.5 rounded-2xl bg-white hover:bg-zinc-200 active:scale-[0.99] text-black font-semibold text-[15px] flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign in to Request Content</span>
          </button>
        </div>
      ) : (
        <button
          type="submit"
          disabled={!canSubmit}
          className={`w-full py-3.5 rounded-2xl font-semibold text-[15px] flex items-center justify-center gap-2 transition-all ${
            canSubmit
              ? 'bg-white hover:bg-zinc-200 active:scale-[0.99] text-black cursor-pointer shadow-lg'
              : 'bg-[#232326] text-zinc-500 cursor-not-allowed'
          }`}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Sending request...</span>
            </>
          ) : (
            <span>Send request</span>
          )}
        </button>
      )}
    </form>
  );

  const modalContent = (
    <div
      className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center bg-black/72 sm:p-4 animate-in fade-in duration-150 select-none"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      {/* Mobile Bottom Sheet (overlays Profile Tab cleanly like reference) */}
      <div
        ref={requestSheetDrag.sheetRef}
        style={requestSheetDrag.sheetDragStyle}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:hidden bg-[#151517] border-t border-white/[0.08] rounded-t-[26px] px-5 pt-1.5 pb-[max(env(safe-area-inset-bottom),24px)] shadow-[0_-18px_50px_rgba(0,0,0,0.85)] animate-in slide-in-from-bottom duration-200"
      >
        {/* Top Grab Handle */}
        <div
          {...requestSheetDrag.handleDragBind}
          className="w-full pt-1.5 pb-4 flex justify-center cursor-grab active:cursor-grabbing touch-none select-none"
        >
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        <div className="text-center mb-5 px-2">
          <h3 className="text-[19px] font-bold text-white tracking-tight">
            Request Content
          </h3>
          <p className="text-[13px] text-zinc-400 mt-1">
            Movie, series, or episode — anything goes.
          </p>
        </div>

        {formBody}
      </div>

      {/* Desktop Enhanced Dark Modal */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="hidden sm:block relative w-full max-w-[440px] bg-[#151517] border border-white/[0.09] rounded-[24px] p-6 shadow-[0_24px_70px_rgba(0,0,0,0.85)] animate-in zoom-in-95 fade-in duration-150"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          aria-label="Close Request Content"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-center mb-5 pt-1 px-4">
          <h3 className="text-xl font-bold text-white tracking-tight">
            Request Content
          </h3>
          <p className="text-[13px] text-zinc-400 mt-1">
            Movie, series, or episode — anything goes.
          </p>
        </div>

        {formBody}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
