export const API_PATH = '/api/workspace';
export const BODY_LIMIT = 32 * 1024;
export const MESSAGE_LIMIT = 8000;
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_QUERY_LIMIT = 160;
export const GENERATION_LEASE_AGE = 65_000;
export const GENERATION_CONTENT_TYPE = 'application/x-ndjson';
export const PROVIDER_CHECK_PATH = '/admin/providers/check';
export const PROVIDER_CHECK_TIMEOUT = 15_000;
export const SAVE_PROVIDERS = ['Gemma', 'Gemini', 'ChatGPT'] as const;
export type SaveProvider = typeof SAVE_PROVIDERS[number];

export interface ConversationSummary {
  id: string;
  title: string;
  provider: SaveProvider;
  updatedAt: string;
}

export interface ConversationSearchHit extends ConversationSummary {
  messageId: string | null;
  excerpt: string | null;
}

export interface ConversationSearchResults {
  hits: ConversationSearchHit[];
  hasMore: boolean;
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

export interface WorkspaceProviderState {
  availableProviders?: SaveProvider[];
  pausedProviders?: SaveProvider[];
}

export interface WorkspaceAccount extends WorkspaceProviderState {
  profile: GoogleProfile;
  role: 'member' | 'admin';
  preferences: Partial<Preferences>;
  conversations: ConversationSummary[];
  conversationSearch?: true;
  regenerateReply?: true;
  adminDashboard?: true;
  twoFactorSupported?: true;
  providerConnectivity?: true;
  providerModelManagement?: true;
}

export type ProviderCheck = {
  provider: SaveProvider;
  model: string;
  checkedAt: string;
  elapsedMs: number;
  status: 'connected' | 'unreachable';
};

export interface AdminProviderSummary {
  provider: SaveProvider;
  state: 'available' | 'paused' | 'planned';
  models: { id: string; name: string }[] | null;
  selectedModel: string | null;
  requestsToday: number;
  requestsThisMonth: number;
  errorsThisMonth: number;
  tokensThisMonth: number | null;
  lastResult: { timestamp: string; status: 'success' | 'error' } | null;
}

export interface AdminOverview {
  checkedAt: string;
  accounts: { registered: number; approved: number; suspended: number };
  providers: AdminProviderSummary[];
}

export interface UsageRow {
  provider: SaveProvider;
  daily: number;
  monthly: number;
  failuresThisMonth: number;
  tokensThisMonth: number | null;
  dailyLimit: number;
  monthlyLimit: number;
}

export type GenerationEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; message: SavedMessage }
  | { type: 'error'; code: string };

export interface GoogleProfile {
  id: string;
  displayName: string;
  email: string;
  picture: string | null;
  createdAt: number;
  lastSignIn: number;
}

export interface AccountSession {
  id: string;
  createdAt: number;
  lastSeen: number;
  expiresAt: number;
  current: number;
}

export interface ModelUsage {
  provider: SaveProvider;
  model: string | null;
  requests: number;
  tokens: number | null;
  errors: number;
}

export interface AccountLimit {
  provider: SaveProvider;
  daily: number;
  monthly: number;
}

export interface ManagedAccount {
  email: string;
  displayName: string | null;
  lastSignIn: number | null;
  linked: boolean;
  role: WorkspaceAccount['role'];
  status: 'approved' | 'suspended';
  limits: AccountLimit[];
  usage: UsageRow[];
}
