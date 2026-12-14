import assert from "node:assert/strict";
import { describe, it} from "node:test";
import { translateZhToEn, translateZhToId} from "../renderer/i18n-dom";
import { translateEnToId} from "../renderer/i18n-id";
import { BUILTIN_SKILL_PRESETS, createDefaultBuiltinPlugins} from "../shared/skills-plugins";

const CJK = /[\u4e00-\u9fff]/;

// Seeded skill records (windows/src-tauri/src/models.rs default_skills) —
// display layer must localize name/category/description/content while the
// stored record stays untouched.
const SEEDED_SKILLS = [
{
name: "深度调研简报",
category: "调研分析",
description: "先给结论，再按事实、数据来源、竞品对比、风险与建议分节输出。",
content:
"# 深度调研简报规范\n- 开篇先给出 3 句以内的核心结论。\n- 区分\u3010已核实事实\u3011与\u3010合理推断\u3011，关键结论标注来源或依据。\n- 至少列出 2 条反面观点或潜在风险。\n- 结尾附带可执行的下一步行动清单。",
},
{
name: "严格代码评审",
category: "研发工程",
description: "按 P0/P1/P2 优先级定位安全漏洞、并发竞态与边界缺陷并给出最小修复补丁。",
content:
"# 严格代码评审清单\n- 按 P0（阻断/安全）、P1（逻辑缺陷/性能）、P2（可维护性）分级。\n- 重点核查空值边界、并发锁、鉴权越权、错误吞没与资源泄漏。\n- 每条问题给出具体代码位置与最小可行修复方案。",
},
{
name: "精炼中文表达",
category: "写作排版",
description: "去除空话与客套，直击要点，优先使用短句与结构化列表。",
content:
"# 精炼表达约束\n- 禁止开场寒暄和复述问题。\n- 优先用编号列表与 Markdown 表格表达复杂信息。\n- 若问题存在关键前提缺失，先给最优默认答案，再补充 1~2 个澄清问题。",
},
];

const SEEDED_QUICK_PROMPT_CONTENTS = [
"请将上述内容提炼为 3~5 条核心结论，并列出下一步行动项：",
"请逐条核查上述结论中的关键事实与数据来源，标出不确定项：",
"请把上述信息整理为结构化 Markdown 对比表格，突出差异与结论：",
"请顺着当前思路继续展开细节，补充可执行方案与潜在风险：",
];

describe("Skill & Plugin page localization", () => {
it("preset chips, descriptions, categories and contents localize to English and Indonesian", () => {
for (const p of BUILTIN_SKILL_PRESETS) {
for (const field of [p.name, p.description, p.category, p.content]) {
const en = translateZhToEn(field);
const id = translateZhToId(field);
assert.ok(!CJK.test(en), `EN still Chinese: ${field} -> ${en}`);
assert.ok(!CJK.test(id), `ID still Chinese: ${field} -> ${id}`);
if (field !== p.category) assert.notEqual(id, en, `ID should differ from EN for: ${field}`);
}
}
});

it("seeded skill cards localize fully (name, category, description, template content)", () => {
for (const sk of SEEDED_SKILLS) {
for (const field of [sk.name, sk.category, sk.description, sk.content]) {
assert.ok(!CJK.test(translateZhToEn(field)), `EN: ${field}`);
assert.ok(!CJK.test(translateZhToId(field)), `ID: ${field}`);
}
}
assert.equal(translateZhToId("调研分析"), "Riset & Analisis");
assert.equal(translateZhToId("写作排版"), "Penulisan & Pemformatan");
});

it("built-in plugin names and descriptions localize", () => {
for (const pl of createDefaultBuiltinPlugins(0)) {
for (const field of [pl.name, pl.description]) {
assert.ok(!CJK.test(translateZhToEn(field)), `EN: ${field}`);
assert.ok(!CJK.test(translateZhToId(field)), `ID: ${field}`);
}
for (const sc of pl.slashCommands?? []) {
for (const field of [sc.title, sc.description, sc.template]) {
assert.ok(!CJK.test(translateZhToEn(field)), `EN slash: ${field}`);
assert.ok(!CJK.test(translateZhToId(field)), `ID slash: ${field}`);
}
}
}
});

it("seeded quick prompt contents localize", () => {
for (const c of SEEDED_QUICK_PROMPT_CONTENTS) {
assert.ok(!CJK.test(translateZhToEn(c)), `EN: ${c}`);
assert.ok(!CJK.test(translateZhToId(c)), `ID: ${c}`);
}
});

it("Tips box fragments localize to Indonesian", () => {
assert.equal(translateEnToId("• Type"), "• Ketik");
assert.equal(
translateEnToId("in Muse composer for quick Skill autocomplete."),
"di composer Muse untuk pelengkapan Skill cepat."
);
assert.equal(
translateEnToId("• Use Skill & MCP Sync to audit one account and batch-sync to others."),
"• Gunakan Sinkronisasi Skill & MCP untuk mengaudit satu akun dan menyinkronkan sekaligus ke akun lain."
);
});

it("badges and preset-added toast localize", () => {
assert.equal(translateZhToEn("3 技能"), "3 Skills");
assert.equal(translateZhToId("3 技能"), "3 Skill");
assert.equal(translateZhToId('Added preset skill "Laporan Riset Mendalam"'), 'Skill preset "Laporan Riset Mendalam" ditambahkan');
});

it("user-edited content is left untouched", () => {
const mine = "Skill buatan saya sendiri, jangan diubah.";
assert.equal(translateZhToEn(mine), mine);
assert.equal(translateZhToId(mine), mine);
const zhMine = "我自己写的技能内容";
assert.equal(translateZhToEn(zhMine), zhMine);
assert.equal(translateZhToId(zhMine), zhMine);
});
});
