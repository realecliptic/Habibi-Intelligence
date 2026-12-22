const panel = document.getElementById('google-login');
const button = document.getElementById('google-button');
const status = document.getElementById('google-status');
const retry = document.getElementById('google-retry');
let busy = false;
let popupWait;

async function post(path, body) {
  const response = await fetch('/api/workspace/auth/' + path, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'X-HI-CSRF': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function loadGoogle() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => reject(new Error('sdk_unavailable')), 10_000);
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => { clearTimeout(timeout); resolve(window.google?.accounts?.id); };
    script.onerror = () => { clearTimeout(timeout); reject(new Error('sdk_unavailable')); };
    document.head.append(script);
  });
}

const errors = {
  challenge_expired: 'This sign-in attempt expired. Restart sign-in and try again.',
  invalid_google_credential: 'Google sign-in could not be verified. Restart sign-in and try again.',
  google_account_restricted: 'Google has reported that this Google Account is disabled, so sign-in is paused to protect it. Recover the account with Google first. If you still can’t sign in, contact the workspace administrator.',
  google_sign_in_outdated: 'This sign-in was started before a security change to your Google Account. Restart sign-in and try again.',
  rate_limited: 'Too many attempts. Wait a minute before trying again.',
};

async function receive({ credential }) {
  if (busy) return;
  busy = true;
  clearTimeout(popupWait);
  panel.hidden = true;
  retry.hidden = true;
  status.textContent = 'Verifying your Google Account…';
  try {
    const result = await post('google', { credential });
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel('habibi-account-session');
      channel.postMessage('changed');
      channel.close();
    }
    const next = window.hiWorkspaceNext?.() ?? '/workspace';
    window.location.replace(result.twoFactorRequired ? '/two-factor?next=' + encodeURIComponent(next) : next);
  } catch (error) {
    if (error.message === 'access_denied') {
      window.location.replace('/access-denied');
      return;
    }
    status.textContent = errors[error.message] ?? 'Google sign-in is temporarily unavailable. Check your connection and try again.';
    retry.hidden = false;
  }
}

try {
  const [{ nonce }, google] = await Promise.all([post('challenge'), loadGoogle()]);
  if (!google) throw new Error('sdk_unavailable');
  google.initialize({
    client_id: panel.dataset.clientId,
    callback: receive,
    nonce,
    essential_claims: 'auth_time, amr',
    ux_mode: 'popup',
    auto_select: false,
    use_fedcm_for_button: true,
    button_auto_select: false,
  });
  google.disableAutoSelect();
  panel.hidden = false;
  google.renderButton(button, {
    type: 'standard',
    theme: 'outline_dark',
    size: 'large',
    shape: 'pill',
    text: 'signin_with',
    logo_alignment: 'left',
    // Google uses a non-personalized button below 200px, keeping the brand mark in the leading slot.
    width: 192,
    click_listener: () => {
      retry.hidden = true;
      status.textContent = 'Choose your account in the Google sign-in prompt.';
      clearTimeout(popupWait);
      popupWait = setTimeout(() => {
        status.textContent = 'If Google sign-in was closed or blocked, try the button again or restart sign-in.';
        retry.hidden = false;
      }, 12_000);
    },
  });
  status.textContent = '';
  setTimeout(() => {
    if (!busy) {
      status.textContent = 'This sign-in attempt has expired. Restart sign-in to continue.';
      button.hidden = true;
      retry.hidden = false;
    }
  }, 285_000);
} catch (error) {
  status.textContent = errors[error.message] ?? 'Google sign-in could not be loaded. Check your connection and try again.';
  retry.hidden = false;
}
