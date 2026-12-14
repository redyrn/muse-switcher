import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildGroupMemberPrompt,
  buildReviewStageInstruction,
  parseAtMentions,
  summarizeLatestRoundForContext,
} from "../shared/group-engine";
import type { GroupChatRecord } from "../shared/types";

const eligible = [{ key: { kind: "muse" as const, id: "m1" }, alias: "Juno" }];
const group: GroupChatRecord = {
  id: "g1",
  name: "Grup",
  members: eligible.map((e) => e.key),
  createdAtMs: 1,
  messages: [
    { id: "u1", role: "user", sender: null, senderName: "Saya", content: "Bandingkan dua strategi", createdAtMs: 1, status: "done", targets: [], error: null },
    { id: "r1", role: "assistant", sender: eligible[0].key, senderName: "Juno", content: "Pakai LRU.", createdAtMs: 2, status: "done", targets: [], error: null, stageLabel: "Draf Awal" },
  ],
  sharedContext: "Konteks bersama",
  sharedSkills: [{ id: "s1", name: "Ringkas", description: "", content: "Fokus poin utama", enabled: true }],
  memberRoles: [{ member: eligible[0].key, role: "Arsitek" }],
  workflowMode: "review",
  maxRelayHops: 2,
  threadBindings: [],
};

const CJK = /[\u4e00-\u9fff]/;

describe("Group prompt localization", () => {
  it("Indonesian prompt has Indonesian headers and no Chinese scaffolding", () => {
    const p = buildGroupMemberPrompt({
      group,
      memberKey: eligible[0].key,
      memberAlias: "Juno",
      eligibleMembers: eligible,
      rawUserContent: "Berikan saran arsitektur",
      stageInstruction: buildReviewStageInstruction("draft", "", "Juno", [], "id-ID"),
      includeKnowledge: true,
      lang: "id-ID",
    });
    assert.ok(p.combinedWebPrompt.includes("[Konteks Bersama]"));
    assert.ok(p.combinedWebPrompt.includes("[Pertanyaan Saat Ini]"));
    assert.ok(p.combinedWebPrompt.includes("jangan ulangi judul dalam kurung siku di atas"));
    assert.ok(!CJK.test(p.combinedWebPrompt), p.combinedWebPrompt);
  });

  it("English prompt has English headers and no Chinese scaffolding", () => {
    const p = buildGroupMemberPrompt({
      group,
      memberKey: eligible[0].key,
      memberAlias: "Juno",
      eligibleMembers: eligible,
      rawUserContent: "Give architecture advice",
      includeKnowledge: true,
      lang: "en-US",
    });
    assert.ok(p.combinedWebPrompt.includes("[Shared Context]"));
    assert.ok(p.combinedWebPrompt.includes("[Current Question]"));
    assert.ok(p.combinedWebPrompt.includes("do not repeat the bracketed headings above"));
    assert.ok(!CJK.test(p.combinedWebPrompt), p.combinedWebPrompt);
  });

  it("Chinese remains the default for legacy behavior", () => {
    const p = buildGroupMemberPrompt({
      group,
      memberKey: eligible[0].key,
      memberAlias: "Juno",
      eligibleMembers: eligible,
      rawUserContent: "给出架构建议",
      includeKnowledge: true,
    });
    assert.ok(p.combinedWebPrompt.includes("[当前问题]"));
    assert.ok(p.combinedWebPrompt.includes("不要复述上方方括号标题"));
  });

  it("review instructions and round summary follow language", () => {
    assert.ok(!CJK.test(buildReviewStageInstruction("critique", "draf", "Juno", [], "id-ID")));
    assert.ok(!CJK.test(buildReviewStageInstruction("synthesis", "draf", "Juno", [{ author: "A", content: "ok" }], "en-US")));
    const idSummary = summarizeLatestRoundForContext(group, "id-ID");
    assert.ok(idSummary && idSummary.includes("[Ringkasan Ronde"));
    const enSummary = summarizeLatestRoundForContext(group, "en-US");
    assert.ok(enSummary && enSummary.includes("[Round Summary"));
  });

  it("@semua mentions everyone like @all", () => {
    assert.equal(parseAtMentions("@semua tolong jawab", eligible).mentionAll, true);
    assert.equal(parseAtMentions("@all please answer", eligible).mentionAll, true);
  });
});
