import { useSyncExternalStore } from 'react';

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const read = () => window.location.hash.replace(/^#\/?/, '');

/** Hash route split into segments, e.g. "#/t/texts/abc" -> ["t", "texts", "abc"]. */
export function useRoute(): string[] {
  const hash = useSyncExternalStore(subscribe, read);
  return hash.split('/').filter(Boolean);
}

export function navigate(path: string) {
  window.location.hash = path.startsWith('/') ? path : `/${path}`;
}
