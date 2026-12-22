import { useEffect, useState, useSyncExternalStore } from 'react';

type Presentation = typeof import('./presentation');

// public/pwa/register.js owns this attribute. It keeps its original name because
// the signed-out pages, the offline copy and the service worker share it.
function isMobileStandalone() {
  return document.documentElement.hasAttribute('data-mobile-ui-v2');
}

function subscribe(change: () => void) {
  window.addEventListener('hi-mobile-ui-v2', change);
  return () => window.removeEventListener('hi-mobile-ui-v2', change);
}

/** Loads the installed app's presentation. `pending` covers the moment before its chunk arrives. */
export function useMobileUI(): { mobile?: Presentation; pending: boolean } {
  const enabled = useSyncExternalStore(subscribe, isMobileStandalone);
  const [presentation, setPresentation] = useState<Presentation>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled || presentation) return;
    let active = true;
    void import('./presentation').then((module) => {
      if (active) setPresentation(module);
    }).catch(() => { if (active) setFailed(true); /* Keep the browser layout usable if the chunk cannot load. */ });
    return () => { active = false; };
  }, [enabled, presentation]);
  return { mobile: enabled ? presentation : undefined, pending: enabled && !presentation && !failed };
}
