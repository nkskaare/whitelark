// Wind on the map, three ways: arrows (where it blows to), barbs (the meteorologist's symbol, in knots), and
// particles that drift with the wind. All drawn by the graphics card from the same field (windGl.ts).
export type WindStyle = 'arrows' | 'barbs' | 'particles';

export { KNOTS } from './windGlyph';
