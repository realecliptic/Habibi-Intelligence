import type { SaveProvider, SavedMessage } from '../src/workspace-contract.ts';

export interface ModelOption {
  id: string;
  name: string;
}

export interface GenerateInput {
  model: string;
  messages: Pick<SavedMessage, 'role' | 'text'>[];
  signal: AbortSignal;
  maxOutputTokens: number;
}

export interface GenerateResult {
  text: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export type StreamEvent = { type: 'delta'; text: string } | { type: 'done'; result: GenerateResult };

export interface ProviderAdapter {
  models(): Promise<readonly ModelOption[]>;
  generate(input: GenerateInput): Promise<GenerateResult>;
  stream?(input: GenerateInput): AsyncIterable<StreamEvent>;
  classifyError(error: unknown): 'rate_limited' | 'unavailable' | 'invalid_request';
}

// Stage 3 registers server-side adapters here. Stage 2 has no outbound AI calls.
export const adapters = new Map<SaveProvider, ProviderAdapter>();
