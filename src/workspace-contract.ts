import type { ProtectionOverview } from './risc-contract';
import type { GeneratedImage, ImageAnalytics } from './flux-contract.ts';
import type { GeneratedFile } from './generated-file-contract.ts';
import type { ChatAttachment } from './attachment-contract.ts';
import type { CalendarReply } from './calendar-contract.ts';
import type { PlaceReply, PlacesSupport } from './location-contract.ts';
import type { WebSearchAnalytics } from './web-search-contract.ts';

export const API_PATH = '/api/workspace';
export const BODY_LIMIT = 32 * 1024;
export const MESSAGE_LIMIT = 8000;
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_QUERY_LIMIT = 160;
export const COMPARE_GENERATION_TIMEOUT = 120_000;
export const GENERATION_LEASE_AGE = COMPARE_GENERATION_TIMEOUT + 10_000;
export const GENERATION_CONTENT_TYPE = 'application/x-ndjson';
export const PROVIDER_CHECK_PATH = '/admin/providers/check';
export const PROVIDER_CHECK_TIMEOUT = 15_000;
export const ADMIN_ANALYTICS_DAYS = 28;
export const TEMPORARY_GENERATION_PATH = '/temporary/generate';
export const TEMPORARY_BODY_LIMIT = 80 * 1024;
export const CHAT_CONTEXT_MESSAGES = 16;
export const CUSTOM_INSTRUCTIONS_LIMIT = 1500;
export const MEMORY_NOTE_LIMIT = 200;
export const MEMORY_CAPACITY = 8;
export const MEMORY_PATH = '/memory';
export const RESPONSE_MODES = ['standard', 'playful', 'reasoning', 'compare'] as const;
export type ResponseMode = (typeof RESPONSE_MODES)[number];

export type MemoryNote = { id: string; text: string; createdAt: string };
export type MemoryState = { enabled: boolean; notes: MemoryNote[] };
export type ChatSummaryState = { summary: { text: string; createdAt: string } | null; stale: boolean };
export type ShareRole = 'owner' | 'editor' | 'viewer';
export type ShareMode = 'off' | 'restricted' | 'anyone';
export type SharedAuthor = { name: string; picture: string | null; role: 'owner' | 'editor' };
export type SharedTarget = { owner: string; id: string };
export type IncomingShare = SharedTarget & { title: string; provider: SaveProvider; role: 'editor' | 'viewer' };
export type SharedConversationState = {
  id: string; title: string; provider: SaveProvider; role: ShareRole; generating: boolean; keyAllowed: boolean; revision: string; uploadsSupported?: true; imageGeneration?: boolean;
  fileGeneration?: boolean;
  messages: (SavedMessage & { author?: SharedAuthor; mine?: boolean })[];
};
export type SharingState = {
  owner: { name: string; picture: string | null };
  provider: SaveProvider; mode: ShareMode; token: string | null; allowKey: boolean; shared: boolean;
  collaborators: {
    email: string; role: 'editor' | 'viewer'; requestLimit: number | null; requests: number;
    name: string | null; picture: string | null; status: 'approved' | 'suspended';
  }[];
};
export const FOLDER_COLORS = ['purple', 'blue', 'teal', 'rose', 'amber'] as const;
export const FOLDER_ICONS = ['folder', 'book', 'code', 'briefcase', 'star', 'heart'] as const;
export type ReplyFeedback = 'up' | 'down';

export interface ChatFolder {
  id: string;
  name: string;
  color: typeof FOLDER_COLORS[number];
  icon: typeof FOLDER_ICONS[number];
}

export interface ConversationOrganization {
  pinned?: boolean;
  archived?: boolean;
  folderId?: string | null;
}
export const KEY_PROVIDERS = ['Gemini', 'ChatGPT', 'Claude'] as const;
export const SAVE_PROVIDERS = ['Gemma', ...KEY_PROVIDERS] as const;
export type KeyProvider = typeof KEY_PROVIDERS[number];
export interface ProviderConnection {
  provider: KeyProvider;
  connected: boolean;
  model: string;
}
export type SaveProvider = typeof SAVE_PROVIDERS[number];
export const THEME_MODES = ['light', 'dark', 'system'] as const;
export const ACCENT_COLORS = ['purple', 'blue', 'teal', 'rose', 'amber'] as const;
export const WORKSPACE_LANGUAGES = [
  'en', 'pl', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'sv', 'da', 'nb', 'fi',
  'cs', 'sk', 'sl', 'hr', 'sr', 'bg', 'uk', 'ru', 'el', 'hu', 'ro', 'lt',
  'lv', 'et', 'sq', 'ca', 'cy', 'ga', 'tr', 'ar', 'he', 'fa', 'ur', 'hi',
  'bn', 'pa', 'ta', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'vi', 'th', 'id', 'sw', 'fil',
  'af',
] as const;
export const CHAT_TEXT_SIZES = ['standard', 'large'] as const;
export type WorkspaceLanguageCode = typeof WORKSPACE_LANGUAGES[number];
/** Native name for the picker, English name for model prompts, and the locale for dates and speech. */
export const LANGUAGE_DETAILS: Readonly<Record<WorkspaceLanguageCode, { name: string; english: string; locale: string }>> = {
  en: { name: 'English', english: 'English', locale: 'en-GB' },
  pl: { name: 'Polski', english: 'Polish', locale: 'pl-PL' },
  de: { name: 'Deutsch', english: 'German', locale: 'de-DE' },
  fr: { name: 'Français', english: 'French', locale: 'fr-FR' },
  es: { name: 'Español', english: 'Spanish', locale: 'es-ES' },
  it: { name: 'Italiano', english: 'Italian', locale: 'it-IT' },
  pt: { name: 'Português', english: 'Portuguese', locale: 'pt-PT' },
  nl: { name: 'Nederlands', english: 'Dutch', locale: 'nl-NL' },
  sv: { name: 'Svenska', english: 'Swedish', locale: 'sv-SE' },
  da: { name: 'Dansk', english: 'Danish', locale: 'da-DK' },
  nb: { name: 'Norsk bokmål', english: 'Norwegian', locale: 'nb-NO' },
  fi: { name: 'Suomi', english: 'Finnish', locale: 'fi-FI' },
  cs: { name: 'Čeština', english: 'Czech', locale: 'cs-CZ' },
  sk: { name: 'Slovenčina', english: 'Slovak', locale: 'sk-SK' },
  sl: { name: 'Slovenščina', english: 'Slovenian', locale: 'sl-SI' },
  hr: { name: 'Hrvatski', english: 'Croatian', locale: 'hr-HR' },
  sr: { name: 'Српски', english: 'Serbian', locale: 'sr-RS' },
  bg: { name: 'Български', english: 'Bulgarian', locale: 'bg-BG' },
  uk: { name: 'Українська', english: 'Ukrainian', locale: 'uk-UA' },
  ru: { name: 'Русский', english: 'Russian', locale: 'ru-RU' },
  el: { name: 'Ελληνικά', english: 'Greek', locale: 'el-GR' },
  hu: { name: 'Magyar', english: 'Hungarian', locale: 'hu-HU' },
  ro: { name: 'Română', english: 'Romanian', locale: 'ro-RO' },
  lt: { name: 'Lietuvių', english: 'Lithuanian', locale: 'lt-LT' },
  lv: { name: 'Latviešu', english: 'Latvian', locale: 'lv-LV' },
  et: { name: 'Eesti', english: 'Estonian', locale: 'et-EE' },
  sq: { name: 'Shqip', english: 'Albanian', locale: 'sq-AL' },
  ca: { name: 'Català', english: 'Catalan', locale: 'ca-ES' },
  cy: { name: 'Cymraeg', english: 'Welsh', locale: 'cy-GB' },
  ga: { name: 'Gaeilge', english: 'Irish', locale: 'ga-IE' },
  tr: { name: 'Türkçe', english: 'Turkish', locale: 'tr-TR' },
  ar: { name: 'العربية', english: 'Arabic', locale: 'ar-EG' },
  he: { name: 'עברית', english: 'Hebrew', locale: 'he-IL' },
  fa: { name: 'فارسی', english: 'Persian', locale: 'fa-IR' },
  ur: { name: 'اردو', english: 'Urdu', locale: 'ur-PK' },
  hi: { name: 'हिन्दी', english: 'Hindi', locale: 'hi-IN' },
  bn: { name: 'বাংলা', english: 'Bengali', locale: 'bn-BD' },
  pa: { name: 'ਪੰਜਾਬੀ', english: 'Punjabi', locale: 'pa-IN' },
  ta: { name: 'தமிழ்', english: 'Tamil', locale: 'ta-IN' },
  'zh-Hans': { name: '简体中文', english: 'Simplified Chinese', locale: 'zh-CN' },
  'zh-Hant': { name: '繁體中文', english: 'Traditional Chinese', locale: 'zh-TW' },
  ja: { name: '日本語', english: 'Japanese', locale: 'ja-JP' },
  ko: { name: '한국어', english: 'Korean', locale: 'ko-KR' },
  vi: { name: 'Tiếng Việt', english: 'Vietnamese', locale: 'vi-VN' },
  th: { name: 'ไทย', english: 'Thai', locale: 'th-TH' },
  id: { name: 'Bahasa Indonesia', english: 'Indonesian', locale: 'id-ID' },
  sw: { name: 'Kiswahili', english: 'Swahili', locale: 'sw-KE' },
  fil: { name: 'Filipino', english: 'Filipino', locale: 'fil-PH' },
  af: { name: 'Afrikaans', english: 'Afrikaans', locale: 'af-ZA' },
};

export const RTL_LANGUAGES: ReadonlySet<string> = new Set(['ar', 'fa', 'he', 'ur']);

export interface AppearancePreferences {
  theme: typeof THEME_MODES[number];
  accentColor: typeof ACCENT_COLORS[number];
  language: WorkspaceLanguageCode;
  chatTextSize: typeof CHAT_TEXT_SIZES[number];
  reduceMotion: boolean;
  highContrast: boolean;
}

export interface ConversationSummary {
  id: string;
  shared?: 0 | 1;
  title: string;
  provider: SaveProvider;
  updatedAt: string;
  pinned?: number;
  archived?: number;
  folderId?: string | null;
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
  feedback?: ReplyFeedback | null;
  attachments?: ChatAttachment[];
  imagePrompt?: boolean;
  generatedImage?: GeneratedImage;
  generatedFiles?: GeneratedFile[];
  calendar?: CalendarReply;
  /** Only the search behind the cards is saved. The places themselves are fetched when needed. */
  places?: PlaceReply[];
}

export interface SavedConversation extends ConversationSummary {
  messages: SavedMessage[];
}

export interface Preferences extends AppearancePreferences {
  responseMode: ResponseMode;
  provider: SaveProvider;
  customInstructions: string;
  /** Missing means on. */
  reduceSensitive: boolean;
}

export interface WorkspaceProviderState {
  imageGeneration?: boolean;
  fileGeneration?: boolean;
  webSearch?: boolean;
  availableProviders?: SaveProvider[];
  pausedProviders?: SaveProvider[];
}

export interface WorkspaceAccount extends WorkspaceProviderState {
  activeGeneration?: string;
  profile: GoogleProfile;
  role: 'member' | 'admin';
  preferences: Partial<Preferences>;
  conversations: ConversationSummary[];
  folders?: ChatFolder[];
  conversationTools?: true;
  customInstructionsSupported?: true;
  sensitiveContentSupported?: true;
  memorySupported?: true;
  summariesSupported?: true;
  sharingSupported?: true;
  uploadsSupported?: true;
  personalIntegrations?: true;
  conversationSearch?: true;
  regenerateReply?: true;
  calendarSupported?: true;
  places?: PlacesSupport;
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
  personal?: boolean;
  models: { id: string; name: string }[] | null;
  selectedModel: string | null;
  requestsToday: number;
  requestsThisMonth: number;
  errorsThisMonth: number;
  tokensThisMonth: number | null;
  sharedDailyLimit?: number | null;
  sharedMonthlyLimit?: number | null;
  lastResult: { timestamp: string; status: 'success' | 'error' } | null;
}

export interface AdminOverview {
  checkedAt: string;
  accounts: { registered: number; approved: number; suspended: number };
  providers: AdminProviderSummary[];
  activity?: AdminActivityRow[];
  images?: ImageAnalytics;
  webSearch?: WebSearchAnalytics;
  protection?: ProtectionOverview;
}

export interface AdminActivityTotals {
  succeeded: number;
  unsuccessful: number;
  unfinalised: number;
  unavailable: number;
  metered: number;
  tokens: number | null;
}

export interface AdminActivityRow extends AdminActivityTotals {
  day: string;
  provider: SaveProvider;
  model: string | null;
}

export interface UsageRow {
  provider: SaveProvider;
  daily: number;
  monthly: number;
  failuresThisMonth: number;
  tokensThisMonth: number | null;
  /** Null for providers that run on the member's own API key. */
  dailyLimit: number | null;
  monthlyLimit: number | null;
}

export type GenerationEvent =
  | { type: 'progress' }
  | { type: 'file_chunk'; id: string; data: string }
  | { type: 'search'; active: boolean }
  /** The model is using the calendar. Text so far was only a step on the way. */
  | { type: 'calendar' }
  /** The model is looking for places. */
  | { type: 'places' }
  /** The reply needs the member's position. The device answers under this id, or says why it can't. */
  | { type: 'location'; id: string }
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
  /** Set by a Google security event. `restricted` pauses Google sign-in. `review` only asks for a look. */
  googleAlert?: 'restricted' | 'review' | null;
  email: string;
  displayName: string | null;
  lastSignIn: number | null;
  linked: boolean;
  role: WorkspaceAccount['role'];
  status: 'approved' | 'suspended';
  limits: AccountLimit[];
  usage: UsageRow[];
}
