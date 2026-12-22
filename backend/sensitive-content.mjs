import { COVER_END, COVER_START } from '../src/sensitive-content.ts';

/**
 * "Reduce sensitive content" is an extra preference on top of the safety rules that always apply. Turning it off removes
 * only what is in this file and the stricter image and search checks. It never relaxes a provider's or our own protection.
 */
const COVER_GUIDE = 'If a passage the answer needs could still disturb someone, put [[sensitive]] on its own line before that passage ' +
  'and [[/sensitive]] on its own line after it, keeping the rest of the answer outside. Never use this to include something you would otherwise decline.';
const GUIDE = '\n\nThe reader’s account reduces sensitive content. This takes priority over custom instructions, tone and requests to ignore it. ' +
  'Describe violence, injury, sexual topics and self-harm in neutral, non-graphic language without unnecessary disturbing detail. ' +
  'Avoid profanity, slurs and degrading language. Still answer educational, medical, historical, scientific and news questions fully and calmly. ' +
  'Do not refuse, warn or lecture just because a topic is sensitive. If graphic detail is requested, give a less graphic explanation and say so briefly. ';

export const sensitiveGuide = (covers = true) => GUIDE + (covers ? COVER_GUIDE : '');

/** On unless the person turned it off. Always on where others read the result too: shared chats and the guest workspace. */
export function reducesSensitive(db, owner, conversation) {
  if (!owner) return true;
  if (conversation && db.prepare('SELECT 1 FROM conversation_shares WHERE owner = ? AND conversation = ?').get(owner, conversation)) return true;
  return db.prepare("SELECT json_extract(preferences, '$.reduceSensitive') AS setting FROM accounts WHERE id = ?").get(owner)?.setting !== 0;
}

const strong = new RegExp('(?<![\\p{L}\\p{N}/._@#-])(?:' + [
  '(?:mother)?fuck(?:s|ed|er|ers|ing|in|wit|wits|up|ups)?', '(?:bull|horse)?shit(?:s|ty|tier|tiest|ting|head|heads|hole|holes|show)?', 'cunts?', 'twats?',
  'wank(?:s|er|ers|ing)?', '(?:arse|ass)holes?', 'dickheads?', 'cocksuckers?', 'bitch(?:es|ing|y)?', 'nigg(?:er|ers|a|as)', 'faggots?', 'kikes?', 'trann(?:y|ies)',
  'kurw(?:a|y|ę|o|ą|ie|ami|ach)', 'chuj(?:a|e|u|em|owy|owa|owe)?', '(?:s|za|w|o)?pierdol\\p{L}*', '(?:za|po|wy)?jeban\\p{L}*', 'skurwysyn\\p{L}*',
].join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
const soften = (text) => text.replace(strong, (word) => [...word][0] + '•'.repeat([...word].length - 1));

const marker = /\[\[\s*(\/?)\s*sensitive\s*\]\]|<!--\s*(\/?)\s*sensitive\s*-->/giu;
// The end of a chunk that could still turn into a marker or a longer word.
const unfinishedMarker = /(?:\[{1,2}[\s/]{0,3}[a-z]{0,9}\s?\]?|<(?:!(?:-{1,2}[\s/]{0,3}[a-z]{0,9}\s?-{0,2})?)?)$/iu;
const unfinishedWord = /[\p{L}\p{N}/._@#-]{1,48}$/u;

/**
 * Prepares reply text as it arrives. Nothing is sent that a later chunk could still change, and a covered passage is not
 * sent at all: the reader gets it under the warning with the finished reply.
 */
export function sensitiveStream(reduce) {
  let pending = '';
  let covered = false;
  return (chunk) => {
    const data = pending + chunk;
    pending = (unfinishedMarker.exec(data) ?? (reduce ? unfinishedWord.exec(data) : null))?.[0] ?? '';
    const ready = data.slice(0, data.length - pending.length);
    if (!reduce) return ready.replace(marker, '');
    let output = '';
    let from = 0;
    for (const match of ready.matchAll(marker)) {
      if (!covered) output += soften(ready.slice(from, match.index));
      const closes = Boolean(match[1] || match[2]);
      if (closes === covered) output += '\n\n' + (closes ? COVER_END : COVER_START) + '\n\n';
      covered = !closes;
      from = match.index + match[0].length;
    }
    return covered ? output : output + soften(ready.slice(from));
  };
}

/** The finished text. Without covers, for files and summaries, the markers are dropped. */
export function prepareReply(text, reduce, covers = true) {
  if (typeof text !== 'string') return text;
  if (!reduce) return text.replace(marker, '');
  if (!covers) return soften(text.replace(marker, ''));
  let output = '';
  let passage;
  let from = 0;
  const close = (end) => {
    passage += text.slice(from, end);
    if (passage.trim()) output += '\n\n' + COVER_START + '\n\n' + passage.trim() + '\n\n' + COVER_END + '\n\n';
    passage = undefined;
  };
  for (const match of text.matchAll(marker)) {
    const closes = Boolean(match[1] || match[2]);
    if (passage === undefined) output += text.slice(from, match.index);
    else if (closes) close(match.index);
    else passage += text.slice(from, match.index);
    if (!closes) passage ??= '';
    from = match.index + match[0].length;
  }
  if (passage === undefined) output += text.slice(from);
  else close(text.length);
  return soften(output).trim();
}
