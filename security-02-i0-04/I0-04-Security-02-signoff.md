# I0-04 CI 与验证工具 — Security-02 供应链与配置签核回执

**签核结论：BLOCKED**（仅针对下述候选提交；不授予合并、部署或发布授权）

## 1. 签核身份、版本与环境

- **任务编号**：I0-04（CI 与验证工具的供应链与配置签核，Security-02）
- **候选 SHA**：`99def6a1c1e83fa87c164690715dfaf018757f7a`（分支 `feat/i0-04-ci`）
- **父提交**：`8fdd05b5fc0e96a1b94bf089eed863bd1dd43f0e`（与派工一致）
- **候选 tree 哈希**：`438ba3d6cef283c5f40799167b0fbc36f1792bbc`
- **作者 / 实现人 / 修复人**：Rust-01（实施代码）；本回执负责人：Security-02（`agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`）
- **独立性 / 回避声明**：本人未参与 I0-04 任何实现、修复或提交，未抄录 Security-01 结论。全程只读审查：在独立 `/tmp` worktree 与私有临时 PostgreSQL 集群实测，未修改开发分支源码，未 push、未触发远程 CI、未部署、未读取真实凭据。
- **UTC 起止**：开始 `2026-12-27T09:07:17Z`，结束 `2026-12-27T09:32:00Z`（北京时间 17:07–17:32）。
- **环境**：Linux x86_64 隔离沙箱；PostgreSQL `17.12`（`17.12-0+deb13u1`）；rustc/cargo `1.85.1`；Node `v22.23.4`；pnpm `10.12.4`。
  - H27 预检：`bash /tmp/hope-h27/preflight.sh` → **退出码 0，`H27_PASS`**（目录属主当前用户、700、非符号链接；低权限事务回滚通过）。
  - `actionlint`：v1.7.7 源码（来自本地 Go 模块缓存离线编译，`version` 报 devel/source build）→ `.github/workflows/ci.yml` 检查 **退出码 0**。
  - `k6`：v1.3.0（从本地缓存模块源码离线编译，`GOPROXY` 仅指向本地 `file://` 目录，零外网；未引用的测试依赖 `.mod` 以本地最小模块文件补齐 MVS 图，所有参与编译的包 zip 均经原 `go.sum` 校验）→ `k6 inspect` 实测。
- **隔离数据与测试库**：所有 DB 用例均自建私有临时 PG 17.12 集群（目录权限 700、私有 Unix socket、`listen_addresses=''` 关闭 TCP、合成数据 `*.invalid`），用毕停库并删除目录；结束时核实无任何残留 `postgres` 进程或测试集群目录。所有测试完成后候选 worktree `git status` 干净，`Cargo.lock`/`Cargo.toml`/`package.json`/`pnpm-lock.yaml` 保持零改动。

### 制品、MANIFEST 与 tree 核验（证据 `evidence/00-artifact-and-tree-verification.txt`）

| 核验项 | 预期 | 实测结果 |
|---|---|---|
| `i0-04-ci-full.bundle` SHA256 | `7c5924f41d3b…a8db`（MANIFEST） | `7c5924f41d3bd5cd9a540905b0f2e4e659b3b2d17a8d1f88ae3d7e17437aa8db` **一致** |
| `0001-feat-i0-04-ci.patch` SHA256 / 字节数 | `2cb7a3bd…e0035` / 100621 | `2cb7a3bda686cc0eefad31e52804e7866fac8987893791664783d2cc023e0035` / 100621 **一致** |
| 增量 `i0-04-ci.bundle` SHA256 / 字节数 | `03b790e0…d879` / 31454 | `03b790e096305a77c87dd6090b204f44c8300e2a1705a4c0b68594815635d879` / 31454 **一致** |
| `git bundle verify` | head=`99def6a`、前置 `8fdd05b5` | 通过；候选 HEAD `99def6a`、父 `8fdd05b5fc0e…` |
| 补丁重建 tree | `438ba3d6cef283c5f40799167b0fbc36f1792bbc` | 在 `8fdd05b5` 临时 worktree 应用 `0001` 后 `git write-tree` = `438ba3d6cef283c5f40799167b0fbc36f1792bbc`，与候选完全一致；候选上 `git apply --check --reverse` 退出 0 |
| 改动规模 | 23 files changed, 2559 insertions(+), 37 deletions(-) | `23 files changed, 2559 insertions(+), 37 deletions(-)` 一致 |

## 2. 六项审查重点逐项回执

| # | 审查项 | 结论 | 关键实测证据与说明 |
|---|---|---|---|
| 1 | `.github/workflows/ci.yml` 供应链面 | **FAIL** | **13 处 `uses:` 步骤（5 个唯一 action 引用）全部用可变 tag 而非 commit SHA**（任务口径“用 tag 算不合格”）；其余子项（permissions、fork 暴露、secret 回显）PASS。详见 `SEC02-I004-01`。 |
| 2 | 依赖面（`.npmrc` / 前端锁文件 / Cargo 清单锁文件） | **PASS** | `.npmrc` 仅一行 `registry=https://registry.npmjs.org/`；清除沙箱自带 `NPM_CONFIG_REGISTRY` 环境变量后 `web/` 下 `pnpm config get registry` 实测输出官方地址，`pnpm install --frozen-lockfile` 退出 0。`package.json`、`pnpm-lock.yaml`、所有 `Cargo.toml`、`Cargo.lock` 与 I0-03 `8fdd05b5` **零 diff**（`git diff --exit-code` = 0），**无新增依赖**（无需新增 license 核查项）。`Cargo.lock` source 全部为 `crates.io-index`；`pnpm-lock.yaml` 320/320 包均带 `integrity` 且无 `tarball:`/`git+`/`http` 外部地址。附跟踪项 T02。证据 `evidence/02-dependencies.txt`。 |
| 3 | 脚本 fail-closed 与 `expected_catalog.txt` 基线一致性 | **PASS** | `check-embedded.sh` 与 `web-check.sh` 均 `set -euo pipefail`、无 `|| true`。独立负向实测 6 组全部 fail-closed（缺二进制 1、空二进制 1、全匹配 0、缺文件 1、空 dist 1；假 `pnpm` exit 42 时 `web-check.sh` 立即退出 42 且不输出 `ALL GATES PASSED`）。`expected_catalog.txt` **全量**比对（超出抽样 30 条要求）：70 表、571 字段（含字典正文说明省略的 `id`/`created_at`）与 `B2B-Dictionary.md` 集合 **100% 相等**；7 角色及头部计数 70/571/7/70/70 正确；另按固定种子 `20261227` 附 40 条抽样逐条 MATCH 记录。`check-baseline.sh` exit 0。证据 `evidence/04-scripts-fail-closed-negative.txt`、`05-expected-catalog-dictionary-check.txt`。 |
| 4 | `mall verify` 实现面 | **FAIL** | SQL 参数化/无外部拼接、脚本编译期嵌入不可控、连接仅 Unix socket、正常库全 70 表零残留、脚本中途失败回滚零残留均 PASS；**但目录比对漏掉冻结契约要求的“策略与列授权”，实测放宽隔离策略或撤授权后仍 exit 0 误报通过**。详见 `SEC02-I004-02`。 |
| 5 | `build.rs` 与 `build_support.rs` 转义与路径穿越 | **PASS** | 自构 **16 组**含 `"`、`\`、换行/回车/制表、NUL `\u{0}`、ESC `\u{1b}`、DEL/C1、`\u{2028}`、字面量 `\u{22}`、代码注入串 `"); exit(99); //` 等字符串，经 `rust_string_literal` 生成源码后由 rustc 编译并逐字节回读相等（`ROUNDTRIP_OK 16 cases`，exit 0）。真实向 `web/dist/assets/` 写入含 `"`、`\`、换行、字面量 `\u{22}`、真实 `\u{1b}` 控制字符的文件名：`cargo build -p mall --locked` exit 0，生成 `web_assets_gen.rs` 转义正确（如 `"/assets/quo\"te-..."`），二进制内嵌原始精确 URL，单元测试 58 通过 exit 0。路径穿越：目录项来自 `read_dir` + `strip_prefix` 无 `..`，符号链接被跳过（实测指向外部秘密文件的符号链接未嵌入二进制）；运行时 `lookup` 仅内存精确匹配，且 `is_shareable_static_path` 仅放行 `/assets/` 前缀与 3 个公共白名单文件（额外非分类顶层路径被自检单测拒绝）。证据 `evidence/06-build-support-injection.txt`。 |
| 6 | k6 脚本真实地址 / 凭据 / 内部域名 | **PASS** | 4 个脚本及 README 默认地址均为回环 `http://buyer.localhost:8080`（`.localhost`），无真实外网/生产地址、无内部域名、无硬编码密码/token/Authorization/Cookie 凭据；占位 UUID 非凭据。README 明确正式压测前须补齐认证 Cookie/CSRF 与合成种子并禁止压真实环境。实测 `k6 v1.3.0 inspect` 四个脚本 **全部 exit 0**（仅加载与静态阈值检查，未发起压测）。证据 `evidence/07-k6-inspect.log`。 |

## 3. 阻断问题（分级、影响、复现、责任人与修复要求）

### SEC02-I004-01 — GitHub Actions 全部以 tag 固定，未按 commit SHA 固定（第 1 项必检不合格）

- **等级 / 性质**：**中危（第三方供应链风险）+ 任务必检项不合格**（任务书第 1 项明文“是否按 commit SHA 固定（用 tag 算不合格）”，按“必检门禁失败 / 必检未过”阻断；若考虑可变 tag 可污染上传的 `web-dist` 制品链，上调高危亦成立）。
- **位置**：`.github/workflows/ci.yml`（行号为候选 `99def6a` 文件行号）：
  - 第三方项目组织（非 GitHub 官方 `actions` 组织）：
    - `pnpm/action-setup@v4`（L42、L96、L218，共 3 处）— 发布者 `pnpm`（pnpm 包管理器官方项目，可信项目但 tag 可变且未固定 SHA）。
  - GitHub 官方 `actions` 组织（可信发布者，但均为 tag 固定）：
    - `actions/checkout@v4`（L39、L90、L137、L215，4 处）
    - `actions/setup-node@v4`（L47、L101、L223，3 处）
    - `actions/upload-artifact@v4`（L78，1 处；负责上传 `web/dist` 制品）
    - `actions/cache@v4`（L150、L244，2 处）
- **影响**：GitHub tag（含 major tag `v4`）可移动。任一 action 仓库或发布者凭据被攻破、或 tag 被重指，runner 将直接执行攻击者代码，可篡改构建产物、修改并上传 `web/dist` 制品或污染缓存。`permissions: contents: read` 降低了仓库写权限风险，但不能防止构建/制品内容被篡改。
- **本项其余已 PASS 的子项（有实测证据，勿重复返工）**：
  - `permissions` 顶层仅 `contents: read`，无 job 级扩权（最小权限 PASS）。
  - 触发器仅 `push`（`main`、`feat/**`）与 `pull_request`，无 `pull_request_target`，无将秘密暴露给 fork 的写法。
  - 全文无 `secrets` / `secrets.*` 引用，无 `echo ${{ secrets.* }}` 或秘密回显（service container 的 `postgres`/`postgres` 为本作业临时容器口令，非外部秘密）。
  - `actionlint` 退出码 0（YAML/表达式静态有效）。
- **责任人**：Rust-01。
- **修复要求**：将全部 13 处 `uses:` 固定到对应发布者官方 tag 的完整 **40 位 commit SHA**（建议保留 `# v4` 等版本注释便于审查；`pnpm/action-setup` 必须同样固定 SHA）。
- **复验条件**：提供新候选 SHA；Security-02 用 grep/python 解析全部 `uses:` 断言均匹配 `@<[0-9a-f]{40}>`，重跑 `actionlint` exit 0 及相关回归。

### SEC02-I004-02 — `mall verify` 漏比对 RLS 策略与授权，隔离策略被放宽仍 exit 0 误报通过（第 4 项必检失败）

- **等级 / 性质**：**高危（安全验证门禁误报 / 跨商户隔离基线漏检）+ 必检门禁失效**。
- **契约依据**：
  - `/home/trae/b2b/freeze/I0-冻结包.md` B.3（L192）冻结契约规定 `mall verify` 在 `B2B-Verify.sql` 后“随后做目录比对（70 表 / 571 字段 / RLS FORCE / 7 角色 / **策略与列授权**）”；C.3 第 1 项（L266）同样要求“目录比对 70 表 / 571 字段 / RLS FORCE / 7 角色 / **策略与列授权**”。
  - `B2B-Database.md` L193：“空库安装、空旧库迁移、带样本旧库迁移后的字段、约束、索引、触发器、**策略和列权限**一致”；L274 同口径。
  - `Plan.md` L207 / `I0-冻结包.md` L229：`mall verify` 为迁移后核对门禁，“失败即阻断”。
- **代码位置**：`app/mall/src/verify.rs`
  - `read_live_catalog`（L305–L404）与 `compare_catalogs`（L506–L591）只读取/比对了：表名列表、列名列表（`table.column`）、各表 `relrowsecurity`/`relforcerowsecurity` 布尔值、以及 7 个 `mall_%` 角色的权限属性（LOGIN/SUPERUSER/BYPASSRLS 等）。
  - **完全没有查询 `pg_policies`（策略名、角色、命令、USING/WITH CHECK 表达式）**，也没有比对表级/列级授权（`role_table_grants` / `column_privileges`）；列类型、默认值和约束目录也未纳入（`expected_catalog.txt` 仅 70 表 / 571 列名清单）。
  - 一旦 `B2B-Verify.sql` 未以被测低权限角色触达某张表的特定策略或授权（实测 135 条策略中相当部分未被覆盖），该表策略被删除、改宽或授权被撤销时，`mall verify` 仍输出 `OK` 并返回 **exit 0**。
- **隔离 PG 17.12 实测复现**（脚本：`evidence/mall_verify_repro.py`，原始日志：`evidence/mall-verify-repro.log`，`python3 .../mall_verify_repro.py <mall二进制> <仓库根>` 复现退出码 0，其中探针行如实打印 `mall verify` 的退出码）：

| 探针场景（在已 migrate 基线的独立空测试库上修改） | 库内实际漂移证据 | `mall verify` 实际退出码 | 期望 |
|---|---|---|---|
| `mall.cart_lines` 的 `own_lines` 策略改为 `FOR ALL TO PUBLIC USING (true) WITH CHECK (true)`（原条件为 `cart_id IN (SELECT ...)` 租户子查询） | `own_lines roles={public} qual=true` | **0**（输出 `OK (70 tables, 571 columns, 7 roles, 70 RLS enabled+forced)`） | 3（拒绝） |
| 删除 `mall.merchants` 全部 RLS 策略 | `count(pg_policies on merchants) = 0` | **0** | 3（拒绝） |
| `REVOKE SELECT ON mall.audit FROM mall_admin` | `has_table_privilege('mall_admin','mall.audit','SELECT') = f` | **0** | 3（拒绝） |
| `ALTER TABLE mall.users ALTER COLUMN password_hash TYPE varchar(4)`（脚本仅插 `'test'` 恰好可插入） | `character varying(4)`（原 `text`） | **0** | 3 或明确冻结口径说明（建议 3） |
| 删除 `mall.stock` 的 `stock_on_hand_check` CHECK 约束 | 约束不存在（count=0） | **0** | 按冻结契约约束一致性（建议 3） |

  - 补充对照（同轮实测，均符合预期）：
    - 删除 `mall.merchants` 全部策略后表处于 RLS 强制默认拒绝状态（业务读取返回空，核心商户链路受损），门禁却报 PASS。
    - `B2B-Verify.sql` 触达的表（如 `mall.products`）删策略会因其内部负向断言失败而 exit 1，证明当前策略检查“碰巧依赖脚本有没有测到”，而非确定性目录比对。

- **本项其余已 PASS 的子项（有实测证据，勿重复返工）**：
  - **SQL 不拼接外部输入**：目录查询全为常量字符串；连接参数经 `PgConnectOptions` 结构化传入。注入实测 `PGDATABASE='verify_db"; DROP TABLE mall.users; --'` exit 1、`PGUSER="x' OR '1'='1"` exit 1、非法 `PGPORT` exit 2，目标表 `mall.users` 均完好（count=0）。
  - **脚本路径不可外部控制**：`B2B-Verify.sql` 与 `expected_catalog.txt` 均为编译期 `include_str!`。放置伪造 `docs/baseline/BL-1/B2B-Verify.sql`（`DROP TABLE mall.users;`）并设置 `MALL_VERIFY_SQL`/`MALL_EXPECTED_CATALOG` 环境变量后，仍 exit 0 且未执行/读取诱饵文件。
  - **退出码与无残留（非误报路径）**：正常库 exit 0，遍历全部 70 表行数均为 0、序列 `last_value` 总和前后不变（0→0）、无 `idle in transaction`；`REVOKE INSERT ON mall.inbox FROM mall_callback` 使脚本后半段触发 `permission denied for table inbox`（`42501`）→ exit 1，70 表全部 0 行、`idle in transaction` 为 0（内部 `ROLLBACK` + 连接关闭有效）。TCP/相对 socket/缺失 `PGHOST` 均 exit 2。改名、NO FORCE RLS、DISABLE RLS、角色加 LOGIN、新增 `mall_` 角色 5 种漂移均正确 exit 3。
- **责任人**：Rust-01（若调整 `db/verify/expected_catalog.txt` 格式或目录基线内容，涉及迁移/目录基线，按团队规范须独立 DBA 复核签核）。
- **修复要求**：
  1. 将 RLS 策略（至少 `policyname`、所属表、`polcmd`/`cmd`、角色集合、`pg_get_expr(polqual, ...)` 与 `pg_get_expr(polwithcheck, ...)` 规范化后的完整定义）和表级/列级权限（`grantee`、`privilege_type`、`table_schema/table_name`、列名）纳入冻结期望清单与 `compare_catalogs` 比对，发现缺失、多余或表达式/权限变化均返回 **exit 3**。
  2. 明确列类型/默认值/约束/索引/触发器是否属于 `mall verify` 必检目录（对照 `B2B-Database.md` L193 与冻结包 B.3）；纳入者加入确定性比对并同样 exit 3。
  3. 新增真库集成测试：上述策略改宽 `USING(true)`、删表全部策略、撤销表/列授权必须 exit 3；正常库仍 exit 0 且全表零残留。
- **复验条件**：新候选 SHA 上运行 `evidence/mall_verify_repro.py`（其中 `FALSE_PASS_PROBE_*` 探针期望全部变为非 0/exit 3，且无任何正常路径误报失败），重跑 `cargo test --workspace --locked`、迁移/Verify 全量回归。

## 4. 跟踪项（不单独阻断，需记录）

- **T01（低危，供应链可复现性）**：`ci.yml` L124 服务镜像 `postgres:17` 为浮动 tag 未按 digest 固定（冻结 D-06 初始小版本基线为 `17.12`，当前实测沙箱为 17.12，但镜像 tag 未来会漂移到新补丁）；L162–L165 通过 `sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y` 增加外部 apt 源并安装未锁小版本的 `postgresql-17`。建议固定镜像 digest、记录包精确版本与仓库证据。另有 `actions/cache@v4` 恢复 `target` 目录（已靠 `--locked` 与 lockfile 约束，GitHub 分支缓存作用域隔离阻断跨 PR 污染 main，列提示）。
- **T02（低危，配置优先级提示）**：`.npmrc` 内容正确，但按 npm/pnpm 优先级，环境变量 `NPM_CONFIG_REGISTRY` 高于 `.npmrc`（本沙箱默认 `NPM_CONFIG_REGISTRY=https://registry.npmmirror.com` 时 `pnpm config get registry` 实测输出 npmmirror，清除该环境变量后为官方 `https://registry.npmjs.org/`；`/etc/npmrc` 也含 npmmirror 与 `@jsr:registry`）。因 `pnpm-lock.yaml` 320/320 包均有 `integrity` sha512 且无自定义 `tarball` URL，包字节完整性仍由锁文件保证。建议在 CI `pnpm install` 前加一步断言解析到的 registry 为 `https://registry.npmjs.org/`（例如 `pnpm config get registry` 检查）。

## 5. 未执行项与原因（如实申报，未以静态阅读冒充通过）

| 未执行项 | 原因 / 边界 | 影响与已有替代证据 |
|---|---|---|
| 真实 GitHub Actions 平台流水线（service container 编排、托管 runner `sudo apt`、PGDG 脚本、`setup-node cache: pnpm`、`upload-artifact` 平台行为） | 团队规则禁止触发远程 CI，仓库未接入真实 GitHub 远端 | 本地等价门禁 `ops/ci/web-check.sh`、PG 17.12 冒烟等价 SQL 与 `check-baseline.sh` 均真实 exit 0；平台特定行为仍须在获准环境下首次跑流水线时补验 |
| k6 实际压测 | 任务仅要求审查地址/凭据/域名；作者明确本轮不压测、不出性能结论 | `k6 v1.3.0 inspect` 4/4 exit 0 实测通过 |
| `cargo audit` / `cargo deny` / npm 漏洞库在线审计 | 沙箱无 `cargo-audit`、`cargo-deny`、`osv-scanner` 二进制，仓库无既有审计报告或 `deny.toml`；任务限定域名不含 RustSec/advisory 或 GitHub Advisory 源，不扩大域名 | `Cargo.toml`/`Cargo.lock`/`package.json`/`pnpm-lock.yaml` 相对 I0-03 **零改动**、无新增依赖；I0-03 既有依赖风险不属本轮新增面，但本轮未出具 CVE 零命中结论 |
| 代码覆盖率统计 | 环境缺覆盖率工具（与作者申报一致） | 本地 Vitest 103 用例、Rust 87 用例全通过；按规范覆盖率门槛需在具备工具的环境另测 |

## 6. 关联回归与测试统计汇总（本沙箱真实执行）

| 检查 / 回归 | 用例数或范围 | 实际退出码 / 结果 |
|---|---|---|
| `bash /tmp/hope-h27/preflight.sh` | 冒烟编译/clippy/test + PG 低权限事务回滚 | **0**（`H27_PASS`） |
| `actionlint -no-color .github/workflows/ci.yml` | 4 job 全文件 | **0** |
| `bash ops/ci/check-baseline.sh` | SHA256SUMS 38 项 + BL1 30 项 + 清单 37 文件 | **0**（`check-baseline: OK`） |
| `env -u NPM_CONFIG_REGISTRY pnpm install --frozen-lockfile` | 320 个包完整性 | **0**（`registry.npmjs.org`） |
| `bash ops/ci/web-check.sh`（完整本地总门禁） | Vitest 9 文件 **103** 用例 + Rust **87** 用例 + fmt/clippy/嵌入检查 | **0**（`web-check: ALL GATES PASSED`） |
| 单独 `cargo fmt --all -- --check` | workspace | **0** |
| 单独 `cargo clippy --workspace --all-targets --locked -- -D warnings` | workspace 全目标 | **0** |
| 单独 `cargo test --workspace --locked` | **87 通过 / 0 失败**（58 bin 单元含 8 个 verify 单元 + 13 迁移 + 9 冒烟 + 4 verify 集成 + 3 crate lib） | **0** |
| `k6 inspect` | `product-read.js`、`search.js`、`order-create.js`、`mixed.js` 共 4 个 | **全部 0** |
| `check-embedded.sh` 独立负向 + `web-check.sh` 故障注入 | 6 组 | 非零/0 全部符合预期（缺产物类均 exit 1，故障 pnpm 透传 exit 42） |
| `rust_string_literal` 16 组恶意字符串编译回读 | 16 组（含 NUL/控制字符/转义序列） | **0**（`ROUNDTRIP_OK 16 cases`） |
| 含特殊字符真实文件名 `cargo build` + `--bin mall` 单测 | 5 个特殊文件名 + 符号链接诱饵；58 单元 | 构建 **0**、单测 **58/0 通过**（均位于 `/assets/` 时）；符号链接未嵌入 |
| 独立 `mall_verify_repro.py`（18 个场景，含作者未覆盖的策略/授权漏报探针） | 18 个隔离真库场景（正常/注入/主机/回滚/预期 exit 3/漏报探针） | 复现脚本自身 **0**；其中 `mall verify` 在 5 个漂移探针上误报 exit **0**（预期应为 3），其余 13 个场景退出码全部符合预期 |
| 残留检查 | 进程表与 `/tmp` 目录 | 无残留 `postgres` 进程、无残留测试集群目录；worktree `git status` 干净 |

**回执结论**：候选 `99def6a1c1e83fa87c164690715dfaf018757f7a` 第 **1** 项（Action 未按 commit SHA 固定，tag 不合格）与第 **4** 项（`mall verify` 漏比对策略与列授权导致放宽隔离策略仍 exit 0，违反冻结契约且属高危漏报）未通过；按判定口径“必检未过 / 必检门禁失败 / 高危未关闭一律 BLOCKED”，本人 Security-02 独立签署 **BLOCKED**。

修复后请提供**新候选 SHA 及完整 bundle**；Security-02 将仅复核上述变更、策略/列授权比对的修复、负向探针结果及关联回归（fmt/clippy/workspace test/脚本 fail-closed/actionlint），并在同一新版本重新签核。本签核通过与否均不替代用户发布授权。

**Security-02 签署时间（UTC）**：`2026-12-27T09:32:00Z`
