import type { Chapter } from '../types';
import { blender } from './blender';
import { close } from './close';
import { face, mesh, sheet } from './hero';
import { move } from './move';
import { open } from './open';
import { place } from './place';
import { rook } from './rook';
import { sounds } from './sound';
import { textures } from './textures';

export const chapters = (): Chapter[] => [open(), place(), sheet(), mesh(), face(), move(), rook(), blender(), textures(), sounds(), close()];
