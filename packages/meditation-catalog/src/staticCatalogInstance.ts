import AsyncStorage from '@react-native-async-storage/async-storage';
import { STATIC_CATALOG_URL } from '../supabase/config';
import { createStaticCatalogReader, type StaticCatalogReader } from './staticCatalogClient';

/** The app's one static catalog reader (goodparts-dfkb), or null for a build without a static catalog. */
export const staticCatalogReader: StaticCatalogReader | null = STATIC_CATALOG_URL
  ? createStaticCatalogReader({ url: STATIC_CATALOG_URL, fetch: (url, init) => fetch(url, init), storage: AsyncStorage })
  : null;
