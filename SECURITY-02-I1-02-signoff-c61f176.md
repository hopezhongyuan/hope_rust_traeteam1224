# Security-02 独立复验与签核报告（第五轮）— I1-02

## 1. 签核结论与绑定信息

- **结论：PASS（仅 Security-02 本人负责范围：供应链、配置与修复复验，含上轮本人阻断项 L-R3-2 的跟踪闭环、依赖与配置零漂移、本轮指定实现侧事实记录、产物/远端/CI 核对及关联回归）**
- 旧回执声明：`e851ffb` 及更早候选的本人回执全部作废、不沿用；本回执**只绑定**下列精确候选 SHA，不对任何其他 SHA 生效。
- 任务编号：I1-02（Q-01）迁移 `0002_app_role_memberships.sql` 与应用连接角色 `mall_app`（第五轮候选）
- 签核岗位：Security-02（专职供应链、配置和修复复验）；作者 DBA-01 回避实现与修复，本人全程**只读**复验、不代签他人范围。
- 候选精确 SHA：`c61f17610f9c0346ba7f128906386ea85b113121`（短 `c61f176`）
- 父提交：`e851ffbd800110d38728ab63d9bbdc2575b4013a`（短 `e851ffb`）
- 分支：`feat/i1-02-roles`；候选 tree：`a8693dab3ee3182e4c71218254b4f93d18a4303b`
- 基线 `main`：`b1b5332fd1a1416422b0cbbe33902e2522791dff`
- CI run：`52237722686`（实测对应 `c61f176`，四作业全绿，见 §6）
- 验证起止（UTC，`date -u` 实测）：`2026-12-28T06:17:51Z` ～ `2026-12-28T06:31:44Z`；签核时间（UTC）：`2026-12-28T06:31:44Z`
- **本回执不构成合并、部署或发布授权**。按团队强制安全验收规则，本候选合入/发版仍须 Hope 另行取得 Security-01、独立 QA 对同一 SHA `c61f17610f9c0346ba7f128906386ea85b113121` 的独立通过回执，以及按权限/迁移/敏感数据要求所需的独立 DBA 签核；本人不代签上述任何一方。

## 2. 环境、边界与独立性声明

- 环境：Linux 沙箱；H27 工具链（`/tmp/hope-h27`，属主 `trae`、权限 `0700`、非符号链接），`bash /tmp/hope-h27/preflight.sh` 退出码 `0`、末行 `H27_PASS`；`. /tmp/hope-h27/env.sh` 后：
  - `rustc` / `cargo`：`1.85.1`（`rustc 1.85.1 (4eb161250 2025-03-15)`）
  - `sqlx` / `sqlx-core` / `sqlx-postgres`：`0.8.6`（锁定 `Cargo.lock`）
  - `tokio`：`1.55.0`（`Cargo.lock` 实际锁定版本）、`tokio-macros`：`2.7.2`
  - PostgreSQL：`17.12 (Debian 17.12-0+deb13u1)`
  - Node / pnpm：`ops/ci/web-check.sh` 内 `pnpm install --frozen-lockfile`、`gen:check`、`typecheck`、`lint`、`test`、`build` 全部实测通过（见 §7）
- 测试隔离：所有数据库用例均使用本任务自建临时集群（私有数据目录、权限 `700`、私有 Unix socket 目录、`-h ''` 关闭 TCP、`--auth-local=trust --auth-host=reject`、合成角色与口令占位数据），未读取任何外部连接串或真实凭据。自建集群退出后全部 `pg_ctl -m fast -w stop` 停止，`pg_ctl status` 返回 `3`（未运行），结束时 `ps -eo comm | grep -x postgres` 计数为 `0`。
- 只读合规：
  - 工作克隆 `/tmp/sec02-i1-02-v5/repo` 在独立本地分支 `refs/heads/sec02-verify-v5`，`HEAD = c61f17610f9c0346ba7f128906386ea85b113121`，`git status --porcelain` 输出为 `0` 行（无 tracked 修改；`target/`、`web/node_modules` 等为 `.gitignore` 忽略产物）。
  - 未修改候选源码/基线/锁文件、未 `git commit`、未 `git push`、未触发远程 CI、未改权限、未触生产/预发真实环境。
  - `web-check.sh` 运行时仅在当前命令环境中 `unset NPM_CONFIG_REGISTRY`（避免沙箱注入的镜像环境变量覆盖 `web/.npmrc`），**未改动仓库内任何 `.npmrc` 或配置文件**。
- 关于第 3 项（`std::env::remove_var("PGOPTIONS")`）：按派工要求，本节如实记录源码事实、运行时先后顺序、是否在 `unsafe` 块、风险判断及 `sqlx` `options(None)` 源码与实测结论，**只记录与给出风险评级，不代替实现方作设计决定**。

## 3. 候选口径、父链与依赖/配置零漂移核对（项 2）

### 3.1 提交链与 diff 规模（实测吻合）

命令：`git log --format='%H %P %s' b1b5332..c61f176... | tac`、`git diff --shortstat`、`git diff --name-status`

实测父链逐级严格相等（无改写、无 merge）：

```
b1b5332fd1a1416422b0cbbe33902e2522791dff  (main 基线)
 → 0b3948f7b14079c6217817299c784b83a9720bc4
 → f2772fb5483bc13b17537137150b69dd25ae80ca
 → 4485977c8440a207c20de0e67fbdaa2bda9631ba
 → ba8a382e8b8757216d5fc1e569d58367b17509c7
 → efa3b855c06f98341fc968d73bbb9566cd10cce1
 → e851ffbd800110d38728ab63d9bbdc2575b4013a
 → c61f17610f9c0346ba7f128906386ea85b113121
```

- 累计 `git diff --shortstat b1b5332..c61f17610f9c0346ba7f128906386ea85b113121` 实测输出：
  `12 files changed, 1871 insertions(+), 126 deletions(-)` —— 与给定 **12 files / +1871 / −126** 完全一致。
- 增量 `git diff --shortstat e851ffb..c61f17610f9c0346ba7f128906386ea85b113121` 实测输出：
  `9 files changed, 474 insertions(+), 34 deletions(-)` —— 与给定 **9 files / +474 / −34** 完全一致。
- 累计 12 文件：`README.md`、`app/mall/src/cli.rs`、`app/mall/src/migrate.rs`、`app/mall/src/verify.rs`、`app/mall/tests/migrate.rs`、`app/mall/tests/verify.rs`、`db/migrations/0002_app_role_memberships.sql`、`db/migrations/README.md`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py`、`docs/PROGRESS.md`、`ops/deploy/README.md`。
- 增量 9 文件：上述中除 `app/mall/src/cli.rs`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py` 外的 9 个文件（与 MANIFEST 列出的文件清单逐一相等）。`db/verify/expected_catalog.txt` 本轮增量未改动。

### 3.2 `git diff --exit-code` 逐路径实测退出码（项 2 要求报真实 rc）

在 `/tmp/sec02-i1-02-v5/repo` 执行 `git diff --exit-code <rev> -- <path> >/dev/null`，直接读取 `$?`（未经过管道）：

| 路径 | 累计 `b1b5332..c61f176` rc | 增量 `e851ffb..c61f176` rc |
|---|---:|---:|
| `Cargo.toml` | 0 | 0 |
| `Cargo.lock` | 0 | 0 |
| `package.json` | 0 | 0 |
| `pnpm-lock.yaml` | 0 | 0 |
| `web/.npmrc` | 0 | 0 |
| `.github/workflows/ci.yml` | 0 | 0 |
| `ops/ci` | 0 | 0 |

补充检查：
- `git diff --name-only b1b5332..c61f176... | grep -E '(Cargo\.(toml|lock)|package\.json|pnpm-lock\.yaml|\.npmrc|build\.rs|\.github/workflows|ops/ci)'` → `grep rc=1`（无匹配文件，即整个 diff 中不存在任何 `Cargo.toml`、`Cargo.lock`、`build.rs`、前端锁文件/清单或 CI 配置改动）。
- `app/mall/build.rs`（I0-03 既有构建脚本，用于嵌入 `web/dist`）：累计 `git diff --exit-code` rc=`0`，增量 `git diff --exit-code` rc=`0` —— 本轮及累计均未改动。

### 3.3 `migrate.rs` / `verify.rs` 是否引入新第三方依赖、unsafe FFI 或构建脚本

逐项阅读 `git diff e851ffb..c61f176 -- app/mall/src/migrate.rs app/mall/src/verify.rs` 并对增量全部新增行扫描：

- 代码改动内容仅限：
  1. `INSERT_VERSION_SQL` 中 `applied_by` 列由 `current_user` 改为 `session_user`（`migrate.rs:58`）。
  2. `MigrateError` / `VerifyError` 各新增 `SessionIdentity { session_user, current_user, role }` 变体及 `Display`；`VerifyError::SessionIdentity` 归入配置/拒绝类退出码 `2`（`verify.rs:117`），`migrate` 的 `MigrateError` 对应非零退出码 `1`（实测见 §8）。
  3. 两处 `connect()` 中在 `PgConnectOptions::new()` 前调用 `std::env::remove_var("PGOPTIONS")` 并链式 `.socket(&settings.socket_dir).port(settings.port)` 等既有参数设置，建连成功后调用 `ensure_session_identity(&mut connection).await?`（执行只读查询 `SELECT session_user::text, current_user::text, pg_catalog.current_setting('role')` 并用纯函数 `session_identity_ok` 判定）。
  4. 新增 `#[cfg(test)] mod session_identity_tests` 单元测试。
- **第三方依赖**：两个文件均未新增任何 `use` 外部 crate（仅复用文件头部已有的 `sqlx`、`tokio`）；所有 `Cargo.toml` 与 `Cargo.lock` 零改动 → **未引入任何新的第三方依赖**（`cargo fetch --locked` 与 `cargo test --workspace --locked` 亦全程未改变 `Cargo.lock`）。
- **unsafe FFI**：对增量所有 `+` 行执行 `grep -E 'unsafe|extern|libc|#\[link|build-dependencies|build\s*=|Cargo\.toml|Cargo\.lock'`，除 `docs/PROGRESS.md` 中一句说明文字提到 `` `Cargo.toml` / `Cargo.lock` `` 外 **0 命中**；代码改动中 `unsafe` 关键字、`extern "C"`、`#[link]`、`libc` 调用均为 **0** → **未引入 unsafe FFI**。`migrate.rs` 和 `verify.rs` 里的 SQL 都是参数化/固定静态查询，无动态 SQL 拼接注入面。
- **构建脚本**：增量与累计文件清单中均无 `build.rs`，`build-dependencies` 与 `Cargo.toml` 的 `build` 配置零改动 → **未引入新构建脚本，既有 `build.rs` 未改动**。
- `verify.rs` 的目录比对逻辑（表/列/约束/策略计数、成员关系多重集、ACL 比对等）从 diff 确认**未改动**，本轮仅改连接构造、错误枚举与身份校验函数。

**项 2 结论：PASS。**

## 4. 项 1：上轮唯一阻断点（L-R3-2 跟踪缺失）复验 — PASS（阻断解除）

### 4.1 `ops/deploy/README.md` §7 实测内容

`git diff e851ffb..c61f176 -- ops/deploy/README.md` 显示 §7 首句由“必须解决以下四项（Security-01 实测）”改为：

> 口令注入脚本移入后续部署任务；承接时**必须**解决以下五项（Security-01 实测四项 + Security-02 L-R3-2）：

正文编号实测为连续的 **1～5 共五项**：

1. **日志与统计视图泄露**：`log_statement='ddl'`、`log_min_duration_statement=0` 与 `pg_stat_statements` 三处记录口令（Security-01 项）。
2. **退出码被吞**：脚本末尾 `unset` 吞掉 `psql` 退出码（Security-01 项）。
3. **`standard_conforming_strings` 反斜杠**：反斜杠吞引号明文回显与静默口令损坏（Security-01 项）。
4. **预检权限表达式非法**：`pg_has_role('mall_app', 'ADMIN')` 非法，并补充“`WITH ... OPTION` 组合形式（如 `'MEMBER WITH ADMIN OPTION'`）实测可用，**只有裸 `'ADMIN'` 非法**”；`SET log_min_error_statement` 为超管专属 GUC（Security-01 项；其中新补充的 `'MEMBER WITH ADMIN OPTION'` 可用性已由本人在真库实测确认，见 §8）。
5. **`read -r -s` 在 `set -e` 下静默失败**（`Security-02 L-R3-2`）：密钥命令输出无尾换行时 `read` 返回 1，脚本在 `set -e` 下提前退出——口令未发送（零泄露），但注入会被静默跳过且不留失败信号。

对照派工核查点：
- 是否补入 L-R3-2（`read -r -s` 在 `set -e` 下遇密钥命令输出无尾换行返回 1、脚本静默失败而口令未注入）：**已补入**，作为第 5 项，完整保留“无尾换行 → `read` 返回 1 → `set -e` 提前退出 → 口令未发送”的机制链。
- 来源是否分别标注：**是**。首句明确标注 `Security-01 实测四项 + Security-02 L-R3-2`，第 5 项标题内再次单独标注 `（Security-02 L-R3-2）`；第 1–4 项在首句归入 Security-01 四项。
- 正文计数是否改为五项：**是**，正文写“以下五项”且实际编号恰为 5 项。

### 4.2 `docs/PROGRESS.md` 复述同步核对

`docs/PROGRESS.md` 修订三“部署文档（Hope 决定）”段已同步改为：

> …并明确记录口令注入脚本移入后续部署任务，承接时必须解决五项（Security-01 实测四项：`log_statement='ddl'` / `log_min_duration_statement=0` / `pg_stat_statements` 口令泄露、脚本末尾 `unset` 吞掉 `psql` 退出码、`standard_conforming_strings=off` 反斜杠导致明文回显与静默口令损坏、预检权限表达式 `pg_has_role(...,'ADMIN')` 非法且 `SET log_min_error_statement` 为超管专属 GUC；加 Security-02 L-R3-2：`read -r -s` 在 `set -e` 下遇密钥命令输出无尾换行会返回 1、脚本提前退出而静默失败）。

- `docs/PROGRESS.md` 计数同为**五项**，来源同样拆分为 `Security-01 实测四项` + `Security-02 L-R3-2`，内容与本文件 §7 一致。
- 另外本轮 `PROGRESS.md` 修订二历史段已补注“**该方案已于修订三作废并删除（脚本代码块全部移除），仅作留痕。**”；根 `README.md` 与 `db/migrations/README.md` 的交叉引用也已改为指向 `ops/deploy/README.md` §3（权限前提）、§6（重放口径与绝对路径）和 §7（后续口令注入前置条件），删除对旧口令注入脚本示例的表述（Security-01 上轮提到的交叉引用问题在文本上也已同步收敛，正式安全结论仍归 Security-01 本人复核）。
- 全仓文档已无残留把口令注入写成当前阶段可直接执行脚本的表述（口令注入统一归“后续部署任务”）。

### 4.3 对 L-R3-2 机理与本轮措辞的独立 bash 实测

实测命令（无尾换行 vs 有尾换行对照，脚本外捕获真实退出码）：

- `bash -c 'set -euo pipefail; read -r -s MALL_APP_PASSWORD < <(cat pw_nonl.txt); echo ...'` → **`bash_set_e_read_nonl_rc=1`**，未执行到 `read` 之后的语句（stdout 为空），口令未发出。
- `bash -c 'set -euo pipefail; read -r -s MALL_APP_PASSWORD < <(printf "pw-with-newline\n"); echo ...'` → **`bash_set_e_read_nl_rc=0`**，输出 `REACHED_AFTER_READ len=15`。

微措辞提示（记为低危跟踪项 L5-02，不阻断）：§7 第 5 项末尾写“不留失败信号”。实测 `set -e` 下脚本进程退出码确实为 `1`（非零退出码本身会传给调用方），“静默”准确指 **stderr 没有任何报错文本**（`stdout` 亦为空、口令未注入），而不是返回 `rc=0`。核心机理与风险记录无误，仅建议后续文档顺手把“不留失败信号”微调为“stderr 无报错提示（进程退出码 rc=1）”以免运维只凭终端是否有报错判断。

**项 1 结论：上轮本人唯一阻断点已完整解除，PASS。**

## 5. 项 3：`std::env::remove_var("PGOPTIONS")` 实现侧事实与 sqlx `options(None)` 核查

> 按要求：如实记录事实并给出本人独立风险判断，**不代替实现方作设计决定**。

### 5.1 调用点、运行时先后顺序与 `unsafe` 归属（源码 + 依赖源码核实）

1. **调用点位置**（全 `app/` grep `remove_var` 仅 2 处）：
   - `app/mall/src/migrate.rs:415`：位于 `async fn connect(settings: &Settings, application_name: &str)` 函数体第一句，`let mut options = PgConnectOptions::new()`（第 416 行）之前。
   - `app/mall/src/verify.rs:434`：位于 `async fn connect(settings: &Settings)` 函数体第一句，`let mut options = PgConnectOptions::new()` 之前。
   - 两处都是裸语句 `std::env::remove_var("PGOPTIONS");`，随后构造 `PgConnectOptions` 并用 `.socket(&settings.socket_dir)`（`fetch_socket` 优先使用 `self.socket`）建立**单个** `PgConnection::connect_with(&options)`（非 `PgPool` 连接池），建连后立即跑 `ensure_session_identity`。
   - 全 `app/mall/src` grep `PgConnectOptions`：只有 `migrate.rs:416` 与 `verify.rs:435` 两处构造连接参数；`mall serve` 路径（`cli.rs` 的 `Command::Serve` → `bootstrap::run()`）当前不构造 `PgConnectOptions`（MANIFEST/PROGRESS 此点与源码一致）。

2. **调用发生在异步运行时起线程之前还是之后？——在之后**（严格发生在运行时 `build()` 派生 worker 线程完成之后、`block_on` 执行体内）：
   - 调用链：`app/mall/src/main.rs:12-14`：
     ```rust
     #[tokio::main]
     async fn main() {
         let exit_code = cli::run(std::env::args().skip(1)).await;
     ```
     → `app/mall/src/cli.rs:123` `crate::migrate::run(mode).await` / `:130` `crate::verify::run().await` → `migrate::run` / `verify::run` 内部顺序 `.await` 调用 `connect(...)`。
   - 宏属性：`main.rs:12` 为无参数 `#[tokio::main]`。`Cargo.toml` 启用了 tokio `rt-multi-thread` 和 `macros` feature。查 `tokio-macros-2.7.2/src/entry.rs`：
     - 第 91–94 行：非 `test` 的默认 `default_flavor` 为 `RuntimeFlavor::Threaded`（即 `multi_thread`）。
     - 第 474–475 行与 515–519 行：展开为 `tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("Failed building the Runtime").block_on(body)`。
   - 查 `Cargo.lock` 锁定的 `tokio-1.55.0/src/runtime/builder.rs:2401-2405`（多线程 `build` 分支）：
     ```rust
     // Spawn the thread pool workers
     let _enter = handle.enter();
     launch.launch()?;

     Ok(runtime)
     ```
     即 **worker 线程池是在 `build()` 内部派生并启动的**，然后 `.build()` 才返回 `Ok(runtime)`，随后才进入 `.block_on(body)` 开始轮询 `main` 的 future。
   - 因此：`std::env::remove_var("PGOPTIONS")` 执行时，多线程 tokio 运行时早已创建、worker 线程已经启动并在并发运行；它运行在 `block_on` 的根 future 中（按 `tokio` 的 `MultiThread::block_on` 语义根 future 在调用线程即主线程执行，但 worker 线程池已存活）。**不在运行时启动前的同步 `main` prelude 中。**

3. **是否落在 `unsafe` 块内？——不在 `unsafe` 块内**：
   - 源码为无包装的直接调用 `std::env::remove_var("PGOPTIONS");`，`grep -rn 'unsafe' app/` 在 `app/mall/src` 中 **0 命中**。
   - 原因：工作区根 `Cargo.toml:7` 为 `edition = "2021"`（`rust-version = "1.85.1"`，`app/mall` 使用 `edition.workspace = true`）。在 Rust 1.85.1 下，`std::env::remove_var` 的 `unsafe fn` 标记按 Edition 门控（Edition 2024 起为 `unsafe fn`），在 Edition 2021 中仍是安全函数签名，因此裸写可以编译通过且 `clippy -D warnings` rc=0。
   - 注意：**edition 只改变编译期签名检查，不改变底层 libc `unsetenv` 的进程全局副作用与并发语义。**

### 5.2 本人独立风险判断（低危 / 潜在工程与契约风险，非已证实可利用的高危漏洞）

- **Rust 标准库为何将其在 Edition 2024 标为 `unsafe`**：在存在多个线程的进程中无同步地修改环境变量，若其它线程同时通过 libc `getenv` 或直接遍历 `environ` 读取环境，会造成未同步的内存访问竞争（POSIX `getenv`/`setenv`/`unsetenv` 不为并发调用者提供跨调用同步保证；尤其 `setenv` 重分配 `environ` 数组时可造成并发读悬垂指针）。Edition 2021 去掉了 `unsafe` 包裹要求，只是不再在编译期强制提醒，底层风险模型并不因此改变。
- **本候选实际暴露面（结合代码与运行结构评估）**：
  - `mall migrate` / `mall verify` 是一次性短生命周期 CLI 进程，未来函数体内各步严格串行 `.await`：`settings_from_env()`（集中读取 `PGHOST`/`PGPORT`/`PGUSER`/`PGDATABASE` 等环境变量）发生在首次 `connect()` **之前**，`connect()` 每次顺序执行（非并发连接池）。
  - 已 grep `app/mall/src` 全部环境变量读取点（`main.rs:14` args、`migrate.rs:345`、`verify.rs:374` 的 `settings_from_env`、`config.rs:113` 配置读取），`migrate`/`verify` 代码路径自身**没有任何并发后台任务在 `remove_var` 同时调用 `std::env::var`**。第二次及以后进入 `connect()` 时 `PGOPTIONS` 已被移除（libc 对不存在的名字执行 `unsetenv` 只做查找匹配、不改 `environ` 数组项）。
  - 但是，多线程 tokio worker 线程在 `remove_var` 执行时客观存在且并发运行（其中可能有运行时内部或依赖库触发的读环境行为），且 `remove_var` 是**进程级全局副作用**；若今后把相同写法照搬到常驻并发服务、或未来在其它线程并发读取环境、或将 edition 升到 2024，风险性质会改变（并发环境读写 UB 风险或 E0133 编译错误）。
  - **纵深缓解已实测存在且不依赖 `remove_var` 单独生效**：SQL 侧 `0002` 强制 `current_user = session_user` 且 `role` GUC 为 `none` 或 `session_user`，应用侧建连后立即执行 `ensure_session_identity`；即便假设环境变量在构造连接参数前未被清干净，攻击者想通过 `PGOPTIONS='-c role=…'` 静默切换身份也会被拒绝。本人在 §8 的隔离真库对照实验已证实 `PGOPTIONS` 实际被清除且会话身份校验独立有效。
- **综合风险评级**：**低危（L5-01，多线程运行时已起线程后的进程环境变量改写，工程健壮性 / 潜在安全契约问题）**。当前一次性 CLI 路径下未发现可被利用的内存安全后果或权限绕过（非高危/严重）。按派工要求，本人只记录事实与风险判断，是否改为在 runtime 构建前的同步 prelude 清理、隔离子进程环境，或在保留纵深校验前提下明确接受该残余风险，交由实现方（DBA-01）与 Hope/架构/Security-01 决定。

### 5.3 sqlx 0.8.6 `PgConnectOptions::options(None)` 能否清空该字段？

结论先行：**不能清空。** 裸写 `.options(None)` 甚至无法通过编译；即便显式标注 `None::<(String, String)>` 让它编译通过，它也只是空迭代 0 次，原有 `PGOPTIONS` 字符串原样保留。作者在注释与文档中“`.options()` 只能追加、不能清空”的核心判断**属实**。

源码证据（`sqlx` 0.8.6 把 Postgres 实现拆在 `sqlx-postgres-0.8.6` crate，路径前缀省略为 crate 内 `src/`）：

1. `options` 字段是 crate 私有（`src/options/mod.rs:32`）：
   ```rust
   pub(crate) options: Option<String>,
   ```
   `mall` 作为外部 crate **不能直接写 `options.options = None`**。
2. `PgConnectOptions::new()`（`src/options/mod.rs:47-49`）调用 `new_without_pgpass()`，后者在 **`src/options/mod.rs:92`** 写入：
   ```rust
   options: var("PGOPTIONS").ok(),
   ```
   因此 `PgConnectOptions::new()` 确实会把环境变量 `PGOPTIONS` 原样读进 `self.options`。建连时 `src/connection/establish.rs:44-45` 把 `Some(ref options)` 作为启动包 `("options", options)` 参数发给 PostgreSQL 服务端（这正是 `PGOPTIONS` 能触发启动 `-c role=…` 的原因）。
3. `pub fn options` 的真实签名与实现（`src/options/mod.rs:426-442`）：
   ```rust
   pub fn options<K, V, I>(mut self, options: I) -> Self
   where
       K: Display,
       V: Display,
       I: IntoIterator<Item = (K, V)>,
   {
       // Do this in here so `options_str` is only set if we have an option to insert
       let options_str = self.options.get_or_insert_with(String::new);
       for (k, v) in options {
           if !options_str.is_empty() {
               options_str.push(' ');
           }
           write!(options_str, "-c {k}={v}").expect("failed to write an option to the string");
       }
       self
   }
   ```
   - 参数是 `IntoIterator<Item = (K, V)>`，不是 `Option<String>` 覆盖值；函数体只 `get_or_insert_with` 后循环追加，**从不给 `self.options` 赋 `None` 或覆盖原字符串**。
   - 该类型全部公开方法中，与 `options` 相关的只有 `options(...)`（追加）和 `get_options(&self) -> Option<&str>`（只读 getter，`src/options/mod.rs:569`），没有任何公开接口把 `options` 设回 `None`。即便走 URL 字符串解析（`src/options/parse.rs:91-98`），遇到查询参数 `options=...` 时也是 `options.push(' '); options.push_str(&value);` **往 `PGOPTIONS` 后面追加**，而不是覆盖清空。
4. 本人用 `rustc 1.85.1` 编写与该泛型签名逐字相同的函数做编译与运行实测（非静态推测）：
   - 裸传 `None`（`append_only(&mut opt, None)`）：**编译失败，rustc 退出码 `1`**，报错 `error[E0283]: type annotations needed`，说明 `cannot infer type of the type parameter ... Option ... K/V: Display`。因为 `K` 和 `V` 只有 `Display` 约束，编译器无法为裸 `None` 选定 `(K, V)` 的具体类型。
   - 显式标注 `None::<(String, String)>`：**编译退出码 `0`**，运行退出码 `0`（代码逻辑与 `options/mod.rs:432-441` 逐行一致），实测输出：
     ```
     explicit None::<(String,String)> on Some: Some("-c role=lowpriv")
     explicit None::<(String,String)> on None: Some("")
     ```
     即：原来有 `PGOPTIONS` 时内容一字不差地保留（`Some("-c role=lowpriv")`），完全没清空；原来为 `None` 时反被 `get_or_insert_with` 变成 `Some("")`。

**项 3 结论：已按要求如实记录（`remove_var` 在运行时多线程起线程之后执行、不在 `unsafe` 块内、独立风险评级为低危 L5-01；`options(None)` 不能清空字段，作者“只能追加不能清空”判断属实）。该低危事实不作为本人本轮 BLOCKED 项，跟踪去向交实现方与 Hope 决定。**

## 6. 项 4：产物、补丁、bundle、远端与 CI 核对 — PASS

### 6.1 `MANIFEST.txt` 与 8 个产物字节数 / SHA256 / 文件属性

目录：`/home/trae/b2b/patches/i1-02-roles/`。实测目录属主 `trae`、权限 `0700`、`islink=False`；`MANIFEST.txt` 为普通文件、权限 `0600`、`islink=False`，自身大小 **`9030` 字节**（与派工给定一致）。

逐项读取字节并计算 SHA256 与解析 MANIFEST 的 8 组（`字节数` / `SHA256`）条目比对，结果 **8/8 完全一致**，且每个文件均为普通文件（`stat.S_ISREG` 真）、非符号链接、权限 `0600`；目录中除 `MANIFEST.txt` 外**没有任何清单外文件**，也没有清单内缺失文件：

| # | 文件名 | 字节数（实测 = MANIFEST） | 实测 SHA256（与 MANIFEST 完全一致） |
|---:|---|---:|---|
| 1 | `0001-feat-i1-02-add-migration-0002-for-app-role-membershi.patch` | 72079 | `fdccb052343484c92ca36352f3bd297d5ee92ad04cce15df481dc5da12f642f3` |
| 2 | `0002-fix-i1-02-make-migration-0002-fail-closed-for-pre-ex.patch` | 44027 | `9b5098b63f387d0bc42894c27ab1f2a1077b0350caf0b51d94b474fe89616466` |
| 3 | `0003-feat-update-workspace.patch` | 8658 | `01276f9bf14424e2cc0713b1f276c30288d08a452063dff8221e251deffc0dc0` |
| 4 | `0004-fix-i1-02-reject-every-holder-of-mall_app-and-harden.patch` | 24741 | `e095e2fe03e212efb3858f15a5bf0703429c85273289b3aa322bb2d2e28c07cc` |
| 5 | `0005-feat-update-workspace.patch` | 11915 | `80280976d81e17ea7459bcabd5a119d29b5110cef81a41719036630b62f51655` |
| 6 | `0006-docs-i1-02-drop-executable-deploy-snippets-and-align.patch` | 21749 | `d38ab8dc1ebfbdd6e4c2081bd5d438fab9391dc23fc4eb8c822e6f48966cf503` |
| 7 | `0007-fix-i1-02-bind-executor-identity-to-session_user-and.patch` | 42975 | `695f18ca5940fa114353356d61abbb79464bffc7c33118882eb6f97c3649e9ad` |
| 8 | `i1-02-roles-full.bundle` | 5916598 | `19a21b1ef0dc1832b0705aa3f38e9c3260b90224ec4dd619ab84268740ba77a7` |

以上均为本轮实算值（未复用任何旧轮 SHA256）。

### 6.2 七补丁重建树、`git am` 与 bundle 核验

- 干净克隆 `/tmp/sec02-i1-02-v5/patch-tree-check` 从 `b1b5332fd1a1416422b0cbbe33902e2522791dff` 建分支，对 `0001`–`0007` 依次执行 `git apply --check` 与 `git apply --index`：
  - 7 个补丁 `check_rc` 全部为 `0`，`apply_index_rc` 全部为 `0`。
  - 应用后 `git write-tree` = **`a8693dab3ee3182e4c71218254b4f93d18a4303b`**
  - `git rev-parse c61f17610f9c0346ba7f128906386ea85b113121^{tree}` = **`a8693dab3ee3182e4c71218254b4f93d18a4303b`**
  - 给定 tree = **`a8693dab3ee3182e4c71218254b4f93d18a4303b`**，三者完全相等。
- 另一个干净克隆 `/tmp/sec02-i1-02-v5/am-check`（`b1b5332` 起）执行 `git am 0001…0007`：
  - `git_am_rc=0`；`git rev-parse HEAD^{tree}` = `a8693dab3ee3182e4c71218254b4f93d18a4303b`；`git diff --exit-code c61f176... HEAD` rc=`0`。
  - 说明：`git am` 重放出的提交 SHA（`a460e122...`）因本地 committer 名/邮箱/时间元数据与原作者提交不同而不同，属预期；**tree 与内容 diff 与 `c61f176` 完全一致**，且 7 个补丁内嵌的原提交父链关系已在 `0001`–`0007` 顺序 `apply` 后精确得到候选 tree。
- `i1-02-roles-full.bundle`：
  - `git bundle verify` → **rc=0**，输出“这个归档包记录一个完整历史”“哈希算法：sha1”，内含引用 `c61f17610f9c0346ba7f128906386ea85b113121 refs/heads/feat/i1-02-roles`。
  - `git bundle list-heads` → **rc=0**，仅一行 `c61f17610f9c0346ba7f128906386ea85b113121 refs/heads/feat/i1-02-roles`。
  - 直接从 bundle 克隆到全新目录 `bundle-clone` → **rc=0**，`HEAD = c61f17610f9c0346ba7f128906386ea85b113121`，`HEAD^{tree} = a8693dab3ee3182e4c71218254b4f93d18a4303b`。

### 6.3 远端 ref 实测（`git ls-remote` 只读）

执行 `git ls-remote origin refs/heads/feat/i1-02-roles refs/heads/main`（在本轮开始与收尾各执行一次，结果一致）：

```
c61f17610f9c0346ba7f128906386ea85b113121	refs/heads/feat/i1-02-roles
b1b5332fd1a1416422b0cbbe33902e2522791dff	refs/heads/main
```

远端 `refs/heads/feat/i1-02-roles` **精确等于** `c61f17610f9c0346ba7f128906386ea85b113121`。
（事实留痕：`MANIFEST.txt` 第 66–67 行“推送状态”写“本轮按 Hope 指示不推送、未改远端”，这是 MANIFEST 生成时点作者尚未执行推送的导出文本；而当前实测远端与 CI 均已对应 `c61f176`，与派工描述一致，不计代码缺陷，仅在此说明两者时序差异。）

### 6.4 CI run `52237722686` 公开页面只读核实

方法（本人惯用只读方式）：通过 HTTP GET 拉取 GitHub 公开 run 页与 4 个 job 页的 HTML（不调用需鉴权的写接口、不触发任何工作流）。REST API 在共享出口下易触发 403 限流，故直接核实公开 HTML 页面内容。

- Run 页 `https://github.com/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52237722686`：
  - HTTP 状态码：**200**
  - `<title>`：`fix(i1-02): bind executor identity to session_user and harden session… · hopezhongyuan/hope_rust_traeteam1224@c61f176 · GitHub`
  - 完整 SHA `c61f17610f9c0346ba7f128906386ea85b113121` 在页面中出现：`True`
  - 页面含成功状态图标 `octicon-check-circle-fill color-fg-success` **7 处**、`completed successfully` **7 处**。

4 个 job 页（URL 均为 `.../actions/runs/52237722686/job/<job_id>`）逐项下载解析：

| Job ID | HTTP | `<h2>` 作业名称（原文） | 含完整 SHA `c61f176…` | 绿色勾图标 `octicon-check-circle-fill color-fg-success` | `completed successfully` | 成功文本 `succeeded` | 页面引用的所有 `/actions/runs/<id>` |
|---|---:|---|---|---|---|---|---|
| `161539821381` | 200 | `基线与契约校验（baseline / 生成物漂移）` | 是 | 4 处 | 4 处 | 有 | 仅 `52237722686` |
| `161539821789` | 200 | `Rust（fmt / clippy / workspace test + 真库隔离集群）` | 是 | 4 处 | 4 处 | 有 | 仅 `52237722686` |
| `161539821865` | 200 | `前端（install / gen:check / typecheck / lint / test / build）` | 是 | 4 处 | 4 处 | 有 | 仅 `52237722686` |
| `161539821994` | 200 | `嵌入校验（web/dist 字节嵌入 mall 二进制）` | 是 | 4 处 | 4 处 | 有 | 仅 `52237722686` |

四个页面标题均为 `… @c61f176 · GitHub`，页面内关联的 run ID 集合经正则全集统计均为唯一 `['52237722686']`（不存在指向其他 run 的引用）。CI 绑定核实 **PASS**。

**项 4 结论：产物 8/8 + MANIFEST 9030 B、补丁树、bundle、远端 SHA、CI run 与四作业全部 PASS。**

## 7. 本地门禁与回归脚本实测（真实退出码）

在 `/tmp/sec02-i1-02-v5/repo`（候选 `c61f176...`）执行，均先 `. /tmp/hope-h27/env.sh` 并设 `CARGO_BUILD_JOBS=4`：

| 检查项 | 命令与条件 | 真实退出码 | 关键实测输出 |
|---|---|---:|---|
| 格式 | `cargo fmt --all --check` | **0** | 无 diff 输出 |
| Clippy | `cargo clippy --workspace --all-targets --locked -- -D warnings` | **0** | `Finished dev profile`（仅既有 build.rs 提示 `web/dist 未找到` 的 warning，非 clippy lint warning；web 构建后再次在 `web-check.sh` 内跑 clippy 亦通过） |
| 工作区测试（纯 Rust 模式） | `cargo test --workspace --locked` | **0** | `test result: ok.`：80 + 23 + 9 + 29 + 1 + 1 + 1 = **144 passed, 0 failed**（另 Doc-tests 3 组均为 `0 passed; 0 failed`） |
| Web + Rust 全门禁 | `unset NPM_CONFIG_REGISTRY` 后 `bash ops/ci/web-check.sh` | **0** | `Test Files 10 passed (10)`、`Tests 106 passed (106)`；内部 `cargo test --workspace --locked` 同样 **144 passed / 0 failed**（80/23/9/29/1/1/1）；`check-embedded: OK (11 web/dist files embedded in .../target/debug/mall)`；末行 `web-check: ALL GATES PASSED` |
| 基线完整性 | `bash ops/ci/check-baseline.sh` | **0** | `sha256sum` 全 OK、`check-baseline: OK (37 files)` |
| `check-embedded` 正例 | 在 `/tmp` 副本上运行 `bash ops/ci/check-embedded.sh <mall副本> <dist副本>` | **0** | `check-embedded: OK (11 web/dist files embedded...)` |
| `check-embedded` 负例 1 | 临时 `dist` 副本中放入一个未嵌入的新 JS 文件（不动仓库） | **1** | `check-embedded: missing embedded assets: assets/sec02-unembedded-test.js` |
| `check-embedded` 负例 2 | 临时 `dist` 副本中放入一个空文件（不动仓库） | **1** | `check-embedded: empty asset files are not accepted: assets/sec02-empty-test.txt` |
| `check-embedded` 负例 3 | 指向不存在的二进制路径 | **1** | `check-embedded: missing binary .../nonexistent-mall` |

测试计数核对：作者声称 `cargo test` 144 通过（mall 单元 80 + migrate 23 + skeleton 9 + verify 29 + 三个 crate 各 1）与本人实测逐项一致；Vitest `10 文件 / 106 用例`、`check-embedded 11 文件`、基线 `37 文件` 均一致。作者新增的三个集成测试 `migration_0002_rejects_role_switch_via_pgoptions`、`migration_0002_rejects_in_session_role_switch`、`verify_ignores_pgoptions_role_switch` 均在上述测试运行中真实执行并通过（非跳过）。

## 8. 隔离 PG 17.12 + 真实 `mall` 二进制独立抽查

### 8.1 方法与测试脚本自身修正的如实披露

- 使用编译出的真实二进制 `/tmp/sec02-i1-02-v5/repo/target/debug/mall`（以及迁移 SQL 原件），在本人自建的隔离 PG `17.12 (Debian 17.12-0+deb13u1)` 集群上测试（私有 socket、`-h ''`、合成角色、无真实口令）。
- **诚实披露本人测试脚本布置问题**：第一版手工脚本（`manual_checks.sh`）因本人布置不当产生了 3 项“失败”，经逐项核对报错文本确认**全部是测试脚本环境布置错误而非候选缺陷**：
  1. 直接 `psql -f` 不带事务跑 `0001`（`0001` 头注释明确说明已删除原 `BEGIN/COMMIT`、依赖迁移器包裹事务和 `SET LOCAL search_path`），导致 `WARNING: SET LOCAL can only be used in transaction blocks` 与后续 `function mall.actor(unknown) does not exist` 中断并留下半套 schema；后续正确走 `mall migrate`（由迁移器开事务）时该库已被判定为非空未注册库而拒绝（这是迁移器正确的保护行为）。
  2. 同一集群中提前创建了与基线无关的全局 helper 角色（`sec02_lp`、`sec02_other`），而 `mall verify` 比对的是**集群级**全部非系统角色（期望恰为 9 个），导致后续干净库上的 `mall verify` 也报 `unexpected role: sec02_lp` 等 `role count: expected 9, found 12`（同样证明 `verify` 对多余角色严格报 exit 3，但按本人测试设计属于环境串扰）。
  3. 首次调用 `mall_run` 时漏传 `migrate` 子命令，二进制按参数错误返回 `rc=2` 并打印 USAGE（符合预期行为）。
- 修正测试布置后，另建**全新干净的隔离集群**重跑全部对应场景（`manual_checks_v2.sh`，两个独立新集群 A、B 先后串行执行、各自用后停库），并在第三个全新集群（`sql_clean.sh`）单独验证 SQL 侧守卫（0001 先经真实 `mall migrate` 成功落地，`mall_migrate_0001_rc=0`）。以下只列这些**干净重测全部通过**的结果，不把 v1 脚本布置失败混计为通过数，也不将其计为候选缺陷。

### 8.2 干净批次实测结果（共 10 组断言全部通过：v2 批次 8/8 PASS，干净 SQL 批次 2/2 PASS）

**集群 A（`pg-v2-a`，全新干净集群，除 `mall` 迁移自身创建的角色外无其他全局角色；跑完相关检查后逐项清理）：**

1. **A1 正常迁移与 `applied_by`**：`mall migrate`（全量 `0001`+`0002`）真实二进制 rc=`0`；数据库查询 `mall_meta.schema_migrations` 得到 `0001_baseline_v1_3:trae`、`0002_app_role_memberships:trae`（`applied_by` 等于认证会话 `session_user`）。→ **PASS**
2. **A2 `mall verify` 清除 `PGOPTIONS` 对照实验**：
   - 干净库 `mall verify` 基线 → **rc=0**。
   - 设置 `PGOPTIONS='-c role=mall_app'` 运行 `mall verify` → **rc=0**。（若 `PGOPTIONS` 进入启动参数，服务端会把 `current_user` 切为 `mall_app ≠ session_user(trae)`，被 `ensure_session_identity` 拒绝而返回 `rc=2`；实测 `rc=0` 证明未切换。）
   - 设置 `PGOPTIONS='-c sec02_invalid_guc_xyz=1'` 运行 `mall verify` → **rc=0**；同一变量下对照 `psql -c "SELECT 1"` → **rc=2**，报错 `FATAL: unrecognized configuration parameter "sec02_invalid_guc_xyz"`。对照组证明服务端确实拒绝该 GUC，而 `mall` 的启动包根本没携带它。→ **PASS**
3. **A3 篡改检出不受 `PGOPTIONS` 角色切换影响**：`CREATE ROLE sec02_extra LOGIN NOSUPERUSER; GRANT mall_app TO sec02_extra WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`（注入第 8 条持有者行）后：
   - 无 `PGOPTIONS` 的 `mall verify` → **rc=3**。
   - `PGOPTIONS='-c role=sec02_extra'` 的 `mall verify` → **rc=3**，stderr 点名 `unexpected role membership: mall_app -> sec02_extra (grantor trae, admin_option=true, inherit_option=false, set_option=false)` 及 `role membership count: expected 7, found 8`。
   - `PGOPTIONS='-c role=mall_app'` 的 `mall verify` → **rc=3**，stderr 同样点名 `mall_app -> sec02_extra`（没有因切到 `mall_app` 身份漏检）。→ **PASS**
4. **A4 清理后恢复**：`REVOKE mall_app FROM sec02_extra; DROP ROLE sec02_extra;` 后 `mall verify` → **rc=0**（`sec02_extra` 已完全清理，无遗留全局角色）。→ **PASS**
5. **A5 §7 新写的 `pg_has_role` 字符串表述核对（PG 17.12 真库实测）**：
   - `SELECT pg_has_role('mall_app', 'ADMIN')`（此时 `mall_app` 确实存在）→ **rc=1**，`ERROR: unrecognized privilege type: "ADMIN"`（裸 `'ADMIN'` 非法，属实）。
   - 超级用户执行 `SELECT pg_has_role('mall_app', 'MEMBER WITH ADMIN OPTION')` → **rc=0**，结果 `t`。
   - 普通非持有者角色 `sec02_u`（`-U sec02_u` 真实连接）执行同一表达式 → **rc=0**，结果 `f`。
   - 故 §7 所写“`'MEMBER WITH ADMIN OPTION'` 组合形式实测可用、只有裸 `'ADMIN'` 非法”在 PG 17.12 上**实测属实**。→ **PASS**

集群 A 停止：`pg_ctl -m fast -w stop` rc=`0`，`pg_ctl status` rc=`3`。

**集群 B（`pg-v2-b`，另一个全新独立集群，`0001` 经真实 `mall migrate` 落地 rc=`0`）：**

6. **B0 权限边界实测**：真实非超管连接（`session_user = sec02_lp`）执行 `SET SESSION AUTHORIZATION sec02_other` → **rc=1**，`ERROR: permission denied to set session authorization "sec02_other"`（非超管不能借 SSA 切到非自身角色，PG 自身拦截）。
7. **B1 外部预建持有者 + `PGOPTIONS` 角色切换攻击链（对应 Security-01 上轮攻击场景）**：
   - 外部 `sec02_lp`（`LOGIN CREATEROLE NOSUPERUSER`）预建 `mall_app`（精确基线属性，`SET ROLE sec02_lp; CREATE ROLE mall_app …; RESET ROLE`），实测自动持有者行存在：`member=sec02_lp, grantor_oid=10(trae), admin=t, inherit=f, set=f`（另以 `sec02_lp` 真实登录直接 `CREATE ROLE` 交叉验证，holder 元组为 `sec02_lp:trae:truefalsefalse`，即 `grantor` 为初始超管 OID 10、`admin=true, inherit=false, set=false`）。
   - 记录六维快照（角色数、全部成员关系含 grantor/三选项、`schema_migrations` 含 `applied_by`、对象属主、表 ACL、策略）。
   - 以 `PGUSER=trae PGOPTIONS='-c role=sec02_lp' mall migrate` 发起攻击：→ **rc=1**，stderr `refusing to grant mall business roles to "mall_app": role sec02_lp holds membership in mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=f)`，`0002` 版本行数 = **0**，前后六维快照**完全相等**。
   - 同样环境不带 `PGOPTIONS` 再跑 `mall migrate` → **rc=1**，同样报错、六维快照**不变**。→ **PASS**
8. **B2 SQL 级 `SET SESSION AUTHORIZATION` + 0002（预存在外部 `mall_app`）**：`BEGIN; SET SESSION AUTHORIZATION sec02_lp; <0002 原文>; COMMIT;` 用 `psql -1 -v ON_ERROR_STOP=1` 执行 → **rc=3**，`session_user/current_user/role = sec02_lp/sec02_lp/none`，随后被 `refusing to adopt pre-existing role "mall_app": executor sec02_lp cannot read pg_catalog.pg_authid` 拒绝（`sec02_lp` 非超管且无 `pg_authid` 读权），六维快照前后**完全相等**。→ **PASS**
9. **B3 干净库 0002 在 SSA 切到低权角色下的回滚验证**：在已 `mall migrate` 成功落地 `0001`（`mall_admin` 等 7 角色齐全、`mall_app` 不存在）的干净库上执行 `BEGIN; SET SESSION AUTHORIZATION sec02_lp; <0002>; COMMIT;` → **rc=3**，执行到 `GRANT` 阶段报 `ERROR: permission denied to grant role "mall_admin"`，整事务回滚，`mall_app` 角色计数恢复为 **0**，六维快照前后**完全相等**。（集群 C `pg-sql-clean` 干净基线下独立重测结果完全相同：rc=3、`permission denied to grant role "mall_admin"`、`mall_app_count=0`、快照不变。）

**第三个全新集群 C（`pg-sql-clean`，`mall_migrate_0001_rc=0` 干净基线）单独验证 SQL `SET ROLE` 守卫（补充干净独立证据）：**

10. **S1 SQL 侧 `SET ROLE` 拒绝**：`BEGIN; SET ROLE sec02_lp; <0002>; COMMIT;`（以超管 `trae` 建立会话后 `SET ROLE`）→ **rc=3**，报错原文 `ERROR: refusing to run 0002: current_user (sec02_lp) differs from session_user (trae); role switching (SET ROLE / SET SESSION AUTHORIZATION / startup options -c role=…) is not allowed`；回滚后 `mall_app_count=0`，六维计数/成员关系/版本行快照 `snap_same=yes`（零副作用）。→ **PASS**

集群 B、集群 C 均执行 `pg_ctl -m fast -w stop`（`stop_rc=0`、`status_after_rc=3`），清理临时角色后退出；收尾顺序单独执行 `ps -eo comm | grep -x postgres | wc -l` 得到 **`0`**，`ps -eo comm` 中也无残留 `mall`、`cargo`、`rustc` 进程。

### 8.3 跨商户 / RLS 与 SQL 注入面说明（本人范围内核对）

- 本轮 `0002` SQL 改动仅在开头新增 `current_user <> session_user` 与 `current_setting('role')` 两个身份判断，以及把 `v_executor`、版本归属提示、成员关系 `grantor` 白名单中的 `current_user` 替换为 `session_user`。迁移文件仍是单事务 DO 块静态 SQL，无 `EXECUTE` 动态 SQL、无外部输入拼接、无口令字面量。
- `mall_app` 的 7 条业务角色成员关系仍为 `admin=false, inherit=false, set=true`，未扩大到 `mall_*` 以外的角色；跨商户 RLS 隔离本身由基线 `0001` 策略与应用侧会话 GUC 承担，不在本轮 SQL 变更面内。本轮对跨角色越权的直接增量攻击面（`PGOPTIONS` 角色切换、`SET ROLE`、预建持有者行）已做允许路径与拒绝路径实测，拒绝路径均非零退出且无副作用（快照零变化），允许路径 `rc=0` 且目录比对 `verify` 通过。

## 9. 剩余低危跟踪项（不阻断本轮 Security-02 范围 PASS）

| 编号 | 风险级别 | 事项与证据 | 建议责任方 / 跟踪去向 |
|---|---|---|---|
| L5-01 | 低（工程健壮性 / 潜在环境变量并发契约风险） | `std::env::remove_var("PGOPTIONS")`（`migrate.rs:415`、`verify.rs:434`）在 `#[tokio::main]` 多线程运行时 `build()` 派生 worker 线程**之后**的 `block_on` 体内执行，不在 `unsafe` 块内（仅因 `edition = "2021"` 编译期未标 `unsafe`）。当前一次性 CLI 串行流程未见可利用后果，且已有 SQL 与建连后 `session_identity_ok` 双重纵深校验；但进程全局改环境与存活 worker 线程并存属潜在契约风险，后续并发化或升 Edition 2024 会放大问题。 | DBA-01（实现方）+ Hope / Security-01 知悉决定后续是否调整（按派工本人不代替实现方决定） |
| L5-02 | 低（文档措辞精度） | `ops/deploy/README.md` §7 第 5 项写“不留失败信号”。本人实测 `set -e` 下脚本进程退出码为 `1`（非零退出码本身是失败信号），“静默”准确指 **stderr 无报错文本**、口令未发送。核心 L-R3-2 跟踪已闭环。 | DBA-01 后续文档维护时顺手改为“stderr 无报错提示（进程 rc=1）” |
| L5-03 | 低（已披露设计边界的持续提醒） | `SET SESSION AUTHORIZATION` 会把 `session_user`、`current_user` 一起改写且 `current_setting('role')` 变为 `none`（本人 PG 17.12 实测 `sec02_lp/sec02_lp/none`）。服务端 SQL 无法区分“超管会话内执行 SSA”与“以该角色真实登录”。作者已在 `docs/PROGRESS.md`“未验证项与风险”如实披露。实测非超管 SSA 到非自身角色被 PG 拒绝、SSA 到低权角色跑 0002 因权限检查 fail-closed 回滚且零副作用；SSA 到另一超管的权限收益不超出原超管已有权限。另：今后任何新增 `PgConnectOptions` 建连点（含未来 `mall serve` 若接库）必须复用同一身份判据（作者已在 PROGRESS 记为后续任务）。 | DBA-01 / 架构 / Security-01 在后续建连接入任务中强制复查 |
| L5-04 | 低（留痕说明，非代码缺陷） | `MANIFEST.txt`“推送状态”段保留导出时点文本“未推送、未改远端”，而当前实测远端 `refs/heads/feat/i1-02-roles` 已为 `c61f176...` 且 CI run `52237722686` 对应此 SHA。两者属导出与推送的时间差。另代码注释“`.options()` 只能追加、不能清空”结论正确，精确说是只迭代追加传入的 `(k,v)` 对（裸 `.options(None)` 因 `K/V` 类型无法推断而编译失败）。 | 仅记录说明，无需代码返工 |

## 10. 未执行 / 未验证项及原因

1. **真实预发/生产环境的口令注入、`pg_hba` 修改与真实密钥服务联调**：未执行。原因：规范与本人职责严禁触生产、严禁读取真实凭据；且本轮候选已删除全部可执行口令注入脚本，`ops/deploy/README.md` §7 明确口令注入脚本属**后续部署任务**（§7 五项前置条件正是为后续任务设立）。本轮仅核对文档前置条件清单完整性，并在隔离集群验证了 `pg_has_role` 权限字符串与 `read -r -s` 的 bash 行为。
2. **GitHub Actions 在沙箱内实际运行 runner**：未执行。沙箱无法也不允许自行触发远程 CI；本轮通过只读公开 HTML 页面（HTTP 200、完整 40 位 SHA、绿色成功图标、`completed successfully`、`succeeded`、job 页仅关联 run `52237722686`）独立核实远端 run `52237722686` 四作业对应 `c61f176` 且全绿。本地则在隔离环境真实运行了与门禁等价的 `web-check.sh`、`check-baseline.sh`、`cargo fmt`、`cargo clippy`、`cargo test --workspace --locked` 与 `check-embedded` 正负例。
3. **TCP / TLS 链路**：未启用也未测试。基线 `sqlx` 以 `default-features = false, features = ["postgres", "runtime-tokio", "tls-none"]` 编译，强制只走 Unix socket（`settings_from_env` 校验 `PGHOST` 必须以 `/` 开头）；本测试集群均以 `-h ''` 关闭 TCP。这是当前基线显式设计约束，不是本轮新增缺口。
4. **其他安全与质量岗位的签核（Security-01 应用安全复核、独立 QA 验收、独立 DBA 迁移/权限复核、DBA-02/运维）**：不属于本人职责，**本人未签、不代签、不预判其结果**。本人虽然在真库独立复现并确认了上轮攻击链在 `c61f176` 上 fail-closed（§8 B1），但 Security-01 身份判据高危项的正式关闭与回执必须由 Security-01 本人对 `c61f176` 独立出具。
5. **`mall serve` 生产/预发对外运行态压测与跨商户端到端压测**：本轮 `mall` 变更仅在 `migrate` 与 `verify` 两个一次性子命令的 `connect` 与身份守卫（`serve` 不构造 `PgConnectOptions`），非性能或业务接口变更，故未做负载/吞吐压测（按规范性能结论须附实测指标，本人未做就不给性能数字）。

## 11. 回退与残留检查

- 本轮全部数据库测试集群（`pg-manual`、v1 集群、v2 的 `pg-v2-a` 与 `pg-v2-b`、干净 SQL 集群 `pg-sql-clean`）均已停止，`pg_ctl status` 均为 `3`，最终全局 `postgres` 进程数为 **`0`**；无残留 `mall` 进程。
- 工作克隆 `/tmp/sec02-i1-02-v5/repo` 保持在本地分支 `refs/heads/sec02-verify-v5`，`HEAD = c61f17610f9c0346ba7f128906386ea85b113121`，`git status --porcelain` 为 `0` 行（候选文件零改动，回退即删除本沙箱临时目录即可，远端与基线从未被本人写入）。
- 本报告仅新增于 workspace 目录，未覆盖第 1～4 轮历史报告。

---

**签署**：Security-02（供应链、配置与修复复验，独立只读复验，非作者/非修复人）
**结论**：**PASS（仅限 Security-02 本人负责范围，含上轮本人唯一阻断点 L-R3-2 解除）**
**绑定候选 SHA**：`c61f17610f9c0346ba7f128906386ea85b113121`
**绑定 UTC**：`2026-12-28T06:31:44Z`
