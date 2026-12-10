const form = document.querySelector('#two-factor-form');
const code = document.querySelector('#factor-code');
const label = document.querySelector('label[for="factor-code"]');
const status = document.querySelector('#factor-status');
const submit = form.querySelector('button[type="submit"]');
const method = document.querySelector('#factor-method');
let recovery = false;
submit.disabled = false;

method.addEventListener('click', () => {
  recovery = !recovery;
  code.value = '';
  code.inputMode = recovery ? 'text' : 'numeric';
  code.autocomplete = recovery ? 'off' : 'one-time-code';
  label.textContent = recovery ? 'Recovery code' : 'Authenticator code';
  method.textContent = recovery ? 'Use an authenticator code' : 'Use a recovery code';
  status.textContent = '';
  code.focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  method.disabled = true;
  status.textContent = 'Verifying…';
  try {
    const response = await fetch(form.action, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json', 'X-HI-CSRF': '1' },
      body: JSON.stringify({ code: code.value }),
    });
    if (response.status === 401) {
      window.location.replace('/login');
      return;
    }
    const result = await response.json();
    if (response.ok && result.signedIn) {
      code.value = '';
      window.location.replace(window.hiWorkspaceNext?.() ?? '/workspace');
      return;
    }
    status.textContent = {
      invalid_authenticator_code: recovery ? 'That recovery code is invalid or has already been used.'
        : 'That code did not work. Wait for the next authenticator code and try again.',
      rate_limited: 'Too many attempts. Wait a minute before trying again.',
      two_factor_not_enabled: 'Security settings changed. Restart Google sign-in.',
    }[result.error] ?? 'Verification is temporarily unavailable. Try again.';
  } catch {
    status.textContent = 'Verification is temporarily unavailable. Try again.';
  } finally {
    submit.disabled = false;
    method.disabled = false;
    code.select();
  }
});
