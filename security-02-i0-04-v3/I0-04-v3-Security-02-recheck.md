# I0-04 v3 候选 — Security-02 复验签核回执

**签署结论：PASS（Security-02 职责范围复验通过，无阻断项）**

> 本回执仅签署本人负责的供应链、配置与 `mall verify` 验证工具安全性复验项。**不代表发布、合并或部署授权**，也不代替 DBA-01 对目录清单内容业务正确性的复核签核及 QA-01/QA-02、Security-01 的各自签核；所有必签角色须对同一候选 SHA `ee2d7bf96c315cb81e5d061c87f41db6aaef9730` 各自出具回执。

## 1. 候选、制品、独立性与环境

- **任务**：I0-04 v3 复验（Security-02，只读审查；实现/修复人 Rust-01，本人回避实现与修复，未参与提交）
- **候选 SHA**：`ee2d7bf96c315cb81e5d061c87f41db6aaef9730`（分支 `feat/i0-04-ci`）
- **父提交**：`a0dfbf49e698c713063062f3299fe0829852567f`（单提交直接父提交；`rev-list --count` 自根起共 15 个提交）
- **候选 tree 哈希**：`0f51143cbb3b5dd3fbff23ee149538520a516a54`（在 `a0dfbf49` 索引上应用 `0003` 补丁重建 `git write-tree` 结果完全一致）
- **UTC 起止**：开始 `2026-12-27T10:25:10Z`，结束 `2026-12-27T10:42:00Z`
- **环境**：Linux x86_64 沙箱；PostgreSQL `17.12`（H27 `17.12-0+deb13u1`）；rustc/cargo `1.85.1`；Node `v22.23.4`；pnpm `10.12.4`；`actionlint`（由本地持久 Go 模块缓存离线源码构建，`github.com/rhysd/actionlint@v1.7.7`）。
- **H27 预检**：轮次间 `/tmp` 被清理，本轮开始重新执行 `bash /tmp/hope-h27/preflight.sh` → **exit 0（`H27_PASS`）**，随后重新 `cargo fetch --locked`、完整构建并运行 `web-check.sh`。测试证据实时写入 workspace 交付目录。
- **隔离与只读纪律**：所有数据库测试均使用自建私有临时 PG 17.12 集群（目录 700、私有 Unix socket、`listen_addresses=''` 关闭 TCP、合成数据 `*.invalid`、迁移执行用户 `trae`），每场景独立集群并在 `finally` 中停库删目录；未 push、未触发远程 CI、未修改开发分支或提交、未接触真实凭据。结束时核实无残留 `postgres` 进程，所有临时 worktree 已移除，候选 worktree `git status` 干净。

## 2. 四项复验重点结论

| 重点 | 结论 | 核心证据（全部位于 `evidence/`） |
|---|---|---|
| **1. 篡改复验与 `search_path` 污染** | **PASS** | 独立构造 **20+ 组**私有集群实测（远超最少 8 组），每组均先验证库内变更真实发生。原 R1/R2 策略篡改、真实表/列授权收回，以及 owner 变更、属主 ACL 收回、真实 `GRANT OPTION` 增加、`GRANT mall_admin TO mall_buyer`、DROP INDEX、函数改名、`ALTER DEFAULT PRIVILEGES`（含全局 NULL namespace）、`NOINHERIT` 全部被拦截：在脚本未提前触达的变更上均为 **exit 3 且报错精确到对象/字段**；被 Verify SQL 自身依赖的变更（如 `actor` 改名）由 `B2B-Verify.sql` 先行拒绝返回 **exit 1**（同为非零 fail-closed 拦截，无误报放行）。`search_path` 四种污染组合全部 **exit 0 无假差异**。证据 `v3_security02_suite.py`、`v3-security02-suite.log`、`v3-supplement.log`（对主脚本中 B10 `actor` 改名预期为 3 而实际 exit 1 的说明见 3.1）。 |
| **2. 新基线与生成脚本安全性** | **PASS** | `include_str!` 编译期嵌入不可运行时替换（decoy env/cwd 忽略；多余 CLI 参数 exit 2）；TSV 新格式对 7 类畸形（未知键、字段数、`\q` 非法转义、悬空 `\`、同计数下重复对象、计数不符、重复 header）重编真实二进制后实测 **全部 exit 1**（`parser-blackbox-exit1.log`）；`regenerate_expected_catalog.py` 经 AST 与只读事务（`default_transaction_read_only=on`）实测确认只 SELECT、无网络、无写库、无文件写、仅 Python 标准库、不接 CI 自动改写（输出与提交清单逐字节一致 `cmp` exit 0）。 |
| **3. 供应链与回归** | **PASS** | `.github/workflows/ci.yml` 相对 v2 `a0dfbf49` **零 diff**，13 处 `uses:` 保持 40 位 commit SHA 不变（v2 已逐一 `git ls-remote` 核实），`actionlint` exit 0；依赖清单与锁文件（`Cargo.toml`/`Cargo.lock`/各 crate 清单/`web/package.json`/`web/pnpm-lock.yaml`）相对 `a0dfbf49` **零 diff**（exit 0）；未改动的 `web-check.sh` 在标准根文件系统 `/tmp` worktree 下**真实 exit 0**（`ALL GATES PASSED`）；`check-embedded` 空资源拒绝（0 字节文件）/空目录/缺二进制均 exit 1。证据 `01-workflow-supply-chain.txt`、`03-supply-chain-and-cli-extra-checks.txt`、`04-web-check-*.log/txt`、`05-check-embedded-negative.txt`。 |
| **4. v3 bundle 自包含与摘要** | **PASS** | bundle 5,805,980 字节 SHA256 `012b458dcc203b1b7312c17749245496444476597911cde9003f7f58a9b03442`、MANIFEST 6,870 字节 SHA256 `b09266512a00f9713147d4da33f53eeb098d7ef1ba275254fa300f1685123518` 均精确匹配；`0003` patch SHA256 `047af26357a290540ee5a2f0def333da7c49a8d0556c20bd93f1f7f4ac335eb5` 匹配 MANIFEST。干净空仓库（无 `.git/shallow`）`git bundle verify` exit 0、`fetch` exit 0、`git fsck --full` **exit 0 且无缺失对象**、`git clone -b feat/i0-04-ci` exit 0，派工给定 `git fetch` 命令在主仓 exit 0。证据 `00-bundle-and-chain-verification.txt`。 |

## 3. Item 1 详证：篡改与污染逐组实测

### 3.1 主要测试矩阵（每组独立全新 PG 17.12 集群）

| 用例 | 库内变更已核实的证据（前后对比） | `mall verify` 实测退出码 | 精确报错 / 说明 |
|---|---|---|---|
| B00 干净基线 + 外部诱饵 env/cwd（伪造 TSV 与 `DROP TABLE mall.users` SQL） | 未发生变更（对照） | **0** | 输出 `OK (70 tables, 571 columns, 451 constraints, 135 policies, ...)`；跑完 70 表非零行列表 `[]`（零残留），诱饵未被执行/读取 |
| B01 原 R1 策略条件改写 `cart_lines.own_lines USING(true) WITH CHECK(true)` | `qual`/`with_check` 由子查询表达式变为 `true / true` | **3** | `policy changed: mall.cart_lines.own_lines (using: expected ..., found true; with_check: ...)` |
| B02 原 R2 删除 `mall.merchants` 全部策略 | 策略数 `2 → 0` | **3** | `policy count: expected 135, found 133`、缺失 `coordinated`、`mall_admin` |
| B03 收回真实表授权 `REVOKE SELECT ON mall.audit FROM mall_command` | `has_table_privilege` `t → f` | **3** | `missing table grant: mall.audit SELECT to mall_command`（count 851→850） |
| B04 收回真实列授权 `REVOKE UPDATE (reason) ON mall.applications FROM mall_admin` | `has_column_privilege` `t → f` | **3** | `missing column grant: mall.applications.reason UPDATE to mall_admin`（count 14→13） |
| B05 owner 变更 `ALTER TABLE mall.audit OWNER TO mall_jobs` | `pg_tables.tableowner` `trae → mall_jobs` | **3** | `table owner changed: mall.audit: expected trae, found mall_jobs`（并精确报原属主 ACL 变化） |
| B06 属主 ACL 收回 `REVOKE SELECT ON mall.audit FROM trae` | `relacl` `{trae=arwdDxtm/...}` → `{trae=awdDxtm/...}`（`r` 移除） | **3** | `missing table grant: mall.audit SELECT to trae`（count 851→850） |
| B07 新增带 GRANT OPTION 授权 `GRANT SELECT ON mall.merchants TO mall_buyer WITH GRANT OPTION` | `is_grantable=true` 记录 `0 → 1` | **3** | `unexpected table grant: mall.merchants SELECT to mall_buyer WITH GRANT OPTION`（count 851→852） |
| B07b 属主 `REVOKE GRANT OPTION FOR SELECT ON mall.audit FROM trae` | **`acl_changed=False`**（owner 在 `relacl` 中 `is_grantable` 本就为 `false`，属 no-op） | **0**（正确） | 未发生 ACL 变化时返回 0 是正确行为，非漏报；真实 GRANT OPTION 变化已由 B07/B07c 验证 exit 3 |
| B07c 已有真实授权追加 GRANT OPTION `GRANT SELECT ON mall.audit TO mall_command WITH GRANT OPTION` | `mall_command` 的 SELECT `is_grantable` `false → true` | **3** | `missing table grant: mall.audit SELECT to mall_command` + `unexpected table grant: ... WITH GRANT OPTION`（见 `v3-supplement.log`） |
| B08 `GRANT mall_admin TO mall_buyer`（角色成员关系） | `pg_auth_members` 对应记录 `0 → 1` | **3** | `unexpected role membership: mall_admin -> mall_buyer (grantor trae, admin_option=false)` |
| B09 `DROP INDEX mall.audit_time`（非约束 BRIN 索引） | `pg_class` 中 `audit_time` 记录 `1 → 0` | **3** | `index count: expected 201, found 200`、`missing index: mall.audit.audit_time` |
| B10 `mall.actor(text)` 改名为 `actor_sec02_renamed` | 函数名已改（新函数计数 1） | **1**（fail-closed 拦截） | `B2B-Verify.sql script failed: ... function actor(unknown) does not exist` —— `B2B-Verify.sql` 自身调用 `actor()`，脚本先失败退出 1，**同样被阻断，非误报放行**（原始主日志中该条 `PASS=False` 仅因脚本预设 exit 3，实为非零拦截） |
| B10b 未被 Verify SQL 直接调用的函数 `validate_journal()` 改名（验证目录层 exit 3） | 函数名 `validate_journal` → `validate_journal_sec02_renamed` | **3** | `missing function: mall.validate_journal()`、`unexpected function: mall.validate_journal_sec02_renamed()`（并一致报出引用它的触发器定义与函数 ACL 差异） |
| B11 `ALTER DEFAULT PRIVILEGES IN SCHEMA mall GRANT SELECT ON TABLES TO mall_buyer` | `pg_default_acl`（schema mall）行数 `0 → 1` | **3** | `unexpected default ACL: role=trae namespace=mall objtype=r entries=mall_buyer:SELECT:false` |
| B11b 全局 `ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO mall_buyer`（namespace NULL） | `pg_default_acl`（`defaclnamespace IS NULL`）行数 `0 → 1` | **3** | `default ACL count: expected 0, found 1`（`namespace=-` 记录被全量比对捕获） |
| B12 `ALTER ROLE mall_buyer NOINHERIT` | `pg_roles.rolinherit` `t → f` | **3** | `role mall_buyer attributes changed: inherit: expected true, found false` |

**代码层观察（支撑结果可信度）**：属主别名兼容仅在 live owner 等于当前连接迁移执行者时规范化映射到基线 owner（`verify.rs` `compare_catalogs`），非属主角色（如 `mall_jobs`）变更不会被别名机制掩盖；`table_grants` 包含属主显式 ACL（851 条），但属主 ACL 的 `grantor`/`is_grantable` 归一化差异若完全无 ACL 变化（B07b）不会误报。角色成员关系仅统计 `gr.rolname LIKE 'mall_%' OR mr.rolname LIKE 'mall_%'`（含双向：`mall_admin` 作为被授角色或 `mall_buyer` 作为被授角色成员均命中过滤条件），`GRANT <普通角色> TO mall_buyer` 这类 `mr` 侧为 `mall_*` 的成员关系也会被纳入比对。

### 3.2 `search_path` 污染测试（要求 exit 0 无假差异）

- 测试组合 1：`ALTER DATABASE verify_db SET search_path = mall, public` + `ALTER ROLE trae SET search_path = mall, public` + 进程 env `PGOPTIONS='-c search_path=public,mall'`（三重同时注入）→ `mall verify` **exit 0**，输出与干净库完全一致的 `OK (...)`，0 条假差异。
- 测试组合 2：将库级与角色级 `search_path` 改为 `public, mall`（`public` 排最前）+ `PGOPTIONS='-c search_path=public,mall'` → `mall verify` 仍 **exit 0**，0 条假差异。
- 代码确认（`verify.rs` L423–L478）：目录读取在独立事务中执行 `BEGIN` → `SET LOCAL search_path = pg_catalog` → 只读 catalog 查询（全 schema 限定）→ `ROLLBACK`，不受库/角色/会话 GUC 影响，结束后事务回滚无残留状态泄漏。

## 4. Item 2 详证：新基线与只读生成脚本安全性

- **`include_str!` 不可运行时篡改**：`verify.rs` L29–L30 仍为编译期 `include_str!`；`settings_from_env()` 只读连接参数键；`mall verify --catalog /tmp/fake.txt` 实测 **exit 2**（拒绝额外参数）；B00 中放置诱饵文件并设置环境变量仍被忽略。
- **TSV 新格式解析 fail-closed（黑盒重编二进制实测，`parser-blackbox-exit1.log`）**：在独立临时 worktree 逐次篡改 `expected_catalog.txt` 并 `cargo build -p mall --locked` 重编二进制（每次均确认编译 exit 0），连接有效干净测试库执行 `mall verify`，7 组全部返回 **exit 1** 且 stderr 精确给出 `embedded expected catalog is invalid: <原因>`：
  1. 未知键 `evil_unknown_key` → exit 1（`unknown key "evil_unknown_key"`）
  2. 字段数错误（`policy` 仅 3 列）→ exit 1（`policy expects 7 fields, got 3`）
  3. 非法转义 `\q` → exit 1（`invalid escape \q`）
  4. 字段末尾悬空反斜杠 `\` → exit 1（`ends with a dangling backslash`）
  5. 重复对象（替换一行造成两个 `table\taccounts`，**总行数与 header 保持 70 不变**）→ exit 1（`duplicate table "accounts"`，证明不依赖计数不符也能拦截重复对象）
  6. header 计数不符（`indexes` 201→202，条目不变）→ exit 1（`indexes header 202 does not match 201 index entries`）
  7. 重复 header（两行 `tables\t70`）→ exit 1（`duplicate header "tables"`）
  - 静态核对同时确认：所有 `BTreeSet`（table/column/function/schema grant、default ACL、role membership）插入时显式检查 `!insert(...)` 报 `duplicate`；schema 必须恰好 1 行 `mall` 且每张表有对应 `table_owner`；词法级 `normalize_sql` 对单引号/E 字符串、dollar-quoted 函数体、双引号标识符内部空白不做折叠，Python 生成脚本与 Rust 规范化器逻辑同源（生成结果与提交清单逐字节一致已实证）。测完已恢复原始清单并重编干净二进制复核 `check-embedded` exit 0。
- **`db/verify/regenerate_expected_catalog.py` 只读性**：
  - AST 审计：导入仅 `__future__`、`csv`、`io`、`os`、`subprocess`、`sys`（纯标准库，无 `socket`/`urllib`/`http`/`requests` 等网络模块、无第三方依赖）；`subprocess.run` 仅 1 处且 `shell` 非 True，命令为固定参数 `psql -X -q --csv -t -v ON_ERROR_STOP=1 -c <硬编码 SQL>`；无 `open` 写模式、无 `write_text`/`write_bytes` 文件写调用；全部 **17 处 `query(...)`** SQL 均以 `SELECT` 开头（已按源码偏移排序拼接 AST 字符串核验 `all_query_calls_SELECT=True`）。
  - 实库只读运行：在全新迁移集群上设 `PGOPTIONS='-c default_transaction_read_only=on'` 调用脚本（脚本会在末尾追加 `-c search_path=pg_catalog`，只读事务 GUC 保留生效），脚本 **exit 0**，stdout 179,451 字节，与提交的 `expected_catalog.txt` **`cmp` 逐字节相同（exit 0）**；执行前后库内 70 表总行数均为 `0`、无写库副作用。若该脚本试图执行任何 INSERT/DDL，在只读事务下会直接报错退出（非 0），实测未发生。
  - 不接自动改写：`grep` 确认 `.github/`、`ops/`、`app/`、`build.rs` 中均无 `regenerate_expected_catalog` 引用；CI 与 `web-check.sh` 不会调用它覆盖基线。脚本只向 stdout 输出，文件落盘与提交由人工复核完成。

## 5. Item 3 与 Item 4 详证

- **供应链零改动与 SHA 固定**：
  - `git diff --exit-code a0dfbf49 ee2d7bf -- .github/workflows/ci.yml` → **exit 0**；13 处 `uses:` 与 v2 完全一致，全部为 40 位小写 hex commit SHA（v2 轮次已逐一与 `git ls-remote https://github.com/...` 远端 tag 实际 commit 核对一致）；`permissions: contents: read`、触发器、registry 检查步骤均未变；`actionlint` exit 0；`web/.npmrc` 仅 `registry=https://registry.npmjs.org/`。
  - `git diff --exit-code a0dfbf49 ee2d7bf -- Cargo.toml Cargo.lock app/mall/Cargo.toml crates/*/Cargo.toml web/package.json web/pnpm-lock.yaml` → **exit 0**（零新增依赖）。
- **回归实测**：
  - `ops/ci/web-check.sh`（未做任何脚本/超时修改，标准根文件系统 `/tmp/v3-sec02-repo` worktree 运行）：**真实 exit 0**，末尾 `web-check: ALL GATES PASSED`。Vitest **10 测试文件 / 106 用例全部通过**（`generate-api.test.mjs` 5 用例耗时 1730ms）；`cargo fmt --all -- --check` 通过；`clippy --workspace --all-targets --locked -- -D warnings` 通过；`cargo test --workspace --locked` **111 通过 / 0 失败**（67 单元 + 13 迁移 + 9 冒烟 + 19 verify 集成 + 3 crate lib）；`check-embedded: OK (11 web/dist files embedded ...)`。
  - `check-embedded.sh` 独立负向：0 字节文件 `zero.js` 混入 dist 时 **exit 1**（`empty asset files are not accepted`）；空 dist 目录 **exit 1**；二进制不存在 **exit 1**；正常非空资源 **exit 0**。
- **Bundle 自包含**：
  - 干净空目录 `git init -q`（无 shallow 文件、无任何已有对象）：`git bundle verify` exit 0（“记录一个完整历史”）、`git fetch <bundle> refs/heads/feat/i0-04-ci:refs/heads/feat/i0-04-ci` exit 0、`git fsck --full` exit 0（输出空，无 dangling 缺失对象）；`rev-list --count` = 15，root 提交 `4759fb8f960cb7b5eb9ebe57305a0b9d55e4d570` 为 `HEAD` 祖先（`merge-base --is-ancestor` exit 0）；`git clone -b feat/i0-04-ci <bundle>` exit 0 且 `HEAD`/`tree` 一致；派工给定 `git fetch ... feat/i0-04-ci:feat/i0-04-ci` 在主工作区仓库同样 exit 0。
  - 上一轮 v2“完整包缺父提交”的问题在 v3 已彻底修复。

## 6. 跟踪项与未执行项（均不阻断本次 PASS）

- **T01（低，环境性能提示，非本轮代码引入）**：I0-03 既有的 `web/tests/generate-api.test.mjs` 未显式设 `testTimeout`（默认 5000ms）。在 `/home/trae` 宿主机 virtiofs 挂载路径下的 worktree 内运行 `web-check.sh` 时，实测 `generateExpected()` 单次墙钟耗时约 **6.2–6.8s**，导致 `web-check.sh` 连续 2 次以 `TestTimeoutError: 5000ms` 失败 exit 1（Vitest 报 jsdom 环境初始化累计 207s）；将同一候选未改动代码放到标准根文件系统 `/tmp` worktree 后，同一测试仅 **1730ms** 完成且 `web-check.sh` **exit 0**。属挂载文件系统 I/O 性能导致的超时敏感点，与本轮 v3 改动无关；建议后续非阻断轮次把该测试超时显式调大到 30s 以消除跨环境抖动。相关日志已完整如实记录于 `04-web-check-summary.txt`。
- **T02（提示，bundle HEAD 引用）**：bundle 仅含 `refs/heads/feat/i0-04-ci` 分支引用、未打包 `HEAD` 符号引用，因此不带 `-b` 的 `git clone <bundle>` 会提示 `远程 HEAD 指向一个不存在的引用` 而不自动 checkout；使用 `git clone -b feat/i0-04-ci` 或派工给定的 `git fetch` 均 exit 0，不影响取码正确性。
- **未执行项**：真实 GitHub Actions 平台流水线（禁触发远程 CI）；k6 实际压测（v3 未改 k6 脚本，沿用首轮 inspect 4/4 exit 0 结论）；`cargo audit`/`npm audit` 漏洞库审计（沙箱无工具/advisory 缓存且限域名，本轮依赖与锁文件相对 v2 零 diff）；代码覆盖率工具统计（沙箱缺覆盖率工具）；`expected_catalog.txt` 业务内容正确性（按分工由 DBA-01 独立核验）。

## 7. 签署

- 候选 `ee2d7bf96c315cb81e5d061c87f41db6aaef9730`（父 `a0dfbf49`，tree `0f51143cbb3b5dd3fbff23ee149538520a516a54`）在本轮 Security-02 四项复验重点上全部 **PASS**：未发现高危、严重、业务数据错误、核心路径失败或必检门禁失败问题。
- **本人 Security-02 独立签署：PASS**（仅限上述供应链、配置、验证工具安全性与回归项）。发布与合并仍须取得 DBA-01、其余必签安全岗与独立 QA 对同一候选 SHA 的通过回执并获用户授权。

**Security-02 签署时间（UTC）**：`2026-12-27T10:42:00Z`
