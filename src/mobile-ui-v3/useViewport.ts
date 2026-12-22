import { useEffect } from 'react';

/**
 * Publishes the on-screen keyboard as CSS custom properties.
 *
 * The shell always fills the whole screen, so the background never resizes. When the
 * keyboard opens, iOS shrinks the visual viewport and may pan it. `--viewport-offset`
 * keeps the shell under the visible area and `--keyboard` lifts the composer.
 */
export function useViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    const sync = () => {
      if (!viewport || viewport.scale !== 1) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement?.matches('input, textarea, select, [contenteditable]');
        const shell = document.querySelector<HTMLElement>('.app-shell')?.offsetHeight ?? root.clientHeight;
        const covered = Math.max(0, shell - viewport.height);
        // A Home Screen app can launch one status bar short, so small differences are not a keyboard.
        const keyboard = covered > 110 && Boolean(field);
        root.style.setProperty('--viewport-offset', `${keyboard ? Math.round(viewport.offsetTop) : 0}px`);
        root.style.setProperty('--keyboard', `${keyboard ? Math.round(covered) : 0}px`);
        root.toggleAttribute('data-keyboard', keyboard);
      });
    };
    sync();
    viewport?.addEventListener('resize', sync);
    viewport?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', sync);
      viewport?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
      root.style.removeProperty('--viewport-offset');
      root.style.removeProperty('--keyboard');
      root.removeAttribute('data-keyboard');
    };
  }, []);
}
