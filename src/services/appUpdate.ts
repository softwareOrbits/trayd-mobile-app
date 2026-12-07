import { Linking, NativeModules, Platform } from 'react-native';
import {
  fetchAndActivate,
  getBoolean,
  getRemoteConfig,
  getString,
  setConfigSettings,
  setDefaults,
} from '@react-native-firebase/remote-config';

export type UpdateKind = 'required' | 'optional';

export type UpdateCheck = {
  kind: UpdateKind;
  installed: string;
  latest: string | null;
  notes: string[];
};

type NativeAppInfo = {
  version?: string;
  build?: string;
  checkStoreUpdate?: () => Promise<{ available: boolean; build: string } | null>;
};

const native: NativeAppInfo | undefined = NativeModules.TraydAppInfo;

const IOS_APP_ID = '6779176149';
const IOS_STORE_URL = `https://apps.apple.com/ae/app/trayd/id${IOS_APP_ID}`;
const ANDROID_PACKAGE = 'com.trayd.app';
const ANDROID_STORE_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
const ANDROID_MARKET_URL = `market://details?id=${ANDROID_PACKAGE}`;

const MIN_KEY = Platform.OS === 'ios' ? 'ios_min_version' : 'android_min_version';
const ENFORCE_KEY = 'enforce_min';
const MAX_NOTES = 4;

export const storeName = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

export const installedVersion = (): string | null => native?.version ?? null;

export const compareVersions = (a: string, b: string): number => {
  const pa = a.split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
};

const readMinPolicy = async (): Promise<{ min: string; enforce: boolean }> => {
  try {
    const rc = getRemoteConfig();
    await setConfigSettings(rc, { minimumFetchIntervalMillis: __DEV__ ? 0 : 15 * 60 * 1000 });
    await setDefaults(rc, { [MIN_KEY]: '0', [ENFORCE_KEY]: false });
    await fetchAndActivate(rc);
    return { min: getString(rc, MIN_KEY).trim() || '0', enforce: getBoolean(rc, ENFORCE_KEY) };
  } catch {
    return { min: '0', enforce: false };
  }
};

const parseNotes = (text: unknown): string[] =>
  typeof text === 'string'
    ? text
        .split(/\r?\n/)
        .map(l => l.replace(/^[\s•\-*·]+/, '').trim())
        .filter(Boolean)
        .slice(0, MAX_NOTES)
    : [];

const readIosStore = async (): Promise<{ latest: string; notes: string[] } | null> => {
  try {
    const res = await fetch(
      `https://itunes.apple.com/lookup?id=${IOS_APP_ID}&country=ae&_=${Date.now()}`,
      { headers: { 'Cache-Control': 'no-cache' } },
    );
    if (!res.ok) return null;
    const json = await res.json();
    const app = json?.results?.[0];
    if (!app?.version) return null;
    return { latest: String(app.version), notes: parseNotes(app.releaseNotes) };
  } catch {
    return null;
  }
};

const readAndroidStore = async (): Promise<boolean> => {
  try {
    const info = await native?.checkStoreUpdate?.();
    return !!info?.available;
  } catch {
    return false;
  }
};

export const checkForUpdate = async (): Promise<UpdateCheck | null> => {
  const installed = installedVersion();
  if (!installed) return null;

  const [policy, ios, androidAvailable] = await Promise.all([
    readMinPolicy(),
    Platform.OS === 'ios' ? readIosStore() : Promise.resolve(null),
    Platform.OS === 'android' ? readAndroidStore() : Promise.resolve(false),
  ]);

  const latest = ios?.latest ?? null;
  const notes = ios?.notes ?? [];

  if (policy.enforce && compareVersions(installed, policy.min) < 0) {
    const target = latest && compareVersions(latest, policy.min) >= 0 ? latest : policy.min;
    return { kind: 'required', installed, latest: target, notes };
  }

  const newer = latest ? compareVersions(installed, latest) < 0 : androidAvailable;
  if (!newer) return null;
  return { kind: 'optional', installed, latest, notes };
};

export const openStore = async (): Promise<void> => {
  if (Platform.OS === 'android') {
    try {
      await Linking.openURL(ANDROID_MARKET_URL);
      return;
    } catch {
      await Linking.openURL(ANDROID_STORE_URL);
      return;
    }
  }
  await Linking.openURL(IOS_STORE_URL);
};
