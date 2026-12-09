/**
 * Reference-counted synchronous scroll lock utility.
 * Must be called inside `useLayoutEffect` so scrollbar compensation is applied
 * in the exact same frame before paint — preventing any horizontal shift of the
 * background page or fixed headers when modals open/close on desktop.
 */
let activeLockCount = 0;

export function acquireScrollLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  activeLockCount += 1;
  if (activeLockCount > 1) return;

  const docEl = document.documentElement;
  const body = document.body;
  const hasStableGutter =
    typeof window.getComputedStyle === 'function' &&
    window.getComputedStyle(docEl).scrollbarGutter?.includes('stable');
  const sbWidth =
    hasStableGutter || docEl.style.overflow === 'hidden'
      ? 0
      : Math.max(0, window.innerWidth - docEl.clientWidth);

  docEl.dataset.scrollLocked = 'true';
  if (sbWidth > 0) {
    docEl.style.paddingRight = `${sbWidth}px`;
    docEl.style.setProperty('--scroll-lock-comp', `${sbWidth}px`);
  } else {
    docEl.style.paddingRight = '';
    docEl.style.removeProperty('--scroll-lock-comp');
  }
  docEl.style.overflow = 'hidden';
  body.style.overflow = 'hidden';
  if (window.innerWidth >= 768) {
    body.style.overscrollBehaviorY = 'none';
  } else {
    body.style.overscrollBehavior = 'none';
  }
}

export function releaseScrollLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  activeLockCount = Math.max(0, activeLockCount - 1);
  if (activeLockCount > 0) return;

  const docEl = document.documentElement;
  const body = document.body;

  delete docEl.dataset.scrollLocked;
  docEl.style.paddingRight = '';
  docEl.style.removeProperty('--scroll-lock-comp');
  docEl.style.overflow = '';
  body.style.overflow = '';
  body.style.overscrollBehavior = '';
  body.style.overscrollBehaviorY = '';
}

export function forceReleaseScrollLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  activeLockCount = 0;
  const docEl = document.documentElement;
  const body = document.body;
  delete docEl.dataset.scrollLocked;
  docEl.style.paddingRight = '';
  docEl.style.removeProperty('--scroll-lock-comp');
  docEl.style.overflow = '';
  body.style.overflow = '';
  body.style.overscrollBehavior = '';
  body.style.overscrollBehaviorY = '';
  if (body.style.position === 'fixed') {
    body.style.position = '';
    body.style.top = '';
    body.style.left = '';
    body.style.right = '';
    body.style.width = '';
  }
}
