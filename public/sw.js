/* Cadence Web Push Service Worker */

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
    icon: '/default-logo.svg',
    badge: '/default-logo.svg',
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

  const options = {
    body: payload.body,
    icon: payload.icon || '/default-logo.svg',
    badge: payload.badge || '/default-logo.svg',
    tag: payload.id || `cadence-${Date.now()}`,
    renotify: true,
    requireInteraction: payload.priority === 'high',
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
