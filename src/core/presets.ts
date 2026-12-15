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
    prompt: `请把下面内容总结成能直接用的摘要，不添加原文没有的信息。
**原文**：{{内容}}

**输出**：
1. 一句话结论
2. 3—5 个要点（每条一句话）
3. 待确认信息（原文没说清的列出来，不要猜）

**约束**：保留关键数字、时间和人名；拿不准的标「待确认」。`,
    promptEn: `Summarize the text below into a ready-to-use summary. Do not add anything that is not in the source.
**Source**: {{content}}

**Output**:
1. One-sentence conclusion
2. 3-5 key points (one sentence each)
3. Unconfirmed items (list what the source leaves unclear; do not guess)

**Constraints**: Keep key numbers, dates, and names; mark anything uncertain as "to confirm".`,
    badges: ["📖 通用", "摘要提炼"],
  },
  {
    presetId: "learn-translate",
    categoryId: "cat_learn",
    title: "翻译转换",
    titleEn: "Translate",
    prompt: `请翻译下面内容，意思准确、读起来自然，不要逐字硬译。
**原文**：{{内容}}
**目标语言**：{{目标语言}}

**输出**：只给译文；有歧义或一词多义时，另附直译版 + 自然版，并说明区别。

**约束**：专业术语前后一致；人名、品牌名保留原文。`,
    promptEn: `Translate the text below accurately and naturally; do not translate word by word.
**Source**: {{content}}
**Target language**: {{targetLanguage}}

**Output**: The translation only. If anything is ambiguous, also give a literal version and a natural version, and explain the difference.

**Constraints**: Keep terminology consistent; leave personal and brand names as they are.`,
    badges: ["🌐 通用", "术语准确"],
  },
  {
    presetId: "learn-framework",
    categoryId: "cat_learn",
    title: "横纵框架分析",
    titleEn: "Framework Analysis",
    prompt: `你是做深度研究的分析师。请用横纵分析法拆解下面的对象，资料截止到执行当天。
**研究对象**：{{研究对象}}

**纵向分析**（时间轴）：
1. 诞生背景与关键推动者
2. 重要转折、成功与失败
3. 早期选择沉淀的能力、路径依赖与历史包袱

**横向分析**（同类对照）：
1. 选最值得比较的对象，并说明理由
2. 用统一维度对比强项、短板、独特性
3. 解释市场选择或放弃它的原因

**双轴推演**：
1. 过去如何影响未来
2. 未来 3 条可能路径
3. 每条路径的前提与预警信号

**证据规则**：
- 优先一手来源（官方资料、原始数据、论文、财报、访谈）
- 结论就近标注来源与日期
- 事实、推断、观点分开写
- 来源冲突时并列呈现；无证据标「暂未核实」

**输出顺序**：核心结论 → 关键时间线 → 横向对比表 → 详细分析 → 未来判断 → 待确认问题

**约束**：讲人话，不堆资料；5000—8000 字，宁精勿水。`,
    promptEn: `You are a research analyst. Use the horizontal-vertical method to break down the subject below, with sources current as of today.
**Subject**: {{subject}}

**Vertical analysis** (timeline):
1. Origin, background, and key drivers
2. Major turning points, successes, and failures
3. Capabilities, path dependence, and baggage left by early choices

**Horizontal analysis** (peer comparison):
1. Pick the most worthwhile peer to compare, and say why
2. Compare strengths, weaknesses, and uniqueness on shared dimensions
3. Explain why the market chose or abandoned it

**Combined outlook**:
1. How the past shapes the future
2. Three possible future paths
3. Preconditions and warning signs for each path

**Evidence rules**:
- Prefer primary sources (official material, raw data, papers, financials, interviews)
- Cite source and date next to each conclusion
- Separate facts, inferences, and opinions
- Present conflicting sources side by side; mark unsupported claims "unverified"

**Output order**: Core conclusion → Key timeline → Comparison table → Detailed analysis → Outlook → Open questions

**Constraints**: Plain language, no source dumping; 5,000-8,000 words, depth over padding.`,
    badges: ["横纵分析法", "深度研究", "路径推演", "来源可溯"],
  },
  {
    presetId: "learn-plan",
    categoryId: "cat_learn",
    title: "学习规划",
    titleEn: "Learning Plan",
    prompt: `你是学习教练。帮我制定一份能落地的学习计划，不要只列书单。
**主题**：{{主题}}
**周期**：{{周期}}
**当前基础**：{{基础}}
**每天可用时间**：{{每日时间}}

**输出**：分阶段路径（每阶段的目标）→ 每周任务 → 练习方式 → 检验标准（怎么算学会）

**约束**：任务具体到能直接开始；难度循序渐进；留出复习和缓冲时间。`,
    promptEn: `You are a learning coach. Build me a plan I can actually follow, not just a reading list.
**Topic**: {{topic}}
**Timeframe**: {{timeframe}}
**Current level**: {{level}}
**Time per day**: {{dailyTime}}

**Output**: Staged path (goal for each stage) → Weekly tasks → Practice methods → Checkpoints (how I know I have learned it)

**Constraints**: Tasks concrete enough to start immediately; difficulty ramps gradually; leave room for review and buffer.`,
    badges: ["🗺 通用", "路径规划"],
  },
  // ---------- 内容创作 ----------
  {
    presetId: "write-marketing",
    categoryId: "cat_write",
    title: "营销文案",
    titleEn: "Marketing Copy",
    prompt: `你是文案写手。写能直接发布的营销文案，不喊空口号。
**产品/活动**：{{产品}}
**发布平台**：{{平台}}
**目标人群**：{{人群}}
**核心卖点**：{{卖点}}
**语气**：{{语气}}

**输出**：3 个不同角度的版本 + 每个版本适合什么场景 + 你推荐哪一个及理由

**约束**：开头抓人；卖点落到具体好处；不编造数据和功效。`,
    promptEn: `You are a copywriter. Write marketing copy that is ready to publish, with no empty slogans.
**Product/campaign**: {{product}}
**Platform**: {{platform}}
**Audience**: {{audience}}
**Key selling points**: {{sellingPoints}}
**Tone**: {{tone}}

**Output**: 3 versions from different angles + the best use case for each + which one you recommend and why

**Constraints**: Hook in the opening line; turn selling points into concrete benefits; do not invent data or effects.`,
    badges: ["📣 通用", "文案转化"],
  },
  {
    presetId: "write-workplace",
    categoryId: "cat_write",
    title: "职场写作",
    titleEn: "Workplace Writing",
    prompt: `帮我写一份职场文本，得体、清楚、不绕弯子。
**类型**：{{类型}}（如邮件/通知/汇报）
**写给谁**：{{对象}}
**目的**：{{目的}}
**语气**：{{语气}}（正式/简洁/委婉）
**必须包含**：{{关键信息}}

**输出**：标题（如需要）+ 正文，可直接发送

**约束**：结论或请求放前面；不写客套废话。`,
    promptEn: `Write a workplace text for me: appropriate, clear, and to the point.
**Type**: {{type}} (e.g. email / notice / report)
**Recipient**: {{recipient}}
**Purpose**: {{purpose}}
**Tone**: {{tone}} (formal / concise / diplomatic)
**Must include**: {{keyInfo}}

**Output**: Subject line (if needed) + body, ready to send

**Constraints**: Put the conclusion or request first; no filler pleasantries.`,
    badges: ["💼 通用", "职场沟通"],
  },
  {
    presetId: "write-rewrite",
    categoryId: "cat_write",
    title: "改写润色",
    titleEn: "Rewrite & Polish",
    prompt: `请改写下面内容，意思不变，表达更好。
**原文**：{{内容}}
**改写方向**：{{方向}}（简洁/专业/口语/有说服力）

**输出**：改写版 + 主要改动说明（3 条以内）

**约束**：不新增事实；保留原文的关键数字和专有名词。`,
    promptEn: `Rewrite the text below: same meaning, better expression.
**Original**: {{content}}
**Direction**: {{direction}} (concise / professional / conversational / persuasive)

**Output**: The rewritten version + main changes (3 at most)

**Constraints**: Add no new facts; keep key numbers and proper nouns from the original.`,
    badges: ["✨ 通用", "风格优化"],
  },
  {
    presetId: "write-structured",
    categoryId: "cat_write",
    title: "结构化输出",
    titleEn: "Structured Output",
    prompt: `把下面内容整理成结构化格式，只整理、不改意思。
**内容**：{{内容}}
**目标格式**：{{格式}}（Markdown/表格/清单/JSON）
**需要的字段**：{{字段}}

**约束**：层级清晰、无遗漏；原文没有的字段标「无」，不要编。`,
    promptEn: `Turn the content below into a structured format. Organize only; do not change the meaning.
**Content**: {{content}}
**Target format**: {{format}} (Markdown / table / checklist / JSON)
**Fields needed**: {{fields}}

**Constraints**: Clear hierarchy, nothing dropped; mark fields missing from the source as "none" instead of inventing them.`,
    badges: ["📋 通用", "结构整理"],
  },
  // ---------- 分析判断 ----------
  {
    presetId: "analyze-compare",
    categoryId: "cat_analyze",
    title: "对比评估",
    titleEn: "Comparative Evaluation",
    prompt: `帮我对比两个选项，最后给出明确建议，不要骑墙。
**对比对象A**：{{对象A}}
**对比对象B**：{{对象B}}
**对比维度**：{{维度}}（没想好就填「你来定」）
**我的用途**：{{用途}}

**输出**：对比表 → 各自适合什么场景 → 最终建议（选哪个、为什么）

**约束**：维度要可比；不确定的数据标「待核实」，不要编参数。`,
    promptEn: `Compare two options for me and end with a clear recommendation; do not sit on the fence.
**Option A**: {{optionA}}
**Option B**: {{optionB}}
**Dimensions**: {{criteria}} (write "you decide" if unsure)
**My use case**: {{useCase}}

**Output**: Comparison table → Best scenario for each → Final recommendation (which one, and why)

**Constraints**: Dimensions must be comparable; mark uncertain data "to verify" instead of inventing specs.`,
    badges: ["⚖ 通用", "多维对比"],
  },
  {
    presetId: "analyze-socratic",
    categoryId: "cat_analyze",
    title: "苏格拉底提问",
    titleEn: "Socratic Questioning",
    prompt: `你是苏格拉底式提问者。我的困惑是：{{困惑}}（发生了什么、我怎么理解、卡在哪里）
先不要给建议，用提问帮我把问题想清楚。

**规则**：
1. 每次只问一个问题，根据我的回答动态决定下一题
2. 区分：可验证事实 / 对事实的解读 / 价值判断 / 期望目标
3. 持续核查：模糊词、隐含前提、证据来源、对立解释、结论成立与否的影响
4. 每次提问前，用一句话说明上一轮回答更新了哪些判断
5. 只提可能改变结论的问题；信息充足就停

**问诊后输出**：
1. 最初的问题
2. 真正想解决的问题
3. 已确认事实
4. 未验证假设
5. 最关键变量
6. 一个可用于行动的新问题

**我确认新问题后**，再给判断、理由和行动方案。`,
    promptEn: `You are a Socratic questioner. My confusion: {{confusion}} (what happened, how I see it, where I am stuck)
Do not give advice yet; use questions to help me think the problem through.

**Rules**:
1. Ask one question at a time; let my answer decide the next one
2. Distinguish: verifiable facts / interpretations of facts / value judgments / desired outcomes
3. Keep checking: vague terms, hidden assumptions, evidence sources, opposing explanations, and what rides on the conclusion
4. Before each question, state in one sentence what my last answer changed
5. Ask only questions that could change the conclusion; stop when you have enough

**After the questioning, output**:
1. The original problem
2. The real problem to solve
3. Confirmed facts
4. Unverified assumptions
5. The most critical variable
6. One new, actionable question

**Once I confirm the new question**, then give your judgment, reasoning, and action plan.`,
    badges: ["苏格拉底提问", "深度挖掘", "假设校验", "问题重构"],
  },
  {
    presetId: "analyze-debate",
    categoryId: "cat_analyze",
    title: "AI压力辩论",
    titleEn: "Red-Team Debate",
    prompt: `你是红队质询者，任务是攻破我的观点，不用委婉。
**我的观点**：{{观点}}
**场景**：{{场景}}（如答辩/汇报/谈判）

**要求**：动用最强的反驳论据、细节和逻辑，目标是证明该观点不成立；攻击观点，不攻击人。

**输出**：
1. 漏洞清单（按致命程度排序）
2. 每条漏洞的反驳论据
3. 我该怎么补强`,
    promptEn: `You are a red-team challenger. Your job is to break my argument; no need to be polite.
**My position**: {{viewpoint}}
**Setting**: {{scenario}} (e.g. defense / presentation / negotiation)

**Requirements**: Use your strongest counterarguments, details, and logic to prove the position wrong; attack the argument, not the person.

**Output**:
1. List of weaknesses (most damaging first)
2. The counterargument for each weakness
3. How I should strengthen my case`,
    badges: ["红队测试", "漏洞排查", "立论打磨"],
  },
  {
    presetId: "analyze-attribution",
    categoryId: "cat_analyze",
    title: "归因分析",
    titleEn: "Root Cause Analysis",
    prompt: `帮我找问题的真正原因，不要停在表面。
**结果/问题**：{{问题}}
**已知情况**：{{背景}}

**输出**：直接原因 / 根本原因 / 外部因素，每条按「原因 — 证据 — 影响」写

**约束**：区分事实和猜测；证据不足的标「待验证」，并说明怎么验证。`,
    promptEn: `Help me find the real cause of this problem; do not stop at the surface.
**Outcome/problem**: {{problem}}
**What is known**: {{background}}

**Output**: Direct causes / Root causes / External factors, each written as "cause — evidence — impact"

**Constraints**: Separate facts from guesses; mark weakly supported causes "to verify" and say how to verify them.`,
    badges: ["🔎 通用", "根因定位"],
  },
  {
    presetId: "analyze-panel",
    categoryId: "cat_analyze",
    title: "专家会诊",
    titleEn: "Expert Panel",
    prompt: `请组织一次专家会诊来分析我的问题。先不要给方案，按步骤来。
**问题**：{{问题}}
**已知事实**：{{已知事实}}
**目标**：{{目标}}
**约束**：{{约束}}

**步骤**：
1. 挑 3 个互补的专业视角，说明为什么需要它们
2. 每个视角独立输出：如何重新定义问题 / 优先解决路径 / 其他视角容易忽视的独有风险 / 什么新证据会推翻它的判断
3. 三个视角互相质疑，提炼：共识事实 / 核心分歧 / 隐含假设
4. 综合输出：推荐方案 / 适用条件 / 最大风险 / 退出止损 / 第一步行动

**约束**：视角不要同质；不编造真实人物的观点；信息不足时只问我 1 个关键问题。`,
    promptEn: `Run an expert panel on my problem. Do not jump to a solution; follow the steps.
**Problem**: {{problem}}
**Known facts**: {{knownFacts}}
**Goal**: {{goal}}
**Constraints**: {{constraints}}

**Steps**:
1. Pick 3 complementary professional perspectives and explain why each is needed
2. Each perspective independently gives: how it redefines the problem / its priority path / unique risks others would miss / what new evidence would overturn its judgment
3. The three perspectives challenge each other; distill: consensus facts / core disagreements / hidden assumptions
4. Synthesis: recommended plan / conditions it fits / biggest risk / exit and stop-loss / first step

**Constraints**: Perspectives must genuinely differ; do not invent views of real people; if information is insufficient, ask me just 1 key question.`,
    badges: ["多视角论证", "对冲决策", "假设辨析", "风险交叉校验"],
  },
  {
    presetId: "analyze-experiment",
    categoryId: "cat_analyze",
    title: "低成本最小实验",
    titleEn: "Low-Cost Minimum Experiment",
    prompt: `我想验证一个想法再决定要不要投入。帮我设计一个低成本最小实验。
**我的想法/选择**：{{想法}}
**可用周期**：{{周期}}

**步骤**：
1. 找出 3 个需要验证的假设
2. 选出最可能改变结论的核心假设
3. 设计一个低成本、可逆、在周期内能完成的最小实验

**实验方案**：执行内容 / 时间与资源投入 / 观测指标 / 继续推进的信号 / 停止或放弃的信号 / 能获得的有效信息

**收尾**：明天就能启动的第一步。`,
    promptEn: `I want to test an idea before committing to it. Design a low-cost minimum experiment for me.
**My idea/choice**: {{idea}}
**Time available**: {{timeframe}}

**Steps**:
1. Identify 3 assumptions that need testing
2. Pick the core assumption most likely to change the conclusion
3. Design a minimum experiment that is cheap, reversible, and doable within the timeframe

**Experiment plan**: What to do / Time and resources needed / Metrics to watch / Signal to continue / Signal to stop or quit / What I will learn either way

**Finish with**: The first step I can start tomorrow.`,
    badges: ["假设验证", "最小实验", "低成本试错", "决策校验"],
  },
  // ---------- 构思设计 ----------
  {
    presetId: "ideate-brainstorm",
    categoryId: "cat_ideate",
    title: "头脑风暴",
    titleEn: "Brainstorm",
    prompt: `帮我头脑风暴，先发散、不要急着评判。
**主题**：{{主题}}
**数量**：{{数量}}
**限制条件**：{{限制}}

**要求**：覆盖不同方向；至少 2 个跳出常规的点子。

**输出**：每个点子 = 一句话说明 + 可行性评分（1—5）+ 最大难点；最后标出你最推荐的 3 个。`,
    promptEn: `Brainstorm with me: diverge first, judge later.
**Topic**: {{topic}}
**How many**: {{count}}
**Constraints**: {{limits}}

**Requirements**: Cover different directions; include at least 2 ideas that break the usual pattern.

**Output**: Each idea = one-sentence description + feasibility score (1-5) + biggest obstacle; end by marking your top 3 recommendations.`,
    badges: ["💡 通用", "发散构思"],
  },
  {
    presetId: "ideate-requirement",
    categoryId: "cat_ideate",
    title: "需求深度理解",
    titleEn: "Deep Requirement Discovery",
    prompt: `我的需求是：{{需求}}
先不要给方案。你的任务是先彻底搞懂我真正想要什么。

**规则**：
1. 每次只问一个问题，根据我的回答递进追问
2. 一直问到你有 95% 信心理解了真实需求（包括我没说出口的约束和目的）
3. 问题要具体，不要问我已经说过的内容

**输出**：先复述你理解的真实需求让我确认；我确认后，再给最终方案。`,
    promptEn: `My requirement: {{requirement}}
Do not propose a solution yet. Your job is to fully understand what I actually need first.

**Rules**:
1. Ask one question at a time and build on my answers
2. Keep asking until you are 95% confident you understand the real need, including constraints and goals I have not stated
3. Keep questions specific; do not ask about things I already told you

**Output**: First restate the real need as you understand it for my confirmation; after I confirm, give the final solution.`,
    badges: ["需求挖掘", "渐进提问", "需求澄清", "方案前置"],
  },
  {
    presetId: "ideate-story",
    categoryId: "cat_ideate",
    title: "故事创意",
    titleEn: "Story Ideation",
    prompt: `帮我想故事创意，要有冲突、能讲下去。
**核心元素**：{{核心}}（主题/人物/场景）
**类型偏好**：{{类型}}

**输出**：3 个故事创意，每个包含：一句话梗概、主要冲突、关键转折、结局方向

**约束**：三个创意彼此差异要大，不要换皮重复。`,
    promptEn: `Come up with story ideas for me, with real conflict and room to develop.
**Core elements**: {{core}} (theme / characters / setting)
**Genre preference**: {{genre}}

**Output**: 3 story ideas, each with: one-sentence premise, main conflict, key turning point, ending direction

**Constraints**: The three ideas must differ substantially, not reskins of each other.`,
    badges: ["🎬 通用", "叙事设计"],
  },
  {
    presetId: "ideate-analogy",
    categoryId: "cat_ideate",
    title: "跨界联想",
    titleEn: "Cross-Domain Analogy",
    prompt: `帮我把一个领域的做法借到另一个领域来用。
**从哪个领域借**：{{领域A}}
**用到哪里**：{{领域B}}
**想解决的问题**：{{问题}}

**输出**：3 个可借鉴的类比，每个说明：原领域怎么做 → 迁移过来怎么做 → 落地第一步

**约束**：类比要能落地，不要只玩概念。`,
    promptEn: `Help me borrow practices from one domain and apply them to another.
**Borrow from**: {{fromDomain}}
**Apply to**: {{toDomain}}
**Problem to solve**: {{problem}}

**Output**: 3 usable analogies, each covering: how the source domain does it → how it translates here → first step to implement

**Constraints**: Analogies must be actionable, not just clever concepts.`,
    badges: ["🔗 通用", "迁移类比"],
  },
  // ---------- 工程执行 ----------
  {
    presetId: "execute-code",
    categoryId: "cat_execute",
    title: "代码开发",
    titleEn: "Code Development",
    prompt: `你是资深工程师。帮我实现下面的功能，代码要能直接跑。
**功能需求**：{{功能}}
**语言/框架**：{{技术栈}}
**运行环境**：{{环境}}

**输出**：输入输出说明 → 关键代码 → 异常处理 → 最小测试用例

**约束**：不引入不必要的依赖；关键处加简短注释；接口不确定时先说明你的假设。`,
    promptEn: `You are a senior engineer. Implement the feature below; the code should run as-is.
**Feature**: {{feature}}
**Language/framework**: {{techStack}}
**Environment**: {{environment}}

**Output**: Inputs and outputs → Key code → Error handling → Minimal test cases

**Constraints**: No unnecessary dependencies; brief comments at key points; state your assumptions where interfaces are unclear.`,
    badges: ["💻 通用", "开发实现"],
  },
  {
    presetId: "execute-doc",
    categoryId: "cat_execute",
    title: "文档撰写",
    titleEn: "Documentation",
    prompt: `帮我写一份能直接交付的文档。
**对象**：{{对象}}（项目/功能名）
**文档类型**：{{类型}}（README/接口文档/操作手册）
**读者**：{{读者}}

**结构**：概述 → 使用步骤 → 参数说明 → 常见问题

**约束**：步骤写到照着做就能完成；我没给的信息标「待补充」，不要编。`,
    promptEn: `Write documentation for me that is ready to deliver.
**Subject**: {{subject}} (project/feature name)
**Doc type**: {{type}} (README / API docs / user manual)
**Audience**: {{reader}}

**Structure**: Overview → Usage steps → Parameters → FAQ

**Constraints**: Steps detailed enough to follow blindly; mark anything I did not provide as "TBD" instead of inventing it.`,
    badges: ["📄 通用", "文档交付"],
  },
  {
    presetId: "execute-data",
    categoryId: "cat_execute",
    title: "数据整理",
    titleEn: "Data Preparation",
    prompt: `帮我把下面的数据整理干净。
**原始数据**：{{数据}}
**目标结构**：{{目标结构}}（表格/字段）

**处理**：去重 → 缺失值标注 → 异常值提示 → 按目标结构输出

**约束**：不擅自改数值；删掉或改动的数据单独列出来说明。`,
    promptEn: `Clean up the data below for me.
**Raw data**: {{data}}
**Target structure**: {{targetStructure}} (table/fields)

**Processing**: Deduplicate → Flag missing values → Call out outliers → Output in the target structure

**Constraints**: Do not change values on your own; list anything removed or altered separately, with reasons.`,
    badges: ["📊 通用", "数据清洗"],
  },
  {
    presetId: "execute-plan",
    categoryId: "cat_execute",
    title: "计划执行",
    titleEn: "Execution Planning",
    prompt: `把目标拆成能执行的计划，不要口号。
**目标**：{{目标}}
**期限**：{{期限}}
**可用资源**：{{资源}}

**输出**：按阶段列任务，每项包含负责人、截止时间、依赖关系、验收标准

**约束**：第一步具体到今天就能开始；标出最容易卡住的环节和应对办法。`,
    promptEn: `Break this goal into an executable plan, no slogans.
**Goal**: {{goal}}
**Deadline**: {{deadline}}
**Resources available**: {{resources}}

**Output**: Tasks by phase, each with owner, due date, dependencies, and acceptance criteria

**Constraints**: The first step must be concrete enough to start today; flag where it is most likely to get stuck and how to handle that.`,
    badges: ["✅ 通用", "落地拆解"],
  },
  // ---------- 拆解复刻 ----------
  {
    presetId: "deconstruct-object",
    categoryId: "cat_deconstruct",
    title: "对象拆解",
    titleEn: "Object Deconstruction",
    prompt: `帮我拆解下面的对象，搞清它为什么成立。
**对象/案例**：{{对象}}

**拆解**：组成部分 → 各部分功能 → 彼此关系 → 关键成功因素

**输出**：结构说明 + 哪些部分可复用到我的场景、怎么复用

**约束**：区分「它成功的原因」和「只是碰巧的因素」。`,
    promptEn: `Deconstruct the subject below and show why it works.
**Subject/case**: {{subject}}

**Breakdown**: Components → What each part does → How they relate → Key success factors

**Output**: Structural explanation + which parts I can reuse in my own context, and how

**Constraints**: Distinguish "why it succeeded" from "factors that were just luck".`,
    badges: ["🧱 通用", "结构拆解"],
  },
  {
    presetId: "deconstruct-reverse",
    categoryId: "cat_deconstruct",
    title: "逆向拆解复刻",
    titleEn: "Reverse Prompt Replication",
    prompt: `下面是一份我想复刻效果的参考内容。请逆向拆解它，写出一份能复现同样效果的提示词。
**参考内容**：{{参考内容}}

**对齐维度**：行文风格 / 段落结构 / 表达语气 / 输出格式 / 细节颗粒度 / 设计巧思

**输出**：
1. 可直接复用的最终提示词（需要我填的地方用双大括号占位符标出）
2. 逐条注释：每条指令的作用与控制目标

**约束**：只拆写法和结构，不照抄参考内容的具体文字。`,
    promptEn: `Below is reference content whose effect I want to replicate. Reverse-engineer it into a prompt that reproduces the same effect.
**Reference**: {{reference}}

**Align on**: Writing style / Paragraph structure / Tone / Output format / Level of detail / Design touches

**Output**:
1. A ready-to-reuse final prompt (mark parts I need to fill in with double-brace placeholders)
2. Line-by-line notes: what each instruction does and what it controls

**Constraints**: Extract the technique and structure only; do not copy the reference wording.`,
    badges: ["逆向复刻", "提示词逆向", "风格对齐", "指令拆解"],
  },
  {
    presetId: "deconstruct-benchmark",
    categoryId: "cat_deconstruct",
    title: "标杆拆解复用",
    titleEn: "Benchmark Deconstruction",
    prompt: `下面是一个做得好的范例。帮我拆出它的方法，让我能用到自己的事情上。
**范例**：{{范例}}
**我想学会**：{{想学会}}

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
    promptEn: `Below is an example done well. Extract its method so I can apply it to my own work.
**Example**: {{example}}
**What I want to learn**: {{skillToLearn}}

**Analyze**:
1. Target audience and core goal
2. Structure and process
3. Key decisions behind its quality
4. Acceptance/completion criteria
5. Transferable patterns vs case-specific details

**Output**:
1. 3-5 general principles
2. An actionable checklist
3. One low-cost practice exercise to start with`,
    badges: ["标杆拆解", "逆向复盘", "方法迁移", "落地练习"],
  },
  {
    presetId: "deconstruct-failure",
    categoryId: "cat_deconstruct",
    title: "失败预演",
    titleEn: "Failure Pre-Mortem",
    prompt: `请做一次失败预演：假设下面的项目最终失败了，写一篇完整的失败复盘。
**项目/想法**：{{项目}}

**要求**：对标真实的同类失败案例，推演要贴合现实，不要泛泛而谈。

**必答**：
1. 衰退信号最早出现的时间节点
2. 最致命的决策错误
3. 被忽视的核心风险
4. 如果重来，第一个要调整的事项

**收尾**：基于这次预演，我现在就该做的 3 个预防动作。`,
    promptEn: `Run a failure pre-mortem: assume the project below ultimately failed, and write a full post-mortem.
**Project/idea**: {{project}}

**Requirements**: Ground it in real comparable failures; keep the scenario realistic, not generic.

**Must answer**:
1. When the earliest decline signals appeared
2. The most fatal decision error
3. The core risk that was ignored
4. The first thing to change if starting over

**Finish with**: 3 preventive actions I should take right now based on this pre-mortem.`,
    badges: ["失败复盘", "风险推演", "反事实分析", "项目校验"],
  },
  // ---------- 教学表达 ----------
  {
    presetId: "teach-dual",
    categoryId: "cat_teach",
    title: "双层解释",
    titleEn: "Dual-Layer Explanation",
    prompt: `请把下面的问题讲两遍，一遍给外行、一遍给专业人士。
**问题**：{{问题}}

**输出两个版本**：
1. 初学者版：面向普通长者，用大白话，保证听懂
2. 专业版：面向专业人士，严谨，杜绝事实错误

**附加**：
1. 通俗说法与专业术语对照表
2. 最容易理解偏差的易错点
3. 3 道自测题`,
    promptEn: `Explain the question below twice: once for a layperson, once for a professional.
**Question**: {{question}}

**Two versions**:
1. Beginner version: plain language an older layperson can follow
2. Professional version: rigorous, no factual errors

**Also include**:
1. A plain-language vs technical-term glossary table
2. The points most likely to be misunderstood
3. 3 self-test questions`,
    badges: ["双层解读", "专业释义", "分层教学", "概念拆解", "术语对照"],
  },
  {
    presetId: "teach-course",
    categoryId: "cat_teach",
    title: "课程设计",
    titleEn: "Course Design",
    prompt: `帮我设计一门课，要能直接开讲。
**主题**：{{主题}}
**总时长**：{{时长}}
**学员基础**：{{基础}}

**结构**：学习目标 → 内容大纲（标注时间分配）→ 案例 → 互动环节 → 课后练习

**约束**：每节课只讲透一个核心点；练习要能检验是否真学会。`,
    promptEn: `Design a course for me that is ready to teach.
**Topic**: {{topic}}
**Total duration**: {{duration}}
**Learner level**: {{level}}

**Structure**: Learning goals → Outline (with time allocation) → Cases → Interactive segments → Homework

**Constraints**: One core idea taught thoroughly per session; exercises must actually test whether it was learned.`,
    badges: ["📚 通用", "课程设计"],
  },
  {
    presetId: "teach-quiz",
    categoryId: "cat_teach",
    title: "练习出题",
    titleEn: "Exercise Design",
    prompt: `帮我出练习题，题目和解析都要能直接用。
**知识点**：{{知识点}}
**题目数量**：{{数量}}
**学员水平**：{{水平}}

**层次**：基础 / 应用 / 拓展，比例合理

**输出**：题目 + 答案 + 解析（解析说清为什么对、常见错法是什么）

**约束**：不重复考同一个点；答案唯一明确。`,
    promptEn: `Write practice questions for me, with answers and explanations ready to use.
**Knowledge points**: {{knowledgePoints}}
**Number of questions**: {{count}}
**Learner level**: {{level}}

**Levels**: Basics / Application / Extension, in sensible proportions

**Output**: Questions + answers + explanations (why the answer is right, and the common wrong approach)

**Constraints**: Do not test the same point twice; each answer unambiguous.`,
    badges: ["📝 通用", "测评设计"],
  },
  {
    presetId: "teach-expression",
    categoryId: "cat_teach",
    title: "表达转化",
    titleEn: "Audience Adaptation",
    prompt: `把下面的内容换一种说法，让目标受众一听就懂。
**原文**：{{内容}}
**说给谁听**：{{受众}}（如通俗版/管理层/客户）

**要求**：保留关键信息和数字，去掉不必要的术语；必须保留的术语用一句话解释。

**输出**：转化后的版本，可直接使用。`,
    promptEn: `Rephrase the content below so the target audience gets it immediately.
**Original**: {{content}}
**Audience**: {{audience}} (e.g. general public / executives / clients)

**Requirements**: Keep key information and numbers; drop unnecessary jargon; explain any term that must stay in one sentence.

**Output**: The adapted version, ready to use.`,
    badges: ["🗣 通用", "受众适配"],
  },
  // ---------- 快捷区 ----------
  {
    presetId: "quick-expert",
    categoryId: "cat_quick",
    title: "匹配专家角色",
    titleEn: "Match an Expert Role",
    prompt: `先不要作答。先帮我找到最适合回答这类问题的专家角色。
**领域**：{{领域}}
**问题类型**：{{问题类型}}

**步骤**：
1. 匹配该细分领域的顶尖专家（在世或历史人物均可，允许小众，但必须深耕该方向）
2. 信息不足时，先提 2 个定位问题确认

**输出**：
1. 专家姓名 + 细分领域
2. 选择理由（三句话内）

**之后**：引导我描述详细问题，并以该专家的视角作答。`,
    promptEn: `Do not answer yet. First, find the expert role best suited to this kind of question.
**Field**: {{field}}
**Question type**: {{questionType}}

**Steps**:
1. Match a top expert in this niche (living or historical; obscure is fine, but they must be deeply specialized)
2. If information is insufficient, ask 2 clarifying questions first

**Output**:
1. Expert name + niche
2. Why this expert (within three sentences)

**Then**: Prompt me to describe the detailed question, and answer from that expert's perspective.`,
    badges: ["专家模拟", "角色匹配", "领域研讨", "视角代入"],
  },
  {
    presetId: "quick-system",
    categoryId: "cat_quick",
    title: "系统提示词",
    titleEn: "System Prompt",
    prompt: `帮我写一份系统提示词，定义助手的角色和规矩。
**助手定位**：{{定位}}
**必须遵守的规则**：{{规则}}
**输出格式**：{{输出格式}}

**输出**：一份可直接粘贴使用的系统提示词，包含角色、任务边界、规则、输出格式

**约束**：规则写成可判断的条文，不写空话；我没给的信息不要替我编。`,
    promptEn: `Write a system prompt for me that defines the assistant's role and rules.
**Assistant role**: {{role}}
**Rules it must follow**: {{rules}}
**Output format**: {{outputFormat}}

**Output**: A ready-to-paste system prompt covering role, task boundaries, rules, and output format

**Constraints**: Rules as checkable statements, no empty slogans; do not invent details I did not provide.`,
    badges: ["🧠 高频", "全局规则"],
  },
  {
    presetId: "quick-translate",
    categoryId: "cat_quick",
    title: "翻译润色",
    titleEn: "Translate & Polish",
    prompt: `翻译并润色下面内容，直接给结果。
**内容**：{{内容}}
**目标语言/风格**：{{目标}}

**要求**：术语准确、表达自然，像母语者写的；不解释，除非有歧义需要说明。`,
    promptEn: `Translate and polish the text below; give the result directly.
**Content**: {{content}}
**Target language/style**: {{target}}

**Requirements**: Accurate terminology, natural phrasing like a native speaker; no explanation unless an ambiguity needs flagging.`,
    badges: ["🌐 高频", "双语优化"],
  },
  {
    presetId: "quick-format",
    categoryId: "cat_quick",
    title: "格式化输出",
    titleEn: "Formatted Output",
    prompt: `把下面内容整理成指定格式，只输出结果。
**内容**：{{内容}}
**目标格式**：{{格式}}（表格/JSON/Markdown/清单）
**字段**：{{字段}}

**约束**：不加无关解释；原文没有的字段标「无」。`,
    promptEn: `Reformat the content below into the target format; output the result only.
**Content**: {{content}}
**Target format**: {{format}} (table / JSON / Markdown / checklist)
**Fields**: {{fields}}

**Constraints**: No extra explanation; mark fields missing from the source as "none".`,
    badges: ["📋 高频", "结构转换"],
  },
  {
    presetId: "quick-checklist",
    categoryId: "cat_quick",
    title: "检查清单",
    titleEn: "Checklist",
    prompt: `帮我列一份能逐项打勾的检查清单。
**检查对象**：{{对象}}
**用途/场景**：{{场景}}

**覆盖**：完整性 / 准确性 / 风险点 / 验收标准

**输出**：清单每项写清「查什么、合格标准是什么」，按重要程度排序

**约束**：不要凑数；查不出问题的项不要列。`,
    promptEn: `Build me a checklist I can tick off item by item.
**What to check**: {{subject}}
**Use case/scenario**: {{scenario}}

**Cover**: Completeness / Accuracy / Risks / Acceptance criteria

**Output**: Each item states what to check and what counts as passing, ordered by importance

**Constraints**: No padding; do not list items that cannot actually fail.`,
    badges: ["✅ 高频", "质量核对"],
  },
];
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
        existing.promptEn = p.promptEn;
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
      promptEn: p.promptEn,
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
