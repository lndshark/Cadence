import {
  apiGetVapidPublicKey,
  apiSubscribePush,
  apiUnsubscribePush,
} from '../services/api';

export type BrowserPushPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getBrowserNotificationPermission(): BrowserPushPermission {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission as BrowserPushPermission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported in this browser or context.');
  }
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    existing.update().catch(() => {});
    return existing;
  }
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getCurrentBrowserSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return null;
    registration.update().catch(() => {});
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeBrowserToPush(): Promise<{
  subscription: PushSubscription;
  subscribedDeviceCount: number;
}> {
  if (!isPushSupported()) {
    throw new Error(
      'Web Push is unavailable in this browser context. You will still receive all messages in your dashboard history.'
    );
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      'Notification permission was blocked. Enable notifications for this site in your browser settings to receive push alerts.'
    );
  }

  const registration = await registerPushServiceWorker();
  const { publicKey } = await apiGetVapidPublicKey();
  const applicationServerKey = urlBase64ToUint8Array(publicKey);

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as BufferSource,
    });
  }

  const jsonSub = subscription.toJSON();
  const res = await apiSubscribePush(jsonSub);
  return {
    subscription,
    subscribedDeviceCount: res.subscribedDeviceCount,
  };
}

export async function unsubscribeBrowserFromPush(): Promise<{ subscribedDeviceCount: number }> {
  const existing = await getCurrentBrowserSubscription();
  if (!existing) {
    return { subscribedDeviceCount: 0 };
  }
  const endpoint = existing.endpoint;
  try {
    await existing.unsubscribe();
  } catch {
    // Proceed with server cleanup even if browser unsubscribe fails
  }
  const res = await apiUnsubscribePush({ endpoint });
  return { subscribedDeviceCount: res.subscribedDeviceCount };
}
