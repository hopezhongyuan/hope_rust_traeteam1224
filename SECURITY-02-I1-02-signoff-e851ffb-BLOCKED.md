# Security-02 供应链、配置与迁移安全签核报告（第四轮候选 e851ffb）

> **结论：BLOCKED（仅因本轮明列检查项 2 中 L-R3-2 失去跟踪未满足；其余检查项 1、3、4、5 及累计 diff 安全复核均 PASS）**
> **本结论只绑定精确 SHA `e851ffbd800110d38728ab63d9bbdc2575b4013a`。`ba8a382` 及更早旧回执全部作废，未沿用。**

## 0. 签核单

| 字段 | 内容 |
|---|---|
| 任务编号 | I1-02（迁移 0002 第四轮复验） |
| 分支 / 候选精确 SHA | `feat/i1-02-roles` / **`e851ffbd800110d38728ab63d9bbdc2575b4013a`** |
| 提交链核验 | `b1b5332` → `0b3948f` → `f2772fb` → `4485977` → `ba8a382` → `efa3b85` → `e851ffb`（逐层 `git log %P` 核对 parent 一致，线性 6 个提交） |
| 代理提交核验 | `4485977c8440a207c20de0e67fbdaa2bda9631ba`、`efa3b855c06f98341fc968d73bbb9566cd10cce1` 均为 author `traeagent <traeagent@users.noreply.github.com>`、committer `trae-solo-agent <solo-agent@trae.ai>`、message `feat: update workspace` —— 与派工描述完全一致；`e851ffb`（author `DBA-01`、committer `trae-solo-agent [origin=trae_team]`）`git diff --name-status efa3b85..e851ffb` 实测**仅** `M docs/PROGRESS.md` 与 `M ops/deploy/README.md` 两个文件 |
| 作者与回避 | DBA-01（回避）；本人 Security-02 未参与实现或修复，全程只读复验 |
| **最终结论** | **BLOCKED** |
| 阻断原因（唯一） | 检查项 2 要求“确认留下的清单把 L-R3-1、L-R3-2 这两条与另两条都记为必解项，而不是随脚本一起删掉、失去跟踪”。实测 L-R3-1（`pg_has_role('ADMIN')` 非法）已保留在 §7 第 4 项，但 **L-R3-2（`read -r -s` 无尾换行）未进入 `ops/deploy/README.md` §7 清单，且在整个候选仓库任何跟踪文件中均无任何记录**（`git grep` 全 0 命中）——正是随脚本删除而丢失跟踪。用户派工明列的检查项 2 未满足，按团队“必检未过一律 BLOCKED”规则判 **BLOCKED** |
| 其余检查项结论 | 项 1 零漂移 **PASS**；项 3（L-R3-3 PROGRESS 表述与 PG 事实 + 编号收敛）**PASS**；项 4（7 产物 MANIFEST 校验、远端与 CI `52233238299`）**PASS**；累计 diff 内 D-01 `0002` 判据改动与 137 用例回归独立复验 **PASS** |
| 实测 UTC 区间 | `2026-12-28T05:44:16Z` – `2026-12-28T05:49:47Z`（含所有自建 PG 17.12 集群停库完成时点） |
| **签核 UTC** | **`2026-12-28T05:49:47Z`** |

### 环境与隔离声明

- 本轮 `/tmp/hope-h27` 属主 `trae`、权限 `700`、目录与脚本无符号链接；运行 `bash /tmp/hope-h27/preflight.sh` 退出码 **0**、输出 **`H27_PASS`**（smoke 编译测试 1/1 通过、低权限事务回滚与停库验证通过）。工具版本：`rustc`/`cargo` **1.85.1**、PostgreSQL 客户端/服务端 **`17.12`（`17.12-0+deb13u1`）**。
- 产物目录 `/home/trae/b2b/patches/i1-02-roles/`：属主 `trae`、权限 `700`、非符号链接；文件均为普通非符号链接文件。本人仅读取，未修改其中任何文件。
- 真库测试全部使用本人新建的 3 个隔离 PG 17.12 集群（私有 Unix socket、`-h ''` 关闭 TCP、`--auth-host=reject`、合成数据）。用毕已全部停止。

## 1. 依赖与配置零漂移（PASS）

在 `e851ffbd800110d38728ab63d9bbdc2575b4013a` 工作树上实测累计 diff `b1b5332fd1a1416422b0cbbe33902e2522791dff..e851ffbd800110d38728ab63d9bbdc2575b4013a`：

- 累计改动统计：`git diff --shortstat` 输出 **`11 files changed, 1412 insertions(+), 107 deletions(-)`** —— 与给定口径 **11 files / +1412 / −107** 完全一致；11 个文件名逐一核对一致。
- 逐路径执行 `git diff --exit-code b1b5332..e851ffb -- <path>` 的真实退出码：

| 路径 | 退出码 rc | 路径 | 退出码 rc |
|---|---|---|---|
| `Cargo.toml` | **0** | `.npmrc`（补充） | **0** |
| `Cargo.lock` | **0** | `rust-toolchain.toml` 所在根配置检查含于下述 glob | **0** |
| `package.json` | **0** | `.github/workflows/ci.yml` | **0** |
| `pnpm-lock.yaml` | **0** | `ops/ci` | **0** |
| `web/.npmrc` | **0** | `web/package.json`、`web/pnpm-lock.yaml`（补充） | **0** |

- 合并 glob pathspec `':(glob)**/Cargo.toml' ':(glob)**/Cargo.lock' ':(glob)**/package.json' ':(glob)**/pnpm-lock.yaml' ':(glob)**/.npmrc'` 的 `git diff --exit-code`：**rc=0**。
- 补充复核 `0b3948f..e851ffb` 对 `app/mall/src/verify.rs`、`app/mall/src/cli.rs`、`app/mall/tests/verify.rs`、`db/verify/expected_catalog.txt`、`db/verify/regenerate_expected_catalog.py` 的 `git diff --exit-code`：**rc=0**（相对 `0b3948f` 仍零改动）。

## 2. L-R3-1 与 L-R3-2 载体删除及清单保留核验（部分 FAIL → 本轮 BLOCKED 唯一原因）

### (a) 可执行脚本载体是否已删除、在仓库内无执行载体 —— **PASS**

- `ops/deploy/README.md` 共 81 行，第 3 行明写“本文件只列**约束性要求**，不提供可执行脚本”，第 9 行明写“本阶段（I1-02）**不提供注入脚本**”。
- 实测 `grep -n '```' ops/deploy/README.md`：**无任何匹配（代码围栏数 `code_fences=0`）**，文件内没有任何 bash/sql 可执行代码块；口令设置仅以“只能由部署侧从受控密钥服务注入”约束描述。
- 全仓库 `git grep` 检查 `read -r`：在 `e851ffb` 全部跟踪文件中**命中数 = 0**（脚本载体连同 `read` 语句已彻底从代码库删除）。原含 `psql -c` 注入示例、`read -r -s` 读取、`pg_has_role` 预检的执行脚本均已不存在。

### (b) 留下的清单是否把 L-R3-1、L-R3-2 这两条与另两条都记为必解项 —— **FAIL（L-R3-2 失去跟踪）**

`ops/deploy/README.md` §7（第 62–75 行，“口令注入脚本移入后续部署任务；承接时**必须**解决以下四项（Security-01 实测）”）列出的四项为：

1. **日志与统计视图泄露**：`log_statement='ddl'`、`log_min_duration_statement=0` 与 `pg_stat_statements`（`pg_read_all_stats` 可读明文）；
2. **退出码被吞**：脚本末尾的 `unset` 吞掉 `psql` 退出码，`ALTER ROLE` 失败脚本仍 rc=0；
3. **`standard_conforming_strings` 反斜杠**：`off` 时反斜杠吞引号 stderr 回显明文、双反斜杠折叠静默损坏口令；
4. **预检权限表达式非法**：`pg_has_role('mall_app', 'ADMIN')` 在 PG 17.12 只认 `USAGE`/`MEMBER`/`SET`；且 `SET log_min_error_statement` 是超级用户专属 GUC，非超级用户分支走不通。

`docs/PROGRESS.md` 修订三第 283–286 行复述的“承接时必须解决四项”与上述四项完全相同。

对照检查：
- **L-R3-1（`pg_has_role(...,'ADMIN')` 非法）**：**已保留**（§7 第 4 项及 `docs/PROGRESS.md` 对应行明确写出）。另附带声明“`SET log_min_error_statement` 是超级用户专属 GUC”经本人实测 PG 17.12 属实：`pg_settings` 中 `name='log_min_error_statement'` 的 `context` 为 **`superuser`**，非超管 `low_cr` 执行 `SET log_min_error_statement = 'panic'` 返回 **rc=1**，报错 `ERROR: permission denied to set parameter "log_min_error_statement"`。
- **L-R3-2（`read -r -s` 无尾换行导致 EOF 返回非零提前退出）**：**已丢失跟踪，不符合“不是随脚本一起删掉、失去跟踪”的要求**。证据：
  - `git grep -n -I -E 'L-R3|read -r|尾换行|末尾换行|无尾换行|trailing newline' HEAD` 在 `e851ffb` 全部跟踪文件中**没有任何一条命中**（唯一含 `newline` 的无关命中是 `db/verify/regenerate_expected_catalog.py` 注释里的英文单词 `newline`）。
  - 上述 §7 四项来源标注为“Security-01 实测”，内容对应的是 Security-01 的四个问题（其中第 4 项恰好包含了与 L-R3-1 相同的 `pg_has_role('ADMIN')` 子问题）；**本人上轮报告中的 L-R3-2 没有被纳入这四项，也没有写在其它任何地方**。一旦脚本删除而清单未收录它，后续承接部署脚本时就不会被要求检查/处理这一已知陷阱。

> **结论**：项 2 的前半句（无执行载体）PASS，后半句（两条都记入必解清单不丢失）**未通过（L-R3-2 缺失）**。这是用户本轮明列的检查项，因此即便 L-R3-2 本身原属低危、SQL/代码/CI 均无问题，本人按验收口径与团队规则判 **BLOCKED**，不虚报 PASS。

## 3. L-R3-3：`docs/PROGRESS.md`（+33 行）表述与 PG 17.12 事实核对及内部编号收敛（PASS）

### (a) PG `CREATE ROLE` 自动产生 `pg_auth_members` 行的实测事实

在隔离 PG 17.12 空集群（`initdb -U trae`，确认 `trae` 的 `oid = 10`）用三种不同身份各自干净执行 `CREATE ROLE`，再查询 `pg_auth_members`：

| 执行者身份 | `CREATE ROLE` 语句 | `pg_auth_members` 行数 | 实测明细（member / grantor / admin / inherit / set） |
|---|---|---|---|
| 初始超管 `trae`（**OID 10**） | `CREATE ROLE role_by_boot LOGIN PASSWORD NULL` | **0 行** | 无行 |
| 非超管 `CREATEROLE`（`low_cr`：`LOGIN CREATEROLE NOINHERIT`） | `CREATE ROLE role_by_low LOGIN PASSWORD NULL` | **1 行** | `member=low_cr, grantor=trae(OID 10), admin=t, inherit=f, set=f` |
| 非初始超管（`other_super`：`LOGIN SUPERUSER`，OID≠10） | `CREATE ROLE role_by_osuper LOGIN PASSWORD NULL` | **0 行** | 无行 |

结论：`docs/PROGRESS.md` 修订三与 `ops/deploy/README.md` §5 关于**“初始超管执行 `CREATE ROLE` 产生 0 条持有者行”**的表述与 PG 17.12 实测**完全一致**（比上一轮 `docs/PROGRESS.md`“超管新建角色产生 0 条/干净预存在为 0”的含混措辞准确——本轮已限定到“初始超管”，非超管 `CREATEROLE` 的自动行四元组 `member=本次执行者 / grantor=OID 10 / admin=t / inherit=f / set=f` 也逐字段实测吻合；非初始超管同样产生 0 行，因此四元组例外自然只会被非超管 CREATEROLE 满足，无逻辑漏洞）。

### (b) `docs/PROGRESS.md` 修订三 (+33 行) 其余关键断言独立抽查

- **初始超管自授 4 形态拒绝**：真实 `mall migrate` 二进制（在 `e851ffb` 工作树 `cargo test` 构建，SHA256 `efaaccf800da3a12481f19facbe61f752858994a4d95f04b052f5b9356cb9b9b`），对 `0001` 已落库、0002 待执行库，预建干净无口令 `mall_app` 后由初始超管 `trae` 显式自授 4 形态：`t/f/f`、`f/t/t`、`t/f/t`、`f/f/t`，再由 `trae` 本人执行 `mall migrate`：
  - **4 组全部 `mall migrate` rc=1**，stderr 精确报 `refusing to grant mall business roles to "mall_app": role trae holds membership in mall_app (grantor=trae, admin_option=<t/f>, inherit_option=<t/f>, set_option=<t/f>)`；
  - **4 组前后快照（版本行 + 持有者四元组）100% 不变（`snapshot_unchanged=YES`）**，`schema_migrations` 仍仅有 `0001_baseline_v1_3`；脏状态下 `mall verify` 均 **rc=3**。与 PROGRESS 描述完全一致。
  - （复核过程透明说明：首轮临时测试脚本误给预建角色加了 `NOINHERIT` 且误用管道 `| tail` 取退出码，导致正向预检先因属性不符失败；发现后按 `0002` L66–67 精确属性 `INHERIT CONNECTION LIMIT -1` 并在无管道子 shell 直接取退出码干净重跑，上表为重跑后的真实结果。）
- **正向阶段（干净预存在 0 持有者行 + 初始超管执行）**：初始超管预建干净 `mall_app`（实测 `holders_of_mall_app=0`）后执行 `mall migrate`：**首次 rc=0（applied 0002）**、**二次 rc=0（`up to date at 0002_app_role_memberships`）**，完成后 `holders_of_mall_app=0`、`business_roles_granted_to_mall_app=7`，`mall verify` **rc=0**（`OK (... 7 role memberships)`）。与 PROGRESS“exit 0、7 条成员关系、0 条持有者行、登记后重跑 up to date”完全一致。
- **非超管 `CREATEROLE` 正向路径（四元组自动行例外）**：在专用全新集群，令 `low_exec`（`LOGIN CREATEROLE NOINHERIT`）作为空库 `d2` 属主执行 `mall migrate`：**rc=0**（`applied 0001`、`applied 0002`）；迁移后 `holders_of_mall_app=1 : member=low_exec,grantor=trae(oid=10),admin=t,inherit=f,set=f`，`business_members_of_mall_app=7`；`low_exec` 跑 `mall verify` **rc=1**（RLS 拒绝），超级用户 `trae` 跑 `mall verify` **rc=0**（`OK`）。同时印证了 `ops/deploy/README.md` §3 权限表、§4 红线与 §5 四元组例外口径。
- **改动范围断言**：`git diff ba8a382..e851ffb -- db/migrations/0002_app_role_memberships.sql` 确认仅新增 `v_executor <> v_bootstrap AND` 条件与对应头注释/行注释，其余逻辑未变；`git diff --exit-code 0b3948f..e851ffb` 对 `app/mall/src/verify.rs` 与 `db/verify/expected_catalog.txt` 均 **rc=0**。
- **门禁数字复测**：在 `e851ffb` 干净工作树独立运行 `cargo test --workspace --locked`：**rc=0**，各套件 `76 + 21 + 9 + 28 + 1 + 1 + 1` = **137 passed, 0 failed**（`migrate.rs` 21 个含新增 `migration_0002_rejects_self_granted_holder_when_initial_superuser_executes` 用例）。与 PROGRESS 所载 137 完全一致。

### (c) 内部编号复用是否收敛 —— **PASS**

- `ops/deploy/README.md` 当前章节号为 **`## 1. 口令` 到 `## 8. 变更与签核` 连续 1–8**，无重复。
- `grep -n -E '\(L-0|L-R3' ops/deploy/README.md` 输出 **0 行**（上轮的 `(L-03)`/`(L-04)` 标题标签已删除，无复用残留）。

## 4. 产物与远端 / CI 核验（PASS）

### (a) 7 个产物与 `MANIFEST.txt` 字节数、SHA256 逐项比对（7/7 一致）

用 Python 解析 `MANIFEST.txt` 字节数与 SHA256 并与磁盘实算值对比（全部 `is_regular_nonsymlink=True`；目录除 `MANIFEST.txt` 外无未列入文件，`unlisted_files_on_disk=[]`、`missing_files=[]`）：

| 文件名 | 字节数（实测=清单） | SHA256（实测=清单） | 匹配 |
|---|---|---|---|
| `0001-feat-i1-02-add-migration-0002-for-app-role-membershi.patch` | 72079 | `7ca43f0f11fd1bf0f5d0d36dbbf4b6a97e9e6c9dc6357eadfb905db463e4c6cd` | 是 |
| `0002-fix-i1-02-make-migration-0002-fail-closed-for-pre-ex.patch` | 44027 | `5519f90954edf19820327b8767ab58b6f57f0adad92f1cf7d25eb8311c2fb72b` | 是 |
| `0003-feat-update-workspace.patch` | 8658 | `f404fbfb81ccd0480b9ccea18276db1396d8a2270427ea68b1ba1703a9a21f86` | 是 |
| `0004-fix-i1-02-reject-every-holder-of-mall_app-and-harden.patch` | 24741 | `34c4ac7c28a6b733bd8ea0065cedc597944ba795172cdeed55918ae5daf7d02a` | 是 |
| `0005-feat-update-workspace.patch` | 11915 | `a6360a7398f1398d2f9906213ea862473e52f64a78e89b4f556ea28224e68dbc` | 是 |
| `0006-docs-i1-02-drop-executable-deploy-snippets-and-align.patch` | 21749 | `4ad6b36fa6caa16a54856e6986c8ccb0bcaeaed3f1ea6c8906b67293ac6f52d8` | 是 |
| `i1-02-roles-full.bundle` | 5906913 | `02a6a650fc4c54769ab0d78c3fd70df7a7a98c3afff662e6fc3c58deaec6bce7` | 是 |

补丁与 bundle 独立重放核验：
- 干净检出 `b1b5332` 后，依次执行 6 个补丁 `git apply --check`（均 rc=0）与 `git apply --index`（均 rc=0），`git write-tree` = **`9587a019baed48f9dbaddff56419754ef9bde869`**，与 `e851ffb^{tree}`（同为 **`9587a019baed48f9dbaddff56419754ef9bde869`**）**完全一致**；`git diff --exit-code e851ffb`（工作树与 `git diff --cached` 索引）均 **rc=0**。补丁自身声明的 `PATCH_TREE_MATCHES_TARGET` 经独立验证成立。
- 另在全新空克隆（干净索引）上执行 `git am 0001..0006`：退出码 **0**，重放后 `HEAD^{tree}` = **`9587a019baed48f9dbaddff56419754ef9bde869`** 同样一致（`git am` 因未指定原始提交者时间/提交者身份生成新 commit SHA，树对象逐字节一致）。
- `git bundle verify i1-02-roles-full.bundle`：输出 `可以`、`这个归档包记录一个完整历史`，无 prerequisite 缺失，`list-heads` 为 `e851ffbd800110d38728ab63d9bbdc2575b4013a refs/heads/feat/i1-02-roles`。从 bundle fetch 检出后 `HEAD` = `e851ffbd800110d38728ab63d9bbdc2575b4013a`，完整 `git rev-list --count HEAD` = `23`、`base..HEAD` = `6`。
- **远端实况**：只读 `git ls-remote https://github.com/hopezhongyuan/hope_rust_traeteam1224.git refs/heads/feat/i1-02-roles refs/heads/main` 实测返回：
  - `refs/heads/feat/i1-02-roles` = **`e851ffbd800110d38728ab63d9bbdc2575b4013a`**
  - `refs/heads/main` = **`b1b5332fd1a1416422b0cbbe33902e2522791dff`**
  即远端分支当前已精确指向候选 `e851ffb`（详见第 6 节低危/信息项 L-R4-2 关于 `MANIFEST.txt` 推送状态段文字与当前远端实况不同的说明）。

### (b) CI run `52233238299` 对应 `e851ffb` 且四作业成功（公开 HTML 只读核验，与上轮同法）

- `https://github.com/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52233238299`：**HTTP 200**；`<title>` 为 `docs(i1-02): drop executable deploy snippets and align holder wording · hopezhongyuan/hope_rust_traeteam1224@e851ffb · GitHub`；页面含完整候选 SHA `e851ffbd800110d38728ab63d9bbdc2575b4013a`（`ba8a382` 完整 SHA 与短 SHA 在该页均不出现）。
- 从 run 页提取的 4 个 job 链接 ID：`161525621705`、`161525622053`、`161525622068`、`161525622079`。逐个读取 job HTML（全部 **HTTP 200**，无认证头）：

| Job ID | 对应作业名称 | 页面仅引用的 run | 完整 `e851ffb` SHA 在页面中 | 绿色成功图标 `octicon-check-circle-fill color-fg-success` 与 `completed successfully` |
|---|---|---|---|---|
| `161525622068` | 前端（install / gen:check / typecheck / lint / test / build） | 仅 `52233238299` | True | True |
| `161525621705` | 基线与契约校验（baseline / 生成物漂移） | 仅 `52233238299` | True | True |
| `161525622053` | Rust（fmt / clippy / workspace test + 真库隔离集群） | 仅 `52233238299` | True | True |
| `161525622079` | 嵌入校验（web/dist 字节嵌入 mall 二进制） | 仅 `52233238299` | True | True |

结果：CI run `52233238299` **确实对应 `e851ffb` 且四个作业全部成功**，与用户描述一致。本人未触发任何远程 CI。

## 5. 解除阻塞条件与低危/信息跟踪项

### 解除阻塞条件（极小的纯文档修复）

1. 在 `ops/deploy/README.md` §7 的必解清单中**明确补入 L-R3-2**（例如新增第 5 项，标题/正文含 `read` / 无尾换行 EOF 返回非零提前退出的要点：当 `set -e` 下 `read -r -s` 从非换行结尾的密钥流读取会返回非零提前退出，承接脚本须保证密钥流换行结尾或做 EOF 容错），使其与前四项一样成为后续部署任务的显式必解项。
2. 同步在 `docs/PROGRESS.md` 对应必解清单文字中补入 L-R3-2，保持两处一致（并修正“四项”字样为实际项数）。
3. 不要改动 `0002` SQL、测试、`Cargo.*`、CI 配置或其它已核内容；产生**新提交 SHA** 后，由本人针对新 SHA 做差异范围、零漂移、清单文本（确认 L-R3-1 与 L-R3-2 均在清单中）的快速独立复验并重新出具签核回执。**`ba8a382` 及更早回执不得沿用，本轮 `BLOCKED` 回执也不得沿用到新 SHA 以外的提交。**

### 剩余低危 / 信息跟踪项（不影响上述唯一阻断判定）

| 编号 | 等级 | 内容 |
|---|---|---|
| L-R4-1 | 低（跟踪项转录提示，随项 2 解除即可一并闭环） | 清单把四项标为“Security-01 实测”，其中第 4 项已合并覆盖 L-R3-1；建议作者补入 L-R3-2 时顺手在条目后标注来源（Security-02 L-R3-1 / L-R3-2 与 Security-01 四项），便于后续部署岗逐项对号验收、不漏项。 |
| L-R4-2 | 低（`MANIFEST.txt` 描述与当前远端实况的时间差说明） | `MANIFEST.txt`“推送状态”段记载作者尝试 `git push` 返回 `exit 128`（`could not read Username`）及“未改远端、未触发 CI”，这是清单导出时沙箱无写凭据的历史记录；但本人本轮只读实测 `git ls-remote` 与远端 fetch 均显示当前 `origin/feat/i1-02-roles` **已经指向 `e851ffbd800110d38728ab63d9bbdc2575b4013a`**，且公开 CI run `52233238299` 已在该 SHA 上运行并四作业全绿（说明远端后续已由有权限的环境完成推送与 CI）。该差异不影响本轮对 `e851ffb` 产物与 CI 的核验结论，仅提示后续阅读 `MANIFEST.txt` 时不要将其中“未改远端、未触发 CI”当作当前远端状态引用。 |
| L-R4-3 | 低（跨岗后续强制要求延续） | `ops/deploy/README.md` 已固化 §2 `pg_hba` 顺序、§4 预发/生产禁跑 `mall verify`、§6 角色枚举与 `app.*` GUC 必须来自服务端已认证会话主体、`MALL_MIGRATIONS_DIR` 绝对路径；后续部署任务与应用接入时仍须由运维、Security-01 与 QA 在真实环境/代码层专项实测。 |

## 6. 未验证项及原因

1. **§7 第 1–3 项中 Security-01 报告的特定 GUC/统计视图泄露细节（如 `pg_stat_statements` 由 `pg_read_all_stats` 读取明文、特定 `standard_conforming_strings=off` 具体用例）**：这几项是作者转录 Security-01 的测试结论（本人只对清单保留完整性负责核对，并独立验证了第 4 项 `log_min_error_statement` 的 `context=superuser` 与权限拒绝事实）；仓库现已无注入脚本可执行载体，未在真实环境复现这些脚本路径。
2. **真实预发/生产口令注入、真实密钥服务与生产 `pg_hba` 变更**：规范禁止触生产、读取真实凭据，且本阶段已按 Hope 决定不在仓库提供注入脚本（属后续部署任务）。
3. **触发或重跑远程 CI、使用凭据查询受限 REST API**：禁止触发远程 CI 与读取凭据；已通过公开 HTML 页面完整核实 run `52233238299` 与四个 job 的 SHA 与成功状态，无需受限 API。
4. **本轮未完整重跑前端 Vitest 全套门禁脚本 `web-check.sh`（`Cargo.toml`/`ci.yml`/`ops/ci`/前端文件均与上轮 `ba8a382` 零漂移，本轮变更文件仅文档与已单独复测的 `0002`/`migrate.rs`/`README` 文档）**：已在 `e851ffb` 工作树独立实跑 `cargo test --workspace --locked`（rc=0，137 通过）及隔离 PG 17.12 真库 `mall migrate`/`mall verify` 多项正负向测试，前端与 CI 脚本在 `b1b5332` 至 `e851ffb` 零改动，远程 CI 前端作业亦公开核验通过。如实声明 `web-check.sh`、`check-baseline.sh` 本轮未在本地重复全量执行。
5. **覆盖率百分比工具度量与性能压测**：非本轮要求，工具链未预装覆盖率工具，未以估算冒充实测。

## 7. 用后清理与只读合规核验

- **自建集群停止**：本轮启动过的 3 个 PG 17.12 集群（`pg-facts` 端口 55490、`pg-d01` 端口 55491、`pg-lowv4` 端口 55492，均私有 socket、关闭 TCP）逐个执行 `pg_ctl -m fast -w stop`：**3/3 `stop_rc=0`，停止后 `status_rc=3`（未运行）**。随后 `ps -eo comm` 检查：**`postgres` 进程数 = `0`，`psql` 进程数 = `0`**（无跨轮残留）。
- **仓库与工作区零改动**：候选克隆 `/tmp/sec02-i1-02-v4/bundle-check` 处于本地分支 `sec02-verify-v4`、`HEAD=e851ffbd800110d38728ab63d9bbdc2575b4013a`，`git diff HEAD --name-only` = `0`、`git ls-files --others --exclude-standard` = `0`。工作区 `/workspace/hope_rust_traeteam1224-eo6cd0rq` 已跟踪文件改动 = `0`（仅新增本报告 `.md` 文件，不覆盖历史报告）。`/home/trae/b2b/patches/i1-02-roles/` 产物目录只读未改。
- 全程未改代码、未改基线、未 commit、未 push、未触发远程 CI、未读取真实凭据、未外发代码。

## 8. 签核结论

对精确候选 SHA **`e851ffbd800110d38728ab63d9bbdc2575b4013a`**：

- 零漂移（项 1）、L-R3-3 PROGRESS 与 PG 事实一致性及编号收敛（项 3）、7 个产物与 `MANIFEST.txt` 一致性及 CI run `52233238299` 对应 `e851ffb` 四作业成功（项 4）均 **PASS**，累计 diff 中 `0002` D-01 收紧判据经本人独立真库测试安全有效。
- 但用户明列的**项 2 后半部分未通过**：L-R3-2（`read -r -s` 无尾换行）随可执行脚本删除而**未保留在必解清单中，在仓库内完全失去跟踪**。
- 故 Security-02 本轮独立结论为 **BLOCKED**，绑定 SHA `e851ffbd800110d38728ab63d9bbdc2575b4013a`、UTC `2026-12-28T05:49:47Z`。作者补入该跟踪项形成新提交 SHA 后，本人可仅对变更文档与关联项做快速复验；在新 SHA 上完成 Security-01、Security-02、独立 QA、独立 DBA 四方通过回执并取得 Hope/用户发布授权前，不得合并或发布。本回执不构成发布授权。

签核人：Security-02（`agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`）
签核 SHA：`e851ffbd800110d38728ab63d9bbdc2575b4013a`
签核 UTC：`2026-12-28T05:49:47Z`
