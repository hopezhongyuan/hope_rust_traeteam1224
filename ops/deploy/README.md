# 部署说明（应用连接角色 `mall_app` · 迁移 0002）

本文件是 `db/migrations/0002_app_role_memberships.sql` 的部署侧配套说明。仓库与迁移**不含任何口令**，
所有密钥只走受控密钥服务。

## 1. 迁移与角色

- `mall migrate` 应用 0001 + 0002；0002 创建 `mall_app`（`LOGIN PASSWORD NULL`，属性最小化）并建立 7 条
  `mall_* → mall_app` 成员关系（`admin_option=false`、`inherit_option=false`、`set_option=true`）。
- 0002 是 fail-closed 的：`mall_app` 已存在且无法证明干净（属性漂移、已设口令、有角色设置、**任何角色持有
  `mall_app` 的成员关系**、已持有不符合预期的成员关系、多 grantor 残留行）时，`mall migrate` 以 **exit 1** 失败并
  整事务回滚，**不写版本行**。因此禁止手工预创建 `mall_app`，也禁止手工 `GRANT mall_app TO <任何角色>`。
- 预存在角色的口令校验需要读取 `pg_authid`：由超级用户执行迁移时逐项校验；非超级用户执行者遇到预存在的
  `mall_app` 会直接失败（无法证明无口令）。

### 1.1 迁移执行者权限前提（实测）

| 执行者 | `mall migrate`（全新库） | 说明 |
| --- | --- | --- |
| `NOCREATEROLE` 用户 | **rc=1**：`permission denied to create role` | 无法创建 `mall_app` |
| 有 `CREATEROLE` 但对业务角色无 `ADMIN OPTION` | **rc=1**：`permission denied to grant role "mall_admin"` | 无法授予 7 条成员关系 |
| 低权限 `CREATEROLE`（0001 自动成员关系使其对 7 个业务角色持 ADMIN） | rc=0 | 可完成迁移；但 `mall verify` **必须由超级用户执行**（低权限跑 verify rc=1） |
| 超级用户 | rc=0 | 推荐；预存在 `mall_app` 时也只有超级用户能校验口令 |

### 1.2 报错示例（PG 实际渲染；布尔为 `t`/`f`，**不是** `true`/`false`）

排障 grep 请用 `t`/`f`（例如 `admin_option=t`），用 `true` 会漏。

```
ERROR:  refusing to grant mall business roles to "mall_app": role outsider holds membership in mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=f)
ERROR:  refusing to continue: mall_app already holds a non-conforming membership mall_buyer -> mall_app (grantor=zz_second_grantor, admin_option=t, inherit_option=t, set_option=t)
ERROR:  refusing to adopt pre-existing role "mall_app": attribute deviates from the 0002 baseline (rolinherit=f)
ERROR:  refusing to adopt pre-existing role "mall_app": attribute deviates from the 0002 baseline (rolconnlimit=5)
ERROR:  refusing to adopt pre-existing role "mall_app": a password is already set; 0002 requires rolpassword IS NULL
ERROR:  refusing to adopt pre-existing role "mall_app": role settings (rolconfig) are not empty
ERROR:  assertion failed: mall_app must hold exactly 7 role memberships, found 8
```

## 2. 口令注入（部署侧唯一动作）

口令**必须经 stdin 传入**（`psql -f -` 或 heredoc），**绝不要**用 `psql -c "ALTER ROLE … PASSWORD '…'"`：
`-c` 会把口令留在 `argv`（`/proc/<pid>/cmdline`）与 shell history 中；口令含单引号时还会因语法错误把明文
带进 stderr 的语句上下文与 PostgreSQL 服务端日志的 `STATEMENT:` 行。

```bash
# 口令从受控密钥服务读入变量，经 stdin（heredoc）传给 psql；scram-sha-256。
# 1) SQL 字面量转义：口令里的 ' 必须写成 ''（否则语法错误并泄露明文）。
# 2) 变量不导出到环境、不落盘、不进日志；执行期间不要 set -x，结束后立即 unset。
read -r -s MALL_APP_PASSWORD < <(secret-service read mall_app/password)
MALL_APP_PASSWORD_SQL=${MALL_APP_PASSWORD//\'/\'\'}

# 权限预检：不满足则**在发送任何含口令的语句之前**退出（失败语句会被 PG 记入日志）。
can=$(psql -X -A -t -h "$PGHOST" -p "$PGPORT" -U "$DEPLOY_USER" -d "$DB" \
  -c "SELECT rolsuper OR (rolcreaterole AND pg_has_role('mall_app', 'ADMIN')) \
        FROM pg_catalog.pg_roles WHERE rolname = current_user")
[ "$can" = "t" ] || { echo "执行者权限不足，放弃注入（未发送任何含口令语句）" >&2; exit 1; }

psql -X -h "$PGHOST" -p "$PGPORT" -U "$DEPLOY_USER" -d "$DB" -v ON_ERROR_STOP=1 <<SQL
SET log_min_error_statement = 'panic';
ALTER ROLE mall_app PASSWORD '$MALL_APP_PASSWORD_SQL';
SQL
unset MALL_APP_PASSWORD MALL_APP_PASSWORD_SQL
```

- `SET log_min_error_statement = 'panic'`：即便语句意外失败，PostgreSQL 也不记录语句文本（防口令落日志）。
- 转义后含 `'` 的口令可正常设置并登录；`standard_conforming_strings=on`（默认）下反斜杠按字面量处理。
- 注入前 `mall_app` 无口令，无法通过口令认证；注入后**必须**立即生效 `pg_hba` 规则（见第 3 节）。
- 不得把口令写入迁移、仓库、CI 日志、部署清单或报告；报告中只写“已注入/未注入”。

### 2.1 重放与重跑（L-02）

- **“脚本重放零变更”只在口令注入之前成立**：注入前用 `psql -f db/migrations/0002_app_role_memberships.sql`
  直接重放是幂等的（零变更）。
- **注入口令后手工重放 0002 会按设计拒绝**：`refusing to adopt pre-existing role "mall_app": a password is already
  set; 0002 requires rolpassword IS NULL`（fail-closed，不写版本行、不改状态）。需要重跑请用 `mall migrate`
  （已登记版本会直接 up to date，不会重放脚本）。

## 3. `pg_hba` 规则（L-03，必须遵守）

`mall_app` 的 `scram-sha-256` 规则必须排在**所有 `all` 规则之前**；`pg_hba.conf` 自上而下匹配，
一旦先命中 `all` 的宽松规则，口令校验即被绕过。

```
# 顺序示例：先专用规则，后通用规则
local   all   mall_app                 scram-sha-256
host    all   mall_app   127.0.0.1/32  scram-sha-256
host    all   mall_app   ::1/128       scram-sha-256
# ……其它规则……
local   all   all                      peer
host    all   all      0.0.0.0/0       reject
```

- 禁止对 `mall_app` 使用 `trust` / `password` / `md5`；禁止出现 `local all all trust` 之类排在专用规则之前的宽松项。
- 改完执行 `SELECT pg_reload_conf();` 并复核 `SHOW hba_file` 对应的实际顺序；变更需与 DBA 复核。

## 4. 应用侧角色映射（L-04，必须遵守）

`mall_app` 对 7 个业务角色都有 `SET` 选项（`INHERIT FALSE`），因此**业务侧必须按已认证身份固定映射角色**：

| 已认证身份 | 允许的 `SET LOCAL ROLE` |
| --- | --- |
| 买家会话 | `mall_buyer` |
| 商家会话 | `mall_supplier` |
| 平台后台会话 | `mall_admin` |
| 财务/结算任务 | `mall_finance` |
| 定时任务 | `mall_jobs` |
| 外部回调 | `mall_callback` |
| 受控协调事务 | `mall_command` |

- **角色枚举与 `app.*` GUC 取值都必须来自服务端已认证会话主体**（会话/令牌主体解析结果），**不接受客户端指定**：
  请求参数、Header、Body、Cookie、GraphQL 变量等任何客户端可控字段都不得决定 `SET LOCAL ROLE` 的目标角色，
  也不得决定 `app.user_id` / `app.buyer_id` / `app.merchant_id` 等上下文取值；缺失或未认证时必须拒绝请求
  （不得回退到 `mall_command` 或任何默认角色）。
- `mall_command` 只用于受控的跨表协调事务，不得作为普通请求的默认角色（其 `coordinated` 策略 `USING(true)` 会看到全量行）。
- 每个请求/事务内使用 `SET LOCAL ROLE <角色>` + `SET LOCAL app.*` 上下文，事务结束自动复位；连接池不得跨请求保留角色。

## 5. 部署脚本约定（L-04）

- 部署脚本必须显式设置 `MALL_MIGRATIONS_DIR` 为**绝对路径**（默认按当前工作目录解析相对路径，容易指到错误目录）：
  ```bash
  export MALL_MIGRATIONS_DIR=/srv/mall/db/migrations   # 绝对路径
  mall migrate
  ```
- 同理固定 `PGHOST`（绝对路径的 Unix socket 目录）、`PGPORT`、`PGDATABASE`、`PGUSER`，并在脚本开头 `set -euo pipefail`。

## 6. 验证与红线

- 预发/生产**禁止**运行 `mall verify`（README §3）；迁移验收只在隔离库做空库初始化与带数据升级两项。
- 验收命令（隔离 PG 17，私有 socket）：`mall migrate` → `mall verify`（超级用户执行，exit 0，角色 9、成员关系 7）。
- 出现 `refusing to adopt pre-existing role "mall_app"` / `refusing to grant …` / `refusing to continue …` /
  `assertion failed` 时**不得**绕过或手工改库，按 fail-closed 语义排查预存在角色后重新执行。
- 变更 `mall_app` 的属性、成员关系或 `pg_hba` 顺序都属于权限变更，需独立 DBA 复核 + 双安全 + QA 对同一 SHA 签核。
