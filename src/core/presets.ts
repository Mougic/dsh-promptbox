// presets.ts skeleton
export const PRESET_TABS = [
  { id: "cat_quick", name: "快捷区", nameEn: "Quick Access", builtin: "quick", order: 0 },
  { id: "cat_all", name: "全部", nameEn: "All", builtin: "all", order: 1 },
  { id: "cat_learn", name: "学习理解", nameEn: "Learning & Understanding", builtin: "primary", order: 100 },
  { id: "cat_write", name: "内容创作", nameEn: "Content Creation", builtin: "primary", order: 200 },
  { id: "cat_analyze", name: "分析判断", nameEn: "Analysis & Judgment", builtin: "primary", order: 300 },
  { id: "cat_ideate", name: "构思设计", nameEn: "Ideation & Design", builtin: "primary", order: 400 },
  { id: "cat_execute", name: "工程执行", nameEn: "Engineering Execution", builtin: "primary", order: 500 },
  { id: "cat_deconstruct", name: "拆解复刻", nameEn: "Deconstruction & Replication", builtin: "primary", order: 600 },
  { id: "cat_teach", name: "教学表达", nameEn: "Teaching & Explanation", builtin: "primary", order: 700 },
  { id: "cat_import", name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 },
];
export const PRESET_CARDS: any[] = [
  // 学习理解
  { presetId: "learn-summary", categoryId: "cat_learn", title: "总结摘要", titleEn: "Summarize", prompt: "请对以下内容进行总结摘要。\n【粘贴内容】", badges: ["通用"] },
  { presetId: "learn-translate", categoryId: "cat_learn", title: "翻译转换", titleEn: "Translate", prompt: "请将以下内容翻译为英文。\n【粘贴内容】" },
  { presetId: "learn-framework", categoryId: "cat_learn", title: "框架学习", titleEn: "Framework Learning", prompt: "请用框架化方法帮我学习以下知识。\n【粘贴内容】" },
  { presetId: "learn-plan", categoryId: "cat_learn", title: "学习计划", titleEn: "Study Plan", prompt: "请为我制定学习计划。\n【目标】" },
  // 内容创作
  { presetId: "write-marketing", categoryId: "cat_write", title: "营销文案", titleEn: "Marketing Copy", prompt: "请撰写营销文案。\n【产品信息】" },
  { presetId: "write-workplace", categoryId: "cat_write", title: "职场写作", titleEn: "Workplace Writing", prompt: "请帮我撰写职场文书。\n【场景】" },
  { presetId: "write-rewrite", categoryId: "cat_write", title: "改写润色", titleEn: "Rewrite & Polish", prompt: "请改写润色以下内容。\n【粘贴内容】" },
  { presetId: "write-structured", categoryId: "cat_write", title: "结构化写作", titleEn: "Structured Writing", prompt: "请按结构化大纲写作。\n【主题】" },
  // 分析判断
  { presetId: "analyze-compare", categoryId: "cat_analyze", title: "对比分析", titleEn: "Compare", prompt: "请对比以下选项。\n【选项】" },
  { presetId: "analyze-socratic", categoryId: "cat_analyze", title: "苏格拉底追问", titleEn: "Socratic Probe", prompt: "请用苏格拉底式追问帮我厘清。\n【问题】" },
  { presetId: "analyze-debate", categoryId: "cat_analyze", title: "正反辩论", titleEn: "Debate", prompt: "请正反两方辩论以下观点。\n【观点】" },
  { presetId: "analyze-attribution", categoryId: "cat_analyze", title: "归因分析", titleEn: "Attribution", prompt: "请做归因分析。\n【现象】" },
  { presetId: "analyze-panel", categoryId: "cat_analyze", title: "专家圆桌", titleEn: "Expert Panel", prompt: "请模拟专家圆桌讨论。\n【议题】" },
  { presetId: "analyze-experiment", categoryId: "cat_analyze", title: "实验设计", titleEn: "Experiment Design", prompt: "请设计对照实验。\n【假设】" },
  // 构思设计
  { presetId: "ideate-brainstorm", categoryId: "cat_ideate", title: "头脑风暴", titleEn: "Brainstorm", prompt: "请围绕主题头脑风暴。\n【主题】" },
  { presetId: "ideate-requirement", categoryId: "cat_ideate", title: "需求澄清", titleEn: "Requirement Clarify", prompt: "请帮我澄清需求。\n【需求】" },
  { presetId: "ideate-story", categoryId: "cat_ideate", title: "故事构思", titleEn: "Story Ideation", prompt: "请构思故事框架。\n【题材】" },
  { presetId: "ideate-analogy", categoryId: "cat_ideate", title: "类比迁移", titleEn: "Analogy", prompt: "请用类比方式帮助理解。\n【概念】" },
  // 工程执行
  { presetId: "execute-code", categoryId: "cat_execute", title: "代码生成", titleEn: "Code Generation", prompt: "请生成代码。\n【需求】" },
  { presetId: "execute-doc", categoryId: "cat_execute", title: "文档撰写", titleEn: "Doc Writing", prompt: "请撰写技术文档。\n【主题】" },
  { presetId: "execute-data", categoryId: "cat_execute", title: "数据分析", titleEn: "Data Analysis", prompt: "请分析数据。\n【数据】" },
  { presetId: "execute-plan", categoryId: "cat_execute", title: "执行计划", titleEn: "Execution Plan", prompt: "请制定执行计划。\n【目标】" },
  // 拆解复刻
  { presetId: "deconstruct-object", categoryId: "cat_deconstruct", title: "对象拆解", titleEn: "Object Deconstruction", prompt: "请拆解以下对象。\n【对象】" },
  { presetId: "deconstruct-reverse", categoryId: "cat_deconstruct", title: "逆向复刻", titleEn: "Reverse Engineering", prompt: "请逆向拆解实现方式。\n【样例】" },
  { presetId: "deconstruct-benchmark", categoryId: "cat_deconstruct", title: "对标分析", titleEn: "Benchmark", prompt: "请做对标分析。\n【对象】" },
  { presetId: "deconstruct-failure", categoryId: "cat_deconstruct", title: "失败复盘", titleEn: "Failure Review", prompt: "请复盘失败原因。\n【事件】" },
  // 教学表达
  { presetId: "teach-dual", categoryId: "cat_teach", title: "双语讲解", titleEn: "Dual-language Teaching", prompt: "请用中英双语讲解。\n【概念】" },
  { presetId: "teach-course", categoryId: "cat_teach", title: "课程设计", titleEn: "Course Design", prompt: "请设计课程大纲。\n【主题】" },
  { presetId: "teach-quiz", categoryId: "cat_teach", title: "测验出题", titleEn: "Quiz", prompt: "请出测验题。\n【知识点】" },
  { presetId: "teach-expression", categoryId: "cat_teach", title: "表达训练", titleEn: "Expression Training", prompt: "请训练我的表达能力。\n【场景】" },
  // 快捷区
  { presetId: "quick-expert", categoryId: "cat_quick", title: "专家模式", titleEn: "Expert Mode", prompt: "请以领域专家身份回答。\n【问题】" },
  { presetId: "quick-system", categoryId: "cat_quick", title: "系统提示词", titleEn: "System Prompt", prompt: "请生成系统提示词。\n【角色】" },
  { presetId: "quick-translate", categoryId: "cat_quick", title: "快捷翻译", titleEn: "Quick Translate", prompt: "请翻译。\n【内容】" },
  { presetId: "quick-format", categoryId: "cat_quick", title: "格式整理", titleEn: "Formatting", prompt: "请整理格式。\n【内容】" },
  { presetId: "quick-checklist", categoryId: "cat_quick", title: "检查清单", titleEn: "Checklist", prompt: "请生成检查清单。\n【事项】" },
];
export const PRESET_META = { totalCards: 35 };

export const PRESET_IDS = new Set(PRESET_CARDS.map((c) => c.presetId));

/**
 * 预置卡内容指纹（djb2）：只覆盖会影响用户可见内容的字段。
 * 用它替代「用户卡 vs 预置卡」的直接比较，才能区分「预置变了」与「用户改过」。
 */
export function presetSignature(preset: any): string {
  const raw = [preset.title, preset.titleEn, preset.prompt, preset.promptEn, JSON.stringify(preset.badges || [])].join("\u0001");
  let hash = 5381;
  for (let i = 0; i < raw.length; i++) hash = ((hash << 5) + hash + raw.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

// ---------- 预置合并与升级（3.8 升级策略） ----------
// pluginVersion: 当前插件语义化版本主号；dismissedPresetIds 上限 LRU 清理。
export function mergePresets(state, pluginVersion) {
  let categories = [...(state.categories || [])];
  const dismissedCats = state.dismissedPresetCats || [];
  // 预置分类：已存在则更新 presetVersion；不存在时，内置 Tab（快捷区/全部/新导入）
  // 始终重建，主 Tab 仅在未被用户 dismiss 时重建（规格 3.8）
  for (const t of PRESET_TABS) {
    const existing = categories.find((c) => c.id === t.id);
    if (existing) {
      existing.presetVersion = pluginVersion;
    } else if (t.builtin !== "primary" || !dismissedCats.includes(t.id)) {
      categories.push({ ...t, presetVersion: pluginVersion });
    }
  }
  const cards: any[] = [];
  const seenPresets = new Set();
  for (const c of state.cards || []) {
    cards.push(c);
    if (c.presetId) seenPresets.add(c.presetId);
  }
  let dismissed = [...(state.dismissedPresetIds || [])];
  for (const p of PRESET_CARDS) {
    const existing = (state.cards || []).find((c) => c.presetId === p.presetId && !c.deletedAt);
    if (existing) {
      // 用内容指纹判断「预置本身有没有变」：
      // 直接比较用户卡与预置卡的内容是错的 —— 用户改过标题/正文就永远"不一样"，
      // 结果是每次启动都把所有改过的预置卡重标为「有更新」（旧实现的问题）。
      const sig = presetSignature(p);
      if (existing.presetHash === sig) continue;
      if (existing.userModified) {
        // 已修改：不覆盖；仅当预置内容确实变化时标记「有更新」，供 UI 展示对比
        existing.presetHasUpdate = true;
      } else {
        // 未修改：随版本同步 title/prompt/badges（规格 3.8）
        existing.title = p.title;
        existing.titleEn = p.titleEn;
        existing.prompt = p.prompt;
        existing.badges = [...(p.badges || [])];
        existing.presetVersion = pluginVersion;
        existing.presetHash = sig;
        delete existing.presetHasUpdate;
      }
      continue;
    }
    if (dismissed.includes(p.presetId)) continue; // 用户删除过的预置卡不复活
    // 所属预置分类已被用户删除：卡也不复活
    if (dismissedCats.includes(p.categoryId)) continue;
    cards.push({
      id: "pp_" + p.presetId,
      presetId: p.presetId,
      presetVersion: pluginVersion,
      presetHash: presetSignature(p),
      userModified: false,
      title: p.title,
      titleEn: p.titleEn,
      prompt: p.prompt,
      categoryId: p.categoryId,
      tags: [],
      badges: p.badges || [],
      order: nextOrderFrom(cards.filter((x) => x.categoryId === p.categoryId)),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      usageCount: 0,
    });
  }
  // dismissedPresetIds 上限 200 LRU
  while (dismissed.length > 200) dismissed.shift();
  return { state: { ...state, version: 1, categories, cards, dismissedPresetIds: dismissed, dismissedPresetCats: dismissedCats } };
}

function nextOrderFrom(cards) {
  return Math.max(0, ...cards.map((c) => c.order)) + 100;
}

// ---------- 预置卡更新查询（3.8：已修改的预置卡有更新时提示） ----------
/** 返回 state 中所有「用户改过且预置有新版本」的卡（presetHasUpdate=true） */
export function cardsWithPresetUpdate(state) {
  return (state.cards || []).filter((c) => c.presetHasUpdate && !c.deletedAt);
}

/** 用户查看对比后清除「有更新」标记（UI 调用）；同时记下当前预置指纹，避免下次启动又亮起 */
export function dismissPresetUpdate(state, cardId) {
  const c = (state.cards || []).find((x) => x.id === cardId);
  if (!c) return false;
  delete c.presetHasUpdate;
  const preset = c.presetId ? PRESET_CARDS.find((p) => p.presetId === c.presetId) : null;
  if (preset) c.presetHash = presetSignature(preset);
  return true;
}
