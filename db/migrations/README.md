# 数据库迁移目录

- 唯一迁移序列为 `db/migrations/NNNN_<slug>.sql`（4 位连续编号、只追加、不可跳号），不设顶层 `migrations/`。
- 迁移编号由 DBA-01 统一分配；I0-01 只创建本目录与说明，不创建任何编号迁移文件。
- 迁移机制与版本表 `mall_meta.schema_migrations` 见冻结决议 D-03；`0001_baseline_v1_3.sql` 由 I0-02 落地。
