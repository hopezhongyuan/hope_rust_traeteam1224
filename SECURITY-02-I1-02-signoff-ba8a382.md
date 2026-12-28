# Security-02 供应链、配置与迁移安全签核报告（第三轮候选 ba8a382）

> **结论：PASS（仅限 Security-02 供应链、配置与迁移安全责任范围，附低危跟踪项）**
> **本结论只适用于精确 SHA `ba8a382e8b8757216d5fc1e569d58367b17509c7`。`0b3948f` 与 `f2772fb` 旧回执全部作废，未沿用、未拼接任何旧结论。**

## 0. 签核单

| 字段 | 内容 |
|---|---|
| 任务编号 | I1-02（迁移 `0002_app_role_memberships.sql` 第三轮复验） |
| 仓库 / 分支 | `hopezhongyuan/hope_rust_traeteam1224` / `feat/i1-02-roles`（`origin/feat/i1-02-roles` 与本地复验 SHA 一致） |
| **签核 SHA** | **`ba8a382e8b8757216d5fc1e569d58367b17509c7`**（`git rev-parse HEAD` 实测） |
| 提交链条 | `b1b5332` → `0b3948f` → `f2772fb` → `4485977c8440a207c20de0e67fbdaa2bda9631ba` → `ba8a382e8b8757216d5fc1e569d58367b17509c7`（逐层 `git log %P` 核实） |
| 平台代理提交核验 | `4485977`：author `traeagent <traeagent@users.noreply.github.com>`、**committer `trae-solo-agent`**、subject `feat: update workspace`，改动 `migrate.rs`、`0002`、`ops/deploy/README.md`（+83/−12），全部包含在累计 diff 内并已逐行审查；末次提交 `ba8a382` git author 为 `DBA-01 <dba-01@hope.local>`、committer `trae-solo-agent [origin=trae_team]`（+137/−32），同样已逐行审查 |
| 作者与回避 | DBA-01；本人 Security-02 未参与任何实现或修复，仅做只读复验（不回写候选仓库文件） |
| **签核结论** | **PASS（仅本人负责项；非发布授权，不替代 Security-01、独立 QA、独立 DBA 签核）** |
| 签核 UTC | `2026-12-28T05:28:28Z`（实测区间 `2026-12-28T05:16:51Z`–`05:28:28Z`，集群停止完成后测量） |

### 环境摘要

- H27 目录 `/tmp/hope-h27`：`trae` 所有、权限 `700`、无符号链接；`preflight.sh`/`bootstrap.sh`/`pg-test.sh`/`transfer.py` SHA256 与受信初始脚本逐一一致（`5330aea…`、`8431178…`、`ab2a32a…`、`9c59f5ab…`）。
- 本轮执行 `bash /tmp/hope-h27/preflight.sh`：退出码 **0**，末尾输出 **`H27_PASS`**（工具链就绪复验、低权限事务回滚通过、自测集群停库成功）。
- 工具版本：`rustc`/`cargo` **1.85.1**、`clippy 0.1.85`、`rustfmt 1.8.0`；`psql`/`pg_ctl`/`initdb` 全部 **PostgreSQL 17.12（`170012`）**。
- 本人自建全部 PG 17.12 集群均为私有 Unix socket 目录、`-h ''` 关闭 TCP（`SHOW listen_addresses` 为空）、`--auth-host=reject`、`password_encryption=scram-sha-256`、合成口令与合成数据。
- 回归环境：`source /tmp/hope-h27/env.sh`，`CARGO_BUILD_JOBS=4`，运行脚本前 `unset NPM_CONFIG_REGISTRY`（避免沙箱环境变量覆盖 `web/.npmrc` 的 npm 官方 registry，与 CI 行为一致），未改仓库配置。
- 真实二进制：`/tmp/sec02-i1-02-v3/repo/target/debug/mall`（由 `web-check.sh` 在 `ba8a382` 工作树构建），SHA256 `ddf50bd392aed473e786d8c19c8cea98557b4069d9f3cb6dcc747abba58608ec`；`0002_app_role_memberships.sql` SHA256 `419d568cfdddeaee839e9d48598ef3fcd3cd99a577591aa6e9053ce7871abd47`（与真库版本表 `checksum` 完全一致）。

### 远程 CI `52229925373` 只读核验

- 读取公开 run HTML `https://github.com/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52229925373`（HTTP 200，无认证头）：`<title>` 为 `fix(i1-02): reject every holder of mall_app and harden deploy passwor… · hopezhongyuan/hope_rust_traeteam1224@ba8a382 · GitHub`，页内 4 个 job 链接均挂在 run `52229925373` 下。
- 逐个读取 4 个 job HTML 页面（全部 HTTP 200），均含完整 SHA `ba8a382e8b8757216d5fc1e569d58367b17509c7` 且页首含 `octicon-check-circle-fill color-fg-success` 与 `aria-label="completed successfully: "`：
  - job `161515188106`：`前端（install / gen:check / typecheck / lint / test / build）`
  - job `161515188114`：`基线与契约校验（baseline / 生成物漂移）`
  - job `161515188217`：`Rust（fmt / clippy / workspace test + 真库隔离集群）`
  - job `161515187877`：`嵌入校验（web/dist 字节嵌入 mall 二进制）`
- 未重跑/触发任何远程 CI，未读取任何凭据。本报告结论以本人本地实测为准，CI 仅作辅助交叉核对。

## 1. 签核口径、改动范围与依赖/配置零漂移（PASS）

### 1.1 累计 diff `b1b5332..ba8a382`（精确吻合用户给定口径）

`git diff --stat b1b5332fd1a1416422b0cbbe33902e2522791dff..HEAD` 实测输出末行：
**`11 files changed, 1318 insertions(+), 107 deletions(-)`** —— 与给定的 **11 files / +1318 / −107** 完全一致。
`git diff --name-status` 的 11 个文件为：

```
M	README.md
M	app/mall/src/cli.rs
M	app/mall/src/verify.rs
M	app/mall/tests/migrate.rs
M	app/mall/tests/verify.rs
A	db/migrations/0002_app_role_memberships.sql
M	db/migrations/README.md
M	db/verify/expected_catalog.txt
M	db/verify/regenerate_expected_catalog.py
M	docs/PROGRESS.md
A	ops/deploy/README.md
```

逐一比对与用户列出的 11 个文件清单相同，无清单外文件。工作树干净（`git status --short` 为空），即 `ba8a382` 树与 `b1b5332` 的全部差异就是上述累计 diff。

### 1.2 独立测量“`verify.rs` 等文件相对 `0b3948f` 应为零改动”（PASS）

对 `0b3948f7b14079c6217817299c784b83a9720bc4..ba8a382` 逐文件执行 `git diff --exit-code` 并比对 blob SHA（`git rev-parse <sha>:<path>`）：

| 文件 | `git diff --exit-code 0b3948f..ba8a382` | blob SHA 是否相同 | 两端 blob SHA |
|---|---|---|---|
| `app/mall/src/verify.rs` | **rc=0** | 相同 | `8abe59b2b871c665e95a08b4a08ca889b651c7c2` |
| `app/mall/src/cli.rs` | **rc=0** | 相同 | `e95c64f76a60d3d70344d57ecfb9128bc246a6f7` |
| `app/mall/tests/verify.rs` | **rc=0** | 相同 | `e4702a8d90337081a1230863116d263c23595c70` |
| `db/verify/expected_catalog.txt` | **rc=0** | 相同 | `9de39bab5f14353f114141d8261986deab664ea3`（文件 SHA256 `8ffc0b20abd9d507ecd34e50560169b43ad33193eb103ba085f9cb40a2342ae3`） |
| `db/verify/regenerate_expected_catalog.py` | **rc=0** | 相同 | `eb840d2591811308feaeeda6aa8f367a24088efe` |

确认上述 5 个文件进入累计 `b1b5332..ba8a382` 完全源于第一轮 `0b3948f` 建基线时的改动，本轮链条相对 `0b3948f` **零改动**；`verify` 比对逻辑与清单生成逻辑未放宽。

相对 `0b3948f` 的全部改动只有 6 个文件（`git diff --name-status 0b3948f..HEAD`）：
`README.md`、`app/mall/tests/migrate.rs`、`db/migrations/0002_app_role_memberships.sql`、`db/migrations/README.md`、`docs/PROGRESS.md`、`ops/deploy/README.md`。其中 `db/migrations/README.md`（+4/−2 纯文档同步）已由 **Hope 在本轮派工中明确确认在范围内**（**C-01 闭环**；澄清 `docs/PROGRESS.md` 中写“Security-02 已确认”的归属，实际为 Hope 确认、本人复核认定属纯文档同步，见 L-R3-3）。

### 1.3 依赖与配置零漂移（PASS）

对基线 `b1b5332..HEAD` 与 `0b3948f..HEAD` 执行 `git diff --exit-code`，以下路径退出码**全部 `0`（输出 0 字节）**：
`Cargo.toml`、`Cargo.lock`、`package.json`、`pnpm-lock.yaml`、`web/.npmrc`、`.npmrc`、`.github/workflows/ci.yml`、`ops/ci`、`rust-toolchain.toml`、`.cargo/config.toml`，以及合并 glob pathspec `':(glob)**/Cargo.toml' ':(glob)**/Cargo.lock' ':(glob)**/package.json' ':(glob)**/pnpm-lock.yaml' ':(glob)**/.npmrc'`（rc=0）。

## 2. 迁移 `0002` 静态安全与回滚（PASS）

### 2.1 静态检查（去 `--` 注释主体正则统计）

- `\bEXECUTE\b`=`0`、`\bformat\s*\(`=`0`、`\bmd5\s*\(`=`0`、`\bCOMMIT\b`=`0`、`\bROLLBACK\b`=`0`、`pg_advisory`=`0`。
- `\bPASSWORD\b` 仅 4 处：`CREATE ROLE mall_app LOGIN PASSWORD NULL ...`（显式空口令）1 处 + 3 处英文错误文案字符串；无任何口令字面量或敏感数据。
- 全脚本只有 **1 个 `DO $app_role$` 块**（第 35–211 行），**10 处 `RAISE EXCEPTION`** 与全部 7 条静态 `GRANT` 均在块内，无动态 SQL。

### 2.2 本轮 B 块收紧（删除 `member = OID 10` 无条件放行）实测

- **M1（初始超管本人持有 `ADMIN` 行）**：预建 `mall_app LOGIN`（无口令、属性干净），以另一超级用户 `ci_runner` 执行 `SET ROLE ci_runner; GRANT mall_app TO trae WITH ADMIN TRUE, INHERIT FALSE, SET FALSE; RESET ROLE;`，再作为 `ci_runner` 跑 `mall migrate`：
  - `mall migrate` **rc=1**，stderr：
    `mall migrate: migration 0002_app_role_memberships: error returned from database: refusing to grant mall business roles to "mall_app": role trae holds membership in mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=f)`
  - 前后快照（`pg_roles`、全部 `pg_auth_members`、`mall_meta.schema_migrations`）**完全一致**，无 0002 版本行；同状态 `mall verify` **rc=3**。
- **M2（初始超管本人持有 `INHERIT` 行）**：`GRANT mall_app TO trae WITH ADMIN FALSE, INHERIT TRUE, SET TRUE;` 后 `ci_runner` 跑 `mall migrate`：
  - **rc=1**，stderr 含 `role trae holds membership in mall_app (grantor=trae, admin_option=f, inherit_option=t, set_option=t)`；快照完全不变、无 0002 版本行、`mall verify` **rc=3**。
- **正向不受误伤**：由执行者本人（`trae`）预创建的干净无口令 `mall_app`（存在 1 条 PG 自动创建者行 `member=trae, grantor=trae, admin=t, inherit=f, set=f`），以 `trae` 跑 `mall migrate` **rc=0**（精确匹配自动行分支放行）、`mall verify` **rc=0**。证明删除无条件 OID 10 放行后，合法的 PG 自动成员路径保留且只放行精确形态。

### 2.3 其余 `mall migrate` 失败路径（每例独立库、前后快照逐字节比较）

- 预存在口令（`a password is already set; 0002 requires rolpassword IS NULL`）、预置非业务角色成员/非符合选项成员、`rolconfig` 非空、多 grantor 残留（同 `f/f/t` 选项但 grantor=`r_g2`）等：全部 `mall migrate` **rc=1**、**无 0002 版本行**、角色/成员/属性零变化（失败回滚完整），且 `mall verify` 对这些状态均 **rc=3**。
- **部分 GRANT 回滚实证**：`r_noadmin`（CREATEROLE，仅预授 `mall_admin`、`mall_buyer` 的 ADMIN）执行 `mall migrate` 在 GRANT 第 3 个角色时报 `permission denied to grant role "mall_callback"`（rc=1），回滚后 `pg_roles` 中 **`mall_app` 计数为 `0`**（DO 内 `CREATE ROLE` 一并回滚），版本表仍只有 `0001_baseline_v1_3`。
- **末尾总数断言真实可达且 fail-closed**：构造 `mall_jobs` 同时存在 grantor=`trae`（初始超管）与 grantor=`low_exec`（执行者本人）两条合规选项行（共 8 条预存在成员，全部满足 C 块白名单 grantor 范围 `IN (v_executor, v_bootstrap)`），并给非超级用户执行者 `low_exec` 必要的 `pg_authid` SELECT 与 7 个 `mall_*` ADMIN 权限后执行 `mall migrate`：
  - **rc=1**，触发末尾断言 `assertion failed: mall_app must hold exactly 7 role memberships, found 14`（`GRANT` 又为其余单 grantor 角色补了执行者 grantor 行，事务内变 14 条）；
  - 回滚后成员数精确回到执行前的 **`8`**、版本行仍为 `1` 行（仅 0001）——断言兜底与整事务回滚均有效。

## 3. B-01（口令注入）复验（必检项 PASS；附 1 项低危分支缺陷跟踪 L-R3-1）

测试方法：从 `ops/deploy/README.md` §2 程序化**原样抽取 bash 代码块**（未改一个字符），写入临时脚本文件执行（口令通过匿名管道 FD 送入 `read -r -s`，绝不放在命令行参数或环境变量中；模拟 `secret-service` 的 shell 函数仅从该 FD 读取标准输出；按文档建议脚本头开启 `set -euo pipefail`）。PostgreSQL 服务端日志参数保持出厂默认实测值：`SHOW log_statement` = `none`、`SHOW log_min_error_statement` = `error`（正是上轮踩到 `STATEMENT:` 泄露的配置）。

| 子项 | 实测命令/方式 | 退出码与关键结果 | 结论 |
|---|---|---|---|
| 含单引号口令设置成功、SCRAM、能登录、错误口令被拒 | 原样块以超级用户 `DEPLOY_USER=trae` 运行，口令 `p@ss'w0rd!x` | 脚本 **rc=0**（`stdout` = `SET\nALTER ROLE\nUNSET_OK`），执行后 `MALL_APP_PASSWORD` 与 `MALL_APP_PASSWORD_SQL` 均已 `unset`；`rolpassword LIKE 'SCRAM-SHA-256$%'` = **true**；`mall_app` 用正确口令登录 **rc=0**（`mall_app`）；用错误口令 `p@ss'w0rd!x_WRONG` 登录 **rc=2**（`password authentication failed`），错误输出不含口令 | **PASS** |
| argv 无口令、stderr 无口令 | 在 `ALTER ROLE` 被行/表锁短暂阻塞、真实执行期间循环扫描全机 `/proc/<pid>/cmdline` 与 `/proc/<pid>/environ`（同时记录到正在运行的 `/psql` 客户端 PID） | 扫描期间 `psql` 进程存活（观测到其 PID），`cmdline` 命中原始口令与 `'`→`''` 转义形次数 = **0**，`environ` 命中次数 = **0**；执行后 stdout/stderr 中口令泄露 = **False**；日志增量泄露 = **False** | **PASS** |
| 服务端日志增量无口令（含失败语句路径的 `STATEMENT:` 泄露点） | 对原样块（已执行 `SET log_min_error_statement='panic'`）阻塞在锁上的真实 `ALTER ROLE` 语句执行 `SELECT pg_cancel_backend(pid)` 使其报错失败；另跑**不加 `SET` 的同样锁阻塞+取消对照组** | **原样块（带 `SET`）**：脚本/psql **rc=3**，`pw_changed=False`（口令未改），`stderr` 仅 `ERROR: canceling statement due to user request`（无口令），**服务端日志增量 `STATEMENT:` 行数 = `0`、口令出现次数 = `0`**。**对照组（去掉 `SET`）**：同样 **rc=3**，但服务端日志增量出现 **`STATEMENT:` 行（1 条）且完整包含口令金丝雀（`log_leak_canary=True`）** | **PASS（A/B 直接证明 `SET` 彻底关闭上轮 `STATEMENT:` 泄露）** |
| 额外字符健壮性（非最低要求扩展） | 口令含反斜杠+单引号+特殊符号 `Back\slash'quote!$%#`（验证文档 L66 `standard_conforming_strings=on` 说明） | 原样块 **rc=0**、SCRAM=true、正确口令登录 **rc=0**、三处泄露（stdout/stderr/服务端日志）全 **False** | **PASS** |
| 权限不足的执行者在发送含口令语句前被预检拦截 | 分别对 `NOCREATEROLE`（`plain_v3`）与 `CREATEROLE` 无 `ADMIN`（`noadmin_v3`）运行原样块（带/不带 `set -e` 各测一次） | 4 组**全部在发送含口令语句前被拦截**：脚本 **rc=1**，`pw_changed=False`（口令未改），**服务端日志增量中 `ALTER ROLE` 行数 = `0`（`log_alter_lines=0`）**、`STATEMENT:` 行数 = `0`，stdout/stderr/日志中口令泄露全为 **False**。`NOCREATEROLE` 的 stderr 精确为 `执行者权限不足，放弃注入（未发送任何含口令语句）`；`noadmin_v3` 的 stderr 额外含一行预检 SQL 报错（详见低危项 **L-R3-1**） | **PASS（安全拦截要求全部满足）** |
| 全文不再存在把口令放进 `-c` 参数或环境变量的示例 | 逐行扫描 `ops/deploy/README.md` 及 `README.md`、`db/migrations/README.md` | `ops/deploy/README.md` 中真正作为 SQL 执行使用的 `-c` 只有第 54 行预检查询 `SELECT rolsuper OR ...`（**不含任何口令**）；第 41 行的 ``psql -c "ALTER ROLE … PASSWORD '…'"`` 是带 `…` 占位的**禁止性说明**，非可执行示例；`export …PASSWORD=` / `PGPASSWORD=` 赋值为 **0 行**；其它两个 README 的 `-c` 口令行也为 **0** | **PASS** |

### 关于低危跟踪项 L-R3-1 的说明（非阻断理由：方向为 fail-closed、零泄露、超级用户路径完全正常）

- 预检 SQL（第 54 行）写的是 `pg_has_role('mall_app', 'ADMIN')`。在 PG 17.12 上实测：
  - `SELECT pg_has_role('mall_app', 'USAGE');` → rc=0（`'MEMBER'`、`'SET'` 也 rc=0）；
  - `SELECT pg_has_role('mall_app', 'ADMIN');` → **rc=1，`ERROR: unrecognized privilege type: "ADMIN"`**（`pg_has_role` 不支持 `ADMIN` 特权类型）。
- 因 SQL 的 `OR`/`AND` 执行器短路：`rolsuper=true` 的超级用户与 `rolcreaterole=false` 的 `NOCREATEROLE` 都不会执行到 `pg_has_role('mall_app', 'ADMIN')`，二者表现完全符合预期（上面表格均已实测）。但**所有非超级用户 `CREATEROLE` 执行者**都会进入该函数并收到 `unrecognized privilege type: "ADMIN"`：
  - 对**权限不足**的 `CREATEROLE`（无 ADMIN）：仍被安全拦截在发送口令前（满足你的预检安全要求），只是 stderr 会先出现一行 PG 的 `ERROR: unrecognized privilege type: "ADMIN"`（带 `set -e` 时直接以此退出，不带 `set -e` 时后跟 `执行者权限不足…`）。
  - 对**有权限**的非超管 `CREATEROLE` + `ADMIN OPTION` 执行者（`cradmin_v3` 实测）：预检公式本意允许 `rolcreaterole AND ...`，但同样被上述 SQL 错误挡回（`rc=1`、口令未改、零发送零泄露）——属于 **fail-closed 过度拦截的功能缺陷，不存在越权放行或口令泄露**。
- 本人实测了一段可用的替代 ADMIN 判定表达式（**仅在临时对照脚本中验证，未改仓库**），供后续小修订参考：
  `EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members am JOIN pg_catalog.pg_roles r ON r.oid = am.member WHERE am.roleid = 'mall_app'::pg_catalog.regrole AND r.rolname = current_user AND am.admin_option)`（放进 `rolsuper OR (rolcreaterole AND ...)` 中），实测真值表 `trae: t`、`plain_v3(NOCREATEROLE): f`、`noadmin_v3(CREATEROLE 无 ADMIN): f`、`cradmin_v3(CREATEROLE 有 ADMIN): t`，四行全部正确。
- **影响边界**：采用**超级用户**作为 `DEPLOY_USER` 注入口令（文档 §1.1 推荐路径）完全不受此缺陷影响；若运维计划用**非超级用户 CREATEROLE** 执行注入口令，须先修正这一行 SQL。本人将此列为**低危跟踪项**，不判本轮必检失败。

## 4. B-02（权限前提写清并实测一致）（PASS）

文档落实位置：`ops/deploy/README.md` §1.1（第 16–23 行表格）逐字写明三条错误串/行为，§6（第 129 行）写明 `mall verify`（超级用户执行，exit 0，角色 9、成员关系 7）。

本人独立用真实 `mall` 二进制在三组隔离环境实测：

| 执行者场景 | 实测 `mall migrate` / `mall verify` | 实际输出关键行 | 与文档是否一致 |
|---|---|---|---|
| `NOCREATEROLE`（`plain_b02`） | 在仅 `0001` 已落库、0002 待执行库上 `mall migrate` **rc=1**；在全新空库 `mall migrate` **rc=1** | 待执行 0002 场景精确报错：`mall migrate: migration 0002_app_role_memberships: error returned from database: permission denied to create role`（全新空库在 0001 `CREATE ROLE` 处同样报 `permission denied to create role`） | **一致**（L20） |
| `CREATEROLE` 但对业务角色无 `ADMIN OPTION`（`cr_noadm_b02`） | `mall migrate` **rc=1** | `mall migrate: migration 0002_app_role_memberships: error returned from database: permission denied to grant role "mall_admin"`；失败后 `mall_app` 在 `pg_roles` 中计数 **`0`**（完整回滚） | **一致**（L21） |
| 低权限 `CREATEROLE`（`low_cr`） | 在**专用全新集群空库** `mall migrate` **rc=0**；同用户 `mall verify` **rc=1**；超级用户 `trae` `mall verify` **rc=0** | 版本行 `0001_baseline_v1_3,0002_app_role_memberships`，`mall_app` 成员 7 条；低权限 verify 报错 `B2B-Verify.sql script failed: ... new row violates row-level security policy for table "users"`；超管 verify `OK (... 9 roles ... 7 role memberships)` | **一致**（L22、L129） |

（说明：首次在共享集群 `priv_run3` 上跑第三条时，`tpl_0001` 建模板已先在该集群全局建过 7 个 `mall_*` 角色，导致第二库 0001 报 `role "mall_buyer" already exists`；已核实属集群级角色共享造成的测试环境串扰，移到专用全新集群后一次通过，上述结果均取自专用全新集群。）

## 5. L-01 ~ L-04 逐条核对（全部 PASS）

| 项 | 文档位置 | 实测核验证据 | 结论 |
|---|---|---|---|
| L-01：报错示例改 `t`/`f` | `ops/deploy/README.md` §1.2（第 25–37 行，含“排障 grep 请用 `t`/`f`，用 `true` 会漏”）；SQL 第 78–86 行属性漂移标签改为 `t`/`f` 与 `rolconnlimit=<实际值>`；`README.md` 同步 | 实测 `mall migrate` stderr 与文档示例逐字比对：**第 30 行 `outsider` holder 报错 body 与实跑字符串 100% 相同**；**第 31 行 `zz_second_grantor` 报错 body 100% 相同**；`NOINHERIT` 精确命中 **`rolinherit=f`**（L32），`CONNECTION LIMIT 5` 精确命中 **`rolconnlimit=5`**（L33）；口令与 `rolconfig` 示例逐字一致。9 种属性标签全部实测为 `rolcanlogin=f`/`rolsuper=t`/…/`rolconnlimit=5`/`rolvaliduntil IS NOT NULL`（均无 `true`/`false`）。末尾总数断言模板 `assertion failed: mall_app must hold exactly 7 role memberships, found %` 实测命中（运行时数字随实际行数变化，见低危提示 L-R3-3 中 `found 8` 为示例数值） | **PASS** |
| L-02：口令注入后不可手工重放说明 | `ops/deploy/README.md` §2.1（第 70–76 行）、`README.md` 幂等段 | 真库实测：注入口令**前**从仓库根目录执行文档原样命令 `psql -f db/migrations/0002_app_role_memberships.sql` 连续两次均 **rc=0**，7 条成员与选项前后不变；注入口令**后**：`mall verify` **rc=0**（口令不在 catalog 基线，符合 N-4）、`mall migrate` **rc=0**（`up to date at 0002_app_role_memberships`），而手工 `psql -f` 重放 **rc=3**，报错精确含 `a password is already set; 0002 requires rolpassword IS NULL`，口令与状态不变 | **PASS** |
| 第 3 项：角色枚举与 GUC 来自服务端会话约束 | `ops/deploy/README.md` §4（第 110–113 行）；`README.md` 同步 | 文档明确写“**角色枚举与 `app.*` GUC 取值都必须来自服务端已认证会话主体**，不接受客户端指定”，列举请求参数/Header/Body/Cookie/GraphQL 变量均不得决定，未认证必须拒绝且不得回退 `mall_command`；§4 映射表完整给出 7 类已认证身份与角色对应关系。正文完全落实（标题括号内的内部 L 编号复用仅属标签小瑕疵，见 L-R3-3） | **PASS** |
| L-04（第 4 项）：`MALL_MIGRATIONS_DIR` 绝对路径 | `ops/deploy/README.md` §5（第 117–124 行，`export MALL_MIGRATIONS_DIR=/srv/mall/db/migrations` 绝对路径 + `PGHOST` 绝对 socket + `set -euo pipefail`） | 独立 `l04` 空集群实测：在故意放置了“只含 0001 的相对目录 `db/migrations`”的错误 cwd 下不设 `MALL_MIGRATIONS_DIR` 跑 `mall migrate` → rc=0 但只落 `0001_baseline_v1_3`、`mall_app` 不存在，`mall verify` **rc=3**（证明文档关于 cwd 相对路径风险的警告属实）；在**同一个错误 cwd** 按 §5 设置 `MALL_MIGRATIONS_DIR=/tmp/sec02-i1-02-v3/repo/db/migrations`（绝对路径）→ `mall migrate` **rc=0** 补落 `0002`，版本行为 `0001,0002`，`mall verify` **rc=0** | **PASS** |

## 6. 回归与篡改复验（PASS）

### 6.1 三项门禁与 `check-embedded`（全部真实退出码）

| 命令 | 真实退出码 | 关键输出 |
|---|---|---|
| `bash ops/ci/web-check.sh` | **0** | `WEB_CHECK_EXIT=0`、`web-check: ALL GATES PASSED`；`Test Files 10 passed (10)`、`Tests 106 passed (106)`（Vitest）；内部 Rust 测试 136 全过；fmt/clippy/`check-embedded` 全过 |
| `bash ops/ci/check-baseline.sh` | **0** | `check-baseline: OK (37 files)`（基线 SHA256 全 OK） |
| `cargo test --workspace --locked`（独立执行） | **0** | `76 + 20 + 9 + 28 + 1 + 1 + 1` = **136 passed, 0 failed**（与期望 136 一致；新增用例 `migration_0002_rejects_membership_held_by_initial_superuser` 通过） |
| `check-embedded.sh target/debug/mall web/dist` | **0** | `check-embedded: OK (11 web/dist files embedded ...)` |
| `check-embedded.sh` 6 类临时副本负例 | **全部 1** | 空文件：`empty asset files are not accepted: empty-marker.txt`；多文件：`missing embedded assets: assets/not-embedded.bin`；单字节篡改：`missing embedded assets: admin.html`；空目录：`no files under ...`；缺二进制：`missing binary ...`；缺目录：`missing dist directory ...` |

`check-embedded` 负例只操作 `/tmp/sec02-i1-02-v3/neg-embedded/` 下的副本，未改仓库文件。

### 6.2 `mall verify` 篡改矩阵（干净迁移库上篡改 → 验证 → 还原 → 复验恢复 0）

| 类别 | 操作 | `mall verify` 退出码 | 精确定位输出 | 还原后 rc |
|---|---|---|---|---|
| 多一条（1） | `GRANT mall_supplier TO mall_buyer` | **3** | `role membership count: expected 7, found 8` + `unexpected role membership: mall_supplier -> mall_buyer (...)` | 0 |
| 多一条（2） | `GRANT pg_read_all_data TO mall_app` | **3** | `expected 7, found 8` + `unexpected role membership: pg_read_all_data -> mall_app (...)` | 0 |
| 缺一条 | `REVOKE mall_jobs FROM mall_app` | **3** | `expected 7, found 6` + `missing role membership: mall_jobs -> mall_app (...)` | 0 |
| `admin` 篡改 | `mall_jobs` 改 `ADMIN TRUE` | **3** | `missing role membership: mall_jobs -> mall_app (... admin_option=false ...)` 与 `unexpected ... (grantor trae, admin_option=true, inherit_option=false, set_option=true)` | 0 |
| `inherit` 篡改 | `mall_command` 改 `INHERIT TRUE` | **3** | `missing ... mall_command` 与 `unexpected ... inherit_option=true` | 0 |
| `set` 篡改 | `mall_jobs` 改 `SET FALSE` | **3** | `missing ...` 与 `unexpected ... set_option=false` | 0 |
| 多 grantor 残留 | 预授 `r_g2` 后 `GRANT mall_jobs TO mall_app ... GRANTED BY r_g2` | **3** | `expected 7, found 9` + `unexpected ... mall_jobs -> mall_app (grantor r_g2, ...)` 及 `mall_jobs -> r_g2` | 0 |

补充核验：在真实 `mall migrate` 迁移库上运行 `python3 db/verify/regenerate_expected_catalog.py`：**rc=0 且输出与提交的 `expected_catalog.txt` 逐字节一致**（SHA256 `8ffc0b20…`）。坏端口运行该脚本 **rc=1**（fail-closed）。`verify.rs` 与 `regenerate_expected_catalog.py` 本身相对 `0b3948f` 零改动（见 1.2）。

### 6.3 `mall migrate` 篡改/异常入口汇总

预存在口令、`mall_app` 被非执行者持有（含 `trae` 初始超管 M1/M2、命名 `outsider` 持有者）、外部 CREATEROLE 抢注路径、预存在非业务成员（如 `pg_read_all_data` 或篡改三选项）、多 grantor 残留（含同 `f/f/t` 选项残留）、9 类角色属性偏差、`rolconfig` 非空、双 grantor 总数越界断言、部分 GRANT 中途失败：均 `mall migrate` **rc=1** 且整事务回滚（无 0002 版本行、状态前后一致），对应脏状态下 `mall verify` 均 **rc=3**（非零拒绝）。正向干净自动创建者行与全新库路径 `mall migrate` 均 **rc=0**、`mall verify` **rc=0**。

## 7. 低危跟踪项（不阻断本轮 Security-02 PASS）

| 编号 | 等级 | 内容 | 建议与责任人 |
|---|---|---|---|
| L-R3-1 | **低危**（fail-closed 过度拦截的功能兼容性缺陷） | `ops/deploy/README.md` 第 54 行预检 SQL 中 `pg_has_role('mall_app', 'ADMIN')` 使用了 `pg_has_role` 不支持的特权名 `'ADMIN'`（PG 17.12 报 `ERROR: unrecognized privilege type: "ADMIN"`，合法值为 `USAGE`/`MEMBER`/`SET`）。`OR`/`AND` 短路使超级用户与 `NOCREATEROLE` 路径正常；但所有非超管 `CREATEROLE` 用户（含本意允许的有 `ADMIN` 用户）会被该错误挡住（rc=1）。对权限不足的 CREATEROLE 用户**仍在发送口令语句前被拦截且无泄露**（已实测满足预检安全要求），仅 stderr 多一行 SQL 错误；对有权限的非超管 `CREATEROLE` 是过度拒绝，超级用户注入路径完全不受影响。 | DBA-01：后续将 `pg_has_role('mall_app', 'ADMIN')` 改为 `EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members am JOIN pg_catalog.pg_roles r ON r.oid = am.member WHERE am.roleid = 'mall_app'::pg_catalog.regrole AND r.rolname = current_user AND am.admin_option)`（本人已在隔离 PG 17.12 实测四类用户真值表全对）。运维提示：在改此行之前，口令注入请用超级用户 `DEPLOY_USER`（文档 §1.1 推荐方式），不要临时手工删掉预检。 |
| L-R3-2 | 低 | §2 第 49 行 `read -r -s MALL_APP_PASSWORD < <(secret-service read ...)` 在文档 §5 推荐的 `set -euo pipefail` 下，如果密钥 CLI 输出末尾**没有换行符**，`read` 返回状态 1 会使脚本在预检前直接退出（实测 rc=1，口令未发送、未落日志；密钥流带正常换行时完全正常）。 | DBA-01 / 部署任务：确保 `secret-service` 输出以换行结束，或写为 `IFS= read -r -s MALL_APP_PASSWORD < <(...) || [[ -n "${MALL_APP_PASSWORD:-}" ]]`（当前 fail-closed 无泄露，仅鲁棒性提示）。 |
| L-R3-3 | 低（文档措辞/编号） | ① `docs/PROGRESS.md` 修订二写“超管新建角色产生 0 条持有者行、干净预存在为 0 持有者行”，与 PG 17 实际不符：`CREATE ROLE` 会产生 **1 条**创建者自动成员行（`admin=t, inherit=f, set=f`），0002 的精确分支正是放行这一条自动行（本人实测干净预存在有 1 条自动持有者行且 rc=0 通过；正文 `README.md`/`ops/deploy/README.md` 表述“只允许自动授予创建者那一行”是准确的）。② `ops/deploy/README.md` §3/§4/§5 标题括号内 `(L-03)`、`(L-04)`、`(L-04)` 编号复用重叠（对应派工口径为第 3 项会话约束与第 4 项 `MALL_MIGRATIONS_DIR`，正文内容均已落实）。③ §1.2 第 36 行 `found 8` 中 `8` 为示例计数值，实跑按实际行数输出（本人双 grantor 用例实测为 `found 14`，模板一致）。④ `docs/PROGRESS.md` 称 `db/migrations/README.md` “Security-02 已确认”，实际为 Hope 在本轮派工中确认，本人复核属纯文档同步。 | DBA-01（后续顺手澄清文字与编号即可；均不影响 SQL 安全与执行逻辑）。 |
| L-R3-4 | 低（跨岗后续强制约束提醒） | `mall_app` 对 7 个业务角色均有 `SET` 权限，代码层业务接入时必须严格执行 §4 已认证会话角色枚举与 `app.*` GUC 映射（不得接受客户端指定角色或身份 GUC），且预发/生产严禁运行 `mall verify`（文档已写）。 | 转 Security-01 / QA-01 在应用接入与验收阶段对代码路径实测跨身份负例。 |

## 8. 未执行项及原因

1. **真实预发/生产环境执行口令注入与改 `pg_hba`**：规范禁止触生产、禁止读取真实凭据；本机无真实 `secret-service` CLI，测试中以 shell 函数从匿名管道 FD 输出合成口令（模拟 `secret-service read mall_app/password` 的 stdout 行为，口令值本身不进 argv/env/落盘文件），在隔离 PG 17.12 上以真实 `scram-sha-256` 认证与真实服务端日志验证机制。
2. **非超级用户 `CREATEROLE` 在原样脚本中注入口令成功的场景**：因 L-R3-1 预检 SQL 的 `ADMIN` 特权名错误，原样脚本在该分支返回非零（fail-closed 拒绝）。已如实记录原样脚本退出码与 stderr；修正后 SQL 表达式仅在明确标注为“DIAG/机制验证”的临时脚本中单独测试，未混入原样脚本验收结果。
3. **触发/重跑远程 CI 或使用凭据访问受限接口**：规范禁止触发远程 CI、禁止读取凭据；本轮只读公开 HTML 页面已完整核实 run `52229925373` 四个作业 SHA 与成功状态，无需调用受限 API。
4. **`contract-i1` 作业脚本**：属平行分支 `feat/i1-01-contract` 内容，本分支 `ci.yml` 与 `ops/ci` 零漂移，远程四个作业为前端、基线与契约校验、Rust、嵌入校验（已逐一核实）。
5. **覆盖率百分比工具度量与性能压测**：本轮未要求压测，隔离工具链未预装 `cargo-llvm-cov`，未安装额外工具、未以估算冒充实测；测试项数以 `cargo test` 真实输出（136 通过）为准。

## 9. 用后清理与只读合规核验

- **自建集群停库**：本轮在 `/tmp/sec02-i1-02-v3/pg/` 下启动过的 **19 个 PostgreSQL 17.12 集群**全部执行 `pg_ctl -m fast -w stop`，实测 **`stop_rc=0` 19/19、停止后 `status_rc=3`（未运行）19/19**；停止后 `ps -eo comm | grep -x postgres` 计数 = **`0`**，`psql` 残留进程计数 = **`0`**。
- **候选与工作区未改**：复验克隆 `/tmp/sec02-i1-02-v3/repo` 位于本地分支 `sec02-verify-v3`（非 detached HEAD），`HEAD=ba8a382e8b8757216d5fc1e569d58367b17509c7`，`git diff HEAD --name-only` = 0、`git ls-files --others --exclude-standard` = 0（未提交、未推送）。原工作区 `/workspace/hope_rust_traeteam1224-eo6cd0rq` 已跟踪文件改动为 **0**，仅新增本报告文件（与前两轮历史报告并存，便于追溯；前两轮回执内容已明确作废、未被本结论沿用）。
- 未 push、未改代码、未改基线、未触发远程 CI、未读取真实凭据、未外发代码。

## 10. 签核意见

Security-02 对候选 **`ba8a382e8b8757216d5fc1e569d58367b17509c7`** 的供应链、配置与迁移安全责任范围内结论为 **PASS**：

- 累计 diff（11 files / +1318 / −107）与给定口径完全一致；`verify.rs` 等 5 个文件相对 `0b3948f` 零改动经 `git diff --exit-code` 与 blob SHA 双重验证；依赖与 CI 配置零漂移。
- 上轮 B-01 的 `STATEMENT:` 日志泄露与 `-c`/转义问题已通过「stdin heredoc + `'`→`''` + `SET log_min_error_statement='panic'`」彻底解决（含失败语句路径 A/B 对照实证零泄露）；权限不足执行者均在发送口令语句前被拦截。B-02 与 L-01~L-04 均已落实并经实测核对一致。C-01 已由 Hope 确认闭环。
- 回归 136 通过、三项门禁与 `check-embedded` 全部按真实退出码通过；`mall verify` 与 `mall migrate` 篡改/异常复验全部非零失败且定位精确、回滚无副作用。附带发现 L-R3-1（非超管 `CREATEROLE` 预检 SQL 使用无效特权名 `'ADMIN'` 导致 fail-closed 过度拦截）等低危项已列入第 7 节跟踪，不降低上述安全门槛结论。

**边界声明**：本回执仅为 Security-02 一方通过，不是合并或发布授权。因作者为 DBA-01（回避），仍需 **Security-01、独立 QA、独立 DBA（非 DBA-01，应为 DBA-02）** 对**同一精确 SHA `ba8a382e8b8757216d5fc1e569d58367b17509c7`** 分别出具通过回执，并由 Hope/用户取得发布授权后方可合并与发布。任何新提交 SHA 均须重新签核，不得沿用本回执。

签核人：Security-02（`agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`）
签核 SHA：`ba8a382e8b8757216d5fc1e569d58367b17509c7`
签核 UTC：`2026-12-28T05:28:28Z`
