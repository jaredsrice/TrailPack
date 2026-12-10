"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getDemoScenario } from "@/features/trailpack/data/demo-contexts";
import { getSavedAiReviewFixture } from "@/features/trailpack/data/ai-review-fixtures";
import {
  SUPPORTED_PARKS,
} from "@/features/trailpack/data/supported-trails";
import { describeTrailGroup, getTrailGroup, resolveGroupRoute, TRAIL_GROUPS } from "../lib/trail-groups";
import {
  buildAiContractInput,
  buildGuardedAiReview,
  type AiContractInput,
  type LiveAiReviewResult,
} from "@/features/trailpack/lib/ai-contract";
import { requestLiveAiReviewFromRoute } from "@/features/trailpack/lib/ai-review-client";
import { requestTrailAlerts } from "@/features/trailpack/lib/alerts-client";
import {
  generateManualEntryRecommendation,
  generatePackingRecommendation,
  type UserHikeInput,
} from "@/features/trailpack/lib/packing";
import { requestTrailWeather } from "@/features/trailpack/lib/weather-client";
import {
  buildClearedSearchState,
  buildManualSelectionState,
  buildParkSelectionState,
  type FlowMode,
} from "@/features/trailpack/lib/trailpack-flow";
import { getSearchSuggestions, type SearchSuggestion } from "@/features/trailpack/lib/search";
import {
  EMPTY_TRAIL_POPULARITY,
  getPopularTrailIds,
  hasTrailPopularity,
  incrementTrailPopularity,
  parseTrailPopularity,
  shuffleTrailIds,
  TRAIL_POPULARITY_STORAGE_KEY,
  type TrailPopularity,
} from "@/features/trailpack/lib/trail-popularity";
import type {
  AlertContext,
  PackingRecommendation,
  TrailProfile,
  WeatherContext,
} from "@/features/trailpack/types";
import { AiReviewPanel } from "./AiReviewPanel";
import { ContextStatusPanel } from "./ContextStatusPanel";
import { MissingDetailPrompts } from "./MissingDetailPrompts";
import { ParkPhotoShowcase } from "./ParkPhotoShowcase";
import { PackingListOutput } from "./PackingListOutput";
import { VERIFIED_TRAIL_PROFILE_LABEL, MIXED_GROUP_LABEL } from "./SourceBadge";
import { TrailPackIcon } from "./TrailPackIcon";
import { TrailProfileSummary } from "./TrailProfileSummary";
import { AccessRouteChooser } from "./AccessRouteChooser";
import { NpsTrailLookup } from "./NpsTrailLookup";
import type { NpsLookupTrail } from "../lib/nps-lookup";
import { generateLookupRecommendation, seedLookupInput, type LookupDurationSource } from "../lib/nps-lookup-packing";

const SavedResultActions = dynamic(() =>
  import("./SavedResultActions").then((module) => module.SavedResultActions),
);

const QUICK_START_TRAIL_IDS = [
  "jenny-lake-loop",
  "taggart-lake",
  "string-lake-loop",
] as const;
const ALL_TRAIL_IDS = Object.keys(TRAIL_GROUPS);

const AI_REVIEW_CLIENT_TIMEOUT_MS = 30_000;
const ALERT_REQUEST_TIMEOUT_MS = 6_000;
const ALERT_RETRY_DELAY_MS = 1_500;
const WEATHER_REQUEST_TIMEOUT_MS = 25_000;
const ALERT_FALLBACK_NOTICE =
  "Check current NPS alerts directly before leaving.";

type LiveAiUiState =
  | { status: "idle" }
  | { status: "loading"; generationId: string }
  | {
      status: "ready";
      generationId: string;
      result: LiveAiReviewResult;
    }
  | { status: "error"; generationId: string; message: string };

type WeatherUiState =
  | { status: "idle" }
  | {
      status: "loading" | "ready";
      requestKey: string;
      weather: WeatherContext;
    };

type AlertUiState =
  | { status: "idle" }
  | {
      status: "loading" | "retrying" | "ready";
      requestKey: string;
      alerts: AlertContext;
    };

interface GeneratedPlan {
  generationId: string;
  trailId: string;
  userInput: UserHikeInput;
  weather: WeatherContext;
  alerts: AlertContext;
  recommendation: PackingRecommendation;
  aiInput: AiContractInput;
}

function alignSavedWeatherToDate(
  weather: WeatherContext,
  plannedDate: string | undefined,
): WeatherContext {
  if (!plannedDate || plannedDate === weather.plannedDate) {
    return weather;
  }

  if (weather.retrievalStatus === "unavailable") {
    return { ...weather, plannedDate };
  }

  return {
    ...weather,
    plannedDate,
    forecastPeriods: weather.forecastPeriods?.map((period) => ({
      ...period,
      time: period.time.includes("T")
        ? `${plannedDate}${period.time.slice(period.time.indexOf("T"))}`
        : period.time,
    })),
    daylight: undefined,
    retrievalStatus: "saved-fixture",
    statusReason:
      "Saved example conditions are shown while TrailPack requests the selected day's live forecast.",
  };
}

function suggestionBadge(type: SearchSuggestion["type"]): string {
  switch (type) {
    case "park":
      return "Supported park";
    case "trail":
    case "public-trail":
      return VERIFIED_TRAIL_PROFILE_LABEL;
    case "manual":
      return "Manual entry";
  }
}

function sameUserHikeInput(
  left: UserHikeInput,
  right: UserHikeInput,
): boolean {
  return (
    left.plannedDate === right.plannedDate &&
    left.startTime === right.startTime &&
    left.expectedDuration === right.expectedDuration &&
    left.trailConditions === right.trailConditions &&
    left.notes === right.notes &&
    left.distanceMiles === right.distanceMiles &&
    left.elevationGainFeet === right.elevationGainFeet &&
    left.routeType === right.routeType
  );
}

function buildUnavailableAlertContext(
  savedAlerts: AlertContext,
  receivedAlerts?: AlertContext,
): AlertContext {
  return {
    ...savedAlerts,
    ...receivedAlerts,
    hasActiveAlerts: false,
    alerts: [],
    label: "unavailable",
    retrievalStatus:
      receivedAlerts?.retrievalStatus === "unavailable"
        ? "unavailable"
        : "saved-fixture",
    statusReason: ALERT_FALLBACK_NOTICE,
  };
}

function sameAlertSnapshot(left: AlertContext, right: AlertContext): boolean {
  return (
    left.retrievalStatus === right.retrievalStatus &&
    left.label === right.label &&
    left.hasActiveAlerts === right.hasActiveAlerts &&
    left.alerts.length === right.alerts.length &&
    left.alerts.every((alert, index) => {
      const other = right.alerts[index];
      return (
        other !== undefined &&
        alert.title === other.title &&
        alert.description === other.description &&
        alert.severity === other.severity &&
        alert.source === other.source &&
        alert.sourceUrl === other.sourceUrl
      );
    })
  );
}

export function TrailPackShell() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<FlowMode>("search");
  const [selectedParkId, setSelectedParkId] = useState<string | null>(null);
  const [selectedTrail, setSelectedTrail] = useState<TrailProfile | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [routeChangeNotice, setRouteChangeNotice] = useState(false);
  const [userInput, setUserInput] = useState<UserHikeInput>({});
  const [generatedPlan, setGeneratedPlan] = useState<GeneratedPlan | null>(null);
  const [lookupTrail, setLookupTrail] = useState<NpsLookupTrail | null>(null);
  const [lookupDurationSource, setLookupDurationSource] = useState<LookupDurationSource>("user-provided");
  const [lookupPlan, setLookupPlan] = useState<{ recommendation: PackingRecommendation; input: UserHikeInput; durationSource: LookupDurationSource } | null>(null);
  const [liveAiState, setLiveAiState] = useState<LiveAiUiState>({
    status: "idle",
  });
  const [weatherState, setWeatherState] = useState<WeatherUiState>({
    status: "idle",
  });
  const [alertState, setAlertState] = useState<AlertUiState>({
    status: "idle",
  });
  const [trailPopularity, setTrailPopularity] = useState<TrailPopularity>(
    EMPTY_TRAIL_POPULARITY,
  );
  const [fallbackTrailIds, setFallbackTrailIds] = useState<string[]>([
    ...QUICK_START_TRAIL_IDS,
    ...ALL_TRAIL_IDS.filter(
      (trailId) =>
        !QUICK_START_TRAIL_IDS.includes(
          trailId as (typeof QUICK_START_TRAIL_IDS)[number],
        ),
    ),
  ]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeAiGenerationRef = useRef<string | null>(null);
  const aiReviewAbortControllerRef = useRef<AbortController | null>(null);

  const suggestions = useMemo(() => getSearchSuggestions(query), [query]);
  const popularTrailIds = getPopularTrailIds(
    trailPopularity,
    fallbackTrailIds,
  );
  const popularityHasClicks = hasTrailPopularity(trailPopularity);
  const selectedPark = SUPPORTED_PARKS.find((park) => park.id === selectedParkId);
  const parkTrails = Object.values(TRAIL_GROUPS).filter((group) => group.park === selectedPark?.name);
  const selectedGroup = selectedGroupId ? getTrailGroup(selectedGroupId) : null;
  const selectedScenario = getDemoScenario(selectedTrail?.id);
  const savedWeather = useMemo(
    () =>
      selectedScenario
        ? alignSavedWeatherToDate(
            selectedScenario.weather,
            userInput.plannedDate,
          )
        : null,
    [selectedScenario, userInput.plannedDate],
  );
  const savedAlerts = selectedScenario?.alerts ?? null;
  const weatherRequestKey =
    selectedTrail && savedWeather
      ? `${selectedTrail.id}:${userInput.plannedDate ?? "today"}`
      : null;
  const hasCurrentWeatherState =
    weatherRequestKey !== null &&
    weatherState.status !== "idle" &&
    weatherState.requestKey === weatherRequestKey;
  const weather = hasCurrentWeatherState
    ? weatherState.weather
    : savedWeather;
  const isWeatherLoading = Boolean(
    weatherRequestKey &&
      (!hasCurrentWeatherState || weatherState.status === "loading"),
  );

  useEffect(() => {
    let storedPopularity: string | null = null;
    try {
      storedPopularity = window.localStorage.getItem(
        TRAIL_POPULARITY_STORAGE_KEY,
      );
    } catch {
      // Storage access can be denied; randomized discovery still works.
    }
    setTrailPopularity(
      parseTrailPopularity(
        storedPopularity,
        ALL_TRAIL_IDS,
      ),
    );
    setFallbackTrailIds(shuffleTrailIds(ALL_TRAIL_IDS));
  }, []);

  useEffect(() => {
    if (!weatherRequestKey || !selectedTrail || !savedWeather) {
      setWeatherState({ status: "idle" });
      return;
    }

    const controller = new AbortController();
    let active = true;
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      WEATHER_REQUEST_TIMEOUT_MS,
    );

    setWeatherState({
      status: "loading",
      requestKey: weatherRequestKey,
      weather: savedWeather,
    });

    void requestTrailWeather(selectedTrail.id, {
      plannedDate: userInput.plannedDate,
      signal: controller.signal,
    })
      .then((liveWeather) => {
        if (!active) {
          return;
        }

        setWeatherState({
          status: "ready",
          requestKey: weatherRequestKey,
          weather: liveWeather,
        });
      })
      .catch(() => {
        if (!active) {
          return;
        }

        setWeatherState({
          status: "ready",
          requestKey: weatherRequestKey,
          weather: {
            ...savedWeather,
            retrievalStatus: savedWeather.retrievalStatus === "unavailable" ? "unavailable" : "saved-fixture",
            statusReason:
              savedWeather.retrievalStatus === "unavailable"
                ? "The live forecast could not be loaded. No saved forecast is available; standard packing rules remain active."
                : "The live forecast could not be loaded. TrailPack is showing saved example conditions instead.",
          },
        });
      })
      .finally(() => window.clearTimeout(timeoutId));

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [
    savedWeather,
    selectedTrail,
    userInput.plannedDate,
    weatherRequestKey,
  ]);

  const alertRequestKey = selectedTrail?.id ?? null;
  const hasCurrentAlertState =
    alertRequestKey !== null &&
    alertState.status !== "idle" &&
    alertState.requestKey === alertRequestKey;
  const alerts = hasCurrentAlertState ? alertState.alerts : savedAlerts;
  const isAlertLoading = Boolean(
    alertRequestKey &&
      (!hasCurrentAlertState || alertState.status === "loading"),
  );
  const isAlertRetrying = Boolean(
    hasCurrentAlertState && alertState.status === "retrying",
  );

  useEffect(() => {
    if (!alertRequestKey || !selectedTrail || !savedAlerts) {
      setAlertState({ status: "idle" });
      return;
    }

    const initialController = new AbortController();
    let retryController: AbortController | null = null;
    let active = true;
    let retryDelayId: number | null = null;
    let retryTimeoutId: number | null = null;
    const initialTimeoutId = window.setTimeout(
      () => initialController.abort(),
      ALERT_REQUEST_TIMEOUT_MS,
    );

    setAlertState({
      status: "loading",
      requestKey: alertRequestKey,
      alerts: savedAlerts,
    });

    const retryInBackground = (receivedAlerts?: AlertContext) => {
      if (!active) {
        return;
      }

      const fallbackAlerts = buildUnavailableAlertContext(
        savedAlerts,
        receivedAlerts,
      );
      setAlertState({
        status: "retrying",
        requestKey: alertRequestKey,
        alerts: fallbackAlerts,
      });

      retryDelayId = window.setTimeout(() => {
        if (!active) {
          return;
        }

        retryController = new AbortController();
        retryTimeoutId = window.setTimeout(
          () => retryController?.abort(),
          ALERT_REQUEST_TIMEOUT_MS,
        );

        void requestTrailAlerts(selectedTrail.id, {
          signal: retryController.signal,
        })
          .then((retryAlerts) => {
            if (!active) {
              return;
            }

            setAlertState({
              status: "ready",
              requestKey: alertRequestKey,
              alerts:
                retryAlerts.retrievalStatus === "live"
                  ? retryAlerts
                  : buildUnavailableAlertContext(savedAlerts, retryAlerts),
            });
          })
          .catch(() => {
            if (!active) {
              return;
            }

            setAlertState({
              status: "ready",
              requestKey: alertRequestKey,
              alerts: fallbackAlerts,
            });
          })
          .finally(() => {
            if (retryTimeoutId !== null) {
              window.clearTimeout(retryTimeoutId);
            }
          });
      }, ALERT_RETRY_DELAY_MS);
    };

    void requestTrailAlerts(selectedTrail.id, {
      signal: initialController.signal,
    })
      .then((liveAlerts) => {
        if (!active) {
          return;
        }

        if (liveAlerts.retrievalStatus !== "live") {
          retryInBackground(liveAlerts);
          return;
        }

        setAlertState({
          status: "ready",
          requestKey: alertRequestKey,
          alerts: liveAlerts,
        });
      })
      .catch(() => retryInBackground())
      .finally(() => window.clearTimeout(initialTimeoutId));

    return () => {
      active = false;
      window.clearTimeout(initialTimeoutId);
      if (retryDelayId !== null) {
        window.clearTimeout(retryDelayId);
      }
      if (retryTimeoutId !== null) {
        window.clearTimeout(retryTimeoutId);
      }
      initialController.abort();
      retryController?.abort();
    };
  }, [alertRequestKey, savedAlerts, selectedTrail]);

  const currentGeneratedPlan =
    selectedTrail && generatedPlan?.trailId === selectedTrail.id
      ? generatedPlan
      : null;
  const manualRecommendation = useMemo(
    () =>
      mode === "manual" && !lookupTrail ? generateManualEntryRecommendation(userInput) : null,
    [mode, lookupTrail, userInput],
  );
  const recommendation =
    mode === "manual"
      ? lookupTrail ? lookupPlan?.recommendation ?? null : manualRecommendation
      : currentGeneratedPlan?.recommendation ?? null;
  const aiInput = currentGeneratedPlan?.aiInput ?? null;

  const savedAiReview = useMemo(() => {
    if (!aiInput) {
      return null;
    }

    return buildGuardedAiReview(
      aiInput,
      aiInput.weather.retrievalStatus === "saved-fixture"
        ? getSavedAiReviewFixture(aiInput.trail.id)
        : null,
    );
  }, [aiInput]);

  const hasCurrentLiveState =
    currentGeneratedPlan !== null &&
    liveAiState.status !== "idle" &&
    liveAiState.generationId === currentGeneratedPlan.generationId;
  const currentLiveAiState = hasCurrentLiveState ? liveAiState : null;
  const displayedAiReview =
    currentLiveAiState?.status === "ready"
      ? currentLiveAiState.result.review
      : savedAiReview;

  const requestAiReview = useCallback(async (
    requestedInput: AiContractInput,
    generationId: string,
  ) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      AI_REVIEW_CLIENT_TIMEOUT_MS,
    );
    aiReviewAbortControllerRef.current = controller;
    setLiveAiState({ status: "loading", generationId });

    try {
      const result = await requestLiveAiReviewFromRoute(requestedInput, {
        generationId,
        signal: controller.signal,
      });
      setLiveAiState((current) =>
        current.status !== "idle" && current.generationId === generationId
          ? {
              status: "ready",
              generationId,
              result,
            }
          : current,
      );
    } catch {
      setLiveAiState((current) =>
        current.status !== "idle" && current.generationId === generationId
          ? {
              status: "error",
              generationId,
              message:
                "TrailPack could not complete the live AI review. The rule-based list remains available.",
            }
          : current,
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAiGenerationRef.current === generationId) {
        activeAiGenerationRef.current = null;
      }
      if (aiReviewAbortControllerRef.current === controller) {
        aiReviewAbortControllerRef.current = null;
      }
    }
  }, []);

  function handleRequestAiReview() {
    if (!currentGeneratedPlan || activeAiGenerationRef.current !== null) {
      return;
    }
    activeAiGenerationRef.current = currentGeneratedPlan.generationId;
    void requestAiReview(
      currentGeneratedPlan.aiInput,
      currentGeneratedPlan.generationId,
    );
  }

  useEffect(
    () => () => {
      aiReviewAbortControllerRef.current?.abort();
    },
    [],
  );

  const hasPendingPlanChanges = Boolean(
    currentGeneratedPlan &&
      !sameUserHikeInput(userInput, currentGeneratedPlan.userInput),
  );
  const hasNewerAlertContext = Boolean(
    currentGeneratedPlan &&
      alerts &&
      alerts.retrievalStatus === "live" &&
      !sameAlertSnapshot(currentGeneratedPlan.alerts, alerts),
  );
  const hasPendingPlanUpdate =
    hasPendingPlanChanges || hasNewerAlertContext;
  const isPlanContextLoading = isWeatherLoading || isAlertLoading;
  const canGeneratePlan = Boolean(
    selectedTrail &&
      weather &&
      alerts &&
      !isPlanContextLoading &&
      liveAiState.status !== "loading" &&
      (!currentGeneratedPlan || hasPendingPlanUpdate),
  );

  function handleGeneratePlan() {
    if (
      !canGeneratePlan ||
      !selectedTrail ||
      !weather ||
      !alerts ||
      activeAiGenerationRef.current !== null
    ) {
      return;
    }

    const generationId = crypto.randomUUID();
    const planUserInput = { ...userInput };
    const planRecommendation = generatePackingRecommendation(
      selectedTrail,
      weather,
      alerts,
      planUserInput,
    );
    const nextAiInput = buildAiContractInput({
      trail: selectedTrail,
      weather,
      alerts,
      userInput: planUserInput,
      recommendation: planRecommendation,
    });
    setGeneratedPlan({
      generationId,
      trailId: selectedTrail.id,
      userInput: planUserInput,
      weather,
      alerts,
      recommendation: planRecommendation,
      aiInput: nextAiInput,
    });
    setRouteChangeNotice(false);
    setLiveAiState({ status: "idle" });
  }

  function resetGeneratedOutput() {
    setLookupTrail(null);
    setLookupDurationSource("user-provided");
    setLookupPlan(null);
    aiReviewAbortControllerRef.current?.abort();
    aiReviewAbortControllerRef.current = null;
    activeAiGenerationRef.current = null;
    setGeneratedPlan(null);
    setLiveAiState({ status: "idle" });
  }

  const pendingFocusId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!pendingFocusId.current) return;
    const target = document.getElementById(pendingFocusId.current);
    if (target) {
      target.focus();
      pendingFocusId.current = null;
    }
  });

  function handleLookupSelect(trail: NpsLookupTrail) {
    resetGeneratedOutput();
    setLookupTrail(trail);
    setLookupDurationSource("nps");
    setMode("manual");
    setSelectedTrail(null);
    setSelectedGroupId(null);
    setSelectedParkId(null);
    setQuery(trail.title);
    setUserInput(seedLookupInput(trail));
    pendingFocusId.current = "lookup-profile-heading";
  }

  function handleManualSelect() {
    setSelectedGroupId(null);
    const next = buildManualSelectionState(query);
    setMode(next.mode);
    setSelectedParkId(next.selectedParkId);
    setSelectedTrail(next.selectedTrail);
    setQuery(next.query);
    setUserInput(next.userInput);
    resetGeneratedOutput();
    pendingFocusId.current = "manual-profile-heading";
  }

  function handleSuggestionSelect(suggestion: SearchSuggestion) {
    if (suggestion.type === "manual") {
      handleManualSelect();
      return;
    }

    if (suggestion.type === "park" && suggestion.parkId) {
      handleParkSelect(suggestion.parkId, suggestion.title);
      return;
    }

    if (
      (suggestion.type === "trail" || suggestion.type === "public-trail") &&
      suggestion.trailId
    ) {
      handleTrailSelect(suggestion.trailId, suggestion.parkId);
    }
  }

  function handleTrailSelect(groupId: string, parkId?: string) {
    const group = getTrailGroup(groupId);
    if (!group) return;
    recordTrailSelection(group.id);
    setMode("trail");
    setSelectedParkId(parkId ?? SUPPORTED_PARKS.find((park) => park.name === group.park)?.id ?? null);
    setSelectedGroupId(group.id);
    setSelectedTrail(resolveGroupRoute(group));
    pendingFocusId.current = group.routes.length > 1 ? "access-route-select" : "trail-profile-heading";
    setQuery(group.name);
    setUserInput({});
    setRouteChangeNotice(false);
    resetGeneratedOutput();
  }

  function handleAccessRouteChange(routeId: string) {
    if (!selectedGroup || routeId === selectedTrail?.id) return;
    const route = resolveGroupRoute(selectedGroup, routeId);
    if (!route) return;
    setRouteChangeNotice(
      Boolean(generatedPlan) ||
      activeAiGenerationRef.current !== null ||
      routeChangeNotice,
    );
    setSelectedTrail(route);
    // Preserve hiker-entered date/time, but discard output for the old route.
    // The context effects cancel old fetches; selecting never triggers AI.
    resetGeneratedOutput();
  }

  function recordTrailSelection(trailId: string) {
    setTrailPopularity((current) => {
      const next = incrementTrailPopularity(current, trailId);
      try {
        window.localStorage.setItem(
          TRAIL_POPULARITY_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Private browsing and storage policies must not block trail selection.
      }
      return next;
    });
  }

  function handleParkSelect(parkId: string, parkName: string) {
    setSelectedGroupId(null);
    const next = buildParkSelectionState(parkId, parkName);
    pendingFocusId.current = "trailpack-heading";
    setMode(next.mode);
    setSelectedParkId(next.selectedParkId);
    setSelectedTrail(next.selectedTrail);
    setQuery(next.query);
    setUserInput(next.userInput);
    resetGeneratedOutput();
  }

  function handleChangeSearch() {
    setSelectedGroupId(null);
    const next = buildClearedSearchState();
    setMode(next.mode);
    setSelectedParkId(next.selectedParkId);
    setSelectedTrail(next.selectedTrail);
    setUserInput(next.userInput);
    setQuery("");
    resetGeneratedOutput();

    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }

  return (
    <div className="trailpack-app">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <header className="site-masthead">
        <div className="site-masthead-inner">
          <Link href="/" className="brand-lockup" aria-label="TrailPack home">
            <span className="brand-mark">
              <TrailPackIcon name="logo" className="h-7 w-7" />
            </span>
            <span>TrailPack</span>
          </Link>
          <p className="masthead-note">Rule-based packing guidance</p>
        </div>
      </header>

      <main id="main-content">
      <section
        className={`home-hero ${mode === "park" ? "is-park-view" : ""}`}
        aria-label={mode === "park" ? "Selected park photograph" : undefined}
        aria-labelledby={mode === "park" ? undefined : "trailpack-heading"}
      >
        <div className="home-hero-inner">
          <ParkPhotoShowcase
            selectedParkId={selectedParkId}
            selectedParkName={selectedPark?.name ?? null}
            selectedParkState={selectedPark?.state ?? null}
            selectedTrailId={selectedTrail?.id ?? null}
          />

          {mode !== "park" ? (
            <div className="hero-search-column">
              <h1 id="trailpack-heading" className="hero-heading">
                Plan a hike
              </h1>
              <p className="hero-description">
                Choose a supported trail or park to build a packing list with
                weather and official trail context.
              </p>

              <label className="search-field">
                <span className="sr-only">Search a park or trail</span>
                <TrailPackIcon name="search" className="search-field-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    if (!event.target.value) {
                      setSelectedGroupId(null);
                      const next = buildClearedSearchState();
                      setMode(next.mode);
                      setSelectedParkId(next.selectedParkId);
                      setSelectedTrail(next.selectedTrail);
                      setUserInput(next.userInput);
                      resetGeneratedOutput();
                    }
                  }}
                  placeholder="Search a park or trail..."
                />
              </label>

              {query.trim() ? (
                <div className="search-results" aria-label="Search suggestions">
                  <p className="search-label">Suggestions</p>
                  <div className="suggestion-grid">
                    {suggestions.map((suggestion) => (
                      <button
                        key={suggestion.id}
                        type="button"
                        onClick={() => handleSuggestionSelect(suggestion)}
                        className={`suggestion-button ${
                          suggestion.type === "manual" ? "is-manual" : ""
                        }`}
                      >
                        <span className="suggestion-type">
                          {suggestion.includesEstimates ? MIXED_GROUP_LABEL : suggestionBadge(suggestion.type)}
                        </span>
                        <span className="suggestion-title">{suggestion.title}</span>
                        <span className="suggestion-subtitle">
                          {suggestion.subtitle}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : mode === "search" ? (
                <div className="quick-starts">
                  <div className="discovery-heading">
                    <p className="search-label">Popular trails</p>
                    <p className="discovery-note">
                      {popularityHasClicks
                        ? "Based on trail selections on this device."
                        : "A rotating sample until you choose a trail."}
                    </p>
                  </div>
                  <div className="quick-start-list">
                    {popularTrailIds.map((trailId) => {
                      const trail = TRAIL_GROUPS[trailId];
                      return (
                        <button
                          key={trail.id}
                          type="button"
                          onClick={() => handleTrailSelect(trail.id)}
                          className="quick-start-button"
                        >
                          <span>
                            <strong>{trail.name}</strong>
                            <small>
                              {describeTrailGroup(trail)}
                            </small>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="supported-park-browser">
                    <div className="discovery-heading">
                      <p className="search-label">Browse supported parks</p>
                      <p className="discovery-note">
                        Pick a park to see every supported trail there.
                      </p>
                    </div>
                    <div className="supported-park-list">
                      {SUPPORTED_PARKS.map((park) => {
                        const trailCount =
                          Object.values(TRAIL_GROUPS).filter((group) => group.park === park.name).length;
                        return (
                          <button
                            key={park.id}
                            type="button"
                            className="supported-park-button"
                            onClick={() => handleParkSelect(park.id, park.name)}
                          >
                            <span>
                              <strong>{park.name}</strong>
                              <small>{park.state}</small>
                            </span>
                            <span className="supported-park-count">
                              {trailCount} {trailCount === 1 ? "trail" : "trails"}
                            </span>
                            <TrailPackIcon
                              name="chevron"
                              className="supported-park-chevron"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}
              {query.trim() && !lookupTrail ? (
                <NpsTrailLookup query={query} onSelect={handleLookupSelect} onManual={mode === "manual" ? undefined : handleManualSelect} />
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <div className="content-flow">
        {mode === "park" && selectedPark ? (
          <section className="park-landing-section" aria-labelledby="trailpack-heading">
            <button
              type="button"
              className="park-change-button"
              onClick={handleChangeSearch}
            >
              <TrailPackIcon name="chevron" className="park-change-icon" />
              Change park or trail
            </button>

            <h1 id="trailpack-heading" tabIndex={-1} className="park-landing-title">
              {selectedPark.name}
            </h1>
            <p className="park-landing-description">
              Choose a trail to build your packing list and forecast.
            </p>

            <div className="park-trail-list">
              {parkTrails.map((trail) => (
                <button
                  key={trail.id}
                  type="button"
                  onClick={() => handleTrailSelect(trail.id)}
                  className="park-trail-button"
                >
                  <span className="park-trail-copy">
                    <span className="park-trail-name">{trail.name}</span>
                    <span className="park-trail-source">
                      {trail.routes.some((route) => route.distanceMiles.label === "inferred") ? MIXED_GROUP_LABEL : VERIFIED_TRAIL_PROFILE_LABEL}
                    </span>
                  </span>
                  <span className="park-trail-stats">
                    {describeTrailGroup(trail)}
                  </span>
                  <TrailPackIcon
                    name="chevron"
                    className="park-trail-chevron"
                  />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {mode === "manual" && !lookupTrail ? (
          <section className="manual-entry-notice">
            <TrailPackIcon name="info" className="h-6 w-6 shrink-0" />
            <div>
              <h2 id="manual-profile-heading" tabIndex={-1}>Manual hike entry</h2>
              <p>
                Unsupported hikes use a limited fallback list. Distance,
                elevation gain, route type, expected time out, and current
                conditions can make the fallback more specific.
              </p>
            </div>
          </section>
        ) : null}

        {lookupTrail ? (
          <section className="trip-details-section" aria-labelledby="lookup-profile-heading">
            <p className="section-kicker">Partial live NPS hiking record</p>
            <h2 tabIndex={-1} id="lookup-profile-heading" className="section-title">{lookupTrail.title}</h2>
            <p>{lookupTrail.park}, {lookupTrail.state}</p>
            <p className="mt-2">NPS duration: {lookupTrail.duration}. The upper estimate, {lookupTrail.durationHours} hours, seeds your time out. Editing it makes the planning duration user-provided.</p>
            <p className="mt-2">Distance, elevation gain, route type, and accessibility are unverified. Weather, daylight, and alerts are unavailable for this partial path, not checked and clear.</p>
            <p className="mt-2">Source confidence: NPS identity and duration only. Retrieved {new Date(lookupTrail.retrievedAt).toLocaleString()}.</p>
            <a className="underline" href={lookupTrail.sourceUrl} target="_blank" rel="noreferrer">Confirm this hike and current conditions with NPS</a>
            <p className="mt-2 text-sm">This guest planning path does not request AI or save results to your account.</p>
            <button type="button" className="park-change-button mt-3" onClick={handleChangeSearch}>Change park or trail</button>
          </section>
        ) : null}

        {selectedGroup && selectedGroup.routes.length > 1 ? (
          <AccessRouteChooser group={selectedGroup} selectedRouteId={selectedTrail?.id ?? null} onChange={handleAccessRouteChange} />
        ) : null}
        {selectedTrail ? <TrailProfileSummary trail={selectedTrail} /> : null}
        {selectedTrail && routeChangeNotice ? (
          <p className="route-change-notice" role="status">Access route changed. The previous packing list and review were cleared. Generate a new list for this itinerary.</p>
        ) : null}

        {selectedTrail && selectedScenario && weather && alerts ? (
          <ContextStatusPanel
            weather={weather}
            alerts={alerts}
            isWeatherLoading={isWeatherLoading}
            isAlertLoading={isAlertLoading}
            isAlertRetrying={isAlertRetrying}
            startTime={userInput.startTime}
          />
        ) : null}

        {selectedTrail || mode === "manual" ? (
          <MissingDetailPrompts
            value={userInput}
            onChange={(next) => {
              if (lookupTrail && next.expectedDuration !== userInput.expectedDuration) {
                setLookupDurationSource("user-provided");
              }
              setUserInput(next);
            }}
            showManualFields={mode === "manual"}
          />
        ) : null}

        {lookupTrail ? (
          <section className="plan-generation-section" aria-label="Partial plan generation">
            <div>
              <h2 className="section-title">Generate from partial information</h2>
              <p>Add any known details, then generate. Missing facts remain explicit.</p>
              {lookupPlan && (!sameUserHikeInput(userInput, lookupPlan.input) || lookupDurationSource !== lookupPlan.durationSource) ? <p role="status">Edits are not yet in the displayed list.</p> : null}
            </div>
            <button type="button" className="plan-generation-button"
              disabled={Boolean(lookupPlan && sameUserHikeInput(userInput, lookupPlan.input) && lookupDurationSource === lookupPlan.durationSource)}
              onClick={() => setLookupPlan({ recommendation: generateLookupRecommendation(lookupTrail, userInput, lookupDurationSource), input: { ...userInput }, durationSource: lookupDurationSource })}>
              {lookupPlan ? "Update partial packing list" : "Generate partial packing list"}
            </button>
          </section>
        ) : null}

        {selectedTrail ? (
          <section
            className="plan-generation-section"
            aria-labelledby="plan-generation-heading"
          >
            <div>
              <p className="section-kicker">Generation boundary</p>
              <h2 id="plan-generation-heading" className="section-title">
                {currentGeneratedPlan
                  ? "Update your packing list"
                  : "Generate your packing list"}
              </h2>
              <p className="section-subtitle">
                Finish your trip details, then generate once. You can keep
                editing before you update the list.
              </p>
            </div>
            <div className="plan-generation-action">
              <button
                type="button"
                className="plan-generation-button"
                onClick={handleGeneratePlan}
                disabled={!canGeneratePlan}
              >
                {isPlanContextLoading
                  ? "Loading current conditions..."
                  : liveAiState.status === "loading"
                    ? "Reviewing generated list..."
                    : !currentGeneratedPlan
                      ? "Generate packing list"
                      : hasNewerAlertContext
                        ? "Update list with live alerts"
                        : hasPendingPlanChanges
                          ? "Update packing list"
                          : "Packing list is current"}
              </button>
              <p aria-live="polite">
                {currentGeneratedPlan && hasNewerAlertContext
                  ? hasPendingPlanChanges
                    ? "New live NPS alert data and your edits are ready. Update the list when you are finished."
                    : "A newer live NPS alert check is available. Update the list when you are ready."
                  : currentGeneratedPlan && hasPendingPlanChanges
                    ? "Your edits are ready. Update the list when you are finished."
                    : currentGeneratedPlan
                      ? "The displayed list matches the trip details above."
                      : "Finish your trip details, then generate the list once."}
              </p>
            </div>
          </section>
        ) : null}

        {recommendation ? (
          <>
            <PackingListOutput
              recommendation={recommendation}
              weather={currentGeneratedPlan?.weather}
              alerts={currentGeneratedPlan?.alerts}
            />
            {!lookupTrail ? <SavedResultActions
              trail={selectedTrail}
              userInput={currentGeneratedPlan?.userInput ?? userInput}
              recommendation={recommendation}
            /> : null}
          </>
        ) : null}
        {displayedAiReview && aiInput ? (
          <AiReviewPanel
            review={displayedAiReview}
            liveOutcome={
              currentLiveAiState?.status === "ready"
                ? currentLiveAiState.result.outcome
                : undefined
            }
            providerModel={
              currentLiveAiState?.status === "ready"
                ? currentLiveAiState.result.provider.model
                : undefined
            }
            isLoading={currentLiveAiState?.status === "loading"}
            requestError={
              currentLiveAiState?.status === "error"
                ? currentLiveAiState.message
                : undefined
            }
            onRequestLiveReview={handleRequestAiReview}
          />
        ) : null}
      </div>
      </main>

      <footer className="site-footer">
        <div>
          <span className="footer-brand">
            <TrailPackIcon name="logo" className="h-5 w-5" />
            TrailPack
          </span>
          <p>
            Planning guidance only. Confirm conditions and closures with official
            park sources before leaving. <Link href="/privacy">Data and privacy</Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
