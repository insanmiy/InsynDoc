import { ALL_DEFAULT_FONT_FAMILIES, PACKAGED_FAMILY_ALIASES, packagedFonts } from '@docx-editor.dev/fonts';
import { composeFontOrigins, deferFonts, defineFontResolver, type FontOrigin } from '@docx-editor.dev/core/editor';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { readPreferences } from './preferences';
import families from './document-font-families.json';

interface FontSource {
  request: { family: string; weight: number; style: 'normal' | 'italic' };
  id: string;
  bytes: Uint8Array;
  hash: string;
  faceIndex: number;
}

interface BundledFontManifestEntry {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  file: string;
  byteLength: number;
  hash: string;
}

const PACKAGED_SUPPORTED_FAMILIES = [...ALL_DEFAULT_FONT_FAMILIES, ...Object.keys(PACKAGED_FAMILY_ALIASES)];
const bundledFamilySet = new Set(families.map((family) => family.toLowerCase()));

function mergeFamilies(...lists: (readonly string[] | undefined)[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const family of list) {
      const key = family.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(family);
    }
  }
  return merged;
}

let manifestPromise: Promise<BundledFontManifestEntry[]> | null = null;

function bundledFontManifest(): Promise<BundledFontManifestEntry[]> {
  manifestPromise ??= fetch('/document-fonts/manifest.json')
    .then(async (response) => {
      if (!response.ok) return [];
      const data: unknown = await response.json();
      return Array.isArray(data) ? data as BundledFontManifestEntry[] : [];
    })
    .catch(() => []);
  return manifestPromise;
}

const bundledFontBytes = new Map<string, Promise<Uint8Array | null>>();

function readBundledFontBytes(file: string): Promise<Uint8Array | null> {
  let pending = bundledFontBytes.get(file);
  if (!pending) {
    pending = fetch(`/document-fonts/${file}`)
      .then(async (response) => (response.ok ? new Uint8Array(await response.arrayBuffer()) : null))
      .catch(() => null);
    bundledFontBytes.set(file, pending);
  }
  return pending;
}

let bundledResolver: ReturnType<typeof defineFontResolver> | null = null;

function bundledFontResolver(): ReturnType<typeof defineFontResolver> {
  bundledResolver ??= defineFontResolver(async (request) => {
    const wanted = new Set<string>();
    for (const family of [request.defaultFamily, ...request.families]) {
      const key = family.toLowerCase();
      if (bundledFamilySet.has(key)) wanted.add(key);
    }
    if (!wanted.size) return { supportedFamilies: families };
    const manifest = await bundledFontManifest();
    const resolved = new Set(
      (request.resolvedFaces ?? []).map((face) => `${face.family.toLowerCase()} ${face.weight} ${face.style}`)
    );
    const entries = manifest.filter((entry) => {
      const familyKey = entry.family.toLowerCase();
      if (!wanted.has(familyKey)) return false;
      return !resolved.has(`${familyKey} ${entry.weight} ${entry.style}`);
    });
    if (!entries.length) return { supportedFamilies: families };
    const loaded = await Promise.all(entries.map(async (entry): Promise<FontSource | null> => {
      const bytes = await readBundledFontBytes(entry.file);
      if (!bytes?.length) return null;
      return {
        request: { family: entry.family, weight: entry.weight, style: entry.style },
        id: `bundled:${entry.file}`,
        bytes,
        hash: entry.hash,
        faceIndex: 0
      };
    }));
    const sources = loaded.filter((source): source is FontSource => source !== null);
    return { supportedFamilies: families, sources };
  });
  return bundledResolver;
}

interface InstalledFontFace {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  path: string;
}

let catalogPromise: Promise<InstalledFontFace[]> | null = null;

function installedFontCatalog(): Promise<InstalledFontFace[]> {
  if (!isTauri()) return Promise.resolve([]);
  catalogPromise ??= invoke<InstalledFontFace[]>('installed_fonts').catch(() => []);
  return catalogPromise;
}

interface CachedFontData {
  bytes: Uint8Array;
  hash: string;
}

const fontData = new Map<string, Promise<CachedFontData | null>>();

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return `sha256:${Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function readFontData(path: string): Promise<CachedFontData | null> {
  let pending = fontData.get(path);
  if (!pending) {
    pending = invoke<ArrayBuffer>('read_font_file', { path })
      .then(async (buffer) => {
        const bytes = new Uint8Array(buffer);
        if (!bytes.length) return null;
        return { bytes, hash: await sha256(bytes) };
      })
      .catch(() => null);
    fontData.set(path, pending);
  }
  return pending;
}

const systemFonts = defineFontResolver(async (request) => {
  if (!readPreferences().localFonts) return undefined;
  const catalog = await installedFontCatalog();
  if (!catalog.length) return undefined;
  const supportedFamilies = [...new Set(catalog.map((entry) => entry.family))].slice(0, 400);
  const wanted = new Map<string, string>();
  for (const family of request.families) wanted.set(family.toLowerCase(), family);
  wanted.set(request.defaultFamily.toLowerCase(), request.defaultFamily);
  // Skip non-standard weights like Calibri Light (300) to avoid multi-megabyte reads at startup.
  const entries = catalog.filter((entry) => (entry.weight === 400 || entry.weight === 700) && wanted.has(entry.family.toLowerCase()));
  if (!entries.length) return { supportedFamilies };
  const seenFaces = new Set<string>();
  const selected: InstalledFontFace[] = [];
  for (const entry of entries) {
    const faceKey = `${entry.family.toLowerCase()} ${entry.weight} ${entry.style}`;
    if (seenFaces.has(faceKey)) continue;
    seenFaces.add(faceKey);
    selected.push(entry);
  }
  const loaded = await Promise.all(selected.map(async (entry): Promise<FontSource | null> => {
    const data = await readFontData(entry.path);
    if (!data) return null;
    return {
      request: { family: entry.family, weight: entry.weight, style: entry.style },
      id: `local:${entry.path}:${entry.weight}:${entry.style}`,
      bytes: data.bytes,
      hash: data.hash,
      faceIndex: 0
    };
  }));
  const sources = loaded.filter((source): source is FontSource => source !== null);
  return { supportedFamilies, sources };
});

let packagedResolver: ReturnType<typeof packagedFonts> | null = null;

function getPackagedFonts(): ReturnType<typeof packagedFonts> {
  packagedResolver ??= packagedFonts();
  return packagedResolver;
}

export const localFonts = deferFonts(defineFontResolver(async (request) => {
  const systemResult = await systemFonts(request);
  const satisfied = new Set<string>();
  for (const face of request.resolvedFaces ?? []) satisfied.add(face.family.toLowerCase());
  for (const source of systemResult?.sources ?? []) satisfied.add(source.request.family.toLowerCase());
  const requested = [...new Set([request.defaultFamily, ...request.families])];
  const missing = requested.filter((family) => !satisfied.has(family.toLowerCase()));
  if (!missing.length) {
    return {
      ...systemResult,
      supportedFamilies: mergeFamilies(systemResult?.supportedFamilies, PACKAGED_SUPPORTED_FAMILIES, families)
    };
  }
  const needsBundled = missing.some((family) => bundledFamilySet.has(family.toLowerCase()));
  const needsPackaged = missing.some((family) => !bundledFamilySet.has(family.toLowerCase()));
  const origins: FontOrigin[] = [];
  if (systemResult) origins.push(systemResult);
  if (needsPackaged) origins.push(getPackagedFonts());
  if (needsBundled) origins.push(bundledFontResolver());
  origins.push({ supportedFamilies: mergeFamilies(PACKAGED_SUPPORTED_FAMILIES, families) });
  return composeFontOrigins(origins, request);
}));
