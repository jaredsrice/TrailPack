"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { buildAuthCallbackUrl } from "@/features/trailpack/lib/auth-redirect";
import type { UserHikeInput } from "@/features/trailpack/lib/packing";
import { buildSavedResultDraft } from "@/features/trailpack/lib/saved-results";
import { saveResultFromRoute } from "@/features/trailpack/lib/saved-results-client";
import { getSupabaseBrowserClient } from "@/features/trailpack/lib/supabase/browser";
import type { PackingRecommendation, TrailProfile } from "@/features/trailpack/types";
import { TrailPackIcon } from "./TrailPackIcon";

type AccountState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "signed-in"; email: string | null };

export function SavedResultActions({
  trail,
  userInput,
  recommendation,
}: {
  trail: TrailProfile | null;
  userInput: UserHikeInput;
  recommendation: PackingRecommendation;
}) {
  const [accountState, setAccountState] = useState<AccountState>({ status: "loading" });
  const [save, setSave] = useState<{
    recommendation: PackingRecommendation;
    status: "saving" | "saved" | "error";
  } | null>(null);
  const saveState = save?.recommendation === recommendation ? save.status : "idle";
  const [accountError, setAccountError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAccountState({ status: "unavailable" });
      return;
    }

    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active) {
          return;
        }
        if (error && !isAuthSessionMissingError(error)) {
          setAccountState({ status: "unavailable" });
          return;
        }
        setAccountState(
          data.user
            ? { status: "signed-in", email: data.user.email ?? null }
            : { status: "signed-out" },
        );
      } catch {
        if (active) {
          setAccountState({ status: "unavailable" });
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  async function handleGoogleSignIn() {
    setAccountError(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAccountState({ status: "unavailable" });
      return;
    }

    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: buildAuthCallbackUrl(window.location.origin),
          queryParams: { prompt: "select_account" },
        },
      });
      if (error || !data.url) {
        setAccountError("TrailPack could not start Google sign-in. Please try again.");
        return;
      }

      window.location.assign(data.url);
    } catch {
      setAccountError("TrailPack could not start Google sign-in. Please try again.");
    }
  }

  async function handleSave() {
    setSave({ recommendation, status: "saving" });
    try {
      await saveResultFromRoute(
        buildSavedResultDraft({ trail, userInput, recommendation }),
      );
      setSave((current) => current?.recommendation === recommendation ? { recommendation, status: "saved" } : current);
    } catch {
      setSave((current) => current?.recommendation === recommendation ? { recommendation, status: "error" } : current);
    }
  }

  async function handleSignOut() {
    setAccountError(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return;
    }
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        // Supabase removes the local session even when its remote global
        // sign-out request returns an error.
        setAccountState({ status: "signed-out" });
        setSave(null);
        setAccountError(
          "Signed out on this device, but TrailPack could not confirm sign-out with the account service.",
        );
        return;
      }
    } catch {
      setAccountError("TrailPack could not sign out. Please try again.");
      return;
    }
    setAccountState({ status: "signed-out" });
    setSave(null);
  }

  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-5 shadow-sm" aria-labelledby="save-plan-heading">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="section-kicker">Optional</p>
          <h2 id="save-plan-heading" className="text-xl font-semibold text-slate-950">
            Save this plan
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-700">
            {accountState.status === "signed-in"
              ? "Keep a private copy so you can return to it later."
              : "To save a private copy, sign in, then generate your list again when you return."}
          </p>
        </div>

        {accountState.status === "signed-in" ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saveState === "saving"}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-70"
            >
              <TrailPackIcon name="shield" className="h-4 w-4" />
              {saveState === "saving" ? "Saving…" : "Save this plan"}
            </button>
            <a href="/saved" className="rounded-lg border border-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-900">
              Saved plans
            </a>
          </div>
        ) : accountState.status === "signed-out" ? (
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white"
          >
            Sign in with Google to save
          </button>
        ) : null}
      </div>

      <details className="mt-4 border-t border-emerald-200 pt-3 text-sm text-slate-700">
        <summary className="cursor-pointer font-semibold text-emerald-900">
          What gets saved?
        </summary>
        <p className="mt-2 max-w-3xl">
          The trail summary, trip details that affect the list, recommendation,
          source labels, and creation time. Free-form notes are not saved.
        </p>
        <p className="mt-2">
          <Link href="/privacy" className="font-semibold text-emerald-900 underline underline-offset-2">
            Read data and privacy details
          </Link>
        </p>
      </details>

      {accountState.status === "signed-in" ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
          <span>Signed in{accountState.email ? ` as ${accountState.email}` : ""}.</span>
          <button type="button" onClick={handleSignOut} className="font-semibold text-emerald-900 underline underline-offset-2">
            Sign out
          </button>
          <span role="status">
            {saveState === "saved" ? <span className="font-medium text-emerald-800">Saved privately.</span> : null}
            {saveState === "error" ? <span className="font-medium text-red-800">TrailPack could not save this plan. Please try again.</span> : null}
          </span>
        </div>
      ) : null}

      {accountState.status === "unavailable" ? (
        <p className="mt-4 text-sm text-slate-700">
          Saved plans are temporarily unavailable. You can still use the full guest planner without an account.
        </p>
      ) : null}

      {accountError ? (
        <p role="alert" className="mt-4 text-sm font-medium text-red-800">
          {accountError}
        </p>
      ) : null}
    </section>
  );
}
