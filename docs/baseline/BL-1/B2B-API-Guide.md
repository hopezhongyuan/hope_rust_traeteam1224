# 海外 B2B 采购商城 REST API 接口规范
V1.1.0　正式开发基线 BL-1　Rust 单体 mall / PostgreSQL　禁止微服务

## 01　契约边界与导航
本规范对齐 PRD V1.2、Rust 单体架构 V1.2、PostgreSQL 设计 V1.3、业务流程 V1.1 及状态矩阵。所有路径共用 /api/v1。一个 mall 程序承载三端、渠道入口及 Tokio 任务。域名前缀和角色用于鉴权，模块之间直接调用 Rust 函数。

| 文件 | 使用方式 |
|---|---|
| B2B-OpenAPI.yaml / .json | 同一契约的两种编码。导入接口工具，查看请求、返回、字段限制、模型引用和示例 |
| B2B-API-Catalog.csv | 按角色、路径、operationId、状态规则和权限定位接口 |
| B2B-API-Trace.csv | 逐条追溯 150 条状态转换，区分 HTTP 触发与进程内处理 |
| B2B-API-Guide.md / .pdf | 阅读跨接口规则、操作顺序、异常与验收。附录按端列出全部路由 |

**规模**　180 条路径，204 个 HTTP 操作，193 个模型。公开与认证 17、共享 7、采购商 39、供应商 51、平台 89、渠道 1。按入口归类，供应商和平台登录计入认证。PC 与 H5 使用同一套采购契约。

**阅读顺序**　先看 02–03 的身份和重试，再按 04–09 联调采购、供应、运营与资金。10 说明回调。11–12 覆盖内部状态、持久化和验收。附录所列路径均省略统一前缀。

**约束层次**　Schema 定义字段及枚举，交易金额、权限、版本和状态转换由命令层再次校验。每个操作带 x-access、x-rules，登录后操作还有 x-permission。规则号取自状态矩阵，例如 B01 表示渠道通知，区别于 PRD 的章节编号。多个规则表示可能分支或同事务联动。

**交付状态**　这是可导入的设计契约，未部署接口。主机由环境提供，模拟渠道与生产协议的差异见第 10 节。暂定字段和存储方案见第 11 节。

## 02　身份、会话与资源范围
建议三个入口各用一个 HTTPS 主机。OpenAPI servers 使用相对地址，前端在本端同源调用。登录后服务端签发本主机的 __Host-mall_buyer、__Host-mall_supplier 或 __Host-mall_admin Cookie，使用 Secure、HttpOnly、Path=/、SameSite=Lax，不设 Domain。GET /session 返回当前身份、权限和 CSRF 令牌，登录及切店后刷新。

| 身份 | 可访问 | 写入限制 |
|---|---|---|
| 游客 | 已审公开商品、供应商、类目、内容 | 注册、登录、令牌验证及重置需限流并检查来源 |
| 买家 | 本人采购、询价、地址和售后 | 邮箱已验证并补齐企业资料。按线路复核准入 |
| 供应商 | 本人申请、当前有效成员所属店铺 | 入驻前仅申请和必要资料。暂停后限制新交易 |
| 平台 | 运营、审核、客服、财务、安全各自职能 | 登录 MFA，逐操作授权。客服不能核款或改支付结果 |
| 渠道 | 指定回调路径 | 独立验签，禁止借浏览器会话发送业务命令 |

**请求头**　已登录的写请求必须传 X-CSRF-Token 并校验 Origin。除注销外，还须传 16–128 位 Idempotency-Key。DELETE 以 If-Match 传带双引号的版本。渠道与匿名认证使用各自保护机制。服务端以 X-Request-Id 返回跟踪号，错误体同号。

**数据库边界**　从已认证会话在事务内设置 app.user_id 和必要的 buyer_id、merchant_id。忽略客户端自报权限。mall_command 为跨表高权限执行角色，只允许已授权命令使用。数据库角色与 HTTP 权限分别校验。切店必须验证用户为有效成员，撤销成员后立即失效。未授权资源按策略返回 404。

**附件与导出**　POST /files 采用 multipart/form-data，每次一个文件。建议联调上限 10 MiB，允许类型按用途白名单配置。扫描结果为 clean 方可引用。上传凭证不等于核款。下载和导出时复核归属、证据用途及当前权限，签发短时链接并审计，敏感资源禁止共享缓存。

## 03　数据表示、分页与故障恢复
请求与响应默认 UTF-8 JSON，成功直接返回类型化资源。UUID 代表内部标识，order_no 用于展示。时间必须带时区，服务端保存 UTC。英语为首版买家界面，客户端按错误码和资源状态本地化。未提供的可选字段省略。只发声明字段，拒绝未知写入字段。

**金额**　USD 以美分整数表示，单价用正十进制字符串、最多四位小数。Rust Decimal 先乘数量再按行四舍五入至美分。示例 100 × 10.5000 加运费 2800 美分，应付 107800 美分。佣金 500 基点即 5%。银行实收保留原币种，首版只能分配同账户同币种足额款。

**分页**　GET 列表默认 limit=20，上限 100。响应包含 items，末页省略 next_cursor。下一次把原值作为 cursor，保持相同筛选与排序。建议默认按 created_at、id 倒序，留言按时间和 ID 正序。from 含起点、to 不含终点。跨身份或篡改的游标返回 400。

| HTTP | 业务含义 | 客户端处理 |
|---|---|---|
| 200 / 201 | 完成查询、命令或创建 | 使用返回资源及新版本，刷新相关列表 |
| 202 | VERIFYING 或 ACCEPTED | 只轮询同源 status_url，禁止改键重复扣款 |
| 400 / 401 | 请求错误或未认证 | 修正参数或重新登录，保留草稿 |
| 403 / 404 | 无权、令牌错误或资源不可见 | 禁止展示其他租户信息 |
| 409 | PRICE_CHANGED、QUOTE_STALE、STOCK_SHORT、VERSION_CONFLICT | 获取差异，重新确认，不能自动接受涨价 |
| 422 | ROUTE_BLOCKED 或业务条件缺失 | 修改线路或补资料，保留其他输入 |
| 429 / 503 | 限流或依赖不可用 | 按 Retry-After 秒数退避，同键重试 |

**幂等**　作用域为主体、操作和请求键。摘要纳入租户、路径参数、规范化内容和上传文件摘要。同键同内容返回首次结果，不同内容返回 409 IDEMPOTENCY_CONFLICT。先重新验证身份和归属。版本检查应在识别有效重放之后。未知结果先查原单或同键重放，切勿盲目换键。

## 04　采购端直购联调
1. GET /products 支持关键词、类目、商家、发货地、MOQ、价格与排序。目的地与市场分开传。仅询价商品没有公开价，按价格过滤时排除。GET /products/{id} 复核公开资格。
2. 登录时恢复游客选择。POST /cart/lines 合并同 SKU，PUT 设置绝对数量。不同颜色分别计价。购物车不占库存。仅允许同一店铺、地址一次结算。
3. POST /checkout/previews 带上当前地址版本。priced 展示金额与可用付款方式。manual 引导运费确认，不能用零代替未知运费。禁运直接 422。
4. 提交下方示例的预览号及版本。订单服务重新计算，逐行预占并保存快照、事件和幂等结果。仅移除已提交且版本未变的购物车行。失败整单回滚。

~~~http
POST /api/v1/orders HTTP/1.1
Content-Type: application/json
Idempotency-Key: buyer-order-example-0001
X-CSRF-Token: <session token>
Cookie: __Host-mall_buyer=<session>

{
  "preview_id": "11111111-2222-4333-8444-000000000004",
  "version": "pr3",
  "method": "online"
}
~~~

**响应**　201 Order。示例 order_no 为 PO-20270110-0001，订单 pending、支付 unpaid、物流 waiting、售后 none。完整响应及直购试算见 OpenAPI 的 examples。不可由买家提交单价、总额、收款账户、佣金或支付状态。

**并发**　服务端以 SKU ID 固定顺序预占。库存不足返回 STOCK_SHORT 和可见库存。锁等待超时不是缺货。两台终端同时提交不同请求键时必须绑定一次性预览消费记录，第二次提交返回已生成订单或明确冲突。依据 orders.preview_id 唯一约束。

## 05　询价、报价与转单
| 场景 | 发起端及请求 | 结果 |
|---|---|---|
| 正式询价 | 买家 POST /inquiries | Q01，supplier。目的地限核价必要字段 |
| 运费确认 | 同一路径，purpose=freight，携带 preview_id | 锁定原 SKU、数量、单价，禁止特批 |
| 留言 | 双方各自入口 POST /inquiries/{id}/messages | 不改变当前指针、价格和有效期 |
| 报价 | 商家 POST /supplier/inquiries/{id}/quotes | Q02 或 Q03，buyer，生成不可变版本 |
| 改价请求 | 买家 /renegotiate | Q04，清指针并开启新轮次 |
| 过期重报 | 买家 /reopen | Q07，重置响应计时 |
| 拒绝或撤回 | 双方 /reject，买家 /withdraw | Q08、Q09，仅各自允许的原状态 |
| 接受 | 买家 POST /quotes/{id}/accept | Q05，converted，201 返回唯一订单 |

**版本语义**　报价创建的 version 是 Inquiry.version 并发令牌，round_no 是 V1.2 响应轮次。商家更新已有报价时传 previous_quote_id。接受时路径为不可变报价 ID，正文 version 为该报价的整数序号。独立核对地址版本、最新指针和服务端截止时刻。

~~~json
{
  "version": 1,
  "address_id": "11111111-2222-4333-8444-000000000002",
  "address_version": "a2",
  "method": "bank"
}
~~~

报价建议有效 7 天，24 小时提醒，72 小时运营跟进。截止当刻即不可接受。普通协商价优先于公开价；运费确认的公开价变动须重新试算。转单时同一事务完成 Q05、O01、P01、H01、C01、L01 及逐行 I01。接受失败不残留订单。转单后取消不复活报价。历史报价单与采购订单由 document 路径获取英文快照。

## 06　支付、关单与银行核款
**下单方式固定**　POST /orders/{id}/payments 的 method 必须与订单一致。在线返回 HostedPayment，银行返回 BankPayment，由 method 区分。不得把 hosted checkout 的浏览器跳转当作到账。页面刷新通过 GET /orders/{id} 读取结果。

| 条件 | 下一步 | 禁止动作 |
|---|---|---|
| 在线支付 | 创建唯一尝试，事务提交后调渠道 | 未知结果不得发起第二笔 |
| 客户取消或在线超时 | O02，202。查关所有尝试，复核后 O03 或 O04 | 未查清不得释放预占 |
| T/T 银行指引 | 展示核准受益人、附言、币种、金额和期限 | 不展示其他订单账户 |
| 上传水单 | /transfer-proof 只登记证据，查询订单 | 禁止据此发货 |
| 财务录入 | POST /admin/transfers 记录可验证流水 | 相同账户和交易号不得重复入账 |
| 双人复核 | POST /admin/transfers/{id}/verify | 拒绝自审、差额分配及重开关单 |
| 异常款 | /admin/receipts/{id}/returns 及专用 retry | 不得与已分配订单退款混用 |

**核款路径**　transfers 的 id 是实收 receipts.id。maker_id 与原登记及审计核对，checker_id 只能取当前财务会话。核验账户、付款方、附言、币种和金额。短款、多款、无附言、重复实收、迟到款均入异常队列。复核通过后 R02、O03、P05、I02、唯一分配及凭证同事务完成。

**时限**　在线默认 30 分钟，银行建议 48 小时。verifying 超过 15 分钟转人工。T/T 先核实流水覆盖点及在途款。未付关闭只释放预占，消费只发生一次。独立订单号与渠道请求号全程关联。

**异步结果**　202 响应的 resource_id 指向可查询业务资源。若请求触发的后台指令仍在处理，200 或 201 仅代表该指令已持久化，最终结果以资源状态与渠道回执为准。


## 07　商家入驻、上架与履约
**入驻**　供应商使用 /supplier/auth 登录，查询开放市场。非开放地区走 /supplier/intents。开放地区或有效邀请建立 applications 草稿。资质文件须扫描通过，正式提交校验国家模板及注册号。平台按当前版本批准或逐字段退回。补件复制旧版为新申请，仅重新审核。已有商家切换店铺先复核成员，轮换会话和 CSRF 令牌。

| 业务对象 | 读取版本 | 命令条件 |
|---|---|---|
| 申请 | Application.version | draft 才可修改与提交，pending 才可审核 |
| 商品主档 | Listing.version | 发布要指向当前已审版本且无违规冻结 |
| 商品草稿 | Revision.etag | 业务序号为 Revision.version，编辑用 etag |
| 库存 | Stock.version | 输入目标在库和原因，不得低于预占 |
| 商家订单 | SellerOrder.order.version | 付款、冻结、售后三项均满足才发货 |

**商品**　首版草稿使用 POST /supplier/products。已上架修改新增 revisions。待审不覆盖公开指针。商品模式 direct、quote、both，直购首档必须等于 MOQ，档位不升价，规格唯一。校验品牌、属性、包装毛重与配送。库存调整追加流水。运费版本按线路区分固定、首续重、人工和禁止。商家不能发布自己的审核结论。

**发货与售后竞争**　POST /supplier/orders/{id}/ship 先锁订单检查付款、活动案件及 ship 或 all 冻结，整单只插入一个运单。更正需原因和历史记录。售后先成功则拒绝发货，发货先成功则按发货后规则重评。买家确认收货触发 H03 和 O05，超过预计到达 7 天转人工，不自动签收。

**可见性**　商家仅见本店应收、佣金、结算和必要物流资料。采购商响应不暴露 settlement_state、平台分录和商家收款内部信息。商品和询价附件不得通过猜测文件编号访问。

## 08　退款、申诉与出款
1. 买家 POST /orders/{id}/cases 提交分项金额。锁订单核实累计成功、待处理与未知金额。未发货只允许全退，已发货可部分退。同一订单最多一笔活动售后。
2. 商家 review 或 decision。拒绝写 stage=supplier、原因和 appeal_until。买家在截止前 appeal，客服可代录有证据的有效申诉。48 小时超时自动升级。平台只裁决 dispute，stage=platform 为终裁。
3. 同意退款时创建退款指令，独立登记 fund_attempts。未知结果查原号，失败明确后才重试。未发货全退凭退款号恢复一次库存。已发货只由验收记录 return-checks 驱动库存和流水，Rust 不重复增加。
4. 多个冻结分别建 holds。解除单一原因只更新该记录。所有条件通过后重新评估。已出款出现拒付保留历史实际付款，另建 disputes，关联原单、凭证、责任主体和追偿记录。

### 财务分工与复核
经办人先 POST /admin/approvals，绑定 action、target_id、version、依据及附件。复核人用对应业务接口提交 approval_ref。服务端校验不同账号、同一对象、版本与操作一致、申请未消费。复核成功与申请消费同事务。收款资料变更依据原变更申请复核，银行核款依据原流水复核。申报人不得自批。

**出款**　完成并超过售后窗口后，排除未付款关闭、零应付及商家直收。仅无差异、无阻断、同店同币种订单组批。按订单 ID 升序锁定复核。review 可撤销，保留 cancelled_at 和明细 voided_at。已发送批次不能撤销，未知结果不得换号重发。Y06 仅恢复审核。

**金额回归**　商品 100000 美分，运费 10000，佣金 500 基点。商品退 20000 后净商品额 80000，佣金 4000，商家应付 86000。仅退运费不冲商品佣金。任何差异阻断相关批次，Z02 须保留修正证据。

## 09　平台权限与运营契约
| 权限前缀 | 主要职责 | 约束 |
|---|---|---|
| admin:operations | 首页、类目、地区、线路、规则、失败投递 | 先预览，按生效版本读取，历史单不追改 |
| admin:review | 采购账号、入驻资质、店铺与商品审核 | 禁止审批旧版本，违规下架需记录理由 |
| admin:support | 交易、申诉、冻结、客服跟进 | 可以查证，无权直接写收款成功 |
| admin:finance | 银行核款、佣金、退款、账本、出款与差异 | 经办复核分离，调整通过冲正 |
| admin:security | 角色、授权撤销、操作及登录日志 | 不得越权授予或自行扩权 |

**授权粒度**　x-permission 是建议的逐操作权限标识，按实际岗位分配。权限前缀便于归组，不等于整组授权。财务核款需要订单证据时单独授予只读详情权限。不得自动获得客服写权限。管理员角色变更后须刷新或撤销已有会话。

**待办**　工作台返回时间、币种、销售与退款金额及计数。待审商品按 review_state 查询，订单按 order_no、buyer_id、merchant_id、inquiry_id 和 external_tx 联查。处理结果必须可追溯到账号、请求号和变更理由。超时任务由进程内扫描，不允许客服通过客户端传入截止时间提前触发。

**配置**　地区入驻策略按版本管理。支付方式开关与真实渠道合同同时生效，禁止通过 settings 上传密钥。商品分类只停用已引用数据。内容兼容首页推荐、协议、导航、帮助和消息模板。财务导出按截止时刻、筛选和授权范围生成，取件时重新校验。

**恢复操作**　对投递失败的业务事件先检查外部结果，再提交 replay。沿用原事件号。任务接口不得被用作再次出款或修改交易状态的后门。原始支付凭据、完整证件和附件访问地址不得落入普通日志。

## 10　支付回调和渠道适配
唯一入站路径为 POST /api/v1/callbacks/{channel}。这是渠道主动请求本应用的路径，OpenAPI 中归入 paths。浏览器无权代发。只允许已配置渠道和账户。受理接口与终端用户会话完全分离。

**联调示例**　OpenAPI 用 application/octet-stream 表示待验签的原始字节。模拟渠道提供 X-Channel-Signature、X-Channel-Timestamp、X-Event-Id。验签后由适配器映射为 ChannelNotice。示例为内部解析对象，不能直接作为生产请求。

~~~json
{
  "event_id": "evt-demo-01",
  "event_type": "payment",
  "account_ref": "demo-merchant",
  "request_key": "demo-attempt-01",
  "transaction_id": "demo-tx-01",
  "amount_minor": 107800,
  "currency": "USD",
  "result": "succeeded",
  "occurred_at": "2027-01-10T10:02:00Z"
}
~~~

1. 保留原始报文，按渠道协议核验签名、时间窗口、重放保护与账户。签名失败不入账。禁止先重排 JSON 再验签。
2. mall_callback 仅 INSERT new，按账户与事件号唯一。写入提交后才确认。重复键回滚当前写事务，由受权路径核实已存事件身份和内容，冲突报文隔离。数据库不可用时返回失败以便渠道重试。
3. 单体内处理器领取并核对尝试号、收款账户、订单号、币种和金额。不同事件号指向同一真实流水仍须按渠道交易号去重。重复实收或迟到款登记异常，禁止二次扣库。
4. 处理结果与 B04 同事务。事件乱序不得覆盖成功事实。退款、出款、异常款退回与拒付各走专用分支。异步失败重试前查原指令。

**生产门槛**　200 文本 ok 仅为模拟应答。选定渠道后替换内容类型、签名字段及算法、事件映射、成功和失败应答、重试窗口。用渠道正式样本及沙箱验证后再启用。未确定渠道时禁止把此协议当作实收依据。

## 11　数据库映射和单体内部动作
| 领域 | PostgreSQL 事实表 | 关键限制 |
|---|---|---|
| 账号与权限 | users、sessions、members、roles | 受众、成员与会话共同校验 |
| 发布与阶梯价 | products、revisions、offers、tiers | 已审指针、版本化报价 |
| 询价与留言 | inquiries、messages、quote_versions | 当前指针、轮次和唯一转单 |
| 交易 | orders、order_lines、snapshots、reservations | 五轴同事务、库存预占、版本事件 |
| 支付 | attempts、receipts、allocations、inbox | 真实收款与履约分配分离 |
| 售后 | cases、case_decisions、holds、return_checks | 终裁不可循环，验收触发入库 |
| 资金 | fund_attempts、payouts、disputes、journals | 原号查证、借贷平衡与追偿 |
| 可靠投递 | idempotency、outbox、delivery、audit | 事件幂等、租约及脱敏审计 |

**转换追溯**　115 条规则中，74 条可由接口直接触发或在同一事务联动，41 条只由回调处理、渠道查询、文件扫描、定时任务或投递逻辑触发。CSV 展开全部 150 条原状态与目标组合。转换映射是允许分支集合，不能按编号列表无条件顺序执行。无直接转换的查询及资料更新在清单中标记为横线。

**执行口径**　复核申请按目标和动作一次消费，授权与业务动作同事务。账单导入任务返回 status_url，完成后另查对平凭证。详见附录末页。

## 12　联调与验收清单
| 对应验收项 | 操作顺序或故障 | 必须核对 |
|---|---|---|
| AC01 | H5 登录后补资料，两次同键提交 | 仅一份询价，保留 SKU 和数量 |
| AC02 | 入驻退回再送审，旧申请复审 | 不改变新申请，不重复开店 |
| AC03 | 9、99、100 件和两色各 50 件 | MOQ、阶梯价和不同规格独立 |
| AC04 | 跨店、人工运费、禁运线路 | 同店结算，未知运费不下单 |
| AC05 | 改价与接受并发，截止点锁等待 | 最多一单，旧版与过期均拒绝 |
| AC06 | 丢响应、重复回调十次、关单后到账 | 一次分配与扣库，迟到转异常 |
| AC07 | 发货与售后并发，重复退款回执 | 发货前全退只退库一次 |
| AC08 | 退商品 200 美元并制造账单差异 | 应付 860 美元，差异冻结 |
| AC09 | 跨店导出、附件访问及任务重放 | 越权拒绝，资金无副作用 |
| AC10 | 单体多实例与数据库恢复演练 | 对照架构延迟、吞吐与恢复指标 |

**专项回归**　模拟银行少付一美分、自审、已撤销批次再次批准、多个冻结只解除一个、人工运费改货价、结果未知时重新发起出款。应全部拒绝或转核实，不能出现重复资金影响。

**性能口径**　单项持续 30 分钟。商品读取 2,000 QPS、搜索 300 QPS、下单 100 TPS，P95 分别不超过 200、500、500 毫秒。混合 60 分钟按 1,000、150、50 验证。非预期错误率低于 0.1%。不能靠限流掩盖业务失败。

**契约检查**　校验两种文件结构、引用、操作编号、示例及状态值。接口清单中的主成功码不穷举 202 和错误。完整响应以对应 OpenAPI operation 为准。尚未执行真实接口与渠道集成测试。

格式依据 [OpenAPI 3.1.0](https://spec.openapis.org/oas/v3.1.0.html)。下页开始为路由索引，路径均相对 /api/v1。


## 附录 01　公开、认证与共享接口　1 / 2
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /home | - → Home | 首页推荐与导航 |
| GET | /stores | - → StorePage | 搜索供应商英文名称 |
| GET | /categories | - → CategoryPage | 分类及属性 |
| GET | /products | - → ProductPage | 检索已发布商品；仅询价商品不参与价格过滤 |
| GET | /products/{id} | - → Product | 商品详情；只含当前已审公开版本 |
| GET | /stores/{id} | - → Store | 供应商店铺与认证范围 |
| GET | /content/{slug} | - → Article | 有效期内的帮助、导航和协议 |
| GET | /markets | - → MarketPage | 地区准入及资料模板 |
| POST | /auth/register | SignUp → Ack | 注册买家账号并发送验证邮件 |
| POST | /auth/login | Credentials → Session | 买家登录并换发会话 |
| POST | /supplier/auth/register | SignUp → Ack | 注册供应商申请账号 |
| POST | /supplier/auth/login | Credentials → Session | 供应商登录；未批准仅开放入驻相关能力 |
| POST | /admin/auth/login | AdminLogin → Session | 平台登录，强制多因素验证 |

## 附录 02　公开、认证与共享接口　2 / 2
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /auth/email-verifications | Email → Ack | 发送新令牌，统一答复避免暴露账号 |
| POST | /auth/verify-email | Redeem → Ack | 一次性验证邮箱，超时或重放拒绝 |
| POST | /auth/password-resets | Email → Ack | 发起密码重置 |
| POST | /auth/reset-password | PasswordReset → Ack | 更新密码并撤销旧会话 |
| GET | /session | - → Session | 当前会话、CSRF令牌和权限 |
| POST | /auth/logout | - → Ack | 注销当前主机的会话 |
| POST | /files | Upload → File | 上传文件进入扫描，限制类型和大小 |
| GET | /files/{id} | - → File | 查询扫描结果，blocked禁止引用 |
| GET | /files/{id}/download | - → Link | 复核用途和单据关系后签发短时地址 |
| GET | /notifications | - → NoticePage | 仅当前用户的站内信 |
| POST | /notifications/{id}/read | - → Ack | 标记本人消息已读 |

## 附录 03　采购商接口　1 / 3
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /me | - → Profile | 采购档案与验证状态 |
| PUT | /me/company | ProfileInput → Profile | 保存企业信息，采购前须补齐 |
| GET | /addresses | - → AddressPage | 本人地址簿 |
| POST | /addresses | AddressInput → Address | 新建地址，按国家校验州省和邮编 |
| PUT | /addresses/{id} | ChangeAddress → Address | 更新地址；不回写已有订单 |
| DELETE | /addresses/{id} | - → Ack | 删除本人地址，需If-Match |
| GET | /cart | - → Cart | 按店铺分组展示 |
| POST | /cart/lines | Line → Cart | 同SKU合量，购物车不占库存 |
| PUT | /cart/lines/{id} | EditLine → Cart | 设置绝对数量，校验行版本 |
| DELETE | /cart/lines/{id} | - → Cart | 删除购物车行，需If-Match |
| POST | /checkout/previews | PreviewInput → Preview | 同店试算；人工运费转询价，禁运拒绝 |
| POST | /inquiries | InquiryInput → Inquiry | 提交定向询价；低于MOQ须附原因 |
| POST | /inquiries/{id}/renegotiate | Reason → Inquiry | 要求重新报价，旧指针立即失效 |

## 附录 04　采购商接口　2 / 3
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /inquiries/{id}/reopen | Version → Inquiry | 已过期重新询价，轮次加一 |
| POST | /inquiries/{id}/reject | Reason → Inquiry | 买家拒绝当前报价 |
| POST | /inquiries/{id}/withdraw | Version → Inquiry | 等待商家时才可撤回 |
| POST | /quotes/{id}/accept | Accept → Order | 接受最新未过期报价，原子转单与预占 |
| POST | /orders | OrderInput → Order | 确认试算后重新核价并预占库存 |
| POST | /orders/{id}/cancel | Version → Pending | 未付订单进入查关，不直接释放库存 |
| POST | /orders/{id}/payments | PayInput → Payment | 仅按订单既定方式返回收银台或银行指引 |
| POST | /orders/{id}/transfer-proof | Proof → Pending | 提交银行水单，仅作为核款证据 |
| POST | /orders/{id}/confirm-receipt | Version → Order | 已发货且无阻断争议，确认收货 |
| POST | /orders/{id}/cases | CaseInput → Case | 申请售后，未发货只支持整单全退 |
| POST | /cases/{id}/appeal | Reason → Case | 商家拒绝且在期限内可申诉，终裁不可再诉 |
| GET | /inquiries | - → InquiryPage | 按参与关系、编号、待办状态查询 |
| GET | /inquiries/{id} | - → Inquiry | 获取最新询价及操作权限 |

## 附录 05　采购商接口　3 / 3
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /inquiries/{id}/messages | - → MessagePage | 按会话时间分页，附件需单独授权 |
| GET | /inquiries/{id}/quotes | - → QuotePage | 报价版本历史 |
| GET | /quotes/{id} | - → Quote | 指定版本详情 |
| GET | /quotes/{id}/document | - → Link | 英文报价快照下载 |
| GET | /orders | - → OrderPage | 按订单号、业务状态和时间筛选 |
| GET | /orders/{id} | - → Order | 五轴派生动作，买家不可见结算轴 |
| GET | /orders/{id}/events | - → TimelinePage | 角色可见时间线，过滤内部审计字段 |
| GET | /orders/{id}/document | - → Link | 英文采购订单快照下载 |
| GET | /orders/{id}/shipment | - → Shipment | 已发货运单，未发货返回404 |
| GET | /cases | - → CasePage | 售后列表 |
| GET | /cases/{id} | - → Case | 售后证据及裁决历史 |
| GET | /orders/{id}/refunds | - → RefundPage | 订单退款进度 |
| POST | /inquiries/{id}/messages | MessageInput → Message | 仅有效询价参与人留言，不改变版本和期限 |

## 附录 06　供应商接口　1 / 4
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /supplier/intents | Intent → Ack | 未开放地区登记意向 |
| POST | /supplier/applications | Apply → Application | 新建申请草稿或复制驳回版本 |
| GET | /supplier/applications/{id} | - → Application | 申请详情与可编辑版本 |
| GET | /supplier/applications | - → ApplicationPage | 本人历次申请及退回原因 |
| PUT | /supplier/applications/{id} | UpdateApplication → Application | 修改本人草稿 |
| POST | /supplier/applications/{id}/submit | Version → Application | 提交本轮资质，校验附件与企业编号 |
| GET | /supplier/merchant | - → Merchant | 当前店铺资质与收款就绪状态 |
| POST | /supplier/session/store | SelectStore → Session | 服务端复核有效成员后切换店铺并轮换会话 |
| GET | /supplier/dashboard | - → Metrics | 成交、退款及经营待办 |
| GET | /supplier/store | - → PrivateStore | 读取店铺与可编辑版本 |
| PUT | /supplier/store | StoreEdit → PrivateStore | 只修改本店展示资料 |
| GET | /supplier/products | - → ListingPage | 按销售状态查询本店商品 |
| POST | /supplier/products | Draft → Revision | 创建商品及首版草稿 |

## 附录 07　供应商接口　2 / 4
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /supplier/products/{id}/revisions | Draft → Revision | 复制新版本，已审版本不变 |
| GET | /supplier/products/{id}/revisions | - → RevisionPage | 商品版本与审核意见 |
| PUT | /supplier/revisions/{id} | EditRevision → Revision | 保存草稿，未提交的版本可改 |
| POST | /supplier/revisions/{id}/submit | Version → Revision | 校验SKU、阶梯档位与毛重后送审 |
| POST | /supplier/products/{id}/publish | Publish → Listing | 复核最新审核版、收款资格和违规冻结 |
| POST | /supplier/products/{id}/unpublish | Reason → Listing | 主动下架，不影响历史成交快照 |
| GET | /supplier/inventory | - → StockPage | 本店库存及低库存筛选 |
| POST | /supplier/inventory/{id}/adjustments | Adjust → Stock | SKU实际在库不得小于预占，追加流水 |
| GET | /supplier/routes | - → LanePage | 可用发货线路 |
| GET | /supplier/freight | - → TariffPage | 运费模板版本 |
| POST | /supplier/freight | Freight → Tariff | 新增模板版本，按重必填首续重 |
| POST | /supplier/inquiries/{id}/quotes | QuoteInput → Quote | 发布或替代正式报价，运费询价不得改货价 |
| POST | /supplier/inquiries/{id}/reject | Reason → Inquiry | 商家拒绝待处理询价 |

## 附录 08　供应商接口　3 / 4
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /supplier/orders/{id}/ship | ShipInput → Shipment | 整单一次发货，与售后争抢同一订单锁 |
| POST | /supplier/orders/{id}/shipment-corrections | CorrectShipment → Shipment | 更正运单，保留原值及原因并通知 |
| POST | /supplier/cases/{id}/review | Version → Case | 受理案件，不重置截止时间 |
| POST | /supplier/cases/{id}/decision | Decide → Case | 商家仅处理open或review，拒绝时返回申诉截止 |
| POST | /supplier/return-checks | CheckReturn → ReturnCheck | 同单已准退且有实物验收，按批次去重 |
| GET | /supplier/finance/transactions | - → PostingPage | 本店交易流水与佣金 |
| GET | /supplier/finance/payouts | - → PayoutPage | 本店结算记录 |
| GET | /supplier/finance/payouts/{id} | - → PayoutDetail | 本店结算明细 |
| GET | /supplier/collection | - → Collection | 收款配置脱敏摘要 |
| POST | /supplier/collection/changes | ChangeCollection → Resource | 提交渠道托管账户引用变更，待平台复核 |
| GET | /supplier/inquiries | - → InquiryPage | 按参与关系、编号、待办状态查询 |
| GET | /supplier/inquiries/{id} | - → Inquiry | 获取最新询价及操作权限 |
| GET | /supplier/inquiries/{id}/messages | - → MessagePage | 按会话时间分页，附件需单独授权 |

## 附录 09　供应商接口　4 / 4
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /supplier/inquiries/{id}/quotes | - → QuotePage | 报价版本历史 |
| GET | /supplier/quotes/{id} | - → Quote | 指定版本详情 |
| GET | /supplier/quotes/{id}/document | - → Link | 英文报价快照下载 |
| GET | /supplier/orders | - → SellerOrderPage | 按订单号、业务状态和时间筛选 |
| GET | /supplier/orders/{id} | - → SellerOrder | 五轴派生动作，买家不可见结算轴 |
| GET | /supplier/orders/{id}/events | - → TimelinePage | 角色可见时间线，过滤内部审计字段 |
| GET | /supplier/orders/{id}/document | - → Link | 英文采购订单快照下载 |
| GET | /supplier/orders/{id}/shipment | - → Shipment | 已发货运单，未发货返回404 |
| GET | /supplier/cases | - → CasePage | 售后列表 |
| GET | /supplier/cases/{id} | - → Case | 售后证据及裁决历史 |
| GET | /supplier/orders/{id}/refunds | - → RefundPage | 订单退款进度 |
| POST | /supplier/inquiries/{id}/messages | MessageInput → Message | 仅有效询价参与人留言，不改变版本和期限 |

## 附录 10　平台与渠道接口　1 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/dashboard | - → Metrics | 经营统计和待办 |
| GET | /admin/settings | - → SettingPage | 交易时限、品牌、单位及可用支付方式版本 |
| POST | /admin/settings | SettingInput → Setting | 版本化运营配置；禁止写入渠道密钥，既有快照保持不变 |
| POST | /admin/content/previews | DocumentInput → Article | 生成仅运营可见的预览，不直接发布 |
| GET | /admin/markets | - → MarketPage | 地区准入配置 |
| POST | /admin/markets | MarketInput → Market | 新增准入版本，不修改历史申请 |
| GET | /admin/routes | - → LanePage | 目的地可售线路 |
| POST | /admin/routes | Route → Lane | 创建线路规则版本，税责和主体未定禁止真实交易 |
| POST | /admin/categories | CategoryInput → Category | 创建分类 |
| PUT | /admin/categories/{id} | EditCategory → Category | 修改属性或停用，不删除历史引用 |
| GET | /admin/content | - → ContentVersionPage | 首页、帮助和协议版本 |
| POST | /admin/content | DocumentInput → ContentVersion | 保存内容及生效范围，已发布内容新增版本 |
| GET | /admin/deliveries | - → JobPage | 失败投递与任务记录 |

## 附录 11　平台与渠道接口　2 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| POST | /admin/deliveries/{id}/replay | Reason → Job | 仅失败任务可重放，沿用原事件键并审计 |
| GET | /admin/users | - → UserPage | 采购账户筛选 |
| GET | /admin/users/{id} | - → UserDetail | 账号和企业资料 |
| POST | /admin/users/{id}/lock | Reason → User | 锁定并撤销会话 |
| POST | /admin/users/{id}/unlock | Reason → User | 解锁不复活旧会话 |
| POST | /admin/users/{id}/close | Reason → User | 存量单交接后注销 |
| GET | /admin/applications | - → ApplicationPage | 入驻审核队列 |
| GET | /admin/applications/{id} | - → Application | 按版本读取资质 |
| POST | /admin/applications/{id}/review | Review → Application | 审批最新待审申请，驳回必填原因 |
| GET | /admin/merchants | - → MerchantPage | 商家列表 |
| GET | /admin/merchants/{id} | - → Merchant | 企业和收款资格 |
| POST | /admin/merchants/{id}/suspend | Reason → Merchant | 暂停新交易，存量履约转平台跟进 |
| POST | /admin/merchants/{id}/resume | Reason → Merchant | 复核资质与线路后恢复 |

## 附录 12　平台与渠道接口　3 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/products | - → ListingPage | 全平台商品与待审筛选 |
| GET | /admin/products/{id}/revisions | - → RevisionPage | 审核商品版本及历史 |
| POST | /admin/products/{id}/review | ApproveProduct → Revision | 核验待审版本，批准换版或保留原版 |
| POST | /admin/products/{id}/unpublish | Reason → Listing | 强制下架并创建publish冻结 |
| GET | /admin/holds | - → HoldPage | 查询订单或商品的全部冻结原因 |
| POST | /admin/holds | Freeze → Hold | 按范围冻结，出款中异常转核实 |
| POST | /admin/holds/{id}/release | Reason → Hold | 仅解除单一原因，重新评估剩余冻结 |
| POST | /admin/cases/{id}/decision | Decide → Case | 平台只裁决dispute，终裁不可循环申诉 |
| POST | /admin/cases/{id}/intervene | Reason → Case | 代录已核验的买家申诉并校验期限，不越过终裁 |
| POST | /admin/orders/{id}/notes | Note → Ack | 留下内部跟进记录，不修改资金事实 |
| GET | /admin/statements/{id} | - → ImportStatus | 查看导入、核对和差异统计 |
| GET | /admin/approvals | - → ApprovalPage | 按职能获取待复核操作，屏蔽敏感数据 |
| POST | /admin/approvals | ApprovalInput → Approval | 登记异常退款、调账或资金重试申请，执行接口须复核原申请 |

## 附录 13　平台与渠道接口　4 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/receipts/{id} | - → Receipt | 核对单笔银行或渠道到账 |
| GET | /admin/commissions | - → CommissionPage | 平台及商家佣金版本 |
| POST | /admin/commissions | Rate → Commission | 新增佣金规则，商家优先，按下单快照执行 |
| GET | /admin/collection-changes | - → CollectionChangePage | 待复核收款资料 |
| POST | /admin/collection-changes/{id}/review | Review → CollectionChange | 变更经办人与复核人不得相同 |
| GET | /admin/receipts | - → ReceiptPage | 到账记录及异常款 |
| POST | /admin/transfers | Transfer → Receipt | 录入可核实银行流水，账户与交易号唯一 |
| POST | /admin/transfers/{id}/verify | Verify → Receipt | 经办人与复核人分离，足额才允许入账 |
| POST | /admin/receipts/{id}/returns | Authorize → ExceptionReturn | 双人复核退回未分配异常款，禁止再分配 |
| GET | /admin/exception-returns | - → ExceptionReturnPage | 异常款退回指令 |
| POST | /admin/exception-returns/{id}/retry | Authorize → ExceptionReturn | 核实失败且支持同号重试才允许 |
| GET | /admin/refunds | - → RefundPage | 退款流水 |
| POST | /admin/refunds/{id}/retry | Authorize → Refund | 已证实原指令失败，核额后生成新指令 |

## 附录 14　平台与渠道接口　5 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/fund-attempts | - → FundAttemptPage | 查询本地尝试及渠道结果，不开放改状态 |
| GET | /admin/journals | - → JournalPage | 查询凭证与冲正关系 |
| POST | /admin/journals/{id}/reversals | Authorize → Journal | 独立复核后生成平衡冲正凭证，原账只读 |
| GET | /admin/payouts | - → PayoutPage | 查询批次，审核队列排除已撤销 |
| GET | /admin/payouts/{id} | - → PayoutDetail | 批次及有效和失效明细 |
| POST | /admin/payouts | Batch → Payout | 同店同币种且净额为正才可组批 |
| POST | /admin/payouts/{id}/approve | EvidenceAction → Payout | 重校所有订单和金额，通过后发出指令 |
| POST | /admin/payouts/{id}/cancel | Reason → Payout | 仅未发送review批次，保留旧明细并释放占用 |
| POST | /admin/payouts/{id}/retry | Authorize → Payout | 仅确认失败后恢复审核，不直接再次出款 |
| POST | /admin/orders/{id}/settlement-review | EvidenceAction → SellerOrder | 核实原指令和凭证，禁止重复付款 |
| POST | /admin/statements/import | Import → Pending | 导入扫描通过的渠道账单并异步核对 |
| GET | /admin/differences | - → DifferencePage | 差异清单，未决阻断关联批次 |
| POST | /admin/differences/{id}/resolve | EvidenceAction → Difference | 记录原因和证据，查清全部差异才可对平 |

## 附录 15　平台与渠道接口　6 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/disputes | - → DisputePage | 拒付与追偿工单 |
| POST | /admin/disputes | DisputeInput → Dispute | 关联原单与证据，追偿可指向同单拒付 |
| POST | /admin/disputes/{id}/resolve | Resolve → Dispute | 以同单凭证和明确责任方结案 |
| POST | /admin/exports | ExportInput → Export | 按当前权限及筛选异步导出，记审计 |
| GET | /admin/exports/{id} | - → Export | 再验权限后获取短时下载地址 |
| GET | /admin/roles | - → RoleViewPage | 平台角色与权限 |
| POST | /admin/roles | Role → RoleView | 定义授权范围，禁止越级授予 |
| POST | /admin/role-grants | Grant → Ack | 审核并赋予平台角色 |
| POST | /admin/role-revocations | Grant → Ack | 撤销角色并失效关联权限 |
| GET | /admin/audit | - → AuditPage | 操作与登录审计，敏感值遮罩 |
| GET | /admin/inquiries | - → InquiryPage | 按参与关系、编号、待办状态查询 |
| GET | /admin/inquiries/{id} | - → Inquiry | 获取最新询价及操作权限 |
| GET | /admin/inquiries/{id}/messages | - → MessagePage | 按会话时间分页，附件需单独授权 |

## 附录 16　平台与渠道接口　7 / 7
路径相对 /api/v1。模型名可在 OpenAPI 的 components.schemas 中检索。

| 方法 | 资源路径 | 请求 → 响应 | 业务动作 |
|---|---|---|---|
| GET | /admin/inquiries/{id}/quotes | - → QuotePage | 报价版本历史 |
| GET | /admin/quotes/{id} | - → Quote | 指定版本详情 |
| GET | /admin/quotes/{id}/document | - → Link | 英文报价快照下载 |
| GET | /admin/orders | - → SellerOrderPage | 按订单号、业务状态和时间筛选 |
| GET | /admin/orders/{id} | - → SellerOrder | 五轴派生动作，买家不可见结算轴 |
| GET | /admin/orders/{id}/events | - → TimelinePage | 角色可见时间线，过滤内部审计字段 |
| GET | /admin/orders/{id}/document | - → Link | 英文采购订单快照下载 |
| GET | /admin/orders/{id}/shipment | - → Shipment | 已发货运单，未发货返回404 |
| GET | /admin/cases | - → CasePage | 售后列表 |
| GET | /admin/cases/{id} | - → Case | 售后证据及裁决历史 |
| GET | /admin/orders/{id}/refunds | - → RefundPage | 订单退款进度 |
| POST | /callbacks/{channel} | 原始字节 → ok | 渠道原始请求验签，持久接收才确认 |

## BL-1　数据映射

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

admin:finance.settlementCandidates 仅可访问 settlement_eligible=true 的受限查询，禁止藉此获得完整客服权限。
