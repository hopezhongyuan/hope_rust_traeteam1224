# Security-02 复验签核回执 R2（I0-02 供应链、配置与修复复验）

- 任务编号：I0-02（Security-02 供应链、配置与修复复验，第二轮重跑）
- 候选 SHA：`f006918f04a3dacc4604dbdca34405b62fad10b3`（分支 `feat/i0-02-db`，父 `d8932accc10ac3b5cf0ad61fd51f5c7f95b14729`）
- 实现 / 修复人：DBA-01。本人（Security-02）未参与实现或修复，本轮未修改候选代码（候选仓库 `git status` 干净，`HEAD` 不变），不代签 Security-01、DBA 或独立 QA。
- 上一轮 R1 回执（`SECURITY-02-I0-02-receipt-f006918.md`）结论为 BLOCKED（离线缺 crates 缓存，必检未执行）；本轮在 Hope 放行构建拉取后于**同一候选 SHA** 重跑全部必检。
- 本轮 UTC 起止：`2026-12-27T06:03:29Z` ～ `2026-12-27T06:12:31Z`
- 环境与隔离：Linux x86_64，非 root 用户 `trae`；H27 预检已于本轮前完成（`preflight.sh` 退出码 0，`H27_PASS`）；`rustc 1.85.1 (4eb161250 2025-03-15)`、`cargo 1.85.1`、PostgreSQL **17.12**（`17.12 (Debian 17.12-0+deb13u1)`）。所有测试使用本任务自建独立临时 PG 集群、私有 Unix socket、700 权限目录与合成数据；退出时全部 `pg_ctl stop` 并清理数据目录（测试结束后 `ps` 核对无残留测试后端进程）。
- 网络边界：仅按授权执行 cargo 构建拉取；未访问任何其他仓库或团队，未做 curl/DNS/ping 探测，未读取外部连接串或真实凭据。

## 最终结论：PASS（仅签本人 Security-02 负责项）

候选 `f006918` 的 SEC01-I002-01..04 四条修复经本人独立实测确认关闭；供应链来源、校验和、license、yanked、特性与编译图、全量测试及配置检查均完成且未发现严重/高危未关闭项。已知低危项处置如下文记录。**本 PASS 不代表合并、发布或部署授权，也不替代 Security-01、DBA、独立 QA 对同一候选的各自签核。**

---

## 1. 构建拉取记录（下载包数与 registry 地址）

- 隔离缓存：独立 `CARGO_HOME=/tmp/sec02-cargo-home`（700），避免与其他沙箱缓存混用。
- 实际拉取命令（在 `/tmp/sec02-cand` 检出 `f006918` 后执行）：
  - `CARGO_REGISTRIES_CRATES_IO_INDEX='sparse+https://index.crates.io/' CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse cargo fetch --locked -v`：退出码 **0**。
  - 日志中 `Downloaded ...` 计数 **195** 行，`registry/cache/` 下 `.crate` 归档文件实际计数 **195** 个（另有 4 个 workspace 本地成员 = Cargo.lock 共 199 个条目）。
- registry 地址：
  - sparse 索引：`sparse+https://index.crates.io/`（官方 crates.io sparse index，覆盖了沙箱默认环境变量中的 aliyun 镜像）。
  - 索引 `config.json` 实测内容：`"dl": "https://static.crates.io/crates"`，`"api": "https://crates.io"`（`.crate` 下载来源即官方静态分发地址）。
- 拉取后源码/包完整性实测：195 个 `.crate` 文件逐一重算 SHA256，与 Cargo.lock `checksum` **0 不一致**；与官方 sparse 索引 `.cache` 中的 `cksum` 比对 **0 不一致**；归档内 `Cargo.toml` 的 `package.name`/`version` 与锁文件条目 **0 不一致**（195/195 匹配）。

## 2. `cargo tree -e features` 与 `cargo metadata`（sqlx-macros 结论）

- 命令与退出码：
  - `cargo tree --locked -e features`：退出码 **0**（输出 1000 行，已归档 `cargo-tree-e-features.txt`）。全文含 `sqlx-macros` 的行数 = **0**。
  - `cargo tree --locked`：退出码 **0**，`sqlx-macros` 出现次数 = **0**。
  - `cargo tree --locked -i sqlx-macros` 与 `cargo tree --locked --target all -i sqlx-macros`：退出码均 **0**，均输出 warning `nothing to print`（无任何反向依赖路径）。
  - `cargo metadata --format-version 1 --locked`：退出码 **0**（另测 `--filter-platform x86_64-unknown-linux-gnu` 亦退出码 0）。
- `sqlx` 实际解析 feature 集（`cargo metadata` `resolve.nodes` 中 `sqlx` 节点 `features`）：`['_rt-tokio', 'postgres', 'runtime-tokio', 'sqlx-postgres', 'tls-none']`——**不含 `macros` 或 `derive`**。
- **明确结论：`sqlx-macros` 与 `sqlx-macros-core` 只在 Cargo.lock 中出现，未进入实际编译图，也未被编译。** 三层证据互证：
  1. `cargo tree`（普通及 `-e features`、`--target all -i`）均无 `sqlx-macros`。
  2. 编译后硬产物检查：`target/debug/deps/` 与 `target/debug/.fingerprint/` 仅有 `libsqlx-*.rlib`、`libsqlx_core-*.rlib`、`libsqlx_postgres-*.rlib` 对应编译单元，全目录 `find target/debug -name '*sqlx_macros*'` 为空（`sqlx-macros`/`sqlx-macros-core` 的 `.rlib`/`.so`/fingerprint **0 个**）。
  3. 上游打包 `sqlx-0.8.6/Cargo.toml` feature 定义核对：`tls-none = []`（不开启任何特性或 TLS 依赖）；`postgres = ['sqlx-postgres', 'sqlx-macros?/postgres']` 与 `runtime-tokio = ['_rt-tokio', 'sqlx-core/_rt-tokio', 'sqlx-macros?/_rt-tokio']` 对 `sqlx-macros` 均为带 `?` 的弱引用（不激活可选依赖）；`Cargo.lock` 收录它是因为 Cargo 锁文件解析包含非弱可选依赖条目。
- 说明（避免误读工具差异）：`cargo metadata` 的 `resolve.nodes` 仍列出 `sqlx-macros`/`sqlx-macros-core`（`sqlx` 节点 `deps` 也含 `sqlx-macros`，kind 为普通依赖边，这是 `cargo metadata` resolve 图对非弱可选依赖的收录口径所致），不能据此认定参与编译；应以 `sqlx` resolved `features`（无 `macros`/`derive`）、`cargo tree` 与磁盘编译产物三者为准。
- TLS 与隐式路径：解析后 `Cargo.lock` 及 `cargo tree` 中均无 `rustls`、`native-tls`、`openssl`、`ring` 等任何 TLS 后端包；`_tls-*` 特性均未出现在 `sqlx-core` 解析特性中。因此不存在隐式开启 TLS 或 TCP 明文客户端的构建路径。
- 附带特性观察（信息级，不阻断）：虽然 `sqlx` 声明了 `default-features = false` 且 facade 的 `migrate`/`json` 特性未开启，`sqlx` 本体依赖 `sqlx-core` 时仍固定带入 `sqlx-core` 的 `migrate`（`['sha2','crc']`）与 `offline`（`['serde','either/serde']`）内部 feature，`sqlx-postgres` 带入 `sqlx-core/json`。这些传递开启的全部是纯 Rust 且已在锁文件中的既有包（sha2/crc/serde/serde_json/either），未引入新外部 crate、TLS 或宏包，也未改变运行时 SQL 执行方式（仍走 `raw_sql`/运行时 `query`）。

## 3. license、yanked 与其他供应链信息

- license（逐包读取 195 个 `.crate` 归档内 `Cargo.toml`）：**195/195 全部具有 `license` 字段**，无缺失。分布：
  - `MIT OR Apache-2.0` 111、`MIT` 33、`Unicode-3.0` 18、`Apache-2.0 OR MIT` 11、`MIT/Apache-2.0` 4、`Unlicense OR MIT` 3、`(MIT OR Apache-2.0) AND Unicode-3.0` 3、`Apache-2.0 OR BSL-1.0 OR MIT` 2、`BSD-2-Clause OR Apache-2.0 OR MIT` 2；
  - 单件 1 项的：`Zlib`、`MIT AND BSD-3-Clause`、`MIT OR Apache-2.0 OR LGPL-2.1-or-later`（`r-efi 7.2.0`，含宽松 MIT/Apache 可选分支）、`Apache-2.0 OR BSL-1.0`、`BSD-3-Clause`、`Apache-2.0`、`Zlib OR Apache-2.0 OR MIT`、`Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT`。
  - 注：`MIT/Apache-2.0` 4 包（`plain 0.2.3`、`serde_urlencoded 0.7.1`、`version_check 0.9.5`、`stringprep 0.1.5`）为旧式双许可写法（等价 MIT OR Apache-2.0，非 SPDX 新式字符串，非专有或 copyleft 限制）。自有 workspace 4 包声明 `UNLICENSED`、`publish=false`。无 license 缺失阻断项。
- yanked（解析官方 sparse 索引 `.cache`，共解析 8,366 个版本条目，覆盖 180 个 crate 名索引文件；与 Cargo.lock 195 个 `(name, version)` 精确匹配 **195/195**）：**锁定版本中被 yanked 的包数 = 0**。
- 未执行项（如实申报）：RUSTSEC / 漏洞 advisory 审计未执行——环境无 `cargo-audit` 工具与本地 advisory 数据库，且本轮网络授权仅限 cargo 构建拉取，未联网查询 advisory。责任人建议：Hope/CI 后续在具备 advisory 库的离线镜像环境补做。这不影响本轮已明确指定必检项的完成度。

## 4. 全量测试与配置复核

- `cargo test --workspace --locked`（`CARGO_BUILD_JOBS=5`）：退出码 **0**，共 9 个测试套件 **57 passed / 0 failed**（mall 单元 32、`app/mall/tests/migrate.rs` 集成 **13/13**（真实 PG 17.12 临时集群）、`skeleton.rs` 9、adapters/business/domain 各 1，doc-tests 0/0）。日志已归档 `sec02-cargo-test-full.log`。
- `bash ops/ci/check-baseline.sh`：退出码 **0**（37/37、BL-1 30/30 OK）。`rust-toolchain.toml` 固定 1.85.1 与实际工具链一致。无 Dockerfile/不安全容器配置。`.env.example` 无真实凭据、默认回环地址。
- 日志/口令路径实测见第 5.5 组，均未泄露 `PGPASSWORD`。

## 5. 本人自建五组对抗用例实测（22 项全部通过，脚本退出码 0）

测试程序在候选仓库之外编写运行（候选源码未动），调用真实编译产物 `mall`（二进制 SHA256 `502c4e30095a75a4e324df30ee0514fb7f8e2c033be79c62caa152fe38291038`）。每个子场景用独立临时集群或独立数据库隔离 `mall_meta` 与按库隔离的 advisory lock。最终结果：**22 项用例通过 22、失败 0，5 组全部通过，Python 脚本退出码 0**（完整脱敏结果见 `sec02_independent_results.json`）。

1. **TCP 明文拒绝组（7/7 PASS）**：PG 17.12 集群开启 `127.0.0.1` TCP 监听（`pg_isready` 确认 TCP 存活），配有效角色口令（若真连 TCP 本可认证成功）：
   - `PGHOST=127.0.0.1`（IPv4）、`localhost`（主机名）、`::1`（IPv6）、`relative/socketdir`（非绝对路径）跑 `mall migrate`：均**退出码 2**，stderr 含 `refusing ... Unix socket`，耗时约 <0.1s（远低于默认 300s 连接超时）；DB 中 `application_name LIKE 'mall-migrate%'` 连接数为 **0**，`mall_meta.schema_migrations` 不存在、目标表未创建（零越权副作用）。
   - `--status` 与 `--dry-run` 配 TCP host：同样退出码 2，拒绝在连接前生效。
   - 正向对照：同集群 Unix socket 跑真实基线 `db/migrations`：退出码 **0**，70 表、571 字段、1 行版本记录，证明拒绝逻辑未误伤正常 Unix socket 路径。

2. **专用锁与锁释放对抗组（5/5 PASS）**：
   - **绕过词法过滤 + 跨会话解锁对抗**：脚本写入动态拼接 SQL `EXECUTE 'SELECT pg_' || 'advisory_unlock_all()'` 及 `pg_try_advisory_lock(KEY)`（确实绕过了 `load_migrations` 的词法静态过滤并执行了 `DO` 块，随后 `pg_sleep(3)`）。实测：
     - 运行期间持锁会话 `application_name` 为 **`mall-migrate-lock`**（专用连接 PID 8713），工作脚本在另一 `mall-migrate` 连接上执行；
     - 脚本所在工作会话执行 `pg_try_advisory_lock(同一KEY)` 返回 **`false`**——证明锁握在另一会话且未被 `unlock_all` 释放；
     - 进程 1 正常退出码 0，`pg_locks` 中 advisory 锁计数立即归零；随后追加 `0002_after.sql` 再跑 `mall migrate` 退出码 0 并成功应用（锁可重新正常获取与释放）。
   - **并发第二进程对抗**：运行慢迁移期间由 `pg_locks` 确认锁已持有后启动第二个 `mall migrate`：第二进程**退出码 1**（`could not acquire the session advisory lock`），第一进程退出码 0，版本表最终仅 3 行（每个迁移只应用一次）。
   - **脚本失败回滚后释放锁**：`0001` 内 `SELECT 1/0;` 失败：退出码 1，表已回滚、版本行数为 0、advisory 锁计数 0；立即修正脚本重跑退出码 0（无锁残留导致死锁）。
   - **SIGKILL 强杀客户端后服务端释放锁**：`mall` 在 `pg_sleep(15)` 执行中观察到持锁后被 `kill -9`（无法执行自身 `unlock` 代码）：服务端会话锁在 **0.021s** 内释放，未提交表回滚消失，随后重跑退出码 0。
   - **外部会话占锁与释放**：外部 `psql` 持同一 KEY 时 `mall migrate` **退出码 1** 且未创建版本表；通过 `pg_terminate_backend(pid)` 终止外部会话并确认锁归零后，`mall migrate` 退出码 0。
   - 备注（环境行为记录，非候选缺陷）：外部 `psql` 在 `pg_sleep` 中被 `kill -9` 而服务端 `client_connection_check_interval` 为默认值时，后端会把当前 `pg_sleep` 跑完写回失败才退出（期间持锁），故确定性释放验证采用 `pg_terminate_backend`；而 `mall` 自身被 `kill -9` 的用例实测在 0.021s 内释放了锁。

3. **GUC 隔离对抗组（1/1 PASS，覆盖多参数与硬超时）**：
   - `0001` 先记录基线行 `before_set`，再执行会话级 `SET`（非 `SET LOCAL`）`TimeZone='Pacific/Kiritimati'`、`DateStyle='SQL, DMY'`、`work_mem='64MB'`、自定义 GUC `sec02.custom_guc='LEAK_SENTINEL_GUC'`，并在最后设 `SET statement_timeout = 80`（80ms）后提交。
   - `0002` 执行 `pg_sleep(0.25)`（250ms > 80ms，若复用同一会话必被超时取消）并记录 GUC 和 `'01/02/2026'::date`。
   - 实测 `mall migrate` 退出码 **0**：`0001` 的 `set_in_0001` 行确认 4 项 GUC 确实生效过；`0002` 行值与 `0001` `before_set` **逐项完全一致**（`tz=UTC`（SQLx 新连接默认时区）、`ds=ISO, MDY`、`statement_timeout=0`、`work_mem=4MB`、自定义 GUC `<NULL>`），日期解析为 `2026-01-02`，版本行数 2。证明每版本确实使用独立新连接，会话 GUC 零泄漏。

4. **符号链接拒绝组（4/4 PASS）**：
   - 指向目录外 `.sql` 的绝对路径符号链接：退出码 **1**，stderr 含 `symbolic link`，目标表未建、版本表未建。
   - 悬空符号链接（目标不存在）：退出码 **1**，错误为 `symbolic link`（证明 `lstat` 在 `canonicalize` 前拦截，不是 IO 失败）。
   - **指向迁移目录内文件（`payload.txt`）的相对符号链接**（真实路径仍在目录内，专门检验是否真靠 lstat 而非仅靠 realpath 前缀）：同样退出码 **1**、`symbolic link`，未执行、无版本表。
   - 普通文件正向对照：退出码 **0** 且建表成功。

5. **口令与连接串不泄露组（5/5 PASS）**：真实 SCRAM-SHA-256 Unix socket 认证（为低权限角色 `sec02_migrator` 单独配 `pg_hba` 规则，非 trust），哨兵口令 `PW` 与错误口令 `WRONG`：
   - 错误 `PGPASSWORD` 连库失败（非零退出）：stdout/stderr 中 `PW`、`WRONG`、`postgres://` URI、`password=` 均为 **0 出现**（仅输出常规认证失败错误）。
   - 正确 `PGPASSWORD` 认证成功（退出码 0，证明口令路径真实工作）；随后 `0002` 失败回滚且设 `RUST_LOG='trace,sqlx=trace'`：退出码 1、失败表与版本行完整回滚，`PGPASSWORD` **未泄露**（输出中的 SQL 字面量回显仅来自 PG 服务端类型转换错误消息本身，连接口令不在其中）。
   - 非法 `PGPORT`、非法 `MALL_MIGRATE_CONNECT_TIMEOUT_SECS` 哨兵值：均退出码 **2**，stderr 只含键名，不回显非法原值也不回显 `PGPASSWORD`。
   - TCP 拒绝路径（`PGHOST=127.0.0.1`）带 `PGPASSWORD`：退出码 2，`PGPASSWORD` 不在 stderr（PGHOST 本身回显属已接受低危项）。
   - 运行中检查 `/proc/<pid>/cmdline`：命令行仅含 `mall migrate`（口令不通过 argv 传递），退出码 0，stdout/stderr 无口令。

---

## 问题分级与既有低危项处置记录

- **严重（Critical）/ 高危（High）**：0 项未关闭（原 SEC01-I002-01 高危 TCP 明文已实测关闭）。
- **中危（Medium）**：0 项。
- **低危（Low）与处置**：
  1. `.env.example` 缺迁移环境变量说明、CLI `USAGE` 可选变量未列全：**知悉 Hope 本轮书面处置为“书面接受、后续跟踪”，已记入 I0-04 整洁项**，本轮不作为阻断。
  2. `NonSocketHost` 错误回显 `PGHOST` 原值：**知悉 Hope 本轮同样书面接受并记入 I0-04 跟踪**，本轮不作为阻断；实测确认该路径绝不回显 `PGPASSWORD`。
  3. 新增低危观察（纵深防御限制，建议 I0-04 或后续整洁项记录，非本轮阻断）：`find_advisory_lock_references` 是基于连续标识符的词法扫描，可用 SQL 字符串拼接（如 `'pg_' || 'advisory_unlock_all()'`）绕过静态拒绝。本人实测确认该绕过**不会威胁迁移锁安全**（锁在独立的 `mall-migrate-lock` 会话，工作会话的 `unlock_all` 无效且 `try_advisory_lock` 返回 `false`），仅意味着静态检查不能宣传为“完全杜绝脚本出现解锁调用”的强保证。建议后续注释/文档表述为“基础词法防护 + 专用连接隔离为主保障”，或由团队决定是否引入更强的 SQL 解析。

## 未执行项与剩余风险

- RUSTSEC 已知漏洞 advisory 扫描未执行（缺工具与离线库，网络授权仅限 cargo fetch）；供应链来源真实性已由官方 crates.io 索引 + 195 个包 SHA256 校验 + checksum/版本匹配实测支撑。
- 候选内 `mall verify` 仍为 I0-01 桩（按 PROGRESS 与决议调整归 I0-04），不在本次 I0-02 Security-02 范围。
- 本 PASS 仅覆盖 Security-02 的供应链、配置与四项修复复验，最终发版/合并仍需按团队规则取得 Security-01、DBA、独立 QA 对同一候选 SHA 的各自回执以及 Hope 授权。

## 证据与签名

- 证据目录（工作区内）：`sec02-evidence-f006918/`，含测试脚本、`results.json`、`cargo-test` 完整日志、`cargo tree -e features` 输出、`supply-chain-summary.json` 与 `SHA256SUMS`：
  - `sec02_independent_tests.py` SHA256 `37a539e538155ac6b687c0b923c18158abfe5c6aebb47002e835d9ad05cfd6d7`
  - `sec02_independent_results.json` SHA256 `e1b9e5b7af62446ba368a9c03fb69772fad491574c4ee7b0f6977c706aefb630`
  - `sec02-cargo-test-full.log` SHA256 `864ad345aa34ce8ced65b4ad86f3800c2824bd1c36d12fa3bed462f2cd1c66a3`
  - `cargo-tree-e-features.txt` SHA256 `38169b31811406d05a3596410e4b02448da7b024234475551dfb0be0d9676d4d`
  - `supply-chain-summary.json` SHA256 `91855fe7964efae9d86f24e5b21c21f02de6a5bbdc19e68c97dcd1f57ca3edc8`
- 测试过程诚信记录：自建脚本首轮因脚本自身问题出现 4 个未过（同库复用已应用不同名 `0001` 触发 `plan()` 拒绝、psql 环境默认 TZ 与 SQLx 新连接 `UTC` 默认值差异、漏传 `PGPORT` 落到默认 5432、外部 psql 被 SIGKILL 后服务端按 `pg_sleep` 周期延迟释放），逐一定位后修正测试夹具并在**同一候选二进制**上整脚本从头重跑得到 22/22 通过；首轮未改候选任何代码。
- 候选与主仓库状态：候选 SHA 始终为 `f006918f04a3dacc4604dbdca34405b62fad10b3`，候选源码零改动；临时 worktree 在交付前移除，主工作区保持原分支 `trae/agent-b00a148ed2ca173f`（未提交任何变更、未推送、未合并）。
- **Security-02 本人负责项签署：PASS**
- **签署 UTC：2026-12-27T06:12:31Z**
