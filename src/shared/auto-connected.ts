import type {
  AutoConnectedAccountState,
  AutoConnectedSettings,
  AutoConnectedStateKind,
} from "./types";

export const AUTO_CONNECTED_CHECK_INTERVALS = [15, 30, 60] as const;
export const AUTO_CONNECTED_WAIT_TIMEOUTS = [60, 120, 300] as const;

export const DEFAULT_AUTO_CONNECTED_SETTINGS: AutoConnectedSettings = {
  enabled: false,
  accountIds: [],
  checkIntervalSecs: 30,
  waitTimeoutSecs: 120,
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

/** Consecutive-ready counter for the dispatch gate; ready requires two stable probes. */
export function nextStableReadyCount(
  previous: number,
  probe: Pick<AutoConnectedAccountState, "status" | "composerEnabled"> | null | undefined
): number {
  return isReadyProbe(probe) ? previous + 1 : 0;
}
