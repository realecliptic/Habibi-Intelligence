import { LockKeyhole } from '../icons';
import type { ProtectionOverview } from '../risc-contract';

const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const time = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return <time dateTime={date.toISOString()}>{formatTime.format(date)}</time>;
};

const health = {
  not_connected: 'Not connected. Google hasn’t sent a test event to this server yet.',
  active: 'Connected. Google’s events are reaching this server.',
  unconfirmed: 'Needs checking. Nothing has arrived from Google for 90 days. Send a new test event from the setup script.',
};
const types: Record<string, string> = {
  'sessions-revoked': 'Sessions revoked', 'tokens-revoked': 'App access removed', 'token-revoked': 'Single token revoked',
  'account-disabled': 'Google Account disabled', 'account-enabled': 'Google Account enabled',
  'credential-change-required': 'Password change advised', verification: 'Test event', unsupported: 'Unsupported event',
};
const outcomes: Record<string, string> = {
  sessions_ended: 'Signed out everywhere', sessions_ended_and_restricted: 'Signed out everywhere, sign-in paused',
  sign_in_restricted: 'Sign-in paused', sign_in_restored: 'Sign-in allowed again', marked_for_review: 'Marked for review',
  user_advised: 'Member advised', test_received: 'Received', no_stored_token: 'Nothing to do, no Google tokens are stored',
  unknown_account: 'No matching account', superseded: 'Overtaken by a newer event', too_old: 'Too old to act on', ignored: 'Ignored',
};

/** Totals only. Events are never listed against a member here. */
export function ProtectionAdmin({ overview }: { overview: ProtectionOverview }) {
  return <section className="admin-analytics" aria-labelledby="protection-admin-title">
    <h3 id="protection-admin-title"><LockKeyhole size={18} aria-hidden="true" /> Cross-Account Protection</h3>
    <p role="status">{health[overview.health]}</p>
    <dl className="admin-provider-metrics">
      <div><dt>Last test event</dt><dd>{overview.lastTestAt ? time(overview.lastTestAt) : 'None yet'}</dd></div>
      <div><dt>Last event of any kind</dt><dd>{overview.lastEventAt ? time(overview.lastEventAt) : 'None yet'}</dd></div>
      <div><dt>Sign-ins paused by Google</dt><dd>{overview.restricted}</dd></div>
      <div><dt>Rejected requests</dt><dd>{overview.rejected}</dd></div>
    </dl>
    {overview.lastRejectedAt && <p>Last rejected {time(overview.lastRejectedAt)} · <code>{overview.lastRejection}</code>. Anyone can send junk to a public address, so a few of these are normal.</p>}
    {overview.events.length > 0 && <div className="settings-table-wrap"><table className="settings-table">
      <caption className="visually-hidden">Google security events in the last 30 days</caption>
      <thead><tr><th scope="col">Last 30 days</th><th scope="col">What happened</th><th scope="col">Total</th></tr></thead>
      <tbody>{overview.events.map(({ type, outcome, total }) => <tr key={type + outcome}>
        <td>{types[type] ?? type}</td><td>{outcomes[outcome] ?? outcome}</td><td>{total}</td></tr>)}</tbody>
    </table></div>}
  </section>;
}
