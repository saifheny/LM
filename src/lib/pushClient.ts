import { api, apiPost } from './api';

export async function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function syncPushSubscription(requestPermission = false): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    let permission = Notification.permission;
    if (permission === 'default' && requestPermission) {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') return false;

    const reg = await registerPwaServiceWorker();
    if (!reg || !('pushManager' in reg)) return false;

    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;

    const json = sub.toJSON();
    if (!json.endpoint || !json.keys) return false;

    await apiPost('/api/push/subscribe', {
      endpoint: json.endpoint,
      keys: json.keys,
    });
    return true;
  } catch {
    return false;
  }
}

export async function unregisterPushSubscription(endpoint: string): Promise<void> {
  if (!endpoint) return;
  try {
    await api(`/api/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
}
