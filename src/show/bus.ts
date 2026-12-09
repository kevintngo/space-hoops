import type { Shot } from './camera';

export const Bus = {
  focus(_ids: string[] | null): void {},
  fly(_shot: Shot | (() => Shot)): void {},
  play(): void {},
};
