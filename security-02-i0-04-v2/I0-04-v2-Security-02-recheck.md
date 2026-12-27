# I0-04 v2 整改候选 — Security-02 阻断项复验回执

**本人负责项复验结论：PASS**（`SEC02-I004-01`、`SEC02-I004-02` 两条阻断项均已关闭；本轮指定的目录基线安全性与关联回归全部 PASS）

> 签署边界：本回执仅为 Security-02 对本人上轮提出的两条阻断项及本轮指定复验项的独立通过回执，**不代表发布或合并授权**，也不代替 DBA-01 对目录清单内容正确性的签核、Security-01 与 QA-01/QA-02 的各自签核。凡发布仍须按规则取得全部必签角色对同一候选 SHA 的回执。

## 1. 版本、制品、独立性与环境

- **任务**：I0-04 v2 阻断项复验（Security-02，只读、回避实现与修复；实现/修复人 Rust-01）
- **新候选 SHA**：`a0dfbf49e698c713063062f3299fe0829852567f`（分支 `feat/i0-04-ci`）
- **父提交**：`99def6a1c1e83fa87c164690715dfaf018757f7a`（与指定一致，单一直接父提交）
- **新候选 tree 哈希**：`266a33f268be3e7dc03aaeeba7e169afdd5e8232`
- **UTC 起止**：开始 `2026-12-27T09:48:26Z`，结束 `2026-12-27T09:59:00Z`
- **环境**：Linux x86_64 沙箱；PostgreSQL `17.12`（H27 `17.12-0+deb13u1`）；rustc/cargo `1.85.1`；Node `v22.23.4`；pnpm `10.12.4`；`actionlint`（离线源码构建自本地缓存 `github.com/rhysd/actionlint@v1.7.7`）。
- **环境说明**：沙箱在本轮中途（约 17:24 北京时间）发生过一次环境重启/快照恢复，宿主重新下发了 `/tmp/hope-h27` 引导脚本并自动快照了本人上一轮交付文件（主工作区分支推进至平台快照 `f8ecda3`）。本人在本轮**重新执行** `bash /tmp/hope-h27/preflight.sh`（exit 0，`H27_PASS`），重新 `cargo fetch --locked` / 构建 v2 `mall` 二进制、重新 `pnpm install` 安装前端依赖后开展全部实测；未沿用重启前的任何二进制或测试库。
- **隔离与清理**：所有数据库测试均使用自建私有临时 PG 17.12 集群（目录 700、私有 Unix socket、`listen_addresses=''`、合成数据），每场景独立集群，`finally` 中停库并删除目录。结束时核实无残留 `postgres` 进程；临时 worktree 已清理；候选仓库源码与锁文件零改动。
- **制品摘要核验**：
  - `i0-04-ci-full-v2.bundle`：实测字节数 **5,735,137**，SHA256 `aafe7e0a067e71374c2ac9c08cbf3a3af7a6eab9a9884567542ac5bcf8f066ff`（匹配给定 `aafe7e0a…66ff` 及 MANIFEST）。
  - `0002-fix-i0-04-security-remediation.patch`：SHA256 `fed62d261e16bcaf5d17cb58d70b95adc962497bb4e24245c687d3b6699445af`（80,773 字节，与 MANIFEST 一致）；在 `a0dfbf4` 上 `git apply --check --reverse` 退出 0。
  - 候选代码一致性核验：从干净 `/tmp` 仓库经 **v1 完整包（SHA256 `7c5924f4…a8db`）+ v2 增量包（SHA256 `bcb4509c…e5af`）** 链路取到同一 `a0dfbf4`（tree `266a33f2…`），并在 `8fdd05b5` 索引上依次应用 `0001` + `0002` 重建 tree 同样为 `266a33f268be3e7dc03aaeeba7e169afdd5e8232`；`i0-04-ci-full-v2.bundle` 在具备前置对象后取出的 tree 亦完全相同。故测试二进制确实对应授权候选代码。
  - 打包观察（非代码阻断，列跟踪 T01）：`i0-04-ci-full-v2.bundle` 单独 clone/fetch 报缺 `8fdd05b5`（`99def6a1` 浅边界之前的父提交对象未入包但头未声明 prerequisite），已通过组合增量包方式消除歧义。

## 2. 逐项复验结论

| 复验项 | 结论 | 关键实测结果与证据位置 |
|---|---|---|
| **1. SEC02-I004-02** `mall verify` 篡改拦截 | **PASS** | 五类篡改（策略改宽/删策略/撤销真实表或列授权/缩窄列类型/删 CHECK 约束）均 **exit 3** 且报错精确到对象名与差异字段；上轮三条原始复现全部符合真实行为（R1/R2 为 exit 3，R3 已核实为基线 no-op，见下节）；策略角色 `mall_buyer` 改 `PUBLIC` 与新增多余表/列授权均成功拦截。未再发现误报通过。 |
| **2. SEC02-I004-01** Action SHA 固定 | **PASS** | `.github/workflows/ci.yml` 共 **13 处 `uses:`**，Python 正则断言全部为 `@<40 位小写 hex>` 且与对应 tag 的真实 commit 一致；`git ls-remote https://github.com/...` 只读核对 5 个 tag 全部匹配（`pnpm/action-setup@v4` 取 annotated tag 剥离后的 commit `^{}`）；`actionlint` exit 0。 |
| **3. 目录基线安全性**（内容正确性交 DBA-01） | **PASS** | 仅编译期 `include_str!` 嵌入，运行时无任何 env/CLI/cwd 路径可替换或污染（decoy 测试实测忽略）；仓库内未提交或执行任何生成脚本，CI 与 `build.rs` 不生成该文件，改动只能走 git 版本与候选 SHA 评审；TSV 解析严格字段数/未知键拒绝/计数去重核对，解析错误 fail-closed 返回 exit 1。 |
| **4. 关联回归** | **PASS** | `web-check.sh` 完整门禁 **exit 0**（Vitest **10 文件 / 106 用例通过**；Rust **95 通过 / 0 失败**，其中 verify 集成测试 9/9 含全部新增负向用例；fmt、clippy `-D warnings` 通过；`check-embedded` 11 个文件嵌入成功）；`check-embedded` 空文件（0 字节资源）/空目录/缺二进制负向全部 **exit 1** 拒绝。锁文件与 `package.json`/`Cargo.toml` 相对 `8fdd05b5` 仍零 diff。 |

## 3. SEC02-I004-02 详证与 `mall.audit` 授权的更正说明

测试脚本与完整日志：[`evidence/mall_verify_v2_adversarial.py`](./evidence/mall_verify_v2_adversarial.py)、[`evidence/02-mall-verify-adversarial.log`](./evidence/02-mall-verify-adversarial.log)（脚本自身 exit 0，`SUMMARY failures=0 failed_cases=[]`）。所有篡改均先打印库内前后真实状态证明变更已发生，再验证 `mall verify` 返回码与 stderr 子串。

### 3.1 五类篡改重造（独立全新集群）

| 用例 | 库内真实变化证据 | `mall verify` exit | 精确报错（实测 stderr 片段） |
|---|---|---|---|
| T1 改写策略条件：`ALTER POLICY own_lines ON mall.cart_lines USING (true) WITH CHECK (true)` | `qual`/`with_check` 由 `(cart_id IN (SELECT ...))` 变为 `true` | **3** | `policy changed: mall.cart_lines.own_lines (using: expected (cart_id IN ( SELECT carts.id FROM mall.carts)), found true; with_check: ...)` |
| T2 删单条策略：`DROP POLICY own_lines ON mall.cart_lines`（表上仍保留其他策略，非清表级联） | `cart_lines` 策略计数由有该策略到 `count=0` | **3** | `policy count: expected 135, found 134`、`missing policy: mall.cart_lines.own_lines` |
| T3a 收回真实存在的表授权：`REVOKE SELECT ON mall.audit FROM mall_command` | `has_table_privilege` 由 **`t` → `f`**（撤销前已断言为 `t`） | **3** | `table grant count: expected 291, found 290`、`missing table grant: mall.audit SELECT to mall_command` |
| T3b 收回真实存在的列授权：`REVOKE UPDATE (reason) ON mall.applications FROM mall_admin` | `has_column_privilege` 由 **`t` → `f`**（撤销前为 `t`，`mall_admin` 无表级 UPDATE） | **3** | `column grant count: expected 14, found 13`、`missing column grant: mall.applications.reason UPDATE to mall_admin` |
| T4 缩窄列类型：`ALTER TABLE mall.users ALTER COLUMN password_hash TYPE varchar(4)` | 列类型由 `text` 变为 `character varying(4)` | **3** | `column type changed: mall.users.password_hash: expected text, found character varying(4)` |
| T5 删约束：`ALTER TABLE mall.stock DROP CONSTRAINT stock_on_hand_check`（v1 曾漏报且 Verify 脚本未覆盖此约束） | 约束计数存在性由 `1` 变为 `0` | **3** | `constraint count: expected 451, found 450`、`missing constraint: mall.stock.stock_on_hand_check` |

（补充：另测 `REVOKE UPDATE (title) ON mall.stores FROM mall_supplier`，`mall verify` 返回 **exit 1**，因为 `B2B-Verify.sql` 自身用 `mall_supplier` 执行 `UPDATE stores SET title` 先触发权限失败。exit 1 与 exit 3 均为非零 fail-closed 拒绝，符合“脚本失败 1 / 脚本通过但目录不符 3”的既定退出码契约，不存在放行。）

### 3.2 上轮三条原始复现重跑及 `mall_admin` no-op 核查（含自我更正）

1. **R1 策略改宽 `mall.cart_lines.own_lines` → `FOR ALL TO PUBLIC USING (true) WITH CHECK (true)`**：
   - 库内实测 `roles={public}, qual=true`；v2 **exit 3**，精确列出 `roles: expected mall_buyer, found public` 及 `using`、`with_check` 差异。
2. **R2 删除 `mall.merchants` 全部策略**：
   - 库内实测策略数 `2 → 0`；v2 **exit 3**，列出 `policy count: expected 135, found 133` 及缺失的 `mall.merchants.coordinated`、`mall.merchants.mall_admin`。
3. **R3 `REVOKE SELECT ON mall.audit FROM mall_admin` —— 作者 no-op 说法成立，本人正式承认并更正**：
   - 基线库内实测 `mall.audit` 的 `relacl = {trae=arwdDxtm/trae,mall_command=ar/trae}`：除 owner 外只有 `mall_command` 的 `ar`（INSERT+SELECT），**基线本来就没有给 `mall_admin` 任何 `mall.audit` 授权**；`has_table_privilege('mall_admin','mall.audit','SELECT')` 在 `REVOKE` **前后均为 `f`**，`relacl` 字符串前后逐字节不变（`NO_OP=True`）。
   - 因此该 `REVOKE` 没有改变数据库权限状态，v2 对未发生变化的库返回 **exit 0** 是**正确行为，不是误报**。
   - 本人在此明确承认上一轮选择该对象做撤销探针时未先核对基线 `has_table_privilege`，该单点例证属于无效撤销（no-op），**予以撤回**。上一轮阻断结论本身当时仍由 R1（策略改宽 exit 0）与 R2（删策略 exit 0）独立支撑，并非依赖 R3。本轮已改用基线真实存在的 `mall_command SELECT` 授权（T3a）与真实列授权（T3b）重测，均确认 exit 3 精确拦截。

### 3.3 作者未覆盖的两种补充篡改

- **把策略角色从 `mall_buyer` 改成 `PUBLIC`**：
  - **N1b（纯角色变化，脚本不触达的 `cart_lines.own_lines`）**：`ALTER POLICY own_lines ON mall.cart_lines TO PUBLIC`（表达式 `qual`/`with_check` 完全不变），库内 `roles` 由 `{mall_buyer}` 变为 `{public}`；`mall verify` **exit 3**，报错精确：`policy changed: mall.cart_lines.own_lines (roles: expected mall_buyer, found public)`。证明策略目录的 `roles` 字段比对确实生效，而非只靠脚本间接报错。
  - 对照 N1（在 Verify 脚本会写 `addresses` 的表上把 `own_address` 角色改为 `PUBLIC`）：同样被拦截（exit 1，`new row violates row-level security policy for table "addresses"`，因策略扩大后覆盖到 Verify 使用的角色）。
- **给表加一条多余授权**：
  - `GRANT SELECT ON mall.merchants TO mall_buyer`（实测 `has_table_privilege` 前 `f` 后 `t`）：`mall verify` **exit 3**，报 `table grant count: expected 291, found 292` 与 `unexpected table grant: mall.merchants SELECT to mall_buyer`。
  - 追加列级多余授权 `GRANT SELECT (email) ON mall.users TO mall_buyer`（前 `f` 后 `t`）：**exit 3**，报 `column grant count: expected 14, found 15` 与 `unexpected column grant: mall.users.email SELECT to mall_buyer`。
- 正常基线对照：干净迁移库 `mall verify` **exit 0**（`OK (70 tables, 571 columns, 451 constraints, 135 policies, 7 roles, 70 RLS enabled+forced, 291 table grants, 14 column grants)`）。静态核对 `verify.rs` 的表级 ACL 仅排除授予表 owner 自身的 `aclexplode` 项（owner 天然拥有全部权限），`PUBLIC`（grantee=0）及所有非 owner 角色的额外授权/`WITH GRANT OPTION` 均纳入比对，无绕过缺口。

## 4. SEC02-I004-01 Action SHA 详证（证据 `evidence/01-action-sha-verification.txt`）

`ci.yml` 13 处 `uses:`（L39, L42, L47, L78, L90, L96, L101, L137, L150, L215, L218, L223, L244）：

| Action | `ci.yml` 固定 SHA | `git ls-remote` 实测远端 tag 结果 | 一致性 |
|---|---|---|---|
| `actions/checkout@v4`（4 处） | `11d5960a326750d5838078e36cf38b85af677262` | `refs/tags/v4` = `11d5960a326750d5838078e36cf38b85af677262`（无 `^{}`，轻量 tag 直指 commit） | 一致 |
| `pnpm/action-setup@v4`（3 处） | `b906affcce14559ad1aafd4ab0e942779e9f58b1` | `refs/tags/v4` = `f40ffcd9367d9f12939873eb1018b921a783ffaa`（annotated tag 对象），`refs/tags/v4^{}` = `b906affcce14559ad1aafd4ab0e942779e9f58b1` | 与剥离后 commit 一致（正确固定法） |
| `actions/setup-node@v4`（3 处） | `49933ea5288caeca8642d1e84afbd3f7d6820020` | `refs/tags/v4` = `49933ea5288caeca8642d1e84afbd3f7d6820020`（轻量 tag） | 一致 |
| `actions/cache@v4`（2 处） | `0057852bfaa89a56745cba8c7296529d2fc39830` | `refs/tags/v4` = `0057852bfaa89a56745cba8c7296529d2fc39830`（轻量 tag） | 一致 |
| `actions/upload-artifact@v4`（1 处） | `ea165f8d65b6e75b540449e92b4886f43607fa02` | `refs/tags/v4` = `ea165f8d65b6e75b540449e92b4886f43607fa02`（轻量 tag） | 一致 |

- 发布者：4 个 `actions/*` 为 GitHub 官方 `actions` 组织；`pnpm/action-setup` 为 pnpm 官方项目组织（此前已认定的可信发布者，现固定到不可变 commit SHA）。
- 既有 PASS 项复核无回退：`permissions: contents: read` 最小、无 `pull_request_target`、无 `secrets` 引用或 `echo secrets`；`actionlint` exit 0。另 `.npmrc` 移至 `web/.npmrc`（内容仅 `registry=https://registry.npmjs.org/`），`web` job 增加 fail-closed 的官方 registry 断言步骤；`ci.yml` 新增 registry 断言本身无秘密回显。

## 5. 新增目录基线安全性（item 3，证据 `evidence/03-catalog-baseline-security.txt`）

- **不被外部输入污染**：
  - `EXPECTED_CATALOG` 为 `include_str!("../../../db/verify/expected_catalog.txt")` 编译期嵌入常量；`settings_from_env()` 只读取 6 个连接参数键（`PGHOST`、`PGPORT`、`PGUSER`、`PGDATABASE`、`PGPASSWORD`、`MALL_VERIFY_CONNECT_TIMEOUT_SECS`），不读取任何清单/脚本路径环境变量。
  - `cli.rs` 拒绝多余参数（实测 `mall verify --catalog /tmp/fake.txt` → **exit 2**）；在工作目录放置诱饵 `db/verify/expected_catalog.txt` 和 `docs/baseline/BL-1/B2B-Verify.sql`（`DROP TABLE mall.users;`），并设置 `MALL_VERIFY_SQL`/`MALL_EXPECTED_CATALOG` 环境变量，干净库上仍 **exit 0** 且未执行诱饵（若有读取会因表被删或 TSV 计数不符失败）。
  - 目录查询 SQL 全为静态字符串常量，无外部拼接。
- **生成脚本不可被篡改/无注入链**：
  - 仓库内**未提交任何生成 `expected_catalog.txt` 的脚本**（`ops/`、`.github/`、`scripts/` 中无引用，`db/verify/` 仅有 `expected_catalog.txt` 与 `.gitkeep`），CI 与 `build.rs` 均不重新生成该文件——不存在可被篡改后在构建/CI 时重写基线的生成脚本链。
  - 文件为纯静态 TSV 文本，只能通过 git 提交修改（必然改变候选 tree 与 SHA，受候选 SHA 锁定、代码评审和 DBA-01 独立复核约束）。
- **解析器 fail-closed**：按 `\t` 切分并严格校验每类记录字段数（如 `column` 必须 5 列、`policy` 必须 7 列）；未知 key 报错；布尔字段仅接受 `true`/`false`；`BTreeMap`/`BTreeSet` 去重后必须与头部声明计数相等（重复行、丢行、改计数均失败）；解析失败返回 `VerifyError::CatalogFixture`，`exit_code()` 为 **1**（非零阻断，绝不误报 0）。文件内容的业务正确性（各字段值与冻结字典/迁移的一致性）按分工由 **DBA-01** 独立核验，本人未重复签该部分。

## 6. 关联回归结果（证据 `evidence/04-web-check-full.log`、`05-check-embedded-negative.txt`）

- `bash ops/ci/web-check.sh`：**exit 0**，结尾 `web-check: ALL GATES PASSED`（本地运行时为使用允许域名 `registry.npmjs.org` 且隔离 pnpm store，显式 `env -u NPM_CONFIG_REGISTRY npm_config_store_dir=/tmp/sec02-v2-pnpm-store`；未改任何脚本）。
  - `pnpm install --frozen-lockfile`、`gen`、`typecheck`、`lint`：全部通过。
  - Vitest：**Test Files 10 passed (10) / Tests 106 passed (106)**（含新增 `web/tests/npmrc-registry.test.ts`）。注：作者补丁测试中 `web/src/app/hosts.test.ts` 修正了 `.npmrc` 移动后的路径引用；运行前后 `web/.npmrc` 内容未被测试或脚本篡改。
  - Rust：`cargo fmt --all -- --check` 通过；`cargo clippy --workspace --all-targets --locked -- -D warnings` 通过；`cargo test --workspace --locked` **95 通过 / 0 失败**（61 bin 单元 + 13 迁移 + 9 冒烟 + **9 verify 集成** + 3 crate lib），含 9 个 verify 集成用例：
    - `verify_passes_on_migrated_database_and_script_rolls_back`
    - `verify_reports_script_failure_on_empty_database`
    - `verify_reports_catalog_mismatch_when_column_is_renamed`
    - `verify_reports_mismatch_when_policy_condition_is_rewritten`
    - `verify_reports_mismatch_when_merchant_policies_are_dropped`
    - `verify_reports_mismatch_when_table_grant_is_revoked`
    - `verify_reports_mismatch_when_column_type_is_narrowed`
    - `verify_reports_mismatch_when_check_constraint_is_dropped`
    - `verify_exit_codes_are_distinct_and_config_errors_use_two`
  - `check-embedded`：`OK (11 web/dist files embedded ...)`。
- `check-embedded.sh` 负向独立实测：
  - dist 内含 0 字节文件（即使其余文件字节均嵌入二进制）：**exit 1**（`empty asset files are not accepted: empty.bin`）
  - 空 dist 目录：**exit 1**（`no files under ...`）
  - 二进制路径不存在：**exit 1**
  - 正常非空文件且已嵌入：**exit 0**
- 零依赖改动确认：`git diff --exit-code 8fdd05b5 a0dfbf49 -- Cargo.toml Cargo.lock app/mall/Cargo.toml web/package.json web/pnpm-lock.yaml` → **exit 0**。

## 7. 跟踪项（均不阻断本次 PASS，按口径如实记录）

- **T01（低，交付包制作）**：`i0-04-ci-full-v2.bundle` 在浅克隆边界 `99def6a1` 处截断且未在 bundle 头写入 prerequisite/浅边界信息，单独 clone 报缺 `8fdd05b5`；包内容在补齐前置对象后与增量包 tree 完全一致，无代码分歧。建议后续从非浅克隆仓库生成完整 bundle，或生成增量包并在 MANIFEST 标明 prerequisite；交付前自测 `git clone <bundle>`。责任人：Rust-01。
- **T02（低，CI 提示）**：官方 registry 断言步骤仅加在 `web` job，`baseline-contract` 与 `embedded` job 也执行 `pnpm install --frozen-lockfile` 但未加该断言（三者均在 `web/` 目录运行，均受 `web/.npmrc` 与锁文件 integrity 约束）。建议统一三个 job 或在 `web-check.sh` 内加同样检查。
- **T03（低，文案提示）**：`app/mall/src/cli.rs` `USAGE` 帮助行中 `mall verify` 仍写旧的 `(70 tables / 571 columns / 7 roles / RLS FORCE)` 摘要，README 已同步新口径，仅帮助文案未同步。不影响功能与退出码。
- **未执行项**：真实 GitHub 平台流水线仍未触发（禁远程 CI）；k6 本轮未重复施压（本轮未改动 k6 脚本，沿用首轮 inspect 4/4 exit 0）；`cargo audit`（无工具/advisory 库且未授权扩大域名，锁文件零改动）；`expected_catalog.txt` 内容正确性按派工由 DBA-01 负责，不在本人签核范围。

## 8. 签署

- **SEC02-I004-01**：关闭，**PASS**（Security-02）。
- **SEC02-I004-02**：关闭，**PASS**（Security-02；含本人对 R3 `mall_admin` no-op 的核实与更正说明）。
- **目录基线安全性（item 3）与指定回归（item 4）**：**PASS**。
- **本轮综合签署**：**PASS（仅限 Security-02 上述职责项）**。高危/严重/业务数据错误/核心路径失败/必检门禁失败在本轮复验范围内均未发现。仍需 DBA-01（目录内容与基线复核）、其余必签安全岗与独立 QA 对同一候选 SHA `a0dfbf49e698c713063062f3299fe0829852567f` 各自出具回执后方可按团队流程流转；本 PASS 不构成发布授权。

**Security-02 签署时间（UTC）**：`2026-12-27T09:59:00Z`
