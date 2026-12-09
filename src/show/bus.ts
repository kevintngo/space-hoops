import type { Shot } from './camera';

/** What a step can ask of the presentation while it is up (filled in by the presentation when it opens). */
export const Bus = {
  /** these sharp, the rest soft (ids as in a step's `subject`); null: everything soft */
  focus(_ids: string[] | null): void {},
  /** move the camera to a new composed view (it becomes where a double-click returns) */
  fly(_shot: Shot | (() => Shot)): void {},
  /** close the talk and play */
  play(): void {},
};
