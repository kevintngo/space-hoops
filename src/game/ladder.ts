export interface Rung {
  level: string;
  rival: string | null;
  to: number;
}

export const LADDER: Rung[] = [
  { level: 'station', rival: 'mech', to: 11 },
];

if (import.meta.env.DEV && typeof location !== 'undefined') {
  const asked = new URLSearchParams(location.search).get('rival');
  if (asked !== null) for (const r of LADDER) r.rival = asked === 'none' || asked === '' ? null : asked;
}
