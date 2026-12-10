import { MAP_H, MAP_W } from "./nycmap";

// Holiday spots New Yorkers go to every December. Names only: no dates or hours, those change each year.
const LON0 = -74.262;
const LON1 = -73.698;
const LAT0 = 40.492;
const LAT1 = 40.92;
const at = (lat: number, lon: number): [number, number] => [
  Math.floor(((lon - LON0) / (LON1 - LON0)) * MAP_W),
  Math.floor(((LAT1 - lat) / (LAT1 - LAT0)) * MAP_H),
];

export type HolidaySpot = { name: string; blurb: string; gx: number; gy: number };
const spot = (name: string, blurb: string, lat: number, lon: number): HolidaySpot => {
  const [gx, gy] = at(lat, lon);
  return { name, blurb, gx, gy };
};

export const HOLIDAY: HolidaySpot[] = [
  spot("Rockefeller Center", "The big tree and the ice rink under it.", 40.7587, -73.9787),
  spot("Radio City", "Home of the Christmas Spectacular and the Rockettes.", 40.7625, -73.9805),
  spot("Bryant Park", "The Winter Village: a skating rink ringed with market stalls.", 40.7536, -73.9832),
  spot("Macy's Herald Square", "The holiday windows on 34th Street.", 40.7508, -73.9886),
  spot("Grand Central", "The holiday fair inside the terminal.", 40.7527, -73.9742),
  spot("Columbus Circle", "The holiday market at the corner of the park.", 40.7681, -73.9839),
  spot("Wollman Rink", "Ice skating in Central Park with the skyline behind you.", 40.7688, -73.9735),
  spot("Union Square", "The holiday market: gifts, hot cider, crowds.", 40.7359, -73.9911),
  spot("Washington Square", "The tree under the arch.", 40.7308, -73.9973),
  spot("South Street Seaport", "The tree on the cobblestones by the harbour.", 40.7063, -74.0036),
  spot("Dyker Heights", "Whole blocks of houses covered in Christmas lights.", 40.6214, -74.0096),
  spot("Brooklyn Botanic Garden", "Lightscape: a trail of lights through the garden.", 40.6676, -73.9631),
  spot("NY Botanical Garden", "The Holiday Train Show: model trains among landmarks made of bark and leaves.", 40.8623, -73.88),
  spot("Bronx Zoo", "Holiday Lights: lantern animals across the zoo.", 40.8506, -73.877),
];

export function holidayNear(gx: number, gy: number, r2 = 5): HolidaySpot | null {
  let best: HolidaySpot | null = null;
  let bd = r2 + 0.01;
  for (const s of HOLIDAY) {
    const d = (s.gx - gx) ** 2 + (s.gy - gy) ** 2;
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
