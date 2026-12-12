import { useEffect, useState, useSyncExternalStore } from 'react';

function isMobileStandalone() {
  return document.documentElement.hasAttribute('data-mobile-ui-v2');
}

function subscribe(change: () => void) {
  window.addEventListener('hi-mobile-ui-v2', change);
  return () => window.removeEventListener('hi-mobile-ui-v2', change);
}

export function useMobileUIV2() {
  const enabled = useSyncExternalStore(subscribe, isMobileStandalone);
  const [presentation, setPresentation] = useState<typeof import('./presentation')>();
  useEffect(() => {
    if (!enabled || presentation) return;
    let active = true;
    void import('./presentation').then((module) => {
      if (active) setPresentation(module);
    }).catch(() => { /* Keep the existing app usable if the chunk cannot load. */ });
    return () => { active = false; };
  }, [enabled, presentation]);
  return enabled ? presentation : undefined;
}
