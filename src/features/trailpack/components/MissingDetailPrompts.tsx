import type { UserHikeInput } from "@/features/trailpack/lib/packing";
import { TrailPackIcon } from "./TrailPackIcon";

interface MissingDetailPromptsProps {
  value: UserHikeInput;
  onChange: (value: UserHikeInput) => void;
  showManualFields?: boolean;
}

export function MissingDetailPrompts({
  value,
  onChange,
  showManualFields = false,
}: MissingDetailPromptsProps) {
  return (
    <section
      id="trip-details"
      className="trip-details-section"
      aria-labelledby="trip-details-heading"
    >
      <div className="section-heading-row">
        <div>
          <p className="section-kicker">Refine the plan</p>
          <h2 id="trip-details-heading" className="section-title">Trip details</h2>
          <p className="section-subtitle">
            Expected time out, seasonal date, and current conditions can change
            your packing list.
            {showManualFields
              ? " Manual trail facts improve the unsupported-hike fallback."
              : " Notes stay as trip context for now."}
          </p>
        </div>
        <TrailPackIcon name="calendar" className="section-heading-icon" />
      </div>

      <div className="trip-detail-grid">
        {showManualFields ? (
          <>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Trail distance</span>
              <span className="ml-1 text-xs text-emerald-700">(affects list)</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 6.2 miles"
                value={value.distanceMiles ?? ""}
                onChange={(event) =>
                  onChange({
                    ...value,
                    distanceMiles: event.target.value || undefined,
                  })
                }
                className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
              />
            </label>

            <label className="block text-sm">
              <span className="font-medium text-slate-700">Elevation gain</span>
              <span className="ml-1 text-xs text-emerald-700">(affects list)</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="e.g. 900 ft"
                value={value.elevationGainFeet ?? ""}
                onChange={(event) =>
                  onChange({
                    ...value,
                    elevationGainFeet: event.target.value || undefined,
                  })
                }
                className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
              />
            </label>

            <label className="block text-sm md:col-span-2">
              <span className="font-medium text-slate-700">Route type</span>
              <span className="ml-1 text-xs text-emerald-700">(affects list)</span>
              <select
                value={value.routeType ?? ""}
                onChange={(event) =>
                  onChange({
                    ...value,
                    routeType: (event.target.value || undefined) as UserHikeInput["routeType"],
                  })
                }
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
              >
                <option value="">Select a route type</option>
                <option value="loop">Loop</option>
                <option value="out-and-back">Out and back</option>
                <option value="point-to-point">Point to point</option>
              </select>
            </label>
          </>
        ) : null}

        <label className="block text-sm">
          <span className="font-medium text-slate-700">When do you plan to hike?</span>
          <span className="ml-1 text-xs text-emerald-700">
            {showManualFields ? "(planning date; no forecast available)" : "(updates forecast + list)"}
          </span>
          <input
            type="date"
            value={value.plannedDate ?? ""}
            onChange={(event) =>
              onChange({ ...value, plannedDate: event.target.value || undefined })
            }
            className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
          />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">What time will you start?</span>
          <span className="ml-1 text-xs text-emerald-700">{showManualFields ? "(planning time only)" : "(affects headlamp)"}</span>
          <input
            type="text"
            placeholder="e.g. 10 AM or 14:30"
            value={value.startTime ?? ""}
            onChange={(event) =>
              onChange({ ...value, startTime: event.target.value || undefined })
            }
            className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
          />
        </label>

        <label className="block text-sm">
          <span className="font-medium text-slate-700">How long do you expect to be out?</span>
          <span className="ml-1 text-xs text-emerald-700">(affects list)</span>
          <input
            type="text"
            placeholder="e.g. 4 hours"
            value={value.expectedDuration ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                expectedDuration: event.target.value || undefined,
              })
            }
            className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
          />
        </label>

        <label className="block text-sm md:col-span-2">
          <span className="font-medium text-slate-700">
            Do you know of any current trail conditions?
          </span>
          <span className="ml-1 text-xs text-emerald-700">(affects list)</span>
          <input
            type="text"
            placeholder="e.g. dry, muddy near the inlet, patchy snow"
            maxLength={2_000}
            value={value.trailConditions ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                trailConditions: event.target.value || undefined,
              })
            }
            className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
          />
        </label>

        <label className="block text-sm md:col-span-2">
          <span className="font-medium text-slate-700">Notes</span>
          <span className="ml-1 text-xs text-slate-400">
            (context only — not interpreted for recommendations)
          </span>
          <textarea
            rows={3}
            placeholder="Anything else you want to remember for this trip"
            value={value.notes ?? ""}
            onChange={(event) =>
              onChange({ ...value, notes: event.target.value || undefined })
            }
            className="mt-2 w-full rounded-lg border border-slate-200 px-4 py-3 outline-none ring-emerald-500 focus:ring-2"
          />
        </label>
      </div>
    </section>
  );
}
