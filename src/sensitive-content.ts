/** Saved replies mark a covered passage with HTML comments, which every Markdown view leaves out. */
export const COVER_START = '<!--sensitive-->';
export const COVER_END = '<!--/sensitive-->';

const section = /<!--sensitive-->([\s\S]*?)(?:<!--\/sensitive-->|$)/gu;
const markers = /<!--\/?sensitive-->/gu;

export type ReplyPart = { text: string; covered: boolean };

/** Splits a reply into ordinary passages and passages that belong under a warning. */
export function replyParts(text: string): ReplyPart[] {
  if (!text.includes(COVER_START)) return [{ text, covered: false }];
  const parts: ReplyPart[] = [];
  let end = 0;
  for (const match of text.matchAll(section)) {
    if (text.slice(end, match.index).trim()) parts.push({ text: text.slice(end, match.index), covered: false });
    parts.push({ text: match[1]!.trim(), covered: true });
    end = match.index + match[0].length;
  }
  if (text.slice(end).trim()) parts.push({ text: text.slice(end), covered: false });
  return parts;
}

/** The reply without its markers. Covered passages are left out when they should stay out of sight. */
export function plainReply(text: string, hideCovered = false) {
  if (!text.includes('<!--')) return text;
  return (hideCovered ? text.replace(section, '…') : text).replace(markers, '').replace(/\n{3,}/gu, '\n\n').trim();
}
