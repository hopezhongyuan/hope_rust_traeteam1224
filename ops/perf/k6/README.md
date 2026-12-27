# k6 性能压测脚本骨架（I0-04）

本目录只提供**脚本骨架与口径说明**，供后续候选版本在隔离环境执行。
**本轮（I0-04）不执行任何压测，不产出任何性能结论。**

## 冻结口径（`I0-冻结包.md` C.3 第 6 项 / Architecture §11 / Plan §09 / PRD N01）

| 场景 | 持续时长 | 速率 | P95 目标 | 错误率 |
|---|---|---|---|---|
| 商品读取 `product-read.js` | 30 分钟 | 2,000 QPS | ≤ 200 ms | 非预期错误率 < 0.1% |
| 搜索 `search.js` | 30 分钟 | 300 QPS | ≤ 500 ms | 非预期错误率 < 0.1% |
| 建单 `order-create.js` | 30 分钟 | 100 TPS | ≤ 500 ms | 非预期错误率 < 0.1% |
| 混合 `mixed.js` | 60 分钟 | 商品 1,000 QPS / 搜索 150 QPS / 建单 50 TPS | 200 / 500 / 500 ms | 非预期错误率 < 0.1% |

补充约束（执行前核对）：连接上限 200、每实例 40（常规 28 + 后台与回调 8 + 任务 4）；
建单按**唯一已提交订单**计数；测试对象只能是候选镜像在隔离环境的部署，**禁止压测真实/生产环境**。

## 脚本清单

- `product-read.js`：`GET /api/v1/products/{id}`，2,000 QPS 恒定到达率。
- `search.js`：`GET /api/v1/products?q=…&limit=20`，300 QPS。
- `order-create.js`：`POST /api/v1/orders`，100 TPS；每请求独立 `Idempotency-Key`。
- `mixed.js`：三个独立 `constant-arrival-rate` 场景并发（1,000 / 150 / 50），60 分钟。

## 可配置环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `BASE_URL` | `http://buyer.localhost:8080` | 候选环境入口（按 Host 隔离，默认买家端） |
| `PRODUCT_IDS` | 占位 UUID 列表 | 需替换为合成种子中的真实商品/发布 ID |
| `SEARCH_QUERY` | `steel` | 搜索关键词 |
| `ORDER_BODY` | 占位 JSON | 需替换为可用 `preview_id` 与真实建单请求体 |
| `K6_DURATION` | `30m` | 单项场景时长 |
| `K6_MIX_DURATION` | `60m` | 混合场景时长 |

## 当前状态与限制

- 脚本只声明场景与阈值，**尚未针对真实业务接口联调**（I0 阶段业务接口仍为占位）；
  正式压测前需按候选版本的 OpenAPI 与种子数据补齐请求体、认证 Cookie/CSRF 头与数据准备步骤。
- 建单场景需要预置买家登录态与 `checkout_previews`；`ORDER_BODY` 中的 ID 为占位。
- 阈值按冻结口径写入 `thresholds`；k6 退出码非零即视为不达标。严禁在脚本里降低阈值以过门禁。
- 结果记录须包含：负载模型、吞吐、P95/P99、错误率、一致性结果（含唯一已提交订单数）与 UTC 时间。
