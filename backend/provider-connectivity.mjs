import { PROVIDER_CHECK_TIMEOUT } from '../src/workspace-contract.ts';
import { WorkspaceError } from './storage.mjs';
import { generate, providerAdapter } from './usage.mjs';
import { providerModels } from './provider-models.mjs';

export async function checkProvider(db, { provider, owner, subject }) {
  providerAdapter(db, subject, provider);
  const started = performance.now();
  const signal = AbortSignal.timeout(PROVIDER_CHECK_TIMEOUT);
  const { selected: model } = await providerModels(db, provider);
  if (!model) throw new WorkspaceError(409, 'provider_unavailable');
  let status = 'connected';
  try {
    await generate(db, subject, provider, {
      model: model.id, maxOutputTokens: 128, signal,
      messages: [{ role: 'system', text: 'This is a connectivity check. Return one short word.' }, { role: 'user', text: 'Reply OK.' }],
    }, owner);
  } catch (error) {
    if (!(error instanceof WorkspaceError) || !['provider_unavailable', 'provider_invalid_request'].includes(error.message)) throw error;
    status = 'unreachable';
  }
  return { provider, model: model.id, checkedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - started), status };
}
