import { BookOpen, Compass, GraduationCap, ImagePlus, ListChecks, PenLine, Snowflake, Sun, type LucideIcon } from 'lucide-react';
import { suggestions } from '../design';

export type Suggestion = { id: string; icon: LucideIcon; title: string; prompt: string; image?: boolean };

const [explain, write, explore, plan] = suggestions;

const all: Record<string, Suggestion> = {
  study: { id: 'study', icon: GraduationCap, title: 'Help me study', prompt: 'Help me study for a test. Start by asking me about the topic' },
  explain: { id: 'explain', ...explain, icon: BookOpen },
  write: { id: 'write', ...write, icon: PenLine },
  explore: { id: 'explore', ...explore, icon: Compass },
  day: { id: 'day', icon: Sun, title: 'Plan my day', prompt: 'Help me plan my day. Start by asking what I need to get done' },
  plan: { id: 'plan', ...plan, icon: ListChecks },
  image: { id: 'image', icon: ImagePlus, title: 'Create an image', prompt: '', image: true },
  card: { id: 'card', icon: Snowflake, title: 'Make a holiday card', prompt: 'A cosy winter holiday card with falling snow and warm window light', image: true },
};

/** Picks one suggestion for the moment from the device's own clock, then lists the rest. No request is made. */
export function suggestionsFor(now: Date, images: boolean): [Suggestion, ...Suggestion[]] {
  const hour = now.getHours();
  const weekday = now.getDay() > 0 && now.getDay() < 6;
  const holidays = now.getMonth() === 11 && now.getDate() >= 10 && now.getDate() <= 31;
  const lead = holidays && images ? all.card
    : hour < 11 ? all.day
    : holidays ? all.explore
    : weekday && hour >= 15 && hour < 21 ? all.study
    : weekday && hour < 15 ? all.write
    : images ? all.image : all.explore;
  const order = [lead, ...(images ? [all.image] : []), all.study, all.explain, all.write, all.explore, all.day, all.plan];
  const [first, ...rest] = order.filter((item, index) => order.indexOf(item) === index);
  return [first, ...rest];
}
