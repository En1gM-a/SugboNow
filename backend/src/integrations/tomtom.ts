// TomTom Traffic, one key for all three: incidents (Incident Details v5), road routes
// (Routing v1) and the speed on every road (Vector Flow Tiles v4). Free tier, per month,
// with no card (docs.tomtom.com/pricing, checked 2026-11-28): 2,500 incident requests,
// 20,000 routes and 200,000 tiles.

import type { AlertSeverity, AlertType, FlowArea, FlowLevel, NewAlert, TrafficFlowLines } from "../types";
import { nearestArea, round5, simplifyLine, type LatLng, type LatLngPair } from "../utils/geo";
import { addMinutes } from "../utils/time";
import { readVectorTile } from "../utils/vectorTile";
import { fetchBytes, fetchJson, IntegrationError } from "./http";

export const TOMTOM_SOURCE = "tomtom";

// ---------------------------------------------------------------------------
// Incidents. A box can be at most 10,000 km², so Cebu takes three, and 2,500 requests a
// month allow one a run (the traffic job runs 72 times a day). So each run asks about one
// box in turn: the central one, with Metro Cebu, every 30 minutes, and the north and the
// south every hour. Every incident becomes an alert; minor slowdowns are low severity, so
// they sort last.
// ---------------------------------------------------------------------------

export interface IncidentBox {
  name: string;
  bbox: string; // minLon,minLat,maxLon,maxLat
}

// Metro Cebu, Toledo to Danao and Carcar to Moalboal.
const CENTRAL: IncidentBox = { name: "central Cebu", bbox: "123.30,9.95,124.10,10.60" };
// Asturias and Carmen to Daanbantayan, with Bantayan, Malapascua and Camotes.
const NORTH: IncidentBox = { name: "northern Cebu", bbox: "123.65,10.56,124.61,11.35" };
// Argao and Badian to Santander.
const SOUTH: IncidentBox = { name: "southern Cebu", bbox: "123.25,9.38,123.75,10.00" };
// The box asked about at :00, :15, :30 and :45. Manila is a whole 8 hours ahead of UTC,
// so its quarter hours are UTC's.
export const INCIDENT_TURNS = [CENTRAL, NORTH, CENTRAL, SOUTH];
const QUARTER_HOUR_MS = 15 * 60_000;

// This run's box, and how long its incidents stay shown when TomTom gives no end time:
// until the box comes round again, and 15 minutes more in case that run is late.
export function incidentBoxAt(now: Date): IncidentBox & { keepMinutes: number } {
  const box = INCIDENT_TURNS[Math.floor(now.getTime() / QUARTER_HOUR_MS) % INCIDENT_TURNS.length];
  const everyMinutes = (15 * INCIDENT_TURNS.length) / INCIDENT_TURNS.filter((turn) => turn === box).length;
  return { ...box, keepMinutes: everyMinutes + 15 };
}

const FIELDS =
  "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code,iconCategory},startTime,endTime,from,to,length,delay,roadNumbers}}}";

// TomTom iconCategory values used here.
const ACCIDENT = 1;
const JAM = 6;
const LANE_CLOSED = 7;
const ROAD_CLOSED = 8;
const ROAD_WORKS = 9;
const FLOODING = 11;

// magnitudeOfDelay: 0 unknown, 1 minor, 2 moderate, 3 major, 4 undefined (closures).
function severityFor(magnitudeOfDelay: number): AlertSeverity {
  if (magnitudeOfDelay >= 3) return "high";
  return magnitudeOfDelay === 2 ? "medium" : "low";
}

// When TomTom gives no end time, assume the incident lasts at least this long; the box's
// next turn extends it while TomTom still reports it.
const DEFAULT_DURATION_MINUTES = 60;

export interface TomtomIncident {
  type: "Feature";
  geometry: { type: "Point"; coordinates: number[] } | { type: "LineString"; coordinates: number[][] };
  properties: {
    id: string;
    iconCategory: number;
    magnitudeOfDelay: number;
    events?: Array<{ description: string; code: number; iconCategory: number }>;
    startTime?: string | null;
    endTime?: string | null;
    from?: string | null;
    to?: string | null;
    length?: number | null; // metres
    delay?: number | null; // seconds
    roadNumbers?: string[];
  };
}

// The point used to place the incident: a Point, or the middle of a line.
function incidentPoint(incident: TomtomIncident): LatLng | null {
  const coordinates =
    incident.geometry.type === "Point"
      ? incident.geometry.coordinates
      : incident.geometry.coordinates[Math.floor(incident.geometry.coordinates.length / 2)];
  if (!coordinates || coordinates.length < 2) return null;
  return { lng: coordinates[0], lat: coordinates[1] };
}

function classify(incident: TomtomIncident): { type: AlertType; severity: AlertSeverity } {
  const { iconCategory, magnitudeOfDelay } = incident.properties;
  switch (iconCategory) {
    case ROAD_CLOSED:
      return { type: "closure", severity: "high" };
    case FLOODING:
      return { type: "flood", severity: "high" };
    case ACCIDENT:
      // An accident blocks lanes even when TomTom reports little delay yet.
      return { type: "traffic", severity: magnitudeOfDelay >= 3 ? "high" : "medium" };
    case LANE_CLOSED:
    case ROAD_WORKS:
      return { type: "closure", severity: severityFor(magnitudeOfDelay) };
    default:
      return { type: "traffic", severity: severityFor(magnitudeOfDelay) };
  }
}

function describe(incident: TomtomIncident): { title: string; summary: string | null } {
  const { events, from, to, length, delay, iconCategory } = incident.properties;
  const event =
    events?.[0]?.description ?? (iconCategory === ROAD_CLOSED ? "Road closed" : iconCategory === JAM ? "Heavy traffic" : "Traffic incident");
  const title = from ? `${event} on ${from}` : event;
  const parts = [
    from && to ? `From ${from} to ${to}` : null,
    length ? `${(length / 1000).toFixed(1)} km` : null,
    delay && delay >= 60 ? `about ${Math.round(delay / 60)} min delay` : null,
  ].filter((part): part is string => Boolean(part));
  return { title, summary: parts.length > 0 ? parts.join(" · ") : null };
}

// Beyond this distance from every listed area, label the alert "Cebu" instead of a distant
// city (matches pagasa.ts and newsAlerts.ts; once PR #85's 53 towns land, every town matches).
const MAX_AREA_KM = 12;

// keepMinutes: how long until TomTom is asked about this incident's box again (incidentBoxAt).
export function incidentToAlert(incident: TomtomIncident, now: Date, keepMinutes: number): NewAlert | null {
  const point = incidentPoint(incident);
  if (!point || !isInCebu(point)) return null;
  const kind = classify(incident);
  const { title, summary } = describe(incident);
  const { startTime, endTime, id, iconCategory, magnitudeOfDelay, delay, length, roadNumbers } = incident.properties;
  const end = endTime ? new Date(endTime) : addMinutes(now, Math.max(DEFAULT_DURATION_MINUTES, keepMinutes));
  const nearest = nearestArea(point);
  return {
    source: TOMTOM_SOURCE,
    type: kind.type,
    severity: kind.severity,
    title,
    summary,
    lat: point.lat,
    lng: point.lng,
    areaName: nearest.distanceKm <= MAX_AREA_KM ? nearest.area.name : "Cebu",
    startsAt: startTime ?? now.toISOString(),
    // Still reported now, so keep it shown until its box is asked about again.
    endsAt: (end.getTime() < now.getTime() ? addMinutes(now, keepMinutes) : end).toISOString(),
    sourceUrl: null,
    imageUrl: null,
    fingerprint: `tomtom:${id}`,
    raw: { id, iconCategory, magnitudeOfDelay, delay: delay ?? null, length: length ?? null, roadNumbers: roadNumbers ?? [] },
  };
}

export async function fetchTomtomIncidents(apiKey: string, bbox: string): Promise<TomtomIncident[]> {
  const params = new URLSearchParams({
    key: apiKey,
    bbox,
    fields: FIELDS,
    language: "en-GB",
    timeValidityFilter: "present",
  });
  const response = await fetchJson<{ incidents: TomtomIncident[] }>(
    "TomTom",
    `https://api.tomtom.com/traffic/services/5/incidentDetails?${params}`,
  );
  return response.incidents ?? [];
}

// ---------------------------------------------------------------------------
// TomTom Routing API (v1, Calculate Route). The ingestRoutes job calls it only for new
// or moved places and weekly otherwise, so it uses few of the 20,000 a month.
// ---------------------------------------------------------------------------

export interface TomtomRouteResponse {
  routes?: Array<{
    summary: {
      lengthInMeters: number;
      travelTimeInSeconds: number;
      // With computeTravelTimeFor=all: the time with typical traffic for this hour.
      historicTrafficTravelTimeInSeconds?: number;
    };
    legs: Array<{ points: Array<{ latitude: number; longitude: number }> }>;
    // With sectionType=tollRoad: one TOLL_ROAD section per stretch of toll road.
    sections?: Array<{ sectionType: string; startPointIndex?: number; endPointIndex?: number }>;
  }>;
}

export interface RoadRoute {
  distanceM: number;
  // Typical car travel time, in seconds (historic traffic, not live).
  travelS: number;
  // CCLEX is Metro Cebu's only toll road, so a toll section means the route crosses it.
  usesCclex: boolean;
  line: LatLngPair[];
}

// The first route in TomTom's answer, with its line simplified for storage.
export function parseTomtomRoute(body: TomtomRouteResponse): RoadRoute | null {
  const route = body.routes?.[0];
  if (!route) return null;
  const points = route.legs.flatMap((leg) => leg.points.map((point): LatLngPair => [point.latitude, point.longitude]));
  if (points.length < 2) return null;
  return {
    distanceM: Math.round(route.summary.lengthInMeters),
    travelS: Math.round(route.summary.historicTrafficTravelTimeInSeconds ?? route.summary.travelTimeInSeconds),
    usesCclex: (route.sections ?? []).some((section) => section.sectionType === "TOLL_ROAD"),
    line: simplifyLine(points),
  };
}

// The fastest car route from one point to another. With allowCclex false it
// avoids toll roads, which in Metro Cebu means taking a bridge instead of CCLEX.
export async function fetchTomtomRoute(
  apiKey: string,
  from: LatLng,
  to: LatLng,
  options: { allowCclex: boolean; timeoutMs?: number },
): Promise<RoadRoute> {
  const params = new URLSearchParams({
    key: apiKey,
    travelMode: "car",
    routeType: "fastest",
    traffic: "false",
    computeTravelTimeFor: "all",
    sectionType: "tollRoad",
    routeRepresentation: "polyline",
  });
  if (!options.allowCclex) params.set("avoid", "tollRoads");
  const body = await fetchJson<TomtomRouteResponse>(
    "TomTom",
    `https://api.tomtom.com/routing/1/calculateRoute/${from.lat},${from.lng}:${to.lat},${to.lng}/json?${params}`,
    options.timeoutMs ? { timeoutMs: options.timeoutMs } : undefined,
  );
  const route = parseTomtomRoute(body);
  if (!route) throw new IntegrationError(TOMTOM_SOURCE, "TomTom returned no route");
  return route;
}

// ---------------------------------------------------------------------------
// Traffic Flow, Vector Flow Tiles (v4): the speed on every road, in two parts. Metro Cebu
// is 41 zoom-13 tiles, fetched every run. The rest of Cebu is 81 zoom-12 tiles, each the
// size of four zoom-13 ones, fetched every hour; TomTom shows fewer road categories at
// lower zooms, so there it is mostly the main roads. That is (41 × 72 + 81 × 18) × 31,
// about 137,000 of the 200,000 free tiles a month.
// ---------------------------------------------------------------------------

// Tiles fetched at once, to stay under TomTom's requests-per-second limit.
const FLOW_BATCH = 5;
// traffic_level is the current speed as a share of the road's free-flow speed.
const HEAVY_BELOW = 0.4;
const MEDIUM_BELOW = 0.75;

export interface TileId {
  z: number;
  x: number;
  y: number;
}

function tileAt(lat: number, lng: number, zoom: number): TileId {
  const n = 2 ** zoom;
  const radians = (lat * Math.PI) / 180;
  return {
    z: zoom,
    x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * n),
  };
}

// Every map tile covering a minLon,minLat,maxLon,maxLat box at one zoom.
export function tilesFor(bbox: string, zoom: number): TileId[] {
  const [minLng, minLat, maxLng, maxLat] = bbox.split(",").map(Number);
  const start = tileAt(maxLat, minLng, zoom);
  const end = tileAt(minLat, maxLng, zoom);
  const tiles: TileId[] = [];
  for (let x = start.x; x <= end.x; x++) {
    for (let y = start.y; y <= end.y; y++) tiles.push({ z: zoom, x, y });
  }
  return tiles;
}

// Metro Cebu: Naga City to Liloan, Talisay to Mactan (minLon,minLat,maxLon,maxLat).
export const METRO_CEBU_BBOX = "123.75,10.20,124.02,10.45";
// Open sea among Metro Cebu's 49 tiles: south of Talisay and Cordova, east of Liloan and Mactan.
const METRO_SEA = ["6913,3862", "6914,3862", "6915,3862", "6916,3862", "6917,3862", "6918,3862", "6918,3857", "6918,3858"];

// The rest of Cebu, zoom-12 tiles by row (y: [x, ...]). Each holds a named street, a barangay
// or a landmark, and none overlaps Metro Cebu's tiles, so no road is fetched twice.
// shortcut: picked once from OpenStreetMap (frontend/src/data/cebuPlaces.json, built 2026-11-25) without lone islets, and excluding Camotes (TomTom returns 0 features there at zoom 12); pick again if TomTom adds Camotes z12 flow or a road opens in a tile left out.
const REST_OF_CEBU_ROWS: Record<number, number[]> = {
  1918: [3455, 3457, 3458, 3459, 3460],
  1919: [3455, 3456, 3458, 3459],
  1920: [3454, 3455, 3456, 3458, 3459],
  1921: [3454, 3457, 3458, 3459],
  1922: [3457, 3458, 3459],
  1923: [3457, 3458, 3459],
  1924: [3456, 3457, 3458, 3459],
  1925: [3456, 3457, 3458, 3459],
  1926: [3455, 3456, 3457, 3458, 3459],
  1927: [3455, 3456, 3457, 3458, 3459],
  1928: [3455],
  1929: [3454, 3455],
  1930: [3453, 3454, 3455],
  1931: [3453, 3454, 3455],
  1932: [3452, 3453, 3454, 3455],
  1933: [3451, 3452, 3453, 3454],
  1934: [3451, 3452, 3453, 3454],
  1935: [3451, 3452, 3453, 3454],
  1936: [3451, 3452, 3453],
  1937: [3451, 3452, 3453],
  1938: [3450, 3451, 3452],
  1939: [3450, 3451, 3452],
  1940: [3450, 3451],
};

export const FLOW_TILES: Record<FlowArea, TileId[]> = {
  metro_cebu: tilesFor(METRO_CEBU_BBOX, 13).filter((tile) => !METRO_SEA.includes(`${tile.x},${tile.y}`)),
  rest_of_cebu: Object.entries(REST_OF_CEBU_ROWS).flatMap(([y, xs]) => xs.map((x) => ({ z: 12, x, y: Number(y) }))),
};

const METRO_TILE_KEYS = new Set(tilesFor(METRO_CEBU_BBOX, 13).map((tile) => `${tile.x},${tile.y}`));
const REST_TILE_KEYS = new Set(FLOW_TILES.rest_of_cebu.map((tile) => `${tile.x},${tile.y}`));
// Santander's south-tip tile (3450, 1940) crosses Tañon Strait onto Negros Oriental; Cebu
// stays east of 123.29°E there and north of 9.40°N.
const isNegrosSouth = (lat: number, lng: number) => lat < 9.4 || (lat < 9.55 && lng < 123.29);

// True when a point falls on Cebu province (main island, Mactan/Olango, Bantayan, Malapascua,
// or Camotes), keeping out neighbouring Negros, Bohol, and Leyte inside the rectangular boxes.
export function isInCebu(point: LatLng): boolean {
  if (isNegrosSouth(point.lat, point.lng)) return false;
  if (point.lat >= 10.58 && point.lat <= 10.85 && point.lng >= 124.25 && point.lng <= 124.6) return true;
  const metro = tileAt(point.lat, point.lng, 13);
  if (METRO_TILE_KEYS.has(`${metro.x},${metro.y}`)) return true;
  const rest = tileAt(point.lat, point.lng, 12);
  return REST_TILE_KEYS.has(`${rest.x},${rest.y}`);
}

// A point in a tile's own units (0..extent, y down) as [lat, lng].
export function tilePoint(tile: TileId, px: number, py: number, extent: number): LatLngPair {
  const n = 2 ** tile.z;
  const lng = ((tile.x + px / extent) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (tile.y + py / extent)) / n))) * 180) / Math.PI;
  return [round5(lat), round5(lng)];
}

export function flowLevel(trafficLevel: number, closed: boolean): FlowLevel {
  if (closed || trafficLevel < HEAVY_BELOW) return "heavy";
  return trafficLevel < MEDIUM_BELOW ? "medium" : "free";
}

// One flow tile's road lines with their levels. Roads without a speed (and any Negros lines
// caught by Santander's edge tile) are left out.
export function flowTileToLines(bytes: Uint8Array, tile: TileId): Array<{ level: FlowLevel; line: LatLngPair[] }> {
  const layer = readVectorTile(bytes).find((candidate) => candidate.name === "Traffic flow");
  if (!layer) return [];
  return layer.features.flatMap((feature) => {
    const trafficLevel = feature.properties.traffic_level;
    const closed = feature.properties.road_closure === true;
    if (typeof trafficLevel !== "number" && !closed) return [];
    const level = flowLevel(typeof trafficLevel === "number" ? trafficLevel : 0, closed);
    return feature.lines
      .filter((line) => line.length > 1)
      .map((line) => line.map(([px, py]) => tilePoint(tile, px, py, layer.extent)))
      .filter((line) => !line.some(([lat, lng]) => isNegrosSouth(lat, lng)))
      .map((line) => ({ level, line }));
  });
}

// Traffic on every road in one area that TomTom has a speed for. margin=0 cuts each
// road at the tile's edge, so neighbouring tiles don't repeat it.
export async function fetchTomtomFlow(apiKey: string, area: FlowArea): Promise<TrafficFlowLines> {
  const lines: TrafficFlowLines = { free: [], medium: [], heavy: [] };
  const params = new URLSearchParams({ key: apiKey, margin: "0" });
  const tiles = FLOW_TILES[area];
  for (let i = 0; i < tiles.length; i += FLOW_BATCH) {
    const batch = await Promise.all(
      tiles.slice(i, i + FLOW_BATCH).map(async (tile) => {
        const url = `https://api.tomtom.com/traffic/map/4/tile/flow/relative/${tile.z}/${tile.x}/${tile.y}.pbf?${params}`;
        return flowTileToLines(await fetchBytes("TomTom", url), tile);
      }),
    );
    for (const { level, line } of batch.flat()) lines[level].push(line);
  }
  return lines;
}
