import { useEffect } from 'react';

/** Chrome's virtual keyboard API. Not in TypeScript's DOM library yet, and not in Safari. */
type VirtualKeyboard = EventTarget & { overlaysContent: boolean; readonly boundingRect: DOMRect };

/**
 * On Android the keyboard can lie over the page without resizing or moving anything, so the composer simply rises by its
 * height. The browser then leaves fields under the keyboard, so other fields are scrolled into view here.
 */
function followKeyboard(keyboard: VirtualKeyboard) {
  const root = document.documentElement;
  let settle = 0;
  const sync = () => {
    const height = Math.round(keyboard.boundingRect.height);
    root.style.setProperty('--keyboard', `${height}px`);
    root.style.setProperty('--keyboard-fixed', `${height}px`);
    root.toggleAttribute('data-keyboard', height > 0);
    reveal();
  };
  const reveal = () => {
    clearTimeout(settle);
    // Wait for the panel to finish shrinking.
    settle = window.setTimeout(() => {
      const field = document.activeElement;
      if (keyboard.boundingRect.height && field?.matches('input, textarea, select') && !field.closest('.composer')) field.scrollIntoView({ block: 'nearest' });
    }, 320);
  };
  keyboard.overlaysContent = true;
  sync();
  keyboard.addEventListener('geometrychange', sync);
  document.addEventListener('focusin', reveal);
  return () => {
    clearTimeout(settle);
    keyboard.overlaysContent = false;
    keyboard.removeEventListener('geometrychange', sync);
    document.removeEventListener('focusin', reveal);
    root.style.removeProperty('--keyboard');
    root.style.removeProperty('--keyboard-fixed');
    root.removeAttribute('data-keyboard');
  };
}

/**
 * Publishes the on-screen keyboard as CSS custom properties.
 *
 * The shell always fills the whole screen, so the background never resizes. When the
 * keyboard opens, iOS shrinks the visual viewport and may pan it. A Home Screen app can
 * also lose one status bar of layout height, which lets the page itself scroll by that
 * much without moving `offsetTop`. `pageTop` is the sum of both, so the shell follows that.
 * Do not add `scrollY` to `offsetTop`: in WebKit `scrollY` already includes the pan.
 *
 * `--viewport-offset` keeps the shell under the visible area and `--keyboard` lifts the
 * composer. The `-fixed` versions are for fixed layers, which are measured from the layout
 * viewport instead of the page.
 *
 * Never scroll the page while the keyboard is open. iOS reports the result late, so the
 * shell chases old positions and visibly jumps.
 */
export function useViewport() {
  useEffect(() => {
    const { virtualKeyboard } = navigator as Navigator & { virtualKeyboard?: VirtualKeyboard };
    if (virtualKeyboard) return followKeyboard(virtualKeyboard);
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    let settle: number[] = [];
    const sync = () => {
      if (!viewport || viewport.scale !== 1) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement?.matches('input, textarea, select, [contenteditable]');
        const shell = document.querySelector<HTMLElement>('.app-shell')?.offsetHeight ?? root.clientHeight;
        const covered = Math.max(0, shell - viewport.height);
        // A Home Screen app can launch one status bar short, so small differences are not a keyboard.
        const keyboard = covered > 110 && Boolean(field);
        // iOS reports the page's return late, so start back as soon as the field loses focus.
        root.style.setProperty('--viewport-offset', `${field ? Math.round(viewport.pageTop) : 0}px`);
        root.style.setProperty('--viewport-offset-fixed', `${keyboard ? Math.round(viewport.offsetTop) : 0}px`);
        root.style.setProperty('--keyboard-fixed', `${keyboard ? Math.max(0, Math.round(root.clientHeight - viewport.offsetTop - viewport.height)) : 0}px`);
        root.style.setProperty('--keyboard', `${keyboard ? Math.round(covered) : 0}px`);
        root.toggleAttribute('data-keyboard', keyboard);
      });
    };
    // iOS does not report every step of the keyboard animation, so measure again once it settles.
    const syncFocus = () => {
      sync();
      settle.forEach(clearTimeout);
      settle = [150, 450].map((delay) => window.setTimeout(sync, delay));
      // Only panels scroll. Once the keyboard has gone, undo any scroll iOS gave the page.
      settle.push(window.setTimeout(() => {
        if (window.scrollY && !root.hasAttribute('data-keyboard')) window.scrollTo(0, 0);
      }, 500));
    };
    sync();
    viewport?.addEventListener('resize', sync);
    viewport?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('focusin', syncFocus);
    document.addEventListener('focusout', syncFocus);
    return () => {
      cancelAnimationFrame(frame);
      settle.forEach(clearTimeout);
      viewport?.removeEventListener('resize', sync);
      viewport?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
      document.removeEventListener('focusin', syncFocus);
      document.removeEventListener('focusout', syncFocus);
      root.style.removeProperty('--viewport-offset');
      root.style.removeProperty('--viewport-offset-fixed');
      root.style.removeProperty('--keyboard');
      root.style.removeProperty('--keyboard-fixed');
      root.removeAttribute('data-keyboard');
    };
  }, []);
}
