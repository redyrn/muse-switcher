import { AUTO_ROUTE_COOLDOWN_MS, evaluateAccountQuota } from "./quota";
import type {
  ExternalAgentRecord,
  GroupChatRecord,
  GroupSharedSkill,
  MemberKey,
  MemberKind,
  MuseAccountRecord,
} from "./types";

export type GroupPromptLang = "zh-CN" | "en-US" | "id-ID";

export const GROUP_PROMPT_LABELS: Record<
  GroupPromptLang,
  {
    role: string;
    roleSuffix: (role: string) => string;
    sharedContext: string;
    enabledSkills: string;
    skillLine: (name: string, content: string) => string;
    a2aRelay: (alias: string, peers: string, hopsLeft: number) => string;
    stage: string;
    currentQuestion: string;
    footer: string;
  }
> = {
  "zh-CN": {
    role: "你的群聊角色",
    roleSuffix: (role) => `你的群聊角色：${role}（请侧重从该视角回答）。`,
    sharedContext: "[共享上下文]",
    enabledSkills: "[已启用技能]",
    skillLine: (name, content) => `- 《${name}》：${content}`,
    a2aRelay: (alias, peers, hopsLeft) =>
      `[A2A 接力规则] 你是「${alias}」。若需要其他成员继续补充或验证，可在回复末尾用 ${peers} 点名接力（剩余可接力 ${hopsLeft} 跳）；若结论已完整则无需点名。`,
    stage: "[阶段要求]",
    currentQuestion: "[当前问题]",
    footer: "（请直接回答「当前问题」，不要复述上方方括号标题）",
  },
  "en-US": {
    role: "Your Role",
    roleSuffix: (role) => `Your group role: ${role} (answer mainly from that perspective).`,
    sharedContext: "[Shared Context]",
    enabledSkills: "[Enabled Skills]",
    skillLine: (name, content) => `- "${name}": ${content}`,
    a2aRelay: (alias, peers, hopsLeft) =>
      `[A2A Relay Rules] You are "${alias}". If another member should continue or verify, mention them at the end of your reply with ${peers} (${hopsLeft} relay hops left); if your conclusion is complete, no mention is needed.`,
    stage: "[Stage Requirements]",
    currentQuestion: "[Current Question]",
    footer: "(Answer the [Current Question] directly; do not repeat the bracketed headings above)",
  },
  "id-ID": {
    role: "Peran Kamu",
    roleSuffix: (role) => `Peran grup kamu: ${role} (jawablah terutama dari sudut pandang itu).`,
    sharedContext: "[Konteks Bersama]",
    enabledSkills: "[Skill Aktif]",
    skillLine: (name, content) => `- "${name}": ${content}`,
    a2aRelay: (alias, peers, hopsLeft) =>
      `[Aturan Estafet A2A] Kamu adalah "${alias}". Jika anggota lain perlu melanjutkan atau memverifikasi, sebut mereka di akhir balasanmu dengan ${peers} (sisa ${hopsLeft} estafet); jika kesimpulanmu sudah lengkap, tidak perlu menyebut siapa pun.`,
    stage: "[Ketentuan Tahap]",
    currentQuestion: "[Pertanyaan Saat Ini]",
    footer: "(Jawab langsung [Pertanyaan Saat Ini], jangan ulangi judul dalam kurung siku di atas)",
  },
};

export function memberKeyId(key: MemberKey): string {
  return `${key.kind}:${key.id}`;
}

export function memberKeysEqual(a: MemberKey, b: MemberKey): boolean {
  return a.kind === b.kind && a.id === b.id;
}

export interface EligibleMember {
  key: MemberKey;
  alias: string;
}

function startsWithIgnoreCase(haystack: string, needle: string): number | null {
  if (!needle) return null;
  if (haystack.slice(0, needle.length).toLowerCase() === needle.toLowerCase()) {
    return needle.length;
  }
  return null;
}

function isAsciiAlnum(ch: string | undefined): boolean {
  return Boolean(ch && /^[a-z0-9]$/i.test(ch));
}

/**
 * Parses @all / @全体 / @member mentions from message text.
 */
export function parseAtMentions(
  content: string,
  eligibleMembers: EligibleMember[]
): { mentionAll: boolean; mentionedKeys: MemberKey[]; mentionedChannels: MemberKind[] } {
  const sorted = [...eligibleMembers].sort((a, b) => b.alias.length - a.alias.length);
  const mentionedKeys: MemberKey[] = [];
  const mentionedChannels: MemberKind[] = [];
  let mentionAll = false;

  const channelAliases: Array<[string, MemberKind]> = [
    ["muse", "muse"],
    ["api", "api"],
    ["cli", "cli"],
  ];

  let idx = 0;
  while (idx < content.length) {
    const ch = content[idx];
    if (ch !== "@" && ch !== "＠") {
      idx += 1;
      continue;
    }
    const prev = idx > 0 ? content[idx - 1] : undefined;
    if (isAsciiAlnum(prev)) {
      idx += 1;
      continue;
    }
    const after = content.slice(idx + 1);
    if (
      after.startsWith("全体成员") ||
      after.startsWith("全体") ||
      after.startsWith("所有人") ||
      (startsWithIgnoreCase(after, "semua") !== null && !isAsciiAlnum(after[5])) ||
      (startsWithIgnoreCase(after, "all") !== null && !isAsciiAlnum(after[3]))
    ) {
      mentionAll = true;
      idx += 1;
      continue;
    }

    let matchedMember = false;
    for (const item of sorted) {
      const mLen = startsWithIgnoreCase(after, item.alias);
      if (mLen !== null) {
        const lastChar = item.alias[item.alias.length - 1];
        const nextChar = after[mLen];
        if (isAsciiAlnum(lastChar) && isAsciiAlnum(nextChar)) continue;
        if (!mentionedKeys.some((k) => memberKeysEqual(k, item.key))) {
          mentionedKeys.push(item.key);
        }
        idx += 1 + mLen;
        matchedMember = true;
        break;
      }
    }
    if (matchedMember) continue;

    let matchedChannel = false;
    for (const [label, kind] of channelAliases) {
      const mLen = startsWithIgnoreCase(after, label);
      if (mLen !== null && !isAsciiAlnum(after[mLen])) {
        if (!mentionedChannels.includes(kind)) {
          mentionedChannels.push(kind);
        }
        idx += 1 + mLen;
        matchedChannel = true;
        break;
      }
    }
    if (!matchedChannel) idx += 1;
  }

  return { mentionAll, mentionedKeys, mentionedChannels };
}

export function stripRoutingMentions(
  content: string,
  eligibleMembers: EligibleMember[]
): string {
  const aliases = [...eligibleMembers.map((m) => m.alias), "全体成员", "全体", "所有人", "semua", "all", "muse", "api", "cli"].sort(
    (a, b) => b.length - a.length
  );

  let out = "";
  let i = 0;
  while (i < content.length) {
    const ch = content[i];
    if ((ch === "@" || ch === "＠") && !(i > 0 && isAsciiAlnum(content[i - 1]))) {
      const after = content.slice(i + 1);
      let matchLen: number | null = null;
      for (const alias of aliases) {
        const len = startsWithIgnoreCase(after, alias);
        if (len !== null) {
          const lastChar = alias[alias.length - 1];
          const nextChar = after[len];
          if (isAsciiAlnum(lastChar) && isAsciiAlnum(nextChar)) continue;
          matchLen = len;
          break;
        }
      }
      if (matchLen !== null) {
        i += 1 + matchLen;
        while (i < content.length && /[ \t、]/.test(content[i])) i += 1;
        continue;
      }
    }
    out += ch;
    i += 1;
  }

  const cleaned = out.replace(/^[\s，,、：:]+/, "").trim();
  return cleaned || content.trim();
}

export interface AutoRouteContext {
  accounts: MuseAccountRecord[];
  externalAgents: ExternalAgentRecord[];
  group: GroupChatRecord;
  busyMemberIds: Set<string>;
  cooldownUntilMs: Map<string, number>;
  lastAssignedMs: Map<string, number>;
  stickyChannelAccount: Map<string, MemberKey>;
  nowMs?: number;
  lang?: GroupPromptLang;
}

/**
 * Selects the best available account for a channel (e.g. "muse") by remaining quota,
 * skipping depleted/needs_auth/cooling-down/busy accounts when healthier options exist.
 */
export function selectAutoChannelAccount(
  ctx: AutoRouteContext,
  channel: MemberKind,
  eligibleMembers: EligibleMember[],
  excluded: MemberKey[]
): EligibleMember {
  const now = ctx.nowMs ?? Date.now();
  const lang = ctx.lang ?? "zh-CN";
  const channelLabel =
    channel === "muse" ? "Muse" : channel === "api" ? "OpenAI API" : lang === "zh-CN" ? "本地 CLI" : lang === "id-ID" ? "CLI Lokal" : "Local CLI";
  const candidatesRaw = eligibleMembers.filter(
    (m) => m.key.kind === channel && !excluded.some((ex) => memberKeysEqual(ex, m.key))
  );

  if (candidatesRaw.length === 0) {
    throw new Error(
      lang === "zh-CN"
        ? `渠道「${channelLabel}」下暂无可用成员`
        : lang === "id-ID"
          ? `Tidak ada anggota tersedia di kanal "${channelLabel}"`
          : `No available members on the "${channelLabel}" channel`
    );
  }

  const usable: Array<{
    member: EligibleMember;
    inCooldown: boolean;
    isBusy: boolean;
    tier: number;
    effectiveUsedPercent: number;
    stickyOk: boolean;
    lastAssigned: number;
  }> = [];

  for (const m of candidatesRaw) {
    const latestMsg = [...ctx.group.messages]
      .reverse()
      .find((msg) => msg.role === "assistant" && msg.sender && memberKeysEqual(msg.sender, m.key));
    if (latestMsg?.status === "needs_auth") continue;

    let evalQuota = { depleted: false, stickyOk: true, tier: 3, effectiveUsedPercent: 50 };
    if (m.key.kind === "muse") {
      const acc = ctx.accounts.find((a) => a.id === m.key.id);
      if (!acc || acc.authState === "logged_out") continue;
      evalQuota = evaluateAccountQuota(acc);
    }
    if (evalQuota.depleted) continue;

    const keyStr = memberKeyId(m.key);
    const isBusy =
      ctx.busyMemberIds.has(keyStr) ||
      ctx.group.messages.some(
        (msg) =>
          msg.sender &&
          memberKeysEqual(msg.sender, m.key) &&
          (msg.status === "queued" || msg.status === "sending" || msg.status === "streaming")
      );
    const inCooldown = (ctx.cooldownUntilMs.get(keyStr) ?? 0) > now;
    const lastAssigned = ctx.lastAssignedMs.get(keyStr) ?? 0;

    usable.push({
      member: m,
      inCooldown,
      isBusy,
      tier: evalQuota.tier,
      effectiveUsedPercent: evalQuota.effectiveUsedPercent,
      stickyOk: evalQuota.stickyOk,
      lastAssigned,
    });
  }

  if (usable.length === 0) {
    throw new Error(
      lang === "zh-CN"
        ? `渠道「${channelLabel}」下所有账号额度已耗尽或待授权`
        : lang === "id-ID"
          ? `Semua akun di kanal "${channelLabel}" kuotanya habis atau menunggu otorisasi`
          : `All accounts on the "${channelLabel}" channel are out of quota or awaiting approval`
    );
  }

  const stickyKey = ctx.stickyChannelAccount.get(`${ctx.group.id}:${channel}`);
  if (stickyKey) {
    const sticky = usable.find((c) => memberKeysEqual(c.member.key, stickyKey));
    if (sticky && !sticky.isBusy && !sticky.inCooldown && sticky.stickyOk) {
      return sticky.member;
    }
  }

  usable.sort((a, b) => {
    if (a.inCooldown !== b.inCooldown) return a.inCooldown ? 1 : -1;
    if (a.isBusy !== b.isBusy) return a.isBusy ? 1 : -1;
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.effectiveUsedPercent !== b.effectiveUsedPercent) {
      return a.effectiveUsedPercent - b.effectiveUsedPercent;
    }
    return a.lastAssigned - b.lastAssigned;
  });

  return usable[0].member;
}

export function buildGroupMemberPrompt(params: {
  group: GroupChatRecord;
  memberKey: MemberKey;
  memberAlias: string;
  eligibleMembers: EligibleMember[];
  rawUserContent: string;
  stageInstruction?: string | null;
  includeKnowledge: boolean;
  hopDepth?: number;
  extraSkills?: GroupSharedSkill[];
  lang?: GroupPromptLang;
}): { systemPrompt: string; userPrompt: string; combinedWebPrompt: string } {
  const {
    group,
    memberKey,
    memberAlias,
    eligibleMembers,
    rawUserContent,
    stageInstruction,
    includeKnowledge,
    hopDepth = 0,
    extraSkills = [],
    lang = "zh-CN",
  } = params;
  const L = GROUP_PROMPT_LABELS[lang];

  const cleanQuestion = stripRoutingMentions(rawUserContent, eligibleMembers);
  const myRole = group.memberRoles.find((r) => memberKeysEqual(r.member, memberKey))?.role.trim() || "";
  const allSkills = [...group.sharedSkills, ...extraSkills].filter((s) => s.enabled && s.content.trim());

  const sysSections: string[] = [];
  if (includeKnowledge) {
    if (myRole) {
      sysSections.push(L.roleSuffix(myRole));
    }
    if (group.sharedContext.trim()) {
      sysSections.push(`${L.sharedContext}\n${group.sharedContext.trim().slice(0, 3200)}`);
    }
    if (allSkills.length > 0) {
      const lines = allSkills.map((sk) => L.skillLine(sk.name.trim(), sk.content.trim()));
      sysSections.push(`${L.enabledSkills}\n${lines.join("\n").slice(0, 4200)}`);
    }
  }

  if (group.workflowMode === "a2a_relay") {
    const peers = eligibleMembers
      .filter((m) => !memberKeysEqual(m.key, memberKey))
      .map((m) => `@${m.alias}`);
    if (peers.length > 0 && hopDepth < group.maxRelayHops) {
      sysSections.push(L.a2aRelay(memberAlias, peers.join(" / "), group.maxRelayHops - hopDepth));
    }
  }

  const stageClean = (stageInstruction || "").trim();
  if (stageClean) {
    sysSections.push(`${L.stage}\n${stageClean}`);
  }

  const systemPrompt = sysSections.join("\n\n");
  const userPrompt = cleanQuestion;

  if (!systemPrompt) {
    return { systemPrompt: "", userPrompt, combinedWebPrompt: userPrompt };
  }

  const combinedWebPrompt = [systemPrompt, `${L.currentQuestion}\n${userPrompt}`, L.footer].join("\n\n");

  return { systemPrompt, userPrompt, combinedWebPrompt };
}

export function buildReviewStageInstruction(
  stage: "draft" | "critique" | "synthesis",
  draftText: string,
  draftAuthor: string,
  critiques: Array<{ author: string; content: string }> = [],
  lang: GroupPromptLang = "zh-CN"
): string {
  if (lang === "en-US") {
    if (stage === "draft") {
      return "You own the \u201cDraft\u201d stage: give a clear, actionable first version or core answer for the other members to cross-review.";
    }
    if (stage === "critique") {
      return [
        `You own the \u201cCross-Review\u201d stage. Here is the draft from \u201c${draftAuthor}\u201d:`,
        "---",
        draftText.slice(0, 3500),
        "---",
        "Point out gaps, boundary risks, flawed assumptions, or improvements, and suggest concrete fixes.",
      ].join("\n");
    }
    const critiqueSummary = critiques
      .map((c) => `[Review by ${c.author}]\n${c.content.slice(0, 1800)}`)
      .join("\n\n");
    return [
      `You own the \u201cSynthesis\u201d stage. Here are the draft from \u201c${draftAuthor}\u201d and the reviews:`,
      "--- Draft ---",
      draftText.slice(0, 2500),
      "--- Reviews ---",
      critiqueSummary.slice(0, 4000),
      "---",
      "Absorb the good suggestions, fix the issues found, and output the final version.",
    ].join("\n");
  }
  if (lang === "id-ID") {
    if (stage === "draft") {
      return "Kamu memegang tahap \u201cDraf Awal\u201d: berikan versi pertama atau jawaban inti yang jelas dan bisa dijalankan, untuk ditinjau silang anggota lain.";
    }
    if (stage === "critique") {
      return [
        `Kamu memegang tahap \u201cTinjauan Silang\u201d. Berikut draf dari \u201c${draftAuthor}\u201d:`,
        "---",
        draftText.slice(0, 3500),
        "---",
        "Tunjukkan kekurangan, risiko batas, asumsi yang keliru, atau hal yang bisa ditingkatkan, lalu usulkan perbaikan konkret.",
      ].join("\n");
    }
    const critiqueSummary = critiques
      .map((c) => `[Tinjauan dari ${c.author}]\n${c.content.slice(0, 1800)}`)
      .join("\n\n");
    return [
      `Kamu memegang tahap \u201cSintesis Akhir\u201d. Berikut draf dari \u201c${draftAuthor}\u201d dan hasil tinjauannya:`,
      "--- Draf ---",
      draftText.slice(0, 2500),
      "--- Tinjauan ---",
      critiqueSummary.slice(0, 4000),
      "---",
      "Serap saran yang baik, perbaiki masalah yang ditemukan, lalu keluarkan versi final.",
    ].join("\n");
  }
  if (stage === "draft") {
    return "你负责「方案初稿」阶段：请先给出一份结构清晰、可落地的首版方案或核心解答，供后续成员交叉评审。";
  }
  if (stage === "critique") {
    return [
      `你负责「交叉评审」阶段。以下是「${draftAuthor}」提交的方案初稿：`,
      "---",
      draftText.slice(0, 3500),
      "---",
      "请重点指出该初稿的遗漏、边界风险、假设漏洞或可优化点，并提出具体改进建议。",
    ].join("\n");
  }
  const critiqueSummary = critiques
    .map((c) => `【${c.author} 评审意见】\n${c.content.slice(0, 1800)}`)
    .join("\n\n");
  return [
    `你负责「综合定稿」阶段。以下是「${draftAuthor}」的方案初稿与评审意见：`,
    "--- 初稿 ---",
    draftText.slice(0, 2500),
    "--- 评审意见 ---",
    critiqueSummary.slice(0, 4000),
    "---",
    "请吸收合理建议、修正已发现问题，输出最终定稿结论。",
  ].join("\n");
}

export function summarizeLatestRoundForContext(
  group: GroupChatRecord,
  lang: GroupPromptLang = "zh-CN"
): string | null {
  let lastUserIdx = -1;
  for (let i = group.messages.length - 1; i >= 0; i -= 1) {
    if (group.messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return null;
  const userMsg = group.messages[lastUserIdx];
  const replies = group.messages
    .slice(lastUserIdx + 1)
    .filter((m) => m.role === "assistant" && m.status === "done" && m.content.trim());
  if (replies.length === 0) return null;

  const topic = userMsg.content.replace(/\s+/g, " ").trim().slice(0, 42);
  const heading =
    lang === "en-US"
      ? `[Round Summary \u00b7 ${topic}]`
      : lang === "id-ID"
        ? `[Ringkasan Ronde \u00b7 ${topic}]`
        : `[本轮结论汇总 \u00b7 ${topic}]`;
  const lines = [heading];
  for (const rep of replies) {
    const snippet = rep.content.replace(/\s+/g, " ").trim().slice(0, 320);
    const stageTag = rep.stageLabel ? (lang === "zh-CN" ? `（${rep.stageLabel}）` : ` (${rep.stageLabel})`) : "";
    lines.push(`- ${rep.senderName}${stageTag}: ${snippet}`);
  }
  return lines.join("\n");
}

export { AUTO_ROUTE_COOLDOWN_MS };
