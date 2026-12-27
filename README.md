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
20 函数 / 7 角色 / 70 表 RLS+FORCE / 851 表级授权（含属主显式 ACL）/ 14 列级授权 / 27 函数授权 /
9 schema 授权，含表/函数/schema 属主、列类型与默认值、策略全量表达式、角色属性（NOLOGIN/INHERIT）、
涉及 `mall_*` 的 `pg_auth_members` 成员关系与 `pg_default_acl`）；`1` Verify 脚本执行失败或运行期/清单夹具错误；
`2` 配置错误（缺 `PGHOST` 等，或传入非 Unix socket 主机）；`3` 目录不一致（脚本通过但目录与冻结清单
`db/verify/expected_catalog.txt` 不符，会精确列出策略、授权、属主、索引/触发器/函数、列类型或约束差异；
清单格式 v3 已扩展，**待 DBA-01 复核**）。verify 的目录读取固定在只读事务中 `SET LOCAL search_path = pg_catalog`
且全部 catalog 查询 schema 限定，不受库级 `search_path` 污染；SQL 规范化按词法保留字面量（单引号/E 字符串、
双引号标识符、dollar-quoted 函数体）内空白。**禁止**在预发/生产执行 `mall verify`。

基线清单只读再生成（人工复核后提交，不接 CI 自动改写）：

```bash
# 对已完成 0001 迁移的隔离 PG17 库执行（仅 SELECT，不写库、不写仓库文件）
# PGHOST=<Unix socket 目录> PGPORT=<端口> PGUSER=<迁移执行者> PGDATABASE=<隔离库> \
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
| `mall verify` 退出码 3（catalog mismatch） | 目标库与 `db/verify/expected_catalog.txt` v3 基线不符（表/列/约束/策略/索引/触发器/函数/属主/表级列级函数 schema ACL/角色属性/成员关系/default ACL）；对比 stderr 的 `missing/unexpected/changed` 清单，确认是否改过对象或用了旧库。注意清单记录的属主为基线生成时迁移执行者（`trae`），验证时允许 live owner 等于当前连接用户以适配不同执行者环境。 |
| `mall verify` 退出码 1 且提示 `B2B-Verify.sql script failed` | 目标库为空库或未完成 `mall migrate`；先迁移基线，再在隔离空测试库执行 verify。 |
| `pnpm test` 中构建内联测试失败 | `hosts.ts` 必须只显式读取三个 `VITE_*_HOST` 键；不要把整个 `import.meta.env` 作为默认参数传回。 |
