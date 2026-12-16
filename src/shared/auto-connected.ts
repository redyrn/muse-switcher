import type {
  AutoConnectedAccountState,
  AutoConnectedSettings,
  AutoConnectedStateKind,
} from "./types";

export const AUTO_CONNECTED_CHECK_INTERVALS = [15, 30, 60] as const;
export const AUTO_CONNECTED_WAIT_TIMEOUTS = [60, 120, 300] as const;
/** Parallel patrol cadence: refresh + click the chat box for every guarded
 * member at once (Redy explicitly does not care about PC load). */
export const AUTO_CONNECTED_PATROL_INTERVAL_SECS = 120;

export const DEFAULT_AUTO_CONNECTED_SETTINGS: AutoConnectedSettings = {
  enabled: false,
  accountIds: [],
  checkIntervalSecs: 15,
  waitTimeoutSecs: 300,
};

function pickChoice(value: unknown, choices: readonly number[], fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return choices.includes(n) ? n : fallback;
}

/** Normalize persisted / user-supplied Auto Connected settings to supported choices. */
export function normalizeAutoConnectedSettings(
  input: Partial<AutoConnectedSettings> | null | undefined,
  knownAccountIds?: string[]
): AutoConnectedSettings {
  const known = knownAccountIds ? new Set(knownAccountIds) : null;
  const seen = new Set<string>();
  const accountIds: string[] = [];
  for (const id of input?.accountIds || []) {
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    if (known && !known.has(id)) continue;
    seen.add(id);
    accountIds.push(id);
  }
  return {
    enabled: Boolean(input?.enabled),
    accountIds,
    checkIntervalSecs: pickChoice(
      input?.checkIntervalSecs,
      AUTO_CONNECTED_CHECK_INTERVALS,
      DEFAULT_AUTO_CONNECTED_SETTINGS.checkIntervalSecs
    ),
    waitTimeoutSecs: pickChoice(
      input?.waitTimeoutSecs,
      AUTO_CONNECTED_WAIT_TIMEOUTS,
      DEFAULT_AUTO_CONNECTED_SETTINGS.waitTimeoutSecs
    ),
  };
}

export type AutoConnectedDotState = "off" | "ready" | "pending" | "error";

/**
 * Top-bar dot summary for guarded accounts only.
 * Green requires every guarded account to be ready (working counts as connected);
 * needs_auth/error wins over pending, pending wins over ready.
 */
export function autoConnectedDotState(
  settings: AutoConnectedSettings,
  states: AutoConnectedAccountState[]
): AutoConnectedDotState {
  if (!settings.enabled || settings.accountIds.length === 0) return "off";
  const byId = new Map(states.map((s) => [s.accountId, s]));
  let pending = false;
  for (const id of settings.accountIds) {
    const status: AutoConnectedStateKind = byId.get(id)?.status || "cold";
    if (status === "needs_auth" || status === "error") return "error";
    if (status !== "ready" && status !== "working") pending = true;
  }
  return pending ? "pending" : "ready";
}

/** Manual "Check now" is only meaningful while the guard patrols at least one account. */
export function canManualCheckAutoConnected(settings: AutoConnectedSettings): boolean {
  return settings.enabled && settings.accountIds.length > 0;
}

/** A probe only counts toward readiness when the agent is ready and the composer is usable. */
export function isReadyProbe(
  probe: Pick<AutoConnectedAccountState, "status" | "composerEnabled"> | null | undefined
): boolean {
  return Boolean(probe && probe.status === "ready" && probe.composerEnabled);
}

export interface AutoConnectedProbeProof {
  /** Strict second-guard proof: network activity <45s, an open stream, or explicit Connected text. */
  strictProof: boolean;
  /** Probe itself failed ambiguously (eval error / timeout), not a clear idle read. */
  ambiguous?: boolean;
}

/**
 * Second guard ("satpam kedua") state transition. A raw ready read is only
 * confirmed `ready` with strict proof; without it the account sits in
 * `verifying` for one confirmation probe (~12s later) and is demoted to
 * `warming` on the second consecutive strict failure, so a page that merely
 * looks ready while its agent is idle never counts as connected. Working is
 * never demoted; an ambiguous probe keeps a confirmed/verifying state.
 * Returns the published status and the new consecutive-strict-failure count.
 */
export function nextConfirmedAutoConnectedStatus(
  previous: AutoConnectedStateKind | null | undefined,
  raw: AutoConnectedStateKind,
  proof: AutoConnectedProbeProof,
  strictFails: number
): { status: AutoConnectedStateKind; strictFails: number } {
  if (raw === "working") return { status: "working", strictFails: 0 };
  if (proof.ambiguous && (previous === "ready" || previous === "verifying" || previous === "working")) {
    return { status: previous, strictFails };
  }
  if (raw !== "ready") return { status: raw, strictFails: 0 };
  if (proof.strictProof) return { status: "ready", strictFails: 0 };
  const fails = strictFails + 1;
  return { status: fails >= 2 ? "warming" : "verifying", strictFails: fails };
}

/** Consecutive-ready counter for the dispatch gate; ready requires two stable probes. */
export function nextStableReadyCount(
  previous: number,
  probe: Pick<AutoConnectedAccountState, "status" | "composerEnabled"> | null | undefined
): number {
  return isReadyProbe(probe) ? previous + 1 : 0;
}

/** Patrol skips members detectably Working (never interrupt a turn) and
 * needs_auth (refreshing would disturb a pending approval / login form). */
export function shouldPatrolAutoConnected(status: AutoConnectedStateKind): boolean {
  return status !== "working" && status !== "needs_auth";
}
