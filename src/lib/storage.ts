import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ProjectData } from '../types/editor';

interface KinetixDB extends DBSchema {
  projects: {
    key: string;
    value: ProjectData;
  };
  mediaBlobs: {
    key: string;
    value: {
      id: string;
      blob: Blob;
      name: string;
      mimeType: string;
      savedAt: number;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<KinetixDB>> | null = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB<KinetixDB>('kinetix-cut-nle', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('mediaBlobs')) {
          db.createObjectStore('mediaBlobs', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Saves large media files to Origin Private File System (OPFS) when supported,
 * with transparent IndexedDB Blob fallback so large video files persist 100% locally.
 */
export async function saveMediaBinary(id: string, file: Blob, name: string): Promise<boolean> {
  let storedInOpfs = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('kinetix-media', { create: true });
      const fileHandle = await dir.getFileHandle(id, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(file);
      await writable.close();
      storedInOpfs = true;
    }
  } catch {
    storedInOpfs = false;
  }

  try {
    const db = await getDB();
    await db.put('mediaBlobs', {
      id,
      blob: file,
      name,
      mimeType: file.type || 'application/octet-stream',
      savedAt: Date.now(),
    });
  } catch {
    // Quota or private browsing fallback
  }

  return storedInOpfs;
}

export async function loadMediaBinary(id: string): Promise<Blob | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('kinetix-media', { create: false });
      const fileHandle = await dir.getFileHandle(id);
      const file = await fileHandle.getFile();
      if (file.size > 0) return file;
    }
  } catch {
    // Fall back to IndexedDB
  }

  try {
    const db = await getDB();
    const record = await db.get('mediaBlobs', id);
    return record?.blob ?? null;
  } catch {
    return null;
  }
}

export async function saveProjectToIndexedDB(project: ProjectData): Promise<void> {
  try {
    const db = await getDB();
    await db.put('projects', project);
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

export async function loadLatestProjectFromIndexedDB(): Promise<ProjectData | null> {
  try {
    const db = await getDB();
    const all = await db.getAll('projects');
    if (all.length === 0) return null;
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    return all[0];
  } catch {
    return null;
  }
}

export function downloadProjectJSON(project: ProjectData): void {
  const json = JSON.stringify(project, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'project'}.kinetix.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(content: string, filename: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
