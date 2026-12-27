# I0-02 数据库独立签核回执（DBA-02）

| 项 | 内容 |
|---|---|
| 签核人 / 角色 | **DBA-02**（独立 DBA 签核；非实现者，不代签 Security-01/02 或 QA-01） |
| 作者回避 | 实现者为 **DBA-01**（提交作者 `DBA-01 <dba-01@hope.local>`），本人未参与实现，仅独立复验 |
| 候选 SHA | `f006918f04a3dacc4604dbdca34405b62fad10b3`（分支 `feat/i0-02-db`，提交 `f006918`） |
| 父提交 | `d8932accc10ac3b5cf0ad61fd51f5c7f95b14729`（实测 `git rev-parse f006918^` 一致） |
| 写入边界 | **只读复验**：未修改任何代码、迁移文件或受审库结构；仅在**自建独立临时 PostgreSQL 集群**内执行迁移与验证，测试后全部停库清理。仓库临时 worktree 已移除，主工作区仍在原分支 `trae/agent-fe6bc38f7c5890eb`，未提交、未推送、未合并、未部署 |
| UTC 起止 | 开始 `2026-12-27T05:56:52Z`；真库复测与清理完成 `2026-12-27T06:08:28Z`；回执落盘 `2026-12-27T06:08:44Z` 后 |
| **最终签署结论** | **PASS**（仅限本次用户指定第 1–6 项的 I0-02 候选数据库独立签核范围；**不构成生产发布授权**，生产迁移角色分离等上线前置阻断条件见第 7 节 R1–R3，上线前必须闭环） |

---

## 0. 取码、制品与冻结依据核验（全部一致）

| 核对项 | 实测值 | 结果 |
|---|---|---|
| 取码命令 | `git fetch /home/trae/b2b/patches/i0-02-secfix/i0-02-db-secfix.bundle feat/i0-02-db:feat/i0-02-db` → `feat/i0-02-db` HEAD = `f006918f04a3dacc4604dbdca34405b62fad10b3` | PASS |
| bundle 完整性与哈希 | `git bundle verify` 通过（完整历史，sha1）；文件 SHA256 `6c672a8162f2ef90bcc2901c527902cec87ea22f2fbbca8d9be36335e31d37ae`，与 MANIFEST 记录逐字一致 | PASS |
| MANIFEST.txt SHA256 | `ea9292e2470b07a8803026010ab1f8511d451d93351a5a3205a57fe48bb1a84b`（匹配给定 `ea9292e2…b84b`）；字节数 `1540`（目标 SHA、分支名均一致） | PASS |
| `冻结决议.md` SHA256 | `d19ef95f8f8beb4a48a74c063ac4a433fa0988f1237e8a0d003c0092eb4c9123`（匹配 `d19ef95f…`） | PASS |
| `I0-冻结包.md` SHA256 | `4aec36402193f7f89e39b43628a1cef39555ce04e2950e86e5559980d4f6d53d`（匹配 `4aec3640…`） | PASS |
| `0001_baseline_v1_3.sql` | 字节数 `73549`，SHA256 `320c69cd4f8bc7cd9caff52dc9cb6d7e951187087fd01688adfd2a0e930915a8`（与 MANIFEST 一致，复测后未变） | PASS |
| 基线原件 `B2B-Schema.sql` | SHA256 `63664dd211a0e5881bfb217493132f4ccaf61a89c97be116eb1501a2f8940d3b`（与 B.5 一致）；`ops/ci/check-baseline.sh` 退出码 0（37/37 文件清单与哈希 OK） | PASS |

### H27 环境预检与隔离口径

- `/tmp/hope-h27`：属主 `trae`（uid=1000），权限 `700`，非符号链接；预检前只读检查 `preflight.sh`、`bootstrap.sh`、`pg-test.sh`：与团队 H27 规范一致（仅 Debian 官方签名源下载并解包到沙箱私有目录，不用 sudo、不改系统状态；临时库 peer/trust 本地私有 socket、事务回滚、退出停库）。
- 运行 `bash /tmp/hope-h27/preflight.sh`：退出码 **0**，输出 `H27_PASS`。最小 Rust 离线 `fmt`/`clippy`/`test` 通过（1 个测试），PG 低权限事务回滚与约束检查通过，临时实例停止并清理成功。
- 工具版本：`rustc 1.85.1 (4eb161250 2025-03-15)`、`cargo 1.85.1`、`rustfmt 1.8.0`、`clippy 0.1.85`、`gcc 14.2.0`（`rust-toolchain.toml` 固定 `channel = "1.85.1"`），PostgreSQL `17.12 (Debian 17.12-0+deb13u1)`。
- 依赖获取说明：`/tmp/hope-h27/cargo` 初始无第三方 crates 缓存，`cargo build --offline` 报 `no matching package named serde found`；随后将 `CARGO_HOME` 指向私有目录 `/tmp/dba02-cargo` 执行 `cargo fetch --locked` 与 `cargo build --locked -p mall`（按 `Cargo.lock` 与锁定 checksum 拉取依赖）构建成功（耗时 2m35s）。该联网仅为构建拉取锁定依赖，无外发数据、无探测命令。
- 测试集群隔离：所有测试实例均为本任务自建临时集群，数据目录权限 `0700`，私有 Unix socket 目录，`listen_addresses=''`（`-h ''`）关闭 TCP、`--auth-host=reject`，未读取任何外部连接串或真实数据，全部使用合成数据。测试结束逐一 `pg_ctl -m fast -w stop`，最终 `ps -u trae` 确认**无任何残留 postgres 进程**。

---

## 1. 迁移契约 —— 逐项 PASS

实测证据文件：`i0-02-dba02-evidence/migration_contract_results.json`（该批测试 UTC 窗口 `2026-12-27T06:05:15Z` 至 `2026-12-27T06:05:34Z`）、`lockprobe_holders.log`、`lockprobe_mall.log`；脚本 `run_migration_tests.py` 已随证据归档。

| 子项 | 结果 | 实测证据（命令均针对自建隔离真库与候选 `mall` 二进制） |
|---|---|---|
| 编号连续（`NNNN_<slug>.sql` 4 位、从 0001 起） | **PASS** | `db/migrations/` 唯一编号文件为 `0001_baseline_v1_3.sql`；`git log -- db/migrations` 显示 0001 仅在 `f54c511` 新增，后续（含 `d8932ac`、`f006918`）**零修改、零改名、零删除**。动态拒绝测试（退出码均 1，且 `mall_meta.schema_migrations` 均未创建）：`0001+0003` 报 `gap in migration numbering: expected 0002, found 0003`；`0001_a+0001_b` 报 `duplicate migration number 0001`；仅 `0002_a.sql` 报 `expected 0001, found 0002`；`001_a.sql`（3 位）报 `InvalidFileName` |
| 只追加（不可删/改/重排/乱序） | **PASS** | 应用 `0001_a+0002_b` 后：(1) 在 `0001_a` 追加注释 → 退出码 1，`checksum mismatch for 0001_a: recorded 714c1a95…, on disk 7a54ba2e…`，库零变更；(2) 删除已应用的 `0002_b.sql` → 退出码 1，`applied migration 0002_b is missing on disk; migration history is append-only`；(3) 在版本表插入额外版本 `0003_ghost` → 退出码 1，`applied migration 0003_ghost is missing on disk`（前缀比对拒绝） |
| `mall_meta.schema_migrations` 结构与权限 | **PASS** | 列实测：`version text NOT NULL`、`checksum text NOT NULL`、`applied_at timestamptz NOT NULL DEFAULT clock_timestamp()`、`applied_by text NOT NULL`、`duration_ms bigint NOT NULL`；约束：`schema_migrations_pkey PRIMARY KEY (version)`、`schema_migrations_duration_ms_check CHECK (duration_ms >= 0)`；ACL：`mall_meta` owner=`trae`、ACL `{trae=UC/trae}`（PUBLIC 无任何权限，对应 `REVOKE ALL ON SCHEMA mall_meta FROM PUBLIC`）。置于 `mall_meta` 而非 `mall`，不影响 70 表口径 |
| 版本行内容（版本/校验和/应用时间/执行者） | **PASS** | 实测行：`version="0001_baseline_v1_3"`，`checksum="320c69cd4f8bc7cd9caff52dc9cb6d7e951187087fd01688adfd2a0e930915a8"`（等于文件字节 sha256），`applied_by="trae"`（= `current_user`），`has_ts=true`，`duration_ms=290`（≥0）；非超级用户复测中 `applied_by="migrator_nonroot"`，随执行身份正确变化 |
| 一次性执行 / 幂等 | **PASS** | 空库 `mall migrate` 退出码 0：`applied 0001_baseline_v1_3 (…, 290 ms)` / `applied 1 migration(s)`。第二次执行退出码 0：输出 `mall migrate: up to date at 0001_baseline_v1_3`，不打印 `applied 0001`；剔除 pg_dump 17.12 随机 `\restrict/\unrestrict` 令牌后两次 schema dump **diff 为 0 行**，`applied_at` 与 `duration_ms` 完全不变。`--status` 与 `--dry-run` 在空库均退出码 0（分别输出 `pending …` 与 `would apply 1`），且实测 `mall`/`mall_meta` schema 数为 `0`、版本表不存在（只读零副作用） |
| 失败即停（不执行后续版本、不自动回滚已提交版本） | **PASS** | 目录含 `0001_ok`（建 `t1` 并插 1 行）、`0002_bad`（建 `t2` 后 `SELECT 1/0`）、`0003_after`（建 `t3`）：执行退出码 **1**（`division by zero`）。库内实测：版本表仅 `1` 行且为 `0001_ok`；`t1` 存在且有 1 行（已提交不回滚）；`t2` 不存在；`t3` 不存在（未继续执行 `0003`）。修正未应用的 `0002` 后重跑退出码 0，版本行变为 `0001_ok,0002_bad,0003_after` 共 3 行，`t1` 仍为 1 行（无重复执行） |
| 不可跳号（含乱序/缺口在写入前拒绝） | **PASS** | 见上“编号连续”：`0001` 与 `0003` 并存时在连接库写对象前即退出 1，版本表与业务表均不存在。已有 `mall` schema 但无版本登记的库执行 `mall migrate` 报 `schema mall exists but no migration is registered…`（退出码 1），原有 `mall.preexist` 保留不变 |
| 脚本不得自带事务语句 | **PASS** | `diff -u B2B-Schema.sql 0001_baseline_v1_3.sql`：正文零改动，仅删除原件第 2 行 `BEGIN;` 与末行 `COMMIT;` 并追加 11 行来源说明注释；0001 仅 3 处 `SET LOCAL search_path`（无裸 `SET`、无 `CONCURRENTLY`/`VACUUM`/`CREATE DATABASE`），其中 PL/pgSQL `DO $$ BEGIN…END $$` 不被误判。动态构造脚本分别含 `BEGIN;…COMMIT;`、单独 `COMMIT;`、单独 `ROLLBACK;`、`START TRANSACTION;`：全部退出码 **1**（报 `must not contain transaction statements (found BEGIN/COMMIT/ROLLBACK/START TRANSACTION …)`），且建表与版本表均为零残留 |
| advisory lock 串行（会话级互斥、取不到立即失败） | **PASS** | 固定 key `5566814505306769735`（`0x4D41_4C4C_5F4D_4947`）。外部会话持锁时执行 `mall migrate`：退出码 **1**（报 `could not acquire the session advisory lock … another migration is running`），耗时 **0.027 s**（非排队阻塞），期间 `mall`/`mall_meta` schema 创建数为 **0**。两进程并发跑含 `pg_sleep(3)` 的迁移：P2 退出码 **1**、耗时 **0.021 s** 取锁失败退出；P1 退出码 0（总耗时 3.057 s），`t_conc` 行数 `1000`、版本行 `1`（恰好一次） |
| 专用锁连接与脚本隔离（SEC01-I002-02） | **PASS** | 迁移执行中查 `pg_locks`+`pg_stat_activity`（`lockprobe_holders.log`）：持锁连接 `pid=5321, application_name=mall-migrate-lock, query=SELECT pg_try_advisory_lock(5566814505306769735)`（锁连接不执行迁移脚本、不含 `pg_sleep`），工作连接 `application_name='mall-migrate'` 独立计数 `worker_conns=1`。迁移脚本含 `pg_advisory_unlock_all()` 被静态拒绝（退出码 1，任何进程均未取得/释放锁）。另 `SET TimeZone/DateStyle` 跨版本不泄漏由仓库集成测试 `session_settings_do_not_leak_between_migrations` 实测通过覆盖 |
| 失败不留半应用（含真实 0001 中途失败） | **PASS** | 除上述 `0002_bad` 失败整事务回滚外，在独立集群预建同名角色 `mall_buyer` 使真实 `0001_baseline_v1_3` 在 7 角色创建段（已执行大量 `CREATE TABLE` 之后）失败：退出码 1（`role "mall_buyer" already exists`），实测 `mall` schema 数 `0`、`mall` 下对象数 `0`、版本表行数 `0`、其余 6 个角色均未残留（`0|0|0|0`）。仅空版本表由前置独立事务创建（符合代码 `ensure_version_table` 设计），不存在半应用业务对象 |
| `serve` 启动不自动迁移；SEC01-I002-01/04 附加核验 | **PASS** | 空库上以合法配置运行 `mall serve` 2 秒（进程仍在运行，手动终止）：`mall` 与 `mall_meta` schema 数保持 `0`。`PGHOST=127.0.0.1` 在连接前拒绝：退出码 **2**（`refusing to connect … Unix socket`），未建立连接。符号链接 `.sql` 入口被拒绝：退出码 1（`is a symbolic link`），目标脚本未执行 |

---

## 2. 结构口径 —— PASS

| 核对项 | 实测结果 | 结论 |
|---|---|---|
| `mall` 业务表数 | `70`（`information_schema.tables` 与 `pg_class relkind='r'` 均为 70；第 71 张元数据表在 `mall_meta`） | PASS |
| 字段数 | `571`（`pg_attribute` 与 `information_schema.columns`，排除 dropped） | PASS |
| 7 个 NOLOGIN 角色 | `mall_admin, mall_buyer, mall_callback, mall_command, mall_finance, mall_jobs, mall_supplier` 共 `7` 个，`rolcanlogin=false` | PASS |
| RLS ENABLE 且 FORCE | 70/70 张表同时满足 `relrowsecurity=true AND relforcerowsecurity=true` | PASS |
| 与 `B2B-Dictionary.md` 逐字段比对 | 字典解析出 70 张表、431 个显式列，加字典说明的每表公共省略列 `id (uuid, default gen_random_uuid())` 与 `created_at (timestamptz, default now())`，合计 **571** 个字段逐一比对：列名集合、PG `format_type` 规范化类型（含 `varchar(n)`/`numeric(20,4)` typmod）、可空性、`id`/`created_at` 默认值，**不一致项 = 0**。生成列 `case_decisions.is_final` 实测 `attgenerated='s'`（`(stage='platform')`）。`psql -f` 库与 `mall migrate` 库两份报告逐字节相同（SHA256 均为 `2a3c0554…2a3c`） | PASS |

证据：`dict_compare_psql.json`、`dict_compare_mig.json`、`structured_catalog_compare.json`、脚本 `compare_dict.py`。

### 与 `psql -f B2B-Schema.sql` 建库的目录对比差异

对比对象：
- A：独立集群内 `psql -X -v ON_ERROR_STOP=1 -f docs/baseline/BL-1/B2B-Schema.sql` 建库（退出码 0，末行 `COMMIT`）。
- B：另一独立集群内 `mall migrate` 应用 `0001_baseline_v1_3` 建库（退出码 0）。

结果：
1. `pg_dump --schema-only` 全文 diff（剔除随机 `\restrict/\unrestrict` 行）：原始 diff 共 56 行（`catalog_dump_diff_raw.txt`），**全部**且仅归属于以下 3 处预期元数据增量，无其它任何差异：
   - `CREATE SCHEMA mall_meta` 及其 OWNER；
   - `CREATE TABLE mall_meta.schema_migrations`（5 列 + `duration_ms >= 0` CHECK）及其 OWNER；
   - `ALTER TABLE mall_meta.schema_migrations ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version)`。
2. `mall` 命名空间内 **13 类结构化目录逐项比对，差异数全部为 0**：

| 目录类别 | 两侧行数 | 差异 |
|---|---:|---:|
| 列（名称/序号/类型+typmod/非空/生成列/默认值/排序规则） | 571 | 0 |
| 约束（定义/deferrable/deferred） | 451 | 0 |
| 索引定义（`pg_indexes`） | 201 | 0 |
| 触发器（非内部，`pg_get_triggerdef`/enabled） | 43 | 0 |
| 策略（135 条，命令/角色名数组/qual/with_check/permissive）+ 70 表 RLS 标志 | 135 + 70 | 0（按角色名规范化 OID 后） |
| 表级权限（`role_table_grants`） | 781 | 0 |
| 列级权限（`role_column_grants`） | 4,736 | 0 |
| schema ACL（`mall`） | 1 | 0 |
| 函数 ACL / `prosecdef` / `proconfig` | 20 | 0 |
| `mall_*` 角色属性 / 角色继承关系 | 7 / 纯基线 0（Cluster A 测试期曾额外给自建测试角色 `app_login_low` 授 `mall_buyer`，剔除该测试角色后） | 0 |
| 表属主（`mall` 70 表 owner） | 70（两侧均为 `trae`） | 0 |

注：集群级角色 OID 在两次独立 `initdb` 间自然递增不同（策略角色已按角色名比对消除 OID 噪声）；该 OID 差不属于结构差异。除 `mall_meta` 元数据外，目录差异为空。

---

## 3. 权限口径 —— 权限属性与 SET ROLE 行为 PASS；迁移所有者项结论如下

### 3.1 应用角色属性与属主（PASS）

- 7 个 `mall_*` 角色全部为：`rolsuper=false`、`rolbypassrls=false`、`rolcreaterole=false`、`rolcreatedb=false`、`rolcanlogin=false`、`rolreplication=false`，口令列为 NULL（`NOLOGIN`）。
- 属主检查：7 个应用角色拥有的 `mall` 表数量均为 **0**；70 张 `mall` 表与 `mall` schema 属主为迁移执行者（本次主测为 `trae`，非超级用户复测中为 `migrator_nonroot`）。`mall` schema ACL 对 7 个角色仅 `USAGE`（无 `CREATE`），PUBLIC 无任何权限。
- 角色继承：未做任何授权的原生基线库中，`mall_*` 角色之间**无任何 `pg_auth_members` 继承关系**（无应用角色继承 `mall_command` 等）；全库仅默认的 `pg_monitor` 系列系统成员关系。
- 扩展清单：`pg_extension` 仅 `plpgsql-1.0`（PostgreSQL 默认内置），无新增扩展（与冻结包 C.2“扩展清单为空”一致）。

### 3.2 低权限登录角色 `SET ROLE` 实测（PASS）

自建低权限登录角色 `app_login_low`（`LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOREPLICATION`）并仅 `GRANT mall_buyer TO app_login_low`，以该角色连接实测（完整 SQLSTATE 见 `set_role_matrix.log`）：

| 操作 | 实测结果 |
|---|---|
| 未切角色直接 `CREATE TABLE public.low_direct_pub(id int)` | 拒绝：`ERROR: 42501: permission denied for schema public` |
| `SET ROLE mall_admin`（未被授予的角色） | 拒绝：`ERROR: 42501: permission denied to set role "mall_admin"` |
| `SET ROLE mall_buyer`（已授予） | 成功：`current_user=mall_buyer`，`session_user=app_login_low` |
| `SET ROLE` 后 `CREATE TABLE mall.low_setrole_mall(...)` / `CREATE TABLE public.low_setrole_pub(...)` | 均拒绝：`42501 permission denied for schema mall` / `schema public` |
| `SET ROLE` 后未设 `app.buyer_id` 直接 `INSERT mall.addresses` | 拒绝：`42501 new row violates row-level security policy for table "addresses"` |
| 事务内设 `app.buyer_id` 为自有 buyer 后 `INSERT mall.addresses` 本人行 | `INSERT 0 1` 成功，事务内可见本人行 `1` 行 |
| 同一事务内改为他人 `buyer_id` 插入 | 拒绝：`ERROR: new row violates row-level security policy for table "addresses"` |
| `ROLLBACK`（及回滚后核对） | `post_rollback_addr_rows=0`，测试前置数据也一并回滚为 `0`，无残留 |
| `RESET ROLE` | `current_user` 恢复为 `app_login_low` |

补充：在超级用户会话中 `SET LOCAL ROLE mall_buyer/mall_supplier/mall_admin/mall_callback/mall_jobs/mall_finance` 运行官方 `B2B-Verify.sql` 内置的正反向权限断言（含 `pg_temp.denied(...,'42501')`）全部通过。

### 3.3 迁移所有者为集群超级用户的评估（不构成本次 I0-02 签核阻断，但列为生产上线阻断前置）

- **实测事实**：本次主测 `mall migrate` 以集群超级用户 `trae` 连接执行，因此 `applied_by='trae'`，`mall` schema、70 张 `mall` 表及 `mall_meta` 均属主为 `trae`（`rolsuper=true`）。仓库自带集成测试 `app/mall/tests/migrate.rs` 亦以当前 OS 用户（沙箱内超级用户）执行。
- **补充实证（证明代码本身不依赖超级用户）**：在另一全新隔离集群创建非超级用户 `migrator_nonroot`（`LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS NOCREATEDB`）并以之为库属主，设置 `PGUSER=migrator_nonroot` 执行同一 `mall migrate`：**退出码 0**，`applied 1 migration(s)`；实测 `mall` schema owner=`migrator_nonroot`（`super=false`）、70/70 张 `mall` 表 owner 均为 `migrator_nonroot`、`mall_tables_not_owned_by_migrator=0`、`applied_by=migrator_nonroot`（`nonroot_migrate.log`）。
- **是否阻断的判断**：**对本次候选代码/迁移的隔离库签核（用户第 3 条口径）不判阻断**。理由：(1) `I0-冻结包.md` B.7 与 D-12 明确“迁移所有者角色的具体账号命名属部署环境配置，不入仓”，代码与迁移不要求超级用户且已验证非超级用户路径成立；(2) 7 个应用角色全部 `NOLOGIN`、非属主、无 `BYPASSRLS`，数据库内不存在用超级用户跑应用请求的配置；(3) 本次仅为一次性隔离测试集群。
- **风险与上线前置条件（生产发布前必须闭环，未闭环前禁止据此签发生产放行）**：
  1. 若生产也以集群超级用户跑迁移：迁移进程及其加载的任意 SQL 脚本拥有超级用户全权限（如文件读写/`COPY PROGRAM`/改任意角色），爆炸半径显著大于最小权限模型；且 70 张表和 `mall` schema 归超级用户所有，后续审计与权限收敛困难。
  2. **属主一致性/后续迁移可执行性风险**：若生产首装用超级用户 `trae` 建表，之后再切换为独立的非超级用户迁移角色，后续版本执行 `ALTER TABLE`/`DROP` 等 DDL 会因不属对象所有者和非超级用户而失败（同时 `mall_meta.schema_migrations` 的写入权限也需保证）。生产必须在**首次迁移前**确定唯一的非超级用户迁移所有者角色（`CREATEROLE`、非 `BYPASSRLS`、独立口令/受控密钥服务），由其建 schema、表与版本表；存量已建对象切换角色时必须显式完成属主移交。
  3. 应用登录身份（运行时池连接账号）必须在生产配置为与迁移所有者不同的低权限登录角色（仅 `GRANT` 对应 `mall_*` 角色成员），保持“迁移身份与请求身份分离”。

---

## 4. 版本口径 —— PASS

- 实测 SQL：`SELECT current_setting('server_version'), current_setting('server_version_num'), current_setting('listen_addresses');`
- 实测输出：`17.12 (Debian 17.12-0+deb13u1)`、`server_version_num = 170012`、`listen_addresses = ""`（空，TCP 关闭）。
- 主版本 **17**、初始小版本 **17.12** 与 `冻结决议.md` **D-06** 完全一致。
- `mall migrate` 代码内置 `REQUIRED_SERVER_MAJOR = 17` 并在建连探针阶段校验 `server_version_num / 10000 == 17`。沙箱仅有 PG 17.12，非 17 主版本拒绝分支本次仅做代码级核验（未实测非 17 服务端拒绝），已列入未验证项。

---

## 5. Verify 脚本 —— PASS（直接经 psql 实测）

脚本：`docs/baseline/BL-1/B2B-Verify.sql`，SHA256 `37cb0e4e260991d83a5a970f9ef91bde6a89309e31bcc7df86610b8887e48219`。

| 场景 | 退出码 | 实测证据 |
|---|---:|---|
| 正向：在 `psql -f B2B-Schema.sql` 建好的隔离空业务库执行 `psql -X -v ON_ERROR_STOP=1 -f B2B-Verify.sql` | **0** | 日志末尾为 `RESET`、`ROLLBACK`（`verify_positive.log`）；执行前后 `users`/`orders`/`audit` 计数均为 `0|0|0`；前后 `pg_dump --schema-only` 逐行 diff **0 行**（无对象或数据残留） |
| 正向：在 `mall migrate` 建好的隔离空业务库执行同一脚本 | **0** | `verify_on_migrated.log` 末尾 `ROLLBACK`；通过 XML 聚合逐表统计全部 **70 张表**，非空表数 `nonempty_mall_tables_after_verify=0`；执行前后 schema dump diff **0 行**（`verify_on_mig_schema_diff.txt` 为空文件） |
| 反向：在未建 schema 的全新空库 `db_empty_verify` 执行同一脚本 | **3（非零，失败）** | `ON_ERROR_STOP=1` 下于脚本 L75 立即报错：`ERROR: relation "users" does not exist`（`verify_negative.log`），证明脚本会真实校验业务结构与写入断言，**非空转** |

说明：本 SHA 的 `mall verify` 子命令仍是桩（`app/mall/src/verify.rs` 返回 `not implemented`，退出码 2）。`docs/PROGRESS.md`“I0-02 备注”与提交 `f006918` message 均明确写明 **归属调整为 I0-04**，不在 I0-02 范围；用户本次第 5 条指定的是执行 `B2B-Verify.sql` 脚本本体，已按脚本本体实测通过。此差异同时登记于风险 R3。

---

## 6. 性能与执行计划（基线观测，未做压测） —— PASS

在隔离集群 A 的 `db_psql` 库中，以**单事务**插入合成数据（100,000 行 `orders`、200,000 行 `order_lines`、10,000 行 `products`，含合法外键/触发器约束前置数据），执行 `ANALYZE` 与 `EXPLAIN (ANALYZE, BUFFERS)`，随后 **`ROLLBACK`**（回滚后三表行数实测 `0|0|0`，零持久副作用）。完整计划见 `explain_baseline.log`。

| 表 | 典型查询条件 | 计划节点与索引 | 有无全表扫描 | 执行耗时（单次观测） |
|---|---|---|---|---|
| `orders`（10 万行） | `WHERE buyer_id = $b AND created_at >= now() - interval '7 days' ORDER BY created_at DESC LIMIT 20` | `Index Scan using buyer_history on orders`（`Index Cond: buyer_id = … AND created_at >= …`） | **无 Seq Scan**（仅 20 个 index buffers） | Planning `0.139 ms`，Execution `0.105 ms`（实际返回 20 行） |
| `order_lines`（20 万行） | `WHERE order_id = $o` | `Index Scan using order_lines_order_id_sku_id_qty_key on order_lines`（`Index Cond: order_id = …`） | **无 Seq Scan**（Index Scan 节点） | Planning `0.037 ms`，Execution `0.114 ms`（返回 2 行） |
| `products`（1 万行） | `WHERE category_id = $c AND state = 'live' ORDER BY created_at DESC, id DESC LIMIT 20` | `Limit` → `Index Scan using catalog_live on products`（部分索引 `WHERE state='live'`，`Index Cond: category_id = …`） | **无 Seq Scan** | Planning `0.055 ms`，Execution `0.067 ms`（返回 20 行） |

补充观测（非压测结论）：
- 在同一连接 `SET LOCAL ROLE mall_buyer` 并设置 `app.buyer_id` 后再次 EXPLAIN：`orders` 仍走 `buyer_history` 索引扫描（未退化为全表扫）；但其策略子查询在 50 行的 `buyers` 表上出现 `Seq Scan on buyers`（`Rows Removed by Filter: 50`），且因 RLS 的 `mine` 策略同时要求 `user_id = current_setting('app.user_id')`，只设 `app.buyer_id` 未设 `app.user_id` 时返回 `0` 行。提示后续应用连接必须按契约同时正确设置事务级 `app.user_id` 与 `app.buyer_id`（这是基线策略设计行为，非本次迁移偏差）。
- 索引观察（仅登记，未改库）：`order_lines` 上同时存在唯一索引 `order_lines_order_id_sku_id_key(order_id, sku_id)` 与 `order_lines_order_id_sku_id_qty_key(order_id, sku_id, qty)`，前缀重叠；两者均为基线 `B2B-Schema.sql` 原有定义（目录对比一致，非 I0-02 引入），建议后续由 DBA-01 在基线变更流程中评估是否保留双索引。

---

## 7. 已知风险、未验证项与非阻断说明

| 编号 | 风险 / 未验证项 | 对本次 I0-02 签核的影响 | 解除条件 / 责任建议 |
|---|---|---|---|
| **R1** | **生产迁移角色分离尚未落地**：本次主测迁移身份为集群超级用户 `trae`（`applied_by=trae`，表属主为 `trae`），部署用的独立非超级用户迁移账号及凭据供给未实现（B.7 允许账号命名走部署配置） | 不阻断本次隔离库代码/迁移签核；**但构成生产发布阻断前置条件** | 上线前由运维/DBA 配置唯一非超级用户 `CREATEROLE`（无 `BYPASSRLS`）迁移角色、独立密钥（受控密钥服务），首装即由该角色持有 `mall`/`mall_meta` 属主；若已用超级用户建库须先完成属主移交与权限验证。生产发布前须另出证据复核 |
| **R2** | **`tls-none` + 仅 Unix socket**：`mall` 的 sqlx 关闭 TLS（SEC01-I002-01 修复），`PGHOST` 非绝对路径直接退出码 2 | 安全加固本身已实测有效；但对部署拓扑有硬约束 | 在开启并验证 SQLx TLS feature 之前，迁移器只能在数据库本机通过私有 Unix socket 执行（生产若计划远程运维通道跑迁移，须先改 TLS 并重新走安全签核）。凭据不得写入命令行或日志 |
| **R3** | **`mall verify` 子命令仍为桩（退出码 2）**：`verify.rs` 未实现，B.3 中 `mall verify` 命令契约未在本 SHA 交付；DBA-01 在 `PROGRESS.md`/提交说明中单方注明归属调整至 I0-04 | 用户第 5 条指定的 `B2B-Verify.sql` 本体已 PASS，故不阻断本次第 5 项；但 B.3 完整命令契约未闭环 | 请 Hope/PM 确认 `mall verify` 归属 I0-04 的正式登记；I0-04 实现后需独立 QA 与安全岗对 `mall verify` 子命令补验，发布流程在此之前只能以 psql + 目录比对脚本替代 |
| **R4** | **B.3 前置检查③（存在应用写入连接时默认拒绝迁移）未在代码中实现**：`migrate.rs` 仅检查 `mall` schema 与已登记版本一致性（`UnregisteredSchema`），未查 `pg_stat_activity` 中的活跃应用写连接；此外 B.1 的 `CONCURRENTLY`/`VACUUM`/`CREATE DATABASE` 与裸会话 `SET` 未做静态拦截（当前 0001 实测无这些语句） | 用户第 1 条列出的子项均已 PASS，故不判本次 FAIL；存量升级存在并发写入风险 | 后续版本迁移实施或 I0-04 补齐检查；在此之前，任何存量升级必须通过运维手册强制“停写窗口 + 排空任务 + 备份核验”执行。DBA-01 可在后续迁移版本补充静态规则 |
| **R5** | **无覆盖率工具**：`cargo-llvm-cov`、`llvm-cov`、`llvm-profdata`、`grcov`、`tarpaulin` 均不存在，覆盖率百分比未测量 | 与 `冻结决议.md` §2.3（F-13 登记）一致，不编造覆盖率数字 | 如需满足团队 ≥80% 覆盖率门禁，须在具备工具的环境测量后另行出具报告 |
| **R6** | **未覆盖的验证范围（本次任务未要求或环境限制）**：①非 PG17 服务端拒绝路径仅代码审查未实测；②C.3 #2 旧版本升级链 `1.1→1.2→1.3`（含带样本库、`payout_items_order_id_adjustment_key_key` 预检、`migration_review` 清零）未执行（冻结包 B.4 注明包内无原始 V1.2 全量快照）；③C.3 #4–#7 并发压测/锁预算/压测 QPS 基线/备份恢复未做（用户明确只做基线观测、不压测） | 不在本次第 1–6 项验收范围内 | 按 I0 后续里程碑（升级演练、C.3 压测与恢复演练）单独立项并在真实隔离集群执行 |
| **R7** | **集群级角色同名限制**：0001 无 `IF NOT EXISTS` 地 `CREATE ROLE` 7 个集群级角色，同一集群第二个库跑 0001 必失败（中途失败已实测回滚干净） | 符合冻结包 B.4 已识别约束，非缺陷 | 每环境独立集群、每次 CI 迁移测试独立临时集群（已在隔离测试中遵守） |
| **R8** | **构建依赖未预置离线缓存**：沙箱初始 cargo cache 无第三方依赖，`cargo build --offline` 不可用；本次以 `Cargo.lock --locked` 在线拉取后完成构建与测试 | 不影响测试真实性（lock 校验保证版本与哈希固定）；离线可重现性受限于缓存预热 | 后续 CI 镜像应预热锁定依赖缓存或 vendor 目录；本环境已留存缓存于 `/tmp/dba02-cargo`（临时沙箱路径） |

---

## 8. 仓库测试与质量复核摘要（在候选 SHA 上实跑）

| 命令（在 `/tmp/i0-02-review` 候选 worktree 中） | 退出码 | 结果 |
|---|---:|---|
| `bash ops/ci/check-baseline.sh` | 0 | 37/37 文件哈希与清单 OK，`B2B-BL1.sha256` 30/30 OK |
| `cargo test --locked -p mall` | 0 | **54 passed / 0 failed**：单元 32、`migrate` 集成 13（均自建临时集群真库执行，13.62s）、骨架集成 9（`cargo_test_mall.log`） |
| `cargo test --workspace --locked` | 0 | **57 passed / 0 failed**（32+13+9+1+1+1；doc-test 0 项，`cargo_test_workspace.log`） |

测试后候选源码 `git status --porcelain` 为空、`git diff --exit-code` 为 0，`0001_baseline_v1_3.sql` SHA256 仍为 `320c69cd…915a8`。临时 worktree `/tmp/i0-02-review` 已通过 `git worktree remove --force` 移除（仅清理构建产物 `target/`，无源文件改动），主仓库仍在原本地分支 `trae/agent-fe6bc38f7c5890eb`，非 detached HEAD。本地保留只读拉取分支引用 `feat/i0-02-db` 指向 `f006918` 供追溯。

---

## 9. 签署

- **DBA-02 签署结论：PASS**。
- **PASS 覆盖条目**：用户指定第 **1**（迁移契约）、**2**（结构口径）、**3**（权限口径中角色属性与 `SET ROLE` 实测通过；迁移超级用户身份按 3.3 评估不阻断本次候选库签核）、**4**（PG 主版本 17 / 17.12 / `170012`）、**5**（`B2B-Verify.sql` 正反向与零残留）、**6**（三表典型查询走索引、无全表扫描基线观测）项。
- **明确不在本次 PASS 放行范围内的事项**：任何生产/预发环境发布或切流授权；生产迁移角色分离（R1，生产放行前必须闭环并另出证据）；`mall verify` 子命令（R3，归属 I0-04 待 PM/Hope 正式确认）；旧版本升级路径（R6-②）；覆盖率数值（R5）。本次签核不替代 Security-01、Security-02 与 QA-01 对同一候选 SHA 的独立签核回执。

**签核人**：DBA-02（独立复核，作者 DBA-01 已回避）
**证据目录**：`i0-02-dba02-evidence/`（逐文件 SHA256 见 `i0-02-dba02-evidence/SHA256SUMS`）
