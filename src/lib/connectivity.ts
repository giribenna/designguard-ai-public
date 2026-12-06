import { useSyncExternalStore } from 'react';

// The standalone app never needs the internet. This only reports whether the device is online,
// so the UI can reassure people that everything keeps working offline.
let online = navigator.onLine;
const ls = new Set<() => void>();
const set = (v: boolean) => { online = v; ls.forEach((l) => l()); };
window.addEventListener('online', () => set(true));
window.addEventListener('offline', () => set(false));
export function useOnline() { return useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => online); }
