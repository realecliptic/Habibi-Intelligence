import { useEffect, useEffectEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { motionReduced, readingDirection } from './context';

/** What moves with the finger. `finish` runs once the finger lifts and must leave no inline styles behind. */
type Surface = { width: number; move: (distance: number) => void; finish: (accepted: boolean) => void };

/** Controls and areas where a sideways movement already means something else. */
function usesSideways(target: Element, root: Element) {
  if (target.closest('input[type="range"], select, dialog, .floating-menu, .attachment-options, .message-menu-panel')) return true;
  if (target.closest('input, textarea, [contenteditable]') === document.activeElement && document.activeElement?.matches('input, textarea, [contenteditable]')) return true;
  if (!window.getSelection()?.isCollapsed) return true;
  for (let element: Element | null = target; element && element !== root; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return true;
  }
  return false;
}

/** Follows a rightward swipe that begins in the left part of `root`, or the mirror image in right-to-left languages. A swipe counts once it is long or quick enough. */
function trackSwipeRight(root: HTMLElement, begin: () => Surface | undefined) {
  let start: { x: number; y: number } | undefined;
  let surface: Surface | undefined;
  let last = { x: 0, time: 0, speed: 0 };
  const release = (accepted: boolean) => { const current = surface; start = undefined; surface = undefined; current?.finish(accepted); };
  const down = (event: TouchEvent) => {
    if (surface) release(false);
    start = undefined;
    const touch = event.touches[0];
    const target = event.target as Element;
    const { left, right, width } = root.getBoundingClientRect();
    const inset = readingDirection() > 0 ? touch.clientX - left : right - touch.clientX;
    if (event.touches.length !== 1 || inset > width * .4 || usesSideways(target, root)) return;
    // After visiting a page such as Help, iOS has its own edge swipe that would leave the workspace. Keep it here instead.
    if (touch.clientX <= 24 && window.history.length > 1 && event.cancelable && !target.closest('button, a, input, textarea, label, summary')) event.preventDefault();
    start = { x: touch.clientX, y: touch.clientY };
    last = { x: touch.clientX, time: event.timeStamp, speed: 0 };
  };
  const move = (event: TouchEvent) => {
    if (!start) return;
    if (event.touches.length !== 1) { release(false); return; }
    const touch = event.touches[0];
    const x = (touch.clientX - start.x) * readingDirection();
    if (!surface) {
      const y = Math.abs(touch.clientY - start.y);
      if (Math.max(Math.abs(x), y) < 9) return;
      // Anything steeper than a mostly level movement is a scroll. A cancelled press also means the browser took over.
      if (x < y * 1.4 || !event.cancelable) { start = undefined; return; }
      surface = begin();
      if (!surface) { start = undefined; return; }
    }
    if (event.cancelable) event.preventDefault();
    last = { x: touch.clientX, time: event.timeStamp, speed: (touch.clientX - last.x) * readingDirection() / Math.max(1, event.timeStamp - last.time) };
    surface.move(Math.max(0, x));
  };
  const up = (event: TouchEvent) => {
    if (!start || !surface) { start = undefined; return; }
    const distance = (last.x - start.x) * readingDirection();
    const speed = event.timeStamp - last.time > 80 ? 0 : last.speed;
    // Moving back at the end is a change of mind.
    release(speed > -.2 && (distance > surface.width * .35 || (distance > 36 && speed > .4)));
  };
  const cancel = () => release(false);
  root.addEventListener('touchstart', down, { passive: false });
  root.addEventListener('touchmove', move, { passive: false });
  root.addEventListener('touchend', up);
  root.addEventListener('touchcancel', cancel);
  return () => {
    cancel();
    root.removeEventListener('touchstart', down);
    root.removeEventListener('touchmove', move);
    root.removeEventListener('touchend', up);
    root.removeEventListener('touchcancel', cancel);
  };
}

/** A page that slides away to the right, then hands over to the level above it. */
function page(element: HTMLElement, back: () => void): Surface {
  const width = element.offsetWidth;
  const still = motionReduced();
  let distance = 0;
  const frame = (x: number) => ({ transform: `translate3d(${x * readingDirection()}px, 0, 0)`, opacity: String(1 - .5 * Math.min(1, x / width)) });
  return {
    width,
    move(next) { distance = next; if (!still) Object.assign(element.style, frame(distance)); },
    finish(accepted) {
      element.style.transform = '';
      element.style.opacity = '';
      if (still) { if (accepted) back(); return; }
      const slide = element.animate([frame(distance), accepted ? { ...frame(width), opacity: '0' } : frame(0)],
        { duration: accepted ? 150 : 220, easing: accepted ? 'ease-out' : 'cubic-bezier(.2, .9, .25, 1)', fill: accepted ? 'forwards' : 'none' });
      // Draw the new level before the old one's position is cleared, so the page left behind never flashes back.
      if (accepted) slide.onfinish = () => { flushSync(back); slide.cancel(); };
    },
  };
}

/** The sidebar, drawn out by the finger. Its own transitions take over from wherever the finger let go. */
function sidebar(open: () => void): Surface | undefined {
  const panel = document.querySelector<HTMLElement>('.mobile-ui .sidebar');
  const scrim = document.querySelector<HTMLElement>('.mobile-ui .scrim');
  if (!panel || !scrim) return;
  const width = panel.offsetWidth + 40;
  const still = motionReduced();
  return {
    width,
    move(distance) {
      if (still) return;
      const shown = Math.min(1, distance / width);
      Object.assign(panel.style, { transition: 'none', visibility: 'visible', transform: `translate3d(${(shown - 1) * width * readingDirection()}px, 0, 0)` });
      Object.assign(scrim.style, { transition: 'none', visibility: 'visible', opacity: String(shown) });
    },
    finish(accepted) {
      if (accepted) {
        // Lower the keyboard, which would otherwise cover the list.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        flushSync(open);
      }
      for (const element of [panel, scrim]) {
        element.style.transition = '';
        element.style.transform = '';
        element.style.opacity = '';
        element.style.visibility = '';
      }
    },
  };
}

/**
 * Swiping right goes up one level, whichever pages were open before: a settings page returns to the settings list, the
 * list returns to the chat, and a chat opens the sidebar.
 */
export function useSwipeBack(inside: RefObject<HTMLElement | null>, up: (() => void) | undefined, openSidebar: () => void) {
  const begin = useEffectEvent(() => {
    if (!up) return sidebar(openSidebar);
    const content = document.querySelector<HTMLElement>('.settings-layout');
    return content && !content.getAnimations().length ? page(content, up) : undefined;
  });
  useEffect(() => {
    const root = inside.current?.closest<HTMLElement>('.main-panel');
    return root ? trackSwipeRight(root, () => begin()) : undefined;
  }, [inside]);
}

/** Swiping right on a filtered chat list, such as Archived chats, returns to every chat. */
export function useSwipeToParent(list: RefObject<HTMLElement | null>, up: () => void, enabled: boolean) {
  const back = useEffectEvent(up);
  useEffect(() => {
    const element = list.current;
    return enabled && element ? trackSwipeRight(element, () => page(element, () => back())) : undefined;
  }, [list, enabled]);
}
