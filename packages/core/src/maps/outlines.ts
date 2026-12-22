// Every country outline the maps and sources use, one per country folder. scripts/outlines.ts writes the rings of
// each into outlines.ts; shapes.ts makes them shapes.
import { AUSTRIA } from './austria/outline';
import { FRANCE, FRANCE_DRAWN } from './france/outline';
import { ITALY } from './italy/outline';
import { NORWAY } from './norway/outline';
import type { Outline } from './outline';
import { SWEDEN } from './sweden/outline';
import { SWITZERLAND } from './switzerland/outline';

export const COUNTRY_OUTLINES: Outline[] = [NORWAY, SWEDEN, SWITZERLAND, AUSTRIA, FRANCE, FRANCE_DRAWN, ITALY];
