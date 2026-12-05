import { generateKeyPairSync, sign } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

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
