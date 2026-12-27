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
