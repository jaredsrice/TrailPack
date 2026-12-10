import {
  getSupportedParkForTrail,
  SUPPORTED_PARKS,
} from "@/features/trailpack/data/supported-trails";
import { TRAIL_GROUPS } from "./trail-groups";

export type SuggestionType = "park" | "trail" | "public-trail" | "manual";

export interface SearchSuggestion {
  id: string;
  type: SuggestionType;
  title: string;
  subtitle: string;
  parkId?: string;
  trailId?: string;
  includesEstimates?: boolean;
}

const MANUAL_SUGGESTION: SearchSuggestion = {
  id: "manual-entry",
  type: "manual",
  title: "Enter hike details yourself",
  subtitle: "Manual entry fallback for unsupported trails",
};

// The catalog is fixed for the lifetime of a page. Build searchable text once.
const searchIndex: { text: string; suggestion: SearchSuggestion }[] = SUPPORTED_PARKS.map((park) => ({
  text: `${park.name} ${park.state}`.toLowerCase(),
  suggestion: {
    id: `park-${park.id}`, type: "park", parkId: park.id,
    title: park.name, subtitle: `Supported park · ${park.state}`,
  },
}));

for (const group of Object.values(TRAIL_GROUPS)) {
  const trail = group.routes[0];
  const isImport = trail.profileKind === "public-source-import";
  const description = isImport ? "Verified NPS + USGS import" : "Supported trail";
  const routeNames = group.routes.map((route) => `${route.name} ${route.accessRoute?.label ?? ""}`);
  searchIndex.push({
    text: [group.name, group.park, group.state, ...routeNames].join(" ").toLowerCase(),
    suggestion: {
      id: `trail-${group.id}`, type: isImport ? "public-trail" : "trail",
      title: group.name, trailId: group.id, parkId: getSupportedParkForTrail(trail.id)?.id,
      subtitle: group.routes.length > 1
        ? `${group.routes.length} access options · ${group.park}`
        : `${description} · ${group.park}`,
      ...(group.routes.some((route) => route.distanceMiles.label === "inferred") ? { includesEstimates: true } : {}),
    },
  });
}

export function getSearchSuggestions(query: string): SearchSuggestion[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const suggestions = searchIndex.filter((entry) => entry.text.includes(normalized))
    .map((entry) => ({ ...entry.suggestion }));
  if (!suggestions.length || ["manual", "enter", "custom"].some((term) => normalized.includes(term))) {
    suggestions.push(MANUAL_SUGGESTION);
  }
  return suggestions.slice(0, 6);
}
