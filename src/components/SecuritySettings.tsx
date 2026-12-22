import { KeyRound, LockKeyhole, ShieldCheck, Smartphone } from '../icons';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CrossAccountProtection } from '../risc-contract';
import { ACCOUNT_SECURITY } from '../google-contract';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';

const strengthLabels = {
  mfa: 'Multifactor authentication',
  hardware_key: 'Hardware security key',
  software_key: 'Software security key',
  phone: 'Phone verification',
  password: 'Password',
};

interface SecurityStatus {
  enabled: boolean;
  recoveryCodesRemaining: number;
  crossAccountProtection?: CrossAccountProtection;
  googleAuthentication?: {
    authenticatedAt: number | null;
    strength: keyof typeof strengthLabels | null;
  };
}

interface AuthenticatorSetup {
  secret: string;
  uri: string;
  recoveryCodes: string[];
}

const errors: Record<string, string> = {
  invalid_authenticator_code: 'That code did not work. Wait for the next authenticator code or check your recovery code.',
  rate_limited: 'Too many attempts. Wait a minute before trying again.',
  recent_google_sign_in_required: 'Sign in with Google again, then return here to set up your authenticator.',
  google_authentication_stale: 'Your Google sign-in is too old to set up an authenticator. Open Habibi Intelligence in a private browser window, sign in with Google there, and return to Security.',
  two_factor_setup_expired: 'This setup has expired. Start again to get a new setup key and recovery codes.',
  two_factor_already_enabled: 'Advanced Account Security is already enabled. Refresh your settings.',
  sign_in_required: 'Your session has ended. Sign in again to manage security.',
};

const PROTECTION_HELP = 'https://support.google.com/accounts/answer/112802';

function protectionStatus({ health, account }: CrossAccountProtection) {
  if (account === 'workspace') return ['Not available', 'Google doesn’t send these alerts for Google Workspace accounts. Your sign-in works as usual.'];
  if (health === 'not_connected') return ['Not active', 'This workspace isn’t connected to Google’s security alerts yet.'];
  if (health === 'unconfirmed') return ['Not confirmed', 'The connection to Google’s security alerts needs checking by the workspace administrator.'];
  if (account === 'unknown') return ['Not confirmed', 'We’ll check whether your Google Account is covered the next time you sign in with Google.'];
  return ['On', 'If Google detects a serious problem with your Google Account, it tells Habibi Intelligence. We can then sign you out on every device and pause sign-in until the account is safe. Your chats and files stay as they are.'];
}

function ProtectionRow({ protection }: { protection: CrossAccountProtection }) {
  const [status, explanation] = protectionStatus(protection);
  return <div className="setting-row protection-row">
    <LockKeyhole size={19} aria-hidden="true" />
    <div className="setting-row-copy">
      <strong>Cross-Account Protection</strong>
      <small className={status === 'On' ? 'protection-on' : undefined}>{status}</small>
      <small>{explanation}</small>
      {protection.passwordAdviceAt && <small>On {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(protection.passwordAdviceAt * 1000))},
        {' '}Google recommended changing your Google password. If you haven’t already, you can do that in your Google Account.</small>}
    </div>
    <a className="workspace-action" href={PROTECTION_HELP} target="_blank" rel="noreferrer">Learn more<span className="visually-hidden"> about Cross-Account Protection (opens in a new tab)</span></a>
  </div>;
}

function SetupQr({ uri }: { uri: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let current = true;
    void import('qrcode-generator').then(({ default: createQr }) => {
      if (!current || !canvas.current) return;
      const qr = createQr(0, 'M');
      qr.addData(uri);
      qr.make();
      const modules = qr.getModuleCount();
      const size = 4;
      const margin = 4;
      const output = canvas.current;
      output.width = output.height = (modules + margin * 2) * size;
      const context = output.getContext('2d');
      if (!context) return;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, output.width, output.height);
      context.fillStyle = '#000';
      for (let row = 0; row < modules; row += 1) {
        for (let col = 0; col < modules; col += 1) {
          if (qr.isDark(row, col)) context.fillRect((col + margin) * size, (row + margin) * size, size, size);
        }
      }
      setReady(true);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [uri]);
  return <canvas ref={canvas} className="authenticator-qr" role="img" aria-label="Authenticator setup QR code" hidden={!ready} />;
}

export function SecuritySettings() {
  const [security, setSecurity] = useState<SecurityStatus>();
  const [setup, setSetup] = useState<AuthenticatorSetup>();
  const [disabling, setDisabling] = useState(false);
  const [saved, setSaved] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void workspaceRequest<SecurityStatus>(ACCOUNT_SECURITY, 'GET', undefined, controller.signal).then((status) => {
      if (!controller.signal.aborted) setSecurity(status);
    }).catch(() => {
      if (!controller.signal.aborted) setError('security_unavailable');
    });
    return () => controller.abort();
  }, [refresh]);

  async function update(action: 'setup' | 'enable' | 'disable') {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const path = `${ACCOUNT_SECURITY}/${action}`;
      if (action === 'setup') {
        setSetup(await workspaceRequest<AuthenticatorSetup>(path, 'POST', {}));
        setSaved(false);
      } else {
        setSecurity(await workspaceRequest<SecurityStatus>(path, 'POST', { code }));
        setSetup(undefined);
        setDisabling(false);
        setFeedback(action === 'enable' ? 'Advanced Account Security is on. Other sessions were signed out.' : 'Advanced Account Security is off.');
      }
    } catch (failure) {
      const errorCode = failure instanceof WorkspaceRequestError ? failure.code : '';
      if (['two_factor_setup_expired', 'recent_google_sign_in_required', 'google_authentication_stale'].includes(errorCode)) {
        setSetup(undefined);
      }
      setError(errorCode || 'security_unavailable');
    } finally {
      setCode('');
      setBusy(false);
    }
  }

  function cancel() {
    setSetup(undefined);
    setDisabling(false);
    setCode('');
    setError('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) void update(disabling ? 'disable' : 'enable');
  }

  const google = security?.googleAuthentication;
  const googleTime = google?.authenticatedAt ? new Date(google.authenticatedAt * 1000) : null;

  return <>
    {security && <div className="setting-row">
      <KeyRound size={19} aria-hidden="true" />
      <div className="setting-row-copy">
        <strong>Google sign-in</strong>
        <small>Last Google authentication · {googleTime
          ? <time dateTime={googleTime.toISOString()}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(googleTime)}</time>
          : 'Unavailable for this session'}</small>
        <small>Authentication method · {google?.strength ? strengthLabels[google.strength] : 'Unavailable for this session'}</small>
      </div>
    </div>}
    {security ? <div className="setting-row">
      <ShieldCheck size={19} aria-hidden="true" />
      <div className="setting-row-copy">
        <strong>Advanced Account Security</strong>
        <small>{security.enabled ? `On · ${security.recoveryCodesRemaining} recovery codes remaining` : 'Off · Google sign-in only'}</small>
      </div>
      {!setup && !disabling && (security.enabled
        ? <button type="button" className="workspace-action" disabled={busy} onClick={() => { setFeedback(''); setDisabling(true); }}>Turn off</button>
        : <button type="button" className="workspace-action" disabled={busy} onClick={() => void update('setup')}>Set up authenticator</button>)}
    </div> : !error && <p className="account-status" role="status">Loading security settings…</p>}
    {security?.crossAccountProtection && !setup && !disabling && <ProtectionRow protection={security.crossAccountProtection} />}
    {feedback && <p className="account-status" role="status">{feedback}</p>}
    {error && <div className="account-status" role="alert">
      <p>{errors[error] ?? 'Security settings are temporarily unavailable. Try again.'}</p>
      {['recent_google_sign_in_required', 'sign_in_required'].includes(error) && <a className="workspace-action" href="/login">Sign in again</a>}
      {!security && error !== 'sign_in_required' && <button type="button" className="workspace-action" onClick={() => { setError(''); setRefresh(refresh + 1); }}>Retry</button>}
    </div>}
    {setup && <div className="authenticator-setup">
      <h3><Smartphone size={17} aria-hidden="true" /> Add Habibi Intelligence to your authenticator</h3>
      <p>Scan the QR code, or enter the setup key as a time-based account.</p>
      <SetupQr uri={setup.uri} />
      <p>Setup key <code className="authenticator-key">{setup.secret}</code></p>
      <h3>Recovery codes</h3>
      <p>Save these somewhere secure. Each code works once and can replace an authenticator code after Google sign-in.</p>
      <ul className="authenticator-recovery" aria-label="Recovery codes">
        {setup.recoveryCodes.map((value) => <li key={value}><code>{value}</code></li>)}
      </ul>
      <label className="authenticator-saved"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> I saved my recovery codes</label>
    </div>}
    {(setup || disabling) && <form className="authenticator-form" onSubmit={submit}>
      <label>{disabling ? 'Authenticator or recovery code' : 'Six-digit authenticator code'}
        <input type="text" value={code} onChange={(event) => setCode(event.target.value)} required maxLength={48}
          autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} inputMode={disabling ? 'text' : 'numeric'} />
      </label>
      <button type="submit" className="workspace-action" disabled={busy || !code.trim() || Boolean(setup && !saved)}>
        {disabling ? 'Confirm turn off' : 'Turn on advanced security'}
      </button>
      <button type="button" className="workspace-action" disabled={busy} onClick={cancel}>Cancel</button>
    </form>}
  </>;
}
