/* Cadence Web Push Service Worker v2 */

const DEFAULT_NOTIFICATION_ICON = '/notification-icon.png';
const DEFAULT_NOTIFICATION_BADGE = '/notification-badge.png';

function resolveRasterAsset(url, fallback) {
  if (typeof url !== 'string' || !url.trim()) return fallback;
  const trimmed = url.trim();
  if (/\.svg(\?|#|$)/i.test(trimmed)) return fallback;
  return trimmed;
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    id: '',
    title: 'Cadence',
    body: 'You have a new notification.',
    category: 'general',
    priority: 'normal',
    actionView: 'notifications',
    actionEntityId: null,
    icon: DEFAULT_NOTIFICATION_ICON,
    badge: DEFAULT_NOTIFICATION_BADGE,
    createdAt: null,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const parsedTimestamp = payload.createdAt ? Date.parse(payload.createdAt) : NaN;
  const options = {
    body: payload.body,
    icon: resolveRasterAsset(payload.icon, DEFAULT_NOTIFICATION_ICON),
    badge: resolveRasterAsset(payload.badge, DEFAULT_NOTIFICATION_BADGE),
    tag: payload.id || `cadence-${Date.now()}`,
    renotify: false,
    requireInteraction: payload.priority === 'high',
    ...(Number.isFinite(parsedTimestamp) ? { timestamp: parsedTimestamp } : {}),
    data: {
      id: payload.id,
      actionView: payload.actionView || 'notifications',
      actionEntityId: payload.actionEntityId || null,
      category: payload.category || 'general',
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title || 'Cadence', options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
        for (const client of windowClients) {
          client.postMessage({
            type: 'CADENCE_PUSH_RECEIVED',
            payload,
          });
        }
      }),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const actionView = typeof data.actionView === 'string' ? data.actionView : 'notifications';
  const actionEntityId = typeof data.actionEntityId === 'string' ? data.actionEntityId : null;
  const notificationId = typeof data.id === 'string' ? data.id : null;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({
            type: 'CADENCE_NOTIFICATION_CLICK',
            actionView,
            actionEntityId,
            notificationId,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const targetUrl = actionView && actionView !== 'notifications'
          ? `/?view=${encodeURIComponent(actionView)}`
          : '/?view=notifications';
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
