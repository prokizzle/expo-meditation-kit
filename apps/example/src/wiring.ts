// Builds the kit's pieces once for the app: the catalog reader and content over the bundled
// catalog, the persisted playback store, and the playback manager over the native audio module.
// Every app service is passed in here; the libraries import none of them.
import { MeditationAudio } from '@prokizzle/expo-meditation-audio';
import { createCatalogContent, createCatalogReader, STANDARD_FLOOR } from '@prokizzle/meditation-catalog';
import {
  type AppEnvironment,
  createPlaybackManager,
  createPlaybackStore,
  type KeyValueStorage,
} from '@prokizzle/meditation-playback';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import { BUNDLED_CATALOG_URL, fileCatalogFetch, installBundledCatalog } from './bundledCatalog';

/** The fixture's catalog name: the document must say it, and its cache entry is keyed by it. */
const CATALOG_NAME = 'demo';
const PLAYBACK_STORE_KEY = 'meditation-kit-example:playback';

const storage: KeyValueStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

/** Foreground and platform, from React Native's AppState and Platform. */
const env: AppEnvironment = {
  isActive: () => {
    try {
      const state = AppState.currentState;
      return state !== 'background' && state !== 'inactive';
    } catch {
      return true;
    }
  },
  onceActive: (cb) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sub.remove();
      cb();
    });
  },
  nativeKeepsPendingSession: () => Platform.OS === 'ios',
};

/** Resolves once the bundled catalog folder is on disk; a failure surfaces on the first read. */
export const catalogReady: Promise<void> = installBundledCatalog();

export const catalogReader = createCatalogReader({
  url: BUNDLED_CATALOG_URL,
  catalog: CATALOG_NAME,
  fetch: fileCatalogFetch(catalogReady),
  storage,
});

export const content = createCatalogContent(() => catalogReader.read(), STANDARD_FLOOR);

export const playbackStore = createPlaybackStore(storage, { key: PLAYBACK_STORE_KEY });

// No reporter: the manager runs with none and errors go nowhere.
export const playbackManager = createPlaybackManager({
  engine: MeditationAudio,
  store: playbackStore,
  storage,
  env,
  randomId: randomUUID,
});
