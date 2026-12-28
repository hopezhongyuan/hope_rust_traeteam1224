# Security-02 独立复验与签核报告（第六轮）— I1-02

## 1. 签核结论与绑定信息

- **结论：PASS（仅 Security-02 本人负责范围：供应链、配置与修复复验，含本人上轮低危项 L5-01 的修复闭环复验、依赖与配置零漂移、全仓环境变量改写/unsafe/FFI/构建脚本核查、产物与远端及 CI 核对、本地门禁与隔离真库 `PGOPTIONS` 拒绝实测）**
- 旧回执声明：`c61f176` 及更早候选的本人回执**全部作废、不沿用**；本回执**只绑定**下列精确候选 SHA，不对任何其他 SHA 生效。
- 任务编号：I1-02（Q-01）迁移 `0002_app_role_memberships.sql` 与应用连接角色 `mall_app`（第六轮候选）
- 签核岗位：Security-02（专职供应链、配置和修复复验）；作者/修复人 DBA-01 回避，本人全程**只读**复验、未参与实现或修复、不代签他人范围。
- 候选精确 SHA：`1101790955cad0674a5d701a6641509a8b2c89da`（短 `1101790`）
- 父提交：`c61f17610f9c0346ba7f128906386ea85b113121`（短 `c61f176`）
- 分支：`feat/i1-02-roles`；候选 tree：`52eded7091e498c9a83c968d9b490eae75782f18`
- 基线 `main`：`b1b5332fd1a1416422b0cbbe33902e2522791dff`
- CI run：`52272534907`（只读核实对应 `1101790955cad0674a5d701a6641509a8b2c89da`，四作业全部 success，见 §6.3）
- 验证起止（UTC，`date -u` 实测）：`2026-12-28T10:10:57Z` ～ `2026-12-28T10:22:11Z`；签核时间（UTC）：`2026-12-28T10:22:11Z`
- **本回执不构成合并、部署或发布授权**。按团队强制安全验收规则，本候选合入/发版仍须 Hope 另行取得 Security-01、独立 QA 对同一 SHA `1101790955cad0674a5d701a6641509a8b2c89da` 的独立通过回执，以及数据库权限/迁移/敏感数据所需的独立 DBA 签核；本人不代签上述任何一方。
- 关于第 5 项（`PGOPTIONS`「存在即拒绝」的操作性风险）：按要求**如实写明风险**。本人评估其属于 **fail-closed（安全方向）的低危运维/文档跟踪项**，不构成本轮 Security-02 供应链/配置/修复复验范围的高危或严重阻断（CI 未受影响且四作业已真跑全绿、无权限绕过、无副作用）；具体风险、替代参数能力边界与文档缺口见 §8，上线承接前须由运维/DBA 闭环。

## 2. 环境、边界与独立性声明

- **本沙箱环境变化如实说明**：本轮启动时 `/tmp` 为本实例新建（`/tmp/hope-h27/env.sh` 与第 5 轮 `/tmp` 克隆均不存在，`/tmp/hope-h27/` 内仅有环境自动投放的 `bootstrap.sh` / `preflight.sh` / `pg-test.sh` / `transfer.py`，权限 `0600`、属主 `trae`、目录权限 `0700`、非符号链接）。本人阅读核对脚本后按 H27 规范运行官方预检：
  - `bash /tmp/hope-h27/preflight.sh` → **退出码 `0`**，末行 **`H27_PASS`**（含离线 `cargo new` smoke、`fmt`、`clippy -D warnings`、`cargo test --lib` 与 `pg-test.sh` 低权限事务回滚、停库验证）。
  - `bootstrap.sh` 仅从 Debian 官方签名源 `https://deb.debian.org/debian trixie main`（`signed-by=/usr/share/keyrings/debian-archive-keyring.gpg`）`--download-only` 下载软件包并用 `dpkg-deb -x` 解压到 `/tmp/hope-h27/root`，**未使用 `sudo`、未改系统状态**（本轮全程未调用 `sudo`）。
- 工具链版本（`. /tmp/hope-h27/env.sh` 后实测；构建时另设 `CARGO_BUILD_JOBS=4`，构建机 5 核 / 9.8 GiB RAM）：
  - `rustc 1.85.1 (4eb161250 2025-03-15) (built from a source tarball)` / `cargo 1.85.1 (d73d2caf9 2024-12-31)`（与项目 `rust-toolchain.toml` 1.85.1 一致）
  - PostgreSQL `17.12 (Debian 17.12-0+deb13u1)`（服务端 `postgres --version` 实测）
  - 锁定依赖（`Cargo.lock` 与基线逐字节一致）：`sqlx` / `sqlx-core` / `sqlx-postgres` `0.8.6`、`tokio` `1.55.0`、`axum` `0.8.9`、`sha2` `0.10.9`
  - Node `v22.23.4`、pnpm `10.12.4`（与 `ci.yml` `NODE_VERSION` / `PNPM_VERSION` 一致）
- 隔离与只读合规：
  - 验证主克隆 `/tmp/sec02-i1-02-v6/repo` 在独立本地分支 `refs/heads/sec02-verify-v6`，`HEAD = 1101790955cad0674a5d701a6641509a8b2c89da`，收尾 `git status --porcelain` 为 `0` 行（`target/`、`web/node_modules`、`web/dist` 均为 `.gitignore` 忽略产物）。
  - 所有隔离真库均为本人自建临时集群（数据目录权限 `700`、私有 Unix socket 目录权限 `700`、`-h ''` 关闭 TCP、`listen_addresses` 实测为 `''`、`--auth-local=trust --auth-host=reject`、合成数据、不使用任何口令/真实凭据）。退出全部 `pg_ctl -m fast -w stop`（rc=0）、`pg_ctl status` 返回 `3`（未运行），最终 `ps -eo comm | grep -x postgres` 计数为 **`0`**。
  - 未修改候选源码/基线/锁文件、未 `git commit`、未 `git push`、未触发远程 CI、未改权限、未触生产/预发真实环境、未读取真实凭据。
  - 运行 `web-check.sh` 时仅在当前命令环境 `unset NPM_CONFIG_REGISTRY npm_config_registry`（避免沙箱注入镜像源环境变量覆盖 `web/.npmrc`），**未修改仓库内任何文件**；命令环境同时显式 `unset PGOPTIONS` 等外部 `PG*` 连接变量，保证测试环境干净。
  - workspace 仓库 `/workspace/hope_rust_traeteam1224-eo6cd0rq` 保持在本地分支 `refs/heads/trae/agent-d5280f400fe79619`（`HEAD = 6fc25d4eb9d53ba8454a0c15d08084efa5a1f9e7`），本报告仅作为新增交付文件写入，未覆盖第 1～5 轮历史报告。

## 3. 候选口径、父链与依赖/配置零漂移（项 1）

### 3.1 提交链、tree 与 diff 规模（全部实测吻合）

在 `/tmp/sec02-i1-02-v6/repo` 执行 `git checkout -b sec02-verify-v6 1101790955cad0674a5d701a6641509a8b2c89da`（rc=0，非 detached HEAD），实测：

- `HEAD` = `1101790955cad0674a5d701a6641509a8b2c89da`；父提交 `HEAD^` = `c61f17610f9c0346ba7f128906386ea85b113121`；`HEAD^{tree}` = `52eded7091e498c9a83c968d9b490eae75782f18` —— 与派工给定完全一致。
- `git log --format='%H %P %s' b1b5332..1101790 | tac` 逐级父链严格相等（无改写、无 rebase、无 merge）：

```
b1b5332fd1a1416422b0cbbe33902e2522791dff  (main 基线)
 → 0b3948f7b14079c6217817299c784b83a9720bc4
 → f2772fb5483bc13b17537137150b69dd25ae80ca
 → 4485977c8440a207c20de0e67fbdaa2bda9631ba
 → ba8a382e8b8757216d5fc1e569d58367b17509c7
 → efa3b855c06f98341fc968d73bbb9566cd10cce1
 → e851ffbd800110d38728ab63d9bbdc2575b4013a
 → c61f17610f9c0346ba7f128906386ea85b113121
 → 1101790955cad0674a5d701a6641509a8b2c89da
```

- 累计 `git diff --shortstat b1b5332..1101790...` 实测：`12 files changed, 2442 insertions(+), 126 deletions(-)` —— 与 **12 文件 / +2442 / −126** 完全一致。
- 增量 `git diff --shortstat c61f176.....1101790...` 实测：`7 files changed, 652 insertions(+), 81 deletions(-)` —— 与 **7 文件 / +652 / −81** 完全一致；逐文件 `--stat`（159 / 179 / 226 / 76 / 24 / 64 / 5）与 `MANIFEST.txt` 第 19–25 行逐项一致。
- 累计 12 文件：`README.md`、`app/mall/src/cli.rs`、`app/mall/src/migrate.rs`、`app/mall/src/verify.rs`、`app/mall/tests/migrate.rs`、`app/mall/tests/verify.rs`、`db/migrations/0002_app_role_memberships.sql`(A)、`db/migrations/README.md`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py`、`docs/PROGRESS.md`、`ops/deploy/README.md`(A)。
- 增量 7 文件：`app/mall/src/migrate.rs`、`app/mall/src/verify.rs`、`app/mall/tests/migrate.rs`、`app/mall/tests/verify.rs`、`db/migrations/0002_app_role_memberships.sql`、`docs/PROGRESS.md`、`ops/deploy/README.md`（与 MANIFEST 第 27 行文件清单完全一致）。

### 3.2 `git diff --exit-code` 逐路径实测退出码（真实 `$?`，未经管道）

在 `/tmp/sec02-i1-02-v6/repo` 执行 `git diff --exit-code <rev> -- <path> >/dev/null 2>&1` 后直接读取 `$?`：

| 派工指定路径 | 累计 `b1b5332..1101790` rc | 增量 `c61f176..1101790` rc | 补充说明（blob/存在性实测） |
|---|---:|---:|---|
| `Cargo.toml` | **0** | **0** | blob 两口径均 `92757473c320246145b9603cf84c7f0648afc4a4`，与 `b1b5332` 相同 |
| `Cargo.lock` | **0** | **0** | blob 两口径均 `d9d457d78f356a27238d463a46b9c237e1969e86`，与 `b1b5332` 相同 |
| `package.json` | **0** | **0** | **根目录不存在该文件**：`git cat-file -e <rev>:package.json` 在 `b1b5332`/`c61f176`/`1101790` 均返回 `128`，故 rc=0 为两侧同缺；真实前端清单位于 `web/package.json`（见下补测） |
| `pnpm-lock.yaml` | **0** | **0** | **根目录不存在该文件**：三提交 `git cat-file -e` 均返回 `128`，rc=0 为两侧同缺；真实锁文件为 `web/pnpm-lock.yaml`（见下补测） |
| `web/.npmrc` | **0** | **0** | blob `214c29d1395919ce175f26d140526368127981ba`（内容 `registry=https://registry.npmjs.org/`）与基线一致 |
| `.github/workflows/ci.yml` | **0** | **0** | blob `ea1e1a312e284c4a5d50d0100ab8f3632fd615de` 与基线一致 |
| `ops/ci` | **0** | **0** | 目录 tree `fcd1068c20d2fe44580862c5eb2dd21e93f163c4` 与基线一致 |
| `app/mall/build.rs` | **0** | **0** | blob `65186ddeb49b1050a7f1e6da3c897f51f4e7af3f` 与基线一致 |

针对根 `package.json` / `pnpm-lock.yaml` 实际位于 `web/` 的事实，本人**主动加测真实路径**（同样直接读 `$?`）：

| 补测真实路径 | 累计 `b1b5332..1101790` rc | 增量 `c61f176..1101790` rc | 基线与候选 blob SHA1 |
|---|---:|---:|---|
| `web/package.json` | **0** | **0** | 均为 `5e8d992df98ac1424bb0eef55d053a0ba75c3326` |
| `web/pnpm-lock.yaml` | **0** | **0** | 均为 `bf2d8c100489ea9d48add83171ce75fecf8a1a2f` |

补充扫描：
- 累计与增量 `git diff --name-only` 分别 `grep -E '(Cargo\.(toml|lock)|package\.json|pnpm-lock\.yaml|\.npmrc|build\.rs|\.github/workflows|ops/ci)'` → **`grep` rc 均为 `1`**（零匹配）。
- `app/mall/build_support.rs` blob `22a92f8dffd85c1143e21f6aea0f5931c08be0e2` 亦与基线相同。
- 全仓 tracked `build.rs` 清单（`git ls-files | grep -E '(^|/)build\.rs$'`）：**仅 `app/mall/build.rs` 一个**，本轮与累计均未改动；未新增任何构建脚本。

**项 1 结论：PASS（16/16 指定路径 `git diff --exit-code` rc=0，加测 `web/package.json` 与 `web/pnpm-lock.yaml` 4/4 rc=0，依赖与配置零漂移）。**

## 4. 项 2（L5-01 修复闭环）：全仓环境变量改写、`unsafe`/FFI 与构建脚本核查 — PASS（L5-01 关闭）

### 4.1 全仓 `remove_var` 与进程级环境变量改写核查（候选完整 tree `1101790`）

对完整候选提交执行 `git grep`（覆盖全部 tracked 文件，含源码、测试、脚本、文档）：

| 检索模式 | `git grep` rc | 命中行数 |
|---|---:|---:|
| `remove_var` | **1** | **0** |
| `set_var` | **1** | **0** |
| `std::env::remove` | **1** | **0** |
| `std::env::set` | **1** | **0** |
| `putenv` | **1** | **0** |
| `unsetenv` | **1** | **0** |

- 上轮 L5-01 的 `std::env::remove_var("PGOPTIONS")`（原 `migrate.rs:415`、`verify.rs:434`）**已彻底从代码中删除**，全仓连字符串 `remove_var` 都不存在（0 命中，不仅限于非注释代码）。
- 增量新增行中检索 `remove_var|set_var|putenv|unsetenv`：**0 命中**。
- 精确区分「**本进程级环境变量改写**」与「**子进程 envp 参数构造**」（后者不修改当前进程环境、无线程安全风险）：
  1. 测试代码 `app/mall/tests/migrate.rs:216,234` 与 `app/mall/tests/verify.rs:167` 调用的是 **`std::process::Command::env_remove("PGOPTIONS")`**：仅在 spawn 子进程前设置子进程 `envp` 以隔离测试环境，**不调用 libc `unsetenv`、不改父进程环境**。全 `app/` 无任何 `std::env::set_var` / `remove_var` 调用。
  2. 离线人工脚本 `db/verify/regenerate_expected_catalog.py:51-55` 的 `sql_psql_env()` 先 `env = os.environ.copy()`，在**副本字典**中设置 `env["PGOPTIONS"] = (options + " -c search_path=pg_catalog").strip()` 并传给 `subprocess.run(..., env=...)`：同样只作用于 `psql` 子进程，**未改写 `os.environ` 本身**（且该函数为既有代码，本轮增量未改此函数）。
- 因此**本进程环境变量改写（无论是否 `unsafe`）为 0**，`#[tokio::main]` 多线程运行时拉起 worker 后的环境变量数据竞争风险在机制上被消除。L5-01 本人判定**彻底关闭**。

### 4.2 「检测即拒绝」实现位置与顺序（源码核实 + 真库实测）

- `migrate.rs`：`run()` 第一行业务语句即 `reject_pgoptions()?`（`app/mall/src/migrate.rs:331`），位于 `settings_from_env()?`（第 332 行，读配置）、`load_migrations`（第 333 行，读磁盘 SQL）、`connect` 之前；`connect()` 开头（第 429 行）再做一次兜底 `reject_pgoptions()?`，随后才是 `PgConnectOptions::new()`（第 430 行）。
- `verify.rs`：`run()` 在 `reject_pgoptions()?`（第 381 行）后才进入 `settings_from_env()`（第 382 行）与 `connect()`（第 386 行）；`connect()` 开头（第 451 行）同样兜底复核一次。
- 判据函数 `reject_pgoptions()`（`migrate.rs:466-471`、`verify.rs:487-492`）为：

```rust
if std::env::var_os("PGOPTIONS").is_some() {
    return Err(MigrateError::PgOptionsRejected); // verify.rs 为 VerifyError::PgOptionsRejected
}
```

  `var_os` 对**空串**与非 UTF-8 字节同样返回 `Some`，覆盖所有「已设置」状态。
- 退出码映射（`migrate.rs:157-162`、`verify.rs:117-130` 与源码单测断言）：`MigrateError::PgOptionsRejected` → **rc=1**；`VerifyError::PgOptionsRejected` → **rc=2**（归入配置/拒绝类，与目录不一致 `rc=3` 区分）。
- `sqlx-postgres 0.8.6` 根因核对（本轮重新核对缓存源码 `/tmp/hope-h27/cargo/registry/src/index.crates.io-1949cf8c6b5b557f/sqlx-postgres-0.8.6/src/options/mod.rs:92`）：`Default::default()` 中确有 `options: var("PGOPTIONS").ok()`，`PgConnectOptions::new()` 会继承它——在 `PgConnectOptions::new()` **之前**拒绝即可保证带 `PGOPTIONS` 的进程根本不会构造含该启动参数的选项、更不会建连。
- 建连后纵深守卫：`ensure_session_identity`（`migrate.rs:488-527`、`verify.rs:509` 起）查询 `session_user, current_user, current_setting('role'), (SELECT usename FROM pg_catalog.pg_stat_activity WHERE pid = pg_backend_pid())`，由纯函数 `session_identity_ok` 要求 `current_user == session_user`、`role` 为 `none` 或等于 `session_user`、且 `pg_stat_activity.usename == session_user`（非 NULL）；0002 SQL 脚本开头（`db/migrations/0002_app_role_memberships.sql` `v_authenticated` 段）亦独立检查 `pg_stat_activity.usename` 等于 `session_user`，弥补 `SET SESSION AUTHORIZATION` 同时改写 `session_user`/`current_user` 的盲区（上轮 L5-03 代码侧判据缺口随之闭环）。全 `app/` 非测试代码构造 `PgConnectOptions` 处仍**仅** `migrate.rs:430` 与 `verify.rs:452` 两处，`mall serve` 不建库连接。

### 4.3 `unsafe`、FFI 与构建脚本核查

- 全候选 tree 检索 `unsafe`：仅 **3 行文字/注释**出现该单词——`app/mall/src/migrate.rs:465`、`app/mall/src/verify.rs:486`（均为 `///` doc 注释解释「多线程下改环境变量在 2024 edition 已标 `unsafe`，故不采用删除环境变量做法」）和 `docs/PROGRESS.md:361`（正文说明）。**代码中 `unsafe` 块 / `unsafe fn` / `unsafe impl` 数量为 0**。
- 全候选 `.rs` 文件检索 `extern\s+"`：**0 命中**（`git grep` rc=1）；检索 `libc::`、`#\[link`、`putenv`、`unsetenv`：**0 命中**。未引入任何 FFI。
- 增量 `+` 行中含 `unsafe` 的仅上述 2 行 doc 注释与 1 行 PROGRESS 文档文字，**无任何 `unsafe` 代码语句**。
- 第三方依赖：`Cargo.toml`、`Cargo.lock` 与基线 blob 完全一致，`migrate.rs`/`verify.rs` 未新增任何外部 crate `use`（`PgConnectOptions` 等均为文件头部既有导入）→ **零新增第三方依赖**；`cargo fetch --locked` rc=0，全程 `Cargo.lock` 未变。
- 构建脚本：未新增 `build.rs`（全仓仍只有既有 `app/mall/build.rs`），既有 `app/mall/build.rs` 与 `build_support.rs` 零改动，无 `build-dependencies` 改动。

**项 2 结论：PASS。L5-01 彻底消除并关闭。**

## 5. 产物逐字节核对、补丁树与 bundle 核验（项 3 上半）

### 5.1 目录清点与 10 个产物核对

目录 `/home/trae/b2b/patches/i1-02-roles/`：
- 目录权限 `0700`（属主 `trae`），内部**恰好 10 个普通文件**（8 个 `.patch` + `i1-02-roles-full.bundle` + `MANIFEST.txt`），权限均 `0644`、属主均 `trae`，**无符号链接、无多余或缺失文件**（程序断言 `disk_files == sorted(9个MANIFEST列出文件名 + ['MANIFEST.txt'])` 为 `True`，文件总数 `== 10` 为 `True`）。
- `MANIFEST.txt` 字节数实测 **`5031` B**，与给定 **5031 B** 完全一致。

逐文件字节数与 SHA256 实测（同时做了 Python `hashlib` 全文读取和 `sha256sum` 两次独立计算，结果一致）：

| # | 文件名 | 实测字节数 | MANIFEST 记录字节数 | 实测 SHA256（64 hex 全量） | 与 MANIFEST 比对 |
|---:|---|---:|---:|---|---|
| 1 | `0001-feat-i1-02-add-migration-0002-for-app-role-membershi.patch` | 72067 | 72067 | `f10fcec0202adee32d8b886d9668ffd2fa7b23a8f69c8e770284dca221173429` | 一致 |
| 2 | `0002-fix-i1-02-make-migration-0002-fail-closed-for-pre-ex.patch` | 44015 | 44015 | `cb0acedbe3c05a17a6d44121981a5161151b2dd47cc7b0952c9bf34b86916d0c` | 一致 |
| 3 | `0003-feat-update-workspace.patch` | 8646 | 8646 | `35818896682c1f2339c0aa8582099697984aea230f80b98766ebf5a6cb9dddeb` | 一致 |
| 4 | `0004-fix-i1-02-reject-every-holder-of-mall_app-and-harden.patch` | 24729 | 24729 | `519402f09b680072833557e9d8e9ed98b5d3f4fc939250850aa795a41b9d9749` | 一致 |
| 5 | `0005-feat-update-workspace.patch` | 11903 | 11903 | `069d13d637b90e60894e762db718b4445fa9100bdf1051a448dafc4dba5e67be` | 一致 |
| 6 | `0006-docs-i1-02-drop-executable-deploy-snippets-and-align.patch` | 21737 | 21737 | `1583f095d8e08f18a9485e7e42276692889410d7a5e2c9ebf0d95802881bda90` | 一致 |
| 7 | `0007-fix-i1-02-bind-executor-identity-to-session_user-and.patch` | 42963 | 42963 | `c2281728de4adf58cfc3135baf6c43ba7db9b31edd6529c9e22b325382ac8219` | 一致 |
| 8 | `0008-fix-i1-02-reject-PGOPTIONS-before-connecting-and-bin.patch` | 56500 | 56500 | `3efbb28dc03dab99ce84fefc45ad123afc63d8081ead99d6ea5e2428428712cf` | 一致 |
| 9 | `i1-02-roles-full.bundle` | 5928126 | 5928126 | `5d3baf7833f6ee1f1141d3f57314fb0187372aa25a24dcfedb20f170ebc0b709` | 一致 |
| 10 | `MANIFEST.txt` | **5031** | 未自列（见说明） | `e7632e2046baefba43b0f7d11f677030884cd5be10e0f48aab114503b5d9d041` | 字节数 5031 B 符合派工值；自哈希给出供 Hope 对发送方摘要交叉核验 |

**关于第 10 项（`MANIFEST.txt` 自身）的如实说明**：`MANIFEST.txt` 文本内列出了 8 个补丁 + bundle 共 **9 个**产物的字节数与 SHA256，**没有自列 `MANIFEST.txt` 自身的 SHA256**（纯文本清单无法在不改变自身字节的前提下内嵌自身 SHA256；本轮派工给的是 `MANIFEST.txt` 字节数 5031 B，未另给 MANIFEST 自身预期 SHA256）。因此本人对 10 个文件的核对方式为：
- 9/9 被清单列出产物：**字节数与 SHA256 与 MANIFEST 逐项完全一致**（且 0001–0008 全部为本轮重出值，与旧轮不同——例如 `0008` 为全新文件、`0007` 为本轮重出 `c2281728…`）。
- `MANIFEST.txt` 本身：实测字节数 **`5031` B**（精确等于派工值），实测完整 SHA256 为 **`e7632e2046baefba43b0f7d11f677030884cd5be10e0f48aab114503b5d9d041`**，已在本表中完整列出，供 Hope/接收方与发送者独立通道的 MANIFEST 摘要核对（本人不伪造“预期摘要”，按 H27 规则独立记录实测值）。目录文件集恰好为「MANIFEST 列出的 9 个文件 + `MANIFEST.txt`」，无第 11 个文件或缺件。

### 5.2 8 补丁独立重放树核对

在全新 `git init` 仓库 `/tmp/sec02-i1-02-v6/patch-apply`（独立本地分支 `verify-patches`）检出基线 `b1b5332fd1a1416422b0cbbe33902e2522791dff`（fetch/checkout rc 均 0），按 `0001`→`0008` 顺序执行：

- 8 个补丁 `git apply --check` **全部 rc=0**，`git apply --index` **全部 rc=0**（8/8 无冲突、无偏移报错）。
- `git write-tree` 实测输出：**`52eded7091e498c9a83c968d9b490eae75782f18`**，与候选 `1101790...^{tree}`（同为 `52eded7091e498c9a83c968d9b490eae75782f18`）及派工给定 tree **精确相等**（树哈希同时覆盖全部文件内容、路径与可执行位）。

### 5.3 Bundle 核验

- 在仓库目录 `/tmp/sec02-i1-02-v6/repo` 内执行 `git bundle verify .../i1-02-roles-full.bundle` → **rc=0**，输出「`可以`」「`这个归档包记录一个完整历史`」「`1101790955cad0674a5d701a6641509a8b2c89da refs/heads/feat/i1-02-roles`」。（如实说明：首次在非 git 目录下运行 `git bundle verify` 返回 rc=1 提示「需要一个仓库来校验一个归档包」，属 git 命令工作目录要求；进入仓库执行后 rc=0。）
- `git bundle list-heads` → rc=0，唯一 head 为 `1101790955cad0674a5d701a6641509a8b2c89da refs/heads/feat/i1-02-roles`。
- 自包含独立克隆：`git clone -b feat/i1-02-roles <bundle> /tmp/sec02-i1-02-v6/bundle-clone` → **rc=0**（本地分支 `refs/heads/feat/i1-02-roles`，非 detached）；实测 `HEAD = 1101790955cad0674a5d701a6641509a8b2c89da`、`HEAD^{tree} = 52eded7091e498c9a83c968d9b490eae75782f18`、`git rev-list --count HEAD = 25`、根提交 `4759fb8f960cb7b5eb9ebe57305a0b9d55e4d570`、`git fsck --full` **rc=0**（无输出，无坏对象/缺对象）——与 `MANIFEST.txt` 第 61–62 行自述完全吻合。

## 6. 远端 ref 与 CI run `52272534907` 只读核实（项 3 下半）

### 6.1 远端 ref（`git ls-remote`）

远端 URL：`https://github.com/hopezhongyuan/hope_rust_traeteam1224.git`（与克隆 origin 一致）。本轮开始（`2026-12-28T10:11Z` 前后）与收尾（`2026-12-28T10:21Z` 后）各执行一次 `git ls-remote <url> refs/heads/feat/i1-02-roles refs/heads/main`，两次 `rc=0` 且输出完全相同：

```
1101790955cad0674a5d701a6641509a8b2c89da	refs/heads/feat/i1-02-roles
b1b5332fd1a1416422b0cbbe33902e2522791dff	refs/heads/main
```

远端分支精确等于候选 SHA `1101790955cad0674a5d701a6641509a8b2c89da`，期间未变动。

### 6.2 本仓候选提交链与远端一致性

本地 `/tmp/sec02-i1-02-v6/repo` 的 `origin` 直接 clone 自上述远端，`HEAD = 1101790955cad0674a5d701a6641509a8b2c89da`，与远端分支 ref、产物补丁重放 tree、bundle 克隆 `HEAD` 四方一致。

### 6.3 CI run `52272534907` 公开 HTML 只读核实

方式：只读 GET GitHub 公开 HTML（Python `urllib.request` 带普通浏览器 `User-Agent`，不调用写接口、不触发任何 workflow），解析 `<title>`、完整 40 位 SHA、成功图标 `octicon-check-circle-fill`、`completed successfully`、job 列表与页面内 `/actions/runs/<id>` 引用全集。

**Run 页** `https://github.com/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52272534907`：
- HTTP 状态码：**200**
- `<title>`：`fix(i1-02): reject PGOPTIONS before connecting and bind identity to p… · hopezhongyuan/hope_rust_traeteam1224@1101790 · GitHub`（含 `@1101790`）
- 完整 SHA `1101790955cad0674a5d701a6641509a8b2c89da` 在页面出现：**True**
- 成功图标 `octicon-check-circle-fill`：**7 处**；`completed successfully`：**7 处**
- 从 run 页提取到**恰好 4 个不重复** job ID。

**4 个 Job 页逐项下载核实**：

| Job ID | HTTP | `<h2>` 作业名称（页面原文） | 含完整 SHA `1101790…` | 绿勾 `octicon-check-circle-fill` | `completed successfully` | 页面关联的全部 run ID |
|---|---:|---|---|---|---|---|
| `161652803332` | 200 | `嵌入校验（web/dist 字节嵌入 mall 二进制）` | 是 | 有 | 有 | 仅 `['52272534907']` |
| `161652803718` | 200 | `Rust（fmt / clippy / workspace test + 真库隔离集群）` | 是 | 有 | 有 | 仅 `['52272534907']` |
| `161652803753` | 200 | `基线与契约校验（baseline / 生成物漂移）` | 是 | 有 | 有 | 仅 `['52272534907']` |
| `161652803809` | 200 | `前端（install / gen:check / typecheck / lint / test / build）` | 是 | 有 | 有 | 仅 `['52272534907']` |

四页 `<title>` 均为 `…@1101790 · GitHub`，页面内所有 `/actions/runs/<id>` 引用经正则全集统计均为唯一集合 `{'52272534907'}`（未混入其他 run）。CI 绑定核实 **PASS**。

## 7. 本地门禁与隔离真库实测（项 4）

### 7.1 门禁命令与真实退出码

在 `/tmp/sec02-i1-02-v6/repo`（`HEAD = 1101790...`）依次执行（先 `. /tmp/hope-h27/env.sh`、`export CARGO_BUILD_JOBS=4`，外部 `PGOPTIONS`/`PGHOST` 等未设置）：

| 检查项 | 命令与条件 | 真实 rc | 实测结果摘要 |
|---|---|---:|---|
| 锁定依赖获取 | `cargo fetch --locked` | **0** | 按未改动的 `Cargo.lock` 解析拉取成功 |
| 格式检查 | `cargo fmt --all -- --check` | **0** | 无 diff 输出 |
| 工作区测试（`web/dist` 未构建时的纯 Rust 模式） | `cargo test --workspace --locked` | **0** | 各 test binary 输出 `test result: ok.`：`84 + 25 + 9 + 29 + 1 + 1 + 1 = 150 passed`，`0 failed`（另有 3 组 Doc-tests 均 `0 passed; 0 failed`） |
| 基线完整性 | `bash ops/ci/check-baseline.sh` | **0** | `sha256sum --strict` 全 OK、文件清单 diff 无差异、`check-baseline: OK (37 files)` |
| Web + Rust 全门禁 | `unset NPM_CONFIG_REGISTRY npm_config_registry` 后 `bash ops/ci/web-check.sh` | **0** | `pnpm install --frozen-lockfile` / `gen:check` / `typecheck` / `lint` 全部通过；Vitest `Test Files 10 passed (10)`、`Tests 106 passed (106)`；`pnpm build` 通过；内部 `cargo fmt --all --check` 通过；内部 `cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；内部 `cargo test --workspace --locked` 再次 **150 passed / 0 failed**（84/25/9/29/1/1/1，嵌入模式编译）；`check-embedded: OK (11 web/dist files embedded in .../target/debug/mall)`；末行 `web-check: ALL GATES PASSED` |

测试计数核对：`cargo test --workspace --locked` **150 通过**（mall 单元 84 + migrate 集成 25 + skeleton 9 + verify 集成 29 + 其余 3 个 workspace crate 各 1）与派工预期及作者 `PROGRESS.md` 自述完全一致；`check-baseline.sh` **37 文件**一致；`web-check.sh` 全绿（Vitest 10 文件 / 106 用例，`check-embedded` 11 文件）。

本轮新增/改写安全回归用例在测试日志中均**真实执行且 `ok`（非跳过）**：

```
test migrate::session_identity_tests::rejects_session_authorization_switch ... ok
test migrate::tests::pgoptions_rejection_exits_non_zero_and_names_the_replacement ... ok
test verify::session_identity_tests::rejects_session_authorization_switch ... ok
test verify::tests::pgoptions_rejection_exits_non_zero_and_names_the_replacement ... ok
test migration_0002_rejects_role_switch_via_pgoptions ... ok
test migration_0002_rejects_session_authorization_to_another_superuser ... ok
test migration_rejects_pgoptions_in_every_state_before_connecting ... ok
test verify_rejects_pgoptions_before_connecting ... ok
```
（另 `accepts_authenticated_session`、`rejects_role_switch` 两组纯函数单测亦均 `ok`。）

`web-check.sh` 结束后仓库 `git status --porcelain` 仍为 `0` 行，`postgres` 进程数为 `0`（随后手工真库测试与所有自动化测试严格串行，不并发争抢 PG）。

### 7.2 `check-embedded.sh` 正负例（仅在 `/tmp` 副本上操作）

| 用例 | 操作 | 真实 rc | 输出 |
|---|---|---:|---|
| 正例 | `bash ops/ci/check-embedded.sh target/debug/mall web/dist` | **0** | `check-embedded: OK (11 web/dist files embedded in target/debug/mall)` |
| 负例 1：dist 目录不存在 | 指向 `/tmp/sec02-i1-02-v6/nonexistent-dist` | **1** | `check-embedded: missing dist directory ...` |
| 负例 2：二进制不存在 | 指向 `/tmp/sec02-i1-02-v6/no-such-mall` | **1** | `check-embedded: missing binary ...` |
| 负例 3：二进制内嵌资源字节被改 | 在 `/tmp` 二进制副本中定位 `admin.html` 内嵌字节（偏移 8279320 处）并覆写前 64 字节 | **1** | `check-embedded: missing embedded assets: admin.html` |
| 负例 4：dist 多出未嵌入文件 | 在 `/tmp` dist 副本加非空 `extra-unembedded.txt` | **1** | `check-embedded: missing embedded assets: extra-unembedded.txt` |
| 负例 5：dist 含空文件 | 在 `/tmp` dist 副本加 0 字节 `empty-asset.txt` | **1** | `check-embedded: empty asset files are not accepted: empty-asset.txt` |

**测试方法诚实披露**：本人最初一次粗糙负例只把二进制**末尾 64 字节**（ELF section header 区域）改为 `0x00`，结果 `check-embedded` 返回 rc=0——原因是该脚本的设计判据是「`web/dist` 每个非空文件的字节串是否出现在二进制中」（`binary.find(body)`），末尾 ELF 头元数据不含资源字节，因此不触发失败，这**不是候选缺陷，而是该脚本既定的检查边界**（见低危说明 L6-03）。随后改为直接破坏内嵌 `admin.html` 字节本身（上表负例 3），即准确返回 rc=1。第一次手工 PG 脚本也有一次测试脚本自身的 Python 类型笔误（对已是 `bytes` 的值调用 `.encode()` 抛 `AttributeError`），当时前 10 项断言已通过且集群由 `finally` 正常停止（`stop_rc=0, status_after_rc=3`）；修正测试脚本后在**全新干净集群**完整重跑得到下节 **21/21 全 PASS** 的干净批次，不把前一次脚本错误混入通过计数。

### 7.3 隔离 PG 17.12 真库独立实测（真实 `target/debug/mall` 二进制）

环境：全新独立集群 `/tmp/sec02-i1-02-v6/pg-manual2`（`initdb --auth-local=trust --auth-host=reject --locale=C -E UTF8 -U trae` rc=0；`pg_ctl` 以 `-k <私有sock> -h '' -p 55489 -c shared_buffers=16MB -c max_connections=20 -c log_connections=on -c log_statement=all` 启动 rc=0；`pg_isready` rc=0；`SHOW listen_addresses` 实测 `''` 确认 TCP 关闭）。`mall migrate` 使用 `MALL_MIGRATIONS_DIR=/tmp/sec02-i1-02-v6/repo/db/migrations`（含 `0001` 与 `0002` 原件绝对路径），`PGOPTIONS` 在正常用例中显式不设。

脚本 `record(...)` 共记录 **21 项断言，`MANUAL_PG_SUMMARY passed=21 total=21 failed=0`**（脚本进程 rc=0），以下序号与日志中的 `[PASS]` 行逐条一一对应：

| # | 测试场景与输入（对应日志 `[PASS]` 行） | 预期 | 实测（rc / 证据） | 结果 |
|---:|---|---|---|---|
| 1 | `initdb` 初始化隔离集群 | rc=0 | `initdb isolated cluster: rc=0` | PASS |
| 2 | `pg_ctl start` 私有 socket、TCP 关闭启动 | rc=0 | `pg_ctl start private socket TCP-off: rc=0` | PASS |
| 3 | `pg_isready` 就绪探测 | rc=0 | `rc=0 out='/tmp/sec02-i1-02-v6/pg-manual2/sock:55489 - accepting connections'` | PASS |
| 4 | `SHOW listen_addresses` 确认 TCP 关闭 | 空串 | `listen_addresses=''` | PASS |
| 5 | 干净库 `mall migrate`（无 `PGOPTIONS`，全量 0001+0002） | rc=0 | rc=0（0.38s），末行 `mall migrate: applied 2 migration(s)`（含 `applied 0002_app_role_memberships`） | PASS |
| 6 | 同库 `mall verify`（无 `PGOPTIONS`，超管 `trae`） | rc=0 | rc=0（0.16s），`mall verify: OK (70 tables, 571 columns, 451 constraints, 135 policies, 9 roles, 70 RLS enabled+forced, …)` | PASS |
| 7 | `PGOPTIONS` 五态 × 4 子命令矩阵：五态为 `-c role=sec02_no_such_role`、`-c role=mall_app`、`-c statement_timeout=1`、空串 `""`、纯空格 `"   "`；四命令为 `migrate`、`migrate --status`、`migrate --dry-run`、`verify` | `migrate*` rc=1、`verify` rc=2；stderr 点名 `PGOPTIONS`、中英文 `MALL_*_CONNECT_TIMEOUT_SECS` 与精确名 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` / `MALL_VERIFY_CONNECT_TIMEOUT_SECS`、中文「迁移与校验不接受 PGOPTIONS」；快速返回 | **20/20 全部满足**（每次均在 <5s 内返回，实测无超时项） | PASS |
| 8 | 不建连优先于 socket 检查：`PGOPTIONS='-c role=mall_app'` 且 `PGHOST=/tmp/sec02-i1-02-v6/no-such-sock-dir`（不存在目录），跑 `migrate` 与 `verify` | 仍报 `PGOPTIONS` 拒绝而非 socket/连接失败 | 2/2 满足：`migrate` rc=1、`verify` rc=2，stderr 含 `PGOPTIONS` 且不含 `no-such-sock-dir` | PASS |
| 9 | 不建连优先于配置读取：`PGOPTIONS=""`（空串）且显式删除 `PGHOST`、`PGUSER`、`PGDATABASE`，跑 `migrate` 与 `verify` | 仍报 `PGOPTIONS` 拒绝而非 `missing required key` | 2/2 满足：rc 分别为 1、2，stderr 含 `PGOPTIONS` 且不含 `missing required key` | PASS |
| 10 | 非 UTF-8 字节环境变量：`PGOPTIONS` 原始字节 `b"\xff\xfe-c role=x"` 跑 `mall migrate` | `var_os` 拒绝，rc=1 | rc=1，stderr 含 `PGOPTIONS` | PASS |
| 11 | **服务端日志独立证明拒绝期零建连、零 SQL**：切取上述全部拒绝调用（第 7–10 项合计 20 + 2 + 2 + 1 = **25 次**）前后的 `postgres.log` 增量（服务端开了 `log_connections=on` 与 `log_statement=all`） | 服务端无任何 `connection received` / `connection authorized` 日志 | 增量日志字节数 **`new_log_bytes=0`**，`connection received` = **0**，`connection authorized` = **0** —— 证明**25 次拒绝没有任何一次 socket 建连到达 PostgreSQL 进程，更未执行 `B2B-Verify.sql` 或任何 SQL** | PASS |
| 12 | **拒绝零副作用**：拒绝矩阵前后比对版本行聚合、成员关系总数、非系统角色总数 | 完全相等 | `schema_migrations (count,len和)`：`2\|43 -> 2\|43`；`pg_auth_members` 行数 `10 -> 10`；非 `pg_%` 角色数 `9 -> 9` | PASS |
| 13 | 运维场景模拟：shell `export PGOPTIONS='-c search_path=public'` 后执行 `mall migrate`；对照 `env -u PGOPTIONS mall migrate`（父环境预置 `PGOPTIONS`） | 继承导出失败；显式 `env -u` 取消后成功 | 前者 **rc=1** 且 stderr 含 `PGOPTIONS`；后者 **rc=0**（幂等 up to date） | PASS |
| 14 | `MALL_MIGRATE_CONNECT_TIMEOUT_SECS=5` 跑 `migrate` | 合法正整数接受，rc=0 | rc=0 | PASS |
| 15 | `MALL_VERIFY_CONNECT_TIMEOUT_SECS=5` 跑 `verify` | 合法正整数接受，rc=0 | rc=0 | PASS |
| 16 | `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` / `MALL_VERIFY_CONNECT_TIMEOUT_SECS` 分别取 `'0'` | 拒绝非正整数，rc=2 且报错点名对应变量 | `migrate` rc=2、`verify` rc=2，报错均含 `MALL_*_CONNECT_TIMEOUT_SECS: must be a positive integer` | PASS |
| 17 | 同上两变量分别取 `'-1'` | 拒绝，rc=2 | `migrate` rc=2、`verify` rc=2 | PASS |
| 18 | 同上两变量分别取 `'abc'` | 拒绝，rc=2 | `migrate` rc=2、`verify` rc=2 | PASS |
| 19 | 同上两变量分别取空串 `''` | 如实记录边界行为 | 两变量空串均被 `lookup()` 过滤，回退默认 300s，均 **rc=0**（与 `PGOPTIONS` 空串拒绝不同，已记录于 §8） | PASS |
| 20 | 黑洞 socket 验证 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS=1` 真实约束建连：`mall` 连向 Python 自建「accept 后永不回包」的私有 Unix socket | 约 1s 报 `connect timed out after 1s`，rc=1 | rc=1，耗时 **1.02s**，stderr `mall migrate: connect timed out after 1s` | PASS |
| 21 | 同上验证 `MALL_VERIFY_CONNECT_TIMEOUT_SECS=1`（`mall verify`） | 约 1s 报超时，rc=1 | rc=1，耗时 **1.02s**，stderr `mall verify: connect timed out after 1s` | PASS |

以上 21 项原始日志保存在 `/tmp/sec02-i1-02-v6/pg_check2.log`；该集群收尾 `pg_ctl -D ... -m fast -w stop` 返回 `stop_rc=0`、`pg_ctl status` 返回 `status_after_rc=3`（未运行）。

**PGOPTIONS 拒绝用例 stderr 原文（脱敏、无口令、合成角色名）**：

```text
mall migrate: refusing to run migrations: the process environment sets PGOPTIONS; migrations and verification do not accept PGOPTIONS (startup options such as -c role=… or -c statement_timeout=… would silently change the authenticated identity or session GUCs), so no connection is opened and nothing is changed; use the tool's own MALL_*_CONNECT_TIMEOUT_SECS (MALL_MIGRATE_CONNECT_TIMEOUT_SECS / MALL_VERIFY_CONNECT_TIMEOUT_SECS) for timeouts and similar parameters instead (迁移与校验不接受 PGOPTIONS，超时等参数请用工具自带的 MALL_*_CONNECT_TIMEOUT_SECS)
```

### 7.4 顺带核对本轮增量 `ops/deploy/README.md` §7 第 4 项 `pg_has_role` 措辞（真库实测）

在另一全新临时集群（PG `17.12 (Debian 17.12-0+deb13u1)`，退出已 `pg_ctl stop` rc=0、`status` rc=3，临时角色已 `DROP ROLE`）用 `VERBOSITY=sqlstate` 实测 `pg_has_role('sec02_st_nologin', '<form>')`：

- `'USAGE'`、`'MEMBER'`、`'SET'`、`'MEMBER WITH ADMIN OPTION'`：均 **rc=0，结果 `t`**。
- `'ADMIN'`、`'ADMIN OPTION'`、`'MEMBER WITH SET OPTION'`、`'MEMBER WITH INHERIT OPTION'`、`'USAGE WITH SET OPTION'`、`'WITH ADMIN OPTION'`：均 **rc=1，SQLSTATE `22023`**（`ERROR: 22023` / `unrecognized privilege type`）。

与本轮修订后的 `ops/deploy/README.md:72-74`「仅接受 `USAGE` / `MEMBER` / `SET` 加可选 `WITH ADMIN OPTION`（如 `'MEMBER WITH ADMIN OPTION'`）；`'ADMIN OPTION'`、`'MEMBER WITH SET OPTION'` 等形式同样报 22023（非法）」**完全一致**（`docs/PROGRESS.md` C 项措辞同步属实）。

**项 4 结论：PASS。**

## 8. 项 5：`PGOPTIONS`「存在即拒绝」对 CI / 部署环境的操作性风险与替代参数文档核对

> 按派工要求如实写明风险与事实。本人结论：**CI 侧当前实测无操作性阻断；部署侧存在真实但 fail-closed（安全方向）的低危操作性风险与手册缺口，列为低危跟踪项 L6-01、L6-02，不阻断本轮 Security-02 复验 PASS，但必须在真实部署承接前由运维/DBA 修订手册并演练。** 本节只给风险判断与缓解建议，不代替实现方改代码。

### 8.1 CI 侧风险：低（当前 GitHub-hosted CI 不触发）

1. **仓库 CI 配置未设置 `PGOPTIONS`**：`.github/workflows/ci.yml`（与基线零漂移）顶层 `env` 只有 `CARGO_TERM_COLOR`、`NODE_VERSION`、`PNPM_VERSION`、`RUST_VERSION`；`PG*` 变量仅出现在 `rust` 作业的服务冒烟步骤（`PGHOST`、`PGPORT`、`PGUSER`、`PGPASSWORD`、`PGDATABASE`）。全 `.github/` 目录检索 `PGOPTIONS` **0 命中**。
2. **GitHub 托管 runner 与官方 service 容器默认不设 `PGOPTIONS`**：本工作流 `runs-on: ubuntu-24.04` 为 GitHub 托管标签，其 runner 默认环境不带 `PGOPTIONS`；`services: postgres`（`postgres:17`）的 `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` 只在 service 容器内生效，不会向 job step 注入 `PGOPTIONS`。
3. **已有真跑证据**：远端 run `52272534907` 在 `1101790` 上 `Rust（fmt / clippy / workspace test + 真库隔离集群）` 作业绿（该作业真跑 `cargo test --workspace --locked`）；本人本地同 SHA 的 `cargo test` 与 `web-check.sh` 在干净环境下也全绿。
4. **测试自身的防御**：`app/mall/tests/migrate.rs:216,234` 与 `app/mall/tests/verify.rs:167` 默认对子进程 `Command` 使用 `.env_remove("PGOPTIONS")`（子进程 envp 层面清除继承的 `PGOPTIONS`）。因此即便未来改用**自托管 runner** 且宿主机全局设了 `PGOPTIONS`，`cargo test` 集成测试也不会误挂——但**若自托管 runner 的全局环境（如 `/etc/environment` 或 runner service 的 `Environment=`）设了 `PGOPTIONS`，任何在 CI/脚本里直接调用的 `mall migrate` / `mall verify` 冒烟步骤都会被拒**。当前 `ci.yml` 无此类直接调用步骤（只调 `cargo test` 与 `psql`/`check-baseline.sh`），故现阶段 CI 操作性风险低。

### 8.2 部署 / systemd / 交互 shell 侧风险：存在，fail-closed（低危）

**风险性质**：该机制只在「环境变量存在」时拒绝执行，**方向是安全侧（拒绝即零连接、零变更，服务端日志已实测 0 字节新增）**，不会产生权限提升、跨角色污染或脏数据。风险属于**运维可用性/部署顺畅度**：原本设了 `PGOPTIONS` 的调用方会从「能跑」变为「硬失败」，若运维不熟悉新规则或误用「设空串清除」写法，会在部署窗口遭遇失败。

具体触发场景（均已用源码与真实二进制核实）：

1. **交互 shell / `/etc/environment` / 运维包装脚本全局导出 `PGOPTIONS`（L6-01 的一部分）**
   - DBA/运维常为 `psql`/`pg_dump` 在 shell profile 或维护脚本里设 `export PGOPTIONS="-c search_path=..."`、`-c statement_timeout=...` 或 `-c lock_timeout=...`。本仓库离线工具 `db/verify/regenerate_expected_catalog.py:53-54` 本身就给 `psql` 拼接 `PGOPTIONS` 的 `-c search_path=pg_catalog`——说明这类 `PGOPTIONS` 使用习惯在 DBA 工作流中客观存在。一旦在同一 shell 会话导出后再执行 `mall migrate`/`mall verify`，实测必拒（rc=1 / rc=2）。
   - **已实测有效的规避**：`env -u PGOPTIONS mall migrate ...`（父进程带 `PGOPTIONS` 时实测 rc=0）；在脚本内用子 shell 局部 unset 或 `env -u PGOPTIONS` 包裹调用即可，不要全局 `unset` 影响并行 `psql` 任务（如需保留 `psql` 的 `PGOPTIONS` 的话）。

2. **systemd 单元写 `Environment=PGOPTIONS=`（空串）仍会被拒绝（L6-01 典型踩坑点）**
   - 代码用的是 `std::env::var_os("PGOPTIONS").is_some()`（`migrate.rs:467`、`verify.rs:488`），**空串、纯空格、非 UTF-8 字节均判为存在并拒绝**（三类均已真二进制实测：空串与纯空格 rc=1/rc=2 全拒，非 UTF-8 rc=1）。
   - systemd 中 `Environment=PGOPTIONS=` 的语义是**把变量设置为空字符串**，**不是取消该变量**，因此照样拒绝。
   - systemd 正确的取消指令是 **`UnsetEnvironment=PGOPTIONS`**（systemd ≥ 235；也可不在 unit 中设置该变量并确保 manager 全局环境无 `PGOPTIONS`）。若运维想用「置空」方式消除 `PGOPTIONS`，会在这里踩坑。
   - 如实说明验证边界：本沙箱未以真实 systemd PID 1 启动 unit 做端到端 systemd 测试（未改系统状态），systemd 指令语义依据 systemd 标准定义给出；而「空串仍拒绝」这一核心代码行为已在真实二进制上实测确认。此项列入未验证项（§10）。

3. **替代参数 `MALL_*_CONNECT_TIMEOUT_SECS` 只能替代「建连超时」，不能替代 `statement_timeout` 等会话 GUC（L6-02）**
   - 两个精确变量名为 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS`（`migrate.rs:380`）和 `MALL_VERIFY_CONNECT_TIMEOUT_SECS`（`verify.rs:410`），默认均为 `300` 秒（`DEFAULT_CONNECT_TIMEOUT_SECS = 300`），仅接受十进制正整数（≥1）。
   - 源码作用点：仅包在 `tokio::time::timeout(settings.connect_timeout, PgConnection::connect_with(&options))`（`migrate.rs:442-445`、`verify.rs:463-466`）——**只约束建立连接这一步**。本人用「accept 后不回包」的黑洞 Unix socket 实测 `=1` 时 `migrate` 与 `verify` 均在 **1.02s** 以 `connect timed out after 1s`（rc=1）退出，证明它对建连超时**确实生效**。
   - **不能等价替代 `PGOPTIONS` 中的会话级 GUC**：错误信息先举了 `-c statement_timeout=…` 例子，随后写「`use ... MALL_*_CONNECT_TIMEOUT_SECS ... for timeouts and similar parameters instead`」。但 `PGOPTIONS='-c statement_timeout=...'` 或 `-c lock_timeout=...` 控制的是**建连之后 SQL 语句的执行超时**，`MALL_*_CONNECT_TIMEOUT_SECS` **不会**给后续迁移 SQL 设置 `statement_timeout`（`PgConnectOptions` 未设置任何 session GUC）。运维若把 `statement_timeout` 当作由 `MALL_*_CONNECT_TIMEOUT_SECS` 替代，会产生「语句超时已被覆盖」的错误预期（实际回退为服务端默认 `statement_timeout=0` 即无限制）。
   - 边界差异提醒：`MALL_*_CONNECT_TIMEOUT_SECS` 设**空串**会被 `lookup()` 的 `!value.trim().is_empty()` 过滤而按默认 300s 处理（实测 rc=0），`0`/`-1`/`abc` 则报配置错 rc=2；这与 `PGOPTIONS`「空串也拒」正好相反，手册里应写明避免混淆。

4. **文档对替代参数与拒绝规则的说明程度（实测逐项核对）**
   - **已说明**：
     - **运行时 stderr 报错信息**：最完整，中英文同时给出通配名 `MALL_*_CONNECT_TIMEOUT_SECS` 和两个精确变量名 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` / `MALL_VERIFY_CONNECT_TIMEOUT_SECS`，并明确写出「不建连、不改变任何东西 / 不执行 `B2B-Verify.sql`」（`migrate.rs:259-268`、`verify.rs:149-158`）。
     - **`docs/PROGRESS.md`**：明确写了「进程环境存在该变量（**空串也算存在**）就在建立任何连接之前拒绝」、退出码（migrate 1 / verify 2）、判据位置（`run()` 最前面与 `connect()` 开头各查一次），并在「未验证项与风险」（第 389–390 行）明确提示：「`PGOPTIONS` 现按'存在即拒绝'处理，运维侧若确需启动参数须改用工具自带 `MALL_*_CONNECT_TIMEOUT_SECS` 或后续新增显式受控开关（不在本轮范围）」。
   - **尚未覆盖的缺口（L6-01）**：
     - **`ops/deploy/README.md`（运维落地的主部署约束文档）全文 0 次提到 `PGOPTIONS` 拒绝或 `MALL_*_CONNECT_TIMEOUT_SECS`**：§3（执行者权限表）、§4（`mall verify` 红线）、§6（应用侧与部署脚本约束）均未提示部署脚本/systemd 调用 `mall migrate`/`mall verify` 前必须确保环境无 `PGOPTIONS`（含空串），也未给出 `env -u PGOPTIONS` 或 systemd `UnsetEnvironment=PGOPTIONS` 的做法与两个精确超时变量名。§6 目前只写了 `MALL_MIGRATIONS_DIR` 绝对路径要求。
     - **`docs/PROGRESS.md`** 只写了通配写法 `MALL_*_CONNECT_TIMEOUT_SECS`，没有写出 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` 与 `MALL_VERIFY_CONNECT_TIMEOUT_SECS` 两个精确名称，也没写取消继承环境变量的具体命令。
     - **`cli.rs` 的 `USAGE`（`mall --help` 输出，`cli.rs:3-18`）**：`migrate` / `verify` 帮助文本未提 `PGOPTIONS` 拒绝与超时环境变量（仅运行时触发拒绝时才在 stderr 看到提示）。
   - 未设置 `PGOPTIONS` 时原先的异常检测与拒绝能力不受影响（本人干净库 `mall migrate`/`verify` rc=0；且 `cargo test` 中 `migration_0002_rejects_role_switch_via_pgoptions`、`verify_rejects_pgoptions_before_connecting` 均验证「未设置 `PGOPTIONS` 时仍按身份/目录规则检出异常」并通过）。

**项 5 综合风险结论**：CI 侧低风险（现状不受阻、远端四作业全绿）；部署侧存在**低危操作性风险**（环境继承或 systemd 置空导致拒跑、`statement_timeout` 等 GUC 无等价替代、`ops/deploy/README.md` 与 `--help` 未同步拒绝规则与精确替代变量名）。因其安全方向为 fail-closed、拒绝零副作用、CI 与本地必检全过，本人不将其判为高危/严重阻断，而是记为低危跟踪项 **L6-01**、**L6-02**（责任人建议：DBA-01 修订部署手册与报错措辞/文档，运维主副岗 DBA-02/PM-02 在部署任务中做 systemd/shell 环境实测演练；是否需要在后续版本提供显式受控 GUC 白名单开关由 Hope 与架构决定，不在本轮范围）。

## 9. 剩余低危跟踪项汇总（均不阻断本轮 Security-02 范围 PASS）

| 编号 | 状态与级别 | 事项与本轮证据 | 责任人 / 跟踪建议 |
|---|---|---|---|
| ~~L5-01~~ | **已关闭**（原低危工程健壮性项） | `remove_var` 多线程环境改写风险：本轮 `std::env::remove_var` 彻底删除，全仓 `remove_var`/`set_var`/`putenv`/`unsetenv` 检索 **0 命中**，改为建连前 `var_os` 检测即拒绝；真库服务端日志证明拒绝期零建连（§4、§7.3）。 | 无需后续代码返工；Security-02 本轮复验关闭 |
| L5-03（残余部分） | 原判据盲区已闭环，保留后续建连点复查提醒（低） | 原「服务端无法区分 SSA」盲区：本轮已由 `pg_stat_activity.usename = session_user` 在 `ensure_session_identity` 与 `0002` SQL 双层补齐，相关单测与集成测试 `migration_0002_rejects_session_authorization_to_another_superuser` 实测通过。残余提醒：未来任何新增 `PgConnectOptions` 建连点（含未来 `mall serve` 接库）必须复用同一 `PGOPTIONS` 前置拒绝 + 会话身份判据（当前全 `app/` 仅 `migrate.rs`/`verify.rs` 两处建连点且已覆盖）。 | DBA-01 / 架构 / Security-01 在后续建连接入任务中复查 |
| **L6-01（新增）** | **低（运维可用性 / 部署手册缺口）** | `PGOPTIONS` 空串/空格/非 UTF-8 均拒绝；shell 继承导出或 systemd `Environment=PGOPTIONS=`（设空串）会导致 `mall migrate`/`verify` fail-closed 拒跑。`ops/deploy/README.md` 与 `mall --help` 未写该拒绝规则、`env -u PGOPTIONS` / systemd `UnsetEnvironment=PGOPTIONS` 做法及精确变量名 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` / `MALL_VERIFY_CONNECT_TIMEOUT_SECS`（仅 stderr 报错含精确名，`PROGRESS.md` 仅写通配名）。 | DBA-01 补 `ops/deploy/README.md` §3/§4/§6 与帮助/文档说明；运维主副岗（DBA-02 / PM-02）在部署任务承接时做真实 systemd/shell 环境演练 |
| **L6-02（新增）** | **低（替代参数语义边界 / 措辞预期管理）** | `MALL_*_CONNECT_TIMEOUT_SECS` 仅包裹 `PgConnection::connect_with` 建连超时（实测黑洞 socket 1.02s 超时 rc=1），**不能替代** `PGOPTIONS` 里的 `-c statement_timeout=` / `-c lock_timeout=` 等会话 GUC；而拒绝 stderr 先举 `statement_timeout` 例子后写「for timeouts and similar parameters instead」，易让运维误以为语句超时也由该变量覆盖。另超时变量空串按默认 300s 处理，与 `PGOPTIONS` 空串拒绝不同。 | DBA-01 后续顺手把报错措辞中的 `for timeouts and similar parameters` 精确化为 `for connection timeout` 并在手册写明语句超时无替代（如需语句超时须经 DBA 服务端受控 GUC 或后续显式白名单开关） |
| L5-02（延续） | 低（文档措辞精度，未改动） | `ops/deploy/README.md:77` §7 第 5 项仍写「静默跳过且不留失败信号」。进程在 `set -e` 下退出码为 `1`（非零退出码即失败信号），准确说法是 stderr 无报错提示、口令未发送。核心 L-R3-2 五项清单与来源标注此前已闭环，本轮该项内容未退化。 | DBA-01 后续文档维护顺手改为「stderr 无报错提示（进程退出码 rc=1）」 |
| L5-04（延续，留痕说明） | 低（时点留痕，非代码缺陷） | `MANIFEST.txt` 第 4 行保留导出时点描述「未推送」，而实测远端 `refs/heads/feat/i1-02-roles` 已为 `1101790...` 且 CI `52272534907` 对应该 SHA——属补丁/bundle 导出与后续推送的时间差，bundle 与补丁内容经独立核验完全吻合。 | 仅记录说明，无需代码返工 |
| L6-03（新增，设计边界提示） | 低（工具设计边界，非本轮回归） | `ops/ci/check-embedded.sh` 判据为「`web/dist` 每个非空文件字节出现在二进制中」，不校验二进制整体哈希/ELF 结构完整性（本轮实测改 ELF 末尾字节 rc=0，改内嵌资源字节或 dist 清单则 rc=1 均正确捕获）。该工具职责即嵌入证据检查，非制品签名/防篡改校验，记录此边界供部署制品核验时知悉。 | 无需本轮改动；制品整体完整性由 Git commit/tree SHA、bundle SHA256 与受控发布流程保证 |

## 10. 未执行 / 未验证项及原因

1. **真实预发/生产部署、systemd PID 1 环境实测、真实口令注入与 `pg_hba` 变更联调**：未执行。原因：规范严禁触生产、严禁读取真实凭据、不改系统状态；`ops/deploy/README.md` §7 明确口令注入属后续部署任务。systemd `UnsetEnvironment=PGOPTIONS` 未在真实 systemd unit 上跑过（本沙箱未启动真实 systemd 服务管理器测试），但其所针对的「`PGOPTIONS` 空串仍被拒绝」已在真实二进制上实测确认。
2. **GitHub Actions runner 在本地沙箱内运行**：未执行。沙箱不允许也不触发远程 CI；本人通过只读公开 HTML 独立核实了远端 run `52272534907` 与四个 job 页对应 `1101790` 且全绿，并在本地隔离环境真实运行了 `cargo fmt`、`cargo clippy --workspace --all-targets --locked -- -D warnings`（`web-check.sh` 内部实测 rc=0）、`cargo test --workspace --locked`、`check-baseline.sh`、`web-check.sh`、`check-embedded.sh` 正负例。
3. **TCP / TLS 链路**：未启用也未测试（基线 `sqlx` `tls-none` 设计强制 Unix socket，`PGHOST` 非绝对路径直接拒绝；本测试集群均 `-h ''` 关闭 TCP）。
4. **Security-01 应用安全正式复核、独立 QA 验收、独立 DBA（DBA-02）迁移/权限复核、运维承接签核**：不属于本人职责，**本人未签、不代签、不预判其结果**。本人虽在隔离真库实测了 `PGOPTIONS` 拒绝与身份判据并跑了全部关联测试，但 Security-01 对应用安全项的正式关闭须由 Security-01 本人对 `1101790955cad0674a5d701a6641509a8b2c89da` 独立出具回执。
5. **`mall serve` 跨商户端到端业务流与性能压测（负载/吞吐/P95/P99）**：本轮增量未改 HTTP handler / 业务 / RLS 策略定义（增量 7 文件为 migrate/verify 及测试、0002 身份守卫与文档），本人未做业务流变更专项渗透或负载压测，故不给任何性能指标数字；既有 `skeleton` 与 workspace 测试已在 `cargo test` 与 `web-check.sh` 中全量通过。
6. **供应链外部漏洞库扫描（如 `cargo audit`）**：本轮未执行远程 advisory DB 拉取（避免非必要外部网络访问）；供应链核对以 `Cargo.toml`/`Cargo.lock`/`package.json`/`pnpm-lock.yaml`（含 `web/` 实际路径）/`web/.npmrc` 与基线 blob 完全相等、无新增第三方依赖、无 FFI/build.rs 变更为准。当前锁定依赖树本身沿用基线，非本轮新引入。

## 11. 回退与残留检查

- 本轮自建的全部 PostgreSQL 集群（手工 `pg-manual`、`pg-manual2`、`pg-hastype`、`pg-sqlstate`）均已执行 `pg_ctl -D <dir> -m fast -w stop`（rc=0），随后 `pg_ctl -D <dir> status` 实测均返回 **3**（未运行）；收尾 `ps -eo comm | grep -x postgres` 计数为 **`0`**（复核 `ps -eo pid,ppid,user,lstart,args | grep '[p]ostgres'` 无任何行）。
- 所有触及的 git 仓库均处于有效本地分支（无 detached HEAD）：
  - `/tmp/sec02-i1-02-v6/repo`：`refs/heads/sec02-verify-v6`，`HEAD = 1101790955cad0674a5d701a6641509a8b2c89da`，`git status --porcelain` = **0** 行（未 commit、未 push）。
  - `/tmp/sec02-i1-02-v6/bundle-clone`：`refs/heads/feat/i1-02-roles`，`HEAD = 1101790955cad0674a5d701a6641509a8b2c89da`，`porcelain` = 0 行。
  - `/tmp/sec02-i1-02-v6/patch-apply`：本地分支 `refs/heads/verify-patches`，`HEAD = b1b5332...`（`git apply --index` 的预期行为是将 8 补丁改动放入 index，故 `status --porcelain` 显示 12 条已暂存差异，`git write-tree` 恰为目标树 `52eded...`，属测试设计而非误改候选仓库）。
  - 交付 workspace `/workspace/hope_rust_traeteam1224-eo6cd0rq`：保持在原分支 `refs/heads/trae/agent-d5280f400fe79619`，仅新增本报告文件，未覆盖历史报告。
- 远端 ref 收尾复查仍为 `1101790955cad0674a5d701a6641509a8b2c89da`（`refs/heads/feat/i1-02-roles`），本人对远端零写入。回退方式仅为清理本沙箱 `/tmp/sec02-i1-02-v6` 临时目录与本报告文件，不涉及任何分支回滚。

---

**签署**：Security-02（供应链、配置与修复复验，独立只读复验；非作者/非修复人 DBA-01）
**结论**：**PASS（仅限 Security-02 本人负责范围；项 5 部署侧操作性风险已如实列为低危跟踪项 L6-01/L6-02，CI 侧实测不受阻）**
**绑定候选 SHA**：`1101790955cad0674a5d701a6641509a8b2c89da`
**绑定 UTC**：`2026-12-28T10:22:11Z`
