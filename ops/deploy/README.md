# 部署说明（应用连接角色 `mall_app` · 迁移 0002）

本文件只列**约束性要求**，不提供可执行脚本。口令注入流程属后续部署任务（见第 7 节），
须在真实环境由运维岗主导、安全岗专项验收；仓库与迁移内不得出现任何口令。

## 1. 口令

- `mall_app` 的口令**只能由部署侧从受控密钥服务注入**；迁移与仓库内不得有任何口令（0002 以 `PASSWORD NULL` 创建 `mall_app`）。
- 本阶段（I1-02）**不提供注入脚本**：注入流程属部署任务，不在本次范围内。
- 报告、日志、CI 输出中只写“已注入 / 未注入”，不得回显口令。

## 2. `pg_hba` 认证规则

- `mall_app` 的专用认证规则必须是 `scram-sha-256`，且必须排在**所有 `all` 规则之前**（`pg_hba.conf` 自上而下匹配，
  先命中宽松规则即绕过口令校验）。
- 禁止对 `mall_app` 使用 `trust` / `password` / `md5`；禁止出现排在专用规则之前的 `all` 宽松项。
- 变更后须复核实际生效顺序并由 DBA 复核。

## 3. 迁移执行者权限前提（实测）

| 执行者 | `mall migrate`（全新库） | 说明 |
| --- | --- | --- |
| `NOCREATEROLE` 用户 | **rc=1**：`permission denied to create role` | 无法创建 `mall_app` |
| 有 `CREATEROLE` 但对业务角色无 `ADMIN OPTION` | **rc=1**：`permission denied to grant role "mall_admin"` | 无法授予 7 条成员关系 |
| 低权限 `CREATEROLE`（0001 自动成员关系使其对 7 个业务角色持 ADMIN） | rc=0 | 可完成迁移；但 `mall verify` **必须由超级用户执行**（低权限跑 verify rc=1） |
| 超级用户 | rc=0 | 推荐 |

- 预存在 `mall_app` 时，口令校验的真实判据是**执行者对 `pg_catalog.pg_authid` 有 SELECT 权限**（不是“执行者是不是超级用户”）；
  没有该权限的执行者遇到预存在 `mall_app` 会直接失败（fail-closed：无法证明该角色无口令）。

## 4. `mall verify` 红线

- 预发与生产**禁止**执行 `mall verify`；迁移验收只在隔离库做空库初始化与带数据升级两项。
- 隔离验收口径：`mall migrate` → `mall verify`（超级用户执行，exit 0，角色 9、成员关系 7）。

## 5. 谁能持有 `mall_app`（精确口径）

- 0002 只接受一种持有者行：PostgreSQL 在 `CREATE ROLE` 时自动授予**创建者**的那一行，四元组必须精确为
  `member = 本次迁移执行者`、`grantor = 初始超级用户（OID 10）`、`admin_option = t`、`inherit_option = f`、`set_option = f`；
  并且**执行者不得是初始超级用户**（初始超管执行 `CREATE ROLE` 产生 0 条持有者行，故其执行迁移时任何持有者行都必须拒绝，
  含显式自授的 `t` / `f` / `f` 形态）。
- 其它任何持有者（外部 `CREATEROLE` 抢注并持 ADMIN、初始超管本人或他人被显式 `GRANT mall_app TO …`）一律 fail-closed：
  `mall migrate` exit 1、整事务回滚、不写版本行、状态快照零变化。
- `mall_app` 已持有的成员关系必须已符合（7 个业务角色、`admin_option = f` / `inherit_option = f` / `set_option = t`、
  grantor 为本次执行者或初始超级用户），授予后恰好 7 条；多余行、多 grantor 残留行、选项不符一律失败。
- 报错文本中的布尔按 PG 实际渲染为 `t` / `f`（**不是** `true` / `false`），排障 grep 请用 `t` / `f`。典型报错：
  `refusing to grant mall business roles to "mall_app": role outsider holds membership in mall_app (grantor=trae, admin_option=t, inherit_option=f, set_option=f)`；
  `refusing to adopt pre-existing role "mall_app": a password is already set; 0002 requires rolpassword IS NULL`；
  `refusing to adopt pre-existing role "mall_app": attribute deviates from the 0002 baseline (rolinherit=f)`；
  `assertion failed: mall_app must hold exactly 7 role memberships, found 8`。

## 6. 应用侧与部署脚本约束

- **角色枚举与 `app.*` GUC 取值必须来自服务端已认证会话主体**，不得由客户端参数（Query / Header / Body / Cookie /
  GraphQL 变量等）决定；缺失或未认证必须拒绝请求，不得回退到 `mall_command` 或任何默认角色。
  `mall_command` 仅用于受控的跨表协调事务（其 `coordinated` 策略 `USING(true)` 会看到全量行）。
- 部署脚本必须显式设置 `MALL_MIGRATIONS_DIR` 为**绝对路径**（默认按当前工作目录解析相对路径，容易指到错误目录）。
- 每个请求/事务内使用 `SET LOCAL ROLE <角色>` 与 `SET LOCAL app.*` 上下文，事务结束自动复位；连接池不得跨请求保留角色。
- 重放口径：**“脚本重放零变更”只在口令注入之前成立**；注入口令后手工重放 0002 会按设计拒绝
  （`a password is already set`），需要重跑请用 `mall migrate`（已登记版本直接 up to date，不会重放脚本）。

## 7. 后续部署任务承接要求（口令注入脚本）

口令注入脚本移入后续部署任务；承接时**必须**解决以下五项（Security-01 实测四项 + Security-02 L-R3-2）：

1. **日志与统计视图泄露**：`log_statement='ddl'`、`log_min_duration_statement=0` 与 `pg_stat_statements`
   （后者 `pg_read_all_stats` 角色即可读明文）三处都会记录口令，仅靠 `SET log_min_error_statement='panic'` 挡不住。
2. **退出码被吞**：脚本末尾的 `unset` 会吞掉 `psql` 退出码，`ALTER ROLE` 失败时脚本仍 rc=0——新口令登不上而旧口令继续有效，
   密钥轮换失败会被当成成功。
3. **`standard_conforming_strings` 反斜杠**：`off` 时反斜杠结尾的口令会吞掉引号并在 stderr 回显明文；
   两个反斜杠还会折叠成一个，造成**静默口令损坏**。
4. **预检权限表达式非法**：`pg_has_role('mall_app', 'ADMIN')` 在 PG 17.12 **仅接受 `USAGE` / `MEMBER` / `SET`
   加可选 `WITH ADMIN OPTION`**（如 `'MEMBER WITH ADMIN OPTION'`）；`'ADMIN OPTION'`、`'MEMBER WITH SET OPTION'`
   等形式同样报 22023（非法）；
   且 `SET log_min_error_statement` 是超级用户专属 GUC，非超级用户分支根本走不通。
5. **`read -r -s` 在 `set -e` 下静默失败**（Security-02 L-R3-2）：密钥命令输出无尾换行时 `read` 返回 1，
   脚本在 `set -e` 下提前退出——口令未发送（零泄露），但注入会被静默跳过且不留失败信号。

该脚本须在真实环境由运维岗主导、安全岗专项验收（真实密钥服务、生产 GUC 配置、真实 `pg_hba`），不在 I1-02 范围内。

## 8. 变更与签核

- 变更 `mall_app` 的属性、成员关系或 `pg_hba` 顺序都属于权限变更，需独立 DBA 复核 + 双安全 + QA 对同一 SHA 签核。
- 出现 `refusing to adopt pre-existing role "mall_app"` / `refusing to grant …` / `refusing to continue …` /
  `assertion failed` 时**不得**绕过或手工改库，按 fail-closed 语义排查预存在角色后重新执行。
