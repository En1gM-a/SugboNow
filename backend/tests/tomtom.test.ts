import { describe, expect, it } from 'vitest';
import { INCIDENT_TURNS, incidentBoxAt, incidentToAlert, type TomtomIncident } from '../src/integrations/tomtom.js';

const now = new Date('2026-10-22T10:00:00Z');
// How long the central box's incidents last without word from TomTom (incidentBoxAt).
const KEEP = 45;

function incident(properties: Partial<TomtomIncident['properties']>, geometry?: TomtomIncident['geometry']): TomtomIncident {
  return {
    type: 'Feature',
    geometry: geometry ?? {
      type: 'LineString',
      coordinates: [
        [123.768, 10.2289],
        [123.7695, 10.2307],
        [123.7716, 10.2331],
      ],
    },
    properties: {
      id: 'TTI-1',
      iconCategory: 6,
      magnitudeOfDelay: 3,
      events: [{ description: 'Stationary traffic', code: 101, iconCategory: 6 }],
      startTime: '2026-10-22T09:46:30Z',
      endTime: '2026-10-22T14:17:30Z',
      from: 'N Bacalso Avenue',
      to: 'Upper Tulay Road',
      length: 1920.11,
      delay: 2749,
      roadNumbers: ['8'],
      ...properties,
    },
  };
}

describe('incidentToAlert', () => {
  it('turns a major jam into a high traffic alert placed at the middle of the line', () => {
    expect(incidentToAlert(incident({}), now, KEEP)).toEqual({
      source: 'tomtom',
      type: 'traffic',
      severity: 'high',
      title: 'Stationary traffic on N Bacalso Avenue',
      summary: 'From N Bacalso Avenue to Upper Tulay Road · 1.9 km · about 46 min delay',
      lat: 10.2307,
      lng: 123.7695,
      areaName: 'Naga City',
      startsAt: '2026-10-22T09:46:30Z',
      endsAt: '2026-10-22T14:17:30.000Z',
      sourceUrl: null,
      imageUrl: null,
      fingerprint: 'tomtom:TTI-1',
      raw: { id: 'TTI-1', iconCategory: 6, magnitudeOfDelay: 3, delay: 2749, length: 1920.11, roadNumbers: ['8'] },
    });
  });

  it('maps TomTom categories to alert types and severities', () => {
    const kind = (properties: Partial<TomtomIncident['properties']>) => {
      const alert = incidentToAlert(incident(properties), now, KEEP);
      return `${alert?.type}/${alert?.severity}`;
    };
    expect(kind({ iconCategory: 8, magnitudeOfDelay: 4, events: [] })).toBe('closure/high');
    expect(kind({ iconCategory: 11, magnitudeOfDelay: 0 })).toBe('flood/high');
    expect(kind({ iconCategory: 1, magnitudeOfDelay: 1 })).toBe('traffic/medium');
    expect(kind({ iconCategory: 7, magnitudeOfDelay: 1 })).toBe('closure/low');
    expect(kind({ iconCategory: 6, magnitudeOfDelay: 2 })).toBe('traffic/medium');
    expect(kind({ iconCategory: 6, magnitudeOfDelay: 1 })).toBe('traffic/low');
  });

  it('names a closure without event text', () => {
    const alert = incidentToAlert(incident({ iconCategory: 8, magnitudeOfDelay: 4, events: [] }, { type: 'Point', coordinates: [123.9, 10.31] }), now, KEEP);
    expect(alert?.title).toBe('Road closed on N Bacalso Avenue');
    expect(alert).toMatchObject({ lat: 10.31, lng: 123.9 });
  });

  it('keeps an incident active until its box is asked about again', () => {
    expect(incidentToAlert(incident({ endTime: null }), now, KEEP)?.endsAt).toBe('2026-10-22T11:00:00.000Z');
    expect(incidentToAlert(incident({ endTime: '2026-10-22T09:00:00Z' }), now, KEEP)?.endsAt).toBe('2026-10-22T10:45:00.000Z');
    // The north and south boxes come round every hour.
    expect(incidentToAlert(incident({ endTime: null }), now, 75)?.endsAt).toBe('2026-10-22T11:15:00.000Z');
    expect(incidentToAlert(incident({ endTime: '2026-10-22T09:00:00Z' }), now, 75)?.endsAt).toBe('2026-10-22T11:15:00.000Z');
  });

  it('skips incidents without a location', () => {
    expect(incidentToAlert(incident({}, { type: 'LineString', coordinates: [] }), now, KEEP)).toBeNull();
  });

  it('drops incidents in neighbouring provinces outside Cebu, while keeping all parts of Cebu', () => {
    const at = (lng: number, lat: number) =>
      incidentToAlert(incident({}, { type: 'Point', coordinates: [lng, lat] }), now, KEEP);
    // Inside the three rectangular boxes, outside Cebu province:
    expect(at(124.607, 11.006)).toBeNull(); // Ormoc, Leyte
    expect(at(124.434, 10.924)).toBeNull(); // Isabel, Leyte
    expect(at(123.963, 9.952)).toBeNull(); // Tubigon, Bohol
    expect(at(123.325, 10.335)).toBeNull(); // Vallehermoso, Negros
    expect(at(123.235, 9.413)).toBeNull(); // San Jose, Negros
    // Cebu edges and islands stay:
    for (const [lng, lat] of [
      [124.5652, 10.8067], // Pilar, Camotes
      [124.3818, 10.6459], // San Francisco, Camotes
      [124.113, 11.329], // Malapascua
      [123.727, 11.2703], // Madridejos, Bantayan
      [124.054, 10.26], // Olango
      [123.335, 9.418], // Santander
    ]) {
      expect(at(lng, lat)).not.toBeNull();
    }
  });

  it('labels distant province incidents as Cebu instead of a faraway Metro Cebu city', () => {
    const labelAt = (lng: number, lat: number) =>
      incidentToAlert(incident({}, { type: 'Point', coordinates: [lng, lat] }), now, KEEP)?.areaName;
    expect(labelAt(123.9, 10.31)).toBe('Cebu City');
    // Before PR #85 merges, Moalboal falls back to "Cebu" instead of "Naga City"; after PR #85 it is "Moalboal".
    const moalboal = labelAt(123.3961, 9.9397);
    expect(moalboal).not.toBe('Naga City');
    expect(['Cebu', 'Moalboal']).toContain(moalboal);
    // Remote highlands > 12 km from even all 53 towns stay "Cebu".
    expect(labelAt(123.8705, 10.5345)).toBe('Cebu');
  });
});

describe('incident boxes', () => {
  const corners = (bbox: string) => bbox.split(',').map(Number);

  it('asks about one box a run: the central one every 30 minutes, the north and the south every hour', () => {
    const at = (clock: string) => incidentBoxAt(new Date(`2026-10-22T${clock}:00+08:00`));
    expect(['07:00', '07:15', '07:30', '07:45'].map((clock) => at(clock).name)).toEqual(['central Cebu', 'northern Cebu', 'central Cebu', 'southern Cebu']);
    // A run that starts late still asks about its own quarter hour's box.
    expect(at('07:19').name).toBe('northern Cebu');
    expect([at('07:00').keepMinutes, at('07:15').keepMinutes, at('07:45').keepMinutes]).toEqual([45, 75, 75]);
  });

  it('covers every part of the province with boxes TomTom accepts', () => {
    // TomTom takes at most 10,000 km²: km north to south times km east to west at the middle.
    for (const { bbox } of new Set(INCIDENT_TURNS)) {
      const [west, south, east, north] = corners(bbox);
      const km = 111.195;
      expect((north - south) * km * (east - west) * km * Math.cos((((south + north) / 2) * Math.PI) / 180)).toBeLessThan(10_000);
    }
    const towns: Record<string, [number, number]> = {
      Malapascua: [11.329, 124.113],
      Madridejos: [11.2703, 123.727],
      Pilar: [10.8067, 124.5652],
      Poro: [10.6288, 124.4073],
      Tuburan: [10.7272, 123.825],
      Danao: [10.5208, 124.0272],
      Balamban: [10.5036, 123.7144],
      Olango: [10.26, 124.054],
      Carcar: [10.1061, 123.6402],
      Moalboal: [9.9397, 123.3961],
      Argao: [9.8786, 123.6093],
      Samboan: [9.5294, 123.3069],
      Santander: [9.418, 123.335],
    };
    const uncovered = Object.entries(towns).filter(
      ([, [lat, lng]]) =>
        !INCIDENT_TURNS.some(({ bbox }) => {
          const [west, south, east, north] = corners(bbox);
          return lat >= south && lat <= north && lng >= west && lng <= east;
        }),
    );
    expect(uncovered).toEqual([]);
  });
});
