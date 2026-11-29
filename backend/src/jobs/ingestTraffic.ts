import { fetchTomtomFlow, fetchTomtomIncidents, incidentBoxAt, incidentToAlert, type TomtomIncident } from "../integrations/tomtom";
import type { AlertsRepository } from "../services/alerts.repository";
import type { TrafficFlowRepository } from "../services/trafficFlow.repository";
import { FLOW_AREAS, FLOW_LEVELS, type FlowArea, type NewAlert, type TrafficFlowLines } from "../types";
import type { Job } from "./types";

// GitHub's timer and Supabase's both start this job, so a run within this long of the
// last saved Metro Cebu flow does nothing: it would spend the month's incident requests
// and tiles twice.
const FLOW_MIN_AGE_MS = 10 * 60_000;
// The rest of Cebu's flow is fetched again once it is this old, so every hour.
const REST_OF_CEBU_MIN_AGE_MS = 55 * 60_000;

const AREA_NAMES: Record<FlowArea, string> = { metro_cebu: "Metro Cebu", rest_of_cebu: "the rest of Cebu" };

export interface IngestTrafficDeps {
  apiKey?: string;
  alerts: Pick<AlertsRepository, "upsert">;
  flow?: Pick<TrafficFlowRepository, "fetchedAt" | "save">;
  fetchIncidents?: (apiKey: string, bbox: string) => Promise<TomtomIncident[]>;
  fetchFlow?: (apiKey: string, area: FlowArea) => Promise<TrafficFlowLines>;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

// TomTom traffic incidents across Cebu → alerts, one box a run, and the traffic flow on
// every road (GET /api/traffic-flow, route colors).
export function createIngestTrafficJob(deps: IngestTrafficDeps): Job {
  const fetchIncidents = deps.fetchIncidents ?? fetchTomtomIncidents;
  const fetchFlow = deps.fetchFlow ?? fetchTomtomFlow;
  return {
    name: "ingestTraffic",
    schedule: "*/15 5-22 * * *", // every 15 minutes, 05:00–22:45
    description: "TomTom traffic incidents and flow across Cebu",
    async run(now) {
      if (!deps.apiKey) return { status: "skipped", detail: "TOMTOM_API_KEY is not set" };
      const { apiKey, flow } = deps;
      // Only the time is read: reading the saved lines too would be about 400 KB a run.
      const ageMs = async (area: FlowArea) => {
        const fetchedAt = await flow?.fetchedAt(area);
        return fetchedAt ? now.getTime() - Date.parse(fetchedAt) : Number.POSITIVE_INFINITY;
      };
      if ((await ageMs("metro_cebu")) < FLOW_MIN_AGE_MS) return { status: "skipped", detail: "Another run fetched the traffic minutes ago" };

      const box = incidentBoxAt(now);
      let detail: string;
      let saved = 0;
      let failed = false;
      try {
        const incidents = await fetchIncidents(apiKey, box.bbox);
        const alerts = incidents
          .map((incident) => incidentToAlert(incident, now, box.keepMinutes))
          .filter((alert): alert is NewAlert => alert !== null);
        saved = await deps.alerts.upsert(alerts, { updateExisting: true });
        detail = `${incidents.length} incidents in ${box.name}, ${alerts.length} alerts`;
      } catch (error) {
        // The flow is still fetched: running out of incident requests mustn't stop the map's traffic too.
        failed = true;
        detail = `incidents in ${box.name} failed: ${reason(error)}`;
      }
      if (!flow) return { status: failed ? "failed" : "ok", detail, saved };

      // A flow failure fails the run too, so it shows.
      try {
        const fetched: string[] = [];
        for (const area of FLOW_AREAS) {
          if (area === "rest_of_cebu" && (await ageMs(area)) < REST_OF_CEBU_MIN_AGE_MS) continue;
          const lines = await fetchFlow(apiKey, area);
          await flow.save(area, lines, now);
          fetched.push(`${FLOW_LEVELS.reduce((total, level) => total + lines[level].length, 0)} road lines in ${AREA_NAMES[area]}`);
        }
        return { status: failed ? "failed" : "ok", detail: `${detail}; traffic flow on ${fetched.join(" and ")}`, saved };
      } catch (error) {
        return { status: "failed", detail: `${detail}; traffic flow failed: ${reason(error)}`, saved };
      }
    },
  };
}
