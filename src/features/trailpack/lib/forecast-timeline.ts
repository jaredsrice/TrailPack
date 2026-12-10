import { formatClock, parseIsoClock, parseUserClock } from "./clock-time";
import type { ClockTime } from "./clock-time";
import type { DaylightContext } from "@/features/trailpack/types";

export type ForecastTimelineMarkerKind =
  | "first-light"
  | "sunrise"
  | "start"
  | "sunset"
  | "last-light";

export interface ForecastTimelineMarker {
  id: string;
  kind: ForecastTimelineMarkerKind;
  label: string;
  time: string;
  hour: number;
  minute: number;
}

export function buildForecastTimelineMarkers({
  daylight,
  startTime,
}: {
  daylight?: DaylightContext;
  startTime?: string;
}): ForecastTimelineMarker[] {
  const markers: ForecastTimelineMarker[] = [];

  addIsoMarker(markers, "first-light", "First light", daylight?.civilTwilightBegin);
  addIsoMarker(markers, "sunrise", "Sunrise", daylight?.sunrise);

  const parsedStart = parseUserClock(startTime);
  if (parsedStart) {
    markers.push(toMarker("start", "Your start", parsedStart));
  }

  addIsoMarker(markers, "sunset", "Sunset", daylight?.sunset);
  addIsoMarker(markers, "last-light", "Last light", daylight?.civilTwilightEnd);

  return markers.sort(
    (left, right) =>
      left.hour * 60 + left.minute - (right.hour * 60 + right.minute),
  );
}

function addIsoMarker(
  markers: ForecastTimelineMarker[],
  kind: ForecastTimelineMarkerKind,
  label: string,
  value: string | undefined,
) {
  const time = parseIsoClock(value);
  if (time) {
    markers.push(toMarker(kind, label, time));
  }
}

function toMarker(
  kind: ForecastTimelineMarkerKind,
  label: string,
  time: ClockTime,
): ForecastTimelineMarker {
  return {
    id: `${kind}-${time.hour}-${time.minute}`,
    kind,
    label,
    time: formatClock(time),
    hour: time.hour,
    minute: time.minute,
  };
}
