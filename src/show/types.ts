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
  /** the one thing to press */
  primary?: boolean;
  /** a heading set before this chip, starting a group */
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
  xl?: boolean;
  /** where the words sit: a side or the bottom, leaving the rest clear for the subject; 'none' only on title steps */
  panel?: Side;
  lead?: string;
  /** big numbers, each with a word or two under it */
  stats?: [string, string][];
  /** rows of a model, a number: credited with the red square */
  ledger?: [string, string][];
  chips?: ChipSpec[];
  slider?: SliderSpec;
  labels?: LabelSpec[];
  show?: string[];
  subject?: string[];
  ball?: boolean;
  turn?: string[];
  /** the viewer: how close the camera may come to what it looks at, and how far back it may go (m); false: no viewer */
  view?: { near?: number; far?: number; orbit?: boolean } | false;
  /** a click on the hall (not a drag): return true if the step used it */
  click?: (ray: Raycaster) => boolean;
  /** a picture laid exactly over the hall, from the same view, with a bar to drag between them */
  wipe?: { src: string; aspect: number; left: string; right: string };
  /** a double-click: back to the step's own view; anything the step moved by itself goes back too */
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
