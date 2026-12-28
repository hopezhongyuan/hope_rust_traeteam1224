# contracts 冻结数据目录

- 本目录只存放被代码/工具消费的冻结契约副本：`openapi/`、`ui/`、`workflow/`、`checksums/`。
- 错误与事件类型定义落在 `crates/domain`，不新增 `crates/contracts`。
- I0-01 只建立目录骨架；冻结副本与 `docs/baseline/` 的哈希一致性校验由后续契约/CI 任务接入。
- `openapi/i1/`：I1 契约冻结版 v1.0（2026-12-28 冻结，分支 `feat/i1-01-contract`，基线 `main = b1b5332`）。
  含 OpenAPI 子集、清单、相对 BL-1 的偏离登记（`02-OpenAPI-I1.overrides.json`）、逐操作实现约束、
  错误码表、模拟数据与决策清单；校验工具在 `openapi/i1/tools/`，CI 门禁为
  `ops/ci/check-i1-contract.sh`（重建漂移 / 忠实性 / 渲染漂移 / mocks / 校验和与文件清单）。
