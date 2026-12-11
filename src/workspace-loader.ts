import type { ComponentType } from 'react';
import type EditorWorkspace from './EditorWorkspace';

export type WorkspaceComponent = typeof EditorWorkspace;

let loadedWorkspace: WorkspaceComponent | null = null;
let loadError: unknown = null;
let workspacePromise: Promise<WorkspaceComponent> | null = null;

// Load EditorWorkspace without React.lazy so React 19's 300 ms Suspense fallback throttle never stalls mounting.
export function startWorkspaceLoad(): Promise<WorkspaceComponent> {
  if (loadedWorkspace) return Promise.resolve(loadedWorkspace);
  workspacePromise ??= import('./EditorWorkspace').then(
    (module) => {
      loadedWorkspace = module.default;
      return module.default;
    },
    (error: unknown) => {
      loadError = error;
      throw error;
    }
  );
  return workspacePromise;
}

export function getLoadedWorkspace(): WorkspaceComponent | null {
  return loadedWorkspace;
}

export function getWorkspaceLoadError(): unknown {
  return loadError;
}

export type WorkspaceComponentLike = ComponentType<Parameters<WorkspaceComponent>[0]>;
