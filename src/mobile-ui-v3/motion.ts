import { useEffect, useState } from 'react';
import { motionReduced } from './context';

/**
 * Keeps a menu in the page while it shrinks back into its control. Opening again during that time simply reverses it,
 * because the movement is a CSS transition. The time matches `--menu-out` in motion.css.
 */
export function usePresence(open: boolean, duration = 170) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), motionReduced() ? 0 : duration);
    return () => window.clearTimeout(timer);
  }, [open, mounted, duration]);
  return { mounted: open || mounted, closing: mounted && !open };
}

/** Records where a finger lands on a glass control, so its highlight starts there. One listener, and nothing runs between touches. */
export function usePressLight() {
  useEffect(() => {
    const light = (event: PointerEvent) => {
      const control = event.target instanceof Element && event.target.closest<HTMLElement>('.glass-interactive');
      if (!control) return;
      const { left, top } = control.getBoundingClientRect();
      control.style.setProperty('--press-x', `${Math.round(event.clientX - left)}px`);
      control.style.setProperty('--press-y', `${Math.round(event.clientY - top)}px`);
    };
    document.addEventListener('pointerdown', light, { passive: true });
    return () => document.removeEventListener('pointerdown', light);
  }, []);
}
