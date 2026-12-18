/**
 * Carpeta de exportación recordada (File System Access API).
 *
 * - Guarda un FileSystemDirectoryHandle en IndexedDB para reutilizarlo entre
 *   sesiones sin volver a abrir el selector.
 * - Consulta y solicita permisos de escritura de forma explícita.
 * - Si el navegador no soporta la API (Android Chrome/WebView, Firefox o
 *   Safari), las funciones informan `supported: false` y el editor mantiene la
 *   descarga habitual.
 */

const DB_NAME = 'cinnamon-export-folder';
const DB_VERSION = 1;
const STORE = 'handles';
const KEY = 'last-folder';

type PermissionStateLike = 'granted' | 'denied' | 'prompt';

type DirectoryHandleLike = FileSystemDirectoryHandle & {
  name: string;
  queryPermission?(descriptor?: { mode: 'read' | 'readwrite' }): Promise<PermissionStateLike>;
  requestPermission?(descriptor?: { mode: 'read' | 'readwrite' }): Promise<PermissionStateLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandle>;
};

let memoryHandle: DirectoryHandleLike | null = null;

function getPicker(): (() => Promise<DirectoryHandleLike>) | null {
  const picker = (window as unknown as { showDirectoryPicker?: () => Promise<DirectoryHandleLike> }).showDirectoryPicker;
  return typeof picker === 'function' ? picker.bind(window) : null;
}

export function folderExportSupported(): boolean {
  return typeof window !== 'undefined' && Boolean(getPicker()) && typeof indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function readStoredHandle(): Promise<DirectoryHandleLike | null> {
  const database = await openDatabase();
  if (!database) return memoryHandle;
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as DirectoryHandleLike) || memoryHandle);
      request.onerror = () => resolve(memoryHandle);
      transaction.oncomplete = () => database.close();
    } catch {
      resolve(memoryHandle);
    }
  });
}

async function storeHandle(handle: DirectoryHandleLike | null): Promise<void> {
  memoryHandle = handle;
  const database = await openDatabase();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      if (handle) store.put(handle, KEY);
      else store.delete(KEY);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); resolve(); };
    } catch {
      resolve();
    }
  });
}

/** Devuelve la carpeta recordada sin pedir permisos ni mostrar diálogos. */
export async function getRememberedFolder(): Promise<DirectoryHandleLike | null> {
  if (!folderExportSupported()) return null;
  const handle = await readStoredHandle();
  if (!handle) return null;
  const state = await queryFolderPermission(handle);
  memoryHandle = handle;
  return state === 'denied' ? null : handle;
}

export async function queryFolderPermission(handle: DirectoryHandleLike): Promise<PermissionStateLike> {
  if (typeof handle.queryPermission !== 'function') return 'prompt';
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'prompt';
  }
}

/**
 * Pide permiso de escritura. Debe llamarse desde un gesto del usuario: los
 * navegadores rechazan `requestPermission()` fuera de una interacción.
 */
export async function requestFolderPermission(handle: DirectoryHandleLike): Promise<PermissionStateLike> {
  const current = await queryFolderPermission(handle);
  if (current === 'granted' || current === 'denied') return current;
  if (typeof handle.requestPermission !== 'function') return 'prompt';
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

/** Abre el selector nativo y recuerda la carpeta elegida. */
export async function chooseExportFolder(): Promise<DirectoryHandleLike | null> {
  const picker = getPicker();
  if (!picker) return null;
  try {
    const handle = await picker();
    await storeHandle(handle);
    return handle;
  } catch (error) {
    if ((error as DOMException)?.name === 'AbortError') return null;
    throw error;
  }
}

/** Usa la carpeta elegida sin volver a preguntar si sigue disponible. */
export async function reuseExportFolder(): Promise<DirectoryHandleLike | null> {
  const handle = await readStoredHandle();
  if (!handle) return null;
  const state = await queryFolderPermission(handle);
  if (state === 'denied') {
    await storeHandle(null);
    return null;
  }
  return handle;
}

export async function forgetExportFolder(): Promise<void> {
  await storeHandle(null);
}

export async function writeFileToFolder(
  handle: DirectoryHandleLike,
  name: string,
  data: Blob | ArrayBuffer | Uint8Array,
): Promise<void> {
  const fileHandle = await handle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  const payload = data instanceof Blob
    ? data
    : new Blob([data instanceof Uint8Array ? data.slice().buffer : data]);
  try {
    await writable.write(payload);
  } finally {
    await writable.close();
  }
}

export type { DirectoryHandleLike };
