import { useMemo, useSyncExternalStore } from 'react';
import { session } from '../api/client';

interface ReadingPosition {
  id: string;
  top: number;
}

export const readingKey = () => `caderno.reading:${session.server}:${session.local ? 'local' : session.owner}`;
const event = 'caderno:reading';

function read(key = readingKey()): string {
  try {
    return localStorage.getItem(key) ?? '[]';
  } catch {
    return '[]';
  }
}

function parse(value: string): ReadingPosition[] {
  try {
    const entries: unknown = JSON.parse(value);
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function subscribe(update: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === readingKey() || e.key === null) update(); };
  window.addEventListener(event, update);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(event, update);
    window.removeEventListener('storage', onStorage);
  };
}

export function useReadingHistory() {
  const value = useSyncExternalStore(subscribe, read);
  return useMemo(() => parse(value), [value]);
}

export const readingPosition = (id: string) => parse(read()).find((entry) => entry.id === id)?.top ?? 0;

export function rememberReading(key: string, id: string, top: number, opened = false) {
  const history = parse(read(key));
  const index = history.findIndex((entry) => entry.id === id);
  if (!opened && index >= 0) {
    history[index] = { id, top };
  } else {
    if (index >= 0) history.splice(index, 1);
    history.unshift({ id, top });
  }
  try {
    const value = JSON.stringify(history.slice(0, 20));
    if (read(key) !== value) {
      localStorage.setItem(key, value);
      window.dispatchEvent(new Event(event));
    }
  } catch {
    /* histórico opcional */
  }
}
