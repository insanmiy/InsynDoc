import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ExportFormat } from './document-export';
import type { Theme } from './preferences';

export interface StartupInit {
  hasStartupDocument: boolean;
  capsLock: boolean;
  initialTitle: string;
  systemDark: boolean;
}

export function readStartupInit(): StartupInit | null {
  if (typeof window === 'undefined') return null;
  const value = (window as Window & { __INSYNDOC_INIT__?: unknown }).__INSYNDOC_INIT__;
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Partial<StartupInit>;
  if (
    typeof candidate.hasStartupDocument !== 'boolean'
    || typeof candidate.capsLock !== 'boolean'
    || typeof candidate.initialTitle !== 'string'
    || typeof candidate.systemDark !== 'boolean'
  ) return null;
  return {
    hasStartupDocument: candidate.hasStartupDocument,
    capsLock: candidate.capsLock,
    initialTitle: candidate.initialTitle,
    systemDark: candidate.systemDark
  };
}

export interface SavedFile {
  token: string;
  name: string;
}

export interface DocumentFile extends SavedFile {
  bytes: number[] | Uint8Array;
  importFormat?: string;
}

export interface SnapshotInfo {
  id: string;
  createdAt: number;
}

export interface SnapshotStatus {
  latestId: string | null;
  latestCreatedAt: number | null;
  fileModifiedAt: number | null;
}

export interface TemplateInfo {
  id: string;
  name: string;
  createdAt: number;
}

export interface DesktopBridge {
  download?(bytes: Uint8Array, format: ExportFormat, name: string): Promise<string | null>;
  downloadPdf?(name: string): Promise<string | null>;
  openStartup?(): Promise<DocumentFile | null>;
  open(): Promise<DocumentFile | null>;
  save(bytes: Uint8Array, token: string | null, saveAs: boolean, name?: string, activate?: boolean): Promise<SavedFile | null>;
  rename?(token: string, name: string): Promise<SavedFile>;
  close(): Promise<void>;
  openRecent?(token: string): Promise<DocumentFile>;
  remember?(token: string): Promise<void>;
}

export interface RecentDocument extends SavedFile {
  path: string;
  available: boolean;
}

const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;

// Binary Packets Contain A Little Endian Metadata Length, UTF8 JSON, Then File Bytes.
function documentPacket(buffer: ArrayBuffer): DocumentFile | null {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 4) throw new Error('Invalid document response.');
  const length = new DataView(buffer).getUint32(0, true);
  if (length > MAX_METADATA_BYTES || length > buffer.byteLength - 4) throw new Error('Invalid document metadata.');
  const bytes = new Uint8Array(buffer, 4 + length);
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('The document exceeds the 25 MB limit.');
  const metadata: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 4, length)));
  if (metadata === null && bytes.length === 0) return null;
  if (typeof metadata !== 'object' || metadata === null || !('token' in metadata) || typeof metadata.token !== 'string'
    || !('name' in metadata) || typeof metadata.name !== 'string') throw new Error('Invalid document metadata.');
  const file: DocumentFile = { token: metadata.token, name: metadata.name, bytes };
  if ('importFormat' in metadata && typeof metadata.importFormat === 'string') file.importFormat = metadata.importFormat;
  return file;
}

function savePacket(bytes: Uint8Array, token: string | null, saveAs: boolean, name?: string, activate = false): Uint8Array {
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('The document exceeds the 25 MB limit.');
  const metadata = new TextEncoder().encode(JSON.stringify({ token, saveAs, name, ...(activate ? { activate: true } : {}) }));
  if (metadata.length > MAX_METADATA_BYTES) throw new Error('Document metadata is too large.');
  const packet = new Uint8Array(4 + metadata.length + bytes.length);
  new DataView(packet.buffer).setUint32(0, metadata.length, true);
  packet.set(metadata, 4);
  packet.set(bytes, 4 + metadata.length);
  return packet;
}

export async function recentDocuments(): Promise<RecentDocument[]> {
  if (!isTauri()) return [];
  return (await invoke<RecentDocument[] | null>('recent_documents')) ?? [];
}

export async function clearRecentDocuments(): Promise<void> {
  if (isTauri()) await invoke('clear_recent_documents');
}

export async function exportPlainText(text: string, token: string | null): Promise<string | null> {
  if (!isTauri()) throw new Error('Open the desktop app to export plain text.');
  return invoke<string | null>('export_plain_text', { text, token });
}

function snapshotPacket(bytes: Uint8Array, token: string | null, name: string): Uint8Array {
  if (bytes.length > 100 * 1024 * 1024) throw new Error('The snapshot exceeds the 100 MB limit.');
  const metadata = new TextEncoder().encode(JSON.stringify({ token, name }));
  if (metadata.length > MAX_METADATA_BYTES) throw new Error('Snapshot metadata is too large.');
  const packet = new Uint8Array(4 + metadata.length + bytes.length);
  new DataView(packet.buffer).setUint32(0, metadata.length, true);
  packet.set(metadata, 4);
  packet.set(bytes, 4 + metadata.length);
  return packet;
}

export async function writeDocumentSnapshot(bytes: Uint8Array, token: string | null, name: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('write_document_snapshot', snapshotPacket(bytes, token, name));
}

export async function listDocumentSnapshots(token: string | null, name: string): Promise<SnapshotInfo[]> {
  if (!isTauri()) return [];
  return invoke<SnapshotInfo[]>('list_document_snapshots', { token, name });
}

export async function readDocumentSnapshot(token: string | null, name: string, id: string): Promise<Uint8Array> {
  if (!isTauri()) throw new Error('Open the desktop app to restore snapshots.');
  const buffer = await invoke<ArrayBuffer>('read_document_snapshot', { token, name, id });
  return new Uint8Array(buffer);
}

export async function documentSnapshotStatus(token: string | null, name: string): Promise<SnapshotStatus | null> {
  if (!isTauri()) return null;
  return invoke<SnapshotStatus>('document_snapshot_status', { token, name });
}

export async function listDocumentTemplates(): Promise<TemplateInfo[]> {
  if (!isTauri()) return [];
  return invoke<TemplateInfo[]>('list_document_templates');
}

export async function readDocumentTemplate(id: string): Promise<Uint8Array> {
  if (!isTauri()) throw new Error('Open the desktop app to use templates.');
  const buffer = await invoke<ArrayBuffer>('read_document_template', { id });
  return new Uint8Array(buffer);
}

export async function saveDocumentTemplate(bytes: Uint8Array, name: string): Promise<TemplateInfo> {
  if (!isTauri()) throw new Error('Open the desktop app to save templates.');
  return invoke<TemplateInfo>('save_document_template', snapshotPacket(bytes, null, name));
}

export async function deleteDocumentTemplate(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('delete_document_template', { id });
}

export interface TextStatistics {
  words: number;
  characters: number;
  charactersWithoutSpaces: number;
}

export async function countDocumentText(text: string): Promise<TextStatistics> {
  if (isTauri()) return invoke<TextStatistics>('document_statistics', { text });
  const words = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text);
  return {
    words: Array.from(words).filter((word) => word.isWordLike).length,
    characters: Array.from(text).length,
    charactersWithoutSpaces: Array.from(text).filter((character) => !/\s/u.test(character)).length
  };
}

export const desktop: DesktopBridge = {
  async download(bytes, format, name) {
    if (!isTauri()) throw new Error('Open the desktop app to download documents.');
    if (bytes.length > 100 * 1024 * 1024) throw new Error('The download exceeds the 100 MB limit.');
    const metadata = new TextEncoder().encode(JSON.stringify({ format, name }));
    if (metadata.length > MAX_METADATA_BYTES) throw new Error('Download metadata is too large.');
    const packet = new Uint8Array(4 + metadata.length + bytes.length);
    new DataView(packet.buffer).setUint32(0, metadata.length, true);
    packet.set(metadata, 4);
    packet.set(bytes, 4 + metadata.length);
    return invoke<string | null>('download_document', packet);
  },
  async downloadPdf(name) {
    if (!isTauri()) throw new Error('Open the desktop app to download documents.');
    return invoke<string | null>('download_pdf', { name });
  },
  async openStartup() {
    if (!isTauri()) return null;
    return documentPacket(await invoke<ArrayBuffer>('open_startup_document'));
  },
  async rename(token, name) { return invoke<SavedFile>('rename_document', { token, name }); },
  async openRecent(token) {
    const file = documentPacket(await invoke<ArrayBuffer>('open_recent_document', { token }));
    if (!file) throw new Error('The recent document is unavailable.');
    return file;
  },
  async remember(token) {
    if (isTauri()) await invoke('remember_document', { token });
    window.dispatchEvent(new Event('insyndoc:recent-changed'));
  },
  async open() {
    if (!isTauri()) throw new Error('Open the desktop app to use native file dialogs.');
    return documentPacket(await invoke<ArrayBuffer>('open_document'));
  },
  async save(bytes, token, saveAs, name, activate) {
    if (!isTauri()) throw new Error('Open the desktop app to save documents.');
    return invoke<SavedFile | null>('save_document', savePacket(bytes, token, saveAs, name, activate));
  },
  async close() {
    if (isTauri()) await getCurrentWindow().destroy();
  }
};

export async function watchClose(handler: () => void): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  return getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    handler();
  });
}

let titleInitialized = false;

export async function setWindowTitle(name: string, dirty: boolean): Promise<void> {
  const next = `${dirty ? '* ' : ''}${name} | InsynDoc`;
  document.title = next;
  const first = !titleInitialized;
  titleInitialized = true;
  if (first && readStartupInit()?.initialTitle === next) return;
  if (isTauri()) await getCurrentWindow().setTitle(next);
}

export async function setWindowTheme(theme: Theme): Promise<void> {
  if (isTauri()) await getCurrentWindow().setTheme(theme === 'system' ? null : theme);
}

export async function isCapsLockOn(): Promise<boolean | null> {
  if (!isTauri()) return null;
  try { return await invoke<boolean>('caps_lock_on'); }
  catch { return null; }
}

export async function chooseLinkBrowser(): Promise<string | null> {
  if (!isTauri()) throw new Error('Open the desktop app to choose a browser.');
  return invoke<string | null>('choose_link_browser');
}

export async function openExternalLink(url: string, browserPath: string | null): Promise<void> {
  await invoke('open_external_link', { url, browserPath });
}

export function isDesktopApp(): boolean {
  return isTauri();
}

export function isLinuxDesktopApp(): boolean {
  return isDesktopApp() && /\bLinux\b/.test(navigator.userAgent);
}

export async function openUninstaller(): Promise<void> {
  await invoke('open_uninstaller');
}

export function watchExternalLinks(browserPath: () => string | null, onError: (message: string) => void): () => void {
  if (!isTauri()) return () => undefined;
  const originalOpen = window.open;
  const open: typeof window.open = (url) => {
    if (url) void openExternalLink(String(url), browserPath()).catch((error: unknown) => {
      onError(error instanceof Error ? error.message : String(error));
    });
    return null;
  };
  window.open = open;
  return () => { if (window.open === open) window.open = originalOpen; };
}
