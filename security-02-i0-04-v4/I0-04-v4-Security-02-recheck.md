# I0-04 v4 复验回执（Security-02：供应链、配置与修复复验）

## 1. 签署结论

**PASS**（仅签署本人负责的供应链、配置与修复复验项；**不代表用户发布授权**，亦不代替 Security-01、独立 QA 与 DBA-01 对同一候选 SHA 的各自签核）。

- 签核人：Security-02（专职安全测试/供应链/配置与修复复验；实现与修复人 Rust-01，本人未参与实现或修复，回避符合要求）
- 候选 SHA：`3bacb13b7dae9376852223ee7248f29b73a987ec`
- 父提交（v3）：`ee2d7bf96c315cb81e5d061c87f41db6aaef9730`（单提交，非浅克隆历史内）
- tree：`c4f21c928ceb0b296ca3947657d4becf19d3fbdc`
- 分支：`feat/i0-04-ci`（本人全程只读；未改开发分支、未 push、未触发远程 CI、未部署、未扩权）
- UTC 起止：`2026-12-27T11:11:08Z` ～ `2026-12-27T11:19:32Z`
- 阻断项：0。高危 0 / 严重 0。低危/提示级跟踪项 1 条（见第 7 节，属 N-2 已明示环境角色豁免契约的边界效果，不触发本轮阻断口径）。
- 目录基线**内容业务正确性**归 DBA-01 复核（清单头部亦注明“待 DBA-01 复核”）；本人仅核验其格式安全性、防绕过与实测功能行为。

## 2. 环境与预检

| 项 | 实测值 |
|---|---|
| OS / 沙箱 | Linux 独立云沙箱，OS 用户 `trae`（uid=1000），主仓 `/workspace/hope_rust_traeteam1224-4f9cq8cm` 保持在原分支 `trae/agent-df02d31261af7b85`（未切走/未 reset） |
| H27 预检 | `/tmp/hope-h27` 属主为本人、权限 700、无符号链接；`bash /tmp/hope-h27/preflight.sh` exit 0 并打印 `H27_PASS`（含低权限事务回滚与停库），随后加载 `env.sh` |
| Rust | `rustc 1.85.1` / `cargo 1.85.1` / clippy / rustfmt（H27 sysroot），`CARGO_BUILD_JOBS=4` |
| PostgreSQL | PostgreSQL 17.12（`initdb` / `pg_ctl` / `psql` 均来自 H27）；每个场景独立私有数据目录（0700）、私有 Unix socket 目录、`-h ''` 关闭 TCP、端口区间 56100–56951；测后全部 `pg_ctl stop` 并删除目录 |
| Node / pnpm | `node v22.23.4` / `pnpm 10.12.4`；`web-check.sh` 在标准 `/tmp` worktree `/tmp/v4-wt` 执行，`env -u NPM_CONFIG_REGISTRY` 确保 `web/.npmrc` 官方源生效 |
| 额外工具 | actionlint 由本地 Go module cache `github.com/rhysd/actionlint@v1.7.7` 离线 `go build`（`GOPROXY=off`），仅针对本地文件静态校验，未联网探测 |
| 清理复核 | 结束后 `ps -ef` 无残留 `postgres -D` 进程、无残留测试集群目录；临时 worktree 已 `git worktree remove` 并 prune；主仓仍指向 `refs/heads/trae/agent-df02d31261af7b85` |

## 3. 取码与自包含打包（派工重点 5）— PASS

1. 产物字节数与完整 SHA256（实测）：
   - `i0-04-ci-full-v4.bundle`：5,817,681 字节，SHA256 `baff4afae4243c6f64f2b73b0e8f93d4d1a7fc4fc1f8cf506269b5fb33cd5e24`（一致）
   - `MANIFEST.txt`：12,654 字节，SHA256 `825c44f0de7712f7808448c2b744e53b27a2038503663e1903e0c7f5243d7828`（一致）
   - `0004-fix-i0-04-dba-v4.patch`：101,340 字节，SHA256 `56f94a0a73ab2e88ffe8cdc176c0a62640eee577c81f2fdaa0153b3b4699f7a3`（与 MANIFEST 内记录一致）
2. 干净空目录 `git init -q clean-empty`（无任何 prerequisite）：
   - `git bundle verify` exit 0：输出“该归档包记录一个完整历史”，head 为 `3bacb13b… refs/heads/feat/i0-04-ci`
   - `git fetch <bundle> refs/heads/feat/i0-04-ci:refs/heads/feat/i0-04-ci` exit 0；`git fsck --full` exit 0（仅 clean-empty 后续切换分支测试留下的 1 条 dangling 提示，无 missing/broken）
   - `git rev-list --count` = **16**；HEAD = `3bacb13b7dae9376852223ee7248f29b73a987ec`；`HEAD^` = `ee2d7bf96c315cb81e5d061c87f41db6aaef9730`；root = `4759fb8f960cb7b5eb9ebe57305a0b9d55e4d570`
   - `git clone -b feat/i0-04-ci <bundle> clean-clone` exit 0，HEAD 一致，`git fsck --full` exit 0 且无输出
3. 派工原命令在主仓执行 `git fetch /home/trae/b2b/patches/i0-04-v4/i0-04-ci-full-v4.bundle feat/i0-04-ci:feat/i0-04-ci` → exit 0，新建本地分支 `feat/i0-04-ci`，未触碰当前工作分支。
4. 补丁重建核验：在候选检出上 `git apply --check --reverse` exit 0；回到 `ee2d7bf9` `git apply` exit 0，`git write-tree` = `c4f21c928ceb0b296ca3947657d4becf19d3fbdc`，与候选 tree 完全一致。

## 4. 供应链与配置回归（派工重点 4）— PASS

### 4.1 零 diff 与 Action 固定

相对 `ee2d7bf96c315cb81e5d061c87f41db6aaef9730` 执行 `git diff --exit-code`，以下路径全部 **ZERO_DIFF**（exit 0）：
`.github/workflows/ci.yml`、`.github`、`Cargo.toml`、`Cargo.lock`、各 crate `Cargo.toml`（`app/mall`、`domain`、`business`、`adapters`）、`web/package.json`、`web/pnpm-lock.yaml`、`web/.npmrc`（`registry=https://registry.npmjs.org/`）、`ops/ci`、`db/migrations`、`docs/baseline`。

- `ci.yml` 中 `uses:` 共 **13 处**，全部匹配 `@[0-9a-f]{40}$`，且与 v3 完全相同（checkout `11d5960a…`、pnpm/action-setup `b906affc…`、setup-node `49933ea5…`、upload-artifact `ea165f8d…`、cache `0057852b…`）。
- `actionlint` 离线校验 `.github/workflows/ci.yml`：exit 0。
- 静态差异面共 7 个文件：`README.md`、`app/mall/src/cli.rs`、`app/mall/src/verify.rs`、`app/mall/tests/verify.rs`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py`、`docs/PROGRESS.md`（7 files changed, 1306 insertions, 140 deletions），与 MANIFEST 一致。生成脚本 v4 有更新（同步 11 字段角色与 7 字段成员关系），已按下节实测只读与逐字节一致。

### 4.2 `web-check.sh` 与 `check-embedded.sh` 实跑

命令：`source /tmp/hope-h27/env.sh` 后在 `/tmp/v4-wt` 执行 `env -u NPM_CONFIG_REGISTRY npm_config_store_dir=<独立临时store> bash ops/ci/web-check.sh` → **exit 0**，结尾输出 `web-check: ALL GATES PASSED`。

- `pnpm install --frozen-lockfile`、`gen:check`、typecheck、ESLint、Vite build 全部通过
- Vitest：`Test Files 10 passed (10)`，`Tests 106 passed (106)`，0 失败
- Rust：`cargo fmt --all --check` 通过；`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过
- `cargo test --workspace --locked`：合计 **127 passed / 0 failed**（mall lib 75 含全部 v4 新增 owner/角色/成员关系单测；migrate 集成 13；skeleton 9；verify 真库集成 27，含全部 v4 新增集成测试；adapters/business/domain 各 1）
- 嵌入证据：`check-embedded: OK (11 web/dist files embedded in /tmp/v4-wt/target/debug/mall)`
- `ops/ci/check-baseline.sh`：exit 0（37 个基线文件一致）
- `check-embedded.sh` 独立负向/正向实测：空目录 exit 1（`no files under`）、仅含 0 字节文件目录 exit 1（`empty asset files are not accepted: zero.txt`）、缺失 binary exit 1；合法非空嵌入 exit 0。无 `|| true` 或吞错。

### 4.3 `regenerate_expected_catalog.py` 只读与逐字节一致

- AST 审计：import 仅 `__future__ / csv / io / os / subprocess / sys`（无网络库、无写文件 API）；全部 `query(...)` SQL 字面量均为 `SELECT`，经 `psql -X -q --csv -t -v ON_ERROR_STOP=1 -c` 执行；脚本自身只输出 stdout。
- 实测：在超级用户 `trae` 完成 `mall migrate` 的独立 PG17.12 库上，设 `PGOPTIONS="-c default_transaction_read_only=on"` 连续执行 2 次：均 exit 0，每次输出 **181,113 字节**，与提交的 `db/verify/expected_catalog.txt` **逐字节相等**（SHA256 均为 `40c9dbebf96f6a086bf708b05c899b744241826c5618b3abea7705380a588248`），库内 `mall` 表仍 70 张、迁移记录仍 1 行，无副作用。

## 5. 新基线安全性（派工重点 2）— PASS

1. 哨兵 `OWNER_SENTINEL = "\u{0}owner"`（`verify.rs` L64）确为真实 NUL 字符：
   - `decode_field`（L1005–1034）先拒绝任何含 `\0` 原始字节的字段；反斜杠白名单仅允许 `\\`、`\n`、`\r`、`\t`，**不存在任何能解码出 NUL 的转义**。因此基线任何合法字段解码后都不可能是哨兵；PostgreSQL `rolname` 在协议与 catalog 层亦禁止 NUL。双向唯一映射（expected 属主授权按表/函数/schema owner 映射哨兵，live 属主授权按 `alias` 映射哨兵，`verify.rs` L1888–2069）无碰撞面。
   - 别名启用条件（L1582–1620）：基线全部表/函数/schema 属主一致，且 live 全部表/函数/schema 属主一致等于同一角色；该角色不能是 15 个预置系统角色；若不同于基线属主还不得属于基线角色集（挡住应用角色 `mall_*` 整体接管属主）。任一对象属主偏离即使不一致→别名关闭→逐字面属主与 ACL 比对（fail-closed）。
2. 15 组**重编真实二进制黑盒**清单畸形测试（改 `expected_catalog.txt` → `cargo build -p mall --locked` → 对真实已迁移 PG17 库执行 `mall verify`）全部 exit 1，stderr 均带 `mall verify: embedded expected catalog is invalid:`：

| 用例 | 实测退出码 | 精确错误（摘录） |
|---|---|---|
| role 名含原始 NUL | 1 | `role name contains a NUL byte` |
| grantee 伪造 `\0owner` 转义 | 1 | `invalid escape \0` |
| grantee 伪造 `\u0000owner` 转义 | 1 | `invalid escape \u` |
| grantee 含原始 NUL | 1 | `table_grant grantee contains a NUL byte` |
| schema owner 含原始 NUL | 1 | `schema owner contains a NUL byte` |
| `role` 字段数 10（应 11） | 1 | `role expects 11 fields, got 10` |
| `role_membership` 字段数 6（应 7） | 1 | `role_membership expects 7 fields, got 6` |
| `role` bool 为 `yes` | 1 | `role can_login must be true/false` |
| `role` conn_limit 非整数 | 1 | `role conn_limit expects an integer` |
| 重复 `role` 行 | 1 | `duplicate role "mall_buyer"` |
| 重复 `role_membership` 行 | 1 | `duplicate role_membership` |
| 成员关系数与 header 不符 | 1 | `role_memberships header 0 does not match 1 role membership entries` |
| 未知顶层 key | 1 | `unknown key "rogue_section"` |
| `roles` header 计数 9≠8 | 1 | `roles header 9 does not match 8 role entries` |
| `table_owners` 计数与条目不符 | 1 | `table_owners header 70 does not match 69 owner entries` |

   测后恢复原始清单、重编干净二进制并复跑 `mall verify` → exit 0，worktree `git diff --exit-code HEAD` 干净。
3. `include_str!` 编译期嵌入不可运行时替换：在候选库基线正常的前提下，cwd 放置诱饵 `db/verify/expected_catalog.txt` 与 `docs/baseline/BL-1/B2B-Verify.sql`（含 `SELECT 1/0`），并同时注入 `MALL_VERIFY_SQL` / `MALL_EXPECTED_CATALOG` / `EXPECTED_CATALOG_PATH` / `B2B_VERIFY_SQL` / `MALL_VERIFY_CATALOG` 环境变量 → 仍 **exit 0** 正常通过。附加 `mall verify extra_arg` → exit 2；`PGHOST=127.0.0.1` → exit 2（拒绝非 Unix socket）。

## 6. 三形态与 B.3 契约实测（派工重点 3）— PASS

全部在独立真实 PG 17.12 集群、先核库内属主/成员关系/权限实际状态后测试：

| 形态 | 库内实测状态 | 执行身份 | 实测结果 |
|---|---|---|---|
| 1. 超级用户迁移 + verify | 全部对象属主 `trae`（OID 10 初始超级用户），无额外业务角色 | `PGUSER=trae` 执行 `mall migrate` 与 `mall verify` | migrate exit 0；verify **exit 0**：`OK (70 tables, 571 columns, 451 constraints, 135 policies, 8 roles, 70 RLS enabled+forced, 851 table grants, 14 column grants, 201 indexes, 43 triggers, 20 functions, 27 function grants, 9 schema grants, 0 default ACLs, 0 role memberships)`；脚本自带 ROLLBACK 后 `mall.users/orders/receipts` 行数均为 0（零残留） |
| 2a. 低权限 CREATEROLE 迁移 + 超级用户 verify | `lowpriv`（`LOGIN CREATEROLE`，非超级用户）获 DB CREATE 后执行 migrate exit 0；70 表属主唯一为 `lowpriv`；自动产生 7 条 `mall_* → lowpriv`，`grantor=trae, admin_option=true, inherit_option=false, set_option=false` | `PGUSER=trae`（测试超级用户）执行 `mall verify` | **exit 0**（OK 摘要同上：8 roles、0 role memberships）——7 条自动成员关系完整匹配 N-3 白名单并被豁免，其余仍严格比对 |
| 2b. 低权限同用户 verify（B.3 契约确认） | 同上低权限库（同用户 `lowpriv` 为非超级用户） | `PGUSER=lowpriv` 执行 `mall verify` | **exit 1**，stderr：`mall verify: B2B-Verify.sql script failed: error returned from database: new row violates row-level security policy for table "users"`。与 `I0-冻结包.md` **B.3（L192）原文**“在**隔离空测试库**用测试超级用户执行 `B2B-Verify.sql`”完全一致，失败发生在 Verify 脚本阶段（未走到目录误报通过），属预期契约而非缺陷 |
| 3. verify 用户 ≠ 属主 | 属主为 `trae`，另建 `verifier LOGIN SUPERUSER` | `PGUSER=verifier` 执行 `mall verify` | **exit 0**（OK 摘要同上）；若连接用户为非超级用户 `verifier_np`，则 exit 1（脚本阶段失败，符合 B.3 测试超级用户要求） |

## 7. 篡改复验（派工重点 1）— PASS

每组均用独立新集群；篡改前后均以 SQL 核实变更真实发生（非 no-op），再运行 `mall verify`。本人独立实测 **15 组篡改全部 exit 3 且报错精确命中对象**（12 组指定篡改 + 非超级用户新角色/成员 inherit 选项/既有角色属性共 3 组扩展负向），以及 `search_path` 污染 exit 0：

| # | 场景 | 库内前后证据（变更前 → 变更后） | verify 退出码 | 精确报错摘录 |
|---|---|---|---|---|
| T1 | R1 策略条件改写 | `cart_lines.own_lines` qual 由子查询表达式 → `true` | 3 | `policy changed: mall.cart_lines.own_lines (using: expected ..., found true; with_check: ... found true)` |
| T2 | R2 删除 `merchants` 全部策略 | 策略数 `2 → 0` | 3 | `missing policy: mall.merchants.coordinated`、`missing policy: mall.merchants.mall_admin` |
| T3 | 收回真实表授权 | `mall.audit` 对 `mall_command` SELECT ACL 行数 `1 → 0` | 3 | `missing table grant: mall.audit SELECT to mall_command` |
| T4 | 收回真实列授权 | `applications.reason` 对 `mall_admin` UPDATE ACL 行数 `1 → 0` | 3 | `missing column grant: mall.applications.reason UPDATE to mall_admin` |
| T5 | 单表 owner 改 verify 用户 | 篡改前 `PGUSER=verifier` 基线 verify exit 0；`mall.audit` owner `trae → verifier`（live 不再一致，别名关闭） | 3 | `table owner changed: mall.audit: expected trae, found verifier` |
| T6 | 单函数 owner 改 verify 用户 | `mall.actor(scope text)` owner `trae → verifier` | 3 | `function owner changed: mall.actor(scope text): expected trae, found verifier` |
| T7 | 单 schema owner 改 verify 用户 | schema `mall` owner `trae → verifier` | 3 | `schema owner changed: mall: expected trae, found verifier` |
| T8 | 计数中性 `REVOKE FROM trae + GRANT TO verifier` | 表级 ACL 总数 **`851 → 851` 不变**；`audit` SELECT 的 `trae` 授权消失（0）、`verifier` 授权新增（0→1） | 3 | `missing table grant: mall.audit SELECT to trae` + `unexpected table grant: mall.audit SELECT to verifier`（同时报出） |
| T9 | `CREATE ROLE zz_shadow LOGIN SUPERUSER` | `pg_roles` 新增行且 `rolcanlogin=true, rolsuper=true` | 3 | `role count: expected 8, found 9`、`unexpected role: zz_shadow` |
| T10 | `GRANT pg_read_all_data TO mall_buyer` | `pg_auth_members` 对应行 `0 → 1` | 3 | `unexpected role membership: pg_read_all_data -> mall_buyer (grantor trae, admin_option=false, inherit_option=true, set_option=true)` |
| T11 | `GRANT pg_monitor TO mall_buyer` | `pg_auth_members` 对应行 `0 → 1` | 3 | `unexpected role membership: pg_monitor -> mall_buyer (grantor trae, admin_option=false, inherit_option=true, set_option=true)` |
| T12 | 低权限形态撤掉 7 条自动成员中的 1 条 | 基线（7 条）用超级用户 verify exit 0；超级用户执行 `REVOKE mall_jobs FROM lowpriv GRANTED BY trae` 后 `mall_* → lowpriv` 行数 `7 → 6` | 3 | `role membership count: expected 0, found 6` 及其余 6 条全部逐条报 `unexpected role membership`（缺 1 条即整体不豁免，fail-closed） |
| E1（扩展） | 7 条自动成员中 1 条选项被改 | `GRANT mall_jobs TO lowpriv WITH INHERIT TRUE GRANTED BY trae` 后该成员 `inherit_option=t` | 3 | `role membership count: expected 0, found 7`，7 条全部不被豁免并报 unexpected |
| E2（扩展） | 新建非超级用户普通角色 | `CREATE ROLE zz_plain NOLOGIN` 存在 | 3 | 角色集合比对拒绝非环境新角色（`unexpected role` / 集合差异，rc=3） |
| E3（扩展） | 既有角色属性篡改 | `ALTER ROLE mall_buyer LOGIN`：`rolcanlogin f → t` | 3 | `role mall_buyer attributes changed: login: expected false, found true` |
| S1 | `search_path` 污染 | `ALTER DATABASE verify_db SET search_path = public, mall` + `ALTER ROLE trae SET search_path = mall, public`，会话实测 `current_setting('search_path')` = `mall, public` | **0**（另加 `PGOPTIONS='-c search_path=public,mall'` 再跑一次也 **0**） | 零假差异，OK 输出 70 tables / 8 roles / 851 table grants |

### 低危/提示级跟踪观察（不阻断本轮，建议后续版本收口）

- **SEC02-I004-v4-OBS-01（低/提示）**：N-2 为兼容“verify 用户 ≠ 属主 exit 0”而把连接角色 `current_user` 无条件列入环境角色豁免集（`verify.rs` L1726–1740，`env_live_roles.insert(live.current_user.clone())`）。实测若先 `CREATE ROLE zz_shadow LOGIN SUPERUSER`，再用 `PGUSER=zz_shadow` 连接本机隔离库执行 `mall verify`，该额外超级用户角色会作为“环境角色”从 `normalized_roles` 排除，导致 exit 0；同一库用正常 `PGUSER=trae` 执行则 exit 3（报告 T9）。作者 README/清单注释已明示 `current_user` 属环境角色豁免范围，故属已声明契约的已知边界而非未声明漏洞；影响限于 B.3 隔离测试库目录核查（不影响数据、不产生 RLS 放行）。建议后续由 Rust-01/DBA-01 评估将豁免限定为“具预期低权限形态的环境执行者”或把 `current_user` 豁免与已知非预置角色创建上下文绑定。**责任人**：Rust-01（改进建议，非本轮发布阻断项）；复核人：Security-02。证据：`evidence/env_role_exemption_probe.json`。

## 8. 证据与用例统计汇总

| 类别 | 实测用例/检查数 | 通过 | 失败 | 退出码 |
|---|---|---|---|---|
| bundle 自包含 / clone / fsck / 补丁重建 tree / MANIFEST 摘要 | 7 组 | 7 | 0 | 全部 exit 0 且摘要一致 |
| 供应链零 diff、13 处 40-hex、actionlint | 16 路径 + 13 uses + lint | 全过 | 0 | exit 0 |
| `web-check.sh` 全门禁（含 Vitest 106、Rust 127） | 1 套门禁（233 测试） | 106 + 127 | 0 | `web-check.sh` exit 0 |
| `check-baseline.sh` / `check-embedded` 负向与正向 | 1 + 4 | 5 | 0 | 负向 exit 1，正向 exit 0 |
| 生成脚本 AST 只读 + 真库只读事务字节一致 | 3 | 3 | 0 | exit 0，SHA256 相同 |
| 解析器 fail-closed 重编黑盒（15 负向 + 1 恢复） | 16 | 16 | 0 | 15× exit 1；恢复后 exit 0 |
| 三形态 + B.3（含非超级用户对照） | 5 | 5 | 0 | exit 0 / exit 1 符合契约 |
| 独立 runtime 黑盒场景合计（`runtime_results.json` 总计，含上表三形态 5 条） | 22 | 22 | 0 | 5 forms + 15 篡改（exit 3）+ search_path + 运行时诱饵 |

证据文件（同目录 `evidence/`）：
- `runtime_results.json`：本人独立 Python harness 22 条真实 PG 场景完整前后状态与输出摘录（机器可读）
- `parser_results.json`、`parser-test.log`：15 组畸形清单重编黑盒与恢复测试原始输出
- `gen_check_results.json`：生成脚本 AST/只读字节一致与 `check-embedded` 正负向实测结果
- `env_role_exemption_probe.json`：跟踪观察 SEC02-I004-v4-OBS-01 的双用户对照实测
- `web-check.log`：未改动 `ops/ci/web-check.sh` 完整标准输出（去 ANSI 颜色码）
- `check-baseline.log`、`packaging-and-toolchain.txt`：基线校验与工具链/打包摘要

## 9. 未执行项与边界声明

- 未在预发/生产执行（B.3 禁止）；未触发远程 GitHub CI、未 push、未合并、未部署；未接触真实凭据或外部数据库连接串。
- `expected_catalog.txt` 目录业务内容正确性由 DBA-01 独立签核；应用安全/权限主审（Security-01）与独立 QA（QA-01/QA-02）对同一候选 SHA 的回执按团队规范另行取得。
- 本轮通过仅代表 Security-02 在供应链、配置与 v4 修复复验范围内 PASS，**不构成发布授权**。
