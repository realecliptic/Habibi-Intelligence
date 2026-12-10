if ('serviceWorker' in navigator && window.isSecureContext) {
  // Let the browser activate updates once current app windows close. An update
  // never reloads a window or interrupts its active generations.
  navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(() => {});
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
