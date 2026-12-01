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
  // ---------- 学习理解 ----------
  {
    presetId: "learn-summary",
    categoryId: "cat_learn",
    title: "总结摘要",
    titleEn: "Summarize",
    prompt: `**输入**：【粘贴内容】
**输出**：
1. 一句话结论
2. 3—5 个要点
3. 待确认信息`,
    badges: ["📖 通用", "摘要提炼"],
  },
  {
    presetId: "learn-translate",
    categoryId: "cat_learn",
    title: "翻译转换",
    titleEn: "Translate",
    prompt: `**输入**：【粘贴内容】
**目标语言**：【填写】
**要求**：术语准确；有歧义时给直译版 + 自然版`,
    badges: ["🌐 通用", "术语准确"],
  },
  {
    presetId: "learn-framework",
    categoryId: "cat_learn",
    title: "基础框架认知构建",
    titleEn: "Framework Cognition",
    prompt: `**对象**：【填写研究对象】
**截止**：执行当天

**纵向分析**（时间轴）：
1. 诞生背景与关键推动者
2. 重要转折、成功与失败
3. 早期选择沉淀的能力/路径依赖/历史包袱

**横向分析**（同类对照）：
1. 选最值得比较的对象 + 理由
2. 统一维度对比强项、短板、独特性
3. 解释市场选择/放弃的原因

**双轴推演**：
1. 过去如何影响未来
2. 未来 3 条可能路径
3. 每条路径的前提与预警信号

**证据规则**：
- 优先一手来源（官方/原始数据/论文/财报/访谈）
- 结论就近标注来源与日期
- 事实/推断/观点分栏
- 冲突并列；无证据标「暂未核实」

**输出顺序**：核心结论 → 关键时间线 → 横向对比表 → 详细分析 → 未来判断 → 待确认问题

**约束**：通俗不堆资料；5000—8000 字，宁精勿水`,
    badges: ["横纵分析法", "深度研究", "路径推演", "来源可溯"],
  },
  {
    presetId: "learn-plan",
    categoryId: "cat_learn",
    title: "学习规划",
    titleEn: "Learning Plan",
    prompt: `**主题**：【填写】 **周期**：【填写】 **基础**：【填写】
**输出**：分阶段路径 → 每周任务 → 练习方式 → 检验标准`,
    badges: ["🗺 通用", "路径规划"],
  },

  // ---------- 内容创作 ----------
  {
    presetId: "write-marketing",
    categoryId: "cat_write",
    title: "营销文案",
    titleEn: "Marketing Copy",
    prompt: `**产品/活动**：【填写】 **平台**：【填写】 **人群**：【填写】 **卖点**：【填写】 **语气**：【填写】
**输出**：3 个版本 + 推荐理由`,
    badges: ["📣 通用", "文案转化"],
  },
  {
    presetId: "write-workplace",
    categoryId: "cat_write",
    title: "职场写作",
    titleEn: "Workplace Writing",
    prompt: `**类型**：【邮件/通知/汇报】 **对象**：【填写】 **目的**：【填写】 **语气**：【正式/简洁/委婉】
**必含**：【关键信息】`,
    badges: ["💼 通用", "职场沟通"],
  },
  {
    presetId: "write-rewrite",
    categoryId: "cat_write",
    title: "改写润色",
    titleEn: "Rewrite & Polish",
    prompt: `**原文**：【粘贴内容】
**方向**：【简洁/专业/口语/有说服力】
**输出**：改写版本 + 主要修改点说明`,
    badges: ["✨ 通用", "风格优化"],
  },
  {
    presetId: "write-structured",
    categoryId: "cat_write",
    title: "结构化输出",
    titleEn: "Structured Output",
    prompt: `**内容**：【粘贴】 **格式**：【Markdown/表格/清单/JSON】 **字段**：【填写】
**要求**：层级清晰，无遗漏`,
    badges: ["📋 通用", "结构整理"],
  },

  // ---------- 分析判断 ----------
  {
    presetId: "analyze-compare",
    categoryId: "cat_analyze",
    title: "对比评估",
    titleEn: "Comparative Evaluation",
    prompt: `**对象**：A=【填写】；B=【填写】
**维度**：【维度1/2/3】
**输出**：对比表 → 适用场景 → 最终建议`,
    badges: ["⚖ 通用", "多维对比"],
  },
  {
    presetId: "analyze-socratic",
    categoryId: "cat_analyze",
    title: "苏格拉底提问",
    titleEn: "Socratic Questioning",
    prompt: `**困惑**：【发生了什么、你怎么理解、卡在哪里】
**禁止**：先不给建议。

**规则**：
1. 每次只问一个问题，动态决定下一题
2. 区分：可验证事实 / 事实解读 / 价值判断 / 期望目标
3. 持续核查：模糊词、隐含前提、证据来源、对立解释、结论成立与否的影响
4. 每次提问前，一句话说明上一轮回答更新了哪些判断
5. 只提可能改变结论的问题；信息充足即终止

**问诊后输出**：
1. 最初问题
2. 真正想解决的问题
3. 已确认事实
4. 未验证假设
5. 最关键变量
6. 一个可用于行动的新问题

**确认新问题后**，再给判断、理由、行动方案`,
    badges: ["苏格拉底提问", "深度挖掘", "假设校验", "问题重构"],
  },
  {
    presetId: "analyze-debate",
    categoryId: "cat_analyze",
    title: "AI压力辩论",
    titleEn: "Red-Team Debate",
    prompt: `**观点**：【填写】
**场景**：答辩/多方质询
**要求**：无需委婉，直接攻击；动用全部论据、细节、逻辑，目标是证明该观点不成立
**输出**：漏洞清单 + 反驳论据 + 完善建议`,
    badges: ["红队测试", "漏洞排查", "立论打磨"],
  },
  {
    presetId: "analyze-attribution",
    categoryId: "cat_analyze",
    title: "归因分析",
    titleEn: "Root Cause Analysis",
    prompt: `**结果/问题**：【填写】
**输出**：直接原因 / 根本原因 / 外部因素
**格式**：原因 — 证据 — 影响`,
    badges: ["🔎 通用", "根因定位"],
  },
  {
    presetId: "analyze-panel",
    categoryId: "cat_analyze",
    title: "专家会诊",
    titleEn: "Expert Panel",
    prompt: `**问题**：【问题 + 已知事实 + 目标 + 约束】
**禁止**：先不给方案。

**步骤**：
1. 挑 3 个互补专业视角，说明必要性
2. 每个视角独立输出：如何重新定义问题 / 优先解决路径 / 其他视角忽视的独有风险 / 何种新证据会推翻判断
3. 三视角互相质疑，提炼：共识事实 / 核心分歧 / 隐含假设
4. 综合输出：推荐方案 / 适用条件 / 最大风险 / 退出止损 / 第一步行动

**约束**：视角不同质；不编造真实人物观点；信息不足时只问 1 个关键问题`,
    badges: ["多视角论证", "对冲决策", "假设辨析", "风险交叉校验"],
  },
  {
    presetId: "analyze-experiment",
    categoryId: "cat_analyze",
    title: "低成本最小实验",
    titleEn: "Low-Cost Minimum Experiment",
    prompt: `**决策**：【填写你的选择或想法】

**步骤**：
1. 找出 3 个需验证假设
2. 选最可能改变结论的核心假设
3. 设计低成本、可逆、【周期】内可完成的最小实验

**实验方案**：执行内容 / 时间与资源投入 / 观测指标 / 继续推进的信号 / 停止或放弃的信号 / 可获得的有效信息

**收尾**：明天即可启动的第一步`,
    badges: ["假设验证", "最小实验", "低成本试错", "决策校验"],
  },

  // ---------- 构思设计 ----------
  {
    presetId: "ideate-brainstorm",
    categoryId: "cat_ideate",
    title: "头脑风暴",
    titleEn: "Brainstorm",
    prompt: `**主题**：【填写】 **数量**：【填写】
**要求**：覆盖不同方向
**输出**：每个点子 = 一句话说明 + 可行性评分`,
    badges: ["💡 通用", "发散构思"],
  },
  {
    presetId: "ideate-requirement",
    categoryId: "cat_ideate",
    title: "需求深度理解",
    titleEn: "Deep Requirement Discovery",
    prompt: `**需求/问题**：【填写】
**禁止**：先不给方案。
**规则**：每次只问一个问题，持续递进追问，直到 95% 信心理解真实需求
**输出**：确认理解后，再给最终方案`,
    badges: ["需求挖掘", "渐进提问", "需求澄清", "方案前置"],
  },
  {
    presetId: "ideate-story",
    categoryId: "cat_ideate",
    title: "故事创意",
    titleEn: "Story Ideation",
    prompt: `**核心**：【主题/人物/场景】
**输出**：3 个故事创意，每个含冲突、转折、结局方向`,
    badges: ["🎬 通用", "叙事设计"],
  },
  {
    presetId: "ideate-analogy",
    categoryId: "cat_ideate",
    title: "跨界联想",
    titleEn: "Cross-Domain Analogy",
    prompt: `**从**：【领域A】 **到**：【领域B】
**输出**：3 个可借鉴类比 + 具体应用思路`,
    badges: ["🔗 通用", "迁移类比"],
  },

  // ---------- 工程执行 ----------
  {
    presetId: "execute-code",
    categoryId: "cat_execute",
    title: "代码开发",
    titleEn: "Code Development",
    prompt: `**功能**：【填写】 **语言/框架**：【填写】
**输出**：输入输出说明 / 关键代码 / 异常处理 / 最小测试用例`,
    badges: ["💻 通用", "开发实现"],
  },
  {
    presetId: "execute-doc",
    categoryId: "cat_execute",
    title: "文档撰写",
    titleEn: "Documentation",
    prompt: `**对象**：【项目/功能】 **类型**：【README/接口文档/操作手册】
**结构**：概述 → 使用步骤 → 参数说明 → 常见问题`,
    badges: ["📄 通用", "文档交付"],
  },
  {
    presetId: "execute-data",
    categoryId: "cat_execute",
    title: "数据整理",
    titleEn: "Data Preparation",
    prompt: `**数据**：【粘贴】 **目标结构**：【表格/字段】
**处理**：去重 → 缺失值标注 → 异常值提示`,
    badges: ["📊 通用", "数据清洗"],
  },
  {
    presetId: "execute-plan",
    categoryId: "cat_execute",
    title: "计划执行",
    titleEn: "Execution Planning",
    prompt: `**目标**：【填写】
**输出**：按阶段列任务 → 负责人 → 截止时间 → 依赖关系 → 验收标准`,
    badges: ["✅ 通用", "落地拆解"],
  },

  // ---------- 拆解复刻 ----------
  {
    presetId: "deconstruct-object",
    categoryId: "cat_deconstruct",
    title: "对象拆解",
    titleEn: "Object Deconstruction",
    prompt: `**对象/案例**：【填写】
**结构**：组成部分 → 功能 → 关系 → 关键成功因素
**附加**：指出可复用部分`,
    badges: ["🧱 通用", "结构拆解"],
  },
  {
    presetId: "deconstruct-reverse",
    categoryId: "cat_deconstruct",
    title: "逆向拆解复刻",
    titleEn: "Reverse Prompt Replication",
    prompt: `**参考对象**：【粘贴】
**对齐维度**：行文风格 / 段落结构 / 表达语气 / 输出格式 / 细节颗粒度 / 设计巧思

**输出**：
1. 可直接复用的最终提示词
2. 逐条注释：每条指令的作用与控制目标`,
    badges: ["逆向复刻", "提示词逆向", "风格对齐", "指令拆解"],
  },
  {
    presetId: "deconstruct-benchmark",
    categoryId: "cat_deconstruct",
    title: "标杆拆解-提炼可复用方法",
    titleEn: "Benchmark Deconstruction",
    prompt: `**范例**：【粘贴】 **想学会**：【填写】

**分析**：
1. 目标受众与核心目标
2. 结构与流程
3. 带来质量优势的关键决策
4. 验收/完成标准
5. 可迁移规律 vs 案例专属细节

**输出**：
1. 3—5 条通用规律
2. 可落地的操作清单
3. 一个低成本上手练习`,
    badges: ["标杆拆解", "逆向复盘", "方法迁移", "落地练习"],
  },
  {
    presetId: "deconstruct-failure",
    categoryId: "cat_deconstruct",
    title: "失败预演",
    titleEn: "Failure Pre-Mortem",
    prompt: `**项目/想法**：【填写】
**假设**：本项目最终失败。
**要求**：写一篇完整失败复盘，对标真实同类失败案例，推演贴合现实

**必答**：
1. 衰退信号最早出现的时间节点
2. 最致命的决策错误
3. 被忽视的核心风险
4. 重来第一个要调整的事项`,
    badges: ["失败复盘", "风险推演", "反事实分析", "项目校验"],
  },

  // ---------- 教学表达 ----------
  {
    presetId: "teach-dual",
    categoryId: "cat_teach",
    title: "双层解释",
    titleEn: "Dual-Layer Explanation",
    prompt: `**问题**：【填写】

**输出两个版本**：
1. 初学者版：面向普通长者，大白话，保证听懂
2. 专业版：面向专业人士，严谨，杜绝事实错误

**附加**：
1. 通俗说法与专业术语对照表
2. 最易理解偏差的易错点
3. 3 道自测题`,
    badges: ["双层解读", "专业释义", "分层教学", "概念拆解", "术语对照"],
  },
  {
    presetId: "teach-course",
    categoryId: "cat_teach",
    title: "课程设计",
    titleEn: "Course Design",
    prompt: `**主题**：【填写】 **时长**：【填写】
**结构**：学习目标 → 内容大纲 → 案例 → 互动环节 → 课后练习`,
    badges: ["📚 通用", "课程设计"],
  },
  {
    presetId: "teach-quiz",
    categoryId: "cat_teach",
    title: "练习出题",
    titleEn: "Exercise Design",
    prompt: `**知识点**：【填写】 **数量**：【填写】
**层次**：基础 / 应用 / 拓展
**输出**：题目 + 答案 + 解析`,
    badges: ["📝 通用", "测评设计"],
  },
  {
    presetId: "teach-expression",
    categoryId: "cat_teach",
    title: "表达转化",
    titleEn: "Audience Adaptation",
    prompt: `**内容**：【粘贴】 **受众**：【通俗/管理层/客户】
**要求**：保留关键信息，去掉不必要术语`,
    badges: ["🗣 通用", "受众适配"],
  },

  // ---------- 快捷区 ----------
  {
    presetId: "quick-expert",
    categoryId: "cat_quick",
    title: "专家角色预选",
    titleEn: "Expert Role Selection",
    prompt: `**场景**：【领域 + 问题类型】
**禁止**：先不作答。

**步骤**：
1. 匹配该细分领域顶尖专家（在世/历史均可，允许小众，但必须深耕该方向）
2. 信息不足时，提 2 个定位问题确认

**输出**：
1. 专家姓名 + 细分领域
2. 选择理由（三句话内）

**之后**：引导我描述详细问题`,
    badges: ["专家模拟", "角色匹配", "领域研讨", "视角代入"],
  },
  {
    presetId: "quick-system",
    categoryId: "cat_quick",
    title: "系统提示",
    titleEn: "System Prompt",
    prompt: `**定位**：【助手角色】
**规则**：【规则1；规则2；规则3】
**输出格式**：【填写】`,
    badges: ["🧠 高频", "全局规则"],
  },
  {
    presetId: "quick-translate",
    categoryId: "cat_quick",
    title: "翻译润色",
    titleEn: "Translate & Polish",
    prompt: `**内容**：【粘贴】 **目标**：【语言/风格】
**要求**：术语准确，表达自然`,
    badges: ["🌐 高频", "双语优化"],
  },
  {
    presetId: "quick-format",
    categoryId: "cat_quick",
    title: "格式化输出",
    titleEn: "Formatted Output",
    prompt: `**结果**：整理为【表格/JSON/Markdown/清单】 **字段**：【填写】
**约束**：不加无关解释`,
    badges: ["📋 高频", "结构转换"],
  },
  {
    presetId: "quick-checklist",
    categoryId: "cat_quick",
    title: "检查清单",
    titleEn: "Checklist",
    prompt: `**对象**：【任务/成果】
**覆盖**：完整性 / 准确性 / 风险点 / 验收标准`,
    badges: ["✅ 高频", "质量核对"],
  },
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
