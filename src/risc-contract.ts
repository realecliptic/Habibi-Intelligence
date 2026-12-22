/** Google Cross-Account Protection (RISC). Shared by the Worker and the Pi. */
export const RISC_PATH = '/api/security/risc';
export const RISC_BACKEND_PATH = '/security/risc';
/** Google's tokens are around 1 KB. */
export const RISC_BODY_LIMIT = 16 * 1024;
export const SECURITY_EVENT_TOKEN = /^[\w-]+\.[\w-]+\.[\w-]+$/u;
/** Added to a 401 when a Google security event ended the session, so the sign-in page can explain why. */
export const GOOGLE_SECURITY_REASON = 'google_security';

const event = (family: 'risc' | 'oauth', name: string) => `https://schemas.openid.net/secevent/${family}/event-type/${name}`;
/** Every event type in Google's documentation, with the short name used in records and settings. */
export const RISC_EVENTS: Record<string, string> = {
  [event('risc', 'sessions-revoked')]: 'sessions-revoked',
  [event('oauth', 'tokens-revoked')]: 'tokens-revoked',
  [event('oauth', 'token-revoked')]: 'token-revoked',
  [event('risc', 'account-disabled')]: 'account-disabled',
  [event('risc', 'account-enabled')]: 'account-enabled',
  [event('risc', 'account-credential-change-required')]: 'credential-change-required',
  [event('risc', 'verification')]: 'verification',
};

/**
 * `active` needs an authentic test from Google that reached this server, and an authentic event recently enough to
 * trust. `unconfirmed` means a test once worked but nothing has arrived since.
 */
export type ProtectionHealth = 'not_connected' | 'active' | 'unconfirmed';

export interface CrossAccountProtection {
  health: ProtectionHealth;
  /** Google doesn't send events for Google Workspace accounts. `unknown` is settled at the next Google sign-in. */
  account: 'eligible' | 'workspace' | 'unknown';
  /** When Google last asked for this account's password to be changed, in seconds. */
  passwordAdviceAt?: number;
}

export interface ProtectionOverview {
  health: ProtectionHealth;
  lastTestAt: number | null;
  lastEventAt: number | null;
  events: { type: string; outcome: string; total: number }[];
  rejected: number;
  lastRejectedAt: number | null;
  lastRejection: string | null;
  restricted: number;
}
