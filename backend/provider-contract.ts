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
  /** Tools the model may call, and what happened in this reply so far. Only for adapters with `tools`. */
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none';
  turns?: ToolTurn[];
  /** A longer request than an ordinary chat, because it carries tool results as text. */
  extended?: boolean;
}

export interface ToolDefinition { name: string; description: string; parameters: object }
export interface ToolCall { id: string; name: string; arguments: unknown }
export interface ToolTurn {
  text: string;
  calls: ToolCall[];
  /** The provider's own form of this turn, sent back unchanged because some providers sign it. */
  raw?: unknown;
  results: { id: string; name: string; output: string }[];
}

export interface GenerateResult {
  text: string;
  finishReason?: 'length';
  usage?: { inputTokens: number; outputTokens: number };
  toolCalls?: ToolCall[];
  raw?: unknown;
}

export type StreamEvent = { type: 'delta'; text: string } | { type: 'done'; result: GenerateResult };

export interface ProviderAdapter {
  /** The model can call tools natively. */
  tools?: boolean;
  models(): Promise<readonly ModelOption[]>;
  generate(input: GenerateInput): Promise<GenerateResult>;
  stream?(input: GenerateInput): AsyncIterable<StreamEvent>;
  classifyError(error: unknown): 'rate_limited' | 'daily_allowance' | 'unavailable' | 'invalid_request' | 'key_rejected' | 'safety_blocked';
}

// Adapters are registered only by the backend when their configuration is enabled.
export const adapters = new Map<SaveProvider, ProviderAdapter>();
