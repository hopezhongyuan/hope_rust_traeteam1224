# I1 契约冻结版 v1.0 · 交付目录

| 项 | 内容 |
|---|---|
| 交付物 | TRAE-B2B-BL1 B2B 商城 **I1 契约冻结版 v1.0**（模块边界 + OpenAPI 契约 + 覆盖登记 + 错误码表 + 模拟数据 + 决策清单） |
| 契约版本 | `I1-契约 v1.0`，冻结日期 **2026-12-28** |
| 共享路径 | `/home/trae/b2b/i1/contract-v1/` |
| 仓库落仓路径 | `hope_rust_traeteam1224` 分支 `feat/i1-01-contract` → `contracts/openapi/i1/`（与本目录逐字节相同） |
| 契约基线 | BL-1（PRD V1.2 / Architecture V1.2 / Database V1.3 / Workflows V1.1 / API 1.1.0 / UI V1.1）+ `冻结决议.md` v1.0 + `I0-冻结包.md` |
| 代码基线 | `hope_rust_traeteam1224` main = `b1b5332fd1a1416422b0cbbe33902e2522791dff` |
| 编制 / 日期 | Architect-01 / 2026-12-28 |
| 性质 | **已冻结**：P0 11 项 + P1 14 项已逐项写明最终决策；P2 5 项保持待定/观察（`05-待确认清单.md`） |

> 文件名保留草案期命名（`00-I1-契约冻结草案.md`、`05-待确认清单.md`）以保持引用与历史可追溯；状态以各文件表头为准。

## 阅读顺序

1. `00-I1-契约冻结草案.md` — 范围与判定理由、冻结口径、与 I0 已落地模型的一致性核对、关键结论、门禁、风险（内容为冻结版 v1.0）
2. `01-模块边界.md` — 分层职责、模块与表归属、依赖方向、跨模块调用、事务边界、数据库角色与授权矩阵、进程内任务、禁止事项
3. `02-OpenAPI-I1.json` — I1 的 56 个操作（BL-1 抽取 + 已登记覆盖）；`02-OpenAPI-I1.overrides.json` 为相对 BL-1 的全部偏离（`OV-01`…`OV-03`，Q-30）；`02-接口清单.md` 为逐操作契约与实现约束
4. `03-错误码表.md` — 错误体结构、I0 入口层码、I1 业务码（42 个）、命名空间与兼容规则、六类样例
5. `04-模拟数据.md` + `mocks/` — 前端联调固定样例（34 成功 + 18 错误）
6. `05-待确认清单.md` — 30 个决策点（P0 11 已冻结 / P1 14 已冻结 / P2 5 待定）

## 自校验（CI 作业 `contract-i1` 执行；本地在仓库根目录执行）

```bash
D=contracts/openapi/i1

# 1) 从 BL-1 + 覆盖登记重新抽取 I1 子集（可复现，产物须与落仓文件逐字节一致）
python3 $D/tools/build_i1_openapi.py docs/baseline/BL-1 \
        $D/02-OpenAPI-I1.json $D/02-OpenAPI-I1.manifest.json $D/02-OpenAPI-I1.overrides.json

# 2) 校验子集忠实性：范围、逐字段相等、组件逐字段相等、无悬空引用、计数、覆盖登记与元数据
python3 $D/tools/check_i1_subset.py docs/baseline/BL-1 \
        $D/02-OpenAPI-I1.json $D/02-OpenAPI-I1.manifest.json $D/02-OpenAPI-I1.overrides.json

# 3) 渲染逐操作清单（禁止手改 02-接口清单.md）
python3 $D/tools/render_endpoint_table.py $D/02-OpenAPI-I1.json $D/02-接口实现约束.json $D/02-接口清单.md

# 4) 校验模拟数据符合契约 schema，且错误码在码表中
python3 $D/tools/check_mocks.py $D/02-OpenAPI-I1.json $D/mocks $D/03-错误码表.md $D/02-接口实现约束.json

# 5) 校验和门禁
(cd $D && sha256sum --strict -c SHA256SUMS.txt)
```

CI 入口：`ops/ci/check-i1-contract.sh`（在临时目录重建并与落仓文件比对，漂移即失败；全部步骤 fail-closed）。

## 边界与限制

- 本轮**只产出文档与契约文件**：未改业务代码、未改 `db/migrations`、未新增依赖、未合并 `main`、未部署、未接触生产数据与密钥。
- `02-OpenAPI-I1.json` 为 BL-1 的 I1 子集（56 操作 / 49 路径 / 61 schema / 5 参数 / 8 响应 / 4 securityScheme）；除 `02-OpenAPI-I1.overrides.json` 登记的 3 条偏离（Q-30 请求号口径）外，未新增、删除或改写任何字段、枚举、示例与 `x-*` 扩展；根对象仅追加 `x-i1-subset` 元数据。
- 错误码表中的 I1 业务码属**契约补充**（BL-1 `Problem.code` 只给 6 个示例，未穷举）；与 I0 已落地的 `Problem` 结构逐字段对齐。
- 模拟数据全部为合成数据；金额为整数美分；时间为 UTC；不得替换为真实主体或凭证。
- 未产出 YAML 等价副本（沙箱无 YAML 工具链）；JSON 为权威（Baseline §01 声明 json 与 yaml 等价）。
- `tools/` 下脚本只读输入、只写指定输出，用于复现与门禁；不含业务逻辑；`tools/i1_overrides.py` 为 build 与 check 共用的覆盖施加器。
