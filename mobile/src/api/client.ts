import { Platform } from 'react-native';
import { getStorageItem } from '../utils/storage';

const PROD_API_URL = 'https://workforce.sarsspl.com/api';
const PROD_SOCKET_URL = 'https://dhurandhar-socket.sarsspl.com';

export function getDefaultApiBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }
  return PROD_API_URL;
}

export function getDefaultSocketUrl(): string {
  if (process.env.EXPO_PUBLIC_SOCKET_URL) {
    return process.env.EXPO_PUBLIC_SOCKET_URL.replace(/\/$/, '');
  }
  return PROD_SOCKET_URL;
}

export async function getApiBaseUrl(): Promise<string> {
  return getDefaultApiBaseUrl();
}

type AuthRevokedHandler = (code: string, message: string) => void;
let authRevokedHandler: AuthRevokedHandler | null = null;

export function setAuthRevokedHandler(handler: AuthRevokedHandler | null): void {
  authRevokedHandler = handler;
}

export async function getAuthHeaders(customHeaders: Record<string, string> = {}): Promise<Record<string, string>> {
  const [devMod, token, tenantId, sessionId] = await Promise.all([
    import('../utils/deviceInfo').catch(() => null),
    getStorageItem('crm_token'),
    getStorageItem('crm_tenant_id'),
    getStorageItem('crm_session_id'),
  ]);

  const dev = devMod ? await devMod.getDeviceIdentity().catch(() => null) : null;

  const headers: Record<string, string> = {
    'X-Tenant-ID': tenantId || '1',
    ...(dev ? {
      'X-Client-Type': dev.clientType,
      ...(dev.deviceId ? { 'X-Device-ID': dev.deviceId } : {}),
      ...(dev.deviceName ? { 'X-Device-Name': dev.deviceName } : {}),
      ...(dev.deviceBrand ? { 'X-Device-Brand': dev.deviceBrand } : {}),
      ...(dev.deviceModel ? { 'X-Device-Model': dev.deviceModel } : {}),
      ...(dev.osName ? { 'X-Device-OS': dev.osName } : {}),
      ...(dev.osVersion ? { 'X-OS-Version': dev.osVersion } : {}),
      ...(dev.appVersion ? { 'X-App-Version': dev.appVersion } : {}),
    } : {}),
    ...customHeaders,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (sessionId) {
    headers['X-Session-ID'] = sessionId;
  }
  return headers;
}

function sendFormDataNative(
  method: string,
  url: string,
  headers: Record<string, string>,
  formData: FormData,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    if (timeoutMs > 0) {
      xhr.timeout = timeoutMs;
    }
    for (const [key, val] of Object.entries(headers)) {
      if (key.toLowerCase() === 'content-type') continue;
      if (val !== undefined && val !== null) {
        xhr.setRequestHeader(key, String(val));
      }
    }

    let settled = false;
    const cleanup = () => {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onAbort);
      }
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      xhr.abort();
      cleanup();
      reject(new Error('Request was aborted.'));
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        reject(new Error('Request was aborted.'));
        return;
      }
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ status: xhr.status, text: xhr.responseText ?? '' });
    };
    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Network error uploading to ${url}`));
    };
    xhr.ontimeout = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Request timed out (${Math.round(timeoutMs / 1000)}s) connecting to ${url}.`));
    };

    xhr.send(formData as any);
  });
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit & { skipJsonContentType?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = endpoint.startsWith('http') ? endpoint : `${baseUrl}${normalizedEndpoint}`;

  const { skipJsonContentType, timeoutMs = 15000, signal: externalSignal, ...fetchOptions } = options;

  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const baseHeaders: Record<string, string> = {};
  if (!isFormData && !skipJsonContentType) {
    baseHeaders['Content-Type'] = 'application/json';
  }

  const headers = await getAuthHeaders({
    ...baseHeaders,
    ...(fetchOptions.headers as Record<string, string> | undefined),
  });

  let statusCode = 0;
  let text = '';

  if (isFormData && Platform.OS !== 'web') {
    const res = await sendFormDataNative(
      (fetchOptions.method || 'POST').toUpperCase(),
      url,
      headers,
      fetchOptions.body as FormData,
      timeoutMs,
      externalSignal ?? undefined
    );
    statusCode = res.status;
    text = res.text;
  } else {
    const controller = new AbortController();
    let timedOut = false;
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs) : null;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    let response: Response;
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: controller.signal,
      });
    } catch (err: any) {
      if (timedOut) {
        throw new Error(`Request timed out (${Math.round(timeoutMs / 1000)}s) connecting to ${baseUrl}. Ensure internet connectivity and retry.`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }

    statusCode = response.status;
    text = await response.text();
  }

  try {
    const parsed = JSON.parse(text) as T;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      const rec = parsed as Record<string, unknown>;
      const code = String(rec.error_code || rec.code || '');
      const isAuthEndpoint = normalizedEndpoint.startsWith('/auth');
      if (
        code === 'SESSION_REVOKED' ||
        code === 'DEVICE_LOCKED' ||
        code === 'DEVICE_BLOCKED' ||
        code === 'ACCOUNT_DISABLED' ||
        (statusCode === 401 && Boolean(headers['Authorization']) && !isAuthEndpoint)
      ) {
        authRevokedHandler?.(code || 'SESSION_REVOKED', String(rec.error || ''));
      }
    }
    return parsed;
  } catch {
    if (statusCode === 401 && Boolean(headers['Authorization']) && !normalizedEndpoint.startsWith('/auth')) {
      authRevokedHandler?.('SESSION_REVOKED', 'Your session has ended. Please sign in again.');
    }
    throw new Error(text || `HTTP ${statusCode}`);
  }
}
