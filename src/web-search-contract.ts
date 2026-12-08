export const EXA_RELAY_PATH = '/__habibi/search/exa';
export const WEB_SEARCH_PREFIX = 'Search the web for:';
export const WEB_QUERY_LIMIT = 320;
export const WEB_RESULT_LIMIT = 4;
export const WEB_HIGHLIGHT_LIMIT = 400;
export const WEB_SEARCH_TIMEOUT = 4000;
export const COMPARE_SOURCE_LIMIT = 2;
export const COMPARE_EXCERPT_LIMIT = 3000;
export const COMPARE_SEARCH_TIMEOUT = 7000;
export const WEB_SEARCH_LIMIT_MAX = { accountDaily: 100, workspaceDaily: 100, workspaceMonthly: 3000 } as const;

export type WebSearchSettings = Record<keyof typeof WEB_SEARCH_LIMIT_MAX, number>;
export type WebSearchAnalytics = WebSearchSettings & { configured: boolean; today: number; month: number };

export type WebSource = { url: string; title: string; excerpt: string };

const searchCommand = /^(?:(?:please|(?:can|could|would) you)\s+)?(?:(?:search|browse|check|look up)\s+(?:the\s+)?(?:web|internet|online)(?:\s+for)?|look\s+online(?:\s+for)?|(?:wyszukaj|sprawdź)\s+w\s+internecie)\b\s*[:,-]?\s*/iu;
const doNotSearch = /\b(?:(?:do not|don['’]t|never)\s+(?:search|browse)|without\s+(?:(?:a\s+)?web\s+search|searching|browsing)|bez\s+wyszukiwania)\b/iu;
const privateQuery = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:password|passcode|api key|access token|secret key|bearer token|private key|social security|my address|my phone|my email|google drive|our drive|attached (?:file|document)|habibi land|habibiland\.org)\b|https?:\/\/|[a-z\d_-]{38,}/iu;
const creativeTask = /\b(?:draft|rewrite|summari[sz]e|proofread|translate|pretend|role.?play|write (?:me )?(?:a|an|my) (?:code|script|story|poem|email|message|letter)|my (?:lesson|timetable|schedule|chat|account|file|notes))\b/iu;
const publicSearchSignals = [
  /\b(?:latest|newest|recent|breaking|this week['’]s|today['’]s)\s+(?:news|updates?|headlines?|releases?|results?|versions?|scores?)\b/iu,
  /\bcurrent\s+(?:prices?|exchange rates?|weather|population|status|president|prime minister|ceo|interest rates?)\b/iu,
  /\b(?:weather|forecast|score|match|stock price|exchange rate)\b.{0,90}\b(?:today|yesterday|tomorrow|right now|this week)\b/iu,
  /\b(?:what|who)(?:['’]s| is)\s+(?:the\s+)?(?:current|latest)\b/iu,
  /\b(?:find|show|give me|provide)\b.{0,55}\b(?:public sources|online sources|citations|recent studies|official documentation)\b/iu,
  /\bnajnowsze (?:wiadomości|informacje|wyniki)|\baktualna (?:pogoda|cena)|\bpogoda\b.{0,60}\b(?:dziś|jutro)/iu,
];

export function webSearchIntent(text: string, hasAttachments = false, compare = false) {
  const prompt = text.trim();
  const explicit = compare || searchCommand.test(prompt);
  if (doNotSearch.test(prompt) ||
      (!explicit && (hasAttachments || creativeTask.test(prompt) || !publicSearchSignals.some((signal) => signal.test(prompt))))) return;
  const query = prompt.replace(searchCommand, '').replace(/\s+/gu, ' ').trim();
  if (query.length < 3 || query.length > WEB_QUERY_LIMIT || privateQuery.test(query)) {
    return explicit ? { explicit } : undefined;
  }
  return { query, explicit };
}

export function safeSourceUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 500 || /[\s<>\\]/u.test(value)) return;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port ||
        !url.hostname.includes('.') || /^\d+\.\d+\.\d+\.\d+$/u.test(url.hostname) ||
        /(?:^|\.)(?:localhost|local|internal|lan)\.?$/iu.test(url.hostname)) return;
    return url.href;
  } catch { return; }
}

export function webSnippet(value: unknown, limit: number) {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f\s]+/gu, ' ').trim().slice(0, limit) : '';
}
