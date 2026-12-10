import { MAP_H, MAP_ROWS, MAP_W } from "./nycmap";

// What is on in New York this December. Dates are for the 2026 season.
// Sources: NYC Open Data "NYC Permitted Event Information" (tree lightings, menorahs, markets, parades)
// and the organisers' published 2026 dates (Bryant Park, Urbanspace markets, Rockefeller Center, the gardens and zoo).
const LON0 = -74.262;
const LON1 = -73.698;
const LAT0 = 40.492;
const LAT1 = 40.92;

export type HolidayKind = "tree" | "rink" | "market" | "lights" | "menorah" | "show";
export type HolidaySpot = { name: string; kind: HolidayKind; when: string; blurb: string; gx: number; gy: number };

const land = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < MAP_W && gy < MAP_H && MAP_ROWS[gy][gx] !== ".";
function spot(name: string, kind: HolidayKind, when: string, blurb: string, lat: number, lon: number): HolidaySpot {
  let gx = Math.floor(((lon - LON0) / (LON1 - LON0)) * MAP_W);
  let gy = Math.floor(((LAT1 - lat) / (LAT1 - LAT0)) * MAP_H);
  // Nudge onto land if the pixel coastline put this spot in the water.
  if (!land(gx, gy)) {
    let best = 1e9;
    const [ox, oy] = [gx, gy];
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++)
        if (land(ox + dx, oy + dy) && dx * dx + dy * dy < best) {
          best = dx * dx + dy * dy;
          gx = ox + dx;
          gy = oy + dy;
        }
  }
  return { name, kind, when, blurb, gx, gy };
}

export const KIND_LABEL: Record<HolidayKind, string> = {
  tree: "TREE",
  rink: "ICE RINK",
  market: "MARKET",
  lights: "LIGHTS",
  menorah: "MENORAH",
  show: "SHOW",
};
export const KIND_COLOR: Record<HolidayKind, string> = {
  tree: "#3fe06a",
  rink: "#8fd8ff",
  market: "#ff7a5a",
  lights: "#ffe066",
  menorah: "#b9a2ff",
  show: "#ff7ab8",
};

export const HOLIDAY: HolidaySpot[] = [
  spot("Rockefeller Center", "tree", "Lit nightly through Jan 9", "The big tree, with the ice rink right under it.", 40.7587, -73.9787),
  spot("Radio City", "show", "Through Jan 4", "The Christmas Spectacular with the Rockettes.", 40.7625, -73.9805),
  spot("Bryant Park Winter Village", "rink", "Rink through Feb 28, shops through Jan 3", "Free ice skating ringed by glass market stalls.", 40.751, -73.987),
  spot("Herald Square", "market", "Through Jan 2", "The Macy's windows, Santaland and the new Herald Holiday Fair.", 40.749, -73.992),
  spot("Grand Central", "market", "Through Dec 24", "The indoor Holiday Fair in Vanderbilt Hall, plus free model trains.", 40.7527, -73.9742),
  spot("Times Square", "show", "Dec 31", "The ball drop. The 2027 numerals arrive mid-December.", 40.758, -73.9855),
  spot("Fifth Avenue windows", "lights", "All month", "Saks light show, Bergdorf windows, the giant snowflake at 57th.", 40.7637, -73.9737),
  spot("Columbus Circle", "market", "Through Dec 31", "The holiday market at the corner of the park.", 40.7681, -73.9839),
  spot("Wollman Rink", "rink", "Through Mar 16", "Skating in Central Park with the skyline behind you.", 40.7688, -73.9715),
  spot("Lincoln Square", "show", "All month", "The Nutcracker at Lincoln Center and the lights on Dante Park.", 40.7722, -73.9826),
  spot("Hudson Yards", "lights", "Through Jan 7", "Shine Bright: two million lights and a light show on the Vessel.", 40.7537, -74.002),
  spot("Madison Square Park", "tree", "Lit Dec 3", "A 40 foot spruce where the city held its first public tree lighting in 1912.", 40.742, -73.9876),
  spot("Union Square", "market", "Through Dec 24", "The holiday market: nearly 200 stalls, hot cider, crowds.", 40.7359, -73.9911),
  spot("Washington Square", "tree", "Caroling Dec 24, 5pm", "The tree under the arch.", 40.7308, -73.9973),
  spot("Tompkins Square", "menorah", "Hanukkah, through Dec 12", "Menorah lighting in the East Village.", 40.7265, -73.9818),
  spot("South Street Seaport", "tree", "Lit every night", "The tree on the cobblestones by the harbour.", 40.7063, -74.0036),
  spot("St. Nicholas Park", "tree", "Tree lighting Dec 12", "Harlem's tree lighting at the 135th Street plaza.", 40.818, -73.949),
  spot("DUMBO", "tree", "All month", "The tree under the Manhattan Bridge.", 40.7033, -73.989),
  spot("Grand Army Plaza", "menorah", "Hanukkah, through Dec 12", "The largest menorah in Brooklyn, next to the tree at the arch.", 40.674, -73.9701),
  spot("Brooklyn Botanic Garden", "lights", "Through Jan 3", "Lightscape: a trail of lights through the garden.", 40.6676, -73.9631),
  spot("Prospect Park", "show", "Dec 31, midnight", "Free New Year's Eve fireworks.", 40.6585, -73.97),
  spot("Little Caribbean", "market", "Dec 12", "Holiday market in Flatbush.", 40.65, -73.95),
  spot("Dyker Heights", "lights", "All month, best after dark", "Whole blocks of houses covered in Christmas lights.", 40.6214, -74.0096),
  spot("Marine Park", "tree", "Tree lighting Dec 11", "Neighbourhood tree lighting at the Carmine Carro center.", 40.605, -73.93),
  spot("Highland Park", "tree", "Tree lighting Dec 11", "Holiday tree lighting on the Brooklyn and Queens line.", 40.687, -73.887),
  spot("Juniper Valley Park", "menorah", "Hanukkah, through Dec 12", "Menorah lighting in Middle Village.", 40.7203, -73.881),
  spot("Baisley Pond Park", "tree", "Tree lighting Dec 12", "South Jamaica's Christmas tree lighting.", 40.677, -73.785),
  spot("Bayside", "lights", "Lighting ceremony Dec 12", "The annual holiday lighting on the Bayside fields.", 40.763, -73.771),
  spot("Queens County Farm", "lights", "Thu to Sun through Jan 3", "Illuminate the Farm: lanterns on a working farm.", 40.7477, -73.7226),
  spot("NY Botanical Garden", "show", "Through Jan 10", "The Holiday Train Show: model trains past landmarks made of bark and leaves.", 40.8623, -73.88),
  spot("Bronx Zoo", "lights", "Select nights through Jan 3", "Holiday Lights: lantern animals across the zoo.", 40.8506, -73.877),
  spot("Morris Park", "tree", "Lit now", "The Morris Park tree at Loreto Playground.", 40.848, -73.856),
  spot("Bell Tower Park", "tree", "Lit now", "Riverdale's tree by the bell tower.", 40.889, -73.908),
  spot("Snug Harbor", "lights", "Through Jan 10", "The Winter Lantern Festival on Staten Island.", 40.6433, -74.1023),
  spot("Tappen Park", "tree", "Lit now", "Stapleton's holiday tree.", 40.6268, -74.0766),
  spot("Tottenville", "show", "Dec 12", "The Santa Parade down Amboy Road.", 40.512, -74.238),
];

export function holidayNear(gx: number, gy: number, r2 = 3): HolidaySpot | null {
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
