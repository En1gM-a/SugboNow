// Every city and municipality of Cebu province (53), Metro Cebu's nine first.
// Slugs are stable keys used by profiles.city, weather_snapshots.area_slug and
// the /api/areas list.
//
// Coordinates are town centres (WGS84; outside Metro Cebu, OpenStreetMap's town
// point). They are used to poll weather, to place area-level news on the map,
// and to match it to saved places; they are not boundaries.

export interface CebuArea {
  slug: string;
  name: string;
  lat: number;
  lng: number;
  // How the area is written in news text.
  aliases: RegExp[];
}

export const CEBU_AREAS: readonly CebuArea[] = [
  { slug: "cebu_city", name: "Cebu City", lat: 10.3157, lng: 123.8854, aliases: [/\bcebu city\b/i] },
  { slug: "mandaue_city", name: "Mandaue City", lat: 10.3236, lng: 123.9223, aliases: [/\bmandaue\b/i] },
  { slug: "lapu_lapu_city", name: "Lapu-Lapu City", lat: 10.3103, lng: 123.9494, aliases: [/\blapu[- ]?lapu\b/i, /\bmactan\b/i] },
  { slug: "talisay_city", name: "Talisay City", lat: 10.2447, lng: 123.8494, aliases: [/\btalisay\b/i] },
  { slug: "consolacion", name: "Consolacion", lat: 10.3766, lng: 123.9573, aliases: [/\bconsolacion\b/i] },
  { slug: "liloan", name: "Liloan", lat: 10.3994, lng: 123.9985, aliases: [/\blilo-?an\b/i] },
  { slug: "minglanilla", name: "Minglanilla", lat: 10.2449, lng: 123.7962, aliases: [/\bminglanilla\b/i] },
  { slug: "naga_city", name: "Naga City", lat: 10.2093, lng: 123.758, aliases: [/\bnaga\b/i] },
  { slug: "cordova", name: "Cordova", lat: 10.2522, lng: 123.9496, aliases: [/\bcordova\b/i] },
  // The rest of the province. No news aliases: many share a name with places elsewhere
  // (San Francisco, Medellin, Santa Fe), so news matching stays with Metro Cebu's names.
  { slug: "alcantara", name: "Alcantara", lat: 9.9702, lng: 123.4029, aliases: [] },
  { slug: "alcoy", name: "Alcoy", lat: 9.7087, lng: 123.5074, aliases: [] },
  { slug: "alegria", name: "Alegria", lat: 9.7294, lng: 123.3397, aliases: [] },
  { slug: "aloguinsan", name: "Aloguinsan", lat: 10.2225, lng: 123.5485, aliases: [] },
  { slug: "argao", name: "Argao", lat: 9.8814, lng: 123.6086, aliases: [] },
  { slug: "asturias", name: "Asturias", lat: 10.5677, lng: 123.716, aliases: [] },
  { slug: "badian", name: "Badian", lat: 9.8701, lng: 123.399, aliases: [] },
  { slug: "balamban", name: "Balamban", lat: 10.5048, lng: 123.7131, aliases: [] },
  { slug: "bantayan", name: "Bantayan", lat: 11.1667, lng: 123.7189, aliases: [] },
  { slug: "barili", name: "Barili", lat: 10.1165, lng: 123.5094, aliases: [] },
  { slug: "bogo_city", name: "Bogo City", lat: 11.0513, lng: 124.0035, aliases: [] },
  { slug: "boljoon", name: "Boljoon", lat: 9.6289, lng: 123.48, aliases: [] },
  { slug: "borbon", name: "Borbon", lat: 10.8379, lng: 124.0306, aliases: [] },
  { slug: "carcar_city", name: "Carcar City", lat: 10.1056, lng: 123.6407, aliases: [] },
  { slug: "carmen", name: "Carmen", lat: 10.5873, lng: 124.0181, aliases: [] },
  { slug: "catmon", name: "Catmon", lat: 10.7238, lng: 124.0138, aliases: [] },
  { slug: "compostela", name: "Compostela", lat: 10.4538, lng: 124.0127, aliases: [] },
  { slug: "daanbantayan", name: "Daanbantayan", lat: 11.2503, lng: 123.9991, aliases: [] },
  { slug: "dalaguete", name: "Dalaguete", lat: 9.7619, lng: 123.5334, aliases: [] },
  { slug: "danao_city", name: "Danao City", lat: 10.5196, lng: 124.0271, aliases: [] },
  { slug: "dumanjug", name: "Dumanjug", lat: 10.0584, lng: 123.4352, aliases: [] },
  { slug: "ginatilan", name: "Ginatilan", lat: 9.5699, lng: 123.3124, aliases: [] },
  { slug: "madridejos", name: "Madridejos", lat: 11.2962, lng: 123.7329, aliases: [] },
  { slug: "malabuyoc", name: "Malabuyoc", lat: 9.6506, lng: 123.3244, aliases: [] },
  { slug: "medellin", name: "Medellin", lat: 11.1284, lng: 123.9616, aliases: [] },
  { slug: "moalboal", name: "Moalboal", lat: 9.9372, lng: 123.3922, aliases: [] },
  { slug: "oslob", name: "Oslob", lat: 9.5205, lng: 123.4335, aliases: [] },
  { slug: "pilar", name: "Pilar", lat: 10.8067, lng: 124.5652, aliases: [] },
  { slug: "pinamungajan", name: "Pinamungajan", lat: 10.27, lng: 123.584, aliases: [] },
  { slug: "poro", name: "Poro", lat: 10.6288, lng: 124.4073, aliases: [] },
  { slug: "ronda", name: "Ronda", lat: 10.0012, lng: 123.4093, aliases: [] },
  { slug: "samboan", name: "Samboan", lat: 9.5284, lng: 123.3065, aliases: [] },
  { slug: "san_fernando", name: "San Fernando", lat: 10.1629, lng: 123.7074, aliases: [] },
  { slug: "san_francisco", name: "San Francisco", lat: 10.6459, lng: 124.3818, aliases: [] },
  { slug: "san_remigio", name: "San Remigio", lat: 11.0836, lng: 123.9366, aliases: [] },
  { slug: "santa_fe", name: "Santa Fe", lat: 11.1538, lng: 123.8069, aliases: [] },
  { slug: "santander", name: "Santander", lat: 9.4171, lng: 123.3352, aliases: [] },
  { slug: "sibonga", name: "Sibonga", lat: 10.0174, lng: 123.6205, aliases: [] },
  { slug: "sogod", name: "Sogod", lat: 10.7472, lng: 124.0045, aliases: [] },
  { slug: "tabogon", name: "Tabogon", lat: 10.9399, lng: 124.0277, aliases: [] },
  { slug: "tabuelan", name: "Tabuelan", lat: 10.8229, lng: 123.8724, aliases: [] },
  { slug: "toledo_city", name: "Toledo City", lat: 10.3749, lng: 123.6344, aliases: [] },
  { slug: "tuburan", name: "Tuburan", lat: 10.7285, lng: 123.8254, aliases: [] },
  { slug: "tudela", name: "Tudela", lat: 10.6363, lng: 124.47, aliases: [] },
];

export function getArea(slug: string): CebuArea | undefined {
  return CEBU_AREAS.find((area) => area.slug === slug);
}

// The area mentioned first in the text (a news dateline usually comes first).
export function findAreaInText(text: string): CebuArea | undefined {
  let best: { area: CebuArea; index: number } | undefined;
  for (const area of CEBU_AREAS) {
    for (const alias of area.aliases) {
      const index = text.search(alias);
      if (index >= 0 && (!best || index < best.index)) best = { area, index };
    }
  }
  return best?.area;
}

// True when the text is about Cebu: it names Cebu or a Metro Cebu area.
export function mentionsCebu(text: string): boolean {
  return /\bcebu(ano|anos)?\b/i.test(text) || findAreaInText(text) !== undefined;
}
