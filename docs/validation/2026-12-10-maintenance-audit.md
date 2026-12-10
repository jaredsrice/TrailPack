# TrailPack maintenance audit

December 10, 2026. Local working tree based on `7703d59`, after release 0.8.1.

## Review coverage

| Pass | Coverage |
| --- | --- |
| Base | Inventoried 537 tracked files and checked contents for byte-identical copies. Ran the baseline suite, traced planner, lookup and saved-plan paths, and compared the proposal v9, 499B plan and current roadmap. |
| Deep | A fresh reviewer traced packing inputs, provider fallback, explanation provenance and duplicate coverage against the original commit. Focused probes confirmed defects that passed the baseline's 900 tests. |
| Development team | After the deep review, separate UI/QA and integration reviewers checked form transitions, accessibility, saved-plan feedback, the browser matrix, request contracts, and NPS maintenance. The main reviewer applied the fixes and ran verification. |

The inventory covered source, tests, scripts, CI, database migrations, project
documents, trail fixtures, images and the bundled design skill. Historical
documents and the design skill were inventoried. Their contents did not receive
a line-by-line editorial or third-party implementation review. Catalog checks
covered all 52 profiles and photos, with live comparisons for 50 NPS-backed
routes. The two mixed itineraries use the project's separate geometry checks.
The approved day-hike scope and the roadmap's deferred product ideas still agree.

## Findings and corrections

| Observed problem | Local correction | Primary implementation |
| --- | --- | --- |
| `1h30m` produced 30 hours and `45 min to 60 min` produced 1.75 hours. Unusable text suppressed the missing-duration prompt. Zero feet of gain counted as missing. | Parse each endpoint as a duration, take the longer one, and drive prompts from the parsed value. Represent a known zero gain explicitly. | [Packing rules](../../src/features/trailpack/lib/packing.ts) |
| Packing, timeline and optional review parsed start times separately. The review failed to recognize native times with seconds and credited NPS for a calculated mixed-itinerary duration. | Share clock parsing and formatting. Read the time estimate's source label from the selected route. The manual form now explains that start time is for planning when daylight data is unavailable. | [Approved review text](../../src/features/trailpack/lib/ai-approved-review.ts) |
| An hourly forecast with 96°F, 90% precipitation and 30 mph wind could produce a live status with no packing adjustments. | Use validated hourly readings for the selected date to fill missing daily values. Tell the hiker when the displayed temperature limits come from available hours. | [Forecast normalization](../../src/features/trailpack/lib/external-context.ts) |
| An unsupported weather identifier could pass the first catalog check and reach the provider boundary. The route, server normalizer and browser also maintained duplicate date checks. | Use the existing catalog lookup and share calendar-date and forecast-time validation. | [Weather route](../../src/app/api/trailpack/weather/route.ts) |
| Correcting a live search reset the selected park and closed the search panel. A failed lookup could direct hikers to a manual option missing from Suggestions. | Keep the park and panel open, clear obsolete responses, and provide a direct manual action. Move keyboard focus to the selected destination. | [Live lookup](../../src/features/trailpack/components/NpsTrailLookup.tsx) |
| A save confirmation could follow a hiker to a different list. A failed single deletion replaced the entire library with a load error. Empty trip inputs also added a user-provided source badge. | Bind feedback to the submitted list, retain each saved plan on a delete failure, and label only populated inputs. Explain before Google sign-in that the current guest list must be regenerated after returning. | [Save action](../../src/features/trailpack/components/SavedResultActions.tsx) and [saved library](../../src/features/trailpack/components/SavedResultsLibrary.tsx) |
| Free-form notes could exceed the AI route limit even though the reviewer never used them. | Omit notes from new browser review requests and continue checking that notes supplied by older clients stay out of the provider payload. | [AI request builder](../../src/features/trailpack/lib/ai-contract.ts) |
| Search rebuilt catalog text and de-duplicated already unique suggestions on every keystroke. An edited NPS duration also generated a second packing list solely to calculate unused source annotations. | Index catalog text once. Use the ordinary manual recommendation directly when the hiker has replaced the NPS duration. | [Search](../../src/features/trailpack/lib/search.ts) and [NPS packing](../../src/features/trailpack/lib/nps-lookup-packing.ts) |
| The monthly workflow could submit refreshed facts while leaving behind a required regenerated scenario report. | Detect report drift in the read-only validation job. A combined fact and evidence change goes through the documented manual PR path. The bot retains its snapshot-only publication scope. | [Monthly workflow](../../.github/workflows/nps-source-integrity.yml) |

## Dependencies and tooling

The original lockfile returned 14 npm audit findings, including two critical.
After two clean local installs, the updated lockfile returned zero. Direct
updates include Next.js and its ESLint config at 15.5.29, Vitest at 4.1.12,
and the existing sharp override at 0.35.5. No major-version migration was
needed. The scenario report now uses the project’s declared TypeScript runner.
The Vitest configuration uses an explicit ES module extension.

## Test suite changes

The former default ran the same guest flow for 47 catalog routes at two widths.
Every route still runs on mobile, where long names, overflow, cropping and touch
layout matter. The default desktop pass covers a single route, a shuttle choice,
and a calculated mixed itinerary. Dedicated keyboard, route switching, provider
failure and accessibility tests remain in the suite. Default browser cases fell
from 154 to 110. The full 154 remain available with
`TRAILPACK_FULL_BROWSER_MATRIX=1 npm run test:a11y`.

Removed one unused trail-selection helper and its test, one repeated assertion
about a parsed duration, and a duplicate catalog-coverage test. Added regressions
at the existing request, planner and UI boundaries. In a local Node microbenchmark,
30,000 searches across eight fixed query strings took 364–368 ms before indexing
and 32–37 ms afterward. All runs returned the same total number of suggestions.
This measures search computation only. Across TypeScript, TSX and JavaScript
under `src/`, `scripts/` and `tests/`, the first maintenance candidate had 28,685 lines
compared with 28,805 at the baseline.

## Initial candidate verification

| Check | Result |
| --- | --- |
| Clean install and npm audit | Passed, zero npm audit findings |
| ESLint, TypeScript and production build | Passed |
| Local Markdown links and anchors | Passed across 122 documents in the working tree |
| Unit and integration tests | 899 passed across 61 files |
| Local catalog and photographs | 52 passed |
| Read-only live NPS comparison | 50 of 50 unchanged |
| Scenario report and fixed-seed system stress | Generated report matched the repository. All 5,000 cases passed. |
| Monthly snapshot workflow guard | Passed unchanged evidence and caught a simulated 7.1-to-7.2-mile Jenny Lake change that also updated the report |
| Full browser execution | 154 of 154 passed in Chromium on the patched dependencies (4.2 minutes, local fixtures). Firefox stalled before assertions with both the installed and freshly downloaded build. macOS reported a sandbox permission error during browser startup. |
| Browser suite inventory | All 154 original test titles remain in the full matrix. The default omits 44 repeated desktop cases. |

See [Testing TrailPack](../testing.md) for the commands. The review used local
browser fixtures for authentication, AI and provider failure cases. Hosted
Google sign-in, Gemini, Supabase, production and GitHub Actions were outside
this local acceptance run. The release remains 0.8.1.


## Pre-commit review of the working-tree changes

The second base review compared the candidate with `7703d59` and ran all
899 tests present before the follow-up fixes. The deep reviewer checked partial forecasts and
duration parsing. Two development reviewers then checked UI and accessibility,
dependency engines, CI, and integration boundaries against the actual patch.

| Finding | Correction and regression check |
| --- | --- |
| The default one-day forecast discarded hourly data when the daily record lacked a date. A feels-like-only response also fell back to saved weather. | Use the first valid local hourly timestamp for an undated request and keep the selected date authoritative for dated requests. Keep feels-like readings visible and describe the limited data. Tests cover the fetch path, date isolation, and absence of invented packing signals. |
| Comma-separated hours and minutes stopped working, malformed seconds created start markers, and `.5 miles` was read as five miles. | Restore mixed-unit input, check the seconds range, and preserve the leading decimal. Exercise these through the duration parser, forecast timeline, and manual plan. |
| An unusable edited NPS duration was still described as hiker-supplied. A repeated manual fallback action could clear trip details. Private-save feedback lacked a screen-reader announcement. | Use the parsed duration for the source note, hide the fallback once manual entry is active, and announce the save outcome in a persistent status region. Existing browser flows check the action and announcement. |
| The manifest and README advertised Node 20.9 despite dependencies requiring newer versions. | Align the manifest, lockfile and setup instructions with Node 24 used by CI. |

### Firefox startup

On this Apple Silicon Mac, Playwright 1.62.0 launched Firefox 153 but timed out
before it could open a blank page. The same binary opened and rendered the
probe with a fresh app-data directory. Its normal launch used the Firefox
directory protected by macOS 27. Updating Playwright to 1.66.0 brought Firefox
162, which rendered the same probe with default settings. The fix requires
only the project dependency and its matching browser download.
[Upstream diagnosis and fix](https://github.com/microsoft/playwright/issues/42768)

### Final local checks

The clean install, npm dependency audit (zero findings), lint, type checks,
production build, and Markdown link checks passed. All 904 unit and integration
tests passed across 61 files, as did the 52 catalog and photo checks, 50 live
NPS comparisons, and 5,000 fixed-seed stress cases. Regenerating the scenario
report produced the checked-in content.

The tracked Firefox configuration passed all 154 cases on Firefox 162 with
one worker and zero retries (4.4 minutes). A local production build using
browser fixture credentials also passed all 154 cases in Chromium (2.5
minutes). The full matrix kept every original test title. The default still
selects 110 cases.

An initial supplemental Chromium development run reported a missing page
title during axe scans. The trace showed the title disappearing briefly and
returning. That temporary harness stored artifacts under the served project.
A clean run with the original test files and external results directory passed
154 of 154 on the development server (3.5 minutes). The cause of the transient
development reload was not established. All final browser runs used local
provider fixtures and zero retries.
