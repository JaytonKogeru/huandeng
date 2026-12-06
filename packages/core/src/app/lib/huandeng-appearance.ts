import { useSyncExternalStore } from 'react';
import { desktopHost } from './huandeng-desktop';

export type InterfaceAppearance = 'glass' | 'classic';
const storageKey = 'huandeng:appearance';
const defaultAppearance: InterfaceAppearance = 'glass';
let current: InterfaceAppearance = defaultAppearance;
let changeVersion = 0;
let stopDesktop: (() => void) | undefined;
let stopStorage: (() => void) | undefined;
const listeners = new Set<() => void>();

function isAppearance(value: unknown): value is InterfaceAppearance {
  return value === 'glass' || value === 'classic';
}

function browserPreference(): InterfaceAppearance {
  try {
    const value = localStorage.getItem(storageKey);
    return isAppearance(value) ? value : defaultAppearance;
  } catch {
    return defaultAppearance;
  }
}

/** This attribute is independent of the root's Light/Dark class. Classic disables
 * only the optional optical stylesheet; it does not change structural app CSS. */
function applyAppearance(next: InterfaceAppearance) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.hdAppearance = next;
    for (const sheet of document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')) {
      if (
        sheet.id === 'hd-atelier-editor-style' ||
        new URL(sheet.href, document.baseURI).pathname.endsWith('/atelier-editor.css')
      )
        sheet.disabled = next === 'classic';
    }
  }
  if (current === next) return;
  current = next;
  for (const listener of listeners) listener();
}

export async function initializeInterfaceAppearance() {
  stopDesktop?.();
  stopStorage?.();
  const host = desktopHost();
  const initial = ++changeVersion;
  applyAppearance(browserPreference());
  if (!host?.getAppearance) {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) applyAppearance(browserPreference());
    };
    window.addEventListener('storage', onStorage);
    stopStorage = () => window.removeEventListener('storage', onStorage);
    return;
  }

  stopDesktop = host.onAppearanceChanged?.((next) => {
    if (!isAppearance(next)) return;
    ++changeVersion;
    applyAppearance(next);
  });
  try {
    const next = await host.getAppearance();
    if (initial === changeVersion && (next === null || isAppearance(next)))
      applyAppearance(next ?? defaultAppearance);
  } catch {
    // Use the local preference when Desktop is not ready rather than block startup.
  }
}

async function changeAppearance(next: InterfaceAppearance) {
  if (!isAppearance(next)) throw new Error('Invalid interface appearance.');
  const host = desktopHost();
  if (host?.setAppearance) {
    const initial = changeVersion;
    const saved = await host.setAppearance(next);
    if (!isAppearance(saved)) throw new Error('Invalid saved interface appearance.');
    if (initial === changeVersion) applyAppearance(saved);
  } else {
    localStorage.setItem(storageKey, next);
    applyAppearance(next);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const read = () => current;
const serverSnapshot = () => defaultAppearance;

export function useInterfaceAppearance() {
  return {
    appearance: useSyncExternalStore(subscribe, read, serverSnapshot),
    setAppearance: changeAppearance,
  };
}
