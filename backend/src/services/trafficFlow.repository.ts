// public.traffic_flow: the latest TomTom traffic flow, one row per area (Metro Cebu and
// the rest of Cebu), each replaced by the traffic job and read by the API.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FlowArea, TrafficFlowLines, TrafficFlowRow } from "../types";
import { dbError } from "../utils/db";

export interface TrafficFlowRepository {
  // An area's saved flow. Given the `fetched_at` of a flow the caller already holds, null
  // when that is still the one saved, so its lines (Metro Cebu's are about 400 KB) aren't read again.
  get(area: FlowArea, heldFetchedAt?: string): Promise<TrafficFlowRow | null>;
  // When an area's saved flow was fetched, without reading its lines.
  fetchedAt(area: FlowArea): Promise<string | null>;
  save(area: FlowArea, lines: TrafficFlowLines, fetchedAt: Date): Promise<void>;
}

export function createTrafficFlowRepository(db: SupabaseClient): TrafficFlowRepository {
  return {
    async get(area, heldFetchedAt) {
      let query = db.from("traffic_flow").select("area, lines, fetched_at").eq("area", area);
      if (heldFetchedAt) query = query.neq("fetched_at", heldFetchedAt);
      const { data, error } = await query.maybeSingle();
      if (error) throw dbError(error);
      return (data as TrafficFlowRow | null) ?? null;
    },

    async fetchedAt(area) {
      const { data, error } = await db.from("traffic_flow").select("fetched_at").eq("area", area).maybeSingle();
      if (error) throw dbError(error);
      return (data as { fetched_at: string } | null)?.fetched_at ?? null;
    },

    async save(area, lines, fetchedAt) {
      const { error } = await db
        .from("traffic_flow")
        .upsert({ area, lines, fetched_at: fetchedAt.toISOString() }, { onConflict: "area" });
      if (error) throw dbError(error);
    },
  };
}
