const textEncoder = new TextEncoder();

export function base64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function fromBase64Url(value: string) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')), (character) => character.charCodeAt(0));
}

function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function seal(secret: string, purpose: string, value: string) {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), textEncoder.encode(`${purpose}:${value}`));
  return `${value}.${base64Url(new Uint8Array(signature))}`;
}

export async function unseal(secret: string, purpose: string, token: string | undefined) {
  const split = token?.lastIndexOf('.') ?? -1;
  if (!token || split < 1 || token.length > 512) return undefined;
  const value = token.slice(0, split);
  const signature = token.slice(split + 1);
  if (!/^[A-Za-z0-9_-]{43}$/u.test(signature)) return undefined;

  try {
    const valid = await crypto.subtle.verify(
      'HMAC', await hmacKey(secret), fromBase64Url(signature), textEncoder.encode(`${purpose}:${value}`),
    );
    return valid ? value : undefined;
  } catch {
    return undefined;
  }
}

export function readCookie(request: Request, name: string) {
  const prefix = `${name}=`;
  return request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length);
}

export function sessionCookie(name: string, value: string, age: number, sameSite: 'Lax' | 'Strict') {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=${sameSite}`;
}

export function epochSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function isUnexpired(expiry: string | undefined) {
  return /^\d{10,12}$/u.test(expiry ?? '') && Number(expiry) > epochSeconds();
}
