// Who plays: the hero and his rivals. Each is a model rigged by tools/cast.mjs into public/assets/cast/<id>
// (model.glb, rig.json) with a sheet of faces beside it (face.png), and a few words here about how he is made.
import type { KeepOut } from './keepout';
/** Where a feature sits on the face, from the nose: how far up (m), how wide and how high (m). */
export type Spot = [number, number, number];

export interface Character {
  /** his folder under public/assets/cast */
  id: string;
  name: string;
  /**
   * GLSL: what he wears, told from each point's colour and place. Given `base` (the point's own colour), `hi` and `lo`
   * (its brightest and dimmest channel) and `vRest` (where the point is on him as he rests, in metres), it must set
   * three floats from 0 to 1: `knit` (jersey mesh), `band` (towelling) and `shoe` (canvas).
   */
  cloth: string;
  /** his face, painted on from face.png: eyes, brows and mouth change; `beard`, if he has one, is always worn.
   *  None for a faceless one (a helmet): then there is no face.png and nothing is painted. */
  face?: { eyes: Spot; brows: Spot; mouth: Spot; beard?: Spot };
  /** hard armour, if he wears any: a second skinned mesh named `armor` in his model.glb, painted from its own atlas
   *  (colour, roughness and metal, and an emission map for its lights); `glow`: how bright those lights burn. Its second
   *  uvs carry armor-detail.png (seams, fasteners, stencils, wear). `visor`, if his helmet's visor is a screen: the
   *  part of the helmet's front (x0, y0, x1, y1, m) its rectangle in those uvs shows, where his face is drawn (visor.ts). */
  armor?: { glow: number; visor?: [number, number, number, number] };
  /** the hard shell (a helmet, shoulder pads) his arms are kept out of, and how thick his armoured arms are (keepout.ts).
   *  None (the hero): his arms are posed exactly as asked. */
  keepOut?: KeepOut;
}
