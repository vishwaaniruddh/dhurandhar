import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  AppState,
  Linking,
  ScrollView,
  NativeModules,
} from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Download, RefreshCw, ShieldAlert, ExternalLink, X, CheckCircle2 } from 'lucide-react-native';
import { io, Socket } from 'socket.io-client';
import { getApiBaseUrl, getAuthHeaders, getDefaultSocketUrl } from '../api/client';
import { getStorageItem, setStorageItem } from '../utils/storage';
import { useTheme } from './ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { notify } from '../utils/feedback';

export interface BackendNoticeItem {
  id: number;
  tenant_id: number;
  target_roles?: string;
  title: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'danger' | 'update';
  action_type: 'none' | 'app_update' | 'route' | 'url';
  action_label?: string;
  action_target?: string;
  dismissible: boolean;
  priority: number;
  is_active: boolean;
  expires_at?: string | null;
}

const DISMISSED_NOTICES_KEY = 'crm_dismissed_notice_ids';
const DISMISSED_RELEASE_BANNER_KEY = 'crm_dismissed_release_banner';

export interface AppReleaseInfo {
  id: number;
  platform: string;
  version_code: number;
  version_name: string;
  min_supported_version_code: number;
  force_update: boolean;
  apk_url: string;
  download_endpoint?: string;
  file_name?: string | null;
  file_size_bytes?: number | null;
  sha256?: string | null;
  release_notes?: string;
  created_at?: string | null;
  update_available?: boolean;
  must_update?: boolean;
}

interface AppUpdateContextValue {
  installedVersionCode: number;
  installedVersionName: string;
  canSelfUpdate: boolean;
  latestRelease: AppReleaseInfo | null;
  updateAvailable: boolean;
  mustUpdate: boolean;
  checking: boolean;
  lastCheckedAt: string | null;
  downloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  totalBytes: number;
  errorMessage: string | null;
  modalVisible: boolean;
  backendNotices: BackendNoticeItem[];
  bannerDismissedReleaseCode: number | null;
  checkForUpdates: (options?: { silent?: boolean; inModal?: boolean }) => Promise<void>;
  refreshNotices: () => Promise<void>;
  dismissNotice: (id: number) => Promise<void>;
  dismissUpdateBanner: () => Promise<void>;
  openUpdateModal: () => void;
  dismissUpdateModal: () => void;
  downloadAndInstallUpdate: () => Promise<void>;
  cancelDownload: () => Promise<void>;
  openInBrowserFallback: () => Promise<void>;
}

const AppUpdateContext = createContext<AppUpdateContextValue>({
  installedVersionCode: 1,
  installedVersionName: '1.0.1',
  canSelfUpdate: false,
  latestRelease: null,
  updateAvailable: false,
  mustUpdate: false,
  checking: false,
  lastCheckedAt: null,
  downloading: false,
  downloadProgress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  errorMessage: null,
  modalVisible: false,
  backendNotices: [],
  bannerDismissedReleaseCode: null,
  checkForUpdates: async () => {},
  refreshNotices: async () => {},
  dismissNotice: async () => {},
  dismissUpdateBanner: async () => {},
  openUpdateModal: () => {},
  dismissUpdateModal: () => {},
  downloadAndInstallUpdate: async () => {},
  cancelDownload: async () => {},
  openInBrowserFallback: async () => {},
});

export const useAppUpdate = () => useContext(AppUpdateContext);

function formatBytes(bytes?: number | null): string {
  const num = Number(bytes || 0);
  if (!num || num <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(num) / Math.log(1024)), units.length - 1);
  return `${(num / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const AppUpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { colors } = useTheme();
  const { t } = useI18n();

  const isExpoGo = Platform.OS !== 'web' && Constants.appOwnership === 'expo';
  const canSelfUpdate = Platform.OS === 'android' && !isExpoGo;

  const installedVersionCode = canSelfUpdate
    ? Math.max(1, parseInt(String(Application.nativeBuildVersion || '1'), 10) || 1)
    : 1;
  const installedVersionName =
    canSelfUpdate && Application.nativeApplicationVersion
      ? Application.nativeApplicationVersion
      : String(Constants.expoConfig?.version || '1.0.1');

  const [latestRelease, setLatestRelease] = useState<AppReleaseInfo | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [mustUpdate, setMustUpdate] = useState(false);
  const [checking, setChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [cachedApkUri, setCachedApkUri] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rawNotices, setRawNotices] = useState<BackendNoticeItem[]>([]);
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<number[]>([]);
  const [bannerDismissedReleaseCode, setBannerDismissedReleaseCode] = useState<number | null>(null);

  const downloadTaskRef = useRef<FileSystem.DownloadResumable | null>(null);
  const lastAutoCheckMsRef = useRef<number>(0);
  const checkingRef = useRef(false);
  const mustUpdateRef = useRef(false);
  const autoPromptedVersionRef = useRef<number | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    Promise.all([
      getStorageItem(DISMISSED_NOTICES_KEY),
      getStorageItem(DISMISSED_RELEASE_BANNER_KEY),
    ]).then(([rawIds, rawRelCode]) => {
      if (rawIds) {
        try {
          const parsed = JSON.parse(rawIds);
          if (Array.isArray(parsed)) {
            setDismissedNoticeIds(parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n)));
          }
        } catch {
          // ignore
        }
      }
      if (rawRelCode) {
        const parsedCode = Number(rawRelCode);
        if (Number.isFinite(parsedCode) && parsedCode > 0) {
          setBannerDismissedReleaseCode(parsedCode);
        }
      }
    }).catch(() => {});
  }, []);

  const refreshNotices = useCallback(async () => {
    try {
      const [base, headers] = await Promise.all([
        getApiBaseUrl(),
        getAuthHeaders({ Accept: 'application/json' }),
      ]);
      const url = `${base}/app-notices?platform=${encodeURIComponent(Platform.OS)}&current_version_code=${installedVersionCode}`;
      const res = await fetch(url, { headers });
      const json = await res.json().catch(() => null);
      if (json?.success && Array.isArray(json.notices)) {
        setRawNotices(json.notices);
      }
    } catch {
      // ignore offline transient failures
    }
  }, [installedVersionCode]);

  const dismissNotice = useCallback(async (id: number) => {
    setDismissedNoticeIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev.slice(-40), id];
      void setStorageItem(DISMISSED_NOTICES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const dismissUpdateBanner = useCallback(async () => {
    if (!latestRelease?.version_code || mustUpdateRef.current) return;
    const code = Number(latestRelease.version_code);
    setBannerDismissedReleaseCode(code);
    await setStorageItem(DISMISSED_RELEASE_BANNER_KEY, String(code));
  }, [latestRelease?.version_code]);

  const backendNotices = rawNotices.filter((n) => !n.dismissible || !dismissedNoticeIds.includes(n.id));

  const checkForUpdates = useCallback(
    async (options?: { silent?: boolean; inModal?: boolean }) => {
      const silent = options?.silent !== false;
      const inModal = Boolean(options?.inModal);

      if (!canSelfUpdate) {
        if (!silent && !inModal) {
          notify(
            t('App Updates'),
            Platform.OS === 'web'
              ? t('Web portal updates automatically on refresh.')
              : t('In-app APK updates are supported only on compiled Android builds.')
          );
        }
        return;
      }

      if (checkingRef.current) return;
      checkingRef.current = true;
      setChecking(true);
      setErrorMessage(null);

      try {
        const base = await getApiBaseUrl();
        const url = `${base}/app-version?platform=android&current_version_code=${installedVersionCode}`;
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        const json = await res.json();

        setLastCheckedAt(new Date().toLocaleTimeString());
        lastAutoCheckMsRef.current = Date.now();

        if (!json?.success) {
          const errText = json?.error || t('Unable to check for updates.');
          if (inModal) {
            setErrorMessage(errText);
          } else if (!silent) {
            notify(t('Update Check Failed'), errText);
          }
          return;
        }

        const rel: AppReleaseInfo | null = json.data || null;
        if (!rel) {
          setLatestRelease(null);
          setUpdateAvailable(false);
          setMustUpdate(false);
          mustUpdateRef.current = false;
          if (!silent && !inModal) {
            notify(t('Up to Date'), `${t('Current version')}: v${installedVersionName} (#${installedVersionCode})`);
          }
          return;
        }

        const isNewer = Number(rel.version_code) > installedVersionCode;
        const forced =
          isNewer &&
          (Boolean(rel.force_update) || installedVersionCode < Number(rel.min_supported_version_code || 1));

        setLatestRelease(rel);
        setUpdateAvailable(isNewer);
        setMustUpdate(forced);
        mustUpdateRef.current = forced;

        if (isNewer) {
          if (forced || !silent || inModal || autoPromptedVersionRef.current !== Number(rel.version_code)) {
            autoPromptedVersionRef.current = Number(rel.version_code);
            setModalVisible(true);
          }
        } else if (!silent && !inModal) {
          notify(t('Up to Date'), `${t('You are running the latest version')} (v${installedVersionName} #${installedVersionCode}).`);
        }
      } catch (err: any) {
        const errText = err?.message || t('Network error checking for updates.');
        if (inModal) {
          setErrorMessage(errText);
        } else if (!silent) {
          notify(t('Update Check Failed'), errText);
        }
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [canSelfUpdate, installedVersionCode, installedVersionName, t]
  );

  // Check on startup, every active foreground resume (> 30s throttle), every 60s in foreground, and instantly via Socket.IO
  useEffect(() => {
    if (canSelfUpdate) {
      void checkForUpdates({ silent: true });
    }
    void refreshNotices();

    const pollTimer = setInterval(() => {
      if (Platform.OS === 'web' || AppState.currentState === 'active') {
        if (canSelfUpdate) void checkForUpdates({ silent: true });
        void refreshNotices();
      }
    }, 60000);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        const staleMs = 30 * 1000;
        if (mustUpdateRef.current || Date.now() - lastAutoCheckMsRef.current > staleMs) {
          if (canSelfUpdate) void checkForUpdates({ silent: true });
          void refreshNotices();
        }
      }
    });

    let mounted = true;
    const connectSocket = async () => {
      if (socketRef.current || Platform.OS === 'web') return;
      const token = await getStorageItem('crm_token').catch(() => null);
      if (!mounted || !token) return;
      const sock = io(getDefaultSocketUrl(), {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 5000,
      });
      socketRef.current = sock;
      sock.on('app:release-updated', () => {
        if (canSelfUpdate) void checkForUpdates({ silent: true });
        void refreshNotices();
      });
      sock.on('app:notices-updated', () => {
        void refreshNotices();
      });
    };

    void connectSocket();
    const sockWatch = setInterval(() => {
      if (!socketRef.current) void connectSocket();
    }, 15000);

    return () => {
      mounted = false;
      clearInterval(pollTimer);
      clearInterval(sockWatch);
      sub.remove();
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [canSelfUpdate, checkForUpdates, refreshNotices]);

  const openUpdateModal = useCallback(() => {
    setErrorMessage(null);
    setModalVisible(true);
    void checkForUpdates({ silent: true, inModal: true });
  }, [checkForUpdates]);

  const dismissUpdateModal = useCallback(() => {
    if (mustUpdate || downloading) return;
    setModalVisible(false);
  }, [downloading, mustUpdate]);

  const cancelDownload = useCallback(async () => {
    if (mustUpdate) return;
    try {
      await downloadTaskRef.current?.cancelAsync();
    } catch {
      // ignore
    }
    downloadTaskRef.current = null;
    setDownloading(false);
    setDownloadProgress(0);
    setDownloadedBytes(0);
    setTotalBytes(0);
  }, [mustUpdate]);

  const openInBrowserFallback = useCallback(async () => {
    const targetUrl = latestRelease?.apk_url || latestRelease?.download_endpoint;
    if (!targetUrl) return;
    try {
      await Linking.openURL(targetUrl);
    } catch {
      notify(t('Error'), t('Could not open download link in browser.'));
    }
  }, [latestRelease, t]);

  const triggerAndroidInstall = async (localUri: string) => {
    const contentUri = await FileSystem.getContentUriAsync(localUri);
    const nativeInstaller = (NativeModules as any)?.DhurandharApkInstaller;

    if (nativeInstaller && typeof nativeInstaller.installApk === 'function') {
      const res = await nativeInstaller.installApk(contentUri);
      if (res?.needsPermission) {
        throw new Error(
          t('Please enable "Install unknown apps" for Dhurandhar ERP in the Settings screen just opened, then tap Update Now again.')
        );
      }
      return;
    }

    try {
      // Omit FLAG_ACTIVITY_NEW_TASK (268435456) because startActivityForResult + NEW_TASK can strand ExpoIntentLauncher's pendingPromise
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
        type: 'application/vnd.android.package-archive',
      });
    } catch (intentErr: any) {
      const rawMsg = String(intentErr?.message || '');
      if (rawMsg.toLowerCase().includes('already started')) {
        throw new Error(
          t('Another Android installer or system screen is still open. Please complete/close it, or tap Browser Download below.')
        );
      }
      throw intentErr;
    }
  };

  const getCachedApkIfValid = useCallback(async (release: AppReleaseInfo): Promise<string | null> => {
    if (!FileSystem.cacheDirectory || !release?.version_code) return null;
    const destUri = `${FileSystem.cacheDirectory}dhurandhar-v${release.version_code}.apk`;
    try {
      const info = await FileSystem.getInfoAsync(destUri);
      if (!info.exists || typeof info.size !== 'number' || info.size < 102400) {
        return null;
      }
      const expectedSize = Number(release.file_size_bytes || 0);
      if (expectedSize > 0 && info.size < expectedSize * 0.98) {
        return null;
      }
      return destUri;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!latestRelease || !updateAvailable) {
      setCachedApkUri(null);
      return;
    }
    void getCachedApkIfValid(latestRelease).then((uri) => {
      if (active) setCachedApkUri(uri);
    });
    return () => {
      active = false;
    };
  }, [latestRelease, updateAvailable, getCachedApkIfValid]);

  const downloadApkFromUrl = async (url: string, destUri: string) => {
    await FileSystem.deleteAsync(destUri, { idempotent: true });

    const resumable = FileSystem.createDownloadResumable(url, destUri, {}, (progress) => {
      const written = progress.totalBytesWritten || 0;
      const expected =
        progress.totalBytesExpectedToWrite > 0
          ? progress.totalBytesExpectedToWrite
          : Number(latestRelease?.file_size_bytes || 0);
      setDownloadedBytes(written);
      if (expected > 0) {
        setTotalBytes(expected);
        setDownloadProgress(Math.min(1, written / expected));
      }
    });

    downloadTaskRef.current = resumable;
    const result = await resumable.downloadAsync();
    downloadTaskRef.current = null;

    if (!result?.uri) {
      throw new Error(t('Download cancelled.'));
    }
    if (typeof result.status === 'number' && result.status >= 400) {
      throw new Error(`HTTP ${result.status}`);
    }

    const info = await FileSystem.getInfoAsync(result.uri);
    if (!info.exists || (typeof info.size === 'number' && info.size < 102400)) {
      throw new Error(t('Downloaded file is incomplete or invalid.'));
    }

    return result.uri;
  };

  const downloadAndInstallUpdate = useCallback(async () => {
    if (!latestRelease || downloading) return;
    const primaryUrl = latestRelease.apk_url;
    const fallbackUrl = latestRelease.download_endpoint;
    if (!primaryUrl && !fallbackUrl) {
      setErrorMessage(t('No APK download URL configured for this release.'));
      return;
    }

    if (!FileSystem.cacheDirectory) {
      await openInBrowserFallback();
      return;
    }

    setErrorMessage(null);

    // Reuse cached APK if already fully downloaded on disk (avoids re-downloading 95+ MB on permission/retry!)
    const existingCachedUri = await getCachedApkIfValid(latestRelease);
    if (existingCachedUri) {
      setCachedApkUri(existingCachedUri);
      setDownloadProgress(1);
      try {
        await triggerAndroidInstall(existingCachedUri);
        return;
      } catch (installErr: any) {
        setErrorMessage(installErr?.message || t('Failed to launch Android installer.'));
        return;
      }
    }

    setDownloading(true);
    setDownloadProgress(0);
    setDownloadedBytes(0);
    setTotalBytes(Number(latestRelease.file_size_bytes || 0));

    const destUri = `${FileSystem.cacheDirectory}dhurandhar-v${latestRelease.version_code}.apk`;

    const cacheSafePrimary =
      primaryUrl && !primaryUrl.includes('?') && latestRelease.version_code
        ? `${primaryUrl}?v=${latestRelease.version_code}`
        : primaryUrl;

    try {
      let localUri: string;
      try {
        localUri = await downloadApkFromUrl(cacheSafePrimary || fallbackUrl!, destUri);
      } catch (primaryErr: any) {
        if (fallbackUrl && fallbackUrl !== primaryUrl) {
          localUri = await downloadApkFromUrl(fallbackUrl, destUri);
        } else {
          throw primaryErr;
        }
      }

      setCachedApkUri(localUri);
      setDownloadProgress(1);
      await triggerAndroidInstall(localUri);
    } catch (err: any) {
      const msg = err?.message || t('Failed to download or launch Android installer.');
      setErrorMessage(msg);
    } finally {
      downloadTaskRef.current = null;
      setDownloading(false);
    }
  }, [downloading, getCachedApkIfValid, latestRelease, openInBrowserFallback, t]);

  const pctLabel = Math.round(downloadProgress * 100);

  return (
    <AppUpdateContext.Provider
      value={{
        installedVersionCode,
        installedVersionName,
        canSelfUpdate,
        latestRelease,
        updateAvailable,
        mustUpdate,
        checking,
        lastCheckedAt,
        downloading,
        downloadProgress,
        downloadedBytes,
        totalBytes,
        errorMessage,
        modalVisible,
        backendNotices,
        bannerDismissedReleaseCode,
        checkForUpdates,
        refreshNotices,
        dismissNotice,
        dismissUpdateBanner,
        openUpdateModal,
        dismissUpdateModal,
        downloadAndInstallUpdate,
        cancelDownload,
        openInBrowserFallback,
      }}
    >
      {children}

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={dismissUpdateModal}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 420,
              borderRadius: 18,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              padding: 20,
              gap: 14,
            }}
          >
            {updateAvailable && latestRelease ? (
              <>
                {/* Header: Update Available */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: mustUpdate ? colors.dangerBg : colors.accentBg,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {mustUpdate ? (
                        <ShieldAlert size={20} color={colors.danger} />
                      ) : (
                        <Download size={20} color={colors.accent} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                        {mustUpdate ? t('Required App Update') : t('App Update Available')}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>
                        v{installedVersionName} (#{installedVersionCode}) → v{latestRelease?.version_name} (#{latestRelease?.version_code})
                        {latestRelease?.file_size_bytes ? ` • ${formatBytes(latestRelease.file_size_bytes)}` : ''}
                      </Text>
                    </View>
                  </View>
                  {!mustUpdate && !downloading ? (
                    <TouchableOpacity onPress={dismissUpdateModal} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <X size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  ) : null}
                </View>

                {/* Release Notes */}
                {latestRelease?.release_notes ? (
                  <ScrollView
                    style={{
                      maxHeight: 140,
                      borderRadius: 10,
                      backgroundColor: colors.cardMuted,
                      padding: 12,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 4 }}>
                      {t("What's New")}
                    </Text>
                    <Text style={{ fontSize: 13, color: colors.text, lineHeight: 19 }}>
                      {latestRelease.release_notes}
                    </Text>
                  </ScrollView>
                ) : null}

                {/* Download Progress */}
                {downloading ? (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>
                        {t('Downloading APK update...')}
                      </Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>
                        {pctLabel}%
                      </Text>
                    </View>
                    <View
                      style={{
                        height: 8,
                        borderRadius: 99,
                        backgroundColor: colors.cardMuted,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          width: `${pctLabel}%`,
                          height: '100%',
                          backgroundColor: colors.primary,
                        }}
                      />
                    </View>
                    {totalBytes > 0 ? (
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {formatBytes(downloadedBytes)} / {formatBytes(totalBytes)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {/* Error Alert */}
                {errorMessage ? (
                  <View
                    style={{
                      borderRadius: 10,
                      backgroundColor: colors.dangerBg,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '600' }}>{errorMessage}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {t('You can also tap Download via Browser below and open the APK from your notifications.')}
                    </Text>
                  </View>
                ) : null}

                {/* Actions */}
                <View style={{ gap: 8 }}>
                  <TouchableOpacity
                    disabled={downloading}
                    onPress={() => void downloadAndInstallUpdate()}
                    style={{
                      height: 46,
                      borderRadius: 12,
                      backgroundColor: colors.primary,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      opacity: downloading ? 0.7 : 1,
                    }}
                  >
                    {downloading ? (
                      <ActivityIndicator size="small" color={colors.primaryText} />
                    ) : (
                      <RefreshCw size={16} color={colors.primaryText} />
                    )}
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primaryText }}>
                      {downloading
                        ? `${t('Downloading')} ${pctLabel}%`
                        : cachedApkUri
                          ? t('Install Downloaded Update')
                          : t('Update Now')}
                    </Text>
                  </TouchableOpacity>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => void openInBrowserFallback()}
                      style={{
                        flex: 1,
                        height: 40,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: colors.border,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <ExternalLink size={14} color={colors.text} />
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>
                        {t('Browser Download')}
                      </Text>
                    </TouchableOpacity>

                    {!mustUpdate ? (
                      <TouchableOpacity
                        onPress={downloading ? () => void cancelDownload() : dismissUpdateModal}
                        style={{
                          flex: 1,
                          height: 40,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>
                          {downloading ? t('Cancel') : t('Later')}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              </>
            ) : (
              <>
                {/* Header: Status / Up to Date */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        backgroundColor: colors.accentBg,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {checking ? (
                        <ActivityIndicator size="small" color={colors.accent} />
                      ) : (
                        <CheckCircle2 size={20} color={colors.success} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                        {checking ? t('Checking for updates...') : t('Up to Date')}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>
                        v{installedVersionName} (#{installedVersionCode})
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity onPress={dismissUpdateModal} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <X size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <View
                  style={{
                    borderRadius: 12,
                    backgroundColor: colors.cardMuted,
                    padding: 12,
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 12.5, color: colors.text }}>
                    {t('Installed Build')}: v{installedVersionName} (#{installedVersionCode})
                  </Text>
                  <Text style={{ fontSize: 12.5, color: colors.textMuted }}>
                    {t('Server Latest')}:{' '}
                    {latestRelease
                      ? `v${latestRelease.version_name} (#${latestRelease.version_code})`
                      : t('No release published yet')}
                  </Text>
                  {lastCheckedAt ? (
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                      {t('Checked')}: {lastCheckedAt}
                    </Text>
                  ) : null}
                  {!canSelfUpdate ? (
                    <Text style={{ fontSize: 11.5, color: colors.warning, marginTop: 4 }}>
                      {Platform.OS === 'web'
                        ? t('Web portal updates automatically on refresh.')
                        : t('In-app APK updates are supported only on compiled Android builds.')}
                    </Text>
                  ) : null}
                </View>

                {errorMessage ? (
                  <View style={{ borderRadius: 10, backgroundColor: colors.dangerBg, padding: 10 }}>
                    <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '600' }}>{errorMessage}</Text>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={checking}
                    onPress={() => void checkForUpdates({ silent: false, inModal: true })}
                    style={{
                      flex: 1,
                      height: 42,
                      borderRadius: 10,
                      backgroundColor: colors.primary,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      opacity: checking ? 0.7 : 1,
                    }}
                  >
                    <RefreshCw size={14} color={colors.primaryText} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primaryText }}>
                      {t('Check Again')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={dismissUpdateModal}
                    style={{
                      flex: 1,
                      height: 42,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textMuted }}>
                      {t('Close')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </AppUpdateContext.Provider>
  );
};
