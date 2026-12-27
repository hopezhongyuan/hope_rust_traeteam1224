# I0-02 应用安全与权限审查回执（Security-01）

## 0. 签署结论

**Security-01 签核意见：BLOCKED**

- 阻断原因：存在 **1 个未关闭的高危问题**（`SEC01-I002-01`：`tls-none` 构建下迁移器未限制为私有 Unix socket，实测可通过 TCP 无 TLS 执行迁移并明文传输 SQL/结果数据，且在 `pg_hba` 为 `password` 认证时明文口令字节过网）。按《Hope-Security-v1.0》放行判定，严重或高危未关闭一律 BLOCKED。另有 **2 个中危、1 个低危**问题需一并修复并在新候选 SHA 上复验。
- 本签核**仅代表 Security-01 本人负责的应用安全与权限审查项结论**，不构成合并、发布、部署或推送授权，不代签 Security-02、独立 QA（QA-01）或独立 DBA（DBA-02）。
- 修复后必须基于新的不可变候选 SHA 重新取得独立签核；复验范围至少覆盖变更文件与关联路径（连接参数校验、会话锁互斥、迁移间会话 GUC 重置、迁移文件读取及既有迁移回归）。

## 1. 任务、身份与基线信息

| 项 | 值 |
|---|---|
| 任务编号 | I0-02 应用安全与权限审查（Security-01） |
| 分支 | `feat/i0-02-db` |
| 候选 SHA | `d8932accc10ac3b5cf0ad61fd51f5c7f95b14729`（`git rev-parse feat/i0-02-db` 实测相等） |
| 基线提交（差异比较） | `f54c511a5b7560f63fe0bd1d115992abf95ccd1d` |
| 实现作者 | DBA-01 |
| 审查人 / 回避声明 | Security-01；未参与 I0-02 实现与修复，本审查未修改候选源码、未修改外部数据库 |
| 源码审阅位置 | 隔离本地克隆 `/tmp/i002-review-src`，本地分支 `review/i0-02-security01` 固定于候选 SHA（候选工作树 `git status --short` 为空；原工作区未被切换分支） |
| 审查 UTC 起止 | 起：`2026-12-27T05:12:24Z`；实测与报告签署止：`2026-12-27T05:30:31Z`（含工具链预检、依赖拉取编译与隔离真库测试） |
| 数据库权限/迁移补充签核 | 按规范须另由未参与实现的 DBA-02 签核；本回执不替代 DBA 签核 |

### 1.1 制品与冻结依据核验

| 核验对象 | 命令 / 方法 | 实际结果 | 结论 |
|---|---|---|---|
| MANIFEST | `sha256sum /home/trae/b2b/patches/i0-02-sqlx/MANIFEST.txt` | `e0d052263b284a3b5e10d85efb878671ca6b1566f64ad6fa59f8aa7b54ee63da`，与指定值完全一致 | 通过 |
| 冻结决议 | `sha256sum /home/trae/b2b/freeze/冻结决议.md` | `d19ef95f8f8beb4a48a74c063ac4a433fa0988f1237e8a0d003c0092eb4c9123`（前缀 `d19ef95f` 匹配） | 通过 |
| I0 冻结包 | `sha256sum /home/trae/b2b/freeze/I0-冻结包.md` | `4aec36402193f7f89e39b43628a1cef39555ce04e2950e86e5559980d4f6d53d`（前缀 `4aec3640` 匹配） | 通过 |
| bundle | `sha256sum`；`git bundle verify`；`git fetch /home/trae/b2b/patches/i0-02-sqlx/i0-02-db-sqlx.bundle feat/i0-02-db:feat/i0-02-db` | SHA256 `9401be37bded28c2a4f716973fc59272ac1341cb6ad8316b06528a2b44572447`（与 MANIFEST 一致）；`bundle verify` 退出码 0；fetch 退出码 0；HEAD=`d8932ac...` | 通过 |
| 补丁文件（提示项） | `sha256sum` / `stat` 目录内实际 `.patch` | 实际文件名是 `0001-refactor-i0-02-replace-hand-written-pg-client-with-s.patch`（MANIFEST 写为 `...-sqlx-and-s.patch`，**文件名不一致**）；实际文件 85905 字节、SHA256 `e4030887f706024ca3c961d41f9cd29f0231e187f97e62fbbc5e172c33da2414`，字节数与摘要均与 MANIFEST 相符 | 内容通过；清单文件名小瑕疵（提示） |
| `0001_baseline_v1_3.sql` | `sha256sum`、Python 逐字节比对 `B2B-Schema.sql` 去掉第 2 行 `BEGIN;` 与末行 `COMMIT;` | 73549 字节，SHA256 `320c69cd4f8bc7cd9caff52dc9cb6d7e951187087fd01688adfd2a0e930915a8`；正文逐字节包含原件去除首尾事务行后的全部字节（原件 CRLF 保持） | 通过 |

## 2. 环境、预检与测试隔离说明

- OS/工具链：Linux（用户 `trae`，uid=1000，非 root）；`rustc 1.85.1` / `cargo 1.85.1`；`cargo fmt`、`clippy` 可用；PostgreSQL `pg_ctl`/`psql` `17.12 (Debian 17.12-0+deb13u1)`。
- 沙箱信任核验：`/tmp/hope-h27` 属当前用户、权限 `700`、非符号链接；`preflight.sh`/`bootstrap.sh`/`pg-test.sh` 脚本内容与 H27 团队口径一致（仅 Debian 官方签名源下载开发工具到私有目录，无 sudo，不改系统状态）。首次执行前 `env.sh` 尚未生成，由 `preflight.sh` 生成并加载。
- 预检命令：`bash /tmp/hope-h27/preflight.sh`；退出码 **0**，末尾输出 **`H27_PASS`**；离线 smoke crate `fmt`/`clippy`/`cargo test` 通过（1 个测试，`1 passed; 0 failed`），隔离 PG 临时集群 `listen_addresses` 为空、低权限角色事务回滚与约束验证通过、`pg_ctl` 停库成功。
- 隔离测试环境：
  - 本次安全实测全部在 `/tmp/sec01-<tag>-XXXXXX`（权限 `0700`）下临时初始化的独立 PostgreSQL 17.12 集群进行；私有 Unix socket 目录、`listen_addresses='127.0.0.1'`（TCP 测试所需）、自定义随机空闲端口；`--auth-local=scram-sha-256 --auth-host=scram-sha-256`，所有口令均为本次合成测试口令且已从交付证据日志中脱敏。
  - 迁移身份单独建立 `mall_migrator LOGIN CREATEROLE NOSUPERUSER NOCREATEDB NOBYPASSRLS`（非超级用户、非 BYPASSRLS，对齐 D-12）；应用低权限登录主体 `sec01_buyer_login`（仅授 `mall_buyer`）、`sec01_sup_login`（仅授 `mall_supplier`）。
  - 数据全部为合成两租户（A/B）夹具；测试结束所有临时集群均执行 `pg_ctl -m fast -w stop` 退出码 0 并删除数据目录；未读取外部连接串、未接触生产、未做任何 curl/DNS/ping 网络探测。
  - 依赖说明：沙箱初始无 crates registry 缓存，`cargo test --offline` 报 `no matching package named serde`（rc 101）。随后执行 `cargo fetch --locked` 仅通过 Cargo 包管理器拉取 `Cargo.lock` 锁定的公开 crates（未做任何外网探测、未上传代码、未触发远程 CI），后续编译测试均加 `--offline --locked`。
  - 原始驱动脚本与脱敏日志已存于工作区 `i0-02-security-01-evidence/`（附 `SHA256SUMS.txt`）。最终完整驱动执行结果：**48/48 预期断言满足，`FAILED_EXPECTATIONS=[]`，驱动退出码 0**。

## 3. 仓库既有检查实跑结果

| 命令（均在 `/tmp/i002-review-src` 候选 checkout 上） | 退出码 | 结果 |
|---|---:|---|
| `cargo fmt --all -- --check` | 0 | 格式检查通过 |
| `cargo clippy --offline --locked --workspace --all-targets -- -D warnings` | 0 | 无 warning，通过 |
| `cargo test --offline --locked --workspace`（默认并行） | 0 | **49 passed / 0 failed**（单测 29 + `tests/migrate.rs` 8 + `tests/skeleton.rs` 9 + 3 个 crate 单测各 1）；其中 `tests/migrate.rs` 8 项真库测试全部自建临时 PG 执行，未跳过 |
| `cargo test --offline --locked --workspace -- --test-threads=1`（串行复跑） | 0 | 同样 **49 passed / 0 failed**（与上一轮是同一组 49 个测试复跑，非累加 98 个） |
| `bash ops/ci/check-baseline.sh` | 0 | 37/37 基线文件 SHA256 与清单核验通过 |

## 4. 五大审查重点逐项结论与实测证据

> 除特别标注外，`psql` 均以 `psql -X -q -A -t -v ON_ERROR_STOP=1 -h <私有socket目录> -p <随机端口> -U <角色> -d <库> -f -` 从 stdin 执行 SQL；`psql -f -` 在 `ON_ERROR_STOP` 下 SQL 报错退出码为 **3**，连接失败为 **2**，成功为 **0**；`mall` 运行期失败退出码为 **1**。完整命令、SQL、stdout/stderr 与耗时见证据日志 `security-01-live-tests.redacted.log`。

### 4.1 角色与权限 —— PASS（限基线角色/RLS 本身；迁移器连接层缺陷见 4.4）

1. **七个 NOLOGIN 角色及属性**
   - SQL：
     ```sql
     SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb
       FROM pg_roles
      WHERE rolname IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command');
     ```
   - 实际（退出码 0）：7 个角色全部 `login=false|super=false|bypass=false|createrole=false|createdb=false`；汇总 `mall_role_summary|7|bad=0`。
   - 属主检查（非超级用户 `mall_migrator` 执行 `mall migrate` 后查询）：
     - `non_migrator_owned_tables = 0`（70 张表归迁移所有者 `mall_migrator`，符合 D-12）。
     - `tables_owned_by_app_roles = 0`（7 个应用/功能角色均非属主）。
     - 7 个 `mall_*` 角色之间互相无成员继承：`role_memberships_between_7 = 0`（尤其 `mall_command` 未被买家/供应商角色继承）。
     - 补充观察：PG 17 中非超级用户 `CREATEROLE` 角色创建新角色时，`pg_auth_members` 自动给创建者 `mall_migrator` 记录 `admin=true, inherit=false, set=false`（即管理员可授予、默认不可继承、不可直接 `SET ROLE`），不是 7 角色之间的继承。
2. **以低权限角色实测连接与 RLS 上下文（池大小 1 语义：同一 psql 会话串行轮换 A / 匿名 / B）**
   - 连接身份：`sec01_buyer_login`（SCRAM 口令认证连接成功，登录角色自身非属主、`NOSUPERUSER/NOCREATEROLE/NOBYPASSRLS/NOCREATEDB`），脚本内用 `SET LOCAL ROLE mall_buyer` + 事务级 `set_config('app.user_id'/'app.buyer_id', ..., true)`。
   - SQL 片段与实测输出（退出码 0）：
     ```text
     SET ROLE mall_buyer; 无上下文 SELECT count(*) FROM mall.orders  -> rot|no_context_orders|0
     仅设 app.buyer_id、不设 app.user_id（上下文不完整）                -> rot|ctx_missing_user_id|0
     事务内设 A 的 user_id + buyer_id                                   -> rot|buyerA_sees|SEC01-ORD-A|crossB_rows=0
     COMMIT 后                                                          -> role=sec01_buyer_login，app.buyer_id 与 app.user_id 均为空
     下一事务设 B 上下文                                                -> rot|buyerB_sees|SEC01-ORD-B
     COMMIT 后 SET ROLE mall_buyer（无上下文匿名）                        -> rot|anon_after_commit_orders|0
     ```
   - `ROLLBACK` 路径同样实测：事务内可见 1 行（`rollback_before|1`），`ROLLBACK` 后角色恢复 `sec01_buyer_login`、`app.buyer_id` 清空，再以 `mall_buyer` 查询为 `0`（退出码 0）。
3. **跨商户越权读/写及副作用核验**
   - `mall_buyer` 跨租户写 `orders`：
     ```sql
     SET ROLE mall_buyer;
     UPDATE mall.orders SET goods=999 WHERE order_no='SEC01-ORD-B';
     ```
     退出码 **3**，stderr：`ERROR: permission denied for table orders`。`INSERT INTO mall.orders(...)` 同样退出码 3、`permission denied`。
   - `mall_supplier` 在 `stores` 与 `orders` 上：
     - 无上下文 `SELECT count(*) FROM mall.stores` → `0`。
     - 设置商户 A 上下文 → `stores` 仅见 `Store A`，`orders` 仅见 `SEC01-ORD-A`（退出码 0）。
     - 同事务越权执行 `UPDATE mall.stores SET title='CROSS_TENANT_HACK' WHERE merchant_id=<B_id>`：RLS 过滤使语句无受影响行；随后超级用户复查（退出码 0）输出 `store-a=Store A,store-b=Store B`，证明 B 店标题未被改动、无副作用。`orders` 复查为 `SEC01-ORD-A=100000,SEC01-ORD-B=200000`，越权写未生效。
     - 越权改归属列 `UPDATE mall.stores SET merchant_id=<B_id> WHERE slug='store-a'`：退出码 **3**，`permission denied for table stores`（仅有 `title,profile` 列级 UPDATE 授权）。
     - 伪造会话变量测试：用户 A 上下文把 `app.merchant_id` 设为商户 B，`members` 与 `stores` 查询结果均为 **0**（退出码 0；因 `self_member` 同时约束 `user_id` 与 `merchant_id`）。
   - 信任边界说明：`mall_command` 的 `coordinated` 策略确为 `USING(true) WITH CHECK(true)`，实测 `SET ROLE mall_command` 可读两租户全部 2 张合成订单和 2 行 `users`；这是 BL-1 `B2B-Database.md` §12（L243–L255）明文规定的可信事务协调角色跨租户范围，前提是后端绝不把 `mall_command` 授给终端会话。实测买家/供应商角色与其无成员关系。

### 4.2 RLS 覆盖（70 表与 orders / stores / users） —— PASS

- 全量目录实测（退出码 0）：
  ```sql
  -- 业务表数 / 字段数 / relrowsecurity / relforcerowsecurity
  SELECT ... FROM pg_class c JOIN pg_namespace n ...;
  ```
  结果：`tables=70 | cols=571 | enable=70 | force=70`；`zero_policy_tables=0`；`public_policy_count=0`（无策略授给 `public` 或空角色导致全放行）；`policy_total=135`。
- **仅有 `coordinated` 策略的表**共 20 张（含 `users`）：`attempts,audit,commissions,companies,freight,idempotency,offers,order_events,reservations,return_checks,roles,sessions,snapshots,stock,stock_moves,tiers,tokens,user_roles,users`。对这 20 张表，`mall_buyer/mall_supplier/mall_admin/mall_finance/mall_jobs/mall_callback` 的非命令角色表级授权计数为 **0**，不存在“只有全放行策略却开放给终端角色”或“开放权限但策略全拒”的非预期组合；`users` 只有 `mall_command` 策略属于保护口令哈希等账户字段的预期收紧设计。
- 三张典型表实测：
  - `orders`：策略有 `coordinated`（仅 `mall_command`）、`mall_finance`、`mall_jobs`（各自跨租户职能范围）及 `mall_buyer` 的 `mine`、`mall_supplier` 的 `store_read`。实测无上下文默认拒绝为 0、上下文内仅见本租户、跨租户目标行读取为 0、写入被 ACL 拒绝（见 4.1）。
  - `stores`：策略 `coordinated`、`mall_admin`、`own_store`（`USING` 与 `WITH CHECK` 均为 `merchant_id IN (SELECT merchant_id FROM members)`）。实测无上下文为 0、A 只见 Store A、跨店 UPDATE 不影响 B、改归属列被拒。
  - `users`：直接以 `mall_buyer` 查询 `SELECT count(*) FROM mall.users` → 退出码 **3**，`permission denied for table users`（表 ACL 直接拒绝）。为单独证明 RLS 策略层也在兜底，在显式事务中临时 `GRANT SELECT ON mall.users TO mall_buyer` 后 `SET LOCAL ROLE mall_buyer` 查询：
    - 结果：`users|rls_without_matching_policy_rows=0`（无匹配 `mall_buyer` 的策略，RLS 默认全拒）；
    - `ROLLBACK` 后 `has_table_privilege('mall_buyer','mall.users','SELECT') = false`，临时授权无残留（退出码 0）。
- 策略命令范围观察（非本候选新增缺陷）：基线 SQL 的 `mine`、`own_store` 等策略未写 `FOR SELECT`，在 `pg_policies.cmd` 中显示 `ALL`；但对应角色表/列写权限由 ACL 收紧，本次越权 INSERT/UPDATE 实测均被拒或 0 行。该 SQL 与冻结原件逐字节一致，未将其判为候选越权缺陷。

### 4.3 迁移器安全 —— 部分不通过（参数绑定/错误与日志脱敏通过；锁绕过中危、符号链接低危）

1. **SQL 绑定参数（通过）**
   - 代码核对与运行验证：`INSERT INTO mall_meta.schema_migrations (...)` 使用 `sqlx::query(...).bind(version).bind(checksum).bind(duration_ms)`（`app/mall/src/migrate.rs:42,447-460`）；`applied_by` 取数据库 `current_user`；advisory lock SQL 仅拼接编译期 `i64` 常量 `0x4D41_4C4C_5F4D_4947`（值 `5566814505306769735`），无外部字符串拼接。所有读取/探测 SQL 均为静态文本。
   - 迁移脚本本身以 `sqlx::raw_sql(&migration.sql)` simple-query 方式在事务内整体执行（`migrate.rs:418-421`）。PG 多语句 DDL 脚本无法整体绑定参数，这是契约明确设计；迁移目录/文件名不是拼入 SQL，而是经校验后读取文件内容。
2. **迁移文件路径与目录穿越（部分通过）**
   - 文件名解析拒绝 `..`、斜杠、大写、非 4 位编号：实测目录中放入 `0003_.._Bad-Slug.sql` 后运行 `mall migrate`，退出码 **1**，stderr `invalid migration file name ...`，且在连接数据库前失败（`load_migrations` 先于 `connect`）。编号跳号、重号、非空未登记 schema、checksum 篡改均由既有集成测试真库验证拒绝。
   - **失败（低危 `SEC01-I002-04`）**：`load_migrations` 用 `fs::read(&path)` 跟随 `.sql` 符号链接，未检查 `file_type().is_symlink()`。实测目录内 `0002_outside.sql -> /tmp/.../outside_payload.sql`（指向目录外文件），`mall migrate` 退出码 **0**，查询确认目录外 SQL 被建表执行并登记版本：`symlink_escape_table_exists=true|versions=0001_ok,0002_outside`。详见问题单。
3. **advisory lock（部分通过）**
   - 正向互斥通过：外部会话持有固定 key 的会话级锁时，`mall migrate` 退出码 **1**，输出 `could not acquire the session advisory lock ...; another migration is running`，且不在数据库留下版本表（既有测试 `held_advisory_lock_makes_migrate_fail_fast` 亦通过）。锁获取位于 `BEGIN` 之前、释放位于全部迁移事务完成之后。
   - **失败（中危 `SEC01-I002-02`）**：会话级锁归属于同一数据库后端连接，迁移脚本可通过 `pg_advisory_unlock_all()` 把迁移器刚取得的锁释放掉；随后其他 `mall migrate` 进程可取得锁并并发执行。已在**同一数据库**确定性复现两个不同版本并行执行且都提交成功（复现步骤见问题单）。
4. **错误信息与日志泄露（通过）**
   - 实测连接错误不泄露口令：用错误口令 canary `PGPASSWORD=<WRONG_PW_CANARY>` 连接 `127.0.0.1` 执行 `mall migrate --status`，退出码 1，stderr 仅 `mall migrate: connect: error returned from database: password authentication failed for user "mall_migrator"`；canary 在 stdout/stderr 与 PostgreSQL 服务端日志中均未出现。
   - 唯一约束失败详情脱敏：预置含敏感样式字符串的唯一键行，迁移 SQL 用字符串拼接生成重复值（完整值不出现在 SQL 字面量中）触发 `23505`，退出码 1，stderr 为 `migration 0001_dup: error returned from database: duplicate key value violates unique constraint "dup_target_email_key"`；数据库行值 canary 未进入 stderr（`LEAK_CHECK db_detail_canary_in_stderr=False`），失败迁移整体回滚，版本表计数保持 0。
   - 语句日志关闭有效：`.disable_statement_logging()`（`migrate.rs:330-331`）配合含 `SQL_STATEMENT_SECRET_CANARY_abc123` 的迁移脚本、`RUST_LOG=trace` 实跑（成功路径），canary 在 stdout、stderr 和 PostgreSQL 服务端日志中均为 `False`。注意 `mall migrate` 自身不初始化 `tracing_subscriber`（仅 `serve` 初始化），但 SQLx 层关闭语句日志亦已配置。正常 stdout 只打印目标 `host/port/database/user/server/lock_key`、版本、checksum、耗时；`--status` 打印 `applied_at/applied_by`，不含口令。
   - 边界提示：PostgreSQL 服务端默认 `log_min_error_statement=error` 在**语句执行报错**时会把失败的 SQL 批文本写入**数据库服务端日志**（本次驱动早期脚本权限失败时观察到服务端日志记录 `STATEMENT:`，与应用 stdout/stderr 无关）。这不属于迁移器日志泄露口令（口令不走 SQL 文本），但运维上仍应限制 PG 服务端日志访问并避免在 SQL 脚本中硬编码密钥。

### 4.4 连接与会话 —— 不通过（`tls-none` TCP 未受限为高危；会话 `SET` 残留为中危）

1. **`tls-none` 适用范围未限制在私有 socket（高危 `SEC01-I002-01`）**
   - 代码位置：`app/mall/src/migrate.rs:324-339` 对 `settings.host.starts_with('/')` 走 `.socket()`，否则直接 `.host(&settings.host)`，未拒绝 TCP；`Cargo.toml` 启用 `sqlx` feature `tls-none`，代码注释声称“目标库为私有 Unix socket、TCP 关闭”，但**运行时没有任何强制**。`options.ssl_mode` 也未显式设为拒绝/强制要求（且 `tls-none` 编译特性本身使 TLS 不可用）。
   - 实测 1（功能与 SSL 状态）：同一隔离 PG 同时监听私有 socket 和 `127.0.0.1`。以 `PGHOST=127.0.0.1 PGPORT=<port> PGUSER=mall_migrator PGPASSWORD=<SYNTH_PW> PGDATABASE=mall_tcp MALL_MIGRATIONS_DIR=<tcp_migs>` 执行 `mall migrate`，退出码 **0**、成功建表并写入 `0001_tcp_sleep` 版本行；迁移 `pg_sleep(5)` 期间查询：
     ```sql
     SELECT a.client_addr::text || '|ssl=' || s.ssl || '|app=' || a.application_name
       FROM pg_stat_activity a JOIN pg_stat_ssl s ON s.pid=a.pid
      WHERE a.application_name='mall-migrate' AND a.datname='mall_tcp';
     ```
     实测输出：`127.0.0.1/32|ssl=false|app=mall-migrate`（`pg_stat_ssl` 确认无 TLS）。
   - 实测 2（原始线协议抓包）：用本机 Python TCP 转发代理原样转发 `mall` 与 PG 之间的 TCP 流并录制字节。迁移含 `SELECT 'WIRE_QUERY_RESULT_CANARY_QQXXZZ'` 与读取自建表数据的脚本，退出码 0，录制结果：`WIRE_HAS_QUERY_SQL_TEXT_C2S=True`、`WIRE_HAS_RESULT_DATA_S2C=True`（SQL 文本和查询结果均可被链路透出）。若网络可 MITM，攻击者不仅能读数据，还能篡改迁移 DDL/DML 与校验和行为。
   - 实测 3（明文凭据过网）：在隔离集群 `pg_hba.conf` 将 `host all tcpuser 127.0.0.1/32 password` 置于首条匹配规则并 reload（验证部署配置为 `password` 认证时的风险），经 TCP 代理执行 `mall migrate --status`（`PGUSER=tcpuser`），退出码 **0**、stderr 为空，录制客户端到服务端原始字节检测结果 **`PLAINTEXT_PASSWORD_IN_C2S_WIRE=True`**（合成口令原文出现在 TCP 流中）。即使默认 `scram-sha-256` 不明文传口令，SQL/结果明文与完整性风险依然成立。
2. **会话参数 UTC / DateStyle 是否被恶意迁移脚本篡改并影响后续（中危 `SEC01-I002-03`）**
   - 初始会话值正常：SQLx 建连 Startup 参数固定发送 `DateStyle=ISO, MDY`、`TimeZone=UTC`（本地 SQLx 0.8.6 源码 `connection/establish.rs:25-34` 核对 + 真库验证）。迁移 `0001` 中实测初始 `tz=UTC|ds=ISO, MDY`；新起的 `mall migrate` 进程实测 `fresh_gucs|UTC|ISO, MDY`。
   - **同一进程后续迁移被污染**：在测试库放两个迁移文件，退出码均为 **0**（`mall migrate` 一次运行依次应用 2 个版本）：
     - `0001_session_set.sql`：先记录当前设置，然后执行会话级 `SET TimeZone = 'Asia/Shanghai'; SET DateStyle = 'SQL, DMY';`（不带 `LOCAL`）并正常 `COMMIT`。
     - `0002_session_read.sql`：读取 `current_setting` 并把 `'01/02/2026'::date` 存入 `date` 列。
     - 结果：0001 记录 `UTC|ISO, MDY`，0002 读到 `tz=Asia/Shanghai|ds=SQL, DMY`；日期列按 ISO 输出为 `iso=2026-02-01 | is_feb1=true | is_jan2=false`（`'01/02/2026'` 原意若为 1 月 2 日，被 DMY 解析成了 2 月 1 日）。补充同法测试确认 `'01/02/2026'` 在该连接上下文中确实解析为 2 月 1 日。
   - 影响边界已实测确认（不做夸大）：
     - **新进程/新连接不受影响**：`mall migrate` 结束即关闭连接，后续新 `mall` 连接由 Startup 参数重置为 `UTC` / `ISO, MDY`；在另一库执行失败迁移 `0002_bad_set.sql`（含 `SET DateStyle...; SET TimeZone...; CREATE TABLE...; SELECT 1/0;`），退出码 1，表 `should_rollback` 已回滚不存在、版本表仅保留 `0001_ok`，事务回滚可撤销未提交事务内的 `SET`。
     - **受影响范围**：单次 `mall migrate` 调用中，前一个成功提交的迁移脚本里的非 `LOCAL` `SET` 会残留到**同一连接后续所有待执行迁移**（同样可影响 `search_path` 等 GUC）。冻结包 B.1 虽规定“不得依赖会话级 `SET`，用 `SET LOCAL`”，但迁移器没有静态拦截或迁移间 GUC 复位，属防御缺口。

### 4.5 凭据卫生 —— PASS

- `.env.example`：仅有 `MALL_BIND_ADDR`、三个本地示例域名及超时/并发默认值，注释明确“仅占位，禁止提交真实凭据”；不含 `PGPASSWORD`、真实连接串、token。`.gitignore` 忽略 `.env`。
- `ops/ci/check-baseline.sh`：只做 `sha256sum --strict -c`、文件清单与 37 文件计数比对，无 `set -x`、无 `env`/`printenv`、不打印环境变量或凭据（实跑 rc 0，输出仅文件名 `OK`）。仓库当前无平台 CI 工作流文件（冻结决议 D-09 待用户告知托管平台，属已登记范围外事项）。
- 全仓与历史扫描（对候选 `HEAD` 及全部历史提交执行 `git grep`）：
  - 私钥头、`postgres(ql)?://user:pass@host` 带口令 URL、`ghp_`/`sk-` 样式 token：0 命中（`git grep` rc 1 表示无匹配）。
  - `printenv`、`set -x`、`PGPASSWORD=` 非变量引用赋值（排除只读 `docs/baseline` 文档）：0 命中（rc 1）。
  - `git log --all --oneline -- .env`：无输出，历史上从未提交 `.env`。
- 说明：候选基线 SQL 只有 `CREATE ROLE mall_* NOLOGIN` 无口令，测试与运行时登录口令均由外部环境变量注入；本回执与证据日志中的测试口令全部为隔离临时集群合成口令，原库已销毁且日志已脱敏。

## 5. 问题清单（分级、复现步骤、修复要求、责任人）

### SEC01-I002-01 —— 高危：迁移器允许任意 TCP 明文连接，`tls-none` 未限制为私有 Unix socket

- **状态**：未关闭（阻断项）　**责任人**：DBA-01（迁移器实现修复）　**修复版本**：待下一候选 SHA　**独立复验**：未执行（等待新版本）
- **位置**：`app/mall/src/migrate.rs:324-339`；`Cargo.toml`（`tls-none`）。
- **影响**：部署/运维只要误配 `PGHOST` 为 IP 或主机名（或恶意环境变量覆盖），迁移器就会在 `tls-none` 下直接走无加密 TCP；实测 SQL 与结果字节线协议可见可改，在 `pg_hba` 为 `password` 时合成口令明文过网。迁移 DDL 被篡改将直接破坏生产 schema 与数据完整性。
- **最小复现**：
  1. 隔离 PG 17 开启 `listen_addresses='127.0.0.1'`，给非超级用户迁移角色设密码并允许 TCP 连接。
  2. 运行 `PGHOST=127.0.0.1 PGPORT=<port> PGUSER=mall_migrator PGPASSWORD=<pw> PGDATABASE=<db> MALL_MIGRATIONS_DIR=<合法目录> mall migrate`，观察退出码 0。
  3. 迁移执行期间查询 `pg_stat_ssl` 确认 `application_name='mall-migrate'` 对应 `ssl=false`；或经本地 TCP 代理抓原始字节，确认 SQL 文本/结果（及 `password` HBA 模式下的口令）明文出现。
- **修复要求**：在未启用并强制 TLS 之前，`connect()` 必须拒绝非 Unix socket 的 `host`（例如要求绝对 socket 目录路径并 canonicalize/校验非空私有目录，非 socket 直接返回 `MigrateError::Config` 退出码 2），且忽略/拒绝可疑连接参数；若未来支持 TCP，必须启用 TLS feature 并显式设置 `ssl_mode=Require/VerifyFull`（生产建议 VerifyFull），禁止明文回退。补充自动化测试断言 `PGHOST=127.0.0.1` 被拒绝且不产生网络连接。

### SEC01-I002-02 —— 中危：迁移脚本可调用 `pg_advisory_unlock_all()` 释放迁移器的会话锁，导致同库并发迁移

- **状态**：未关闭　**责任人**：DBA-01　**修复版本**：待下一候选 SHA　**独立复验**：未执行
- **位置**：`app/mall/src/migrate.rs:371-380, 419-425, 528-545`（锁在同一连接上获取，随后直接执行不可信迁移脚本文本，提交前未复核锁仍由本后端持有）。
- **实测复现（同一隔离数据库 `racedb`，确定性时序，非概率性并发猜测）**：
  1. 预建 `public.race_log` 并授 `INSERT` 给 `mall_migrator`；目录 A 放 `0001_a.sql`，目录 B 放 `0001_b.sql`：
     ```sql
     SELECT pg_advisory_unlock_all();
     INSERT INTO public.race_log(tag) VALUES ('<A或B>_start');
     SELECT pg_sleep(2.5);
     INSERT INTO public.race_log(tag) VALUES ('<A或B>_end');
     ```
  2. 先启动 A 目录的 `mall migrate`（PG1）；外部轮询 `pg_locks` 直到 `locktype='advisory'` 计数为 0 且 `pg_stat_activity` 显示 PG1 正在 `pg_sleep(2.5)`（证明 A 已在脚本内释放锁但仍未提交）。
  3. 此时启动 B 目录的 `mall migrate`（PG2），两者 `wait`。
  4. 实测结果：PG1 rc=0、PG2 rc=0，版本表同时记录 `0001_a,0001_b`；时间戳（epoch 秒）：
     - `A_start=1798349331.898580`，`A_end=1798349334.401666`
     - `B_start=1798349331.946084`，`B_end=1798349334.448975`
     - B 在 A 开始后约 **0.0475s** 启动，与 A 重叠运行约 **2.45s**，`overlap=True`。若锁未被释放，B 应立即 exit 1 或等 A 提交后才开始（不可能出现时间区间重叠）。
  - 反向对照（不执行脚本解锁）同时验证通过：两进程同时抢锁时败者立即 exit 1（`could not acquire...`）；外部锁持有者持锁时迁移器立即 exit 1。
- **影响与边界**：违背 D-03/B.3 的跨进程互斥契约；恶意或误写 `pg_advisory_unlock*` 的脚本可让两个迁移器同时改 schema/数据。注：advisory lock 本质上也不约束完全不走锁协议的外部进程（固有属性）；迁移脚本本身拥有较高 DDL 权限，因此本项定为中危纵深防御缺陷而非独立远程提权。
- **修复要求**：
  - 迁移加载预检增加对会话/事务 advisory 锁解锁函数（`pg_advisory_unlock`、`pg_advisory_unlock_all`、`pg_advisory_xact_unlock` 等）的静态禁止规则（注意避免注释/字符串误判）；
  - 在 `apply_one` 的**事务内、版本行插入前**查询 `pg_locks` 断言固定 key 的 advisory 锁仍由 `pid = pg_backend_pid()` 持有，否则抛错回滚当前迁移；
  - 增加“脚本释放锁后第二个进程不得执行”的回归测试，同时保留现有外部持锁快速失败测试。若绝对对抗恶意迁移脚本本身，还需文档明确迁移脚本为受信代码并配合最小权限执行（见残余风险）。

### SEC01-I002-03 —— 中危：迁移脚本中的会话级 `SET` 跨事务残留，篡改同进程后续迁移的 DateStyle / TimeZone 等

- **状态**：未关闭　**责任人**：DBA-01　**修复版本**：待下一候选 SHA　**独立复验**：未执行
- **位置**：`app/mall/src/migrate.rs:400-445`（多个迁移复用同一 `PgConnection`，每个迁移事务提交后未重置会话 GUC，也未拦截非 `SET LOCAL` 的会话 `SET`）。
- **复现**：
  1. `0001_session_set.sql` 写 `CREATE TABLE ...; SET TimeZone='Asia/Shanghai'; SET DateStyle='SQL, DMY';`。
  2. `0002_session_read.sql` 写 `INSERT INTO ... VALUES ('01/02/2026'::date, current_setting('DateStyle'), current_setting('TimeZone'));`（用 `to_char(date_col,'YYYY-MM-DD')` 读取存储日期）。
  3. 执行一次 `mall migrate`：rc=0，0002 读到 `DateStyle=SQL, DMY`、`TimeZone=Asia/Shanghai`，日期列存储 ISO 值 `2026-02-01` 而非 `2026-01-02`。
- **修复要求**：每个迁移事务提交后（或在进入下一迁移前）显式执行 `RESET ALL; RESET ROLE; SET TimeZone='UTC'; SET DateStyle='ISO, MDY';` 并用查询断言恢复，或在迁移预检中可靠禁止顶层会话 `SET`（仅允许 `SET LOCAL`，避免把 `CREATE FUNCTION ... SET search_path` 等定义属性误伤）；补充多迁移会话参数隔离回归测试。

### SEC01-I002-04 —— 低危：`load_migrations` 跟随目录外 `.sql` 符号链接

- **状态**：未关闭　**责任人**：DBA-01　**修复版本**：待下一候选 SHA　**独立复验**：未执行
- **位置**：`app/mall/src/migrate.rs:591-635`。
- **复现**：在迁移目录内创建符号链接 `ln -s /tmp/outside.sql <migs>/0002_outside.sql`（`/tmp/outside.sql` 为目录外 SQL 文件），执行 `mall migrate`；退出码 0，目录外 SQL 被执行并登记为 `0002_outside`。
- **风险说明**：能够在迁移目录内创建条目的本地攻击者通常也能直接写入 SQL 文件，故定为低危；但仍破坏“只执行指定目录内普通文件”的边界。
- **修复要求**：使用 `entry.file_type()` 拒绝符号链接和非普通文件（或用 `O_NOFOLLOW` 打开并 `fstat` 校验普通文件），必要时 canonicalize 后校验父目录等于 canonicalize 后的迁移目录。

## 6. 未执行项与范围外事项

| 未执行/不适用项 | 原因与处理 |
|---|---|
| 独立 DBA（DBA-02）、Security-02、QA-01 的签核 | 按职责分离规范不由本人代签；Hope 须分别收取对同一新候选 SHA 的独立回执。本回执仅签 Security-01 范围 |
| `mall verify` 子命令执行 | 候选代码中 `verify::run()` 仍为骨架未实现（I0-01 遗留范围）；本次改用 BL-1 原件 `docs/baseline/BL-1/B2B-Verify.sql` 在真库执行（rc=0，自带 `ROLLBACK`），并另做 70/571/RLS/角色/授权目录 SQL 核验 |
| `cargo audit` 等供应链漏洞扫描 | 属 Security-02 供应链职责；本次未安装/运行 `cargo audit`，不对依赖漏洞或锁文件供应链签 PASS。已核对 `Cargo.lock` 中 `sqlx=0.8.6`、`sha2=0.10.9` 与 MANIFEST 一致、`tls-none` 未引入 rustls/native-tls |
| 支付/退款/佣金/结算业务资金逻辑审查、三 Host HTTP 业务授权审查 | I0-02 当前仅落地 DB 基线与迁移器，业务 handler 为骨架；本次仅实测资金相关表的 RLS/ACL 与 `mall_command` 隔离边界。基线触发器/资金规则通过 `B2B-Verify.sql` 冒烟验证，不构成资金业务审批分离的应用层验收 |
| 生产环境/跨主机 TCP 部署验证 | 边界禁止接触生产与外网探测；跨主机风险已通过本机 TCP 与线协议抓包等价验证传输安全属性 |
| 会话 GUC 修改 `search_path` 导致后续对象劫持的单独 PoC | 同属 `SEC01-I002-03` 同一根因（会话 `SET` 未复位），本次以 DateStyle/TimeZone 实测证明根因；修复复验时应关联覆盖 `search_path` |

## 7. 残余风险与回退说明

- **残余风险**：`mall_command` 是跨租户全行角色，数据库层不会替后端校验订单/店铺归属；应用层上线后必须确保任何买家/商家请求永不使用 `mall_command` 连接或继承它（当前骨架 `serve` 尚无 DB 查询代码，后续接入时需专项审查）。即使迁移器修复了脚本内解锁检测，**恶意迁移脚本本身**仍以迁移所有者身份拥有极高 DDL 权限，根本防线是迁移评审、签名/只读部署制品与禁止未授权本地写入迁移目录。
- **回退说明**：本次审查只读候选代码，所有数据库均为 `/tmp` 下临时自建集群并已停库删除；原工作区源码零改动、仅新增本回执 Markdown 与 `i0-02-security-01-evidence/` 证据目录，删除这些新增未跟踪文件即可完全清理，无需数据库回滚或代码 revert。修复不得回退 `0001` 已冻结基线字节（D-03），应在迁移器 Rust 代码与测试中修复后提交新 SHA。

## 8. 脱敏证据索引与 SHA256

证据目录：工作区 `i0-02-security-01-evidence/`（所有路径相对仓库根；测试临时数据库已全部销毁，口令已替换为 `<SYNTH_PW>` 等占位符）。

| 文件 | 字节数 | SHA256 |
|---|---:|---|
| `security-01-live-tests.redacted.log` | 20120 | `2983b9f30ff2897624d453279fcf48d1899ad3e34354a028ff45b6e7bcdc3a81` |
| `session-date-supplement.redacted.log` | 1340 | `ee4f38921c95cd6cb36dec27b99291dc034c43f477d81d5416f78a9722b93a9f` |
| `wire-and-samedb-lock.redacted.log` | 2102 | `1694f5e953865620934c0edf1fcc7e7187e8afe437dffdce8a0623a8d20d866d` |
| `tcp-wire-plaintext-evidence.txt` | 869 | `53095a4345f728a864d65c66e8e0f743f47598ec7c26c7b52e043f32160a49a8` |
| `run_security_tests.reference.py`（含临时合成口令常量，非真实凭据） | 33460 | `24227902df459ee24e79ba17278bc20886c3cbd2c7df1ccba7f93301e11fb1fa` |

完整 SHA256 清单另见证据目录 `SHA256SUMS.txt`。
