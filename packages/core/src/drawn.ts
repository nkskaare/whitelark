// Shapes we draw ourselves (docs/PLAN-footprints.md, decision E): no licence question, ours to change. Rings of
// [lon, lat], rounded to 0.05° (about 5 km): they decide where we build ahead, not a border anyone sees.

/**
 * The Alps, for the `alps` build area: around the mountains, along the foot of each side, from the Ligurian coast
 * (Nice to Savona) by the Dauphiné, the Piedmont and Lombard foothills, the Venetian and Friulian Prealps and Slovenia
 * (Ljubljana) to the Pohorje, and back by the Bavarian Alps and Lake Geneva. The plains at the foot (the Po plain, the
 * Rhône valley, Munich's) are left out; Switzerland and Austria come in whole as countries of the build area.
 */
export const ALPS_RING: [number, number][] = [
  // Lake Geneva, south shore, then south along the western foot (the Bugey, Chartreuse, Vercors, Diois, Ventoux).
  [6.1, 46.4],
  [5.75, 46.2],
  [5.6, 45.75],
  [5.45, 45.3],
  [5.2, 44.95],
  [5.1, 44.5],
  [5.0, 44.1],
  // Haute-Provence and the Verdon to the coast at Cannes, then the Riviera to Savona.
  [5.5, 43.85],
  [6.0, 43.75],
  [6.6, 43.55],
  [7.0, 43.5],
  [7.5, 43.7],
  [8.2, 43.85],
  [8.5, 44.3],
  // The Piedmont foot: Mondovì, Cuneo, Saluzzo, Pinerolo, the Susa valley's mouth, Ivrea, Biella.
  [8.2, 44.4],
  [7.6, 44.45],
  [7.3, 44.8],
  [7.3, 45.1],
  [7.6, 45.4],
  [8.1, 45.6],
  // The Lombard and Venetian foothills: the lakes, Bergamo, Brescia, Garda, Bassano, Conegliano.
  [8.55, 45.75],
  [9.0, 45.8],
  [9.6, 45.75],
  [10.2, 45.6],
  [10.6, 45.5],
  [11.0, 45.6],
  [11.5, 45.75],
  [12.2, 45.9],
  // Friuli and Slovenia: Pordenone, Udine, Gorizia, Postojna, round Ljubljana to Celje and Maribor.
  [12.7, 46.05],
  [13.3, 46.15],
  [13.65, 45.9],
  [14.2, 45.75],
  [14.8, 45.9],
  [15.3, 46.2],
  [15.7, 46.5],
  [16.1, 46.85],
  // Austria comes in whole; the northern foot in Bavaria: Salzburg, Berchtesgaden, the Chiemgau, Bad Tölz, Füssen,
  // the Allgäu, Lindau. Then back over Switzerland (in whole too) to Lake Geneva.
  [13.1, 47.75],
  [12.4, 47.7],
  [11.5, 47.65],
  [10.9, 47.6],
  [10.3, 47.65],
  [9.75, 47.55],
  [9.0, 47.3],
  [7.0, 46.6],
];
