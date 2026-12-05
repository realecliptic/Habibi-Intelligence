import { adapters } from './provider-contract.ts';
import { WorkspaceError } from './storage.mjs';

export async function providerModels(db, provider, adapter = adapters.get(provider)) {
  const models = await adapter?.models() ?? [];
  const selected = db.prepare('SELECT model FROM provider_limits WHERE provider = ?').get(provider)?.model;
  return { models, selected: models.find(({ id }) => id === selected) ?? models[0] ?? null };
}

export async function selectProviderModel(db, provider, model) {
  const { models } = await providerModels(db, provider);
  if (!models.some(({ id }) => id === model)) throw new WorkspaceError(400, 'invalid_model');
  db.prepare('UPDATE provider_limits SET model = ? WHERE provider = ?').run(model, provider);
  return { model };
}
