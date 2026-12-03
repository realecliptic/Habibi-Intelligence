import { Bot, BookOpen, CalendarDays, Compass, MessageCircle, PenLine, Sparkles, type LucideIcon } from 'lucide-react';

export type Model = 'Gemini' | 'ChatGPT' | 'Claude';
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResponseMode = 'standard' | 'playful';
export type View = 'chat' | 'settings';
export type Message = { role: 'user' | 'assistant'; text: string; code?: string; timestamp?: string };

export type ModelInfo = {
  name: Model;
  vendor: string;
  status: string;
  icon: LucideIcon;
  className: string;
};

export const models: ModelInfo[] = [
  { name: 'Gemini', vendor: 'Google', status: 'Planned', icon: Sparkles, className: 'gemini' },
  { name: 'ChatGPT', vendor: 'OpenAI', status: 'Planned', icon: Bot, className: 'openai' },
  { name: 'Claude', vendor: 'Anthropic', status: 'Coming soon', icon: MessageCircle, className: 'claude' },
];

export const suggestions = [
  { icon: BookOpen, title: 'Explain a complex idea', prompt: 'Explain a complex idea in simple terms' },
  { icon: PenLine, title: 'Help me write', prompt: 'Help me write a clear and thoughtful email' },
  { icon: Compass, title: 'Explore an idea', prompt: 'Help me explore an idea I have' },
  { icon: CalendarDays, title: 'Plan something', prompt: 'Help me make a plan for the week ahead' },
];

export const seedHistory = [
  'A better weekly routine',
  'Understanding compound interest',
  'A small JavaScript example',
  'How does a solar panel work?',
];
