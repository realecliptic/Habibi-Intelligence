import { useEffect, useEffectEvent } from 'react';

/** Not in TypeScript's DOM library yet. */
type CloseWatcher = EventTarget & { destroy: () => void };
declare global { interface Window { CloseWatcher?: new () => CloseWatcher } }

/**
 * Android's Back button or gesture goes up one level in the installed app: `up` runs instead of leaving the app. With
 * nothing to go up to, Back leaves the app as usual. Dialogs opened with `showModal` already do this by themselves.
 *
 * `level` names what is open, and is undefined at the top. A close watcher only works once, so a new one is made for
 * each level. The browser may group watchers made without a tap in between, so keep one per place, not one per level.
 * iPhones have no Back button and use the swipe in useSwipeBack.ts.
 */
export function useBackButton(level: string | undefined, up: () => void) {
  const back = useEffectEvent(up);
  useEffect(() => {
    if (!level || !window.CloseWatcher || !document.documentElement.hasAttribute('data-mobile-ui-v2')) return;
    const watcher = new window.CloseWatcher();
    const close = () => back();
    watcher.addEventListener('close', close);
    return () => {
      watcher.removeEventListener('close', close);
      watcher.destroy();
    };
  }, [level]);
}
