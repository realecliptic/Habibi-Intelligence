if ('serviceWorker' in navigator && window.isSecureContext) {
  // Let the browser activate updates once current app windows close. An update
  // never reloads a window or interrupts its active generations.
  navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(() => {});
}

{
  const standalone = window.matchMedia('(display-mode: standalone)');
  const screen = document.documentElement;
  const sync = () => {
    const ua = navigator.userAgent ?? '';
    const appleMobile = /\b(?:iPhone|iPad|iPod)\b/u.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && typeof navigator.standalone === 'boolean');
    const android = (/\bAndroid\b/u.test(ua) || navigator.userAgentData?.platform === 'Android') && navigator.maxTouchPoints > 0;
    const mobile = window.isSecureContext && (appleMobile || android) &&
      (standalone.matches || (appleMobile && navigator.standalone === true));
    screen.toggleAttribute('data-mobile-ui-v2', mobile);
    const page = document.body?.dataset.mobileV2Page;
    // Android paints its status bar in this colour. The workspace, which has no body yet, starts dark and then sets its own.
    if (mobile && (page || !document.body)) {
      const light = page && window.matchMedia('(prefers-color-scheme: light)').matches;
      for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = light ? '#ffffff' : '#000000';
    }
    const appLink = document.querySelector('[data-mobile-v2-only]');
    if (appLink) appLink.hidden = !mobile;
    if (mobile && page && !document.getElementById('mobile-ui-v2-page-css')) {
      const viewport = document.querySelector('meta[name="viewport"]');
      if (viewport && !viewport.content.includes('viewport-fit=')) viewport.content += ', viewport-fit=cover';
      const style = document.createElement('link');
      style.id = 'mobile-ui-v2-page-css';
      style.rel = 'stylesheet';
      style.href = '/pwa/mobile-ui-v2.css';
      document.head.append(style);
    }
    window.dispatchEvent(new Event('hi-mobile-ui-v2'));
  };
  sync();
  standalone.addEventListener?.('change', sync);
  window.addEventListener('pageshow', sync);
}

window.hiWorkspaceNext = function () {
  const next = new URLSearchParams(location.search).get('next') ?? '';
  const id = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
  const allowed = new RegExp('^/workspace\\?(?:settings=(?:security|whats-new|usage)|conversation=' + id + '(?:&owner=' + id + ')?)$');
  return allowed.test(next) ? next : '/workspace';
};

if (location.pathname === '/login') {
  fetch('/api/workspace/auth/session', { cache: 'no-store' }).then((response) => {
    if (response.status !== 401) return;
    localStorage.removeItem('hi-offline-vault-v1');
    localStorage.removeItem('hi-offline-owner-v1');
  }).catch(() => {});
}
