import { NotificationItem } from '../types';

const SEEN_NOTIFICATIONS_STORAGE_KEY = 'dizi_seen_notification_ids_v1';

export function getSeenNotificationIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(SEEN_NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0));
    }
  } catch {}
  return new Set();
}

export function saveSeenNotificationIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep at most latest 400 IDs so storage never bloats
    const arr = Array.from(ids).slice(-400);
    localStorage.setItem(SEEN_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(arr));
  } catch {}
}

export function markNotificationsSeen(items: NotificationItem[]): NotificationItem[] {
  const seen = getSeenNotificationIds();
  let changed = false;
  items.forEach((n) => {
    if (n?.id && !seen.has(n.id)) {
      seen.add(n.id);
      changed = true;
    }
  });
  if (changed || !localStorage.getItem(SEEN_NOTIFICATIONS_STORAGE_KEY)) {
    saveSeenNotificationIds(seen);
  }
  return items.map((n) => (n.unread ? { ...n, unread: false } : n));
}

export function applySeenNotificationState(items: NotificationItem[]): NotificationItem[] {
  if (!Array.isArray(items)) return [];
  const seen = getSeenNotificationIds();
  return items.map((n) => ({
    ...n,
    unread: Boolean(n.unread) && !seen.has(n.id)
  }));
}

export function hasUnseenNotifications(items: NotificationItem[]): boolean {
  if (!Array.isArray(items) || items.length === 0) return false;
  const seen = getSeenNotificationIds();
  return items.some((n) => Boolean(n.unread) && !seen.has(n.id));
}
