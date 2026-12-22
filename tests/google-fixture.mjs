import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { RISC_EVENTS } from '../src/risc-contract.ts';

export const clientId = '12345-local-fixture.apps.googleusercontent.com';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyId = 'habibi-signing-fixture';

export const certificates = {
  certs: { [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) },
  format: "PEM",
};

export function fixtureToken(email, nonce, claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const jwt = encode({ alg: 'RS256', kid: keyId }) + '.' + encode({
    iss: 'https://accounts.google.com',
    sub: 'fixture:' + email,
    email,
    email_verified: true,
    nonce,
    aud: clientId,
    iat: now,
    exp: now + 300,
    name: 'Test ' + email,
    picture: 'https://lh3.googleusercontent.com/fixture-photo',
    ...claims,
  });
  return jwt + '.' + sign('RSA-SHA256', Buffer.from(jwt), privateKey).toString('base64url');
}

export function stubCertificates(test) {
  test.mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync', async () => certificates);
}

/** Signing keys for mock security events, kept apart from the sign-in fixture key. */
export function eventSigner(kid = 'risc-fixture') {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return {
    jwk: { ...pair.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' },
    signToken(claims, header = {}) {
      const content = encode({ alg: 'RS256', kid, ...header }) + '.' + encode(claims);
      return content + '.' + sign('RSA-SHA256', Buffer.from(content), pair.privateKey).toString('base64url');
    },
  };
}

export const eventUri = (name) => Object.keys(RISC_EVENTS).find((uri) => RISC_EVENTS[uri] === name);

/** The claims of a Google security event, in the shape Google documents. */
export function eventClaims(name, email, { details = {}, ...claims } = {}) {
  return {
    iss: 'https://accounts.google.com/', aud: clientId, iat: Math.floor(Date.now() / 1000), jti: randomUUID(),
    events: { [eventUri(name)]: name === 'verification' ? { state: 'fixture' }
      : { subject: { subject_type: 'iss-sub', iss: 'https://accounts.google.com/', sub: 'fixture:' + email }, ...details } },
    ...claims,
  };
}

/** Stands in for Google's discovery document and signing keys. */
export const eventKeys = (keys) => async (url) => ({ maxAge: 3600, body: url.endsWith('/risc-configuration')
  ? { issuer: 'https://accounts.google.com', jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs' } : { keys: keys() } });
