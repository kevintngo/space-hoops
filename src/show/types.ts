import type { Raycaster, Vector3 } from 'three';
import type { Shot } from './camera';
import type { Side } from './layout';

export type Where = [number, number, number] | Vector3 | (() => Vector3);

export interface ChipSpec {
  label: string;
  model?: boolean;
  dashed?: boolean;
  toggle?: boolean;
  n?: string;
  primary?: boolean;
  group?: string;
  on?: () => boolean;
  do: () => void;
}

export interface LabelSpec {
  text: string;
  sub?: string;
  at: Where;
  off?: [number, number];
  pos?: [number, number];
  align?: 'left' | 'right' | 'center';
  model?: boolean;
  big?: boolean;
  line?: boolean;
  colour?: string;
  delay?: number;
  fade?: () => number;
}

export interface SliderSpec {
  label: string;
  get: () => number;
  set: (k: number) => void;
}

export interface Step {
  shot: Shot | (() => Shot);
  kicker?: string;
  title: string;
  body?: string;
  logo?: string;
  xl?: boolean;
  panel?: Side;
  lead?: string;
  stats?: [string, string][];
  ledger?: [string, string][];
  chips?: ChipSpec[];
  slider?: SliderSpec;
  labels?: LabelSpec[];
  show?: string[];
  subject?: string[];
  ball?: boolean;
  turn?: string[];
  view?: { near?: number; far?: number; orbit?: boolean } | false;
  click?: (ray: Raycaster) => boolean;
  wipe?: { src: string; aspect: number; left: string; right: string };
  reset?: () => void;
  enter?: () => void;
  frame?: (dt: number, t: number) => void;
  leave?: () => void;
}

export interface Chapter {
  id: string;
  name: string;
  steps: Step[];
  load?: () => Promise<void>;
}
