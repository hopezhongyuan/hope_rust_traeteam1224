# hope_rust_traeteam1224

海外 B2B 采购商城（模块化单体：`app/mall` 唯一生产二进制 + `crates/{domain,business,adapters}` + `web/` 三端前端）。
冻结依据：`docs/baseline/`（BL-1 与 Plan 只读镜像）、`docs/baseline/SHA256SUMS`。

## 1. 开发者路径：环境引导

| 工具 | 冻结版本 | 说明 |
|---|---|---|
| Rust | `1.85.1` | `rust-toolchain.toml` 固定，含 `clippy`、`rustfmt` |
| Node.js | `22.23.4` | `web/package.json` 的 `engines.node` |
| pnpm | `10.12.4` | `packageManager` 固定，`web/.npmrc` 固定 `https://registry.npmjs.org/` |
| PostgreSQL | `17.x`（基线 `17.12`） | `mall migrate` / `mall verify`、集成测试与 CI 均要求主版本 17 |

- 本仓库无 `setup.sh`；依赖按冻结版本自备（或按团队 H27 预检脚本加载私有工具链）。
- 确认工具链：

```bash
rustc --version && cargo --version && cargo clippy --version && cargo fmt --version
node --version && pnpm --version
initdb --version && psql --version
```

- 前端依赖安装：

```bash
cd web && pnpm install --frozen-lockfile
```

> **registry 优先级结论（实测）**：`web/.npmrc` 固定 `registry=https://registry.npmjs.org/`，
> 在 `web/` 下未设置环境变量时 `pnpm config get registry` 返回官方源；但环境变量
> `NPM_CONFIG_REGISTRY` 的优先级**高于**项目 `.npmrc`——把 `NPM_CONFIG_REGISTRY` 指向
> `https://invalid.invalid` 时 `pnpm config get registry` 会返回该无效域名。因此 CI 在安装前
> 校验官方源生效，开发者本地执行 pnpm 前也应确认 `NPM_CONFIG_REGISTRY` 未被外部环境覆盖
> （见 `web/tests/npmrc-registry.test.ts`）。

## 2. 启动

### mall 进程（唯一后端进程，同时承载三端与静态资源）

```bash
cp .env.example .env   # 按需修改；仓库不提交 .env
# 最小必填：MALL_BIND_ADDR / MALL_BUYER_HOST / MALL_SUPPLIER_HOST / MALL_ADMIN_HOST
cargo run -p mall -- serve
```

- 前端构建产物在编译期由 `app/mall/build.rs` 嵌入二进制（`web/dist` 不存在时为空表，纯 Rust 编译不阻塞）；运行时不需要 Node。
- 数据库连接只接受 Unix socket 目录（`PGHOST` 必须为绝对路径，如 `/var/run/postgresql` 或隔离集群的 socket 目录）；本构建 `sqlx tls-none`，主机名/IP 会被拒绝。

### 前端开发服务器（Vite）

```bash
# 终端 1：mall 后端（默认探测 http://127.0.0.1:8080）
cargo run -p mall -- serve
# 终端 2：前端 dev server，仅绑定 127.0.0.1:5173
cd web && pnpm dev
```

- 浏览器访问 `http://buyer.localhost:5173` / `http://supplier.localhost:5173` / `http://admin.localhost:5173`（`*.localhost` 在本机解析到 `127.0.0.1`）。
- `hosts.ts` 只显式读取 `VITE_BUYER_HOST` / `VITE_SUPPLIER_HOST` / `VITE_ADMIN_HOST` 三个键，未声明的 `VITE_*` 不会内联进构建产物。

## 3. 数据库迁移与验证

```bash
# 迁移（一次性运维命令；每个环境/每次测试使用独立临时 PostgreSQL 集群）
export PGHOST=/tmp/your-cluster-dir PGPORT=55432 PGUSER=trae PGDATABASE=mall_dev
cargo run -p mall -- migrate --status
cargo run -p mall -- migrate --dry-run
cargo run -p mall -- migrate

# 验证：在隔离空测试库执行 B2B-Verify.sql（脚本自带 BEGIN…ROLLBACK）并做目录比对
cargo run -p mall -- verify
```

`mall verify` 退出码：`0` 通过（70 表 / 571 字段 / 451 约束 / 135 策略 / 201 索引 / 43 触发器 /
20 函数 / 9 角色（全部非系统角色，含基线属主角色、7 个 `mall_*` 业务角色与 0002 的应用连接角色 `mall_app`）/
70 表 RLS+FORCE / 851 表级授权（含属主显式 ACL）/ 14 列级授权 / 27 函数授权 / 9 schema 授权 /
0 default ACL / 7 条 `mall_* → mall_app` 成员关系（`admin_option=false`、`inherit_option=false`、
`set_option=true`），含表/函数/schema 属主、列类型与默认值、策略全量表达式、全部非系统角色
属性（LOGIN/SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION/INHERIT/CONNLIMIT/VALID UNTIL）、
全部涉及非系统角色的 `pg_auth_members`（role/member/grantor/admin_option/inherit_option/set_option）
与 `pg_default_acl`；`1` Verify 脚本执行失败或运行期/清单夹具错误；`2` 配置错误（缺 `PGHOST` 等，
或传入非 Unix socket 主机）；`3` 目录不一致（脚本通过但目录与冻结清单 `db/verify/expected_catalog.txt`
不符，会精确列出策略、授权、属主、合法环境角色别名之外的缺失/多余角色、成员关系、索引/触发器/函数、
列类型或约束差异；清单格式 v4 已扩展，**待 DBA-01 复核**）。

v4 比对规则（DBA-01 N-1/N-2/N-3/N-4）：

- **owner 别名（N-1）**：仅当基线全部对象（70 表 / 20 函数 / schema `mall`）属主一致，且 live 全部对象
  属主一致等于同一个非 `pg_*` 预置、非 `mall_*` 应用角色时启用；映射用不可碰撞的 owner 哨兵逐条精确比对
  表级/列级/函数/schema ACL（含 owner 显式 ACL），**不靠计数中性放行**。单表/函数/schema 属主改成
  verify 用户（live 属主不一致）或 `REVOKE FROM 基线属主 + GRANT TO verify 用户`（总数不变）均 exit 3。
- **全角色与成员关系（N-2）**：记录全部非预置系统角色及属性；`pg_*` 预置角色使用显式白名单排除；
  记录全部 role 或 member 为非系统角色的 `pg_auth_members`。新建角色（含 `zz_shadow LOGIN SUPERUSER`）、
  向 `mall_*` 角色授予 `pg_read_all_data` / `pg_monitor` 均 exit 3。
- **低权限 CREATEROLE 执行者（N-3）**：迁移由非超级用户 CREATEROLE 角色执行（owner=执行者）时，
  仅允许“恰好 8 条 `mall_* → 执行者`（0001 的 7 个业务角色 + 0002 的 `mall_app`）、`inherit_option=false`、
  `set_option=false`、grantor=初始超级用户且 `admin_option=true`（兼容 DBA 描述形态：grantor=执行者且
  `admin_option=false`）”的自动成员关系；其他任何成员关系、缺条或选项变化一律 exit 3。`B2B-Verify.sql`
  按 B.3 要求测试超级用户执行，低权限执行者同用户运行 verify 会在脚本 RLS 处失败（exit 1），请用测试超级用户验证。
- **成员关系 grantor 归一（I1-02）**：role/member 与 `admin_option`/`inherit_option`/`set_option` 逐条严格比对；
  grantor 只允许一种差异——基线 grantor 为基线属主（迁移执行者）且 live grantor 为合法环境角色
  （初始超级用户 / verify 连接角色 / 统一属主）。匹配是一对一消费（计数一致时不留多余行），
  多余、缺失、选项被改一律 exit 3，重复行（同一 role/member、另一 grantor）不会被归一吞掉。
- **覆盖与不覆盖（N-4，仅声明）**：覆盖范围 = 上述 `mall` 普通表、函数、schema、ACL、索引/触发器、
  default ACL、全部非系统角色与成员关系；**不覆盖（登记后续项，本轮不实现）**：`mall` 内视图/序列
  （`relkind<>'r'`）、其它 schema 的表与对象、新建 schema、扩展（`pg_extension`）、角色密码/`rolconfig`/
  注释等其他属性（N-2 已列出的角色属性除外）等，请勿视为 PostgreSQL 实例全量安全基线。

### 应用连接角色与成员关系（迁移 `0002_app_role_memberships.sql` · I1-02 / Q-01）

- **问题**：0001 的 7 个业务角色都是 NOLOGIN，且 PostgreSQL 17 在 `CREATE ROLE` 时授予创建者的自动成员关系是
  `inherit_option=false`、`set_option=false`——应用连接角色既不能继承权限也无法 `SET ROLE`，RLS 无法按业务角色生效。
- **连接角色**：由 0002 创建 `mall_app`（`LOGIN PASSWORD NULL`、`NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/
  NOBYPASSRLS`、`INHERIT`、`CONNECTION LIMIT -1`、无 `VALID UNTIL`、无角色设置），不依赖部署侧提供角色（否则 `mall verify`
  的目录基线无法确定）。**口令只能由部署侧从受控密钥服务注入**（scram-sha-256），迁移与仓库不含任何口令。
- **成员关系**：7 条 `mall_* → mall_app`，选项统一 `admin_option=false`、`inherit_option=false`、`set_option=true`。
  - `SET TRUE`（必需）：应用在事务内 `SET LOCAL ROLE <业务角色>` 后 `current_user` 即该角色，`TO <业务角色>` 的
    RLS 策略与表/列授权按该角色生效；未 `SET ROLE` 时 `mall_app` 自身没有任何 `mall` 权限，误用即
    `permission denied`（fail-closed）。
  - `INHERIT FALSE`（必需）：若为 TRUE，不 `SET ROLE` 即取得 7 个角色的权限并集，且所有 `TO <业务角色>` 的策略取并集——
    其中 `mall_command` 的 `coordinated` 策略 `USING(true)` 会让 70 张表全部行可见（PG 17.12 实测），RLS 形同虚设。
  - `ADMIN FALSE`：应用连接角色不得把业务角色再授予他人。`mall_app` 不直接持有任何 `mall` 对象权限。
- **fail-closed（Security-01 H-01 / M-01 / L-01 整改）**：`mall_app` 已存在时逐项校验，任何一项不符即 `RAISE EXCEPTION`、
  整事务回滚、不写版本行——`rolcanlogin=true`；`rolsuper/rolbypassrls/rolcreaterole/rolcreatedb/rolreplication` 全 false；
  `rolinherit=true`；`rolconnlimit=-1`；`rolvaliduntil IS NULL`；角色设置（含按库设置）为空；`rolpassword IS NULL`
  （口令只有 `pg_authid` 可读，因此预存在角色必须由能读 `pg_authid` 的执行者校验，否则直接失败）。同时校验
  “谁持有 `mall_app`”（`roleid=mall_app`）：**只允许 PostgreSQL 在 `CREATE ROLE` 时自动授予创建者的那一行**
  （`member=本次迁移执行者`、`grantor=初始超级用户`、`admin=true/inherit=false/set=false`，且**执行者不得是初始超级用户**——
  初始超管执行 `CREATE ROLE` 产生 0 条持有者行，故其执行时不得放行任何持有者行，含显式自授的 `t/f/f`，QA-01 D-01），
  其余任何持有者——包括外部 `CREATEROLE` 抢注并持 ADMIN、以及**初始超级用户本人被显式 `GRANT mall_app TO <超管>` 的任何行**——一律拒绝；
  并校验 `mall_app` 已持有的成员关系必须已符合（7 个业务角色、`admin=false/inherit=false/set=true`、
  grantor 为本次迁移执行者或初始超级用户），多余行、多 grantor 残留行、选项不符一律拒绝，授予后断言恰好 7 条且口令为空。
  幂等路径保持：登记 0002 后重跑 `mall migrate` 为 up to date；同一执行者直接重放 0002 零变更（**仅在口令注入之前**；
  注入口令后手工重放会按设计以 `a password is already set` 拒绝，重跑请用 `mall migrate`）；被篡改的状态不再“修复”而是失败回滚。
  报错文本中的布尔按 PG 实际渲染为 `t`/`f`（不是 `true`/`false`），排障 grep 请用 `t`/`f`。
- **L-03（`pg_hba` 规则顺序）**：`mall_app` 的 `scram-sha-256` 规则必须排在所有 `all` 规则**之前**，且不得对 `mall_app`
  使用 `trust`/`password`/`md5`；否则先匹配到的宽松规则会让口令校验形同虚设。部署步骤见 [ops/deploy/README.md](ops/deploy/README.md)。
- **L-04（单一连接角色可切全部 7 个角色）**：`mall_app` 拥有 7 个角色的 `SET` 选项，因此**业务侧必须按已认证身份固定映射角色**
  （买家会话只能 `SET LOCAL ROLE mall_buyer`、商家只能 `mall_supplier`、平台后台只能 `mall_admin` 等），不得由请求参数或
  客户端可控字段决定角色；`mall_command` 仅用于受控的协调事务，不得作为普通请求的默认角色。**角色枚举与 `app.*` GUC 取值
  都必须来自服务端已认证会话主体，不接受客户端指定。**
- **部署侧要点**：迁移执行者权限前提（`NOCREATEROLE` → `permission denied to create role`；有 `CREATEROLE` 但无
  `ADMIN OPTION` → `permission denied to grant role "mall_admin"`；低权限 `CREATEROLE` 可完成迁移但 `mall verify` 必须由
  超级用户执行）、口令注入必须经 stdin 并把 `'` 转义为 `''`、部署脚本固定 `MALL_MIGRATIONS_DIR` 绝对路径——
  均见 [ops/deploy/README.md](ops/deploy/README.md)。
- **verify 基线变化**：角色 8 → 9、成员关系 0 → 7；`role/member` 与三个选项逐条严格比对，grantor 只允许“基线 grantor=基线属主
  且 live grantor 为合法环境角色”这一种差异，多余、缺失、选项被改一律 exit 3。

verify 的目录读取固定在只读事务中 `SET LOCAL search_path = pg_catalog`
且全部 catalog 查询 schema 限定，不受库级 `search_path` 污染；SQL 规范化按词法保留字面量（单引号/E 字符串、
双引号标识符、dollar-quoted 函数体）内空白。**禁止**在预发/生产执行 `mall verify`。

基线清单只读再生成（人工复核后提交，不接 CI 自动改写）：

```bash
# 对以测试超级用户完成 0001 与 0002 迁移的隔离 PG17 库执行（仅 SELECT，不写库、不写仓库文件）
# PGHOST=<Unix socket 目录> PGPORT=<端口> PGUSER=<测试超级用户> PGDATABASE=<隔离库> \
#   python3 db/verify/regenerate_expected_catalog.py > /tmp/expected_catalog.txt
# 人工 diff/复核后自行覆盖 db/verify/expected_catalog.txt 并提交
```

> 注意：`0001_baseline_v1_3.sql` 会 `CREATE ROLE` 7 个集群级角色且无 `IF NOT EXISTS`；
> 同一 PostgreSQL 集群内第二次建 mall 库必然失败，请为每个环境/每个测试用例启动独立临时集群。

## 4. 跑测试

```bash
# Rust：fmt / 全目标 clippy / workspace 全部测试（含真库迁移与 verify 集成测试，缺库判失败）
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked

# 前端：生成物一致性 / 类型 / lint / Vitest / 生产构建
cd web
pnpm gen:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

`cargo test --workspace --locked` 中的 `tests/migrate.rs` 与 `tests/verify.rs` 会为每个用例通过
`initdb` / `pg_ctl` 自建私有临时 PostgreSQL 17 集群（Unix socket、关闭 TCP，退出停库清理），
因此需要 `initdb`、`pg_ctl`、`psql`、`pg_dump` 在 `PATH` 中。

## 5. 跑门禁

```bash
# 与 CI 对齐的本地总门禁（前端全链路 + Rust fmt/clippy/test + 嵌入字节校验）
bash ops/ci/web-check.sh

# 单独执行：
bash ops/ci/check-baseline.sh          # docs/baseline 只读镜像与 SHA256SUMS 校验
cd web && pnpm gen:check               # OpenAPI 类型 / 令牌生成物漂移检查
cd web && pnpm build                   # 生成 web/dist
cargo build -p mall --locked           # 构建期嵌入 web/dist
bash ops/ci/check-embedded.sh target/debug/mall web/dist
```

- CI 平台为 GitHub Actions：`.github/workflows/ci.yml` 四组作业——前端、Rust、基线与契约校验、嵌入校验；
  工作流中每个需要数据库的作业各自声明独立的 `postgres:17` service container。
- 可用 `actionlint` 静态校验工作流 YAML 与表达式（本沙箱未预装时可用等价 YAML/表达式校验，但不得声称流水线已真跑）。
- 性能压测仅提供 `ops/perf/k6/` 脚本骨架与冻结口径说明；**本轮不执行压测、不产出性能结论**。

## 6. 常见故障

| 现象 | 原因与处理 |
|---|---|
| `mall migrate` 报 `refusing to connect to "127.0.0.1"` | 本构建无 TLS，只接受 Unix socket；把 `PGHOST` 设为 socket 目录绝对路径，或改用隔离临时集群。 |
| `initdb: command not found` / 测试报缺 `initdb`、`pg_ctl`、`psql` | PostgreSQL 17 客户端/服务端不在 `PATH`；Debian 包通常在 `/usr/lib/postgresql/17/bin`，将其加入 `PATH` 后重试（缺库测试按失败处理）。 |
| 同集群建第二个 mall 库报 `role "mall_buyer" already exists` | `0001` 的 7 个角色是集群级对象且无 `IF NOT EXISTS`；停止复用旧集群，启动全新临时集群。 |
| `cargo test` 报 `solution ... requires the locked` / 依赖变更 | 不要放宽 `--locked`；本仓库依赖由 `Cargo.lock` 冻结，新增生产依赖需先评审。 |
| `pnpm install` 用了非预期镜像源 | 环境变量 `NPM_CONFIG_REGISTRY` 优先级高于 `web/.npmrc`，会覆盖项目固定源；取消该环境变量后 `cd web && pnpm config get registry` 应为 `https://registry.npmjs.org/`（`web/tests/npmrc-registry.test.ts` 已覆盖两种行为）。 |
| 构建后静态资源 404 / 测试提示 `EMBEDDED=false` | 先 `cd web && pnpm build` 生成 `web/dist`，再重新 `cargo build -p mall`（`build.rs` 会重新嵌入）。 |
| `mall verify` 退出码 3（catalog mismatch） | 目标库与 `db/verify/expected_catalog.txt` v4 基线不符（表/列/约束/策略/索引/触发器/函数/属主/表级列级函数 schema ACL/全非系统角色及属性/成员关系/default ACL）；对比 stderr 的 `missing/unexpected/changed` 清单，确认是否改过对象、新建/改动角色或用了旧库。owner 别名仅在 live 全部对象属主一致等于同一个合法执行者角色时启用，不能靠单对象改名或授权计数中性绕过。 |
| `mall verify` 退出码 1 且提示 `B2B-Verify.sql script failed` | 目标库为空库或未完成 `mall migrate`；或 verify 使用了非超级用户连接（脚本按 B.3 要求测试超级用户；低权限迁移执行者同用户运行会在 `row-level security policy for table "users"` 处失败）。先完成迁移，再以测试超级用户执行 verify。 |
| `pnpm test` 中构建内联测试失败 | `hosts.ts` 必须只显式读取三个 `VITE_*_HOST` 键；不要把整个 `import.meta.env` 作为默认参数传回。 |
