# I1 视觉规范 v1 · 与 `generate-tokens` 差异及迁移建议

> 本文是**提案与差异说明**，没有在仓库执行生成、安装依赖或修改源码。所有文件行号基于本次只读核对的工作区 HEAD `b1b5332fd1a1416422b0cbbe33902e2522791dff`。  
> 工程环境实测（来自 `web/package.json`）：Node `22.23.4`、pnpm `10.12.4`、React / React DOM `^19.3.1`、Tailwind CSS `^4.3.5`、Vitest `^4.1.0`。脚本包括 `gen:tokens`、`gen:check`、`typecheck`、`lint`、`test`（`vitest run`）、`build` 和组合门禁 `check`。

---

## 1. 现有 `generate-tokens.mjs` 行为（精确盘点）

文件：`web/scripts/generate-tokens.mjs`（136 行左右），`package.json:12` 的 `gen:tokens` 调它，`gen:check` 在 `package.json:14` 串行执行 `generate-api.mjs --check && generate-tokens.mjs --check`。

1. **硬编码输入路径**：`generate-tokens.mjs:15` 直接读 `../docs/baseline/BL-1/B2B-UI-Tokens.json`；输出写 `web/src/styles/tokens.css`（`--check` 在 `117–128` 比对字符串一致，正式写出在 `129–131`）。
2. **只校验“8 个顶层键存在”**：`assertShape`（`102–115`）检查 `color, spacingPx, radiusPx, typePx, motionMs, controlHeightPx, viewportMinPx, layoutPx` 是否 `!== undefined`。**如果往 JSON 加 `shadow`、`easing`、`fontWeight`、`zIndex` 或写错键名（如 `radius`），当前生成器不会报错，也不会生成对应 CSS，静默漏掉设计意图。**
3. **已生成的映射**（`27–86`）：
   - `color` → `:root --token-color-*` 与 `@theme inline --color-*`；固定写死 `--token-color-primary: var(--token-color-buyer)` 和 `primary-hover`（`32–35`）；
   - `spacingPx` → 强校验 4 的正整数倍（`39–45`）→ `--token-spacing-<px>` 与 `--spacing-<px/4>`；
   - `radiusPx` → `--token-radius-*` 与 `--radius-*`；
   - `typePx` → `--token-text-*` / `--token-leading-*` 与 `--text-*` / `--text-*--line-height`；
   - `controlHeightPx` → `--token-height-*` 与 `--spacing-control-*`（供 `h-control-*`）；
   - `layoutPx`（数组键用 `-1/-2` 后缀）→ `--token-layout-*` 与 `--spacing-layout-*`（供 `w-layout-dialog` / `max-w-layout-max-width`）；
   - `motionMs` → **只写 `:root --token-duration-*`**（`78–80`，注释明说“非工具类命名空间”）；
   - `viewportMinPx` → **只写 `:root --token-viewport-1..6`**（`84–86`），注释称“供媒体查询按令牌引用”。
4. **生成尾部只有单个 `@theme inline` 块**（`88–99`），没有 `@theme`（非 inline 断点/keyframes 区），也没有 `@utility` 或语义组件类输出；文件生成完全确定（键遍历按 JSON 插入顺序），具备 `--check` 幂等检查基础。

---

## 2. 关键差异（为什么只换颜色数值不够）

### 2.1 生成器与 Tailwind 4 命名空间差异

| 能力 | 现有生成器结果 | 提案要求（`tokens.i1.proposal.json` / `tokens.proposal.css`） | 实测 / 影响 |
| --- | --- | --- | --- |
| 动效时长工具类 | 只写 `--token-duration-feedback: 160ms`，**不写** `--transition-duration-*` | 同时写 `:root --token-duration-*` 和 `@theme inline --transition-duration-*: var(--token-duration-*)` | 现有 `button.tsx:8`、`input.tsx:14`、`table.tsx`、`toast.tsx`、`dialog.tsx`、`ErrorBoundary.tsx:54` 大量写了 `duration-feedback`/`duration-drawer`，但这些类在 Tailwind 4.3.5 下**不生成 CSS**，过渡时长规则失效（实际表现为仅 transition-property/color 存在而 duration 用浏览器默认/继承）。迁移后它们会真正开始 160/220ms 动画——属于修复，但要更新视觉基线预期 |
| z-index | 无 `zIndex` 组支持 | 写 `--token-z-*` 与 **`@theme inline --z-index-*`**（如 `--z-index-dialog`） | Tailwind 4 实测正确命名空间是 **`--z-index-*`**，不是 `--z-*`；写错生成不了 `z-dialog` |
| 缓动曲线 | 无 | `easing` → `--token-ease-*` 与 `--ease-*` | 生成 `ease-standard`、`ease-exit`、`ease-move` |
| 阴影 | 无 | `shadow` → `--token-shadow-*` 与 `--shadow-*` | 生成 `shadow-card`、`shadow-popover`、`shadow-dialog`，避免 `shadow-lg` 默认大黑影 |
| 字重与字距 | 无（页面散落 `font-medium`、`font-semibold`） | `fontWeight` → `--font-weight-*`；`tracking` → `--tracking-*` | 生成 `font-heading`、`font-medium`、`tracking-tight`（注意 `--tracking-tight` 会覆盖 Tailwind 默认 -0.05em 为提案 -0.02em，需在评审确认） |
| 字体栈 | 无（依赖 Tailwind 默认 sans，含 emoji 字体回退名） | `fontFamily` → `--token-font-*` 与 `--font-*` | 生成显式 `font-sans`（不含 emoji 字体项）与 `font-mono` |
| 语义字阶类 | 只有 `text-h1`、`text-body` 等 font-size 工具类，页面得自己拼行高/字重/字距 | 生成器额外产出 `@utility type-page` 等 12 个语义排版类 | 集中保证 `font-size + line-height + weight + tracking + text-wrap` 成套出现，页面不拼错；类内不锁 color |
| 图标尺寸 | 无 | `iconSizePx` → `--token-icon-*` 与 `--spacing-icon-*` | 生成 `size-icon-sm`（16）、`size-icon-md`（20）、`size-icon-lg`（24） |
| 骨架动画 | 无 | `motionMs.skeletonPulse` + 固定 `@theme` `--animate-skeleton` 与 `@keyframes skeleton-pulse` | 生成 `animate-skeleton`（只做透明度脉冲）；**不需要** `tailwindcss-animate` 包 |
| 断点 | 只写普通变量 `--token-viewport-*` | 保留这些只读参考变量；另将 `breakpoints`（`h5:360`、`compact:600`）写入独立 `@theme { --breakpoint-h5: 360px; ... }` | CSS 规范不支持在普通 `@media (min-width: var(--token-viewport-3))` 中用自定义属性——原注释方式不可直接用；Tailwind `@theme` 断点变量在**编译期**生成 `@media (width >= 360px)` 规则，已实测有效。编译 harness 需保留 Tailwind 默认 `--spacing` 基础变量（正式由 `@import "tailwindcss"` 提供） |
| 主色软色 | 只生成 `primary` / `primary-hover` 别名 | 增加 `colorAliases`（含 `primarySoft → buyerSoft`）及 `primary-foreground` → `onPrimary` 别名 | 必须同步在 `global.css` 的三端 `[data-surface]` 块覆写 `--token-color-primary-soft`，否则会串端 |
| 输入校验 | `assertShape` 只查 8 键存在 + spacing 倍数检查 | **严格 schema**：校验全部已知顶层组、键名字符集 `^[a-z][A-Za-z0-9]*$`、颜色非空字符串、字号为正整数且 lineHeight ≥ size、圆角非负整数、duration 非负整数、curve/shadow 非空字符串、kebab 转换后**同组不重名**；**未知顶层组直接抛错** | 防止“设计师写了新组被生成器静默丢弃”；也防止 `primarySoft` 与 `primary-soft`（若允许非 camelCase 键）生成重复变量。键名限定 camelCase 可根除大小写分隔符撞名 |

本次离线验证结果（来自本机只读 Tailwind 4.3.5 `compile()`，没有网络请求）：

- 提案候选工具类总数：**67**；实际生成对应 CSS 规则的选择器数：**67**；缺失：**0**（列表 `[]`）。
- 验证候选覆盖 `bg-primary-soft`、`duration-feedback`、`duration-drawer`、`ease-standard`、`shadow-card`、`z-dialog`、`z-alert`、`z-toast`、`size-icon-md`、`h-control-h5`、`w-layout-dialog`、`type-*` 全部 12 个类、`animate-skeleton` 与 `h5:px-4` / `compact:px-5`。
- 同时实测在未引入 `tailwindcss-animate` 插件时，`animate-in` 生成结果为：**False（false = 不生成）**，证实当前 Dialog/Toast 的进出场类是无效类。

### 2.2 Token 数值与语义变化（确认后影响既有页面）

| 维度 | BL-1 v1.1.0 / 当前生成器 | I1 提案 v1 | 兼容/破坏性判断 |
| --- | --- | --- | --- |
| 品牌与状态色 | buyer/supplier/admin、hover、success/warning/danger/focus 共 10 个值 | **全部原值保留** | 不破坏白字按钮对比（均 >6 或 >4.5 安全线）与既有品牌识别 |
| 中性色 | `ink #142B3D`、`muted #506476`、`canvas #F3F6F9`、`surface #FFF`、`line #D9E2E9`、`control #718394` | `ink #1D1D1F`、`muted #515154`、`canvas #F5F5F7`、`surface #FFF`（不变）、`line #E5E7EB`、`control #86868B` | **视觉变化但向后语法兼容**：圆角/行高不变；line 更浅，卡片边界更柔和；control 变浅后必须只用于非文本边界，文字统一改 `text-muted` / `text-placeholder` |
| 新增颜色 | 16 色 | 增加 `placeholder/disabledText/surfaceSecondary/fill/fillHover/*Soft(3端+4状态)/skeleton/onPrimary/overlay/glass` 等 | 新增语义 token 不破坏旧类名；但 `control` 旧用途里混了小字，必须一起替换调用处 |
| 圆角 | `control:6, panel:12, badge:4` | `control:10, media:12, panel:16, overlay:20, badge:999` | **破坏性视觉变化**：`rounded-control`、`rounded-panel` 全局变圆；尤其 `rounded-badge` 从 4px 方角变 999 胶囊——若某组件把 `rounded-badge` 用于多行块或方形按钮（如当前 `button.tsx:24` 的 `size=sm` 按钮），外观会变成胶囊。迁移时必须检查所有 `rounded-badge` 调用，把它仅留给胶囊徽标，普通小按钮改用 `rounded-control` |
| 间距 | `[4,8,12,16,24,32,48,64]` | `[4,8,12,16,20,24,32,40,48,64,80,96]` | **纯增量兼容**；Tailwind 动态 spacing 原本就能用 `p-5`，提案额外提供显式 `--spacing-*` 映射并统一验收白名单，旧间距数值不变 |
| 字号 | 6 组 `h1/h1Compact/h2/body/backend/caption` | 6 组原值保留 + `h3/label/micro/metric`；新增 `@utility type-*` 与语义映射 | 原始 `text-*` 类向后兼容；**业务 `<h1>` 从可能使用 `text-h1`(32) 统一改用语义类 `type-page`(24/32)**，属于本提案拍板 3 的规范决策 |
| 控件高度 | `buyer44, h5:48, backend:36, risk:40` | **四值完全保留** | 不破坏密度基线；但现有 Button/Input 默认高度写死 `h-control-backend` 的问题需在组件层修（见下） |
| 布局尺寸 | `maxWidth/sidebar/rail/header/mobileBar/table*/drawer/dialog` | 原键原值全保留，新增 `authCard:440`、`formMaxWidth:640` | 向后兼容；`layoutPx.dialog:480` 生成的 `w-layout-dialog` 必须配合 `max-w-[calc(100vw-32px)]` 使用，不再裸用固定宽 |
| 动效时长 | `feedback160, drawer220, reduced0` | 三值保留，新增 `hover/enter/exit/dialog/skeletonPulse/spinner` | 时长原值兼容；补上 `--transition-duration-*` 后原本“写了但没生效”的时长会生效 |

---

## 3. 只读 BL-1 基线（D-10）冲突与令牌源迁移方案

- 团队《冻结决议》D-10 与 `I0-冻结包.md` 明确 `docs/baseline/BL-1/**` 是逐字节只读镜像并纳入基线 SHA-256 校验。现有生成器把 `docs/baseline/BL-1/B2B-UI-Tokens.json` 当生产输入，使得“升级 I1 圆角/中性色”与“不得改只读基线原件”发生冲突。
- **正确处理**（不要在只读文件上直接改、也不要改基线哈希清单掩盖修改）：
  1. 保留 `docs/baseline/BL-1/B2B-UI-Tokens.json` 原文件与基线哈希校验不动。
  2. 新建**产品令牌源**：推荐 `web/design-tokens/tokens.json`（位于前端包内、跟 `web/` 一起版本化，内容为经用户拍板后的令牌集；含 `version`、`$comment` 注明继承自 BL-1 v1.1.0 的差异说明）。
  3. 生成器默认 `TOKENS_JSON` 改指向 `web/design-tokens/tokens.json`；输出路径保持 `web/src/styles/tokens.css` 不变（所有现有 `import './styles/tokens.css'` 无需改路径）。`GENERATED_BANNER` 文案更新为“由 `web/design-tokens/tokens.json` 生成，禁止手改”。
  4. 为测试隔离与可审计性，允许 `node scripts/generate-tokens.mjs --input <repo内路径> --output <临时路径> [--check]`；无参数时只用上述固定默认路径。`--input`/`--output` 解析后用 `path.resolve` 限制在仓库根目录内，拒绝符号链接逃逸（安全边界校验）。
  5. 在 `docs/baseline/BL-1/B2B-UI-Tokens.json` 上增加测试：**其 SHA256 仍等于冻结基线值**（只读保护测试），并断言新令牌源中未改动的品牌/状态色与旧基线一致。

> 令牌源、生成器、`web/src/styles/tokens.css`、共享 `global.css` 都是**共享写路径**：按团队分工规则必须指定唯一写入人，不能由多个 Design/Web 分支并行改同一文件后再硬合并；分支与基线 SHA 由 PM 确认。

---

## 4. 现有前端组件与 API 呈现层的差异审计（只读发现）

下列问题如果不与令牌一起迁移，单纯换颜色/圆角后会继续违反状态规范或产生路由/安全问题。

| # | 位置（精确行号） | 现状与问题 | I1 提案迁移要求 |
| --- | --- | --- | --- |
| 1 | `web/src/components/ui/button.tsx:8,12-25` | 基类 `whitespace-nowrap`、`disabled:pointer-events-none disabled:opacity-50`；`variant` 有 `default/outline/ghost/destructive/link` 五个名字，hover danger 用 `hover:opacity-90` 降白字对比；`size.default` 与 `size.icon` 硬写 `h-control-backend`（注释声称按端但 default 未按 buyer44）；`size.sm` 用 `h-8 rounded-badge`（迁移后变 32px 胶囊按钮）；无 loading 模式 | 收敛 cva 变体为规范 §2 命名，并在同一提交更新所有旧调用（如 `SurfaceApp.tsx:92` 的 `outline`）避免留兼容死代码；默认高度由表面变量（buyer44 / 后台36）决定，`size` 补 surface/touch/risk/icon；disabled 改独立浅底深字+外置可见原因；补 `loading`/`loadingLabel` 保宽结构；按钮圆角统一 `rounded-control`，不把 `rounded-badge` 用于按钮；窄屏允许 footer 按钮全宽换行 |
| 2 | `web/src/components/ui/input.tsx:13-17` | 默认 `h-control-backend`、`border border-line`（line 边框与白底对比不足 3:1，输入边界不清），`placeholder:text-control`（旧 control 白底 3.91:1、新 control 也仅 3.62:1，**均不达 4.5 文本对比**），`disabled:opacity-50` | 默认边框改 `border-control`（3.6:1 满足非文本边界），placeholder 改 `placeholder:text-placeholder`（白底 5.07:1）；高度按端（buyer44 / 后台36 / H5 48）与 H5 字号16px；disabled 改 `bg-surface-secondary text-disabled-text` 不用整体透明度；错误态 border-danger + 可见消息 |
| 3 | `web/src/components/ui/form.tsx:104-130`（其中 `112` 为 description） | `FormLabel` 在 error 时整行变 `text-danger`；`FormDescription` 为 `text-caption text-control`（3.91:1 对比度不达标）；`FormMessage` 对 `error.message` 直接 `String(error.message)` 渲染 | description 改 `text-muted`；label 保持 `text-ink`（仅配错误图标与红色 message）；在表单错误转换层先将 RHF/server errors 映射为本地固定文案，禁止未脱敏/未审核服务端字符串直接进入 `setError` |
| 4 | `web/src/components/ui/table.tsx`（TableHead/Cell 定义处） | `TableHead` 未默认 `scope="col"`；行用 `h-table-*`、无列优先级/宽度策略、无 loading/empty/error 插槽约定；页面直接渲染 Row 容易写出排序/多选假交互 | 在组件中默认 `scope="col"`，行改最小高（`min-h-*`）不裁切；封装带 `columns`/状态渲染约定的 TablePanel 或明确页面组装模式（骨架、空态 colspan、错误 colspan、无多选无排序、行内按钮不嵌套进可点 tr） |
| 5 | `web/src/components/ui/dialog.tsx:19,39-49`（`19` overlay/content 动画类，`46–48` 关闭键） | 使用 `animate-in`、`duration-drawer`、`animate-out`（duration-drawer 当前没生成，animate-* 无插件也不生成）；固定 `w-layout-dialog` 缺移动端 `max-w` 限制（480px 在320宽溢出）；关闭按钮是字面字符 `✕` | 去掉 `animate-in/out` 与未生成的命名引用，改集中 CSS data-state 过渡（引用有效 `duration-dialog`/`duration-drawer`）；宽度加 `max-w-[calc(100vw-32px)]` 与 `max-h` 内部滚动；关闭按钮换 `<Icon name="close">`（Lucide X）并加大触控区与本地化 aria-label；Radius 从 panel/control 更新到 `rounded-overlay`(20) |
| 6 | `web/src/components/ui/toast.tsx:16,61,157-159,177` | `animate-in/out` 无效；栈 `slice(-4)` 保留最多 5 条；关闭为字符 `✕` 且图标按钮尺寸小；`ToastDescription` 把整段描述包在 `<strong>` 里；无 warning/info 语义图标 | 改最多 3 条与 key 去重；进出场用集中 CSS；关闭换 SVG X 与 ≥36/H5 44 点击区；描述改普通字重 `type-body-dense text-muted`、标题用 `type-button text-ink`；补左侧状态线性图标、success/info/warning/danger 四变体、hover/focus 暂停、底部 safe-area 与底栏避让、白底不透明（无玻璃） |
| 7 | `web/src/styles/global.css:7-25` | `[data-surface]` 只覆盖 `primary` 与 `primary-hover`；`html` 在 20–24 行设 `font-size: var(--token-text-body)`（当前16px）与行高，但 body 未显式声明 `font-family`；没有 `@supports` 玻璃回退、reduced-motion spinner 静态化、统一组件类型壳 | 三端选择器同时覆盖 `--token-color-primary-soft`（可再加 `--token-height-button` 表面按钮高度）；`html` 明确固定 16px（写常量或 `var(--token-root-font-size)`，不要让它将来随 backend14 变成14px），`body` 设 `font-family: var(--token-font-sans)` 与 `color: var(--token-color-ink)`；集中放玻璃回退、`prefers-reduced-motion`、`@utility`（若在生成 CSS）以及安全 `focus-visible` 样式 |
| 8 | `web/src/app/SurfaceApp.tsx:70,80,85,92,118,140-158`（尤其 `152` 与 `155`） | 多处辅助小字用 `text-control`；`button variant="outline"`；401 Toast 的“重新登录”按钮硬编码 **`window.location.assign('/access')`**；错误 retry 统一 **`window.location.reload()`** | **严重路由错误**：buyer 在 `routes.ts` 的登录页是 `/account/access`，没有 `/access`（硬跳 `/access` 在 buyer Host 会 404）。必须抽 `loginPathForSurface(surface)` 映射（buyer `/account/access`，supplier/admin `/access`），并保留同源白名单 return target。401/错误动作改为回调（重试原 GET 或聚焦表单重试），删除一刀切 `location.reload()`；小字 `text-control` 改 `text-muted` |
| 9 | `web/src/app/api/presentation.ts:34-126`（如 `74` conflict 固定 action retry，`121-122` 按 retryable） | 业务码白名单主要是 BL-1 6 个示例码（其中 PRICE_CHANGED/QUOTE_STALE/STOCK_SHORT/ROUTE_BLOCKED 在 I1 明确不触发，契约 §3.8）；I1 高频码（INVALID_CURSOR、NOT_FOUND、CSRF_INVALID、ACCOUNT_LOCKED、EMAIL_TAKEN、PROFILE_INCOMPLETE、EMAIL_NOT_VERIFIED、FILE_NOT_CLEAN、VERSION_CONFLICT、IDEMPOTENCY_CONFLICT 等）大多未覆盖；`conflict` 不看 `retryable` 就返回 `action: 'retry'` | 按 `03` §6 扩展本地固定文案映射，区分 action 类型（`retryRead` / `goLogin` / `refreshResource` / `focusField` / `editFilter` / `goOnboarding` / `none`，而不是单一 `'retry'` 去刷新页面）；CSRF 单独进入刷新会话令牌流程；429/503 进入 Retry-After 倒计时状态；补 42 个业务码 + 未知码回退测试，同时证明不展示 `message`、`details` 和未批准 `field_errors` value |
| 10 | `web/src/app/api/problem.ts:45-60`（`kindForStatus`；测试 `problem.test.ts:149-150` 当前断言 400/404 为 unexpected） | 现有测试明确期望 `kindForStatus(400)` 与 `kindForStatus(404)` 返回 `'unexpected'`；429 也会落到 unexpected，导致 RATE_LIMITED 若 body 异常时无专门限流分类；ApiError 已有 `fieldErrors`（在 `client.ts:202` 赋值）但无 `retryAfterSeconds` 字段 | **修改现有测试预期（先写失败测试）**：为 400（bad_request/cursor 分类或专门 kind）、404（not_found）、429（rate_limited）增加明确 `ApiErrorKind`（同步扩展 `ApiError.ts` 联合类型与 `kindForStatus`），保留安全防泄漏测试；在 `client.ts` 读取 `Retry-After` 响应头解析为 `retryAfterSeconds` 附到 `ApiError`（不放进 message） |
| 11 | `web/src/app/api/client.ts:124-137,171-203` | `hasBody = body !== undefined` 后强制 `Content-Type: application/json` 并 `body: JSON.stringify(body)`（`131,135`）——传 FormData 会发成坏请求；响应错误头只读 `x-request-id`（`143`），**没读 `Retry-After`**；CSRF / Idempotency-Key / If-Match 全留给各调用者手工传 `headers` 易漏 | 增加受控请求选项或 FormData 分支：`body instanceof FormData` 时不写 Content-Type（浏览器自动带 boundary），直接把 FormData 放进 fetch body；其余 JSON body 走严格 JSON；解析 `Retry-After`（秒数整数或 HTTP-date 换算秒）存到错误对象。新增统一 **session/mutation helper**（只在内存持 CSRF，按接口契约注入 `X-CSRF-Token`、`Idempotency-Key`、`If-Match`），不在底层盲目对所有请求重试；公开接口按参数表不传 CSRF/Idem |
| 12 | `web/package.json:21-31`（dependencies） | React 实际为 `^19.3.1`、已有 Radix 仅 dialog/label/slot/toast；未装 `lucide-react`、alert-dialog/select/checkbox/radio-group/tabs/tooltip/dropdown-menu；未装 `tailwindcss-animate`（但代码用了其类）；现存依赖多用 `^` 范围+pnpm lock 锁定 | 不擅升现有依赖版本，不动无关 lock 项；经用户拍板后**只新增获批最小包**，候选版本逐一核对 React 19 peer 兼容、与已装 Radix 原语共享依赖版本一致；更新 lockfile 由指定唯一写入人执行，Security-02 做供应链与许可证核对。图标若选兜底 B 则零新依赖用内联 SVG |

其他契约落地时的非样式缺口（设计已做降级，开发需知会 PM/架构）：

- `File` schema 无 `filename`（Q-12），`Application` 无 `created_at/submitted_at` 且 `version` 描述为并发令牌而非业务修订序号——不要在 UI 按 Pages.csv 的字面词伪造对应后端字段；设计规范已给出准确替代文案，产品如要求展示这些业务字段须走契约变更，不能前端硬编。
- S03 的 `BusinessProfile.categories` 必填且 minItems=1（UUID 数组），而 I1 56 个操作中没有类目列表查询接口（类目接口属 I2）——这是真实交互可用性缺口，需 PM/Hope 确认 I1 是提供受控 UUID 配置/联调输入还是把类目查询纳入契约范围；本规范仅定义了不伪造类目名称的降级输入样式。
- A28 角色定义创建后没有更新 permissions 接口，规范明确去掉“编辑角色权限”假按钮。
- A26 `getAdminSettings` 无 `kind` 查询参数，规范禁止把前端“本页筛选”伪装成服务端全库过滤。
- X02 下载链接 TTL 在 mock（5 分钟）与 Q-14 建议（120 秒）之间未拍板——前端只信返回的 `expires_at` 并在每次下载前调 `getFilesIdDownload`。

---

## 5. 迁移实施建议（顺序、分支与写边界）

> 用户明确“先出规范，经用户确认后再写页面”。以下步骤是**拍板后的建议排程**，当前提案不执行任何一步。

### 阶段 0：确认与任务登记（无代码改动）

1. 用户在 `00` §5 的 5 项上拍板（选 A/B/C 或指定修改），记录决策人与 UTC 时间。
2. PM 确认无在途任务冲突，给出基线 SHA、独立分支、契约版本；指定：
   - 令牌与生成器唯一写入人；
   - 共享 UI 组件与 `global.css` 唯一写入人（若与令牌为同一人可串行执行，减少冲突）；
   - API client / presentation 写入人（涉及错误安全边界，需 Security 复核）；
   - 依赖与 `pnpm-lock.yaml` 唯一写入人（与 package.json 修改同一任务串行执行）。
3. 冻结契约待确认项与视觉项的关系：Q-09 密码策略、Q-14 上传上限/TTL、Q-12 文件名、Q-23 配置键模板字典若仍未拍板，UI 按本规范降级文案开发，不把未拍板数字写成永久硬编码常量。

### 阶段 1：令牌源与生成器 TDD（共享写路径串行）

1. **先写失败测试**（扩充 `web/tests/generate-tokens.test.mjs` 和新增对比度/编译测试）：
   - 默认读 `web/design-tokens/tokens.json`；旧 BL-1 只读 JSON 的 SHA256 不变；
   - 严格拒绝未知顶层键、非法颜色/字号/负数时长、非4倍数 spacing、行高小于字号、kebab 键冲突；`radiusPx` 正整数；
   - 生成 `--token-color-primary-soft`、`--token-color-primary-foreground`、`--transition-duration-feedback`、`--z-index-dialog`、`--ease-standard`、`--shadow-card`、`--font-weight-heading`、`--spacing-icon-md`、非 inline 的 `--breakpoint-h5: 360px` 与 `@utility type-page`；
   - 确定性输出（同输入两次生成字节相同）与 `--check` 行为（不一致时非零退出且不写文件）；临时目录测试 `--input/--output` 路径越界拒绝。
2. 把经确认的令牌写入新源文件并升级 `tokensToCss`；运行生成命令更新 `web/src/styles/tokens.css`。
3. **加一层 Tailwind 实际编译测试**（在测试中用项目已安装 `tailwindcss` 的 `compile` API 或走 Vite PostCSS 构建产物断言）——不要只在字符串里搜变量名，要断言输入类名列表 `['duration-feedback','duration-drawer','ease-standard','shadow-card','z-dialog','size-icon-md','type-page','bg-primary-soft',...]` 都编译出对应规则。这正是旧测试只搜字符串而漏掉 `duration-feedback` 失效的根因。
4. 对比度自动测试：读取令牌 JSON 计算所有正文/背景/软色配对的 WCAG 比值（阈值 4.5/3.0），并对三端 `global.css` surface 覆盖做断言（三个 `data-surface` 都有 primary、primary-hover、primary-soft 三项）。

### 阶段 2：全局样式与基础组件升级（先测试组件行为）

1. 更新 `global.css`：三端 `primary-soft` 与按钮高度变量、16px 根字号与字体栈、玻璃回退（仅顶栏 `.glass-header`）、reduced-motion spinner 静态化、集中 Dialog/Drawer/Toast keyframes 与 `data-state` 过渡（彻底移除对 `animate-in/out` 的依赖）。建议用 `<html data-surface>` 现有的属性，不在 body 另建冲突属性。
2. 按依赖拍板处理 `package.json`/lockfile（若选 A 安装最小获批包；若选 B 写原生封装不装新包）。之后升级已有 `button/input/form/table/dialog/toast` 并补齐规范列出的 `textarea/select（或原生样式封装）/radio-group/checkbox/badge/pagination/skeleton/empty-state/error-state/permission-state`（新组件放 `components/ui/` 或共享状态目录，由同一组件写入人串行写）。
3. 每个组件先写 Vitest + Testing Library（项目已有测试框架；若新增 `@testing-library/react` 等测试依赖也须走审批，不能假装已有）或现有 Vitest/jsdom 测试习惯覆盖：变体类名不含 hex、`loading` 时禁用重复点击且宽度占位存在、`disabled` 有 `aria-describedby` 原因、AlertDialog 默认焦点在 Cancel、Esc 关闭并归还焦点、Toast 栈上限3与关闭按钮为 SVG 非字符。
4. 运行项目脚本门禁（仓库使用 pnpm）：`pnpm gen:check`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`（或直接 `pnpm check` 串起后四项静态/单测/构建；提交前跑一次完整 `gen:check + check`）。团队规范要求覆盖率 ≥80%，改动核心模块应同时生成覆盖率报告核对未覆盖分支，不能只报通过用例数。

### 阶段 3：API 传输、错误呈现与会话跳转修正（与业务页解耦，可独立验收）

按 TDD 顺序修改并先让旧测试因新预期失败（本阶段不动业务页面）：

1. `problem.ts` / `ApiError.ts`：400/404/429 明确 kind；`Retry-After` 字段类型；同步更新 `problem.test.ts` 中目前硬编码 400/404 为 `unexpected` 的旧断言（`problem.test.ts:149-150`）。
2. `client.ts`：FormData 分支（不设手动 Content-Type、不 JSON.stringify）、解析 `Retry-After`（含数字秒和 HTTP-date 格式）、保留 `x-request-id` 权威优先级；测试覆盖“上传 FormData 时 fetch headers 无 application/json”“429 返回 Retry-After: 17 → error.retryAfterSeconds===17”“主动 Abort 不映射为普通服务器错误”。
3. `presentation.ts`：按 `03` §6 建 42 码映射表与本地 field 提示字典（code+field key 白名单）；每个码测试“不含服务端恶意 `<script>`/`message`/`details` 字符串”与正确的 action 类型；冲突不再默认返回会导致整页 reload 的 retry。
4. 会话跳转与 CSRF/幂等 helper：实现 `loginPathForSurface` 并在测试断言 buyer 401 → `/account/access`、supplier/admin → `/access`；测试 CSRF_INVALID 只自动刷新并重试一次、第二次失败不循环；测试 `IDEMPOTENCY_IN_PROGRESS` 保持同一 key；测试版本冲突先 GET 最新资源不自动重发旧写。

### 阶段 4：22 个业务页面（**必须再次经用户确认开工**）

- 依据 `03` 的页面清单与 22×5 矩阵逐页实现，优先共用 `TablePanel`、`EmptyState`、`ErrorState`、`PermissionState`、`ReasonConfirmDialog`、`CursorPagination`、`FilePickerQueue`、`StatusBadge`，杜绝每页复制一套近似空态。
- 用契约 mocks（`mocks/index.json` 的 34 成功 + 17 错误样例，含 `addresses-empty`、`notifications-empty`、`profile-incomplete`、`session-buyer-unverified`、`session-supplier-applicant` 权限差异）驱动测试与预览。**项目当前无 Storybook 依赖，本提案不为预览引入 Storybook**；改用本地路由级 fixture harness（仅 dev/test 环境加载 mocks，不进入生产包路径）与 Vitest 状态测试，视觉规范本身则用离线 `preview.html` 规范橱窗验收。
- 原型验收与真实后端联调**分开验收**：真实联调需隔离 PostgreSQL、独立测试角色与合成数据、允许/拒绝跨租户路径实测；按《强制安全验收 v1.0》取得两名 Security 与独立 QA 对同一候选 SHA 的回执（本规范通过≠取得发布授权）。

---

## 6. 建议测试矩阵（最小可复现清单）

| 测试层 | 必须先失败的代表性用例 | 期望通过标准 |
| --- | --- | --- |
| 令牌与生成器 | `rejects_unknown_top_level_group_silently_ignored_before`；`kebab_collision_throws`；`badge_radius_is_999`；`primary_soft_alias_in_theme`；`spacing_all_multiples_of_4` | 抛明确错误或输出精确变量；不会静默忽略 shadow/easing/zIndex |
| Tailwind 编译集成 | `compiles_all_67_candidate_utilities`；`animate_in_not_used_anywhere_in_src` | 67/67 生成真实规则；`grep`/AST 扫 `web/src` 无 `animate-in`/`animate-out`/`✕` |
| 对比度与可访问颜色 | `body_and_status_pairs_ge_4_5`；`input_border_and_focus_ge_3`；`no_text_control_small_text_in_components` | 全部 ≥ 阈值；组件不出现 `placeholder:text-control` 或小字 `text-control` |
| 按钮/表单 | `button_loading_keeps_label_space_and_blocks_double_submit`；`disabled_reason_reachable_without_hover`；`password_visibility_does_not_clear_value`；`reason_dialog_requires_non_empty_reason` | DOM/ARIA 断言通过；默认取消焦点正确 |
| 错误码与表单映射 | 42 码参数化 `maps_every_i1_code_to_local_copy`；`ignores_server_message_details_and_unapproved_field_values`；`invalid_cursor_resets_cursor_stack_once` | 42/42 有专属或明确分类文案；恶意字符串不出现在 DOM |
| 401 与 CSRF | `buyer_401_navigates_to_account_access_not_access`；`csrf_invalid_refreshes_session_once_with_same_idem_key`；`public_page_session_401_is_guest_not_error` | URL 与调用次数断言精确通过，无死循环 |
| 幂等与冲突 | `idempotency_in_progress_retries_same_key`；`idempotency_conflict_does_not_silently_swap_key`；`version_conflict_fetches_latest_before_any_write` | mock fetch 调用序列验证同键/先读后写/不盲重发 |
| 429/503 倒计时 | `respects_retry_after_seconds_and_keeps_loaded_content`；`retry_after_http_date_converted` | 倒计时内按钮 disabled 且可见秒数，结束恢复；旧内容保留 |
| 上传 X02 | `multipart_body_has_no_manual_json_content_type`；`pending_file_cannot_be_referenced_or_downloaded`；`missing_filename_uses_honest_fallback`；`remove_reference_does_not_claim_server_delete` | headers/body 断言通过；降级文案准确 |
| 页面状态 fixture | 22 页每页用 mock/合成 fixture 渲染 default/loading/empty/error/forbidden/success + 256 字邮箱/4000 字 reason/street；`320/360/390/768/1024/1440` 视口断言 `document.documentElement.scrollWidth <= window.innerWidth` | 132 个基础状态（22×6，空态细分更多）无崩溃、无越权动作按钮；关键页面 body 无横向溢出（表容器自身允许） |
| 构建与类型 | `pnpm gen:check`、`pnpm typecheck`、`pnpm lint`、`pnpm test --coverage`（如配置 coverage provider 已装，否则只用已装 vitest 能力不私装包）、`pnpm build` | 全部退出码 0；覆盖率目标 ≥80%（未装 coverage provider 时先记录覆盖率未测原因并提审批，不能虚报百分比） |

---

## 7. 预览尺寸、真实设备边界与回滚方案

### 7.1 本提案橱窗的验证口径（诚实区分已验证与未验证）

- `preview.html` 是无外部依赖的静态设计橱窗，交付前已用本机 Google Chrome 157.0.8103.38（`--headless=new`、`file://` 离线打开）实测：真实窗口 `innerWidth` 为 1440、1024、768、500（本环境 Chrome 的 `--window-size` 最小窗口宽度限制为 500px，故未伪造 390/320 的真实窗口 `innerWidth`）。每档窗口均遍历 22 页 × 7 状态（154 种状态组合/窗口）以及三端 × 橱窗内置 390/360/320 模拟视口（真实 CSS `@container` 容器宽）的抽样组合，结果 JS 运行时错误 0、页面级与 `specimen-frame` 级横向溢出均为 0；Modal 初始焦点位于弹内、Esc 关闭与焦点归还、Toast 上限 3 条、拍板确认文本实时更新亦通过脚本断言。另对总览、令牌、组件、B09 空态与 S06 长文本做了截图目检。390/360/320 属于橱窗容器查询模拟宽度，不等同真机移动浏览器窗口实测。
- **本提案不声称**已在真实 iPhone Safari、Android Chrome、Windows 高对比模式、macOS VoiceOver 或 NVDA 读屏上完成设备实测；这些列为后续令牌/组件与业务页面验收的**未验证设备与辅助技术清单**。规范中对 Safari `backdrop-filter`、`prefers-reduced-transparency`、H5 16px 防缩放、安全区 `env(safe-area-inset-bottom)` 的规则必须在对应真机或模拟器阶段复验。
- 字体采用系统栈：Windows 与 Linux 下的回退字形宽度与 macOS SF Pro 不同，长文本规则（min-w-0、anywhere 折行、min-h 行高、按钮换行）按最宽回退字体验证，不能只在 SF Pro 下截图就判永不撑破。

### 7.2 回滚方案（无数据库迁移、纯前端可逆）

1. **令牌层回滚**：因为产品令牌源与生成器同在一个独立提交/分支，`git revert` 该提交（或在评审分支恢复上一个 `web/design-tokens/tokens.json` 版本并重新运行 `pnpm gen:tokens`）即可恢复 `tokens.css`；BL-1 只读原件从未被触碰，无需恢复基线哈希。
2. **组件层回滚**：令牌值回滚必须与使用新语义类（如 `bg-primary-soft`、`type-page`）的组件提交一起评估——若新组件代码仍留在树上而旧 `tokens.css` 没有对应类，会造成“无样式元素”。因此回滚单元建议按**阶段 1+2（令牌生成器 + tokens.css + global.css + 基础组件）作为一个原子变更集**回滚，或保留生成器向后兼容输出（保留旧别名直到调用全部迁移完）。这正是本规范建议阶段 1–2 独立分支先行验收、不与 22 页业务代码混一个大提交的原因。
3. **API client/presentation 回滚**：单独阶段提交，可独立 revert 回到 I0-03 行为；但如果 22 页已依赖新的 `action` 类型（如 `refreshResource`）或 `retryAfterSeconds` 字段，回滚 client 必须连同调用页一起切回，先跑 `typecheck` 与相关单测确认，不可只回滚一半。
4. **共享环境与服务数据**：提案与上述纯前端迁移不改数据库 schema、不发迁移号、不改权限服务端定义，回滚不涉及数据恢复或数据库降级。
