export const API_PATH = '/api/workspace';
export const BODY_LIMIT = 32 * 1024;
export const MESSAGE_LIMIT = 8000;
export const GENERATION_LEASE_AGE = 65_000;
export const GENERATION_CONTENT_TYPE = 'application/x-ndjson';
export const SAVE_PROVIDERS = ['Gemma', 'Gemini', 'ChatGPT'] as const;
export type SaveProvider = typeof SAVE_PROVIDERS[number];

export interface ConversationSummary {
  id: string;
  title: string;
  provider: SaveProvider;
  updatedAt: string;
}

export interface SavedMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  finishReason?: 'length' | null;
}

export interface SavedConversation extends ConversationSummary {
  messages: SavedMessage[];
}

export interface Preferences {
  theme: 'light' | 'dark' | 'system';
  responseMode: 'standard' | 'playful';
  provider: SaveProvider;
}

export interface WorkspaceAccount {
  role: 'member' | 'admin';
  preferences: Partial<Preferences>;
  conversations: ConversationSummary[];
  availableProviders?: SaveProvider[];
}

export interface UsageRow {
  provider: SaveProvider;
  daily: number;
  monthly: number;
  failuresThisMonth: number;
  tokensThisMonth: number;
  dailyLimit: number;
  monthlyLimit: number;
}

export type GenerationEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; message: SavedMessage }
  | { type: 'error'; code: string };
