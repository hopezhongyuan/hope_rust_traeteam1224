# Security-02 供应链、配置与迁移安全复验报告（I1-02 新候选 f2772fb）

> **结论：BLOCKED**（仅签本人 Security-02 独立结论；不沿用 `0b3948f` 旧回执，也不替代 Security-01、独立 QA、DBA-02 或 Hope/用户发布授权）。

## 0. 签核单与回避声明

| 字段 | 内容 |
|---|---|
| 任务编号 | I1-02（迁移 `0002_app_role_memberships.sql` 新候选复验） |
| 仓库 / 分支 | `hopezhongyuan/hope_rust_traeteam1224` / `feat/i1-02-roles` |
| 新候选 SHA | `f2772fb5483bc13b17537137150b69dd25ae80ca`（`git rev-parse HEAD` 与 `origin/feat/i1-02-roles` 一致） |
| 父提交 / 对比基线 | `0b3948f7b14079c6217817299c784b83a9720bc4`（`git rev-parse HEAD^` 实测一致） |
| 作者 / 修复人 | DBA-01（本人未参与实现或修复，符合回避要求） |
| 签核人 | Security-02（Team Agent ID `agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`），独立新沙箱实测，**未沿用旧候选回执或旧沙箱产物**（本轮 `/tmp` 为全新实例，所有工具链经 `preflight.sh` 重新引导，测试集群与候选克隆全部新建） |
| **最终结论** | **BLOCKED** |
| 阻断依据 | 必检项 3 未通过：`ops/deploy/README.md` 口令注入命令实测在报错时将**明文口令写入 stderr 和 PostgreSQL 服务端日志**（中危），且迁移执行者权限前提未写全（`CREATEROLE` / 对 7 个 `mall_*` 的 `ADMIN OPTION` / 低权限迁移后 `mall verify` 需超级用户均未写明）。另必检项 2 的 diff 文件清单比指定 5 个多出 `db/migrations/README.md`（纯说明文字，提请 Hope 确认范围，不单独作为主要阻断原因） |
| 通过项 | 复验项 1（0002 静态安全与 RAISE 完整回滚）PASS；复验项 4（三项回归 + 135 用例 + `check-embedded` 负例）PASS；复验项 5（全部篡改类别非零失败且定位精确）PASS；依赖与配置 `git diff --exit-code` 零漂移 PASS |
| 实测 UTC 区间 | `2026-12-28T04:50:12Z` 至 `2026-12-28T05:01:15Z`（所有自建集群已确认停止） |
| 签核 UTC | `2026-12-28T05:01:15Z` |

## 1. 环境、隔离数据与远程 CI 只读核验

- **工具链**：本轮为新沙箱，`/tmp/hope-h27` 仅有初始脚本（`trae`、权限 `700`、非符号链接，`preflight.sh`/`bootstrap.sh`/`pg-test.sh`/`transfer.py` SHA256 与团队初始配置一致：`5330aea…`、`8431178…`、`ab2a32a…`、`9c599a9…`）。执行 `bash /tmp/hope-h27/preflight.sh` **退出码 0，输出 `H27_PASS`**（仅从 Debian 官方签名源 `deb.debian.org` trixie main 引导到私有目录，无 sudo；smoke 编译测试 1/1 通过；低权限事务回滚与停库通过）。
  - `rustc`/`cargo` `1.85.1`、`clippy 0.1.85`、`rustfmt 1.8.0`（匹配 `rust-toolchain.toml`）；`psql`/`pg_ctl`/`initdb` 均为 **PostgreSQL 17.12（Debian 17.12-0+deb13u1）**。
- **回归环境参数说明**：加载 `/tmp/hope-h27/env.sh` 后导出 `CARGO_BUILD_JOBS=4`（本机并发度），并在命令环境中 `unset NPM_CONFIG_REGISTRY`（沙箱默认注入 npmmirror 环境变量会覆盖 `web/.npmrc` 官方 registry，按 CI 与 README 口径取消覆盖，`web/` 下实测 registry 为 `https://registry.npmjs.org/`）；未改任何配置文件。`cargo fetch --locked` rc=0，Cargo 按 `Cargo.lock` 校验全部包哈希。
- **候选克隆与只读状态**：候选 clone 到 `/tmp/sec02-i1-02-v2/repo`，新建本地分支 `sec02-verify-v2` 指向 `f2772fb…`。复验结束实测：`git diff HEAD --name-only | wc -l` = `0`、`git ls-files --others --exclude-standard | wc -l` = `0`；未 commit、未 push、未触发远程 CI。
- **构建产物**：`/tmp/sec02-i1-02-v2/repo/target/debug/mall`，SHA256 = `dad91937ec0864f088de06798792b6603cbc975e23adcd01ed7792d8c63b20e6`；`0002_app_role_memberships.sql` SHA256 = `b1bb65aaacd6bb6720ead17c5b32c2a4fbf319754482bfee131e2d4e2b3b15b3`（与真库 `mall_meta.schema_migrations.checksum` 记录一致）。
- **远程 CI run `52226683427` 只读核验**：
  - 先查询 REST API `/actions/runs/52226683427/jobs`：**HTTP 403（共享出口 IP `45.78.224.221` 匿名 API rate limit exceeded）**；本人未读取或使用任何凭据绕过限流。
  - 改用公开 HTML 页面只读核验（HTTP 200）：
    - run 汇总页 `https://github.com/hopezhongyuan/hope_rust_traeteam1224/actions/runs/52226683427`：`<title>` 为 `fix(i1-02): make migration 0002 fail-closed for pre-existing mall_app · hopezhongyuan/hope_rust_traeteam1224@f2772fb · GitHub`，页面内包含 4 个挂在 run `52226683427` 下的 job 链接与名称/耗时：
      - job `161504813851` `前端（install / gen:check / typecheck / lint / test / build）`（29s）
      - job `161504813842` `基线与契约校验（baseline / 生成物漂移）`（14s）
      - job `161504813524` `Rust（fmt / clippy / workspace test + 真库隔离集群）`（1m38s）
      - job `161504813872` `嵌入校验（web/dist 字节嵌入 mall 二进制）`（29s）
    - 逐个读取上述 4 个 job 的公开 HTML 页（HTTP 200）：4 页均包含完整候选 SHA `f2772fb5483bc13b17537137150b69dd25ae80ca`，且页首状态图标均为 `class="octicon octicon-check-circle-fill color-fg-success" aria-label="completed successfully: "`（绿色成功完成标识）。与用户所述 run success / 四作业全绿一致（本报告结论不依赖 CI，全部由本人本地实测得出）。

## 2. 五项复验逐项结论与证据

| # | 复验项 | 结论 | 一句话依据 |
|---|---|---|---|
| 1 | 0002 静态安全、`RAISE` 事务完整回滚 | **PASS** | 无动态 SQL、无口令字面量；10 处 `RAISE` 全在单一 `DO` 内，经真实 `mall migrate` 全部回滚无残留，含部分 GRANT 成功后的回滚与 0001/0002 跨版本回滚边界 |
| 2 | 相对 `0b3948f` 的 diff 范围与依赖/配置零漂移 | **零漂移 PASS；文件清单有 1 个多出文件需确认** | 指定 5 文件全部在 diff 内，另多出 `db/migrations/README.md`（纯说明文字 +4/-2）；全部依赖/配置/`ci.yml`/`ops/ci` `git diff --exit-code` = 0 |
| 3 | `ops/deploy/README.md` 可执行性与四项内容 | **FAIL（必检未过 → BLOCKED）** | `pg_hba` 顺序与单连接角色边界写清且实测成立；但口令注入命令实测在报错时泄露明文口令到 stderr 与服务端日志，且迁移执行者权限前提写不全（`CREATEROLE`/`ADMIN OPTION`/低权限迁移后超级用户 `mall verify` 均漏写） |
| 4 | 回归（`web-check.sh`、`check-baseline.sh`、`cargo test` 135、`check-embedded` 负例） | **PASS** | 三条命令真实退出码均为 **0**，`cargo test` 合计 **135 通过 / 0 失败**；`check-embedded` 正例 0、6 类负例全 1 |
| 5 | 篡改与预置异常复验 | **PASS** | 多一条、缺一条、`admin`/`inherit`/`set` 各自篡改、预存在口令、多 grantor 残留等全部非零失败且精确定位，回滚后状态未被改动，恢复后基线 `mall verify` exit 0 |

---

### 2.1 复验项 1：迁移脚本静态安全与回滚 —— PASS

#### (a) 静态检查（对 `0002_app_role_memberships.sql` 去 `--` 注释主体用 Python 正则统计）

- `EXECUTE`=0、`format(`=0、`md5`=0、`COMMIT`=0、`ROLLBACK`=0、`pg_advisory`=0。
- 精确单词边界 `\bPASSWORD\b` 仅 4 处：`CREATE ROLE mall_app LOGIN PASSWORD NULL ...`（显式无口令）1 处，其余 3 处均为英文错误文案字符串（`so its password cannot be verified`、`a password is already set`、`must not have a password after 0002`）。**无任何口令值或敏感数据字面量**；`git diff` 新增行私钥/连接串口令扫描命中数 = 0。
- 全文仅一个 `DO $app_role$ ... $app_role$` 块（第 35–211 行），**10 处 `RAISE EXCEPTION`** 及 7 条 `GRANT` 全部位于该 `DO` 块内部（相比旧版把 GRANT 放在块外，单条 SQL 语句原子性更强）；无动态 SQL，所有标识符固定。

#### (b) `RAISE` / 错误路径回滚完整性的独立实证（真实 `mall migrate` 二进制）

测试方法（不改仓库与元数据表）：在隔离库上先用 `mall migrate` + 临时仅含字节一致副本 `0001` 的目录 `MALL_MIGRATIONS_DIR=/tmp/sec02-i1-02-v2/only-0001`（`sha256sum` 与正式 `0001` 同为 `320c69cd…`）让迁移器正规落库 `0001` 版本行；每个用例 `CREATE DATABASE <case> TEMPLATE tpl_0001` 克隆得到“仅 0001 已登记、0002 待执行”的干净库，再以真实 `db/migrations` 目录运行 `mall migrate` 单独触发 0002。每例前后对 `mall_app` 角色存在性、涉及 `mall_app` 的全部 `pg_auth_members` 行（含 grantor 与三选项）、`pg_db_role_setting`、`pg_authid.rolpassword` 哈希摘要和角色 9 项属性做一致性比对，并确认 `schema_migrations` 仍只有 `0001_baseline_v1_3`。

结果：**全部 30+ 失败用例 `mall migrate` 退出码均为 `1`，无 0002 版本行，角色/成员关系/grantor/选项/口令哈希/`rolconfig`/属性前后完全一致（0 回滚副作用）**。其中：

- **部分 GRANT 成功后的回滚实证**（`r_noadmin`：非超级用户 CREATEROLE，仅预先授予 `mall_admin`、`mall_buyer` 的 `ADMIN OPTION`，`mall_app` 事先不存在）：
  - `mall migrate` 退出码 **`1`**，报错 `mall migrate: migration 0002_app_role_memberships: error returned from database: permission denied to grant role "mall_callback"`（前两条 GRANT 在 `DO` 内已执行成功后才失败）。
  - 回滚后：`mall_app` 角色在 `pg_roles` 中计数 **`0`**（连 DO 块内 `CREATE ROLE` 一并回滚），`schema_migrations` 仍仅 `0001_baseline_v1_3`。
  - 对照：同一角色不加 `-1` 用原生 `psql` autocommit 重放脚本，psql 退出码 `3`（`ERROR: permission denied to grant role "mall_callback"`），`mall_app` 存在数同样为 **`0`**——全部 GRANT 移入单个 `DO` 块后即使脱离迁移器事务也具备语句级原子回滚（旧版 autocommit 下会残留空角色，现已消除）。
- **跨版本部分提交边界实证**：独立新集群上预建干净无口令 `mall_app`，由低权限 CREATEROLE 用户 `lowpriv` 跑完整 `mall migrate`（0001 与 0002 均为 pending）：
  - `mall migrate` 退出码 `1`（`refusing to adopt pre-existing role "mall_app": executor lowpriv cannot read pg_catalog.pg_authid`）。
  - `0001` 正常保留（`mall_meta.schema_migrations` = `0001_baseline_v1_3`，`mall` 业务表 `70` 张），而 **0002 整体回滚**（无 `0002` 版本行，`mall_app` 成员关系行数 = `0`），未把 `0001` 连坐回滚也未留下半截 `0002` 授权。

#### (c) 0002 幂等与正向边界

- 干净库首次 `mall migrate` rc=0（`applied 0001_baseline_v1_3`、`applied 0002_app_role_memberships`），二次 `mall migrate` rc=0（`up to date at 0002_app_role_memberships`），`pg_dump --schema-only`（剔除随机 `\restrict`/`\unrestrict` 行后）前后一致。
- 未注入口令前用 `psql -1` 直接重放 `0002` 两次，rc 均为 `0`，成员仍恰 7 条（`false/false/true`），口令仍为 NULL。
- 干净预存在 `mall_app`（`PASSWORD NULL`、无口令/无异常属性）由超级用户 `mall migrate` 认领：rc=0，`mall verify` rc=0。
- 非 bootstrap 超级用户 `s_admin`（`LOGIN SUPERUSER`，OID≠10）跑 `mall migrate`：rc=0，7 条 `mall_* → mall_app` 的 grantor 实测全部为 OID 10 的初始超级用户 `trae`（`admin=false, inherit=false, set=true`）；`mall verify` 以 `s_admin` 或 `trae` 运行均 rc=0。

---

### 2.2 复验项 2：diff 范围与依赖/配置零漂移 —— 零漂移 PASS，diff 文件数比指定清单多 1 个

#### (a) `git diff --name-status 0b3948f..f2772fb` 实际输出（6 个文件）

```
M	README.md
M	app/mall/tests/migrate.rs
M	db/migrations/0002_app_role_memberships.sql
M	db/migrations/README.md          <-- 用户列出 5 个文件之外多出的第 6 个文件
M	docs/PROGRESS.md
A	ops/deploy/README.md
```

- 用户列出的 5 个文件全部包含在内；多出的 `db/migrations/README.md` 改动为 **+4 / −2 行**，内容已逐行审阅：把“创建 `mall_app`（`NOLOGIN`…）”旧描述更正为 `CREATE ROLE mall_app ... PASSWORD NULL`（实际上 `mall_app` 是 `LOGIN`），并同步 fail-closed 说明与指向 `../ops/deploy/README.md` 的相对链接（链接目标存在）。
- 该文件属纯文档同步且直接描述 0002，不改任何代码、依赖、CI 或测试基线，故本人将其记为**低危范围清单偏差，提请 Hope 明确确认是否认可纳入允许 diff 清单**，不单独作为主要阻断原因（也不隐瞒“只含”字面条件未满足的事实）。
- 已验证 `db/verify/`（`expected_catalog.txt`、脚本）、`app/mall/src/verify.rs`、`migrate.rs`、`cli.rs` 与 `0b3948f` 完全一致（`git diff --exit-code` = 0）；`expected_catalog.txt` SHA256 仍为 `8ffc0b20abd9d507ecd34e50560169b43ad33193eb103ba085f9cb40a2342ae3`。附带实测在新候选 `mall migrate` 库上跑 `regenerate_expected_catalog.py`：rc=0 且输出与该清单**逐字节一致**。

#### (b) 依赖与配置零漂移（全部实测 `git diff --exit-code 0b3948f HEAD -- <path>`）

- 用户点名路径：`Cargo.toml`、`Cargo.lock`、`package.json`、`pnpm-lock.yaml`、`web/.npmrc`、`.github/workflows/ci.yml`、`ops/ci` —— 退出码**全部 `0`**（输出 0 字节）。
- 补充路径：根 `package.json`/`.npmrc`（本仓库不存在）之外的实际位置 `web/package.json`、`web/pnpm-lock.yaml`、`web/.npmrc`、`rust-toolchain.toml`、`.cargo/config.toml`，以及 glob pathspec `':(glob)**/Cargo.toml' ':(glob)**/Cargo.lock' ':(glob)**/package.json' ':(glob)**/pnpm-lock.yaml' ':(glob)**/.npmrc'` 合并核验 —— 退出码**全部 `0`**。依赖、锁文件、CI、`ops/ci` 零漂移结论可靠。

---

### 2.3 复验项 3：`ops/deploy/README.md` 可执行性与四项内容 —— **FAIL（本次 BLOCKED 主因）**

下面对四个子项分别给出核验证据。

#### (a) `pg_hba` 中 `mall_app` 的 scram 规则排在所有 `all` 规则之前 —— **写清且实测可执行（PASS）**

- 文档 L29–42 明确写出 `local all mall_app scram-sha-256` 示例置于 `local all all peer` 与 `host all all ... reject` 之前，禁止 `trust`/`password`/`md5`、禁止 `local all all trust` 排在专用规则前，要求 `SELECT pg_reload_conf();` 并核对生效顺序。
- 在独立 PG 17.12 集群 `pg-hba2`（库 `hba_db` 经 `mall migrate` 建好 `mall_app`）按文档顺序配置：
  ```
  local all mall_app scram-sha-256
  local all all peer
  ```
  - `pg_hba_file_rules` SQL 校验“含 `mall_app` 的最小 `line_number` < 含 `'all'` 的最小 `line_number`”结果为 **`t`**。
  - 未注口令前 `psql -w -U mall_app`：rc=`2`（无口令拒绝）；注入口令后 `mall_app` 以 SCRAM 登录成功（`session_user|current_user` = `mall_app|mall_app`）。
- 反序对照实测（证明“排在所有 `all` 之前”不是空话）：
  - 若把 `local all all trust` 放在 `mall_app` 规则**之前**：`mall_app` **无需任何口令即登录成功**（rc=0，返回 `mall_app`）。
  - 若把 `local all all peer` 放在 `mall_app` 规则**之前**：即使 `mall_app` 密码正确，登录仍失败（rc=2，`FATAL: Peer authentication failed for user "mall_app"`）。
  - 文档 L31–32 关于“放在 `all` 前，否则对 `mall_app` 的约束不会生效”的说明经实测完全成立。

#### (b) 口令从密钥服务注入 —— **未通过：文档命令实测泄露明文口令到日志（中危）**

`ops/deploy/README.md` L19–25 原文要点：

- L20–21 示例命令：
  ```bash
  psql -h "$PGHOST" -p "$PGPORT" -U <部署超级用户> -d <库> \
    -v ON_ERROR_STOP=1 -c "ALTER ROLE mall_app PASSWORD '<来自密钥服务>'"
  ```
- L25 紧接着规定红线：**“口令来自密钥服务，不落盘、不进仓库、不进日志；禁止写进 `.env`、README 或命令历史。”**

**真机复现（PG 17.12，PostgreSQL 默认日志参数 `log_statement=none`、`log_min_error_statement=error`，已在测试前用 `SHOW` 核实）**：

1. 将 `<来自密钥服务>` 代入不含单引号的普通合成口令：命令 rc=0，角色口令正确设置，未改变旧口令的场景不存在（成功路径本身可跑通，但 `-c` 字符串把口令放在 `psql` 进程 argv 上，运行期可被同机 `ps` 读取）。
2. 代入密钥服务可能生成的**含单引号口令**（合成测试金丝雀 `Canary'LogLeak-778899`，报告中一律以 `<REDACTED_SECRET>` 脱敏）：
   - `psql` 退出码 **`1`**（SQL 语法错误）。
   - **`psql` stderr 出现明文口令上下文行**：
     `第 1 行: ALTER ROLE mall_app PASSWORD '<REDACTED_SECRET>';`
   - **PostgreSQL 服务端日志（`postgres.log`）新增日志行包含完整明文口令**：
     `2026-12-28 13:00:24.843 CST [18731] STATEMENT:  ALTER ROLE mall_app PASSWORD '<REDACTED_SECRET>';`
     （即使 `log_statement=none`，`log_min_error_statement=error` 仍把出错语句完整写入日志；生产容器/日志采集中 stderr 常直接进入集中日志平台。）
   - 失败后数据库口令未被修改（原口令仍可正常登录）。
3. **结论**：该示例命令既不能把含 `'` 的合法随机口令安全执行（不可安全泛化执行），又会在报错时把明文口令写入 `stderr` 与服务端日志，**直接违背文档自身“口令不进日志”的硬性约束**，同时把口令暴露在命令行参数中。定级 **中危（Medium，CWE-532 敏感信息入日志 / CWE-214 命令行参数暴露）文档/配置缺陷**（目前仅为 runbook 文本，尚未在任何真实环境执行，因此尚未发生生产泄露，但按现稿交付部署即构成必检缺陷）。
4. **已实测可行的替代方式（供作者修订参考）**：不把口令放进 `-c` 命令行参数，而在 shell 侧将 `'` 转义为 `''` 后通过 **stdin**（`psql ... -f -`）送入 `ALTER ROLE`（或使用不含口令的变量引用方式并避免 stderr/服务端日志回显 SQL）。本人实测含单引号口令 `Safe'Stdin-Pw-123`：执行 rc=0、以该口令登录成功、服务端日志增量中**不含**口令、进程 argv 中不含口令。

#### (c) 迁移执行者权限前提 —— **未写全（属必检 3 未通过的一部分）**

`ops/deploy/README.md` L10–14 只写了：“预存在角色的口令校验需要读取 `pg_authid`：由超级用户执行迁移时逐项校验；非超级用户执行者遇到预存在的 `mall_app` 会直接失败”。但**没有写清新库/常规迁移执行者的权限前提**，L65–66 的验收流程也只写 `mall migrate` → `mall verify` 而未写 `mall verify` 的执行者身份。真机实测证明以下前提客观存在：

| 场景（真实 `mall migrate` / `mall verify`） | 实测退出码 | 关键输出 / 结果 |
|---|---|---|
| 新建 0002：执行者 `plain_role` 有 `LOGIN` 但 **`NOCREATEROLE`**（已授予库与 `mall_meta` 权限，`mall_app` 不存在） | `mall migrate` rc=**1** | `migration 0002_app_role_memberships: ... permission denied to create role` |
| 新建 0002：执行者 `crenoadmin` 有 `CREATEROLE` 但**非 7 个 `mall_*` 创建者、无其 `ADMIN OPTION`** | `mall migrate` rc=**1** | `... permission denied to grant role "mall_admin"`；失败后 `mall_app` 已回滚（存在数 `0`） |
| 新鲜低权限 `CREATEROLE` 用户 `lowpriv` 跑完整 0001+0002 | `mall migrate` rc=**0** | `0001`/`0002` 均落库；8 条自动成员 + 7 条 `mall_* → mall_app`（grantor=`lowpriv`） |
| 上述低权限 `lowpriv` **同一用户**接着跑 `mall verify` | `mall verify` rc=**1** | 在 `B2B-Verify.sql` RLS 处失败（与 B.3/README N-3 一致） |
| 同一库改由超级用户 `trae` 跑 `mall verify` | `mall verify` rc=**0** | `OK (... 9 roles ... 7 role memberships)` |

即：文档应写明迁移执行者须为 **`SUPERUSER`，或具备 `CREATEROLE`（执行 `CREATE ROLE`）且对 7 个 `mall_*` 角色持有 `ADMIN OPTION`（执行 `GRANT`；同一执行者连跑 0001+0002 时 PG 17 自动获得）**，且遇到预存在 `mall_app` 时必须用超级用户（文档已写后者），**验收步骤的 `mall verify` 须由测试/部署超级用户执行**（若迁移用低权限执行者完成，不能直接用该低权限用户跑 `mall verify`）。以上三条均已实测证明，非静态推测。

#### (d) 单连接角色边界 —— **写清并实测成立（PASS；附一处措辞补充建议）**

- `ops/deploy/README.md` L51–58 写明：`mall_app` 本身无 `mall` 表直接权限、不切角色无表权限；跨业务访问用 `SET LOCAL ROLE <业务角色>` 并同时 `set_config` 设置 GUC；`SET LOCAL` 与 `set_config(..., true)` 仅在当前事务有效；连接池下必须在**同一连接、同一事务**内先切角色再执行 SQL；回池前必须 `RESET ROLE`/`RESET ALL` 复原；**禁止把前端传来的字符串直接拼进 `SET LOCAL ROLE <role>`，角色名必须来自应用侧枚举映射（`buyer` -> `mall_buyer` 等固定白名单）**（因 SQL 标识符不能参数化）。
- 真机实测（以 `mall_app` 密码认证连接执行）：同一事务内 `set_config` + `SET LOCAL ROLE mall_buyer` 后 `current_user=mall_buyer`、GUC 可读；`COMMIT` 后在**同一连接**上 `current_user` 回到 `mall_app`、事务级 GUC 恢复为空；不带 `SET ROLE` 查询 `mall.buyers` 为 `permission denied`（rc≠0）。与文档描述一致。
- 小补充建议（低危）：L57 已明确“角色名来自应用侧固定白名单枚举、禁止拼前端字符串”，再补一句“角色枚举与 `app.*` GUC 的取值来源必须是服务端已认证会话主体（而非客户端选择的身份参数）”会更严密，并提示 `app.buyer_id`/`app.user_id` 同理只能来自已认证会话。

#### (e) 同文件内两处报错/命令说明小偏差（低危）

1. L12 报错示例写作 `admin_option=true, inherit_option=true, set_option=false`，实测 `mall migrate` 输出的 `0002` C 块报错中布尔值以 PostgreSQL `%` 原生格式 **`t`/`f`** 呈现，例如：
   `refusing to continue: mall_app already holds a non-conforming membership mall_jobs -> mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=t)`。
   角色名、grantor 与三个选项值均精确定位（不影响复验项 5 通过），仅示例里的 `true/false` 与实跑 `t/f` 字样不同，建议改为 `admin_option=<bool>` 或按 `t/f` 实例书写。
2. README L57 称“重复执行或脚本重放为无变更”：`mall migrate` 在 0002 落库后因版本记录跳过而幂等（实测 rc=0 `up to date`）；未注口令前直接重放脚本也无变更（rc=0）；但**部署侧注入口令后**若绕过迁移记录手工 `psql` 重放 `0002` 脚本，会因 0002 拒绝非 NULL 口令而报错退出（实测 `psql` rc=3：`refusing to adopt pre-existing role "mall_app": a password is already set; 0002 requires rolpassword IS NULL`）。这是预期安全保护（不改口令、不覆盖口令），但建议文档注明“正规重跑一律用 `mall migrate`；口令注入后勿手工重放 0002 脚本”。

---

### 2.4 复验项 4：回归与 `check-embedded` —— **PASS**

所有命令在 `/tmp/sec02-i1-02-v2/repo`（HEAD=`f2772fb…`）实跑，退出码为命令自身真实退出码：

| 命令 | 真实退出码 | 关键输出与用例统计 |
|---|---|---|
| `bash ops/ci/web-check.sh` | **0** | 日志末尾 `web-check: ALL GATES PASSED`、`WEB_CHECK_EXIT=0`；`pnpm install --frozen-lockfile`、契约/基线 `gen:check`、`typecheck`、ESLint 全过；Vitest `Test Files 10 passed (10)`、`Tests 106 passed (106)`；Vite 构建过；`cargo fmt --check`、`cargo clippy -D warnings` 过；内部 `cargo test` 135 全过；`check-embedded: OK (11 web/dist files embedded ...)` |
| `bash ops/ci/check-baseline.sh` | **0** | `check-baseline: OK (37 files)`，基线 SHA256 清单全部匹配 |
| `cargo test --workspace --locked`（独立单独执行） | **0** | `test result:` 依次：`76 passed`（mall 单元）、`19 passed`（`tests/migrate.rs`）、`9 passed`（`tests/skeleton.rs`）、`28 passed`（`tests/verify.rs`）、`1`/`1`/`1`（三个业务 crate），doc-tests `0`；合计 **135 passed, 0 failed**（符合预期 135） |
| `bash ops/ci/check-embedded.sh target/debug/mall web/dist`（正例） | **0** | `check-embedded: OK (11 web/dist files embedded in target/debug/mall)` |
| `check-embedded.sh` 6 个负例（对 `/tmp` 下临时 `dist` 副本操作，未动仓库文件） | **全部 1** | `empty_extra`：`empty asset files are not accepted: empty-marker.txt`；`extra_file`：`missing embedded assets: assets/not-embedded.bin`；`byte_tampered`（改 `admin.html` 一字节）：`missing embedded assets: admin.html`；`empty_dist`：`no files under ...`；`missing_binary`：`missing binary ...`；`missing_dist`：`missing dist directory ...` |

作者新增/修改的 `tests/migrate.rs` 用例（如 `replaying_0002_is_idempotent_and_fails_closed_on_tampering`、5 个 `migration_0002_rejects_*` 用例）全部包含在上述 19 个通过用例中。本人独立实测还补充覆盖了作者测试未深入的分支，例如：`mall_app` 预存在但**无口令**由外部 CREATEROLE 抢注走 B 块 holder 拒绝分支（作者抢注测试带口令，先命中 A 块口令分支）、`mall_app` 被 `pg_read_all_data` 等非业务预置角色预授权、多 grantor 残留但选项仍为 `f/f/t` 等，见下节。

---

### 2.5 复验项 5：篡改与预置异常复验 —— **PASS**

环境：真实 `mall verify` 与 `mall migrate` 二进制，自建 PG 17.12（私有 socket、TCP 关闭、`listen_addresses=''` 实测为空、合成数据）。两类入口分别测试：已迁移干净库（测 `mall verify`）与 0001 已登记/0002 待执行库（测 `mall migrate`）。

#### (a) `mall verify`（基线迁移完成后篡改；每例篡改→验证→还原→再验证恢复 exit 0）

| 类别 | 篡改操作 | `mall verify` 退出码 | 实际 stderr 关键行（精确截取） | 还原后退出码 |
|---|---|---|---|---|
| 多一条（业务角色间） | `GRANT mall_supplier TO mall_buyer` | **3** | `role membership count: expected 7, found 8`；`unexpected role membership: mall_supplier -> mall_buyer (grantor trae, admin_option=false, inherit_option=true, set_option=true)` | 0 |
| 多一条（预置高权角色授予 `mall_app`） | `GRANT pg_read_all_data TO mall_app` | **3** | `role membership count: expected 7, found 8`；`unexpected role membership: pg_read_all_data -> mall_app (...)` | 0 |
| 缺一条 | `REVOKE mall_jobs FROM mall_app` | **3** | `role membership count: expected 7, found 6`；`missing role membership: mall_jobs -> mall_app (grantor trae, admin_option=false, inherit_option=false, set_option=true)` | 0 |
| `admin` 篡改 | `GRANT mall_jobs TO mall_app WITH ADMIN TRUE, INHERIT FALSE, SET TRUE` | **3** | `missing ... mall_jobs -> mall_app (... admin_option=false ...)`；`unexpected ... mall_jobs -> mall_app (grantor trae, admin_option=true, inherit_option=false, set_option=true)` | 0 |
| `inherit` 篡改 | `GRANT mall_command TO mall_app WITH ADMIN FALSE, INHERIT TRUE, SET TRUE` | **3** | `missing ... mall_command ...`；`unexpected ... mall_command -> mall_app (grantor trae, admin_option=false, inherit_option=true, set_option=true)` | 0 |
| `set` 篡改 | `GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET FALSE` | **3** | `missing ...`；`unexpected ... mall_jobs -> mall_app (grantor trae, admin_option=false, inherit_option=false, set_option=false)` | 0 |
| 多 grantor 残留（运行期构造） | 预授 `mall_jobs` ADMIN 给 `r_g2` 后 `GRANT mall_jobs TO mall_app ... GRANTED BY r_g2` | **3** | `role membership count: expected 7, found 9`；`unexpected role membership: mall_jobs -> mall_app (grantor r_g2, admin_option=false, inherit_option=false, set_option=true)` 及 `unexpected ... mall_jobs -> r_g2` | 0 |

关于“预存在口令”对 `mall verify` 的说明：口令明确不属于 `expected_catalog` 基线（README N-4 声明，`mall verify` 不查询 `pg_authid.rolpassword`）。实测在已迁移库执行 `ALTER ROLE mall_app PASSWORD '<合成>'` 后，`mall verify` rc=0、`mall migrate` rc=0（`up to date` 不重跑 0002）；因此口令防线必须由 **迁移阶段的 `mall migrate` / 0002 脚本本身**承担（见下表），行为与 N-4 声明一致。

#### (b) `mall migrate`（0002 待执行库上的预存在/篡改拒绝；每例独立数据库，失败前后角色/成员/口令哈希/设置/属性摘要逐一比对未变）

| 场景 | `mall migrate` 退出码 | stderr 关键报错片段（布尔为 PG 原生 `t/f`） | 回滚与无版本行核验 |
|---|---|---|---|
| **预存在口令**（干净其他属性的 `mall_app`，含 `rolpassword` 非 NULL） | **1** | `refusing to adopt pre-existing role "mall_app": a password is already set; 0002 requires rolpassword IS NULL` | 无 `0002` 版本行，原口令哈希未变，成员行数仍 0 |
| 外部低权限 `CREATEROLE` 抢注带口令 `mall_app` | **1** | 同上（`a password is already set`），`mall_app` 未被改写 | 抢注者原有持有行原样保留，无新增成员 |
| 外部低权限 `CREATEROLE` 抢注**无口令** `mall_app`（走 B 块持有关系检查） | **1** | `refusing to grant mall business roles to "mall_app": role squatter holds membership in mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=f)` | `rows_before=1 after=1`，版本仍仅 `0001`；同库 `mall verify` exit **3** |
| 非执行者其他角色持有 `mall_app` 成员 | **1** | `... role r_holder holds membership in mall_app (grantor=trae, admin_option=f, inherit_option=f, set_option=t)` | 状态完全未变，`mall verify` exit **3** |
| 预置成员 `admin`/`inherit`/`set` 各自篡改（3 组） | **均 1** | `non-conforming membership mall_jobs -> mall_app (grantor=trae, admin_option=t/f..., inherit_option=..., set_option=...)`，精确给出各选项实际值 | 不再像旧版自动收敛，而是失败回滚；篡改行原样保留未被静默修改；同状态 `mall verify` exit **3** |
| 预置非业务角色成员 `pg_read_all_data -> mall_app` | **1** | `non-conforming membership pg_read_all_data -> mall_app (grantor=trae, ...)` | 行数与选项前后不变，`mall verify` exit **3** |
| **多 grantor 残留**（选项不同：`inherit_option=t`） | **1** | `non-conforming membership mall_jobs -> mall_app (grantor=r_g2, admin_option=f, inherit_option=t, set_option=t)` | `(mall_jobs, mall_app)` 两行均原样保留（前 2 后 2），无 0002 版本行，`mall verify` exit **3** |
| **多 grantor 残留**（更严：第二行选项与基线完全相同 `f/f/t`，仅 grantor=`r_g2` 不同） | **1** | `non-conforming membership mall_jobs -> mall_app (grantor=r_g2, admin_option=f, inherit_option=f, set_option=t)` | 两行原样保留，无 0002 版本行，`mall verify` exit **3** |
| 9 类角色属性漂移（`NOLOGIN`、`SUPERUSER`、`BYPASSRLS`、`CREATEROLE`、`CREATEDB`、`REPLICATION`、`NOINHERIT`、`CONNECTION LIMIT 5`、`VALID UNTIL`） | **均 1** | 均含 `attribute deviates from the 0002 baseline (<精确标签>)`，标签分别为 `rolcanlogin=false`、`rolsuper=true`、`rolbypassrls=true`、`rolcreaterole=true`、`rolcreatedb=true`、`rolreplication=true`、`rolinherit=false`、`rolconnlimit<>-1`、`rolvaliduntil IS NOT NULL` | 属性与成员零改动、无 0002 版本行 |
| 全局 `rolconfig`（`ALTER ROLE mall_app SET search_path = public`） | **1** | `role settings (rolconfig) are not empty` | `rolconfig` 原样保留，无成员授予，无版本行 |
| 非超级用户 CREATEROLE 遇到预存在 `mall_app`（权限读取 `pg_authid` 不足） | **1** | `refusing to adopt pre-existing role "mall_app": executor lowpriv cannot read pg_catalog.pg_authid, so its password cannot be verified`（注：源码 line 74 拼接字符串中的英文文案） | 0002 整事务回滚，`mall_app` 仍 0 成员，无 0002 版本行 |

## 3. 问题与解除阻塞条件清单

| 编号 | 等级 | 关联复验项 | 位置与问题 | 实测证据 | 责任人 | 解除阻塞条件 |
|---|---|---|---|---|---|---|
| B-01 | **中危**（必检未过） | 3(b) | 新增 `ops/deploy/README.md` L20–21 口令注入命令 `psql ... -c "ALTER ROLE mall_app PASSWORD '<来自密钥服务>'"` 与 L25“口令不进日志”冲突：口令含 `'` 等引发语法错误时明文口令写入 stderr 与 PG 服务端日志（默认 `log_min_error_statement=error`，即使 `log_statement=none`），正常执行也在 argv 中暴露口令，且不能安全处理含单引号的密钥 | `psql` rc=1；stderr 与服务端日志均出现含金丝雀的完整 `ALTER ROLE ... PASSWORD '...'` 语句（已脱敏记录 `canary_in_stderr=True`、`canary_in_pg_server_log=True`） | DBA-01 | 将示例改为不在 argv 暴露、对单引号正确转义且报错时不把明文口令写入 stderr/服务端日志的方式（或安全生成/注入 SCRAM 验证器并经 stdin 设置）；提交修订后用含 `'` 口令和故意报错场景实测日志/输出中无明文。形成**新提交 SHA** |
| B-02 | **中低危（并入必检 3 未通过）** | 3(c) | `ops/deploy/README.md` L10–14 与 L65–66 未写全迁移执行者权限前提：漏写新建路径 `CREATEROLE` + 7 个 `mall_*` 的 `ADMIN OPTION`（或 `SUPERUSER`），漏写 `mall verify` 须由超级用户执行 | 实测 `NOCREATEROLE` 报 `permission denied to create role`（rc=1），无 ADMIN 的 CREATEROLE 报 `permission denied to grant role "mall_admin"`（rc=1）；低权限用户跑迁移后同用户 `mall verify` rc=1、超级用户 rc=0 | DBA-01 | 在 `ops/deploy/README.md` 补全上述执行者与 verify 权限清单（纯文档修订即可），在同一新提交 SHA 中完成 |
| C-01 | **低危（范围确认项）** | 2 | 相对 `0b3948f` 实际 diff 有 6 个文件，比指定 5 文件多出 `db/migrations/README.md`（+4/−2 纯说明文字） | `git diff --name-status` 与 `git diff` 逐行核对（内容为 `0002` 描述同步与相对链接）；全部依赖/配置 `git diff --exit-code` 仍均为 0 | DBA-01 / Hope | 因用户写明“应只含”，请 Hope 明确确认允许该文档文件变更（或作者说明）；不要求为此回退正确的文档同步 |

## 4. 低危跟踪项（不单独阻断，可与上述修订同批处理）

| 编号 | 等级 | 内容 | 责任人 / 处理建议 |
|---|---|---|---|
| L-01 | 低 | `ops/deploy/README.md` L12 报错示例布尔值为 `admin_option=true, ...`，实际输出为 `admin_option=t, ...`（PG `%` 渲染 `t/f`） | DBA-01：改为 `t/f` 实例或 `...` 占位，避免部署人员按 `true` 字符串做自动 grep 匹配漏报 |
| L-02 | 低 | README L57“脚本重放为无变更”在**口令注入后**不适用于手工 `psql` 重放 `0002`（手工重放会按预期 fail-closed 拒绝，rc=3，`a password is already set`；`mall migrate` 本身幂等 rc=0） | DBA-01：补注“重跑请用 `mall migrate`；口令注入后脚本会因拒绝覆盖口令而拒绝直接重放，这是预期行为” |
| L-03 | 低 | `ops/deploy/README.md` L57 已禁拼前端输入并要求固定白名单枚举；可再点明枚举值与 `app.user_id`/`app.buyer_id` 等 GUC 必须来自服务端已认证会话主体而非客户端任意指定 | DBA-01（文档补充）；后续应用接入时由 Security-01 与 QA 在代码层实测跨身份负例 |
| L-04 | 低（环境相关，非本候选缺陷） | 若运行 `mall` 二进制未固定 `MALL_MIGRATIONS_DIR` 绝对路径，默认相对 cwd 的 `db/migrations` 仍可能读到旧目录；且 `ops/deploy/README.md` 示例直接写 `mall migrate`（无目录参数说明） | DBA-01 / 部署任务：部署脚本/runbook 显式指定发布包迁移目录（`MALL_MIGRATIONS_DIR`）并在迁移后立即由超级用户运行 `mall verify`（隔离验收场景） |

## 5. 未执行项及原因

1. **真实预发/生产环境执行 `ops/deploy/README.md`（口令注入或改 `pg_hba`）**：团队规范禁止触碰生产/读取真实凭据；且正因发现口令命令有日志泄露风险，严禁在任何非隔离环境试跑该命令（本人仅在隔离 PG 17.12 用合成金丝雀口令测试并已停止集群）。
2. **触发/重跑远程 CI 或使用凭据绕过 GitHub API 限流**：规范与用户均禁止触发远程 CI、禁止读取凭据；匿名 REST `/jobs` 返回 403 rate limit 后改用公开 HTML 页面完成只读核验（未带任何认证头）。
3. **生产环境部署目录的 `MALL_MIGRATIONS_DIR` 实际注入与密钥服务对接**：密钥服务与部署编排不在仓库本轮落地范围，本人用等价的“内存随机合成口令 + 受控环境/ stdin 传递”在隔离库验证机制。
4. **低权限同一执行者直接 `mall verify` 预期通过的测试**：B.3 冻结规则与 README N-3 明确该组合应在 RLS 处失败（本人实测其 rc=1），正确正向路径是超级用户跑 `mall verify`（已实测 rc=0）。
5. **覆盖率百分比工具度量与性能压测**：本轮未要求压测，H27 离线工具链未预装 `cargo-llvm-cov` 等工具，未额外安装未授权工具、未以估算冒充实测覆盖率；`cargo test` 135 用例与本人独立正负向真库用例均已给出真实数量与退出码。
6. **`contract-i1` 作业脚本执行**：该脚本属平行分支 `feat/i1-01-contract` 独有内容，本分支 `ci.yml` 与 `ops/ci` 相对 `0b3948f` 零漂移（四作业 CI 已在远程 run 页面核对）。

## 6. 用后清理与只读合规复核

- **自建集群停止核验**：本轮在 `/tmp/sec02-i1-02-v2/` 下实际启动过的 10 个 PostgreSQL 集群目录（`pg-adopt`、`pg-hba2`、`pg-lowfresh`、`pg-lp2`、`pg-lp`、`pg-main2`、`pg-neg2`、`pg-neg3`、`pg-neg`、`pg-nsuper`）逐个执行 `pg_ctl -D <dir>/db -m fast -w stop`：**10/10 `stop_rc=0`、随后 `status_rc=3`（未运行）**；随后顺序执行 `ps -eo comm | grep -x postgres` 计数为 **`0`**（确认无任何残留 postgres 进程，也未触碰 H27 自测集群，后者已自行停止）。
- **代码与基线未改**：
  - 候选克隆 `/tmp/sec02-i1-02-v2/repo`：`HEAD=f2772fb5483bc13b17537137150b69dd25ae80ca`，本地分支 `sec02-verify-v2`，`git diff HEAD --name-only` 行数 = `0`、`git ls-files --others --exclude-standard` 行数 = `0`。
  - 工作区 `/workspace/hope_rust_traeteam1224-eo6cd0rq`：未 checkout、未修改任何已跟踪文件（`git diff HEAD --name-only` = `0`），仅新增本报告文件（与上一轮报告文件并存，互不覆盖）。
  - 未 push、未触发远程 CI、未外发代码、未读取真实凭据。

## 7. 结论与复签要求

**对候选 `f2772fb5483bc13b17537137150b69dd25ae80ca`，Security-02 本轮独立结论为：BLOCKED。**

- 不通过原因集中在新增部署文档 `ops/deploy/README.md`：口令注入示例存在报错时明文口令落日志/stdout/stderr 链路的中危缺陷（B-01），且迁移执行者权限前提未写全（B-02）；二者均属本轮必检项 3。
- 迁移 SQL `0002` 本身、新增 fail-closed 逻辑、回归（135 通过）、依赖与配置零漂移及全部篡改拒绝实测均通过（项 1、4、5 PASS）。修复预计只需文档修订（及 Hope 对多出 `db/migrations/README.md` 的范围确认），**无需改动 `0002` SQL 或依赖配置**。
- 作者 DBA-01 修复后须产生**新的提交 SHA**；按团队规则，修复后应由各安全/QA/DBA 签核人针对**新候选 SHA** 重新出具回执，**本报告与 `0b3948f` 旧回执均不得沿用到后续新 SHA**。新版本复核时重点复测 B-01 修订后的口令注入命令（含 `' `特殊字符与故意报错下 stderr/服务端日志零明文口令）、B-02 文档权限清单准确性、变更 diff 范围与零漂移，并对关联项做回归确认。
- 在 Security-01、独立 QA、DBA-02 对同一新候选 SHA 均给出通过回执且 Hope 完成放行汇总前，禁止合并与发布；即便后续 PASS 也不等于获得用户发布授权。

签核人：Security-02（`agv2_a168a2ec8b7b978db931c2f374fe180a5dcc3e1c`）
签核 SHA：`f2772fb5483bc13b17537137150b69dd25ae80ca`
签核 UTC：`2026-12-28T05:01:15Z`
