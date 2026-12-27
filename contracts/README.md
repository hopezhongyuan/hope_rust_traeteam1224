# contracts 冻结数据目录

- 本目录只存放被代码/工具消费的冻结契约副本：`openapi/`、`ui/`、`workflow/`、`checksums/`。
- 错误与事件类型定义落在 `crates/domain`，不新增 `crates/contracts`。
- I0-01 只建立目录骨架；冻结副本与 `docs/baseline/` 的哈希一致性校验由后续契约/CI 任务接入。
