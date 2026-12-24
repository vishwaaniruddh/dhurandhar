import { Linking, PermissionsAndroid, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Constants from 'expo-constants';
import { syncPushTokenWithServer } from './pushNotifications';

export type PermissionKey =
  | 'gps_services'
  | 'location_fg'
  | 'location_bg'
  | 'notifications'
  | 'camera'
  | 'media'
  | 'microphone';

export interface AppPermissionItem {
  key: PermissionKey;
  title: string;
  description: string;
  granted: boolean;
  canAskAgain: boolean;
  mandatory: boolean;
  statusLabel: string;
}

export interface LocationSnapshotInput {
  servicesEnabled: boolean;
  fgPermission: 'granted' | 'denied' | 'undetermined';
  fgCanAskAgain: boolean;
  bgPermission: 'granted' | 'denied' | 'undetermined';
  bgCanAskAgain: boolean;
  requireBackground: boolean;
  gpsMandatory: boolean;
  isExpoGo?: boolean;
}

function getSpeechModuleSafe(): any | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require('expo-speech-recognition');
    return pkg?.ExpoSpeechRecognitionModule || null;
  } catch {
    return null;
  }
}

export async function inspectAllAppPermissions(loc: LocationSnapshotInput): Promise<AppPermissionItem[]> {
  const isWeb = Platform.OS === 'web';
  const isAndroid = Platform.OS === 'android';
  const isExpoGo = loc.isExpoGo ?? (!isWeb && Constants.appOwnership === 'expo');

  // 1. Notifications
  let notifGranted = true;
  let notifCanAsk = true;
  if (isAndroid) {
    if (Number(Platform.Version) >= 33) {
      notifGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => false);
    }
  } else if (!isWeb) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifs = require('expo-notifications');
      const res = await Notifs.getPermissionsAsync();
      notifGranted = res?.status === 'granted';
      notifCanAsk = res?.canAskAgain ?? true;
    } catch {
      notifGranted = true;
    }
  }

  // 2. Camera & Media Library
  let camGranted = true;
  let camCanAsk = true;
  let mediaGranted = true;
  let mediaCanAsk = true;
  if (!isWeb) {
    const [camRes, mediaRes] = await Promise.all([
      ImagePicker.getCameraPermissionsAsync().catch(() => null),
      ImagePicker.getMediaLibraryPermissionsAsync().catch(() => null),
    ]);
    if (camRes) {
      camGranted = Boolean(camRes.granted || camRes.status === 'granted');
      camCanAsk = camRes.canAskAgain ?? true;
    }
    if (mediaRes) {
      mediaGranted = Boolean(mediaRes.granted || mediaRes.status === 'granted');
      mediaCanAsk = mediaRes.canAskAgain ?? true;
    }
  }

  // 3. Microphone (Calls & Voice Dictation)
  let micGranted = true;
  let micCanAsk = true;
  if (isAndroid) {
    micGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => false);
  } else if (!isWeb) {
    const speechMod = getSpeechModuleSafe();
    if (speechMod?.getPermissionsAsync) {
      try {
        const res = await speechMod.getPermissionsAsync();
        micGranted = Boolean(res?.granted || res?.status === 'granted');
        micCanAsk = res?.canAskAgain ?? true;
      } catch {
        // leave default
      }
    }
  }

  const items: AppPermissionItem[] = [
    {
      key: 'gps_services',
      title: 'Device GPS / Location Services',
      description: 'Required for attendance geofencing, work updates GPS, and route tracking.',
      granted: isWeb ? true : loc.servicesEnabled,
      canAskAgain: true,
      mandatory: loc.gpsMandatory,
      statusLabel: loc.servicesEnabled ? 'Enabled' : 'Turned Off',
    },
    {
      key: 'location_fg',
      title: 'App Location Access',
      description: 'Allows reading GPS coordinates while using the app.',
      granted: isWeb ? true : loc.fgPermission === 'granted',
      canAskAgain: loc.fgCanAskAgain,
      mandatory: loc.gpsMandatory,
      statusLabel: loc.fgPermission === 'granted' ? 'Granted' : loc.fgCanAskAgain ? 'Pending' : 'Blocked in OS',
    },
  ];

  if (!isWeb && !isExpoGo) {
    items.push({
      key: 'location_bg',
      title: 'Background Location (Allow All The Time)',
      description: 'Keeps field routes & attendance telemetry syncing reliably when minimized.',
      granted: loc.bgPermission === 'granted',
      canAskAgain: loc.bgCanAskAgain,
      mandatory: loc.gpsMandatory && loc.requireBackground,
      statusLabel:
        loc.bgPermission === 'granted'
          ? 'Always'
          : loc.fgPermission === 'granted'
            ? 'While Using Only'
            : 'Pending',
    });
  }

  items.push(
    {
      key: 'notifications',
      title: 'Push & Call Notifications',
      description: 'Delivers incoming chat messages, voice/video calls, and attendance alerts.',
      granted: notifGranted,
      canAskAgain: notifCanAsk,
      mandatory: false,
      statusLabel: notifGranted ? 'Allowed' : 'Pending',
    },
    {
      key: 'camera',
      title: 'Camera',
      description: 'Used for expense receipt photos, work update media, and video calls.',
      granted: camGranted,
      canAskAgain: camCanAsk,
      mandatory: false,
      statusLabel: camGranted ? 'Allowed' : camCanAsk ? 'Pending' : 'Blocked in OS',
    },
    {
      key: 'media',
      title: 'Photos & Media Library',
      description: 'Lets you attach saved bills, documents, and images in chat and claims.',
      granted: mediaGranted,
      canAskAgain: mediaCanAsk,
      mandatory: false,
      statusLabel: mediaGranted ? 'Allowed' : mediaCanAsk ? 'Pending' : 'Blocked in OS',
    },
    {
      key: 'microphone',
      title: 'Microphone & Voice Input',
      description: 'Enables audio/video team calls, voice notes, and voice-to-text typing.',
      granted: micGranted,
      canAskAgain: micCanAsk,
      mandatory: false,
      statusLabel: micGranted ? 'Allowed' : micCanAsk ? 'Pending' : 'Blocked in OS',
    }
  );

  return items;
}

export async function requestSingleAppPermission(
  key: PermissionKey,
  handlers: {
    enableGps: () => Promise<void>;
    requestForeground: () => Promise<void>;
    requestBackground: () => Promise<void>;
  }
): Promise<boolean> {
  const isWeb = Platform.OS === 'web';
  if (isWeb) return true;

  try {
    switch (key) {
      case 'gps_services':
        await handlers.enableGps();
        return true;

      case 'location_fg':
        await handlers.requestForeground();
        return true;

      case 'location_bg':
        await handlers.requestBackground();
        return true;

      case 'notifications': {
        if (Platform.OS === 'android') {
          if (Number(Platform.Version) < 33) {
            await syncPushTokenWithServer().catch(() => {});
            return true;
          }
          const status = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
          );
          if (status === PermissionsAndroid.RESULTS.GRANTED) {
            await syncPushTokenWithServer().catch(() => {});
            return true;
          }
          if (status === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
            await Linking.openSettings();
          }
          return false;
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const Notifs = require('expo-notifications');
          const res = await Notifs.requestPermissionsAsync();
          if (res?.status === 'granted') return true;
          if (!res?.canAskAgain) await Linking.openSettings();
        } catch {
          await Linking.openSettings();
        }
        return false;
      }

      case 'camera': {
        const res = await ImagePicker.requestCameraPermissionsAsync();
        if (res.granted) return true;
        if (!res.canAskAgain) await Linking.openSettings();
        return false;
      }

      case 'media': {
        const res = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (res.granted) return true;
        if (!res.canAskAgain) await Linking.openSettings();
        return false;
      }

      case 'microphone': {
        if (Platform.OS === 'android') {
          const status = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
          );
          if (status === PermissionsAndroid.RESULTS.GRANTED) return true;
          if (status === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
            await Linking.openSettings();
          }
          return false;
        }
        const speechMod = getSpeechModuleSafe();
        if (speechMod?.requestPermissionsAsync) {
          const res = await speechMod.requestPermissionsAsync();
          if (res?.granted || res?.status === 'granted') return true;
          if (res && res.canAskAgain === false) await Linking.openSettings();
          return false;
        }
        await Linking.openSettings();
        return false;
      }
    }
  } catch {
    await Linking.openSettings().catch(() => {});
    return false;
  }
}
