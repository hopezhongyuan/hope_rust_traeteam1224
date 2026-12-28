# 项目进度 · 海外 B2B 采购商城

## I0-01 工程骨架

| 项 | 内容 |
|---|---|
| 任务号 | I0-01 |
| 唯一写入人 | Rust-01 |
| 基线 | `main@e37bdc1c`（空仓库，仅 README.md） |
| 分支 | `feat/i0-01-skeleton`（功能分支，已获用户授权推送；禁止合并、开 PR、部署） |
| 状态 | QA-01 独立验收无阻塞缺陷；一般缺陷 D-1（重复 Host 头未拒绝）已修复并本地提交，待推送与 QA-02/Security-02 复核（未自审） |
| 日期 | 2026-12-27 |

### 冻结依据核对

- `/home/trae/b2b/freeze/冻结决议.md`：8,718 字节，SHA256 `d19ef95f8f8beb4a48a74c063ac4a433fa0988f1237e8a0d003c0092eb4c9123`，一致。
- `/home/trae/b2b/freeze/I0-冻结包.md`：65,616 字节，SHA256 `4aec36402193f7f89e39b43628a1cef39555ce04e2950e86e5559980d4f6d53d`，一致。

### 本机环境（2026-12-27，H27 预检）

- `/tmp/hope-h27`：归属 `trae:trae`，权限 `700`，非符号链接；`bash /tmp/hope-h27/preflight.sh` 退出码 0（`H27_PASS`，含最小测试编译、fmt/clippy/test 与隔离 PostgreSQL 事务回滚冒烟）。
- `rustc 1.85.1 (4eb161250 2025-03-15)`、`cargo 1.85.1`、`rustfmt 1.8.0`、`cargo clippy 0.1.85`、`gcc 14.2.0`、`PostgreSQL 17.12`。
- 无 `rustup`；无覆盖率工具（`cargo-llvm-cov`、`llvm-cov`、`llvm-profdata`、`grcov`、`tarpaulin` 均不存在），本轮未产出覆盖率数字，未编造。
- 独立工作区：本仓库目录；未接触外部连接串、真实数据或凭据；未操作生产资源。

### 交付内容

- Cargo Workspace：`app/mall`（唯一 bin `mall`）+ `crates/{domain,business,adapters}`（单向依赖 `mall -> adapters -> business -> domain`），`Cargo.lock` 入库，`rust-toolchain.toml` 固定 `1.85.1`。
- `mall serve` 进程骨架：
  - 配置统一加载（`MALL_BIND_ADDR`、`MALL_BUYER_HOST`、`MALL_SUPPLIER_HOST`、`MALL_ADMIN_HOST` 必填；其余可选有默认值），缺失或非法退出码 2，stderr 只打印键名与原因，不打印值；三个 Host 必须互异。
  - 三 Host 隔离：按 Host 分发到 buyer/supplier/admin 路由，域内中间件带独立超时与 `x-mall-domain` 标记；跨域路径 404；未知 Host 404 `unknown_host`；`/api/v1/callbacks/{channel}` 占位路由挂载在同一进程（501 `not_implemented`，不读取/记录原始报文）；入口层拒绝多于一个 `Host` 头（无论同值/不同值/带端口）返回 400 `invalid_host`（RFC 9112 §3.2），`X-Forwarded-Host` 不参与判定。
  - `/live` 与 `/ready`（探针不限制 Host；排空时 `/ready` 返回 503 `not_ready`）。
  - 请求号：合法 `X-Request-Id`（8–128 位 `[A-Za-z0-9._-]`）透传；缺失/非法生成 UUID v4；响应头与 `Problem.request_id` 一致；JSON 结构化日志含 `request_id`、`status`、`elapsed_ms`。
  - 优雅排空：SIGTERM/Ctrl-C 后先撤 `/ready`，停止接新连接，等待在途请求与任务，超时上限 `MALL_DRAIN_TIMEOUT_SECS`（1–300，默认 30）。
  - 进程内后台任务骨架：并发上限信号量、租约占位（claim/过期接管/Drop 释放且不误删新租约）、优雅停止（等待在途，超时中止）；当前 `registered_jobs = 0`，未注册任何业务任务。
  - `mall migrate` / `mall verify` 明确返回未实现（退出码 2），不伪造成功。
- 基线只读镜像：`docs/baseline/BL-1`（31 文件，含 `B2B-BL1.sha256`）与 `docs/baseline/Plan`（6 文件），逐字节复制；`docs/baseline/SHA256SUMS` 37 条目；`ops/ci/check-baseline.sh` 校验两份清单与文件清单（篡改测试退出码 1）。
- 目录骨架：`docs/{baseline,tracking,adr,release,evidence}`、`db/{bootstrap,upgrade,migrations,verify,fixtures}`（`db/migrations` 仅说明，无编号迁移）、`ops/ci` 及 `ops/{compose,deploy,dashboards,runbooks}`、`.sqlx/`、`contracts/{openapi,ui,workflow,checksums}`、`web/`、`tests/{contract,postgres,races,e2e,load,recovery}`。

### 本地命令与真实结果

先加载 H27 环境：`. /tmp/hope-h27/env.sh`，再在仓库根目录执行。

| 命令 | 退出码 | 结果摘要 |
|---|---|---|
| `bash ops/ci/check-baseline.sh` | 0 | `SHA256SUMS` 37/37 OK；`B2B-BL1.sha256` 30/30 OK；`check-baseline: OK (37 files)` |
| `cargo fmt --all -- --check` | 0 | 无输出 |
| `cargo clippy --workspace --all-targets --locked -- -D warnings` | 0 | `Finished dev profile`，无警告 |
| `cargo test --workspace --locked` | 0 | 30 通过 / 0 失败：`mall` 单元 18、`tests/skeleton.rs` 集成 9、`mall-domain` 1、`mall-business` 1、`mall-adapters` 1 |

- 红阶段证据：实现前用桩二进制运行 `cargo test --workspace`，`tests/skeleton.rs` 8 项全部失败（退出码 101），再实现至全绿。
- 运行示例：配置见 `.env.example`；`mall serve` 启动后 JSON 日志输出 `mall starting`、`background task skeleton started`（`registered_jobs:0`）、`listening`、`request completed`（含 `request_id`）、`shutdown signal received`、`draining in-flight requests and tasks`、`mall stopped`。

### QA-01 缺陷 D-1 修复

- 缺陷：重复 `Host` 头未拒绝，首个 Host 值生效（违反 RFC 9112 §3.2）。
- 修复：新增入口中间件 `http/common/host.rs`（位于请求号中间件内层、Host 分发外层），检测 `Host` 头数量大于 1 即返回 400 `Problem { code: "invalid_host" }`，覆盖 `/live`、`/ready`、业务域与回调路径；单 Host 行为与 `X-Forwarded-Host` 忽略规则保持不变。
- 测试：新增 `duplicate_host_headers_are_rejected_with_400`，覆盖不同值重复（含原复现顺序与反向顺序）、同值重复、带端口重复（同值/不同值）、`/live` 与 `/ready`、与 `X-Forwarded-Host` 组合；修复前红（404 ≠ 400），修复后全绿（30 通过 / 0 失败）。

### 未验证项与风险

- 覆盖率未测量（环境缺少覆盖率工具）；仅确认 30 个用例全部通过。
- 排空超时依赖 `axum::serve` 返回后进程退出终止残留连接任务；真实进程退出码 0 已验证，但超时强制断开只做了模块级测试，未做多实例/长连接压测。
- 未接真实数据库与迁移（I0-02）、未初始化前端（I0-03，未引入任何组件库依赖）、未接 CI 平台工作流（I0-04，仅落 `ops/ci/check-baseline.sh`）。
- `contracts/` 当前仅目录骨架，冻结副本与 `docs/baseline` 的哈希一致性校验待后续契约/CI 任务接入。
- `docs/tracking/` 工作副本尚未生成（属跟踪表流程，不在 I0-01 范围）。
- 资料包根目录的 `HANDOVER.md` 与 `SHA256SUMS.txt`（38 条目）未复制入 `docs/baseline/`；本轮按任务范围只镜像 `BL-1` 与 `Plan` 两组（37 文件），`SHA256SUMS` 为本轮生成。
- 业务路由、回调验签、真实任务均未实现，占位接口统一返回 501，禁止据此判定业务可用。

### 下一步

1. D-1 修复推送至 `origin/feat/i0-01-skeleton`，由 QA-02/Security-02 复核（未合并、未开 PR）。
2. 复核通过后按依赖推进 I0-02（迁移与真库）、I0-03（三端前端，组件库选型待用户拍板）、I0-04（CI）。

## I0-02 备注（2026-12-27，DBA-01）

- `mall verify` 仍保持 I0-01 桩状态（退出码 2，`not implemented`，`app/mall/src/verify.rs` 未改动）；**归属调整为 I0-04**，由 I0-04 实现并验收，不在 I0-02 范围。
- I0-02 迁移与真库验证记录在分支 `feat/i0-02-db` 的任务回执中；本文件不重复其数字。

## I0-03 备注（2026-12-27，Web-01）

- 分支 `feat/i0-03-web`（自 `f006918f` / feat/i0-02-db HEAD 新建）。组件方案经用户本轮拍板：shadcn/ui + Radix + Tailwind（关闭冻结决议 D-07 待定项）。
- `web/` 单工程三入口（buyer.html / supplier.html / admin.html），路由按 Host 隔离：14 条跨端共用路径（Pages.csv 实测）由主机名解析端归属，无路径前缀区分；未知 Host 拒绝。React 19 + TypeScript 5.9 strict + Vite 8。
- 设计令牌：`web/scripts/generate-tokens.mjs` 把 `B2B-UI-Tokens.json` 转为 CSS 变量 + Tailwind v4 `@theme`（`web/src/styles/tokens.css` 生成物禁手改，`--check` 入门禁）。
- 契约类型：`web/scripts/generate-api.mjs` 用 openapi-typescript 7.13 生成 `web/src/generated/api.d.ts`（13k+ 行，`amount_minor` 保持整数）；操作级 `x-access/x-permission/x-alternative-permission/x-rules` 扩展由同脚本生成 `extensions.d.ts` 类型索引保留（D-08），两文件均禁手改并有 `--check` 门禁。
- 统一错误处理：Problem 体解析（与 mall problem.rs 对齐）、`x-request-id` 请求号透传（响应头回填优先）、超时/取消/网络分类（ApiError.kind）、401/403/409/422/501 及网络超时的明确展示策略、全局 ErrorBoundary、Radix Toast 展示。
- 构建嵌入：`app/mall/build.rs`（仅 std）遍历 `web/dist` 生成 `include_bytes!` 静态表，`http/mod.rs` 按已知 Host 提供 `/`（对应端入口 HTML）与精确命中的 `/assets/*`；未知路径仍走域路由，API 404 不被吞。web/dist 缺失时生成空表不阻塞纯 Rust CI。
- 门禁：`ops/ci/web-check.sh`（frozen 安装 → 生成物一致性 → tsc strict → ESLint → Vitest 83 用例 → Vite 构建 → cargo build/test → 二进制嵌字节校验）全绿。
- 测试：Vitest 83/83（三端 Host 路由隔离、12 共用路径、Problem 解析、401/403/409/422/501、超时/取消、错误边界、令牌转换）；mall 37/37（新增嵌入表一致性、入口可达、API 501 不被吞）。
- 未验证项：真实浏览器三端手工回归未做（仅 jsdom + curl 实测）；dev proxy 仅本机冒烟；覆盖率工具未接；真实接口联调未开始（按 I0-03 范围只打底）。

## I0-03 修复轮（2026-12-27，Web-01，回应 QA-01/Security-01 BLOCKED）

- clippy：`ENTRY_FILES` 移至测试模块前，消除 `items_after_test_module`；门禁升级为
  `cargo fmt --all --check` + `cargo clippy --workspace --all-targets --locked -- -D warnings` + `cargo test --workspace --locked`。
- SPA 回退：已知 Host 下非 API（非 /api/*、/live、/ready、非 Accept: application/json）的
  GET/HEAD 页面路径回退该端入口 HTML；其他方法 405 `method_not_allowed`；
  JSON Accept 的契约 API 调用不做回退，API 404 仍不被吞。
- 入口跨端拒绝：入口 HTML 直链（任意 Host，含本端）一律 404 `entry_html_not_shared`；
  非 `/` 仅允许 `/assets/*` 与公共白名单（favicon.ico/robots.txt/site.webmanifest）。
- 路由表：补 X03 `/notifications`（三端）、X04 `/account/recovery`（buyer+supplier），
  共用路径 12→14；新增与 Pages.csv 自动比对测试（含"三端/采购商与商家/渠道"标签解析），不再靠人工核对。
- 422/兜底脱敏：validation 与 unexpected 改固定文案+请求号，业务码走契约白名单
  （PRICE_CHANGED 等 6 例）映射；ErrorBoundary 生产环境不再输出原始错误与组件栈。
- 请求封装：已中止的外部 signal 直接抛出且不发请求；超时定时器覆盖到响应体读取完成。
- Host 端口：前后端一致要求 1–65535 合法十进制且无前导零，`host:443.evil`、`:99999` 拒绝。
- build.rs：新增 dist 目录级 rerun-if-changed，实测新增/删除 dist 文件均触发重嵌。
- 生成物：generate-api.mjs 仅 CLI 直跑落盘；Vitest 内内存比对 api.d.ts/extensions.d.ts，漂移即失败不覆盖。
- `engines.node` 固定 `22.23.4`；ProblemBody 解析契约可选字段
  （current_version/available_qty/field_errors/details），类型不符忽略不破坏回退。

## I0-03 安全复签轮（2026-12-27，Web-01，回应 Security-01 四条低危 + QA 补充两条）

- 软 404：/assets/* 与公共白名单查表未命中一律 404 Problem（static_asset_not_found），
  无论 Accept 都不落入 SPA 回退；web/public/ 实际提供 favicon.ico（image/x-icon）、
  robots.txt（text/plain）、site.webmanifest（application/manifest+json），白名单无悬空。
- 静态方法：/ 与静态作用域只允许 GET/HEAD，其余 405 并带 Allow: GET, HEAD（与页面路径一致）。
- API 判定：精确 /api 与百分号解码后的 /api/ 前缀（仅 std 解码，/api%2F… 不掉进 SPA）；
  Accept 判定大小写不敏感并识别 application/problem+json 等任意 +json。
- 入口：三端 createRoot 均传 { onCaughtError: () => {} }；新增生产模式测试
  （stubEnv PROD + 复刻入口挂载）断言异常时 console.error 0 次调用、原始 Error 不外泄。
- normalizeHost：冒号多于一个直接返回空串，与 Rust split_once 口径一致。
- Problem.details 类型校验：仅接受契约形状（Preview: preview_id；StockConflict:
  sku_id+available_qty），非对象/形状不符丢弃并补用例。
- 注释数字修正：71 条路径行、54 条唯一路径、14 条共用路径；测试断言同步锁定。

## I0-03 双层编码修复轮（2026-12-27，Web-01，仅 is_api_request 一处）

- is_api_request 的路径判定改为有界重复百分号解码：最多四轮或结果稳定即停，
  双层/多层编码（/api%252F…、/%2561pi/…、/api%25252F…）同样命中 /api 前缀；
  仅用于分类，交给域路由的原始 URI 不改写（日志核对原始 path 原样）。
- 回归用例：三条多层编码路径 × Accept text/html、*/*、无 Accept（共 9 组）
  必须全部 404 + application/json；Rust 测试与 curl 实测双向覆盖。

## I0-03 同根因收尾轮（2026-12-27，Web-01，最后四条）

- 静态作用域判定改用与 is_api_path 相同的有界重复百分号解码（≤4 轮/稳定即停），
  /assets%2F…、/assets%2f…、/%72obots.txt、/robots.txt%2F 等编码路径不再绕过静态判定；
  命中作用域但按原始 URI 键查表未命中一律硬 404 JSON（static_asset_not_found），
  任何 Accept 都不回 HTML；解码仅用于分类，查表键与请求 URI 不改写（嵌入表为静态
  键值，运行时不访问文件系统，无路径穿越面）。
- Problem.details 细粒度校验：StockConflict 仅保留 sku_id（非空串）+ available_qty
  （非负安全整数）两键；Preview 以 preview_id（非空串）为准，仅按契约字段白名单
  与类型保留；未知字段（secret_url/sqlstate 等）裁掉，形状不符整条丢弃；
  current_version 空串丢弃，available_qty 超 2^53-1 丢弃。
- normalizeHost 不再 trimEnd 主机段："buyer.test :443" 与 Rust split_once 口径一致
  经比较不命中而拒绝（前端 resolveSurface null、服务端 404）；端口段空格仍为非法。
- hosts.test.ts 与 docs/PROGRESS.md 中过期的"12 条共用路径"改为 14。

## I0-04 CI、隔离测试库与验证工具（2026-12-27，Rust-01）

- 分支 `feat/i0-04-ci`（自 `8fdd05b5` / feat/i0-03-web HEAD 新建）；未改基线文档、迁移文件、`docs/baseline`，未新增 Rust 生产依赖，未接入真实 GitHub 仓库或触发远程流水线。
- `.github/workflows/ci.yml`：四组作业（前端、Rust、基线与契约校验、嵌入校验）；PostgreSQL 17 service container 每作业独立声明；每个迁移/verify 集成测试另起独立临时集群（0001 的 7 个角色集群共享，同集群第二个 mall 库必失败）；缓存 pnpm store（setup-node cache: pnpm）与 cargo registry；全部步骤 fail-closed。
- `mall verify`：嵌入只读 `B2B-Verify.sql` 直接执行（不嵌套事务，脚本自带 BEGIN…ROLLBACK），随后按 `db/verify/expected_catalog.txt` 做目录比对（70 表 / 571 列定义 / 451 约束 / 135 策略全量定义 / 7 角色 / 70 表 RLS+FORCE / 291 表级授权 / 14 列级授权，含列类型与默认值）；退出码 0 通过 / 1 脚本失败 / 2 配置错误 / 3 目录不一致。隔离临时 PG17 实测：正常库 0、改坏字段名 3、空库 1；策略改写/删策略/收回授权/缩窄列类型/删约束五种篡改均 exit 3 并精确报出条目。**清单格式扩展待 DBA-01 独立复核**。
- `ops/perf/k6/`：商品读取 2,000 QPS P95≤200ms、搜索 300 QPS P95≤500ms、建单 100 TPS P95≤500ms、混合 60 分钟 1,000/150/50 四份脚本骨架与 README；仅 `k6 inspect` 确认可加载，本轮未压测、未产生性能结论。
- 技术债清理：根 `.npmrc` 固定 npmjs registry；`hosts.ts` 默认参数只显式读取三个 `VITE_*_HOST` 键（新增构建产物内联范围测试证明未声明 `VITE_*` 不进入产物）；Vite dev server 绑定 `127.0.0.1`；`build.rs` 对生成 URL 做 Rust 字符串字面量转义并新增含引号文件名单元测试。
- 门禁：`ops/ci/web-check.sh` 全绿（web 106 测试；Rust 95 测试含 13 迁移 + 9 verify 集成；嵌入 11 个文件字节校验，并拒绝 0 字节资源）；`actionlint v1.7.7` 静态校验 0 问题。GitHub Actions 未在沙箱真跑，未声称流水线通过。
- Security-02 复验整改（同一分支新增单提交）：`mall verify` 纳入策略全量定义（角色/命令/USING/WITH CHECK）、表级与列级 ACL、列类型/默认值/约束；`.github/workflows/ci.yml` 13 处 `uses:` 全部固定 40 位 commit SHA；`.npmrc` 移至 `web/.npmrc`（实测 `NPM_CONFIG_REGISTRY` 环境变量优先级更高，已加校验与 README 结论）；`check-embedded.sh` 拒绝 0 字节资源；修正 `http` 测试对 `web/dist` 的非必要依赖以支持干净检出跑 `cargo test`。
- DBA-01 复核整改 v3（叠在 `a0dfbf49` 上的单提交）：
  - 目录基线 `db/verify/expected_catalog.txt` 扩至 v3：70 表 owner、571 列定义、451 约束、135 策略、201 索引、43 触发器、20 函数、7 角色（含 NOLOGIN/INHERIT 属性）、70 表 RLS+FORCE、851 表级授权（含 owner 显式 ACL）、14 列级授权、27 函数授权、9 schema 授权、0 default ACL、0 条涉及 `mall_*` 的 `pg_auth_members`；owner 记录 0001 迁移后真实属主（`trae`），验证允许 live owner == 当前连接迁移执行者并规范化其 owner ACL，以保证不同执行用户环境一致。
  - 比对连接在只读事务内 `SET LOCAL search_path = pg_catalog`，所有 catalog 查询全 schema 限定；库级 `search_path=mall, public` 下 exit 0、0 条假差异。
  - SQL 规范化改为词法级（单引号/E 字符串、双引号标识符、dollar-quoted 函数体内部空白保留，仅折叠字面量外空白）；清单字段 `\\ \n \r \t` 转义；解析 fail-closed（未知键、字段数、转义、重复对象、计数/owner 覆盖、缺失 header 均 exit 1）。
  - 新增只读再生成脚本 `db/verify/regenerate_expected_catalog.py`（仅 SELECT，输出到 stdout，人工复核提交，不接 CI）；`cli.rs` USAGE 与 README 同步新维度。
  - 负向集成测试覆盖 owner 变更、owner ACL 收回、owner ACL WITH GRANT OPTION、`GRANT mall_admin TO mall_buyer`、DROP INDEX、函数改名、ALTER DEFAULT PRIVILEGES、NOINHERIT（均 exit 3），以及 search_path 污染（exit 0 无假差异）与不同迁移执行者 owner 别名（exit 0）。**v3 清单待 DBA-01 复核。**

## I0-04 DBA-01 v4 整改（2026-12-27，Rust-01，叠在 `ee2d7bf9` 上的单提交）

- 范围严格限定 DBA-01 v3 复核四项 N-1/N-2/N-3/N-4；未改 CI/依赖/workflow、未改基线脚本与迁移、未改写历史、v1–v3 导出产物不动。
- N-1 owner 别名：移除按 `current_user` 逐对象放行；仅当基线全部对象（70 表/20 函数/schema）属主一致且 live 全部对象属主一致等于同一个非 `pg_*`/非 `mall_*` 角色时启用；映射使用不可碰撞 owner 哨兵（NUL 前缀，清单解析拒绝 NUL）对表/列/函数/schema ACL 逐条精确比对，不以计数中性放行；基线属主在 live 中作为普通角色出现时也不会被误映射为 owner。单表/函数/schema 属主改为 verify 用户、`REVOKE FROM trae + GRANT TO verifier`（851 计数不变）均新增负例 exit 3。
- N-2 全角色/成员关系：基线记录全部非预置系统角色（8 个：基线属主 `trae` + 7 个 `mall_*`），属性扩至 LOGIN/SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION/INHERIT/CONNLIMIT/VALID UNTIL（UTC ISO8601）；`pg_*` 预置角色显式白名单（15 个）排除；成员关系记录全部 role 或 member 为非系统角色的 `pg_auth_members`，字段扩为 role/member/grantor/admin_option/inherit_option/set_option。新增负例：`CREATE ROLE zz_shadow LOGIN SUPERUSER`、`GRANT pg_read_all_data TO mall_buyer`、`GRANT pg_monitor TO mall_buyer` 均 exit 3。
- N-3 低权限 CREATEROLE 执行者：实测 PG 17.12 自动生成 7 条 `mall_* → 执行者`（member=执行者、grantor=初始超级用户 OID 10、admin_option=true、inherit_option=false、set_option=false）；仅当 owner=执行者且执行者为非超级用户 CREATEROLE 时允许恰好 7 条完整自动形态（同时兼容 DBA 描述 grantor=执行者且 admin_option=false，选项仍须 false/false；其余任何成员关系/缺条/选项变化 exit 3）。跨环境角色规则：基线属主角色与 live 初始超级用户/统一属主/verify 连接角色作为环境角色对应，其余非系统角色严格逐项比对属性。超级用户执行（owner=基线属主）、低权限 CREATEROLE 执行（verify 用测试超级用户）、verify 用户 ≠ 属主三形态均 exit 0。同用户低权限 verify 实测 exit 1（B2B-Verify.sql 按 B.3 要求测试超级用户，脚本首段插入受 FORCE RLS 拒绝），已在 README 故障表列明，非目录比对缺陷。
- N-4 声明：基线文件头、`cli.rs` USAGE、README 明确覆盖范围与不覆盖项；不覆盖项登记后续项本轮不实现：`mall` 内视图/序列、其它 schema 表/对象、新 schema、扩展、角色密码/rolconfig/注释等其他属性（N-2 已列属性除外）等。注：N-4 示例中的“角色 CONNLIMIT/VALID UNTIL”与 N-2 强制要求记录该属性冲突，按 N-2 必修项实现并纳入覆盖范围，其余未列角色属性归入不覆盖项。
- 清单与测试：`db/verify/expected_catalog.txt` 更新为 v4（8 角色、新角色/成员关系字段，解析 fail-closed 并拒绝 NUL，补充角色字段/成员关系字段负例）；`regenerate_expected_catalog.py` 同步白名单/属性/选项并复跑 diff 为 0；新增 8 个真库集成测试（N-1 表/函数/schema 属主、计数中性换授权，N-2 新 SUPERUSER 角色、pg_read_all_data、pg_monitor，N-3 低权限执行者正向+额外/缺条成员关系负向+同用户 exit 1）与相应单元测试。**v4 清单待 DBA-01 复核。**

## I1-02 应用角色成员关系（2026-12-28，DBA-01）

- 分支 `feat/i1-02-roles`（自 `main = b1b5332` 起，单提交）；未合并 main、未改 CI 配置、未新增生产依赖、未改 `docs/baseline` 只读镜像。
- 迁移 `db/migrations/0002_app_role_memberships.sql`（编号 0002，幂等、不含事务语句、不含任何口令）：
  - 创建应用连接角色 `mall_app`（`LOGIN`、`NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS`，无口令）；
  - 建立 7 条 `mall_* → mall_app` 成员关系，选项统一 `admin_option=false`、`inherit_option=false`、`set_option=true`；
  - 角色已存在时校验安全属性（必须 LOGIN 且非 SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION），不符立即失败；`GRANT` 重复执行只更新选项。
- 设计决定（Q-01）：
  - 连接角色由迁移创建而非部署侧提供（否则 `mall verify` 目录基线无法确定）；**口令只能由部署侧从受控密钥服务注入**（scram-sha-256），`pg_hba` 不得对 `mall_app` 用 `trust`。
  - `SET TRUE` 使应用在事务内 `SET LOCAL ROLE <业务角色>` 后 RLS 与授权按该角色生效；未 `SET ROLE` 时 `mall_app` 无任何 `mall` 权限（fail-closed）。
  - `INHERIT FALSE`：`INHERIT TRUE` 会让 `mall_app` 不 `SET ROLE` 即取 7 角色权限与策略并集，`mall_command` 的 `coordinated` `USING(true)` 使 70 张表全行可见（PG 17.12 实测反证）。
  - `ADMIN FALSE`；`mall_app` 不直接持有任何 `mall` 对象权限。
- `mall verify` 基线变化：角色 8 → 9、成员关系 0 → 7（口径：role/member 与三个选项逐条严格比对，grantor 仅允许“基线 grantor=基线属主且 live grantor 为合法环境角色”这一种差异，一对一匹配不吞重复行）；N-3 自动成员关系口径 7 → 8 条；`db/verify/expected_catalog.txt` 由只读脚本在真库再生成后人工复核覆盖（diff 仅口径行、角色数、成员关系数、`mall_app` 角色行与 7 条成员关系行）。
- 真库验证（隔离 PG 17.12，私有 socket、关闭 TCP、合成数据）：
  - 超级用户执行者：迁移前 `mall_app=0`/成员关系 0 → 迁移后 `mall_app` 属性与 7 条 `false/false/true` 成员关系、`mall_app` 直接权限 0；`mall verify` exit 0（`9 roles … 7 role memberships`）；二次 `mall migrate` up to date 且 schema dump 不变；直接重放 0002 两次零变更；负例多一条/缺一条/`inherit`·`set`·`admin` 选项篡改均 exit 3。
  - 另一超级用户执行者（grantor ≠ 基线属主）+ verify as 基线属主：exit 0（grantor 环境归一）。
  - 低权限 CREATEROLE 执行者：8 条自动成员关系（含 `mall_app → lowpriv`）+ 7 条 `grantor=lowpriv` 成员关系，verify exit 0；额外成员关系与自动成员关系缺一条均 exit 3。
  - 应用角色实测：未 `SET ROLE` 报 `permission denied for schema mall`；`SET LOCAL ROLE mall_buyer` + `app.user_id`/`app.buyer_id` 只看到自己的 1 行；`SET LOCAL ROLE mall_command` 看到全量 2 行；`SET ROLE pg_monitor` 被拒。
- 门禁：`bash ops/ci/web-check.sh` exit 0（`web-check: ALL GATES PASSED`；Vitest 10 文件 / 106 用例；gen:check、typecheck、lint、build 通过；cargo fmt/clippy 通过；`cargo test --workspace --locked` 130 通过 = mall 单元 76 + migrate 14 + skeleton 9 + verify 28 + 三个 crate 各 1；`check-embedded` 11 文件）。
- 未验证项与风险：部署侧口令注入与 `pg_hba` 策略不在本轮范围（部署任务）；“同一 role/member、另一 grantor 的重复行”在 PG 17.12 无法用 `GRANT` 构造（实测只发 NOTICE、不新增行），该路径仅由单元测试覆盖；GitHub Actions 未在沙箱真跑。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对同一 SHA 签核（本人不自签）。

## I1-02 修订：Security-01 BLOCKED 整改（2026-12-28，DBA-01）

- 候选 `0b3948f` 被 Security-01 判 **BLOCKED**（H-01 高危 / M-01 中危 / L-01 低危），本轮在同一分支追加提交整改，未改写历史。
- **H-01**：`mall_app` 已存在时 fail-closed 逐项校验——`rolcanlogin=true`；`rolsuper/rolbypassrls/rolcreaterole/rolcreatedb/rolreplication`
  全 false；`rolinherit=true`；`rolconnlimit=-1`；`rolvaliduntil IS NULL`；角色设置（含按库 `pg_db_role_setting`）为空；
  `rolpassword IS NULL`。实测口令只有 `pg_authid`/`pg_shadow` 可读（非超级用户 permission denied，`pg_roles`/`pg_user` 口令列恒为
  `'********'`），因此预存在角色必须由能读 `pg_authid` 的执行者校验，否则直接失败；`CREATE ROLE` 显式 `PASSWORD NULL`。
  外部 `CREATEROLE` 抢注（带口令 + 自持 ADMIN）不再被采纳。
- **M-01**：授予前先校验 `mall_app` 已持有的成员关系必须已符合（7 个业务角色、`admin=false/inherit=false/set=true`、
  grantor 为执行者或初始超级用户），多 grantor 残留 `admin/inherit=true` 行一律 `RAISE`；授予后断言恰好 7 条且逐条符合，
  并断言 `rolpassword IS NULL`；不再"修复"被篡改状态（篡改后重放必须失败且零变更）。
- **L-01**：`NOINHERIT` / `CONNLIMIT` / `VALID UNTIL` / `rolconfig`（含按库）不再静默透传，一律失败回滚、不写版本行。
- **grantor 口径（实测修正）**：PG 17 中超级用户在无 ADMIN option 时授予，记录的 grantor 是**初始超级用户（OID 10）**；
  非超级用户持 ADMIN option 时记录执行者本人。迁移的期望值据此接受"执行者或初始超级用户"，其它 grantor 一律拒绝。
- **需求 2 的实现口径**：以 `mall_app` 为 `roleid` 的行，除初始超级用户外只允许 PostgreSQL 在 `CREATE ROLE` 时自动授予创建者的那一行
  （`member=本次迁移执行者`、`grantor=初始超级用户`、`admin=true/inherit=false/set=false`）——这是保留"低权限 CREATEROLE 执行者"
  路径与 `mall verify` N-3 所必需的最小例外，已在迁移注释与交付报告中显式标注，待 Security-01 复核；其余任何持有者一律拒绝。
- **L-03 / L-04** 写入 README 与新增 `ops/deploy/README.md`：`pg_hba` 中 `mall_app` 的 scram 规则必须排在所有 `all` 规则之前且
  不得用 `trust`；单一连接角色可切全部 7 个角色，业务侧必须按已认证身份固定映射角色（`mall_command` 仅用于受控协调事务）。
- 测试：新增 5 个 fail-closed 集成测试（抢注持 ADMIN、预存在口令、预存在额外成员关系、属性漂移 4 子例 + 按库 rolconfig、多 grantor 残留），
  重放测试改为"篡改后必须失败且零变更"；保住"登记 0002 后重跑 up to date"与"直接重放两次零变更"两条幂等路径；
  **未放宽 `mall verify` 比对、未删除任何负向断言**。
- 真库验证（隔离 PG 17.12，逐场景独立集群、私有 socket、关闭 TCP、合成数据）：13 场景 / 88 项检查全通过——
  抢注、预存在口令、额外成员关系、`NOINHERIT`、`CONNLIMIT 5`、`VALID UNTIL`、`rolconfig`、按库 `rolconfig`、多 grantor 残留
  全部 `mall migrate` exit 1 + 无 0002 版本行 + 成员关系行数不变 + 抢注者 ADMIN 行未被改动；正向对照（干净且无人持有 ADMIN 的
  预存在 `mall_app`）exit 0 且 7 条；低权限执行者 + 预存在 `mall_app` exit 1（无法读 `pg_authid`）；低权限执行者全新库 exit 0、
  8 条自动成员关系、verify exit 0；非 bootstrap 超级用户执行者 exit 0、verify exit 0。另：正向/幂等集群验证二次 migrate up to date、
  直接重放两次零变更、篡改后重放失败（psql exit 3）且状态与版本行不变。
- 门禁：`cargo fmt --all --check`、`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；
  `cargo test --workspace --locked` exit 0（135 通过 = mall 单元 76 + migrate 19 + skeleton 9 + verify 28 + 三个 crate 各 1）；
  `bash ops/ci/web-check.sh` exit 0（`web-check: ALL GATES PASSED`）；`bash ops/ci/check-baseline.sh` exit 0。
- 未验证项与风险：部署侧口令注入与 `pg_hba` 顺序需按 `ops/deploy/README.md` 落地并由部署任务验证；"干净且无人持有 ADMIN 的预存在
  `mall_app`"会被采纳（无人持有 ADMIN、无口令即无法被外部主体使用，已按 fail-closed 逐项校验）；GitHub Actions 未在沙箱真跑。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对新 SHA 重新四方签核（本人不自签）。

## I1-02 修订二：DBA-02 / Security-02 BLOCKED 整改（2026-12-28，DBA-01）

- 候选 `f2772fb` 被 DBA-02 判 **BLOCKED**（唯一阻塞点：0002 第 123–125 行无条件放行 `member = OID 10` 的持有行），
  同时 Security-02 对同一候选判 **BLOCKED**（B-01 口令注入示例 / B-02 执行者权限前提 / L-01 布尔渲染 / L-02 重放口径 /
  L-03 角色与 GUC 来源 / L-04 `MALL_MIGRATIONS_DIR`）。本轮在同一分支追加提交整改，未改写历史。
- **DBA-02 阻塞点**：删除 `IF v_row.member_oid = v_bootstrap THEN CONTINUE; END IF;` 三行，只保留精确形态分支
  （`member=本次迁移执行者`、`grantor=初始超级用户`、`admin=true/inherit=false/set=false`）；任何其它持有者——包括初始超级用户
  本人被显式 `GRANT mall_app TO <超管>` 的任何行——一律 `RAISE EXCEPTION`。回归测试新增
  `migration_0002_rejects_membership_held_by_initial_superuser`（M1 `ADMIN TRUE, INHERIT FALSE, SET FALSE` /
  M2 `ADMIN FALSE, INHERIT TRUE, SET TRUE`，由另一超级用户 `ci_runner` 执行）→ exit 1、无版本行、快照零变化。
  正向与幂等路径不受影响：超管新建角色产生 0 条持有者行、低权限创建者的自动行走精确分支、干净预存在为 0 持有者行。
- **B-01**：`ops/deploy/README.md` 口令注入改为「权限预检 → stdin heredoc → `'` 转义为 `''` → `SET log_min_error_statement='panic'`」，
  绝不使用 `psql -c` 传口令。实测（含单引号口令 `p@ss'w0rd!x`）：设置成功且为 scram、可登录、错误口令被拒、
  argv 不含口令、服务端日志增量不含口令、stderr 不含口令、权限不足执行者在发送含口令语句前被预检拦截、
  失败语句（`log_min_error_statement=panic`）日志与 stderr 均不含口令。
  **该方案已于修订三作废并删除（脚本代码块全部移除），仅作留痕。**
- **B-02**：写入迁移执行者权限前提实测结论——`NOCREATEROLE` → `mall migrate` rc=1 `permission denied to create role`；
  有 `CREATEROLE` 但无 `ADMIN OPTION` → rc=1 `permission denied to grant role "mall_admin"`；低权限 `CREATEROLE` 可完成迁移，
  但 `mall verify` 必须由超级用户执行（低权限跑 verify rc=1）。
- **L-01**：迁移报错文本与文档示例统一按 PG 实际渲染使用 `t`/`f`（属性漂移消息改为渲染实际值，报错文本不再出现
  `true`/`false` 字面量），文档明确“排障 grep 请用 `t`/`f`”。
- **L-02**：注明“脚本重放零变更”只在口令注入之前成立；注入口令后手工重放 0002 按设计拒绝（`a password is already set`），
  重跑请用 `mall migrate`（实测：重放 exit 3 并报出口令原因，`mall migrate` 仍 up to date）。
- **L-03**：角色枚举与 `app.*` GUC 取值都必须来自服务端已认证会话主体，不接受客户端指定（缺失或未认证必须拒绝，
  不得回退到 `mall_command` 或默认角色）。
- **L-04**：部署脚本固定 `MALL_MIGRATIONS_DIR` 绝对路径（默认按 cwd 解析相对路径）。
- 范围：`db/migrations/README.md` 的文档同步在范围内（Security-02 已确认），MANIFEST 如实列出；
  `app/mall/src/verify.rs` 与 `db/verify/expected_catalog.txt` 继续**零改动**，未放宽比对、未删任何负向断言。
- 真库复验（隔离 PG 17.12，私有 socket、关 TCP、合成数据）：M1/M2 + 正向/幂等/篡改重放 + 口令注入 stdin 方案 **39 项全通过**；
  原有 13 类 fail-closed 场景 **88 项全通过**（含干净预存在、低权限执行者、非 bootstrap 超级用户执行者）。
- 门禁：`cargo fmt --all --check`、`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；
  `cargo test --workspace --locked` exit 0（**136 通过** = mall 单元 76 + migrate 20 + skeleton 9 + verify 28 + 三个 crate 各 1）；
  `bash ops/ci/web-check.sh` exit 0（`web-check: ALL GATES PASSED`）；`bash ops/ci/check-baseline.sh` exit 0。
- 未验证项与风险：部署侧 `pg_hba` 顺序与密钥服务接入需按 `ops/deploy/README.md` 落地验证；GitHub Actions 未在沙箱真跑。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对新 SHA 重新四方签核（本人不自签）。

## I1-02 修订三：QA-01 D-01 / Security-01 BLOCKED 整改（2026-12-28，DBA-01）

- 候选 `ba8a382` 收到三方回执：Security-01 **BLOCKED**、QA-01 **BLOCKED**（同一处 D-01）、DBA-02 **PASS**、Security-02 **PASS**。
  本轮在同一分支追加提交整改，未改写历史。
- **D-01（高危）**：0002 精确形态分支新增必要条件 `v_executor <> v_bootstrap`——**执行者不是初始超级用户**。
  根因：显式自授行 `t/f/f`（`GRANT mall_app TO <初始超管> WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`）与创建者自动行形态完全相同，
  当执行者就是初始超管本人时被放行（实测 exit 0、写版本行、成员关系 1 → 8，随后 `mall verify` exit 3，迁移成功而目录校验失败、状态不一致）。
  依据：PG 17 下初始超管执行 `CREATE ROLE` 产生 0 条持有者行（DBA-02、Security-01 各自独立实测），故其执行迁移时没有任何合法理由
  放行持有者行；不采用“预存在即拒绝”，保留低权限 `CREATEROLE` 预创建 `mall_app` 后由本人跑迁移的合法正向路径。
- 回归用例：新增 `migration_0002_rejects_self_granted_holder_when_initial_superuser_executes`
  （初始超管自授 4 形态 `t/f/f`、`f/t/t`、`t/f/t`、`f/f/t` × 初始超管本人执行 → exit 1、无 0002 版本行、快照零变化；
  正向阶段：干净预存在 + 初始超管执行 → exit 0、7 条成员关系、0 条持有者行、登记后重跑 up to date）；
  既有 `migration_0002_rejects_membership_held_by_initial_superuser` 扩展为 4 形态 × 另一超级用户执行（防回归）。
- **部署文档（Hope 决定）**：删除 `ops/deploy/README.md` 中**全部可执行 shell/psql 代码块**，改为约束性要求清单——
  口令只能由部署侧从受控密钥服务注入且本阶段不提供注入脚本；`pg_hba` 中 `mall_app` 的 `scram-sha-256` 规则必须排在所有 `all` 规则之前且
  禁止 `trust`/`password`/`md5`；执行者权限前提表；预发与生产禁止执行 `mall verify`；角色枚举与 `app.*` GUC 必须来自服务端已认证会话主体、
  不得由客户端参数决定；`MALL_MIGRATIONS_DIR` 使用绝对路径；并明确记录口令注入脚本移入后续部署任务，承接时必须解决五项
  （Security-01 实测四项：`log_statement='ddl'` / `log_min_duration_statement=0` / `pg_stat_statements` 口令泄露、
  脚本末尾 `unset` 吞掉 `psql` 退出码、`standard_conforming_strings=off` 反斜杠导致明文回显与静默口令损坏、
  预检权限表达式 `pg_has_role(...,'ADMIN')` 非法且 `SET log_min_error_statement` 为超管专属 GUC；
  加 Security-02 L-R3-2：`read -r -s` 在 `set -e` 下遇密钥命令输出无尾换行会返回 1、脚本提前退出而静默失败）。
- **OBS-02**：文档措辞与根 README / 0002 头注释对齐——写明四元组例外（`member=本次执行者`、`grantor=OID 10`、
  `admin=t / inherit=f / set=f`）与“执行者不得是初始超管”，并说明口令校验的真实判据是“执行者对 `pg_catalog.pg_authid` 有 SELECT 权限”
  而非“执行者是不是超级用户”。
- 未动：`app/mall/src/verify.rs`、`db/verify/expected_catalog.txt`（相对 `0b3948f` 零改动）、`Cargo.toml` / `Cargo.lock`、
  `.github/workflows/ci.yml`、`ops/ci`；0002 除该条判据与相应注释外无功能改动。
- 真库复验（隔离 PG 17.12，私有 socket、关 TCP、合成数据）：D-01 新用例 4 形态 × {初始超管本人, 另一超级用户} + 正向保持 **45 项全通过**；
  原有 13 场景（9 类 fail-closed + 正向三形态）**88 项全通过**；正向/幂等/篡改重放 + 口令注入实测 **39 项全通过**。
- 门禁：`cargo fmt --all --check`、`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；
  `cargo test --workspace --locked` exit 0（**137 通过** = mall 单元 76 + migrate 21 + skeleton 9 + verify 28 + 三个 crate 各 1）；
  `bash ops/ci/web-check.sh` exit 0（`web-check: ALL GATES PASSED`）；`bash ops/ci/check-baseline.sh` exit 0（37 文件）。
- 未验证项与风险：口令注入流程不在本阶段范围（属后续部署任务，须真实环境由运维岗主导、安全岗专项验收）；GitHub Actions 未在沙箱真跑。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对新 SHA 重新四方签核（本人不自签）。

## I1-02 修订四：会话身份绑定 + 文档交叉引用与必解清单补漏（2026-12-28，DBA-01）

- 候选 `e851ffb` 收到两处 BLOCKED：Security-01（身份判据被绕过，高危；文档交叉引用冲突）与 Security-02（§7 必解清单漏 L-R3-2）。
  本轮在同一分支追加提交整改，未改写历史、未 rebase、未合并 main。
- **身份判据被绕过（高危）**：`PGUSER=trae PGOPTIONS='-c role=lowpriv' mall migrate` 实测 exit 0、applied 0002、外部预建者 `lowpriv`
  的自动持有行（`member=lowpriv / grantor=trae / admin=t,inherit=f,set=f`）被当成“执行者自动行”放行、版本行 `applied_by` 记成 `lowpriv`；
  随后超管正常环境 `mall verify` 因 `lowpriv` 是库属主走 owner 别名归一而 exit 0，异常状态完全不可见，外部主体再用 ADMIN OPTION
  给傀儡补一条 `SET TRUE` 成员关系即可逐级 `SET ROLE` 切入全部 7 个 RLS 业务角色。
  根因：`0002` 的执行者身份取 `current_user`，而 sqlx-postgres 0.8.6 的 `PgConnectOptions::new()` 会把环境变量 `PGOPTIONS`
  原样写进启动 options（`.options()` 只能追加、不能清空）。
- 修复：
  1) `0002` 执行者身份改为以 `session_user` 为准；`current_user <> session_user` 的会话一律拒绝；`current_setting('role')`
     必须为 `none`（或等于认证角色）；D-01 的“执行者不是初始超管”也按 `session_user` 判断。
  2) `mall migrate` 与 `mall verify` 对 `PGOPTIONS` 的处理：**检测到即拒绝**——进程环境存在该变量（空串也算存在）就在
     **建立任何连接之前**非零退出、不建连、不执行 `B2B-Verify.sql`、零变更；错误信息写明「迁移与校验不接受 `PGOPTIONS`，
     超时等参数请用工具自带的 `MALL_*_CONNECT_TIMEOUT_SECS`」。建连后仍立即校验 `session_user = current_user`、
     `role` 未切换且 `pg_stat_activity.usename = session_user`，不满足即 fail-closed、非零退出、不产生任何变更；
     版本行 `applied_by` 改为取 `session_user`；判据抽为纯函数 `session_identity_ok` 并附单元测试。
     （修订四当时的实现是「删除进程环境里的 `PGOPTIONS` 后继续执行」；该做法已于修订五作废并从代码中彻底删除，仅作留痕。）
  3) `app/mall/src/verify.rs` 只改连接构造与新增拒绝校验（`SessionIdentity` 变体，退出码 2），目录比对逻辑（计数、成员关系多重集、
     ACL 比对）一字未动。
  4) 其它建连点：本轮核查 `app/mall/src` 仅 `migrate.rs` 与 `verify.rs` 两处构造 `PgConnectOptions`（无 `mall serve` 建连），
     已在本轮一并修复；后续新增连接点必须复用同一判据（记为后续任务）。
- 回归用例：新增 `migration_0002_rejects_role_switch_via_pgoptions`（攻击链必须 exit 1、无版本行、六维快照零变化，且正常环境同样拒绝；
  修订五补充：带 `PGOPTIONS` 时改为在建连之前拒绝）、
  `migration_0002_rejects_in_session_role_switch`（会话内 `SET ROLE` / `SET SESSION AUTHORIZATION` 重放均失败且快照零变化）、
  `verify_rejects_pgoptions_before_connecting`（原名 `verify_ignores_pgoptions_role_switch`；修订五改写为"存在即拒绝"：
  注入多余持有者行后，未设置 `PGOPTIONS` 仍 exit 3 检出，带 `PGOPTIONS` 则在建连前以 exit 2 拒绝、不执行 `B2B-Verify.sql`）；
  D-01 四形态、正向三条路径、幂等与篡改重放全部保持。
- 文档：根 README 与 `db/migrations/README.md` 的交叉引用改为「口令注入属后续部署阶段任务，本阶段不提供脚本；后续方案须满足
  `ops/deploy/README.md` §7 前置条件」，权限前提指向 §3、重放口径指向 §6，删除指向已删除脚本内容的表述；
  `ops/deploy/README.md` §7 补入 Security-02 L-R3-2 并把计数改为五项（Security-01 四项 + Security-02 L-R3-2），
  注明 `pg_has_role` 的 `WITH ... OPTION` 组合形式（如 `'MEMBER WITH ADMIN OPTION'`）实测可用、只有裸 `'ADMIN'` 非法；
  修订二历史段补记「该方案已于修订三作废并删除，仅作留痕」。
- 未动：`app/mall/src/verify.rs` 的目录比对逻辑、`db/verify/expected_catalog.txt`、`Cargo.toml` / `Cargo.lock`、
  `.github/workflows/ci.yml`、`ops/ci`。
- 真库复验（隔离 PG 17.12，私有 socket、关 TCP、合成数据）：D-01 45 项、13 场景 88 项、正向/幂等/篡改重放 + 口令注入 39 项 —— 全通过（详见回执）。
- 门禁：`cargo fmt --all --check`、`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；
  `cargo test --workspace --locked` exit 0（144 通过 = mall 单元 80 + migrate 23 + skeleton 9 + verify 29 + 三个 crate 各 1）；
  `bash ops/ci/web-check.sh` exit 0；`bash ops/ci/check-baseline.sh` exit 0；`check-embedded` OK。
- 未验证项与风险（**修订五更正两处事实错误**）：
  1) 「仅超级用户可执行 `SET SESSION AUTHORIZATION`」不准确——非超级用户可对自己执行，或对已 SA 切换后的会话执行；
  2) 「服务端无法区分」是错误结论：`SET SESSION AUTHORIZATION` 虽同时改写 `session_user` 与 `current_user`，但
     `SELECT usename FROM pg_stat_activity WHERE pid = pg_backend_pid()` 取的是**连接认证用户**，不随 SA 切换变化
     （真实登录时等于 `session_user`，SA 切换后不等；非超管读自己这一行不需要额外权限），因此服务端可区分；
     修订五已把该判据加进 `ensure_session_identity` 与 `0002` 的 SQL 守卫（建连后、脚本开头各查一次），不满足即拒绝。
  GitHub Actions 未在沙箱真跑。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对新 SHA 重新四方签核（本人不自签）。

## I1-02 修订五：PGOPTIONS 检测到即拒绝 + `pg_stat_activity.usename` 判据（2026-12-28，DBA-01）

- 候选 `c61f176` 收到第六轮 BLOCKED 意见（A 阻塞：`PGOPTIONS` 被"删掉继续跑"；B：`SET SESSION AUTHORIZATION` 判据不足；
  C：`ops/deploy` 措辞；D：交付）。本轮在同一分支追加提交整改，未改写历史、未 rebase、未合并 main、未推送。
- **A（阻塞）`PGOPTIONS` 由"删除后继续"改为"检测到即拒绝"**：
  1) `mall migrate` 与 `mall verify` 在**建立任何连接之前**检测进程环境是否存在 `PGOPTIONS`（`std::env::var_os`，
     **空串也算存在**），存在即拒绝：非零退出（migrate 1 / verify 2）、不建连、不执行 `B2B-Verify.sql`、零变更；
     错误信息写明「迁移与校验不接受 `PGOPTIONS`，超时等参数请用工具自带的 `MALL_*_CONNECT_TIMEOUT_SECS`」。
     判据在 `run()` 最前面与 `connect()` 开头各查一次（任何建连路径都 fail-closed）。
  2) **彻底删除代码中删除环境变量的调用**（`#[tokio::main]` 入口已拉起 worker 线程，实测 `async main` 入口 5 线程；
     多线程下改环境变量违反 std 契约、2024 edition 已标 `unsafe`，且会静默吞掉操作者通过 `PGOPTIONS` 传入的合法参数）。
  3) 回归改写：`migration_0002_rejects_role_switch_via_pgoptions`（攻击链 `PGUSER=trae PGOPTIONS='-c role=lowpriv'` +
     `lowpriv` 预建 `mall_app` 仍 exit 1、无版本行、六维快照零变化，并补"无效 socket 目录仍报 PGOPTIONS 拒绝"的不建连证据）；
     新增 `migration_rejects_pgoptions_in_every_state_before_connecting`（`-c role=x` / `-c statement_timeout=1` / 空串 ×
     `migrate` 与 `migrate --status`）；`verify_ignores_pgoptions_role_switch` 改写为 `verify_rejects_pgoptions_before_connecting`
     （三态均 exit 2、不建连、不执行 `B2B-Verify.sql`、状态零变化；未设置时仍 exit 3 检出多余持有者行）。
- **B（中低危）`pg_stat_activity.usename = session_user` 判据**：
  1) `ensure_session_identity`（migrate / verify 建连后）与 `0002` 的 SQL 守卫（脚本开头）各查一次
     `SELECT usename FROM pg_catalog.pg_stat_activity WHERE pid = pg_catalog.pg_backend_pid()`，与 `session_user`
     不等（含 NULL）即拒绝；实测非超级用户读取自己这一行不需要额外权限，低权限 `CREATEROLE` 正向路径不受影响。
  2) 新增回归 `migration_0002_rejects_session_authorization_to_another_superuser`：超管会话
     `SET SESSION AUTHORIZATION <另一超管>` 后重放 0002 必须失败、零变更（旧行为 rc=0 落地 7 条成员关系行），
     并附"不切换身份时同一脚本仍成功"的反向对照。
  3) 更正修订四两处事实错误（见上）：「仅超级用户可执行 `SET SESSION AUTHORIZATION`」不准确（实测非超管可对自己执行、
     已 SA 切换后的会话可再次执行）；「服务端无法区分」是错误结论（`usename` 记录连接认证用户，不随 SA 变化）。
- **C（措辞）**：`ops/deploy/README.md` §7 第 4 项由「只有裸 `'ADMIN'` 非法」改为「仅接受 `USAGE` / `MEMBER` / `SET`
  加可选 `WITH ADMIN OPTION`」；实测 `'ADMIN OPTION'`、`'MEMBER WITH SET OPTION'`、`'MEMBER WITH INHERIT OPTION'`、
  `'USAGE WITH SET OPTION'`、`'WITH ADMIN OPTION'` 同样报 22023。
- 未动：`app/mall/src/verify.rs` 的目录比对逻辑（计数、成员关系多重集、ACL 比对、grantor 归一）、
  `db/verify/expected_catalog.txt`、`Cargo.toml` / `Cargo.lock`、`.github/workflows/ci.yml`、`ops/ci`。
- 真库复验（隔离 PG 17.12，私有 socket、关闭 TCP、合成数据、两个独立集群）：**51 项全通过** —— `PGOPTIONS` 三态 ×
  {migrate, verify} 拒绝且不建连 / 不跑脚本 / 零变更、未设置时正向 exit 0、`ALTER ROLE ... SET role` 仍 migrate exit 1 /
  verify exit 2、超管 SA 重放失败且零变更 + 不切换身份正向对照；`cargo test` 中 migrate 25 / verify 29 / skeleton 9 用例
  （含 D-01 四形态、正向三路径、幂等、篡改重放）全部通过。
- 门禁：`cargo fmt --all --check` exit 0；`cargo clippy --workspace --all-targets --locked -- -D warnings` exit 0；
  `cargo test --workspace --locked` exit 0（**150 通过** = mall 单元 84 + migrate 25 + skeleton 9 + verify 29 + 三个 crate 各 1）；
  `bash ops/ci/check-baseline.sh` exit 0（37 文件）；`bash ops/ci/web-check.sh` exit 0（`web-check: ALL GATES PASSED`，
  Vitest 10 文件 / 106 用例，`check-embedded: OK (11 web/dist files embedded)`）。
- 未验证项与风险：GitHub Actions 未在沙箱真跑；`PGOPTIONS` 现按"存在即拒绝"处理，运维侧若确需启动参数须改用工具自带
  `MALL_*_CONNECT_TIMEOUT_SECS` 或后续新增显式受控开关（不在本轮范围）；口令注入流程仍属后续部署任务。
- 待签核：独立 DBA 复核 + Security-01/Security-02 + QA 对新 SHA 重新四方签核（本人不自签）。
