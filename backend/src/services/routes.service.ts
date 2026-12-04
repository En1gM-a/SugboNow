// Road routes between two of the signed-in user's places (GET /api/routes),
// and the one-time TomTom route fetch when a first-time user adds their first trip.

import { fetchTomtomRoute, type RoadRoute } from "../integrations/tomtom";
import type { AlertRow, PlaceRouteRow, RequestUser, RouteTraffic } from "../types";
import { notFound } from "../utils/errors";
import { boundsAround, type LatLng } from "../utils/geo";
import type { Logger } from "../utils/logger";
import { addHours } from "../utils/time";
import type { AlertsRepository } from "./alerts.repository";
import { UPCOMING_HOURS } from "./alerts.service";
import type { LocationsRepository } from "./locations.repository";
import { ROUTE_ALERT_M, ROUTE_ALERT_TYPES, compareAlerts, isOnRoute } from "./matching.service";
import type { PlaceRouteMeta, RoutePair, RoutesRepository } from "./routes.repository";
import { colorRoute, type TrafficFlowService } from "./trafficFlow.service";

// Interactive timeout for the one-time first-trip fetch; longer waits shouldn't
// stall onboarding, and the scheduled ingestRoutes job retries at :20 or :50.
const INITIAL_ROUTE_TIMEOUT_MS = 6_000;

// About 10 cm: a place that moved further than this needs a new route.
const SAME_POINT = 1e-6;

const samePoint = (lat: number, lng: number, point: LatLng) =>
  Math.abs(lat - point.lat) < SAME_POINT && Math.abs(lng - point.lng) < SAME_POINT;

// True when the route was fetched for the places where they are now.
export function routeFitsPlaces(route: PlaceRouteMeta, origin: LatLng, destination: LatLng): boolean {
  return samePoint(route.origin_lat, route.origin_lng, origin) && samePoint(route.destination_lat, route.destination_lng, destination);
}

// Build a place_routes row from a TomTom response and the places' current coordinates.
export function toPlaceRouteRow(pair: RoutePair, allowCclex: boolean, route: RoadRoute, now: Date): PlaceRouteRow {
  return {
    origin_location_id: pair.origin.id,
    destination_location_id: pair.destination.id,
    allow_cclex: allowCclex,
    origin_lat: pair.origin.lat,
    origin_lng: pair.origin.lng,
    destination_lat: pair.destination.lat,
    destination_lng: pair.destination.lng,
    distance_m: route.distanceM,
    travel_s: route.travelS,
    uses_cclex: route.usesCclex,
    line: route.line,
    fetched_at: now.toISOString(),
  };
}

export interface InitialRouteFetcherDeps {
  apiKey?: string;
  claim(userId: string, at: Date): Promise<boolean>;
  save(route: PlaceRouteRow): Promise<void>;
  fetchRoute?: (apiKey: string, from: LatLng, to: LatLng, options: { allowCclex: boolean; timeoutMs?: number }) => Promise<RoadRoute>;
  logger: Logger;
  now?: () => Date;
}

// Fetches TomTom road routes once for a first-time user's first weekly trip so
// traffic on their route shows immediately after sign-up. Never throws: if the
// claim or TomTom fails, the trip stays saved and ingestRoutes fills it later.
export function createInitialRouteFetcher(deps: InitialRouteFetcherDeps) {
  const fetchRoute = deps.fetchRoute ?? fetchTomtomRoute;
  const now = deps.now ?? (() => new Date());

  return async function fetchInitialRoute(userId: string, pair: RoutePair): Promise<void> {
    if (!deps.apiKey) return;
    const at = now();
    try {
      if (!(await deps.claim(userId, at))) return;
      const withCclex = toPlaceRouteRow(
        pair,
        true,
        await fetchRoute(deps.apiKey, pair.origin, pair.destination, { allowCclex: true, timeoutMs: INITIAL_ROUTE_TIMEOUT_MS }),
        at,
      );
      await deps.save(withCclex);

      if (withCclex.uses_cclex) {
        const withoutCclex = toPlaceRouteRow(
          pair,
          false,
          await fetchRoute(deps.apiKey, pair.origin, pair.destination, { allowCclex: false, timeoutMs: INITIAL_ROUTE_TIMEOUT_MS }),
          at,
        );
        await deps.save(withoutCclex);
      } else {
        // The fastest route doesn't cross CCLEX, so it's also the route that avoids it.
        await deps.save({ ...withCclex, allow_cclex: false });
      }
      deps.logger.info("Fetched initial TomTom route for first-time trip", {
        userId,
        originId: pair.origin.id,
        destinationId: pair.destination.id,
        usesCclex: withCclex.uses_cclex,
      });
    } catch (error) {
      deps.logger.warn("Initial TomTom route fetch failed; ingestRoutes will retry", {
        userId,
        originId: pair.origin.id,
        destinationId: pair.destination.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
}

export type InitialRouteFetcher = ReturnType<typeof createInitialRouteFetcher>;

// A route with the current traffic along it and the traffic alerts on it.
export interface RouteOnTheWay extends PlaceRouteRow {
  traffic: RouteTraffic[];
  alerts: AlertRow[];
}

export interface RoutesBetween {
  from: string;
  to: string;
  withCclex: RouteOnTheWay | null;
  withoutCclex: RouteOnTheWay | null;
}

export interface RoutesServiceDeps {
  routes: RoutesRepository;
  locations: LocationsRepository;
  alerts: Pick<AlertsRepository, "listActive">;
  flow: TrafficFlowService;
  now?: () => Date;
}

export function createRoutesService({ routes, locations, alerts, flow, now = () => new Date() }: RoutesServiceDeps) {
  return {
    async between(user: RequestUser, fromId: string, toId: string): Promise<RoutesBetween> {
      // The places and the routes between them are read together. Asking for the
      // routes before the places are known to be the user's is safe: Row Level
      // Security only returns routes that start at one of their own places.
      const [owned, rows] = await Promise.all([
        locations.findOwned(user, [fromId, toId]),
        fromId === toId ? [] : routes.between(user, fromId, toId),
      ]);
      const from = owned.find((place) => place.id === fromId);
      const to = owned.find((place) => place.id === toId);
      if (!from || !to) throw notFound("Place not found.");
      // A route saved before a place moved is out of date until the job fetches it again.
      const pick = (allowCclex: boolean) =>
        rows.find((row) => row.allow_cclex === allowCclex && routeFitsPlaces(row, from, to)) ?? null;
      const withCclex = pick(true);
      const withoutCclex = pick(false);
      if (!withCclex && !withoutCclex) return { from: fromId, to: toId, withCclex: null, withoutCclex: null };

      // The same window as GET /api/alerts: active now or starting soon. Only alerts
      // inside the box around the two lines are read: an alert on a route is within
      // ROUTE_ALERT_M of its line, and the box is twice that wide to be safe.
      const current = now();
      const lines = [withCclex, withoutCclex].flatMap((row) => (row ? [row.line] : []));
      const [active, traffic] = await Promise.all([
        alerts.listActive({
          now: current,
          startsBefore: addHours(current, UPCOMING_HOURS),
          types: ROUTE_ALERT_TYPES,
          within: boundsAround(lines, 2 * ROUTE_ALERT_M),
          limit: 200,
        }),
        flow.current(),
      ]);
      const onTheWay = (row: PlaceRouteRow | null): RouteOnTheWay | null =>
        row && {
          ...row,
          traffic: traffic ? colorRoute(row.line, traffic.lines) : [],
          alerts: active.filter((alert) => isOnRoute(alert, row.line)).sort(compareAlerts),
        };
      return { from: fromId, to: toId, withCclex: onTheWay(withCclex), withoutCclex: onTheWay(withoutCclex) };
    },
  };
}

export type RoutesService = ReturnType<typeof createRoutesService>;
