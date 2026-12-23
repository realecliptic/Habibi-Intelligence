import type { SaveProvider, SavedMessage } from '../src/workspace-contract.ts';
import type { KnowledgeImage } from '../src/gemma-relay-contract.ts';

export interface ModelOption {
  id: string;
  name: string;
}

export interface GenerateInput {
  model: string;
  messages: { role: SavedMessage['role'] | 'system'; text: string }[];
  signal: AbortSignal;
  maxOutputTokens: number;
  reasoning?: boolean;
  image?: KnowledgeImage;
  /** The account's “Reduce sensitive content” setting, for providers with adjustable safety filters. */
  reduceSensitive?: boolean;
}

export interface GenerateResult {
  text: string;
  finishReason?: 'length';
  usage?: { inputTokens: number; outputTokens: number };
}

export type StreamEvent = { type: 'delta'; text: string } | { type: 'done'; result: GenerateResult };

export interface ProviderAdapter {
  models(): Promise<readonly ModelOption[]>;
  generate(input: GenerateInput): Promise<GenerateResult>;
  stream?(input: GenerateInput): AsyncIterable<StreamEvent>;
  classifyError(error: unknown): 'rate_limited' | 'daily_allowance' | 'unavailable' | 'invalid_request' | 'key_rejected' | 'safety_blocked';
}

// Adapters are registered only by the backend when their configuration is enabled.
export const adapters = new Map<SaveProvider, ProviderAdapter>();
