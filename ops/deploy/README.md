# 部署说明（应用连接角色 `mall_app` · 迁移 0002）

本文件是 `db/migrations/0002_app_role_memberships.sql` 的部署侧配套说明。仓库与迁移**不含任何口令**，
所有密钥只走受控密钥服务。

## 1. 迁移与角色

- `mall migrate` 应用 0001 + 0002；0002 创建 `mall_app`（`LOGIN PASSWORD NULL`，属性最小化）并建立 7 条
  `mall_* → mall_app` 成员关系（`admin_option=false`、`inherit_option=false`、`set_option=true`）。
- 0002 是 fail-closed 的：`mall_app` 已存在且无法证明干净（属性漂移、已设口令、有角色设置、有人持有 `mall_app`
  的 ADMIN、已持有不符合预期的成员关系、多 grantor 残留行）时，`mall migrate` 以 **exit 1** 失败并整事务回滚，
  **不写版本行**。因此禁止手工预创建 `mall_app`。
- 预存在角色的口令校验需要读取 `pg_authid`：由超级用户执行迁移时逐项校验；非超级用户执行者遇到预存在的
  `mall_app` 会直接失败（无法证明无口令）。

## 2. 口令注入（部署侧唯一动作）

```bash
# 口令从受控密钥服务读入变量，经 stdin（heredoc）传给 psql；scram-sha-256。
# 绝不要用 psql -c "ALTER ROLE … PASSWORD '…'"——口令会留在 argv 与 shell history 中。
# 变量不导出到环境、不落盘、不进日志；执行期间不要 set -x，结束后立即 unset。
read -r -s MALL_APP_PASSWORD < <(secret-service read mall_app/password)
psql -X -h "$PGHOST" -p "$PGPORT" -U <部署超级用户> -d <库> -v ON_ERROR_STOP=1 <<SQL
ALTER ROLE mall_app PASSWORD '$MALL_APP_PASSWORD';
SQL
unset MALL_APP_PASSWORD
```

- 口令必须经 **stdin** 传入（`psql -f -` 或 heredoc），不得出现在命令行参数、环境变量转储、CI 日志或报告里。
- 若口令含单引号等特殊字符，须按 SQL 字面量规则转义；建议使用密钥服务生成的安全字符集口令。
- 注入前 `mall_app` 无口令，无法通过口令认证；注入后**必须**立即生效 `pg_hba` 规则（见第 3 节）。
- 不得把口令写入迁移、仓库、CI 日志、部署清单或报告；报告中只写“已注入/未注入”。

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

- 角色只能由服务端根据已认证身份（会话/令牌主体）决定，**不得**由请求参数、Header、Body 或客户端可控字段决定。
- `mall_command` 只用于受控的跨表协调事务，不得作为普通请求的默认角色（其 `coordinated` 策略 `USING(true)` 会看到全量行）。
- 每个请求/事务内使用 `SET LOCAL ROLE <角色>` + `SET LOCAL app.*` 上下文，事务结束自动复位；连接池不得跨请求保留角色。

## 5. 验证与红线

- 预发/生产**禁止**运行 `mall verify`（README §3）；迁移验收只在隔离库做空库初始化与带数据升级两项。
- 验收命令（隔离 PG 17，私有 socket）：`mall migrate` → `mall verify`（exit 0，`9 roles … 7 role memberships`）。
- 出现 `refusing to adopt pre-existing role "mall_app"` / `refusing to grant …` / `assertion failed` 时**不得**绕过或手工改库，
  按 fail-closed 语义排查预存在角色后重新执行。
- 变更 `mall_app` 的属性、成员关系或 `pg_hba` 顺序都属于权限变更，需独立 DBA 复核 + 双安全 + QA 对同一 SHA 签核。
