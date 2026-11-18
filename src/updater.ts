import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { isDesktopApp, isLinuxDesktopApp } from './bridge';

export interface PendingUpdate {
  update: Update;
  version: string;
  notes: string | null;
}

export type UpdateCheckResult =
  | { status: 'available'; pending: PendingUpdate }
  | { status: 'current' | 'error' | 'unsupported'; pending: null };

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (!isDesktopApp() || isLinuxDesktopApp()) return { status: 'unsupported', pending: null };
  try {
    const update = await check();
    if (!update) return { status: 'current', pending: null };
    return { status: 'available', pending: { update, version: update.version, notes: update.body ?? null } };
  } catch {
    return { status: 'error', pending: null };
  }
}

export async function findUpdate(): Promise<PendingUpdate | null> {
  return (await checkForUpdates()).pending;
}

export async function installUpdate(pending: PendingUpdate, onProgress?: (downloaded: number, total: number | undefined) => void): Promise<void> {
  let downloaded = 0;
  let total: number | undefined;
  await pending.update.downloadAndInstall((event) => {
    if (event.event === 'Started') total = event.data.contentLength;
    if (event.event === 'Progress') downloaded += event.data.chunkLength;
    if (event.event === 'Finished') downloaded = total ?? downloaded;
    onProgress?.(downloaded, total);
  });
  await relaunch();
}
