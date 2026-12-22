import { useEffect } from 'react';

/**
 * Publishes the on-screen keyboard as CSS custom properties.
 *
 * The shell always fills the whole screen, so the background never resizes. When the
 * keyboard opens, iOS shrinks the visual viewport and may pan it. A Home Screen app can
 * also lose one status bar of layout height, which lets the page itself scroll by that
 * much without moving `offsetTop`. `--viewport-offset` keeps the shell under the visible
 * area, `--keyboard` lifts the composer, and `--keyboard-fixed` does the same for fixed
 * layers, which are measured from the layout viewport instead of the shell.
 */
export function useViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    let settle: number[] = [];
    const sync = () => {
      if (!viewport || viewport.scale !== 1) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Only panels scroll. Undo any scroll iOS gave the page to reveal a field.
        if (window.scrollY) window.scrollTo(0, 0);
        const field = document.activeElement?.matches('input, textarea, select, [contenteditable]');
        const shell = document.querySelector<HTMLElement>('.app-shell')?.offsetHeight ?? root.clientHeight;
        const covered = Math.max(0, shell - viewport.height);
        // A Home Screen app can launch one status bar short, so small differences are not a keyboard.
        const keyboard = covered > 110 && Boolean(field);
        root.style.setProperty('--viewport-offset', `${Math.round(window.scrollY + (keyboard ? viewport.offsetTop : 0))}px`);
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
      root.style.removeProperty('--keyboard');
      root.style.removeProperty('--keyboard-fixed');
      root.removeAttribute('data-keyboard');
    };
  }, []);
}
