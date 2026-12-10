import { useSyncExternalStore } from 'react';

/**
 * The window's width in CSS px, re-read on resize (iPad Split View, rotation, a Mac window
 * dragged narrower). The static export renders at a desktop width; the real width takes over
 * as soon as the client hydrates.
 */
const SERVER_WIDTH = 1440;

const subscribe = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

export function useWindowWidth(): number {
  return useSyncExternalStore(
    subscribe,
    () => window.innerWidth,
    () => SERVER_WIDTH,
  );
}
