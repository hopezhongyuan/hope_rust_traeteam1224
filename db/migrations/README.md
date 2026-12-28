# 数据库迁移目录

- 唯一迁移序列为 `db/migrations/NNNN_<slug>.sql`（4 位连续编号、只追加、不可跳号），不设顶层 `migrations/`。
- 迁移编号由 DBA-01 统一分配；I0-01 只创建本目录与说明，不创建任何编号迁移文件。
- 迁移机制与版本表 `mall_meta.schema_migrations` 见冻结决议 D-03；`0001_baseline_v1_3.sql` 由 I0-02 落地。
- `0002_app_role_memberships.sql` 由 I1-02（Q-01，DBA-01）落地：创建应用连接角色 `mall_app`（`LOGIN PASSWORD NULL`，口令由部署侧注入）
  并建立 7 条 `mall_* → mall_app` 成员关系（`admin_option=false`、`inherit_option=false`、`set_option=true`）；脚本幂等、不含事务语句。
  fail-closed：`mall_app` 已存在时逐项校验属性、口令、角色设置、**谁持有 `mall_app`（只允许 PostgreSQL 自动授予创建者的那一行，
  且执行者不得是初始超级用户；任何其它持有者一律拒绝）**、既有成员关系是否符合预期，任何不符即 `RAISE EXCEPTION` 整事务回滚且不写版本行
  （Security-01 H-01/M-01/L-01、DBA-02 / Security-02、QA-01 D-01 整改）；报错文本中的布尔按 PG 实际渲染为 `t`/`f`；
  执行者权限前提见 `ops/deploy/README.md` §3、重放口径见 §6；**口令注入属后续部署阶段任务，本阶段不提供脚本，后续方案须满足
  `ops/deploy/README.md` §7 前置条件。**
