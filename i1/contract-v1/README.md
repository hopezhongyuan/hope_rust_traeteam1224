# I1 契约冻结草案（第一阶段）· 交付目录

| 项 | 内容 |
|---|---|
| 交付物 | TRAE-B2B-BL1 B2B 商城 **I1 契约冻结草案**（模块边界 + OpenAPI 契约 + 错误码表 + 模拟数据 + 待确认清单） |
| 共享路径 | `/home/trae/b2b/i1/contract-v1/` |
| 工作区副本 | `/workspace/hope_rust_traeteam1224-5fxfdxwg/i1/contract-v1/`（逐字节相同，仅供下载；未提交、未推送） |
| 契约基线 | BL-1（PRD V1.2 / Architecture V1.2 / Database V1.3 / Workflows V1.1 / API 1.1.0 / UI V1.1）+ `冻结决议.md` v1.0 + `I0-冻结包.md` |
| 代码基线 | `hope_rust_traeteam1224` main = `3bacb13b7dae9376852223ee7248f29b73a987ec`（只读核对，未改动） |
| 编制 / 日期 | Architect-01 / 2026-12-28 |
| 性质 | **草案**，待用户拍板（`05-待确认清单.md` P0 共 11 项阻塞 I1 开工） |

## 阅读顺序

1. `00-I1-契约冻结草案.md` — 范围与判定理由、冻结口径、与 I0 已落地模型的一致性核对、关键结论、门禁、风险
2. `01-模块边界.md` — 分层职责、模块与表归属、依赖方向、跨模块调用、事务边界、数据库角色与授权矩阵、进程内任务、禁止事项
3. `02-OpenAPI-I1.json` — I1 的 56 个操作（BL-1 只读抽取，字段零改写）；`02-接口清单.md` 为逐操作契约与实现约束
4. `03-错误码表.md` — 错误体结构、I0 入口层码、I1 业务码（42 个）、命名空间与兼容规则、六类样例
5. `04-模拟数据.md` + `mocks/` — 前端联调固定样例（34 成功 + 17 错误）
6. `05-待确认清单.md` — 30 个决策点（P0 11 / P1 14 / P2 5）

## 自校验（本次已实跑，全部退出码 0）

```bash
# 1) 从 BL-1 重新抽取 I1 子集（可复现）
python3 tools/build_i1_openapi.py /home/trae/b2b/source/extracted/TRAE-B2B-BL1/BL-1 \
        02-OpenAPI-I1.json 02-OpenAPI-I1.manifest.json

# 2) 校验子集忠实性：范围、逐字段相等、无悬空引用、计数与元数据
python3 tools/check_i1_subset.py /home/trae/b2b/source/extracted/TRAE-B2B-BL1/BL-1 \
        02-OpenAPI-I1.json 02-OpenAPI-I1.manifest.json

# 3) 渲染逐操作清单（禁止手改 02-接口清单.md）
python3 tools/render_endpoint_table.py 02-OpenAPI-I1.json 02-接口实现约束.json 02-接口清单.md

# 4) 校验模拟数据符合契约 schema，且错误码在码表中
python3 tools/check_mocks.py 02-OpenAPI-I1.json mocks 03-错误码表.md 02-接口实现约束.json
```

## 边界与限制

- 本轮**只产出文档与契约文件**：未改业务代码、未新增依赖、未合并、未推送、未部署、未触发远程 CI、未接触生产数据与密钥。
- `02-OpenAPI-I1.json` 为 BL-1 的**只读子集**（56 操作 / 49 路径 / 61 schema / 5 参数 / 8 响应 / 4 securityScheme），未新增、删除或改写任何字段、枚举、示例与 `x-*` 扩展；根对象仅追加 `x-i1-subset` 元数据。
- 错误码表中的 I1 业务码属**契约补充**（BL-1 `Problem.code` 只给 6 个示例，未穷举）；与 I0 已落地的 `Problem` 结构逐字段对齐。
- 模拟数据全部为合成数据；金额为整数美分；时间为 UTC；不得替换为真实主体或凭证。
- 未产出 YAML 等价副本（沙箱无 YAML 工具链）；JSON 为权威（Baseline §01 声明 json 与 yaml 等价）。
- `tools/` 下脚本只读输入、只写指定输出，用于复现与门禁；不含业务逻辑。
