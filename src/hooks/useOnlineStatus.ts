import { useState, useSyncExternalStore } from 'react';

function subscribe(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getSnapshot() {
  return navigator.onLine;
}

function getServerSnapshot() {
  return true;
}

export function useOnlineStatus() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export type SyncState = 'local' | 'syncing' | 'synced' | 'error';

/**
 * For the local-only MVP, data is always saved locally.
 * When the user is online, we show "Saved locally" (no cloud configured).
 * This hook is designed so Dexie Cloud sync state can be plugged in later.
 */
export function useSyncStatus() {
  const online = useOnlineStatus();
  // MVP: no cloud sync configured. Everything is local-first.
  const [syncState] = useState<SyncState>('local');
  return { online, syncState };
}
