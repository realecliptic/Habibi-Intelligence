import { BookOpen, CalendarDays, Compass, PenLine } from 'lucide-react';

export const workspace = { name: 'Tech Kidz', logo: '/tech-kidz-workspace.jpg' };

import type { SaveProvider } from './workspace-contract';

export type Model = SaveProvider | 'Claude';
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResponseMode = 'standard' | 'playful';
export type View = 'chat' | 'settings';
export type Message = { id?: string; role: 'user' | 'assistant'; text: string; code?: string; timestamp?: string; finishReason?: 'length' | null };

export type ModelInfo = {
  name: Model;
  vendor: string;
  status: string;
  logo?: string;
  label?: string;
};

export const models: ModelInfo[] = [
  { name: 'Gemma', label: 'Gemma 4', vendor: 'Google · Cloudflare Workers AI', status: 'Not enabled' },
  { name: 'Gemini', vendor: 'Google', status: 'Planned', logo: '/providers/gemini.png' },
  { name: 'ChatGPT', vendor: 'OpenAI', status: 'Planned', logo: '/providers/chatgpt.svg' },
  { name: 'Claude', vendor: 'Anthropic', status: 'Coming soon', logo: '/providers/claude.svg' },
];

export const suggestions = [
  { icon: BookOpen, title: 'Explain a complex idea', prompt: 'Explain a complex idea in simple terms' },
  { icon: PenLine, title: 'Help me write', prompt: 'Help me write a clear and thoughtful email' },
  { icon: Compass, title: 'Explore an idea', prompt: 'Help me explore an idea I have' },
  { icon: CalendarDays, title: 'Plan something', prompt: 'Help me make a plan for the week ahead' },
];

export const responsePreviews = {
  loading: 'Preview response: loading',
  error: 'Preview response: error',
} as const;

export const seedHistory = [
  'A better weekly routine',
  'Understanding compound interest',
  'A small JavaScript example',
  'How does a solar panel work?',
  responsePreviews.loading,
  responsePreviews.error,
];
