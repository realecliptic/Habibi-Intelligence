export const WORKSPACE_PATH = '/workspace';
export const LOGOUT_PATH = '/__habibi/logout';
export const DISCORD_LOGIN_PATH = '/__habibi/discord';
export const PROFILE_PATH = '/__habibi/profile';

export interface DiscordProfile {
  displayName: string;
  username: string;
  avatarUrl: string;
}
