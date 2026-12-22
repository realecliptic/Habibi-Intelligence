import { useEffect, useEffectEvent, useRef } from 'react';
import { motionReduced, readingDirection } from './context';

/**
 * Lets a surface follow the finger and close when it is dragged far or fast enough.
 * `left` suits the sidebar, which mirrors in right-to-left languages, and `down` suits bottom sheets. A sheet follows the finger from its
 * `[data-drag-handle]`, or from content that is already scrolled to its top, as native sheets do.
 */
export function useSwipeDismiss<T extends HTMLElement>(direction: 'left' | 'down', onDismiss: () => void, enabled: boolean) {
  const ref = useRef<T>(null);
  const dismiss = useEffectEvent(onDismiss);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const horizontal = direction === 'left';
    let start: { x: number; y: number; time: number } | undefined;
    let dragging = false;
    let scroller: Element | null = null;
    let distance = 0;
    const reset = () => { start = undefined; dragging = false; distance = 0; element.style.transition = ''; element.style.transform = ''; };
    const begin = (event: TouchEvent) => {
      const touch = event.touches[0];
      const target = event.target as Element;
      reset();
      // Leave the edge of the screen to the system's own gesture.
      if (event.touches.length !== 1 || (horizontal && touch.clientX <= 24)) return;
      scroller = horizontal || target.closest('[data-drag-handle]') ? null : target.closest('.sheet-content');
      if (!horizontal && !scroller && !target.closest('[data-drag-handle]')) return;
      if (scroller && scroller.scrollTop > 0) return;
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    };
    const move = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      const x = touch.clientX - start.x;
      const y = touch.clientY - start.y;
      if (!dragging) {
        // Claim a downward pull at the top at once. After the first movement the browser would start its own scroll.
        if (scroller && y > Math.abs(x) && event.cancelable) event.preventDefault();
        if (Math.max(Math.abs(x), Math.abs(y)) < 9) return;
        if (scroller && y <= 0) { start = undefined; return; }
        if (Math.abs(x) > Math.abs(y) !== horizontal) { start = undefined; return; }
        dragging = true;
        element.style.transition = 'none';
      }
      if (event.cancelable) event.preventDefault();
      distance = Math.max(0, horizontal ? -x * readingDirection() : y);
      element.style.transform = horizontal ? `translate3d(${-distance * readingDirection()}px, 0, 0)` : `translate3d(0, ${distance}px, 0)`;
    };
    const end = (event: TouchEvent) => {
      if (!start || !dragging) { start = undefined; return; }
      const speed = distance / Math.max(1, event.timeStamp - start.time);
      const close = distance > 90 || (distance > 24 && speed > .5);
      start = undefined;
      dragging = false;
      if (close) dismiss();
      element.style.transition = '';
      if (close && !horizontal && !motionReduced()) return; // The sheet animates away from where the finger left it.
      element.style.transform = '';
    };
    element.addEventListener('touchstart', begin, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', reset);
    return () => {
      element.removeEventListener('touchstart', begin);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', reset);
    };
  }, [direction, enabled]);
  return ref;
}
