import type { PackingItem } from "../types";
import type { NpsLookupTrail } from "./nps-lookup";
import { generateManualEntryRecommendation, parseExpectedHours, type UserHikeInput } from "./packing";

export function seedLookupInput(trail: NpsLookupTrail): UserHikeInput {
  return { expectedDuration: `${trail.durationHours} hours` };
}
export type LookupDurationSource = "nps" | "user-provided";

export function generateLookupRecommendation(trail: NpsLookupTrail, input: UserHikeInput, durationSource: LookupDurationSource) {
  const recommendation = generateManualEntryRecommendation(input);
  const usingSourceDuration = durationSource === "nps" && input.expectedDuration === seedLookupInput(trail).expectedDuration;
  const sourceNote = `NPS lists ${trail.duration}; TrailPack uses its upper duration of ${trail.durationHours} hours. This is a planning estimate, not a completion guarantee.`;
  const durationNote = usingSourceDuration ? sourceNote
    : parseExpectedHours(input.expectedDuration) === null ? "A usable time out is still missing."
    : "User-provided time out replaces the NPS duration for this list.";
  const result = {
    ...recommendation,
    trailId: `nps-lookup:${trail.id}`,
    trailName: trail.title,
    confidenceNote: `Partial live NPS hiking record for ${trail.park}. ` +
      durationNote +
      " Distance, elevation, and route type are not verified by this lookup. Any added details are user-provided. Weather, daylight, and alerts were not retrieved. Check official conditions before leaving.",
  };
  if (!usingSourceDuration) return result;

  const withoutDuration = generateManualEntryRecommendation({ ...input, expectedDuration: undefined });
  const baseline = new Map([...withoutDuration.essential, ...withoutDuration.optional].map((item) => [item.name, item]));
  const hasOtherInputs = Boolean(input.distanceMiles || input.elevationGainFeet ||
    input.trailConditions || input.startTime || input.plannedDate);
  const annotate = (item: PackingItem): PackingItem => {
    if (JSON.stringify(baseline.get(item.name)) === JSON.stringify(item)) return item;
    return {
      ...item,
      sourceLabels: Array.from(new Set([
        ...item.sourceLabels.filter((label) => label !== "user-provided" || hasOtherInputs),
        "official" as const,
      ])),
      sourceUrl: item.sourceUrl ?? trail.sourceUrl,
      links: [...(item.links ?? []), { label: "NPS duration source", url: trail.sourceUrl }],
      contextNotes: [...(item.contextNotes ?? []), { label: "NPS duration input", text: sourceNote }],
    };
  };
  return { ...result, essential: result.essential.map(annotate), optional: result.optional.map(annotate) };
}
