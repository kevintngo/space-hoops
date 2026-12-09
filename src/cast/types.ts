import type { KeepOut } from './keepout';
type Spot = [number, number, number];

export interface Character {
  id: string;
  name: string;
  cloth: string;
  face?: { eyes: Spot; brows: Spot; mouth: Spot; beard?: Spot };
  armor?: { glow: number; visor?: [number, number, number, number] };
  keepOut?: KeepOut;
}
