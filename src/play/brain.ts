// Minds. A body on the court (baller.ts) does what its intent says; a mind writes that intent each frame. The hero's
// mind is the player's hands. A rival's mind, when there is one, goes here beside it: it will read the same court and
// write the same few things (which way to go, whether to sprint, what to ask for).
import { Input } from '../core/input';
import { ASKS, type Intent } from './baller';

const _mv = { x: 0, y: 0 };

/** The player's keys (or thumbs): movement is in the eye's own frame, so forward is always away from the camera. */
export function hands(out: Intent): void {
  Input.move(_mv);
  const yaw = Input.yaw;
  out.x = Math.sin(yaw) * _mv.y - Math.cos(yaw) * _mv.x;
  out.z = Math.cos(yaw) * _mv.y + Math.sin(yaw) * _mv.x;
  out.sprint = !!Input.keys.sprint;
  out.shoot = !!Input.keys.shoot;
  for (const k of ASKS) out.tap[k] = !!Input.tap[k];
}
