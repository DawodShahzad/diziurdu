// Cross-tab Profile PIN unlock synchronization for same browser profile / same account UID
// Ensures unlocking the 4-digit Profile PIN in one tab keeps newly opened tabs (same UID, same browser profile)
// unlocked while automatically clearing stale unlock state if all tabs have been closed and reopened later.

const PIN_UNLOCK_RECORD_KEY = 'dizi_pin_unlock_record_v1';
const PIN_TABS_REGISTRY_KEY = 'dizi_pin_tabs_v1';
const PIN_ALL_CLOSED_AT_KEY = 'dizi_pin_all_closed_at_v1';
const PIN_TAB_ID_SESSION_KEY = 'dizi_pin_tab_id_v1';
const PIN_BROADCAST_CHANNEL = 'dizi_pin_sync_v1';
const STALE_TAB_MS = 20_000;
const ALL_TABS_CLOSED_GRACE_MS = 3_000;

interface PinUnlockRecord {
  uid: string;
  unlockedAt: number;
}

function getCurrentTabId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    let existing = sessionStorage.getItem(PIN_TAB_ID_SESSION_KEY);
    if (!existing) {
      existing = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(PIN_TAB_ID_SESSION_KEY, existing);
    }
    return existing;
  } catch {
    return `tab_${Math.random().toString(36).slice(2, 8)}`;
  }
}

function readActiveTabs(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PIN_TABS_REGISTRY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && now - ts < STALE_TAB_MS) {
        cleaned[id] = ts;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeActiveTabs(tabs: Record<string, number>): void {
  try {
    localStorage.setItem(PIN_TABS_REGISTRY_KEY, JSON.stringify(tabs));
  } catch {}
}

export function clearProfilePinUnlock(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem('dizi_profile_unlocked');
    localStorage.removeItem(PIN_UNLOCK_RECORD_KEY);
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(PIN_BROADCAST_CHANNEL);
      ch.postMessage({ type: 'pin_cleared', at: Date.now() });
      ch.close();
    }
  } catch {}
}

export function markProfilePinUnlockedForUid(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem('dizi_profile_unlocked', 'true');
    const cleanUid = (uid || '').trim();
    if (cleanUid) {
      const record: PinUnlockRecord = { uid: cleanUid, unlockedAt: Date.now() };
      localStorage.setItem(PIN_UNLOCK_RECORD_KEY, JSON.stringify(record));
      localStorage.removeItem(PIN_ALL_CLOSED_AT_KEY);
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(PIN_BROADCAST_CHANNEL);
        ch.postMessage({ type: 'pin_unlocked', uid: cleanUid, at: Date.now() });
        ch.close();
      }
    }
  } catch {}
}

export function isProfilePinUnlockedForUid(uid?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (sessionStorage.getItem('dizi_profile_unlocked') === 'true') {
      return true;
    }
    const cleanUid = (uid || '').trim();
    if (!cleanUid) return false;

    const raw = localStorage.getItem(PIN_UNLOCK_RECORD_KEY);
    if (!raw) return false;
    const record = JSON.parse(raw) as PinUnlockRecord;
    if (!record || record.uid !== cleanUid) return false;

    // Check if there is still at least one live tab OR all tabs only closed moments ago (e.g., quick reload)
    const activeTabs = readActiveTabs();
    const myTabId = getCurrentTabId();
    const otherLiveTabs = Object.keys(activeTabs).filter((id) => id !== myTabId);
    if (otherLiveTabs.length > 0) {
      sessionStorage.setItem('dizi_profile_unlocked', 'true');
      return true;
    }

    const closedAtRaw = localStorage.getItem(PIN_ALL_CLOSED_AT_KEY);
    const closedAt = closedAtRaw ? Number(closedAtRaw) : 0;
    if (closedAt > 0 && Date.now() - closedAt > ALL_TABS_CLOSED_GRACE_MS) {
      localStorage.removeItem(PIN_UNLOCK_RECORD_KEY);
      return false;
    }

    // Either another tab never unloaded cleanly within grace window, or same browser reload within 3s
    sessionStorage.setItem('dizi_profile_unlocked', 'true');
    return true;
  } catch {
    return false;
  }
}

export function registerPinTabLifecycle(
  onRemoteSync: (event: { type: 'pin_unlocked' | 'pin_cleared'; uid?: string }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const tabId = getCurrentTabId();

  const touchTab = () => {
    try {
      const tabs = readActiveTabs();
      const closedAtRaw = localStorage.getItem(PIN_ALL_CLOSED_AT_KEY);
      const closedAt = closedAtRaw ? Number(closedAtRaw) : 0;
      const otherTabsCount = Object.keys(tabs).filter((id) => id !== tabId).length;
      if (otherTabsCount === 0 && closedAt > 0 && Date.now() - closedAt > ALL_TABS_CLOSED_GRACE_MS) {
        // Every tab of this browser window was closed earlier -> expire old unlock record cleanly
        localStorage.removeItem(PIN_UNLOCK_RECORD_KEY);
      }
      localStorage.removeItem(PIN_ALL_CLOSED_AT_KEY);
      tabs[tabId] = Date.now();
      writeActiveTabs(tabs);
    } catch {}
  };

  touchTab();
  const heartbeatId = window.setInterval(touchTab, 5000);

  const handlePageHide = () => {
    try {
      const tabs = readActiveTabs();
      delete tabs[tabId];
      writeActiveTabs(tabs);
      if (Object.keys(tabs).length === 0) {
        localStorage.setItem(PIN_ALL_CLOSED_AT_KEY, String(Date.now()));
      }
    } catch {}
  };

  const handleStorage = (e: StorageEvent) => {
    if (e.key === PIN_UNLOCK_RECORD_KEY) {
      if (!e.newValue) {
        try {
          sessionStorage.removeItem('dizi_profile_unlocked');
        } catch {}
        onRemoteSync({ type: 'pin_cleared' });
      } else {
        try {
          const parsed = JSON.parse(e.newValue) as PinUnlockRecord;
          if (parsed?.uid) {
            onRemoteSync({ type: 'pin_unlocked', uid: parsed.uid });
          }
        } catch {}
      }
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(PIN_BROADCAST_CHANNEL);
      bc.onmessage = (ev) => {
        const data = ev.data;
        if (data?.type === 'pin_unlocked') {
          onRemoteSync({ type: 'pin_unlocked', uid: data.uid });
        } else if (data?.type === 'pin_cleared') {
          onRemoteSync({ type: 'pin_cleared' });
        }
      };
    }
  } catch {}

  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('beforeunload', handlePageHide);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.clearInterval(heartbeatId);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('beforeunload', handlePageHide);
    window.removeEventListener('storage', handleStorage);
    handlePageHide();
    try {
      bc?.close();
    } catch {}
  };
}
