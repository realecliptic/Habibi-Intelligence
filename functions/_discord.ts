import { DISCORD_LOGIN_PATH } from '../src/access-routes';
import type { DiscordProfile } from '../src/access-routes';
import { base64Url, epochSeconds, isUnexpired, readCookie, seal, sessionCookie, unseal } from './_session';

export interface DiscordEnvironment {
  DISCORD_CLIENT_ID?: string;
  DISCORD_GUILD_ID?: string;
  DISCORD_ACCESS_ROLE_ID?: string;
  DISCORD_BOT_TOKEN?: string;
}

export { DISCORD_LOGIN_PATH };
export const DISCORD_CALLBACK_PATH = `${DISCORD_LOGIN_PATH}/callback`;
export const DISCORD_ACCESS_ROLE = 'Habibi Intelligence Access';
export const DISCORD_SESSION_COOKIE = '__Host-hi-discord-session';
export const DISCORD_STATE_COOKIE = '__Host-hi-discord-state';

const API = 'https://discord.com/api/v10';
const AVATAR_CDN = 'https://cdn.discordapp.com';
const TOKEN_ENDPOINT = 'https://discord.com/api/oauth2/token';
const STATE_AGE = 600;
const SESSION_AGE = 3600;
const snowflake = /^[1-9]\d{16,19}$/u;
const randomValue = /^[A-Za-z0-9_-]{43}$/u;

type Config = ReturnType<typeof discordConfig>;
type CallbackResult =
  | { status: 'ok'; cookie: string }
  | { status: 'failed' | 'role-required' }
  | { status: 'unavailable'; reference: string };

export function discordConfig(env: DiscordEnvironment) {
  const clientId = env.DISCORD_CLIENT_ID ?? '';
  const guildId = env.DISCORD_GUILD_ID ?? '';
  const roleId = env.DISCORD_ACCESS_ROLE_ID ?? '';
  const botToken = env.DISCORD_BOT_TOKEN;
  if (![clientId, guildId, roleId].every((id) => snowflake.test(id)) || roleId === guildId || !botToken) return undefined;

  return {
    clientId, guildId, roleId, botToken,
    sessionPurpose: `habibi-discord-v1:${clientId}:${guildId}:${roleId}`,
    statePurpose: `habibi-discord-state-v1:${clientId}:${guildId}:${roleId}`,
  };
}

function callbackUrl(url: URL) {
  return new URL(DISCORD_CALLBACK_PATH, url.origin).href;
}

export async function startDiscordLogin(url: URL, config: NonNullable<Config>, secret: string) {
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const token = await seal(secret, config.statePurpose, `${epochSeconds() + STATE_AGE}.${state}.${verifier}`);
  const authorize = new URL('https://discord.com/oauth2/authorize');
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: callbackUrl(url),
    scope: 'identify',
    state,
    code_challenge: base64Url(new Uint8Array(challenge)),
    code_challenge_method: 'S256',
  }).toString();

  return { location: authorize.href, cookie: sessionCookie(DISCORD_STATE_COOKIE, token, STATE_AGE, 'Lax') };
}

function discordFetch(url: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('User-Agent', 'DiscordBot (https://intelligence.habibiland.org, 1.0)');
  // Keep credentials on the configured Discord endpoint, including on older Workers compatibility dates.
  return fetch(url, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(5000) });
}

// Log the failing step and HTTP status only. Discord responses can contain credentials.
function unavailable(step: string, httpStatus?: number): CallbackResult {
  const reference = httpStatus && httpStatus >= 300 ? `${step}-${httpStatus}` : step;
  console.warn(JSON.stringify({ event: 'discord_sign_in_unavailable', reference }));
  return { status: 'unavailable', reference };
}

export async function finishDiscordLogin(request: Request, url: URL, config: NonNullable<Config>, secret: string): Promise<CallbackResult> {
  const stateData = await unseal(secret, config.statePurpose, readCookie(request, DISCORD_STATE_COOKIE));
  const [expiresAt, state, verifier] = stateData?.split('.') ?? [];
  const code = url.searchParams.get('code');
  const issuer = url.searchParams.get('iss');
  if (
    !isUnexpired(expiresAt) || !randomValue.test(state ?? '') || !randomValue.test(verifier ?? '') ||
    state !== url.searchParams.get('state') || !code || code.length > 256 ||
    url.searchParams.has('error') || (issuer && issuer !== 'https://discord.com')
  ) return { status: 'failed' };

  let step = 'D1';
  try {
    const exchange = await discordFetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: config.clientId,
        redirect_uri: callbackUrl(url),
        code,
        code_verifier: verifier,
      }),
    });
    if (!exchange.ok) return unavailable(step, exchange.status);
    const { access_token: token } = await exchange.json() as { access_token?: unknown };
    if (typeof token !== 'string' || !token) return unavailable(step);

    step = 'D2';
    const account = await discordFetch(API + '/users/@me', { headers: { Authorization: `Bearer ${token}` } });
    if (!account.ok) return unavailable(step, account.status);
    const { id } = await account.json() as { id?: unknown };
    if (typeof id !== 'string' || !snowflake.test(id)) return unavailable(step);

    step = 'D3';
    const guild = `${API}/guilds/${config.guildId}`;
    const headers = { Authorization: `Bot ${config.botToken}` };
    const [member, role] = await Promise.all([
      discordFetch(`${guild}/members/${id}`, { headers }),
      discordFetch(`${guild}/roles/${config.roleId}`, { headers }),
    ]);
    if (!role.ok) return unavailable(step, role.status);
    const roleData = await role.json() as { id?: unknown; name?: unknown };
    if (roleData.id !== config.roleId || roleData.name !== DISCORD_ACCESS_ROLE) return unavailable(step);

    step = 'D4';
    if (member.status === 404) return { status: 'role-required' };
    if (!member.ok) return unavailable(step, member.status);
    const membership = await member.json() as { roles?: unknown; pending?: unknown };
    if (!Array.isArray(membership.roles)) return unavailable(step);
    if (membership.pending || !membership.roles.includes(config.roleId)) return { status: 'role-required' };

    step = 'D5';
    const session = await seal(secret, config.sessionPurpose, `${epochSeconds() + SESSION_AGE}.${id}`);
    return { status: 'ok', cookie: sessionCookie(DISCORD_SESSION_COOKIE, session, SESSION_AGE, 'Lax') };
  } catch {
    return unavailable(step);
  }
}

export async function readDiscordUser(request: Request, config: NonNullable<Config>, secret: string) {
  const session = await unseal(secret, config.sessionPurpose, readCookie(request, DISCORD_SESSION_COOKIE));
  const [expiresAt, userId] = session?.split('.') ?? [];
  return isUnexpired(expiresAt) && snowflake.test(userId ?? '') ? userId : undefined;
}

export async function getDiscordProfile(userId: string, config: NonNullable<Config>): Promise<DiscordProfile | null> {
  try {
    const response = await discordFetch(`${API}/users/${userId}`, {
      headers: { Authorization: `Bot ${config.botToken}` },
    });
    if (!response.ok) return null;
    const profile = await response.json() as {
      id?: unknown;
      username?: unknown;
      global_name?: unknown;
      avatar?: unknown;
      discriminator?: unknown;
    };
    if (profile.id !== userId || typeof profile.username !== 'string' || !profile.username.trim()) return null;

    const legacyTag = typeof profile.discriminator === 'string' && /^[0-9]{4}$/u.test(profile.discriminator) && profile.discriminator !== '0000'
      ? profile.discriminator : '';
    const defaultAvatar = legacyTag ? Number(legacyTag) % 5 : Number((BigInt(userId) >> 22n) % 6n);
    const avatarUrl = typeof profile.avatar === 'string' && /^(?:a_)?[a-f0-9]{32}$/u.test(profile.avatar)
      ? `${AVATAR_CDN}/avatars/${userId}/${profile.avatar}.webp?size=128`
      : `${AVATAR_CDN}/embed/avatars/${defaultAvatar}.png`;
    return {
      displayName: typeof profile.global_name === 'string' && profile.global_name.trim() ? profile.global_name : profile.username,
      username: legacyTag ? `${profile.username}#${legacyTag}` : profile.username,
      avatarUrl,
    };
  } catch {
    return null;
  }
}
