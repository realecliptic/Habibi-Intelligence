import type { GeneratedImage } from './flux-contract';
import type { PlaceReply } from './location-contract';
import type { CalendarReply } from './calendar-contract';
import type { ChatAttachment } from './attachment-contract';
import type { GeneratedFile } from './generated-file-contract';
import { BookOpen, CalendarDays, Compass, PenLine } from './icons';

export const workspace = { name: 'Tech Kidz', logo: '/tech-kidz-workspace.png' };

import type { ReplyFeedback, SaveProvider, SharedAuthor } from './workspace-contract';

export type Model = SaveProvider;
export type { ResponseMode } from './workspace-contract';
export type View = 'chat' | 'settings';
export type Message = { id?: string; role: 'user' | 'assistant'; text: string; timestamp?: string; finishReason?: 'length' | null; feedback?: ReplyFeedback | null;
  author?: SharedAuthor; attachments?: ChatAttachment[]; imagePrompt?: boolean; generatedImage?: GeneratedImage; generatedFiles?: GeneratedFile[]; calendar?: CalendarReply; places?: PlaceReply[]; mine?: boolean };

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
