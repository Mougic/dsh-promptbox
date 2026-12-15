// presets.ts — v3.0 预置（35 卡 / 8 内容分类 + 全部 + 新导入，共 10 分类）
// 口径：预置只在全新安装时由 seedPresets 注入一次；老用户升级不注入、不更新、
// 不复活已删预置。是否首装由 bootstrapState 以存储主键是否存在判定。
// 内容分类名保留 emoji 前缀，nameEn 同样保留 emoji 前缀；
// src/i18n/presets.en.json 的 tabs/glossary/cards 与本文件同步（glossary 键为中文分类名原文）。
export const PRESET_TABS = [
  { id: "cat_quick", name: "⚡ 快捷区", nameEn: "⚡ Quick Access", builtin: "quick", order: 0 },
  { id: "cat_all", name: "全部", nameEn: "All", builtin: "all", order: 1 },
  { id: "cat_learn", name: "📖 学习理解", nameEn: "📖 Learning & Understanding", builtin: "primary", order: 100 },
  { id: "cat_write", name: "✍ 内容创作", nameEn: "✍ Content Creation", builtin: "primary", order: 200 },
  { id: "cat_analyze", name: "🔍 分析判断", nameEn: "🔍 Analysis & Judgment", builtin: "primary", order: 300 },
  { id: "cat_ideate", name: "💡 构思设计", nameEn: "💡 Ideation & Design", builtin: "primary", order: 400 },
  { id: "cat_execute", name: "⚙ 工程执行", nameEn: "⚙ Engineering Execution", builtin: "primary", order: 500 },
  { id: "cat_deconstruct", name: "🔧 拆解复刻", nameEn: "🔧 Deconstruction & Replication", builtin: "primary", order: 600 },
  { id: "cat_teach", name: "🎓 教学表达", nameEn: "🎓 Teaching & Explanation", builtin: "primary", order: 700 },
  { id: "cat_import", name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 },
];

// 卡片顺序与用户预置表一致（快捷区在前）；order 类内递增（100 起步）。
export const PRESET_CARDS: any[] = [
  // ---------- ⚡ 快捷区 ----------
  {
    presetId: "quick-expert",
    categoryId: "cat_quick",
    title: "专家角色预选",
    titleEn: "Expert Role Preselection",
    prompt: `场景：{{领域 + 问题类型}}
禁止：先不作答。
步骤：
1. 匹配该细分领域顶尖专家（在世 / 历史均可，允许小众，但必须深耕该方向）
2. 信息不足时，提 2 个定位问题确认
输出：
1. 专家姓名 + 细分领域
2. 选择理由（三句话内）
之后：引导我描述详细问题`,
    promptEn: `Scenario: {{field + question type}}
Forbidden: Do not answer yet.
Steps:
1. Match a top expert in this niche (living or historical; obscure is fine, but they must be deeply specialized in this direction)
2. If information is insufficient, ask 2 clarifying questions to confirm
Output:
1. Expert name + niche
2. Reason for choosing them (within three sentences)
Then: Guide me to describe the detailed question`,
    badges: ["专家模拟", "角色匹配", "领域研讨", "视角代入"],
    badgesEn: ["Expert simulation", "Role matching", "Domain discussion", "Perspective adoption"],
    order: 100,
  },
  {
    presetId: "quick-system",
    categoryId: "cat_quick",
    title: "系统提示",
    titleEn: "System Prompt",
    prompt: `定位：{{助手角色}}
规则：{{规则 1；规则 2；规则 3}}
输出格式：{{填写}}`,
    promptEn: `Role: {{assistant role}}
Rules: {{rule 1; rule 2; rule 3}}
Output format: {{fill in}}`,
    badges: ["🧠 高频", "全局规则"],
    badgesEn: ["🧠 Frequent", "Global rules"],
    order: 200,
  },
  {
    presetId: "quick-translate",
    categoryId: "cat_quick",
    title: "翻译润色",
    titleEn: "Translate & Polish",
    prompt: `内容：{{粘贴}}
目标：{{语言 / 风格}}
要求：术语准确，表达自然`,
    promptEn: `Content: {{paste}}
Goal: {{language / style}}
Requirements: Accurate terminology, natural expression`,
    badges: ["🌐 高频", "双语优化"],
    badgesEn: ["🌐 Frequent", "Bilingual polish"],
    order: 300,
  },
  {
    presetId: "quick-format",
    categoryId: "cat_quick",
    title: "格式化输出",
    titleEn: "Formatted Output",
    prompt: `结果：整理为 {{表格 / JSON/Markdown/ 清单}}
字段：{{填写}}
约束：不加无关解释`,
    promptEn: `Result: Organize into {{table / JSON/Markdown/ checklist}}
Fields: {{fill in}}
Constraint: No unrelated explanation`,
    badges: ["📋 高频", "结构转换"],
    badgesEn: ["📋 Frequent", "Structure conversion"],
    order: 400,
  },
  {
    presetId: "quick-checklist",
    categoryId: "cat_quick",
    title: "检查清单",
    titleEn: "Checklist",
    prompt: `对象：{{任务 / 成果}}
覆盖：完整性 / 准确性 / 风险点 / 验收标准`,
    promptEn: `Subject: {{task / deliverable}}
Cover: Completeness / Accuracy / Risks / Acceptance criteria`,
    badges: ["✅ 高频", "质量核对"],
    badgesEn: ["✅ Frequent", "Quality check"],
    order: 500,
  },
  // ---------- 📖 学习理解 ----------
  {
    presetId: "learn-summary",
    categoryId: "cat_learn",
    title: "总结摘要",
    titleEn: "Summary",
    prompt: `输入：{{粘贴内容}}
输出：
1. 一句话结论
2. 3—5 个要点
3. 待确认信息`,
    promptEn: `Input: {{paste content}}
Output:
1. One-sentence conclusion
2. 3-5 key points
3. Information to confirm`,
    badges: ["📖 通用", "摘要提炼"],
    badgesEn: ["📖 General", "Summary extraction"],
    order: 100,
  },
  {
    presetId: "learn-translate",
    categoryId: "cat_learn",
    title: "翻译转换",
    titleEn: "Translation",
    prompt: `输入：{{粘贴内容}}
目标语言：{{填写}}
要求：术语准确；有歧义时给直译版 + 自然版`,
    promptEn: `Input: {{paste content}}
Target language: {{fill in}}
Requirements: Accurate terminology; if ambiguous, give a literal version + a natural version`,
    badges: ["🌐 通用", "术语准确"],
    badgesEn: ["🌐 General", "Accurate terminology"],
    order: 200,
  },
  {
    presetId: "learn-framework",
    categoryId: "cat_learn",
    title: "基础框架认知构建",
    titleEn: "Building a Foundational Framework",
    prompt: `对象：{{填写研究对象}}
截止：执行当天
纵向分析（时间轴）：
1. 诞生背景与关键推动者
2. 重要转折、成功与失败
3. 早期选择沉淀的能力 / 路径依赖 / 历史包袱
横向分析（同类对照）：
1. 选最值得比较的对象 + 理由
2. 统一维度对比强项、短板、独特性
3. 解释市场选择 / 放弃的原因
双轴推演：
1. 过去如何影响未来
2. 未来 3 条可能路径
3. 每条路径的前提与预警信号
证据规则：
- 优先一手来源（官方 / 原始数据 / 论文 / 财报 / 访谈）
- 结论就近标注来源与日期
- 事实 / 推断 / 观点分栏
- 冲突并列；无证据标「暂未核实」
输出顺序：核心结论 → 关键时间线 → 横向对比表 → 详细分析 → 未来判断 → 待确认问题
约束：通俗不堆资料；5000—8000 字，宁精勿水`,
    promptEn: `Subject: {{fill in the subject to study}}
Cutoff: The day this is run
Vertical analysis (timeline):
1. Origin, background, and key drivers
2. Major turning points, successes, and failures
3. Capabilities left by early choices / path dependence / historical baggage
Horizontal analysis (peer comparison):
1. Pick the most worthwhile peer to compare + reason
2. Compare strengths, weaknesses, and uniqueness on shared dimensions
3. Explain why the market chose / abandoned it
Combined outlook:
1. How the past shapes the future
2. Three possible future paths
3. Preconditions and warning signs for each path
Evidence rules:
- Prefer primary sources (official / raw data / papers / financial reports / interviews)
- Cite source and date next to each conclusion
- Separate facts / inferences / opinions
- Present conflicts side by side; mark unsupported claims "unverified"
Output order: Core conclusion → Key timeline → Horizontal comparison table → Detailed analysis → Outlook → Questions to confirm
Constraints: Plain language, no source dumping; 5,000-8,000 words, depth over padding`,
    badges: ["横纵分析法", "深度研究", "路径推演", "来源可溯"],
    badgesEn: ["Horizontal-vertical analysis", "Deep research", "Path projection", "Traceable sources"],
    order: 300,
  },
  {
    presetId: "learn-plan",
    categoryId: "cat_learn",
    title: "学习规划",
    titleEn: "Learning Plan",
    prompt: `主题：{{填写}}
周期：{{填写}}
基础：{{填写}}
输出：分阶段路径 → 每周任务 → 练习方式 → 检验标准`,
    promptEn: `Topic: {{fill in}}
Timeframe: {{fill in}}
Current level: {{fill in}}
Output: Staged path → Weekly tasks → Practice methods → Checkpoints`,
    badges: ["🗺 通用", "路径规划"],
    badgesEn: ["🗺 General", "Path planning"],
    order: 400,
  },
  // ---------- ✍ 内容创作 ----------
  {
    presetId: "write-marketing",
    categoryId: "cat_write",
    title: "营销文案",
    titleEn: "Marketing Copy",
    prompt: `产品 / 活动：{{填写}}
平台：{{填写}}
人群：{{填写}}
卖点：{{填写}}
语气：{{填写}}
输出：3 个版本 + 推荐理由`,
    promptEn: `Product / campaign: {{fill in}}
Platform: {{fill in}}
Audience: {{fill in}}
Selling points: {{fill in}}
Tone: {{fill in}}
Output: 3 versions + recommendation rationale`,
    badges: ["📣 通用", "文案转化"],
    badgesEn: ["📣 General", "Copy conversion"],
    order: 100,
  },
  {
    presetId: "write-workplace",
    categoryId: "cat_write",
    title: "职场写作",
    titleEn: "Workplace Writing",
    prompt: `类型：{{邮件 / 通知 / 汇报}}
对象：{{填写}}
目的：{{填写}}
语气：{{正式 / 简洁 / 委婉}}
必含：{{关键信息}}`,
    promptEn: `Type: {{email / notice / report}}
Recipient: {{fill in}}
Purpose: {{fill in}}
Tone: {{formal / concise / diplomatic}}
Must include: {{key information}}`,
    badges: ["💼 通用", "职场沟通"],
    badgesEn: ["💼 General", "Workplace communication"],
    order: 200,
  },
  {
    presetId: "write-rewrite",
    categoryId: "cat_write",
    title: "改写润色",
    titleEn: "Rewrite & Polish",
    prompt: `原文：{{粘贴内容}}
方向：{{简洁 / 专业 / 口语 / 有说服力}}
输出：改写版本 + 主要修改点说明`,
    promptEn: `Original: {{paste content}}
Direction: {{concise / professional / conversational / persuasive}}
Output: Rewritten version + explanation of main changes`,
    badges: ["✨ 通用", "风格优化"],
    badgesEn: ["✨ General", "Style improvement"],
    order: 300,
  },
  {
    presetId: "write-structured",
    categoryId: "cat_write",
    title: "结构化输出",
    titleEn: "Structured Output",
    prompt: `内容：{{粘贴}}
格式：{{Markdown / 表格 / 清单 / JSON}}
字段：{{填写}}
要求：层级清晰，无遗漏`,
    promptEn: `Content: {{paste}}
Format: {{Markdown / table / checklist / JSON}}
Fields: {{fill in}}
Requirements: Clear hierarchy, nothing omitted`,
    badges: ["📋 通用", "结构整理"],
    badgesEn: ["📋 General", "Structure organization"],
    order: 400,
  },
  // ---------- 🔍 分析判断 ----------
  {
    presetId: "analyze-compare",
    categoryId: "cat_analyze",
    title: "对比评估",
    titleEn: "Comparative Evaluation",
    prompt: `对象：A={{填写}}；B={{填写}}
维度：{{维度 1/2/3}}
输出：对比表 → 适用场景 → 最终建议`,
    promptEn: `Subjects: A={{fill in}}; B={{fill in}}
Dimensions: {{dimension 1/2/3}}
Output: Comparison table → Applicable scenarios → Final recommendation`,
    badges: ["⚖ 通用", "多维对比"],
    badgesEn: ["⚖ General", "Multi-dimensional comparison"],
    order: 100,
  },
  {
    presetId: "analyze-socratic",
    categoryId: "cat_analyze",
    title: "苏格拉底提问",
    titleEn: "Socratic Questioning",
    prompt: `困惑：{{发生了什么、你怎么理解、卡在哪里}}
禁止：先不给建议。
规则：
1. 每次只问一个问题，动态决定下一题
2. 区分：可验证事实 / 事实解读 / 价值判断 / 期望目标
3. 持续核查：模糊词、隐含前提、证据来源、对立解释、结论成立与否的影响
4. 每次提问前，一句话说明上一轮回答更新了哪些判断
5. 只提可能改变结论的问题；信息充足即终止
问诊后输出：
1. 最初问题
2. 真正想解决的问题
3. 已确认事实
4. 未验证假设
5. 最关键变量
6. 一个可用于行动的新问题
确认新问题后，再给判断、理由、行动方案`,
    promptEn: `Confusion: {{what happened, how you understand it, where you are stuck}}
Forbidden: Do not give advice yet.
Rules:
1. Ask one question at a time; decide the next question dynamically
2. Distinguish: verifiable facts / interpretations of facts / value judgments / desired outcomes
3. Keep checking: vague terms, hidden assumptions, evidence sources, opposing explanations, and what rides on whether the conclusion holds
4. Before each question, state in one sentence what the previous answer changed
5. Ask only questions that could change the conclusion; stop once information is sufficient
After the questioning, output:
1. The original problem
2. The real problem to solve
3. Confirmed facts
4. Unverified assumptions
5. The most critical variable
6. One new, actionable question
Once the new question is confirmed, then give judgment, reasoning, and an action plan`,
    badges: ["苏格拉底提问", "深度挖掘", "假设校验", "问题重构"],
    badgesEn: ["Socratic questioning", "Deep exploration", "Assumption checking", "Problem reframing"],
    order: 200,
  },
  {
    presetId: "analyze-debate",
    categoryId: "cat_analyze",
    title: "AI 压力辩论",
    titleEn: "AI Pressure Debate",
    prompt: `观点：{{填写}}
场景：答辩 / 多方质询
要求：无需委婉，直接攻击；动用全部论据、细节、逻辑，目标是证明该观点不成立
输出：漏洞清单 + 反驳论据 + 完善建议`,
    promptEn: `Viewpoint: {{fill in}}
Scenario: Defense / multi-party questioning
Requirements: No need to be polite; attack directly. Use all arguments, details, and logic, with the goal of proving the viewpoint wrong
Output: List of weaknesses + counterarguments + suggestions for improvement`,
    badges: ["红队测试", "漏洞排查", "立论打磨"],
    badgesEn: ["Red-team testing", "Weakness hunting", "Argument refinement"],
    order: 300,
  },
  {
    presetId: "analyze-attribution",
    categoryId: "cat_analyze",
    title: "归因分析",
    titleEn: "Attribution Analysis",
    prompt: `结果 / 问题：{{填写}}
输出：直接原因 / 根本原因 / 外部因素
格式：原因 — 证据 — 影响`,
    promptEn: `Outcome / problem: {{fill in}}
Output: Direct causes / Root causes / External factors
Format: Cause — evidence — impact`,
    badges: ["🔎 通用", "根因定位"],
    badgesEn: ["🔎 General", "Root cause identification"],
    order: 400,
  },
  {
    presetId: "analyze-panel",
    categoryId: "cat_analyze",
    title: "专家会诊",
    titleEn: "Expert Panel",
    prompt: `问题：{{问题 + 已知事实 + 目标 + 约束}}
禁止：先不给方案。
步骤：
1. 挑 3 个互补专业视角，说明必要性
2. 每个视角独立输出：如何重新定义问题 / 优先解决路径 / 其他视角忽视的独有风险 / 何种新证据会推翻判断
3. 三视角互相质疑，提炼：共识事实 / 核心分歧 / 隐含假设
4. 综合输出：推荐方案 / 适用条件 / 最大风险 / 退出止损 / 第一步行动
约束：视角不同质；不编造真实人物观点；信息不足时只问 1 个关键问题`,
    promptEn: `Problem: {{problem + known facts + goal + constraints}}
Forbidden: Do not give a solution yet.
Steps:
1. Pick 3 complementary professional perspectives and explain why each is necessary
2. Each perspective independently outputs: how it redefines the problem / priority solution path / unique risks other perspectives overlook / what new evidence would overturn its judgment
3. The three perspectives challenge each other; distill: consensus facts / core disagreements / hidden assumptions
4. Synthesis: recommended plan / applicable conditions / biggest risk / exit and stop-loss / first step
Constraints: Perspectives must genuinely differ; do not invent views of real people; if information is insufficient, ask only 1 key question`,
    badges: ["多视角论证", "对冲决策", "假设辨析", "风险交叉校验"],
    badgesEn: ["Multi-perspective reasoning", "Hedged decisions", "Assumption analysis", "Cross-checked risks"],
    order: 500,
  },
  {
    presetId: "analyze-experiment",
    categoryId: "cat_analyze",
    title: "低成本最小实验",
    titleEn: "Low-Cost Minimum Experiment",
    prompt: `决策：{{填写你的选择或想法}}
步骤：
1. 找出 3 个需验证假设
2. 选最可能改变结论的核心假设
3. 设计低成本、可逆、{{周期}} 内可完成的最小实验
实验方案：执行内容 / 时间与资源投入 / 观测指标 / 继续推进的信号 / 停止或放弃的信号 / 可获得的有效信息
收尾：明天即可启动的第一步`,
    promptEn: `Decision: {{fill in your choice or idea}}
Steps:
1. Identify 3 assumptions that need validation
2. Pick the core assumption most likely to change the conclusion
3. Design a minimum experiment that is low-cost, reversible, and completable within {{timeframe}}
Experiment plan: What to do / Time and resources invested / Metrics to observe / Signal to continue / Signal to stop or quit / Useful information obtainable
Finish with: The first step that can start tomorrow`,
    badges: ["假设验证", "最小实验", "低成本试错", "决策校验"],
    badgesEn: ["Assumption validation", "Minimum experiment", "Low-cost trial and error", "Decision checking"],
    order: 600,
  },
  // ---------- 💡 构思设计 ----------
  {
    presetId: "ideate-brainstorm",
    categoryId: "cat_ideate",
    title: "头脑风暴",
    titleEn: "Brainstorming",
    prompt: `主题：{{填写}}
数量：{{填写}}
要求：覆盖不同方向
输出：每个点子 = 一句话说明 + 可行性评分`,
    promptEn: `Topic: {{fill in}}
Quantity: {{fill in}}
Requirements: Cover different directions
Output: Each idea = one-sentence description + feasibility score`,
    badges: ["💡 通用", "发散构思"],
    badgesEn: ["💡 General", "Divergent ideation"],
    order: 100,
  },
  {
    presetId: "ideate-requirement",
    categoryId: "cat_ideate",
    title: "需求深度理解",
    titleEn: "Deep Requirement Understanding",
    prompt: `需求 / 问题：{{填写}}
禁止：先不给方案。
规则：每次只问一个问题，持续递进追问，直到 95% 信心理解真实需求
输出：确认理解后，再给最终方案`,
    promptEn: `Requirement / problem: {{fill in}}
Forbidden: Do not give a solution yet.
Rules: Ask one question at a time and keep probing progressively until you are 95% confident you understand the real requirement
Output: After confirming your understanding, then give the final solution`,
    badges: ["需求挖掘", "渐进提问", "需求澄清", "方案前置"],
    badgesEn: ["Requirement discovery", "Progressive questioning", "Requirement clarification", "Requirements before solutions"],
    order: 200,
  },
  {
    presetId: "ideate-story",
    categoryId: "cat_ideate",
    title: "故事创意",
    titleEn: "Story Ideas",
    prompt: `核心：{{主题 / 人物 / 场景}}
输出：3 个故事创意，每个含冲突、转折、结局方向`,
    promptEn: `Core: {{theme / characters / setting}}
Output: 3 story ideas, each with conflict, turning point, and ending direction`,
    badges: ["🎬 通用", "叙事设计"],
    badgesEn: ["🎬 General", "Narrative design"],
    order: 300,
  },
  {
    presetId: "ideate-analogy",
    categoryId: "cat_ideate",
    title: "跨界联想",
    titleEn: "Cross-Domain Analogy",
    prompt: `从：{{领域 A}}
到：{{领域 B}}
输出：3 个可借鉴类比 + 具体应用思路`,
    promptEn: `From: {{domain A}}
To: {{domain B}}
Output: 3 usable analogies + concrete application ideas`,
    badges: ["🔗 通用", "迁移类比"],
    badgesEn: ["🔗 General", "Transfer analogy"],
    order: 400,
  },
  // ---------- ⚙ 工程执行 ----------
  {
    presetId: "execute-code",
    categoryId: "cat_execute",
    title: "代码开发",
    titleEn: "Code Development",
    prompt: `功能：{{填写}}
语言 / 框架：{{填写}}
输出：输入输出说明 / 关键代码 / 异常处理 / 最小测试用例`,
    promptEn: `Feature: {{fill in}}
Language / framework: {{fill in}}
Output: Input/output description / Key code / Error handling / Minimal test cases`,
    badges: ["💻 通用", "开发实现"],
    badgesEn: ["💻 General", "Development implementation"],
    order: 100,
  },
  {
    presetId: "execute-doc",
    categoryId: "cat_execute",
    title: "文档撰写",
    titleEn: "Document Writing",
    prompt: `对象：{{项目 / 功能}}
类型：{{README / 接口文档 / 操作手册}}
结构：概述 → 使用步骤 → 参数说明 → 常见问题`,
    promptEn: `Subject: {{project / feature}}
Type: {{README / API documentation / user manual}}
Structure: Overview → Usage steps → Parameter descriptions → FAQ`,
    badges: ["📄 通用", "文档交付"],
    badgesEn: ["📄 General", "Documentation delivery"],
    order: 200,
  },
  {
    presetId: "execute-data",
    categoryId: "cat_execute",
    title: "数据整理",
    titleEn: "Data Organization",
    prompt: `数据：{{粘贴}}
目标结构：{{表格 / 字段}}
处理：去重 → 缺失值标注 → 异常值提示`,
    promptEn: `Data: {{paste}}
Target structure: {{table / fields}}
Processing: Deduplicate → Flag missing values → Call out outliers`,
    badges: ["📊 通用", "数据清洗"],
    badgesEn: ["📊 General", "Data cleaning"],
    order: 300,
  },
  {
    presetId: "execute-plan",
    categoryId: "cat_execute",
    title: "计划执行",
    titleEn: "Plan Execution",
    prompt: `目标：{{填写}}
输出：按阶段列任务 → 负责人 → 截止时间 → 依赖关系 → 验收标准`,
    promptEn: `Goal: {{fill in}}
Output: Tasks by phase → Owner → Deadline → Dependencies → Acceptance criteria`,
    badges: ["✅ 通用", "落地拆解"],
    badgesEn: ["✅ General", "Actionable breakdown"],
    order: 400,
  },
  // ---------- 🔧 拆解复刻 ----------
  {
    presetId: "deconstruct-object",
    categoryId: "cat_deconstruct",
    title: "对象拆解",
    titleEn: "Object Deconstruction",
    prompt: `对象 / 案例：{{填写}}
结构：组成部分 → 功能 → 关系 → 关键成功因素
附加：指出可复用部分`,
    promptEn: `Subject / case: {{fill in}}
Structure: Components → Functions → Relationships → Key success factors
Also: Point out reusable parts`,
    badges: ["🧱 通用", "结构拆解"],
    badgesEn: ["🧱 General", "Structural deconstruction"],
    order: 100,
  },
  {
    presetId: "deconstruct-reverse",
    categoryId: "cat_deconstruct",
    title: "逆向拆解复刻",
    titleEn: "Reverse Deconstruction & Replication",
    prompt: `参考对象：{{粘贴}}
对齐维度：行文风格 / 段落结构 / 表达语气 / 输出格式 / 细节颗粒度 / 设计巧思
输出：
1. 可直接复用的最终提示词
2. 逐条注释：每条指令的作用与控制目标`,
    promptEn: `Reference subject: {{paste}}
Alignment dimensions: Writing style / Paragraph structure / Tone / Output format / Level of detail / Design touches
Output:
1. A final prompt ready to reuse directly
2. Line-by-line notes: what each instruction does and what it controls`,
    badges: ["逆向复刻", "提示词逆向", "风格对齐", "指令拆解"],
    badgesEn: ["Reverse replication", "Prompt reverse-engineering", "Style alignment", "Instruction breakdown"],
    order: 200,
  },
  {
    presetId: "deconstruct-benchmark",
    categoryId: "cat_deconstruct",
    title: "标杆拆解 - 提炼可复用方法",
    titleEn: "Benchmark Deconstruction - Extracting Reusable Methods",
    prompt: `范例：{{粘贴}}
想学会：{{填写}}
分析：
1. 目标受众与核心目标
2. 结构与流程
3. 带来质量优势的关键决策
4. 验收 / 完成标准
5. 可迁移规律 vs 案例专属细节
输出：
1. 3—5 条通用规律
2. 可落地的操作清单
3. 一个低成本上手练习`,
    promptEn: `Example: {{paste}}
What I want to learn: {{fill in}}
Analyze:
1. Target audience and core goal
2. Structure and process
3. Key decisions behind the quality advantage
4. Acceptance / completion criteria
5. Transferable patterns vs case-specific details
Output:
1. 3-5 general patterns
2. An actionable checklist
3. One low-cost starter exercise`,
    badges: ["标杆拆解", "逆向复盘", "方法迁移", "落地练习"],
    badgesEn: ["Benchmark deconstruction", "Reverse review", "Method transfer", "Hands-on practice"],
    order: 300,
  },
  {
    presetId: "deconstruct-failure",
    categoryId: "cat_deconstruct",
    title: "失败预演",
    titleEn: "Failure Pre-Mortem",
    prompt: `项目 / 想法：{{填写}}
假设：本项目最终失败。
要求：写一篇完整失败复盘，对标真实同类失败案例，推演贴合现实
必答：
1. 衰退信号最早出现的时间节点
2. 最致命的决策错误
3. 被忽视的核心风险
4. 重来第一个要调整的事项`,
    promptEn: `Project / idea: {{fill in}}
Assumption: This project ultimately fails.
Requirements: Write a complete failure post-mortem, benchmarked against real comparable failures, with realistic projection
Must answer:
1. When the earliest decline signals appeared
2. The most fatal decision error
3. The overlooked core risk
4. The first thing to change if starting over`,
    badges: ["失败复盘", "风险推演", "反事实分析", "项目校验"],
    badgesEn: ["Failure review", "Risk projection", "Counterfactual analysis", "Project validation"],
    order: 400,
  },
  // ---------- 🎓 教学表达 ----------
  {
    presetId: "teach-dual",
    categoryId: "cat_teach",
    title: "双层解释",
    titleEn: "Dual-Layer Explanation",
    prompt: `问题：{{填写}}
输出两个版本：
1. 初学者版：面向普通长者，大白话，保证听懂
2. 专业版：面向专业人士，严谨，杜绝事实错误
附加：
1. 通俗说法与专业术语对照表
2. 最易理解偏差的易错点
3. 3 道自测题`,
    promptEn: `Question: {{fill in}}
Output two versions:
1. Beginner version: For ordinary older readers, in plain language, guaranteed understandable
2. Professional version: For professionals, rigorous, with no factual errors
Also include:
1. A plain-language vs technical-term mapping table
2. The points most likely to be misunderstood
3. 3 self-test questions`,
    badges: ["双层解读", "专业释义", "分层教学", "概念拆解", "术语对照"],
    badgesEn: ["Dual-layer interpretation", "Professional explanation", "Layered teaching", "Concept breakdown", "Terminology mapping"],
    order: 100,
  },
  {
    presetId: "teach-course",
    categoryId: "cat_teach",
    title: "课程设计",
    titleEn: "Course Design",
    prompt: `主题：{{填写}}
时长：{{填写}}
结构：学习目标 → 内容大纲 → 案例 → 互动环节 → 课后练习`,
    promptEn: `Topic: {{fill in}}
Duration: {{fill in}}
Structure: Learning goals → Content outline → Cases → Interactive segments → Homework`,
    badges: ["📚 通用", "课程设计"],
    badgesEn: ["📚 General", "Course design"],
    order: 200,
  },
  {
    presetId: "teach-quiz",
    categoryId: "cat_teach",
    title: "练习出题",
    titleEn: "Practice Questions",
    prompt: `知识点：{{填写}}
数量：{{填写}}
层次：基础 / 应用 / 拓展
输出：题目 + 答案 + 解析`,
    promptEn: `Knowledge points: {{fill in}}
Quantity: {{fill in}}
Levels: Basics / Application / Extension
Output: Questions + answers + explanations`,
    badges: ["📝 通用", "测评设计"],
    badgesEn: ["📝 General", "Assessment design"],
    order: 300,
  },
  {
    presetId: "teach-expression",
    categoryId: "cat_teach",
    title: "表达转化",
    titleEn: "Expression Transformation",
    prompt: `内容：{{粘贴}}
受众：{{通俗 / 管理层 / 客户}}
要求：保留关键信息，去掉不必要术语`,
    promptEn: `Content: {{paste}}
Audience: {{general public / executives / clients}}
Requirements: Keep key information and remove unnecessary jargon`,
    badges: ["🗣 通用", "受众适配"],
    badgesEn: ["🗣 General", "Audience adaptation"],
    order: 400,
  },
];
export const PRESET_IDS = new Set(PRESET_CARDS.map((c) => c.presetId));

/**
 * 首装注入：把全部预置分类与 35 张预置卡注入 state，返回 { state }。
 * 只用于全新安装（bootstrapState 保证调用时机）；不做升级合并、不更新已有卡、
 * 不复活已删预置——老用户根本不会走到这里。
 * 已有同 id 分类以预置定义为准（首装时 emptyState 的快捷区/全部/新导入
 * 由此换成 emoji 版预置定义），非预置的已有分类与已有卡片原样保留。
 */
export function seedPresets(state, pluginVersion) {
  const now = Date.now();
  const existingCats = Array.isArray(state?.categories) ? state.categories : [];
  const existingCards = Array.isArray(state?.cards) ? state.cards : [];
  const presetCatIds = new Set(PRESET_TABS.map((t) => t.id));
  const categories = [
    ...PRESET_TABS.map((t) => ({ ...t })),
    ...existingCats.filter((c) => c && !presetCatIds.has(c.id)),
  ];
  const seen = new Set(existingCards.map((c) => c?.presetId).filter(Boolean));
  const maxOrder = new Map();
  for (const c of existingCards) {
    if (!c) continue;
    maxOrder.set(c.categoryId, Math.max(maxOrder.get(c.categoryId) ?? 0, c.order ?? 0));
  }
  const cards = [...existingCards];
  for (const p of PRESET_CARDS) {
    if (seen.has(p.presetId)) continue;
    const order = (maxOrder.get(p.categoryId) ?? 0) + 100;
    maxOrder.set(p.categoryId, order);
    cards.push({
      id: "pp_" + p.presetId,
      presetId: p.presetId,
      presetVersion: pluginVersion,
      userModified: false,
      title: p.title,
      titleEn: p.titleEn,
      prompt: p.prompt,
      promptEn: p.promptEn,
      categoryId: p.categoryId,
      tags: [],
      badges: [...(p.badges || [])],
      badgesEn: [...(p.badgesEn || [])],
      order,
      createdAt: now,
      updatedAt: now,
      usageCount: 0,
    });
  }
  return { state: { ...state, version: 1, categories, cards } };
}
