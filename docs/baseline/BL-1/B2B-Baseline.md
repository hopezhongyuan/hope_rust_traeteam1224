# 海外 B2B 采购商城 · BL-1 开发基线
适用采购商 PC/H5、商家 PC、平台 PC 及支付通知。设计冻结，供开发、联调和测试编排使用。生产发布另行验收。

## 01　版本与变更控制
| 领域 | 版本与主文件 | 裁决范围 |
|---|---|---|
| 产品 | B2B-MVP-PRD V1.2 | MVP 范围、交易责任和角色 |
| 架构 | B2B-Architecture V1.2 | Rust mall 单程序、实例及事务边界 |
| 数据 | B2B-Database V1.3 | Dictionary 与 Schema.sql 为存储依据 |
| 流程 | B2B-Workflows V1.1 | Transitions.csv 的动作、前置条件和状态 |
| 接口 | B2B-API-Guide 1.1.0 | OpenAPI.json 与 yaml 等价，路径仍为 /api/v1 |
| 体验 | B2B-UI-UX V1.1 | UI-API.csv、Tokens、Preview，预览仅作演示 |

每个实例运行同一 mall 二进制，三端、回调、异步任务共进程。只横向复制完整实例。禁止微服务、独立业务任务部署及模块间网络调用。请求跨实例竞争由 PostgreSQL 事务、约束及幂等记录仲裁。

按页面编号查 UI-API，再按 operationId 查 API-Catalog 和 OpenAPI；状态规则关联 API-Trace、Transitions，存储映射见数据库末章。受权限限制的响应不得直接序列化整行。出现冲突时暂停受影响动作，按上表归属确认决策，同步修订依赖文件、示例与校验，重新出包。历史 ZIP 不参与开发。

## 02　跨文档审查与回归要求
| 功能 | 数据库事实与计算 | 接口、页面与限制 |
|---|---|---|
| 商品及店铺 | stores.id、profile、routes、offers 与商品发布版；order_lines.description 存 sku 摘要 | Product.store_id、ship_from，Store.verification_scope；CartLine、PricedLine 返回 sku。B04/B05/B10/B17 |
| 报价 | inquiry_lines.locked_price 与 orders.quote_id | Inquiry.locked_lines、order_id、Quote.order_id；B14/B15/S13 不从当前公开价还原 |
| 入驻与包装 | applications.business_profile、revisions.content、offers.spec | Apply.business_profile，Draft.packaging_notes，OfferInput.packing；S03/S08 新 SKU 用 initial_stock 一次写 initial 流水 |
| 售后 | cases.requested_parts、refunds、return_checks | Order.refundable、Case.requested_parts、return_balances；B19/S16/S17 重新核额、核数量 |
| 银行 | receipts.reference、payer_cipher、maker_id、evidence_ids；collection_changes | Transfer.payer_name 加密入库，Receipt.payer_mask、证据引用；A13/A18 显示前后掩码，证据不足禁止审批 |
| 结算 | orders.reconciliation_id、statement_imports、differences、凭证和冻结 | A20 查询 /admin/orders?settlement_eligible=true；SellerOrder.settlement_check 仅财务可读；A21 用 ImportStatus.reconciled_at |
| 复核与导入 | approvals、collection_changes、statement_imports | A16、A18、A21 按记录 ID 查证。申请、导入及对平分别验证 |
| 导航与待办 | members、stores、notifications.target_path、事件时间 | Session.stores、Notice.target_path、Count.filter；B13 按 bucket，S11 按 overdue/sort，A02 仅允许已授权筛选 |

迁移前停写和备份。V1.2 原有直购订单允许 preview_id 为空，新直购必须绑定有效试算。旧询价、证件、分项、收款证据、批次关联不足时人工补证，禁止伪造历史或将未知金额转为零。按原单关联还原后方可重开结算任务。

新增四表强制 RLS。mall_command 负责受控事务。买家只读本人试算，财务只读审批、账户变更及导入记录；终端无直接写权。真实外部证据、审批权限、对平覆盖度、支付路由及版本匹配由 Rust 在事务内复核，不能仅依赖外键。


## 03　验证记录与交付边界

- 使用 PGlite 分别执行新建库、V1.2 空库升级及带样本升级。比对目录及样本保留，核对 70 张业务表、571 个字段、强制行级安全。使用 B2B-Verify.sql 复检。
- OpenAPI 结构及示例校验，180 条路径、204 个操作、193 个模型。状态矩阵 150 行，按规则关联接口与内部处理。UI 254 行映射含复用与回调边界，行数不等于页面数。离线浏览器可检索契约。
- 新库仅运行 Schema，再执行 Verify。存量库先备份并在副本演练，V1.1 先升 V1.2，再运行 Upgrade-v1.2-v1.3。失败停止切流，回滚未提交事务，已提交则恢复备份并核对外部流水。禁止直接覆盖旧库。

### 开发后必须验证

1. 在目标 PostgreSQL 上以真实角色隔离买家、商家、财务和命令权限。跨店查询不泄露，越权写入无副作用。
2. 用两个完整 mall 实例同时提交同一试算、争抢末件库存、重复投递支付通知。分别核对唯一订单、非负库存、单次入账及宕机重试。
3. 同人复核、证据不全、部分解冻、未对平、超额退款和重复出款均须阻断。核对拒绝前后余额、状态及审计记录。
4. 在采购商 PC/H5 及两套后台按页面矩阵联调，覆盖弱网重试、切店、过期版本及旧记录空值。支付渠道确定后另验真实签名、退款与对账。

以上四项为实施验收要求。当前隔离验证不能证明生产并发能力、渠道可用性或真机体验。
