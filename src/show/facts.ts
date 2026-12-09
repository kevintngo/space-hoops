export interface ModelFact { name: string; n: number; usd: number; endpoints: string[] }
export interface EndpointFact { id: string; model: string; how: string; n: number; usd: number }

export interface Facts {
  ledger: { requests: number; usd: number; models: ModelFact[]; endpoints: EndpointFact[] };
  meshes: { guard: { raw: number; game: number }; mech: { raw: number; body: number; armor: number }; hall: number };
  rig: { joints: number; height: number };
  armor: { kinds: number; pieces: number; names: string[] };
  job: { endpoint: string; seconds: number; input: Record<string, unknown>; bytes: number | null };
  clips: string[];
  sounds: { kinds: number; takes: number };
}

const ask = new URLSearchParams(location.search);
export const SHOW_COST = ask.get('cost') !== '0';

export let F = null as unknown as Facts;

export async function loadFacts(): Promise<Facts> {
  if (F) return F;
  const r = await fetch('assets/show/facts.json');
  if (!r.ok) throw new Error('no facts.json');
  F = (await r.json()) as Facts;
  return F;
}

export const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
export const model = (name: string): ModelFact => F.ledger.models.find((m) => m.name === name) ?? { name, n: 0, usd: 0, endpoints: [] };
export const endpoint = (id: string): EndpointFact => F.ledger.endpoints.find((e) => e.id === id) ?? { id, model: '', how: '', n: 0, usd: 0 };
