import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { apiFetch } from '../api/client';
import { getDeviceIdentity } from './deviceInfo';
import { getStorageItem, removeStorageItem, setStorageItem } from './storage';

const FCM_TOKEN_STORAGE_KEY = 'crm_fcm_token';

interface DhurandharPushNative {
  getToken(): Promise<string | null>;
  notifyLocal(title: string, body: string, deepLink: string | null, isCall: boolean): void;
}

const nativePush = NativeModules.DhurandharPush as DhurandharPushNative | undefined;

export async function requestAndroidNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (Number(Platform.Version) < 33) return true;
  try {
    const res = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    );
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function syncPushTokenWithServer(): Promise<string | null> {
  if (Platform.OS !== 'android' || !nativePush?.getToken) return null;
  try {
    await requestAndroidNotificationPermission();
    const token = await nativePush.getToken();
    if (!token) return null;
    await registerTokenValue(token);
    return token;
  } catch {
    return null;
  }
}

async function registerTokenValue(token: string): Promise<void> {
  if (!token) return;
  try {
    const dev = await getDeviceIdentity().catch(() => null);
    await apiFetch('/notifications?action=register_fcm_token', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: Platform.OS,
        device_id: dev?.deviceId || null,
        device_name: dev?.deviceName || null,
      }),
    });
    await setStorageItem(FCM_TOKEN_STORAGE_KEY, token);
  } catch {
    // non-fatal on transient offline
  }
}

export function subscribePushTokenRefresh(): () => void {
  if (Platform.OS !== 'android' || !NativeModules.DhurandharPush) return () => {};
  try {
    const emitter = new NativeEventEmitter(NativeModules.DhurandharPush as any);
    const sub = emitter.addListener('FcmTokenRefresh', (newToken: unknown) => {
      const token = typeof newToken === 'string' ? newToken.trim() : '';
      if (token) {
        void registerTokenValue(token);
      }
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

export async function unregisterPushToken(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const saved = await getStorageItem(FCM_TOKEN_STORAGE_KEY);
    if (saved) {
      await apiFetch('/notifications?action=unregister_fcm_token', {
        method: 'POST',
        body: JSON.stringify({ token: saved }),
      }).catch(() => {});
      await removeStorageItem(FCM_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function showLocalSystemNotification(
  title: string,
  body: string,
  deepLink: string | null = null,
  isCall = false
): void {
  if (Platform.OS !== 'android' || !nativePush?.notifyLocal) return;
  try {
    nativePush.notifyLocal(title, body, deepLink, isCall);
  } catch {
    // ignore
  }
}
