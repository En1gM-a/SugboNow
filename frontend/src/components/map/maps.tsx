// Every Leaflet map in the app. This module (and Leaflet itself) loads only through ./LazyMaps, so pages without a
// map never download it (handoff <performance>). The browser talks only to OpenStreetMap's tile servers.

import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AttributionControl, CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { Icon } from '@/components/icons/Icon';
import { ICON_PATHS } from '@/components/icons/paths';
import { getDisplay, useDisplay } from '@/lib/display';
import { CEBU_CENTER, KIND_META } from '@/lib/places';
import type { Alert, LocationKind, RouteTrafficStretch, TrafficFlowResponse, TrafficLevel, Weather } from '@/types/api';
import { cx } from '@/utils/cx';
import { rainStep, SEVERITY_COLOR, TRAFFIC_COLOR, TRAFFIC_LEVELS } from './mapTokens';

type Lines = Array<Array<[number, number]>>;

/** Groups a route's traffic stretches by level, so each level is one polyline however many stretches it has. */
function stretchesByLevel(stretches: RouteTrafficStretch[]): Record<TrafficLevel, Lines> {
  const out: Record<TrafficLevel, Lines> = { heavy: [], medium: [], free: [] };
  for (const s of stretches) if (s.level && s.line.length > 1) out[s.level].push(s.line);
  return out;
}

/** Roads by traffic level, one canvas polyline per level, slower drawn on top. Not interactive, so taps reach the dots. */
function TrafficLines({ lines, weight, opacity }: { lines: Record<TrafficLevel, Lines>; weight: number; opacity: number }) {
  return (
    <>
      {TRAFFIC_LEVELS.map((level) =>
        lines[level].length > 0 ? (
          <Polyline
            key={level}
            positions={lines[level]}
            interactive={false}
            pathOptions={{ color: TRAFFIC_COLOR[level], weight, opacity, lineCap: 'round', lineJoin: 'round' }}
          />
        ) : null,
      )}
    </>
  );
}

const CEBU: [number, number] = [CEBU_CENTER.lat, CEBU_CENTER.lng];
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** The options every map shares. The scroll wheel zooms (see WheelZoom). Still mode turns off Leaflet's own zoom and fade animations. */
function useMapOptions() {
  const { still } = useDisplay();
  return { preferCanvas: true, scrollWheelZoom: true, attributionControl: false, zoomAnimation: !still, fadeAnimation: !still, markerZoomAnimation: !still, className: 'map-fill' };
}

function Tiles({ credit = OSM_CREDIT }: { credit?: string }) {
  return <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution={credit} maxZoom={19} />;
}

/**
 * The scroll wheel zooms the map, except while the page itself is scrolling: a scroll that carries the map under the
 * pointer keeps scrolling the page instead of getting stuck zooming the map.
 */
function WheelZoom() {
  const map = useMap();
  useEffect(() => {
    let settle = 0;
    const onScroll = () => {
      map.scrollWheelZoom.disable();
      window.clearTimeout(settle);
      settle = window.setTimeout(() => map.scrollWheelZoom.enable(), 400);
    };
    // Capture hears the app's own scrolling panels too, not just the window.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.clearTimeout(settle);
    };
  }, [map]);
  return null;
}

/** Leaflet only tracks the window; this also covers a tab or sheet changing the map's size. */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function placeIcon(kind: LocationKind, label: string) {
  return L.divIcon({
    className: 'map-pin',
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    html: `<span role="img" aria-label="${escapeHtml(label)}"><svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true"><path d="M18 43s15-13 15-25A15 15 0 0 0 3 18c0 12 15 25 15 25Z" fill="#14213D" stroke="#fff" stroke-width="2"/></svg><svg class="map-pin-glyph" width="18" height="18" viewBox="0 0 256 256" fill="#FFC233" aria-hidden="true"><path d="${ICON_PATHS[KIND_META[kind].icon]}"/></svg></span>`,
  });
}

/** The places (and route) in view, or all of Metro Cebu when there are none: the map's starting view. */
function fitHome(map: L.Map, points: Array<[number, number]>, bottomInset: number) {
  const animate = !getDisplay().still;
  if (points.length === 0) map.setView(CEBU, 12, { animate });
  else if (points.length === 1) map.setView(points[0], 14, { animate });
  else map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [48, 56], paddingBottomRight: [48, 48 + bottomInset], maxZoom: 15, animate });
}

function FitBounds({ points, bottomInset = 0 }: { points: Array<[number, number]>; bottomInset?: number }) {
  const map = useMap();
  const key = points.map((p) => p.join(',')).join('|');
  useEffect(() => {
    if (points.length > 0) fitHome(map, points, bottomInset);
    // Only when the places themselves change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map, bottomInset]);
  return null;
}

// Cebu province, Bantayan to Santander and out to the Camotes, with a little margin.
const CEBU_BOUNDS = L.latLngBounds([9.3, 123.2], [11.4, 124.5]);
// Zoomed out past this, Cebu is too small to read.
const LOST_ZOOM = 9;

/**
 * "Back to Cebu", under the zoom buttons. It shows only when none of Cebu is in view or the map is zoomed out past it,
 * and puts the map back on its starting view.
 */
function BackToCebu({ onHome }: { onHome: (map: L.Map) => void }) {
  const map = useMap();
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    const control = new L.Control({ position: 'topleft' });
    control.onAdd = () => {
      const el = L.DomUtil.create('div', 'map-home');
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      return el;
    };
    control.addTo(map);
    const check = () => setLost(map.getZoom() < LOST_ZOOM || !map.getBounds().intersects(CEBU_BOUNDS));
    setBox(control.getContainer() ?? null);
    check();
    map.on('moveend', check);
    return () => {
      map.off('moveend', check);
      control.remove();
    };
  }, [map]);

  if (!box || !lost) return null;
  return createPortal(
    <button
      type="button"
      className="map-home-btn"
      onClick={() => {
        onHome(map);
        // The button goes away once the map is back, so keyboard focus moves to the map instead of being lost.
        map.getContainer().focus({ preventScroll: true });
      }}
    >
      <Icon name="map-pin" />
      Back to Cebu
    </button>,
    box,
  );
}

function FlyTo({ target }: { target: [number, number] | null }) {
  const map = useMap();
  const key = target?.join(',');
  useEffect(() => {
    if (!target) return;
    const zoom = Math.max(map.getZoom(), 14);
    if (getDisplay().still) map.setView(target, zoom, { animate: false });
    else map.flyTo(target, zoom, { duration: 0.4 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

export interface MapPlace {
  id: string;
  label: string;
  kind: LocationKind;
  lat: number;
  lng: number;
}

interface AlertsMapProps {
  alerts: Alert[];
  /** The user's places, shown as pins. The map fits itself to them when there are two or more. */
  places?: MapPlace[];
  /** The commute's origin and destination. Without `routeLine` there's no line, only the two places' pins. */
  route?: [MapPlace, MapPlace] | null;
  /** The commute's road route from GET /api/routes, drawn along the roads. Never a made-up line. */
  routeLine?: Array<[number, number]> | null;
  /** The road route's label, e.g. "about 28 min · 12.4 km". */
  routeLabel?: string;
  /** The road route in stretches by current traffic (GET /api/routes `traffic`). Empty or missing: the plain route color. */
  routeTraffic?: RouteTrafficStretch[];
  /** Traffic on every road (GET /api/traffic-flow), for All Cebu. */
  flow?: TrafficFlowResponse;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** An alert whose row is hovered or focused: its dot gets a lighter mango ring and is drawn above the others. */
  previewId?: string | null;
  /** Called as a mouse enters a dot (with its id) or leaves it (null), so the list can tint its row. */
  onPreview?: (id: string | null) => void;
  /** Describes the map for screen readers; the list beside it is the keyboard alternative. */
  label: string;
  /** Pixels at the bottom covered by the phone's sheet, so the fitted places stay in view. */
  bottomInset?: number;
  /** On phones the sheet covers the map's bottom edge, so the credit moves to the top. */
  creditPosition?: L.ControlPosition;
}

/** One alert's dot. A selected or previewed dot is redrawn on top, so a neighbour never hides its ring. */
function AlertDot({ alert, selected, previewed, onSelect, onPreview }: { alert: Alert; selected: boolean; previewed: boolean; onSelect?: (id: string) => void; onPreview?: (id: string | null) => void }) {
  const dot = useRef<L.CircleMarker>(null);
  const raised = selected || previewed;
  useEffect(() => {
    if (raised) dot.current?.bringToFront();
  }, [raised]);
  const base = alert.severity === 'high' ? 10 : 8;
  const handlers: L.LeafletEventHandlerFnMap = {};
  if (onSelect) handlers.click = () => onSelect(alert.id);
  if (onPreview) {
    handlers.mouseover = () => onPreview(alert.id);
    handlers.mouseout = () => onPreview(null);
  }
  return (
    <CircleMarker
      ref={dot}
      center={[alert.lat as number, alert.lng as number]}
      radius={selected ? 13 : previewed ? base + 2 : base}
      pathOptions={{ color: selected || previewed ? '#FFC233' : '#FFFFFF', weight: selected ? 4 : previewed ? 3 : 2, fillColor: SEVERITY_COLOR[alert.severity], fillOpacity: 0.95 }}
      eventHandlers={handlers}
    >
      <Tooltip direction="top" offset={[0, -8]}>
        {alert.title}
      </Tooltip>
    </CircleMarker>
  );
}

/** Alerts as circle markers colored by severity, drawn on one canvas, with the user's places as pins. */
export function AlertsMap({
  alerts,
  places = [],
  route,
  routeLine,
  routeLabel,
  routeTraffic,
  flow,
  selectedId,
  onSelect,
  previewId,
  onPreview,
  label,
  bottomInset = 0,
  creditPosition = 'bottomright',
}: AlertsMapProps) {
  const routeLevels = useMemo(() => (routeTraffic && routeTraffic.length > 0 ? stretchesByLevel(routeTraffic) : null), [routeTraffic]);
  const flowLevels = useMemo(() => (flow?.updatedAt ? { heavy: flow.heavy, medium: flow.medium, free: flow.free } : null), [flow]);
  const options = useMapOptions();
  const located = useMemo(() => alerts.filter((a) => a.lat !== null && a.lng !== null), [alerts]);
  const selected = located.find((a) => a.id === selectedId);
  const road = route && routeLine && routeLine.length > 1 ? routeLine : null;
  // A road route can bend well outside the box around its two ends (across to Mactan, say), so the map fits it too.
  const points = useMemo<Array<[number, number]>>(
    () => (places.length >= 2 ? [...places.map((p): [number, number] => [p.lat, p.lng]), ...(road ?? [])] : []),
    [places, road],
  );
  // Its tolerance widens each alert dot's tap area to about 44px without drawing it bigger.
  const renderer = useMemo(() => L.canvas({ tolerance: 12 }), []);
  // The map stays light in both modes (only dimmed in dark mode), so the route is one blue over a white outline that sets
  // it off the road under it. With traffic colors on, the stretches TomTom has no speed for go neutral gray.
  const routeColor = routeLevels ? '#6B7686' : '#1E5AA8';
  const routeEdge = '#FFFFFF';

  return (
    <div className="map-fill" role="region" aria-label={label}>
      <MapContainer center={CEBU} zoom={12} renderer={renderer} {...options}>
        <Tiles credit={`${OSM_CREDIT} · Traffic data &copy; TomTom`} />
        <AttributionControl prefix={false} position={creditPosition} />
        <AutoResize />
        <WheelZoom />
        <FitBounds points={points} bottomInset={bottomInset} />
        <BackToCebu onHome={(map) => fitHome(map, points, bottomInset)} />
        {selected && <FlyTo target={[selected.lat as number, selected.lng as number]} />}
        {flowLevels && <TrafficLines lines={flowLevels} weight={3} opacity={0.8} />}
        {road && (
          <>
            <Polyline positions={road} interactive={false} pathOptions={{ color: routeEdge, weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }} />
            <Polyline positions={road} pathOptions={{ color: routeColor, weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }}>
              {routeLabel && (
                <Tooltip permanent direction="center" className="route-tip">
                  {routeLabel}
                </Tooltip>
              )}
            </Polyline>
            {routeLevels && <TrafficLines lines={routeLevels} weight={5} opacity={1} />}
          </>
        )}
        {located.map((alert) => (
          <AlertDot key={alert.id} alert={alert} selected={alert.id === selectedId} previewed={alert.id === previewId} onSelect={onSelect} onPreview={onPreview} />
        ))}
        {places.map((place) => (
          <Marker key={place.id} position={[place.lat, place.lng]} icon={placeIcon(place.kind, place.label)} keyboard={false}>
            <Tooltip direction="top" offset={[0, -40]}>
              {place.label}
            </Tooltip>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

// At the zoom that fits Metro Cebu the towns sit closer than their labels are wide, so each label shifts a little.
const LABEL_NUDGE: Record<string, [number, number]> = {
  cebu_city: [-52, 10],
  mandaue_city: [0, -34],
  lapu_lapu_city: [44, 14],
  consolacion: [10, -12],
  liloan: [50, 10],
  talisay_city: [24, 0],
};

function rainIcon(weather: Weather, hour: number, on: boolean) {
  const h = weather.hourly[hour] ?? weather.hourly[0];
  const chance = h?.chanceOfRain ?? weather.current.chanceOfRain;
  const temp = Math.round(h?.tempC ?? weather.current.tempC);
  const step = rainStep(chance);
  const [dx, dy] = LABEL_NUDGE[weather.area.slug] ?? [0, 0];
  return L.divIcon({
    className: cx('rain-pin', on && 'is-on'),
    iconSize: [96, 50],
    iconAnchor: [48 - dx, 25 - dy],
    html: `<span class="rain-pin-name">${escapeHtml(weather.area.name)}</span><span class="rain-pin-row"><b>${temp}°</b><i style="background:${step.background};color:${step.color}">${chance}%</i></span>`,
  });
}

/** Brings the chosen area into view when it's off the map, without changing the zoom. */
function KeepInView({ target }: { target: [number, number] | null }) {
  const map = useMap();
  const key = target?.join(',');
  useEffect(() => {
    if (target && !map.getBounds().contains(target)) map.panTo(target, { animate: !getDisplay().still });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

interface WeatherMapProps {
  areas: Weather[];
  /** Hours from now; the slider's deferred value. */
  hour: number;
  selected?: string;
  onSelect?: (slug: string) => void;
  center?: [number, number];
}

/** One label per area with its temperature and rain chance for the chosen hour. The slider restyles these; the map stays. */
export function WeatherMap({ areas, hour, selected, onSelect, center = [10.31, 123.9] }: WeatherMapProps) {
  const options = useMapOptions();
  const icons = useMemo(() => areas.map((w) => rainIcon(w, hour, w.area.slug === selected)), [areas, hour, selected]);
  const chosen = areas.find((w) => w.area.slug === selected);
  return (
    <div className="map-fill" role="region" aria-label="Map of Metro Cebu with the temperature and rain chance for each area">
      <MapContainer center={center} zoom={11} {...options}>
        <Tiles />
        <AttributionControl prefix={false} />
        <AutoResize />
        <WheelZoom />
        <KeepInView target={chosen ? [chosen.area.lat, chosen.area.lng] : null} />
        <BackToCebu onHome={(map) => map.setView(center, 11, { animate: !getDisplay().still })} />
        {areas.map((w, i) => (
          <Marker
            key={w.area.slug}
            position={[w.area.lat, w.area.lng]}
            icon={icons[i]}
            zIndexOffset={w.area.slug === selected ? 1000 : 0}
            title={`${w.area.name}: ${Math.round(w.hourly[hour]?.tempC ?? w.current.tempC)} degrees, ${w.hourly[hour]?.chanceOfRain ?? w.current.chanceOfRain}% chance of rain`}
            eventHandlers={onSelect ? { click: () => onSelect(w.area.slug) } : undefined}
          />
        ))}
      </MapContainer>
    </div>
  );
}

function ClickToPin({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(round5(e.latlng.lat), round5(e.latlng.lng)) });
  return null;
}

function Recenter({ lat, lng, jump, zoom }: { lat: number; lng: number; jump: number; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    if (jump > 0) map.setView([lat, lng], zoom, { animate: !getDisplay().still });
    // Only when the form asks to jump, not every time the pin moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump, map]);
  return null;
}

interface PinDropMapProps {
  lat: number;
  lng: number;
  kind: LocationKind;
  onChange: (lat: number, lng: number) => void;
  /** Raise it to move the map to the pin, e.g. after choosing a town. */
  jump?: number;
  /** How close that move zooms in: a street needs to be nearer than a town. */
  jumpZoom?: number;
  className?: string;
}

/**
 * Tap the map or drag the pin to set a place's coordinates. PlaceForm's search moves it too, from a built-in list of
 * places: the browser must not call a geocoding service. For keyboard users: pan with the arrow keys, then "Put the pin at the map's center".
 */
export function PinDropMap({ lat, lng, kind, onChange, jump = 0, jumpZoom = 14, className }: PinDropMapProps) {
  const [map, setMap] = useState<L.Map | null>(null);
  const options = useMapOptions();
  return (
    <>
      <div className={cx('map-box', className)}>
        <MapContainer ref={setMap} center={[lat, lng]} zoom={14} {...options}>
          <Tiles />
          <AttributionControl prefix={false} />
          <AutoResize />
          <WheelZoom />
          <ClickToPin onPick={onChange} />
          <Recenter lat={lat} lng={lng} jump={jump} zoom={jumpZoom} />
          <Marker
            position={[lat, lng]}
            icon={placeIcon(kind, 'Pinned place')}
            draggable
            keyboard={false}
            eventHandlers={{
              dragend: (e) => {
                const at = (e.target as L.Marker).getLatLng();
                onChange(round5(at.lat), round5(at.lng));
              },
            }}
          />
        </MapContainer>
      </div>
      <button
        type="button"
        className="btn btn-quiet pin-center"
        disabled={!map}
        onClick={() => {
          const at = map?.getCenter();
          if (at) onChange(round5(at.lat), round5(at.lng));
        }}
      >
        Put the pin at the map&apos;s center
      </button>
    </>
  );
}
