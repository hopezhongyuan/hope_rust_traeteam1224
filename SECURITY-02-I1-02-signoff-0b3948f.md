# Security-02 供应链、配置与迁移安全签核报告（I1-02 迁移 0002）

> 本报告仅为 Security-02 本人负责范围的独立结论，不替代 Security-01、独立 QA、DBA-02 的签核，也不构成 Hope 或用户的合并/发布/部署授权。

## 0. 签核单摘要

| 字段 | 内容 |
|---|---|
| 任务编号 | I1-02（Q-01），迁移 `0002_app_role_memberships.sql` |
| 仓库 / 分支 | `hopezhongyuan/hope_rust_traeteam1224` / `feat/i1-02-roles` |
| 候选 SHA（签核对象） | `0b3948f7b14079c6217817299c784b83a9720bc4`（已核对 `origin/feat/i1-02-roles` 指向同一 SHA） |
| 基线 / 父提交 | `b1b5332fd1a1416422b0cbbe33902e2522791dff`（`git rev-parse HEAD^` 实测一致） |
| 作者 / 修复人 | DBA-01（本人未参与实现或修复，符合回避要求） |
| 签核人 | Security-02（Team Agent ID `agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`），独立完成，未照抄 Security-01、DBA-01 或作者结论 |
| 本人结论 | **PASS（仅 Security-02 供应链、配置与迁移安全责任项）** |
| 高危 / 中危未关闭问题 | 0 / 0（低危跟踪项 5 项见第 8 节，均不阻断本次迁移候选；其中部署侧口令注入与 `pg_hba` 强制配置须在上线前由部署任务闭环） |
| 实测 UTC 区间 | `2026-12-28T04:04Z` 至 `2026-12-28T04:13:06Z`（集群全部停止确认于 `04:13:06Z`） |
| 签核 UTC | `2026-12-28T04:13:28Z` |
| 其他必备签核状态（非本人签署） | Security-01：待其独立报告；独立 QA：待其独立报告；独立 DBA：**作者 DBA-01 须回避，应由未参与实现的 DBA-02 对同一 SHA 签核**；Hope 放行/用户发布授权：另行取得 |

## 1. 环境与隔离数据说明

- **只读与零改动证据**：候选在独立临时目录 `/tmp/sec02-i1-02/repo` 匿名 clone（未改动 `/workspace/hope_rust_traeteam1224-eo6cd0rq` 工作副本，后者仍停在 `b1b5332` 且 `git diff HEAD --name-only` 为空）。复验结束后：
  - 候选克隆 `git diff HEAD --name-only | wc -l` = `0`，`git ls-files --others --exclude-standard | wc -l` = `0`；
  - 全程 `candidate` 分支未 commit、未 push、未触发远程 CI、未读取真实凭据、未触碰生产/预发。
- **H27 工具链预检**：先核验 `/tmp/hope-h27` 属主 `trae`、权限 `700`、非符号链接，脚本为团队预置文件（SHA256：`preflight.sh=5330aea18957a63acac37a55f437d7346ca13d48dcfd2907fcbc2416dcad6a8b`，`bootstrap.sh=8431178cbf29045bdbca153c8e0765bd9b53ae361ac7869ae92b8cc5cd099d21`，`pg-test.sh=ab2a32af1f0b791fed1163cad5e06eb84e3c0b9a1a6df59d08ac2d783d129004`）。执行 `bash /tmp/hope-h27/preflight.sh` **退出码 0，末尾输出 `H27_PASS`**：仅按团队规范从 Debian 官方签名源（`deb.debian.org` trixie main，`signed-by=/usr/share/keyrings/debian-archive-keyring.gpg`）下载工具到私有目录 `/tmp/hope-h27/root`，无 sudo、未改系统目录；离线 smoke `cargo fmt/clippy/test` 通过（1 个测试通过）；`pg-test.sh` 低权限角色事务回滚、约束拒绝和停库全部成功。每次后续命令显式 `. /tmp/hope-h27/env.sh`。
- **工具与版本（实测 `--version`）**：
  - OS：Debian GNU/Linux 13.7 (trixie) x86_64；Node `v22.23.4`；pnpm `10.12.4`；Python `3.13`；git `/usr/bin/git`。
  - Rust：`rustc 1.85.1 (4eb161250 2025-03-15)`、`cargo 1.85.1`、`clippy 0.1.85`、`rustfmt 1.8.0`，与 `rust-toolchain.toml` `channel = "1.85.1"` 及 `ci.yml` `RUST_VERSION: '1.85.1'` 精确一致（Debian 原生包非 rustup，编译时按 `env.sh` 使用私有 sysroot 链接参数）。链接器 `gcc 14.2.0`。
  - PostgreSQL：`postgres`/`pg_ctl`/`psql` 均为 **17.12（Debian 17.12-0+deb13u1）**，满足任务指定的 PG 17.12。
- **自建隔离集群（全部私有 Unix socket、`-h ''` 关闭 TCP、`--auth-host=reject`、目录权限 700、仅合成数据）**：

| 集群目录（均在 `/tmp/sec02-i1-02/`） | 端口（仅 socket 文件后缀，TCP 关闭） | 用途 | 初始超级用户 | 复验后状态 |
|---|---|---|---|---|
| `pg-main` | 55450 | 基线库 `mall_base`（0001+0002）、`mall verify` 基线与篡改复验 | `trae` | `pg_ctl stop` rc=0，`status` rc=3（未运行） |
| `pg-sql` | 55451 | `0002` SQL 级幂等、选项收敛、6 类越权预置角色拒绝、无 ADMIN 权限执行拒绝 | `trae` | 同上 |
| `pg-bin` | 55452 | 首次误用 cwd 下旧目录的诊断复现（只作用于该隔离库） | `trae` | 同上 |
| `pg-bin2` | 55454 | 真实 `mall migrate` 二进制全流程、部署前置（scram-sha-256/密钥注入）、RLS/权限/`INHERIT FALSE` 实证 | `trae` | 同上 |
| `pg-lowpriv` | 55453 | 低权限 CREATEROLE 执行者与无权限 CREATEROLE 负向路径 | `trae` | 同上 |

  - `pg-main` 实测 `SHOW listen_addresses;` 结果为空（TCP 关闭）；`pg-main` 上 `mall verify` 输出 `server=17.12 (Debian 17.12-0+deb13u1)`。
  - 停库复核命令：`for p in ...; do pg_ctl -D "$p/db" -m fast -w stop; pg_ctl -D "$p/db" status; done`，5 个集群 `stop` 均 rc=0、`status` 均 rc=3；最终 `ps -eo comm | grep -x postgres` 输出 `running_postgres_processes=0`。
- **构建产物**：`/tmp/sec02-i1-02/repo/target/debug/mall`，SHA256 = `c15c0c936f6d479cffc1f8c7d4b282931b3dfd598462422a1de2df2490e847db`（由上述 `web-check.sh` 构建，内嵌本次 `web/dist`）。迁移文件 `0002_app_role_memberships.sql` SHA256 = `4931fcb9d03a1055f3696f2219067a7778afd31b3b82d4407fc101bbcf71643d`（与 `mall_meta.schema_migrations.checksum` 一致）。
- **环境变量与命令口径说明（如实记录）**：
  1. 沙箱默认注入 `NPM_CONFIG_REGISTRY=https://registry.npmmirror.com`，会覆盖 `web/.npmrc`（README 已声明该优先级陷阱）。为与 CI `test "${registry}" = "https://registry.npmjs.org/"` 一致并保证供应链来源为官方 registry，运行 `web-check.sh` 时仅在命令环境中 `unset NPM_CONFIG_REGISTRY`（未改任何 `.npmrc` 或环境配置文件）；`web/` 内 `pnpm config get registry` 核实返回 `https://registry.npmjs.org/`。
  2. `/tmp/hope-h27/env.sh` 默认 `CARGO_BUILD_JOBS=1`；本机 5 核 / 9.8 GiB 内存，加载 `env.sh` 后导出 `CARGO_BUILD_JOBS=4`（仅编译并发度，不影响参数与测试口径）。
  3. `cargo fetch --locked` 使用沙箱配置的 sparse crates 索引镜像下载，**Cargo 按 `Cargo.lock` 内官方 crates.io `checksum` 逐个校验了全部 195 个第三方包**（`--locked` 且 fetch rc=0）；SQLx `tls-none` 运行期查询，不依赖外部数据库编译宏。
  4. 下文中退出码均指对应被测命令真实退出码（`psql` 退出码 `2` 表示连接/认证失败、`3` 表示 `ON_ERROR_STOP=1` 下 SQL 报错；`mall verify` 退出码 `3` 表示目录比对不一致，二者不混淆）。

## 2. 远程 CI 运行记录只读核验（CI run `52220745946`）

- 只读查询公开 GitHub REST API（无凭据）：`GET /repos/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52220745946/jobs?per_page=20`（curl rc=0）。
- 结果：`total_count = 4`，4 个 job 的 `run_id` 均为 `52220745946`，`head_sha` 均为 **`0b3948f7b14079c6217817299c784b83a9720bc4`**，`status=completed`，`conclusion=success`：
  1. `前端（install / gen:check / typecheck / lint / test / build）`（job id `161485856474`）
  2. `Rust（fmt / clippy / workspace test + 真库隔离集群）`（job id `161485856626`）
  3. `基线与契约校验（baseline / 生成物漂移）`（job id `161485856688`）
  4. `嵌入校验（web/dist 字节嵌入 mall 二进制）`（job id `161485856710`）
- 单 run 详情端点 `/actions/runs/52220745946` 一次请求返回 HTTP 非 2xx（`curl -f` rc=22），故 run 级 `head_branch`/`event` 未读取，仅以上述 jobs 接口直接证据为准（见第 9 节未执行/未完整获取项）。CI 绿仅为外部佐证，本报告全部结论均基于本人本地独立实测。

## 3. 重点 1：`db/migrations/0002_app_role_memberships.sql` 安全性 —— **PASS**

文件共 63 行（32 行非注释 SQL 主体）：1 个静态 `DO $app_role$ ... $app_role$` 块 + 7 条显式静态 `GRANT`。

### 3.1 静态检查（命令与输出）

- 去掉 `--` 注释行后扫描（Python `re.findall`）：`EXECUTE`=0、`format(`=0、`PASSWORD`=0、`md5`=0、`BEGIN;`/`COMMIT`/`ROLLBACK`=0、`pg_advisory`=0。
- 全部 SQL 标识符硬编码（`mall_app` 与 7 个 `mall_*` 名称固定），无动态 SQL 拼接、无外部输入变量、无口令/密钥字面量；不带事务控制语句（与迁移器按版本包裹事务约定一致，亦通过 `load_migrations` 禁止顶层事务语句检查）。引用 `pg_catalog.pg_roles` schema 限定。
- 对 `b1b5332..0b3948f` 全部新增行做密钥模式扫描（`PRIVATE KEY`/`OPENSSH`/`password=` 字面量/`postgres://user:pass@`）：无命中；`.env.example` 仅含非数据库占位键，无凭据。

### 3.2 幂等与选项收敛（真库实测）

**(a) 预置安全 `mall_app`（含口令）+ 预置错误成员选项收敛与重放**（`pg-sql` 上 0001 已应用）：

```bash
# 预置：CREATE ROLE mall_app LOGIN NOSUPERUSER ... PASSWORD '<合成口令>';
#       GRANT mall_jobs TO mall_app WITH ADMIN TRUE, INHERIT TRUE, SET FALSE;
# 随后不加 -1 普通 psql -f 重放 2 次，再用 psql -1 -f 单事务重放 1 次
```

- 三次重放退出码全部 `0`（重发重复 GRANT 时 PG 仅发 `NOTICE: role "mall_app" has already been granted membership in role "..." by role "trae"`）。
- 实测结果：`mall_app_membership_count=7`、`mall_app_bad_option_rows=0`（`mall_jobs` 从 `ADMIN TRUE/INHERIT TRUE/SET FALSE` 收敛回 `false/false/true`，证明 `GRANT ... WITH ADMIN FALSE, INHERIT FALSE, SET TRUE` 在 PG 17.12 会更新既有成员选项）、`password_unchanged=yes`（迁移不覆盖部署/既有口令）、`password_is_scram=t`。

**(b) 经 `mall migrate` 首次与二次执行**（独立集群 `pg-bin2`，库 `mall_dev`，`MALL_MIGRATIONS_DIR=/tmp/sec02-i1-02/repo/db/migrations`）：

- `--status` rc=0 列出 `pending 0001_baseline_v1_3` 与 `pending 0002_app_role_memberships`；`--dry-run` rc=0（`would apply 2 migration(s)`），执行后 `mall` schema 数仍为 `0`（只读无副作用）。
- 首次 `mall migrate` rc=0：stdout `applied 0001_baseline_v1_3 (checksum 320c69cd...)`、`applied 0002_app_role_memberships (checksum 4931fcb9..., 3 ms)`、`applied 2 migration(s)`。`mall_meta.schema_migrations` 恰 2 行，`checksum` 与 `sha256sum` 文件摘要完全一致（`0001=320c69cd...`、`0002=4931fcb9...`），`applied_by=trae`。
- 二次 `mall migrate` rc=0：`up to date at 0002_app_role_memberships`；`schema_migrations_count=2`；`pg_dump --schema-only`（剔除每次随机生成的 `\restrict`/`\unrestrict` 行后）前后 `cmp` 一致（`second_migrate_schema_dump_identical=yes`）。
- 迁移后角色与权限实测：`mall_app` 属性 `rolcanlogin=t, rolsuper=f, rolbypassrls=f, rolcreaterole=f, rolcreatedb=f, rolreplication=f, rolinherit=t, rolconnlimit=-1, rolvaliduntil IS NULL=t`；`rolpassword_is_null=t`；作为 member 的成员关系总数 `7`、`admin/inherit/set` 异常行数 `0`；`mall` 表上授予 `mall_app` 的直接 ACL 行数 `0`。`mall verify` rc=0（`9 roles … 7 role memberships`）。

### 3.3 错误路径 fail-closed（真库实测）

**(a) 预置 `mall_app` 带 6 类不安全属性时重放 0002**（每例在全新克隆库 `CREATE DATABASE <case> TEMPLATE tpl_0001` 中预建角色后执行 `psql -X -v ON_ERROR_STOP=1 -1 -f 0002_app_role_memberships.sql`）：

| 预置属性 | psql rc | 失败消息（关键片段） | 失败后 `mall_app` 作为 member 的成员关系行数 |
|---|---|---|---|
| `SUPERUSER` | 3 | `refusing to grant mall business roles to unexpected role "mall_app": expected LOGIN without SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION` | 0 |
| `NOLOGIN`（`CREATE ROLE mall_app NOLOGIN`，单独复核确认 `rolcanlogin=f`） | 3 | 同上 | 0 |
| `BYPASSRLS` | 3 | 同上 | 0 |
| `CREATEROLE` | 3 | 同上 | 0 |
| `CREATEDB` | 3 | 同上 | 0 |
| `REPLICATION` | 3 | 同上 | 0 |

任一属性不符都在 DO 块抛异常、后续 7 条 GRANT 完全不执行，无越权角色被授予成员关系。

**(b) 迁移执行者权限不足时执行 0002**（角色 `r_noadmin`：`LOGIN CREATEROLE`、非超级用户、非 7 个 `mall_*` 创建者且无其 ADMIN OPTION）：

- 在单事务内（`psql -1`）执行：rc=3，报错 `ERROR: permission denied to grant role "mall_admin"`；失败后 `mall_app_exists_after=0`、`member_rows=0`——`DO` 块里的 `CREATE ROLE mall_app` 随事务一并回滚，不留半成品角色。
- 对照实验（故意在事务外 autocommit 直接 `psql -f`）：rc=3，但 `mall_app_exists_after=1`、`member_rows=0`——证明 0002 的跨语句原子性来自迁移器的事务包裹（文件注释第 31 行已声明此契约），不能绕过 `mall migrate` 用 autocommit 方式执行。已记入低危跟踪项 L-3。
- 补充边界：预置 `mall_app` 若仅有 `rolinherit=false`、`rolconnlimit≠-1` 或 `rolconfig` 等 0002 未改写的属性差异，0002 不主动改写，但 `mall verify` 的角色属性严格比对（`role_attributes_equal` 含 `inherit`/`conn_limit`/`valid_until`）会拒绝（`verify_reports_mismatch_when_role_becomes_noinherit` 等集成测试在 `cargo test` 中全部通过；`rolconfig` 属基线声明不覆盖项，见 N-4，已在此如实提示）。

## 4. 重点 2：相对 `b1b5332` 依赖与配置零漂移 —— **PASS**

### 4.1 零漂移验证命令与退出码

```bash
cd /tmp/sec02-i1-02/repo
# 对显式路径逐一 git diff --exit-code（全部 exit=0 且 diff 字节数=0）：
# Cargo.toml, Cargo.lock, package.json, pnpm-lock.yaml, .npmrc, .github/workflows/ci.yml, ops/ci
# 以及实际被跟踪的位置：web/package.json, web/pnpm-lock.yaml, web/.npmrc
# 再用 glob pathspec 做合并核验（含所有 crate Cargo.toml 与工具链/配置）：
git diff --exit-code b1b5332fd1a1416422b0cbbe33902e2522791dff HEAD -- \
  ':(glob)**/Cargo.toml' ':(glob)**/Cargo.lock' ':(glob)**/package.json' \
  ':(glob)**/pnpm-lock.yaml' ':(glob)**/.npmrc' '.github/workflows/ci.yml' \
  'ops/ci' 'rust-toolchain.toml' '.cargo/config.toml' '.github/'
echo $?
```

- 上述逐一及合并命令退出码全部 **`0`**（diff 输出 0 字节）。
- 注：仓库根目录不存在 `package.json`、`.npmrc`（此前 I0-04 已把 `.npmrc` 移到 `web/.npmrc`），故同时验证了 `web/package.json`、`web/pnpm-lock.yaml`、`web/.npmrc` 和全部 `app/`、`crates/` 下 `Cargo.toml`（glob pathspec 非空覆盖，非“路径不存在导致的空 diff”）。
- 全量 `git diff --name-status b1b5332..HEAD` 仅 10 个文件：`README.md`、`app/mall/src/cli.rs`、`app/mall/src/verify.rs`、`app/mall/tests/migrate.rs`、`app/mall/tests/verify.rs`、`db/migrations/0002_app_role_memberships.sql`（新增）、`db/migrations/README.md`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py`、`docs/PROGRESS.md`。无锁文件、工作流、ops 脚本、`.cargo`、`rust-toolchain.toml`、`docs/baseline` 改动。

### 4.2 供应链来源与锁定完整性

- `Cargo.lock`：`[[package]]` 199 个，其中 195 个 `source = "registry+https://github.com/rust-lang/crates.io-index"` 且均带 `checksum`（余下 4 个为本地 workspace path 包 `mall`、`mall-adapters`、`mall-business`、`mall-domain`）；所有 `Cargo.toml` 中 `git =` 依赖 **0**；`cargo fetch --locked` rc=0（校验和核验通过）。
- `web/pnpm-lock.yaml`：`lockfileVersion: '9.0'`，含 `integrity:` 320 条；`web/.npmrc` 内容仅一行 `registry=https://registry.npmjs.org/`；`pnpm install --frozen-lockfile` 通过。
- `.github/workflows/ci.yml` 中全部 `uses:`（checkout、cache、setup-node、upload-artifact、pnpm/action-setup）固定到 40 位 commit SHA，`non_sha_pinned_uses=0`；`permissions: contents: read`。
- 无 git submodule、仓库内无符号链接（`git submodule status` 与 `find . -type l` 均为空）。

### 4.3 `contract-i1` 作业归属核验（确认非本分支遗漏）

- `git ls-remote --heads origin`：不存在名为 `contract-i1` 的分支；包含 `feat/i1-01-contract`（`62c05ea765f5217763289a1378f9987835da97f1`）、`feat/i1-02-roles`（`0b3948f...`）和 `main`（`b1b5332...`）。
- 只读 `git fetch origin feat/i1-01-contract` 后核实：
  - `git merge-base HEAD origin/feat/i1-01-contract` = **`b1b5332fd1a1416422b0cbbe33902e2522791dff`**（两条平行分支均从 `b1b5332` 拉出）。
  - `contract-i1` job、`ops/ci/check-i1-contract.sh`、`contracts/openapi/i1/**` 全部由 `feat/i1-01-contract` 分支**单独新增**；`b1b5332` 与 `0b3948f` 的 `.github/workflows/ci.yml` 字节相同，四组门禁均为 `web`、`baseline-contract`、`rust`、`embedded`。
- 结论：`feat/i1-02-roles` 不含 `contract-i1` 作业是平行分支未合并契约分支的正常拓扑，**不是本分支遗漏**，也不影响本分支相对 `b1b5332` 的 `ops/ci` 与 `ci.yml` 零漂移结论。远程 run `52220745946` 的 4 个成功 job 也恰好是这四组。

## 5. 重点 3：部署前置清晰度与可执行性 —— **PASS（附上线前闭环跟踪项）**

### 5.1 文档是否写清

- **口令由部署侧注入、仓库与迁移不含口令**：在 3 处明确写出——`README.md`「应用连接角色与成员关系」小节（“口令只能由部署侧从受控密钥服务注入（scram-sha-256），迁移与仓库不含任何口令”）、`0002` SQL 头注释第 15 行、`db/migrations/README.md` 第 6 行；`docs/PROGRESS.md` 同步声明。
- **`pg_hba` 不得对 `mall_app` 用 `trust`**：`README.md`（“`pg_hba` 不得对 `mall_app` 使用 `trust`”）与 `0002` SQL 第 16 行均显式声明。
- **迁移执行者权限要求**：README 的 N-3 小节写明了低权限 CREATEROLE 执行者迁移与 `mall verify` 的关系（`B2B-Verify.sql` 按 B.3 要求测试超级用户执行，低权限同用户 verify 在脚本 RLS 处失败 exit 1）；`B2B-Schema.sql` 头注释写有 `run once as isolated schema owner with CREATEROLE`；但 **0002 本身 `GRANT` 所需的 `ADMIN OPTION` 前提未在 README/`db/migrations/README.md` 集中写成显式清单**（记入低危 L-2）。

### 5.2 在 PG 17.12 上实测可执行且 fail-closed（真实 `mall` 二进制 + 真实口令认证）

在 `pg-bin2`（`mall migrate` 已由 `trae` 完成 0001+0002）上将 `pg_hba.conf` 首行设为 `local all mall_app scram-sha-256` 并 `pg_ctl reload`（`pg_hba_file_rules` 核实第 1 行 `auth_method=scram-sha-256, error=NULL`；服务器 `password_encryption=scram-sha-256`、`log_statement=none`）：

| 检查项 | 命令要点 | 实际退出码与关键输出 | 预期与实际判定 |
|---|---|---|---|
| 迁移后未注入口令 | `psql -X -w -U mall_app ... -c 'SELECT 1;'` | rc=`2`，`fe_sendauth: no password supplied`（`rolpassword_is_null=t`） | 符合：未注入即无法登录 |
| 未注入时拿正确备用口令登录 | `PGPASSWORD="$SYNTHETIC_SECRET" psql -X -w ...` | rc=`2`，认证失败 | 符合：`rolpassword=NULL` 不被任何口令匹配 |
| 注入错误口令 | `PGPASSWORD='Wrong-Synthetic-Pass-999' psql -X -w ...` | rc=`2`，`FATAL: password authentication failed for user "mall_app"` | 符合：拒绝且无泄露 |
| 部署侧从受控环境注入口令 | `printf "ALTER ROLE mall_app PASSWORD :'pw';\n" \| psql -U trae -v pw="$SYNTHETIC_SECRET" -f -` | rc=`0`；`password_stored_as_scram=t`（`substring(rolpassword from 1 for 13)='SCRAM-SHA-256'`，未打印哈希或明文） | 符合：注入后以 SCRAM 验证器存储 |
| 注入后正确口令登录 | `PGPASSWORD="$SYNTHETIC_SECRET" psql -X -w -U mall_app ... -c 'SELECT session_user, current_user;'` | rc=`0`，输出 `mall_app\|mall_app` | 符合：scram-sha-256 认证成功 |
| 注入口令后目录基线仍吻合 | `mall verify`（`PGUSER=trae`） | rc=`0`（口令不在目录基线内，符合 N-4 声明） | 符合 |
| `mall_app` 不能执行迁移 | `PGUSER=mall_app PGPASSWORD=... mall migrate` | rc=`1`，`detect version table: ... permission denied for schema mall_meta` | 符合：应用连接角色与迁移执行者隔离 |

（测试所用口令为 Python `secrets.token_urlsafe(24)` 生成的随机合成串，仅存在于内存与单次环境变量中，报告不记录其值；测试后已 `unset`。）

### 5.3 `mall_app` 权限最小化、RLS 与 `INHERIT FALSE` 真机实证

在 `pg-bin2` 的 `mall_dev` 中插入合成数据（2 个 `companies`、2 个 `users`、2 个 `buyers`：`b1` 归属 `u1`、`b2` 归属 `u2`），以 `mall_app` 经 `scram-sha-256` 连接执行：

- **未 `SET ROLE`（默认 fail-closed）与越权负例**（全部 `psql` rc=1 且 `ON_ERROR_STOP=1`，报 `ERROR`）：
  - `SELECT count(*) FROM mall.buyers;` → `permission denied for schema mall`
  - `SET ROLE pg_monitor;` → `permission denied to set role "pg_monitor"`
  - `SET ROLE trae;` → `permission denied to set role "trae"`
  - `CREATE ROLE esc_role;` → `permission denied to create role`
  - `ALTER ROLE mall_app SUPERUSER;` → `permission denied to alter role`
  - `CREATE TABLE mall.esc_table(id int);` → `permission denied for schema mall`
  - `GRANT mall_buyer TO r_grant_target;`（`mall_app` 直接授予他人）→ `permission denied to grant role "mall_buyer"`（`admin_option=false` 生效）
  - 会话内 `SET ROLE mall_buyer; GRANT mall_buyer TO r_grant_target;`（切到业务角色后再授予他人）→ `ERROR: permission denied to grant role "mall_buyer"`（psql 脚本 rc=3，仍拒绝）
- **RLS 正向与跨租户负向**：
  - `BEGIN; SET LOCAL ROLE mall_buyer; SET LOCAL app.user_id='<u1>'; SET LOCAL app.buyer_id='<b1>'; SELECT count(*), string_agg(id) FROM mall.buyers;` → 仅见 `1` 行且恰为 `<b1>`；`COMMIT` 后 `current_user` 恢复为 `mall_app`，紧接着无 `SET ROLE` 查询 `mall.buyers` 再次 `permission denied for schema mall`（rc=1）——证明 `SET LOCAL` 事务级隔离与权限回落正确。
  - 跨租户伪造（`app.user_id='<u1>'` 但 `app.buyer_id='<b2>'`）：返回行数 `0`（`self_buyer` 策略要求 `user_id` 与 `buyer_id` 同时匹配）。
  - `SET LOCAL ROLE mall_command` 后查询 `mall.buyers`：返回 `2` 行（`coordinated` 策略 `USING(true)` 生效，印证 `mall_command` 为高可见面角色）。
- **`INHERIT FALSE` 必要性反证（在隔离库篡改并恢复）**：
  - 基线（`inherit=false`）：`mall_app` 不 `SET ROLE` 查询 `mall.buyers` → rc=1 拒绝。
  - 篡改 `GRANT mall_command TO mall_app WITH ADMIN FALSE, INHERIT TRUE, SET TRUE;`：**不 `SET ROLE`** 直接以 `mall_app` 查询 `mall.buyers` → **rc=0 返回全部 `2` 行**（越权读取发生），同时 `mall verify` **rc=3**（`inherit_option=true` 被检出）。
  - 恢复 `INHERIT FALSE`：不 `SET ROLE` 查询再次 rc=1 拒绝，`mall verify` 恢复 rc=0。

### 5.4 迁移执行者权限实证与角色隔离

- 低权限 CREATEROLE 执行者 `lowpriv`（`NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS NOREPLICATION`）在独立集群 `pg-lowpriv` 运行 `mall migrate`（`PGUSER=lowpriv`）：
  - rc=`0`，成功 `applied 0001_baseline_v1_3` 与 `applied 0002_app_role_memberships`（`applied 2 migration(s)`）。
  - PG 17.12 自动产生 **8 条** `mall_* → lowpriv` 自动成员关系（含 `mall_app → lowpriv`；`admin_option=true, inherit_option=false, set_option=false`，grantor=初始超级用户 `trae`），实测计数 `auto_memberships_lowpriv=8`；另有 **7 条** `mall_* → mall_app`（`grantor=lowpriv, admin=false, inherit=false, set=true`），计数 `7`。
  - 以测试超级用户 `trae` 运行 `mall verify`：**rc=0**（`9 roles … 7 role memberships`，自动成员关系按 N-3 精确 8 条规则归一）。
  - 双向角色隔离：`mall_app` 执行 `SET ROLE lowpriv` → `permission denied to set role "lowpriv"`（rc=1）；`lowpriv` 执行 `SET ROLE mall_app` → `permission denied to set role "mall_app"`（rc=1，因自动成员关系 `set_option=false`）。迁移执行者与应用连接角色互不拥有 `SET ROLE` 通道。
- 非创建者 CREATEROLE（`r_other`，对 `mall_*` 无 ADMIN）运行 `mall migrate`：rc=1 失败，`mall` 业务表数 `0`（0001 在 `role ... already exists` 处回滚，未建业务表）。单独对 0002 的无 ADMIN CREATEROLE 拒绝与完整回滚见 3.3(b)。
- 结论：0002 的口令注入与 `pg_hba` 禁 `trust` 前置**写得清楚且实测可执行**；迁移执行者需 `SUPERUSER` 或 `CREATEROLE` + 7 个 `mall_*` 的 `ADMIN OPTION`（PG 17 下同一执行者连跑 0001+0002 自动满足），且低权限执行者跑完迁移后须由测试超级用户运行 `mall verify`（与 README N-3 一致）。`ops/deploy`、`ops/runbooks`、`ops/compose`、`db/bootstrap` 当前均只有空 `.gitkeep`，部署侧自动化落地属于后续部署任务范围（作者已在 PROGRESS L194 声明），列为低危跟踪 L-1（上线前必闭环）。

## 6. 重点 4：`expected_catalog.txt` 与 `regenerate_expected_catalog.py` 一致性及 fail-closed —— **PASS**

### 6.1 只读脚本重新生成与提交清单字节比对

脚本静态审查：只连接 PG 17（`int(version[0][0]) // 10000 != 17` 则 `SystemExit` 非零退出）；所有查询均为写死的 `SELECT`（`psql -X -q --csv -t -v ON_ERROR_STOP=1 -c`），会话强制 `PGOPTIONS` 追加 `-c search_path=pg_catalog`，无写库 SQL、无仓库写文件动作；非 17、缺 `mall` schema、表 owner 数与表数不一致或 psql 返回非 0 均直接报错退出。

在两套独立真库（PG 17.12、私有 socket、TCP 关闭、初始超级用户均为 `trae` 以对应基线属主 `schema_owner`）执行：

```bash
PGHOST=/tmp/sec02-i1-02/pg-main/sock PGPORT=55450 PGUSER=trae PGDATABASE=mall_base \
  python3 db/verify/regenerate_expected_catalog.py > /tmp/sec02-i1-02/regen1.txt
cmp -s /tmp/sec02-i1-02/regen1.txt db/verify/expected_catalog.txt
# 另在由真实 mall migrate 二进制完成 0001+0002 的 pg-bin2 / mall_dev 库上再跑一次：
PGHOST=/tmp/sec02-i1-02/pg-bin2/sock PGPORT=55454 PGUSER=trae PGDATABASE=mall_dev \
  python3 db/verify/regenerate_expected_catalog.py > /tmp/sec02-i1-02/regen-bin2.txt
cmp -s /tmp/sec02-i1-02/regen-bin2.txt db/verify/expected_catalog.txt
```

- 两套库上脚本 rc 均为 `0`，`cmp` 均**完全一致**（`BYTE_IDENTICAL=YES`、`bin2_regen_byte_identical=yes`）。
- 文件大小均为 **`182269` 字节**；两者 SHA256 均为 **`8ffc0b20abd9d507ecd34e50560169b43ad33193eb103ba085f9cb40a2342ae3`**，与提交内 `db/verify/expected_catalog.txt` 逐字节相等。
- 提交 diff 核实：相对 `b1b5332` 清单数据行仅新增 `role mall_app true false ... true -1 -`、7 条 `role_membership mall_* mall_app trae false false true`，并将 `roles` 8→9、`role_memberships` 0→7（其余变更均为说明头注释）；与 0002 实际效果完全对应，无夹带放宽（`mall_app` 未被加 `superuser`/`bypass`/`createrole` 等权限，7 条成员均 `false/false/true`）。

### 6.2 脚本与 Rust 清单解析 fail-closed 实测与用例

- 脚本负例实测：
  - 指向不存在 socket 端口 `PGPORT=55459`：`python3 db/verify/regenerate_expected_catalog.py` **rc=1**，报 `RuntimeError: psql failed (2): ...`（`ON_ERROR_STOP=1` 与 Python 异常均 fail-closed）。
  - 连到无 `mall` schema 的 `PGDATABASE=postgres`：**rc=1**，输出 `regenerate_expected_catalog: expected exactly schema mall, got []`。
- Rust 解析器 `parse_expected_catalog`（`app/mall/src/verify.rs`）静态审查与已执行单测：
  - 拒绝 NUL 字节、非法反斜杠转义、悬空反斜杠、非 `true/false` 布尔值、非整数/负整数计数、`role` 字段数≠11、`role_membership` 字段数≠7、重复 header/重复表/重复 `role_membership` 行、未知记录 key、缺失 header、`schema` 非 `mall` 或 `schemas != 1`、所有 header 计数与实际条目数不一致、缺 `table_owner` 或引用未知表、`rls_enabled`/`rls_forced`≠表数。
  - `role_membership` 解析后存入 `BTreeSet` 并对重复插入返回 `Err`；布尔字段在成员匹配时逐字段精确比对，无宽松转换。
  - 对应单元测试 `parse_accepts_minimal_manifest_and_rejects_bad_input`、`manifest_escape_roundtrip_preserves_literals` 及 `app_role_memberships_are_strict_except_env_grantor` 均在本次 `cargo test --workspace --locked` 中通过（mall 单元 76/76 通过，退出码 0）。
- grantor 归一安全性复核：`env_grantors` 仅含初始超级用户（bootstrap OID 10 角色）、verify 当前连接用户 `current_user`、统一对象属主 `uniform_live_owner`；`role/member` 与三个选项必须完全相同，且只允许“基线 grantor=基线属主、live grantor ∈ env_grantors”这一种差异。比对采用计数先校验 + 一对一消费（`unmatched_live.remove(index)`），不会把重复行吞掉（下节第 4 类探针已在真库实证）。

## 7. 重点 5：回归真实退出码与 `check-embedded` 负例 —— **PASS**

### 7.1 三项指定回归真实执行结果

均在 `/tmp/sec02-i1-02/repo`（HEAD=`0b3948f`）中执行，加载 `/tmp/hope-h27/env.sh`（PG 17.12 在 `PATH`，`CARGO_BUILD_JOBS=4`，`NPM_CONFIG_REGISTRY` 在命令环境 unset）：

| 命令 | 真实退出码 | 关键输出 / 用例统计 |
|---|---|---|
| `bash ops/ci/web-check.sh` | **0** | `web-check: ALL GATES PASSED`；`pnpm install --frozen-lockfile` OK；`gen:check` OK（`api.d.ts / extensions.d.ts 与契约一致`、`tokens.css 与基线一致`）；`tsc --noEmit`、ESLint 通过；Vitest `Test Files 10 passed (10)`、`Tests 106 passed (106)`；Vite 生产构建通过；`cargo fmt --all --check`、`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；内含 `cargo test` 130 通过；`check-embedded: OK (11 web/dist files embedded in .../target/debug/mall)` |
| `bash ops/ci/check-baseline.sh` | **0** | `sha256sum --strict -c SHA256SUMS` 与 `BL-1/B2B-BL1.sha256` 全 `OK`；文件清单一致，`check-baseline: OK (37 files)` |
| `cargo test --workspace --locked`（单独再跑一次取独立退出码） | **0** | `mall` 单元 **76 passed**；`tests/migrate.rs` **14 passed**（14.98s）；`tests/skeleton.rs` **9 passed**；`tests/verify.rs` **28 passed**（32.12s）；`mall_adapters` **1**、`mall_business` **1**、`mall_domain` **1**；doc-tests 0；合计 **130 passed, 0 failed** |

- 运行测试期间无跳过真库（测试内 `initdb`/`pg_ctl`/`psql` 均在私有目录起真实 PG 17.12，每个测试独立 socket 目录所以固定端口后缀不冲突；缺库会直接 panic 失败而非跳过）。
- 注：Rust 单元 `76 + 14 + 9 + 28 + 1 + 1 + 1 = 130` 与 `docs/PROGRESS.md` 记载一致；`migrate.rs` 14 个含新增 `replaying_0002_is_idempotent_and_converges_tampered_options`，`verify.rs` 28 个含新增 `verify_reports_mismatch_when_app_role_memberships_drift`。

### 7.2 `check-embedded` 正向与负例实测

正向：`bash ops/ci/check-embedded.sh target/debug/mall web/dist` → **rc=0**，输出 `check-embedded: OK (11 web/dist files embedded in target/debug/mall)`。

负例：为遵守“不改仓库/基线文件”，全部在 `/tmp/sec02-i1-02/neg-embedded-run/` 下对 `web/dist` 的**临时副本**做篡改（原仓库 `web/dist` 未动）：

| 负例 | 构造方式 | 退出码 | stderr 首行（定位） |
|---|---|---|---|
| 混入 0 字节资源 | 副本中加入空文件 `empty-marker.txt` | **1** | `check-embedded: empty asset files are not accepted: empty-marker.txt` |
| 多出未嵌入的新文件 | 副本中加入 4096 字节随机内容文件 `assets/not-embedded.bin` | **1** | `check-embedded: missing embedded assets: assets/not-embedded.bin` |
| 既有资源字节被篡改 | 副本内 `admin.html` 第 11 字节异或 `0xff` | **1** | `check-embedded: missing embedded assets: admin.html` |
| `dist` 目录为空 | 传入空目录 | **1** | `check-embedded: no files under .../empty_dist` |
| 二进制不存在 | 传入不存在的 binary 路径 | **1** | `check-embedded: missing binary .../no-such-mall-binary` |
| `dist` 目录不存在 | 传入未创建的目录路径 | **1** | `check-embedded: missing dist directory .../never-created-dist` |

6/6 负例均拒绝且非零退出。

## 8. 重点 6：成员关系篡改复验（真实 `mall verify` 二进制） —— **PASS**

环境：`pg-main` 的 `mall_base`（由 PG 17.12 执行 0001+0002 构建），直接运行真实二进制 `/tmp/sec02-i1-02/repo/target/debug/mall verify`（`PGHOST` 指向私有 socket 目录、`PGPORT=55450`、`PGUSER=trae`、`PGDATABASE=mall_base`）。

每次用例执行流程严格为：`篡改 SQL` → 运行 `mall verify` 记录退出码与 stderr → `还原 SQL` → 再运行一次 `mall verify` 确认恢复 `exit=0`（确保每条用例相互独立、结论只由该次篡改引起）。

### 8.1 三类必测及扩展（共 8 组严格断言用例 + 1 组重复 grantor 真库探针，全部通过）

| # | 类别 / 用例 | 篡改 SQL | `mall verify` 退出码 | 关键 stderr 定位（实际输出） | 还原后 `mall verify` |
|---|---|---|---|---|---|
| 1a | 多一条（业务角色间） | `GRANT mall_supplier TO mall_buyer;` | **3** | `role membership count: expected 7, found 8`；`unexpected role membership: mall_supplier -> mall_buyer (grantor trae, admin_option=false, inherit_option=true, set_option=true)` | exit **0** |
| 1b | 多一条（给 `mall_app` 授 `pg_monitor`） | `GRANT pg_monitor TO mall_app;` | **3** | `role membership count: expected 7, found 8`；`unexpected role membership: pg_monitor -> mall_app (...)` | exit **0** |
| 1c | 多一条（给 `mall_app` 授数据全权预置角色） | `GRANT pg_read_all_data TO mall_app;` | **3** | `role membership count: expected 7, found 8`；`unexpected role membership: pg_read_all_data -> mall_app (...)`（`pg_read_all_data` 属预置白名单不出现在 `roles` 中，仍被成员关系比对精准拦截） | exit **0** |
| 2a | 缺一条 | `REVOKE mall_jobs FROM mall_app;` | **3** | `role membership count: expected 7, found 6`；`missing role membership: mall_jobs -> mall_app (...)` | exit **0** |
| 2b | 缺两条 | `REVOKE mall_buyer FROM mall_app; REVOKE mall_finance FROM mall_app;` | **3** | `role membership count: expected 7, found 5`；`missing role membership: mall_buyer -> mall_app` 及 `missing role membership: mall_finance -> mall_app` 各一条（数量与实际缺失完全对应） | exit **0** |
| 3a | 三选项篡改：`admin_option` | `GRANT mall_jobs TO mall_app WITH ADMIN TRUE, INHERIT FALSE, SET TRUE;` | **3** | 恰好 2 条 issue：`missing role membership: mall_jobs -> mall_app (grantor trae, admin_option=false, inherit_option=false, set_option=true)` 与 `unexpected role membership: mall_jobs -> mall_app (grantor trae, admin_option=true, inherit_option=false, set_option=true)`（无计数误报） | exit **0** |
| 3b | 三选项篡改：`inherit_option` | `GRANT mall_command TO mall_app WITH ADMIN FALSE, INHERIT TRUE, SET TRUE;` | **3** | 恰好 2 条 issue：`missing ... mall_command -> mall_app (... inherit_option=false ...)` 与 `unexpected ... mall_command -> mall_app (... inherit_option=true ...)`；且此时已实证 `mall_app` 不 SET ROLE 即读到全表（见 5.3） | exit **0** |
| 3c | 三选项篡改：`set_option` | `GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET FALSE;` | **3** | 恰好 2 条 issue：`missing ... (grantor trae, admin_option=false, inherit_option=false, set_option=true)` 与 `unexpected ... (grantor trae, admin_option=false, inherit_option=false, set_option=false)` | exit **0** |

- 8/8 用例 `verdict_pass=yes`（退出码恰为 3、所需定位子串全部命中），8/8 还原后基线 `mall verify` 退出码全部恢复 `0`。

### 8.2 额外探针：同 `(role, member)` 不同 grantor 的重复行（作者声明“仅单测覆盖、真库造不出”的路径）

在 `pg-main` 上实测构造（事后已完整清理并恢复 `mall verify` rc=0）：

```sql
CREATE ROLE verifier SUPERUSER LOGIN;               -- 独立环境超级用户（非 mall_*）
GRANT mall_jobs TO verifier WITH ADMIN OPTION;      -- 使 verifier 获得 mall_jobs 的 ADMIN
GRANT mall_jobs TO mall_app GRANTED BY verifier;    -- 显式指定另一 grantor
```

- PG 17.12 实际结果：`GRANT ROLE` 成功，`pg_auth_members` 中同时出现两行 `mall_jobs → mall_app`：
  - `mall_jobs | mall_app | trae     | f | f | t`（原基线行）
  - `mall_jobs | mall_app | verifier | f | t | t`（第二 grantor 行，因未显式 `WITH` 而按角色 `rolinherit` 默认带 `inherit_option=true`；另有辅助行 `mall_jobs | verifier | trae | t | t | t` 与新角色 `verifier`）
  - 即 `(mall_jobs → mall_app)` 行数 = **2**。这说明 DBA-01 在 `docs/PROGRESS.md` L194 所写“同一 role/member、另一 grantor 的重复行在 PG 17.12 无法用 `GRANT` 构造（实测只发 NOTICE、不新增行）”**不准确**：不加 `GRANTED BY` 的普通重授只发 NOTICE 不增行，但授予第二角色 ADMIN 后显式 `GRANTED BY <role>` 可以构造不同 grantor 的并存行。
- 随后以 `trae` 运行真实 `mall verify`：**exit = 3**，输出 `role membership count: expected 7, found 9`，并把 `mall_jobs -> mall_app (grantor verifier, ...)` 与 `mall_jobs -> verifier (grantor trae, ...)` 分别逐条报为 `unexpected role membership`，另报出多余角色 `verifier`——证明一对一消费与计数校验未被 grantor 差异绕过。
- 清理：`REVOKE ... GRANTED BY verifier`、`REVOKE mall_jobs FROM verifier`、删除多余 `verifier` 角色后，`mall verify` 输出 `OK (... 9 roles ... 7 role memberships)`，**exit = 0**。
- 该问题属于非基线进度说明文字表述偏差，**安全拦截实测有效**，记为低危跟踪 L-4，不影响本次 PASS 结论。

## 9. 低危跟踪项（5 项）

| 编号 | 等级 | 问题 / 观察 | 影响与边界 | 责任人 | 关闭条件 / 建议 | 本次是否阻断 |
|---|---|---|---|---|---|---|
| L-1 | 低（上线前必关闭） | 部署侧口令注入与 `pg_hba` 非 trust 尚无落地模板/脚本：`ops/deploy`、`ops/compose`、`ops/runbooks`、`db/bootstrap` 仅有空 `.gitkeep` | 0002 迁移本身已强制 `rolpassword=NULL` 并在注释与 README 写明要求，但若后续部署遗漏配置，在非 trust 下仅表现为 `mall_app` 连不上（可用性受阻），而一旦误配 `trust` 则会在无口令下可登录。安全规则目前靠文档与评审约束 | 部署运维主副岗（DBA-02 / PM-02）+ DBA-01 | 后续部署任务提供 `mall_app` 专属 `scram-sha-256`（明确禁 `trust`）的 `pg_hba` 片段、密钥管理服务注入流程与回滚步骤，并在预发隔离环境实测无口令拒绝/正确口令通过 | 否（不属本迁移代码范围；**任何环境部署前必须完成**） |
| L-2 | 低（文档） | 0002 迁移执行者权限清单未在 README / `db/migrations/README.md` 集中写明 | 实测执行 0002 须 `SUPERUSER` 或 `CREATEROLE` + 7 个 `mall_*` 的 `ADMIN OPTION`（同一执行者连跑 0001 自动获得）；非创建者 CREATEROLE 单独跑 0002 会在 GRANT 处 `permission denied`（`mall migrate` 下整体回滚）；低权限执行者还须请超级用户代跑 `mall verify` | DBA-01 | 在 `db/migrations/README.md` 与 README 迁移节补充执行者权限与“低权限迁移 + 超级用户 verify”要求 | 否（行为本身 fail-closed） |
| L-3 | 低（操作手册） | `MALL_MIGRATIONS_DIR` 未写入 README/`cli.rs` USAGE，默认 `db/migrations` 相对当前工作目录；0002 原子性依赖迁移器事务包裹 | 本人实测：在库仅有 `0001` 时，若从含旧版 `db/migrations`（`b1b5332`）的 cwd 运行 `mall migrate`，它只处理 `0001` 并报 `up to date at 0001`，需运行 `mall verify` 才能发现 `mall_app` 缺失（`mall verify` 实测 exit 3 准确报出 7 条缺失成员与缺 `mall_app` 角色）；库已含 `0002` 时从旧 cwd 跑会 fail-closed 报 `applied migration 0002_app_role_memberships is missing on disk`（rc=1）。另若绕过迁移器用 autocommit `psql -f`（不带 `-1`）由无权限角色执行，GRANT 失败后已创建的 `mall_app` 会残留（0 成员关系），下次有权限执行者重跑会复用该预置角色 | DBA-01 | runbook 要求固定 `MALL_MIGRATIONS_DIR` 为发布包内绝对路径（或先 `cd` 发布根目录）、只经 `mall migrate`（或显式 `psql -1`）执行、每次迁移后立即跑 `mall verify` | 否 |
| L-4 | 低（记录准确性） | `docs/PROGRESS.md` L194 称“同一 role/member、另一 grantor 的重复行在 PG 17.12 无法用 GRANT 构造（只发 NOTICE、不新增行）”与实测不符 | 实测 `GRANT ... GRANTED BY verifier` 可生成同 `(role, member)` 第二行；已实测 `mall verify` exit 3 且逐条定位两条多余行（见 8.2）。安全拦截无缺陷，仅状态记录口径不准 | DBA-01 | 修正后续进度/交接说明文字（注明需经 `GRANTED BY` 且前置 ADMIN 授权，真库已实测 exit 3） | 否 |
| L-5 | 低（跨岗知会，Q-01 设计固有边界） | `mall_app` 对全部 7 个业务角色（含 `mall_admin`、`mall_command`）均有 `set_option=true` | 已实测 `SET LOCAL ROLE mall_command` 可看到全部行（`coordinated USING(true)`）。符合 Q-01 冻结设计，但意味着业务后端在未来接入数据库连接时，**角色映射必须完全由服务端基于已认证会话身份决定**，不得将请求参数/Header 中的角色名直接拼接进 `SET LOCAL ROLE`（既有越权也有标识符注入风险） | Security-01 + Rust 业务集成岗（后续接入任务） | 在后续业务连接池/RLS 接入任务中强制服务端固定角色白名单映射、用参数化 `set_config` 或校验后的静态角色名执行 `SET LOCAL ROLE`，并由 Security-01 与 QA 覆盖跨角色负例 | 否（本次尚无业务路由接入 `mall_app`） |

## 10. 未执行项及原因

1. **真实生产/预发环境的口令注入与 `pg_hba` 配置执行**：越权且团队规范明确禁止触碰生产/读取真实凭据；作者亦声明部署侧实现不在本轮范围（`docs/PROGRESS.md` L194）。已在隔离 PG 17.12 合成集群上以真实 scram-sha-256 机制等价实测。
2. **重新触发或远程重跑 GitHub Actions / `contract-i1` 脚本**：用户与团队规范明确禁止触发远程 CI。`contract-i1` 的脚本 `ops/ci/check-i1-contract.sh` 不在本候选树中（属于平行分支 `feat/i1-01-contract` 独有文件），不应在本分支执行。既有 run `52220745946` 仅做匿名只读 jobs API 查询；单 run 详情端点一次请求返回 HTTP 非 2xx（curl rc=22），故 run 级 `head_branch`/`event` 字段未获取（4 个 job 的 `run_id`、`head_sha`、`status`、`conclusion` 均已直接核实）。本人未在沙箱真跑 GitHub Actions runner（本地以 `web-check.sh` 等同一脚本实测）。
3. **以低权限 CREATEROLE 同用户运行 `mall verify` 预期通过的场景**：不执行“应通过”断言，因冻结 B.3 要求 `B2B-Verify.sql` 以测试超级用户执行；仓库测试已断言同用户低权限 verify 在 RLS 处失败 exit 1（`verify_passes_for_low_privilege_createrole_executor...` 在本次 `cargo test` 中通过）。本人另行实测了“低权限 CREATEROLE 迁移 + 超级用户 verify”正向组合（exit 0）。
4. **覆盖率百分比（如 ≥80% 工具度量）与性能压测数值**：本任务未要求压测，沙箱 H27 工具链未预装 `cargo-llvm-cov` 等覆盖率工具，未安装额外未获授权工具、未以静态估算冒充实测百分比。改动涉及的核心比对与成员匹配逻辑已由 130 个 Rust 测试（含针对 0002 的新增正负向单测与真库集成测试）及本报告 8+1 组真机篡改实测覆盖。
5. **角色密码 / `rolconfig` / 视图序列 / 新 schema / 扩展等 N-4 声明的不覆盖维度之“拦截能力”**：基线文件与 README 已明确声明这些不在 `mall verify` 覆盖范围（本轮不实现），本人未将其伪装为已覆盖通过；其中 `mall_app` 密码认证行为已单独在 5.2 节实测通过。

## 11. 复验与回归汇总（供 Hope 汇总）

- 签核候选 SHA：`0b3948f7b14079c6217817299c784b83a9720bc4`（`0b3948f7b14079c6217817299c784b83a9720bc4` 二进制构建测试同一源码树）。
- 本人独立执行的测试规模与退出码汇总：
  - H27 `preflight.sh`：1 次，rc=0（smoke 1 测试通过、低权限事务回滚与停库通过）。
  - `web-check.sh`：1 次，rc=0（Vitest 10 文件 / 106 用例通过，Rust 130 用例通过，`check-embedded` 11 文件通过）。
  - `check-baseline.sh`：1 次，rc=0（37 基线文件 SHA256 与清单全过）。
  - `cargo test --workspace --locked`（独立调用）：1 次，rc=0，130 通过 / 0 失败。
  - `check-embedded` 正/负向：1 正（rc=0）+ 6 负（全部 rc=1 拒绝）。
  - `regenerate_expected_catalog.py`：2 次正向（rc=0 且字节与提交清单完全一致）+ 2 次负向（坏端口、无 `mall` schema，均 rc=1）。
  - 迁移与角色负向 SQL 测试：6 类预置不安全角色属性（均 psql rc=3 拒绝、0 成员副作用）+ 无 ADMIN CREATEROLE（事务内拒绝且 `mall_app` 完整回滚）+ `mall_app` 8 类直接越权/授角色/迁移执行负例（均 permission denied）+ 3 类跨租户/回落检查（0 行或恢复拒绝）+ 低权限/非创建者 CREATEROLE `mall migrate`（正向 rc=0 与负向 rc=1）。
  - `mall verify` 篡改测试：8 组断言用例全部 exit 3 且定位精确、还原后 8 次全部恢复 exit 0；另 1 组同 `(role, member)` 双 grantor 探针 exit 3、清理后 exit 0。
- 自建集群清理：5 个自建集群全部 `pg_ctl stop` 成功（rc=0）、`status` rc=3（未运行），`ps -eo comm` 确认运行中的 `postgres` 进程数为 **0**。
- 代码/基线完整性：候选克隆与工作区均无任何已跟踪文件改动（`git diff HEAD --name-only` 为空）、无未跟踪测试残留写入源码树（`git ls-files --others --exclude-standard` 在候选克隆中为 0）；本报告文件是唯一写入 `/workspace/hope_rust_traeteam1224-eo6cd0rq` 的新增交付文件，未改任何既有代码或基线文件。未 push、未触发远程 CI、未部署。

**Security-02 独立结论：对候选 `0b3948f7b14079c6217817299c784b83a9720bc4`，本人在供应链、配置与迁移安全复验责任范围内的结论为 PASS。**
签核人：Security-02（`agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`） · UTC：`2026-12-28T04:13:28Z`
