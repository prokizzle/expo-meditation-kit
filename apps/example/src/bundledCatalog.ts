// The example ships its catalog inside the app. Metro renames bundled assets, so the folder is
// rebuilt on the device as Meditation Studio writes it (catalog.json beside audio/<sha256>.mp3),
// and the catalog reader reads it from a file:// URL exactly as it reads an https host.
import type { CatalogFetch } from '@prokizzle/meditation-catalog';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { catalogDocument, catalogFiles } from './catalogAssets.generated';

const catalogDir = new Directory(Paths.document, 'catalog');

/** The installed catalog document's file:// URL. */
export const BUNDLED_CATALOG_URL = new File(catalogDir, 'catalog.json').uri;

/** Copies one bundled file to its catalog-relative path. */
async function installFile(relativePath: string, moduleId: number): Promise<void> {
  const asset = await Asset.fromModule(moduleId).downloadAsync();
  if (!asset.localUri) throw new Error(`bundled catalog: ${relativePath} has no local file`);
  const target = new File(catalogDir, relativePath);
  target.parentDirectory.create({ intermediates: true, idempotent: true });
  await new File(asset.localUri).copy(target, { overwrite: true });
}

/** Writes the bundled catalog folder into the app's documents. Safe to run on every launch. */
export async function installBundledCatalog(): Promise<void> {
  catalogDir.create({ intermediates: true, idempotent: true });
  await Promise.all(Object.entries(catalogFiles).map(([path, moduleId]) => installFile(path, moduleId)));
  await new File(catalogDir, 'catalog.json').write(JSON.stringify(catalogDocument));
}

/**
 * The reader's fetch for file:// URLs (React Native's fetch does not read local files on
 * Android). It waits for `ready` so the first read never races the install.
 */
export function fileCatalogFetch(ready: Promise<void>): CatalogFetch {
  return async (url) => {
    await ready;
    const file = new File(url);
    if (!file.exists) return { ok: false, status: 404, json: async () => null };
    const text = await file.text();
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  };
}
