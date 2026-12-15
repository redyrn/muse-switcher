import assert from "node:assert/strict";
import test from "node:test";
import { translateZhToId } from "../renderer/i18n-dom";

test("Grup Online panel status and title strings localize to Indonesian", () => {
  // bi() yields the English string for id-ID; the live-painted status line
  // and icon tooltip pass through localizeText -> translateZhToId.
  assert.equal(translateZhToId("Online — 1 member(s) ready"), "Online — 1 anggota siap");
  assert.equal(translateZhToId("Online — 5 member(s) ready"), "Online — 5 anggota siap");
  assert.equal(
    translateZhToId("Online — waiting for members to report ready."),
    "Online — menunggu anggota melapor siap."
  );
  assert.equal(translateZhToId("Connecting to the relay…"), "Menghubungkan ke relay…");
  assert.equal(
    translateZhToId("Off — the group is offline and members are unaware."),
    "Mati — grup offline dan anggota tidak mengetahuinya."
  );
  assert.equal(
    translateZhToId("Group Online on · Members ready"),
    "Grup Online aktif · Anggota siap"
  );
  assert.equal(
    translateZhToId("Group Online · Waiting for members"),
    "Grup Online · Menunggu anggota"
  );
  assert.equal(
    translateZhToId("Group Online is off · Click to view"),
    "Grup Online mati · Klik untuk melihat"
  );
});
