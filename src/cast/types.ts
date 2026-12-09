// Who plays: the hero and his rivals. Each is a model rigged by tools/cast.mjs into public/assets/cast/<id>
// (model.glb, rig.json) with a sheet of faces beside it (face.png), and a few words here about how he is made.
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
  /** his face, painted on from face.png: eyes, brows and mouth change; `beard`, if he has one, is always worn */
  face: { eyes: Spot; brows: Spot; mouth: Spot; beard?: Spot };
}
