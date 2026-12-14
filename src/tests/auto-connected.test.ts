import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoConnectedDotState,
  canManualCheckAutoConnected,
  DEFAULT_AUTO_CONNECTED_SETTINGS,
  isReadyProbe,
  nextStableReadyCount,
  normalizeAutoConnectedSettings,
} from "../shared/auto-connected";
import type { AutoConnectedAccountState } from "../shared/types";

function state(
  accountId: string,
  status: AutoConnectedAccountState["status"],
  composerEnabled = status === "ready"
): AutoConnectedAccountState {
  return { accountId, status, composerEnabled, statusText: "", checkedAtMs: 0, guarded: true };
}

describe("Auto Connected settings", () => {
  it("defaults to disabled with 30s checks and a 120s wait", () => {
    assert.deepEqual(normalizeAutoConnectedSettings(undefined), DEFAULT_AUTO_CONNECTED_SETTINGS);
    assert.equal(DEFAULT_AUTO_CONNECTED_SETTINGS.enabled, false);
  });

  it("keeps only supported choices and known, de-duplicated accounts", () => {
    const normalized = normalizeAutoConnectedSettings(
      { enabled: true, accountIds: ["a", "a", "missing", "b"], checkIntervalSecs: 45, waitTimeoutSecs: 90 },
      ["a", "b"]
    );
    assert.deepEqual(normalized, {
      enabled: true,
      accountIds: ["a", "b"],
      checkIntervalSecs: 30,
      waitTimeoutSecs: 120,
    });
    assert.equal(
      normalizeAutoConnectedSettings({ checkIntervalSecs: 15, waitTimeoutSecs: 300 }).checkIntervalSecs,
      15
    );
    assert.equal(
      normalizeAutoConnectedSettings({ checkIntervalSecs: 15, waitTimeoutSecs: 300 }).waitTimeoutSecs,
      300
    );
  });
});

describe("Auto Connected status classification", () => {
  const settings = { enabled: true, accountIds: ["a", "b"], checkIntervalSecs: 30, waitTimeoutSecs: 120 };

  it("manual check needs the guard on with at least one guarded account", () => {
    assert.equal(canManualCheckAutoConnected(settings), true);
    assert.equal(canManualCheckAutoConnected({ ...settings, enabled: false }), false);
    assert.equal(canManualCheckAutoConnected({ ...settings, accountIds: [] }), false);
  });

  it("dot is off when disabled or nobody is guarded", () => {
    assert.equal(autoConnectedDotState({ ...settings, enabled: false }, []), "off");
    assert.equal(autoConnectedDotState({ ...settings, accountIds: [] }, []), "off");
  });

  it("dot is green only when every guarded account is ready or working", () => {
    assert.equal(autoConnectedDotState(settings, [state("a", "ready"), state("b", "working")]), "ready");
    assert.equal(autoConnectedDotState(settings, [state("a", "ready")]), "pending");
  });

  it("warming, cold and loading read as pending, never ready", () => {
    for (const status of ["cold", "loading", "warming"] as const) {
      assert.equal(autoConnectedDotState(settings, [state("a", "ready"), state("b", status)]), "pending");
      assert.equal(isReadyProbe(state("b", status, true)), false);
    }
  });

  it("needs_auth and error win over pending", () => {
    assert.equal(
      autoConnectedDotState(settings, [state("a", "warming"), state("b", "needs_auth")]),
      "error"
    );
    assert.equal(autoConnectedDotState(settings, [state("a", "ready"), state("b", "error")]), "error");
  });

  it("readiness needs a usable composer and two stable probes", () => {
    assert.equal(isReadyProbe(state("a", "ready", false)), false);
    let count = 0;
    count = nextStableReadyCount(count, state("a", "ready"));
    assert.equal(count, 1);
    count = nextStableReadyCount(count, state("a", "warming", true));
    assert.equal(count, 0);
    count = nextStableReadyCount(count, state("a", "ready"));
    count = nextStableReadyCount(count, state("a", "ready"));
    assert.equal(count, 2);
  });
});
