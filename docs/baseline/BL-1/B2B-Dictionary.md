# PostgreSQL 字段字典
V1.3　70 张业务表，共 571 个字段。配套 B2B-Schema.sql，均在 mall 模式下。

每表另有两个公共非空字段，以下各表省略这两行。id 为 uuid 主键，默认 gen_random_uuid()。created_at 为 timestamptz，默认 now()。无默认值的必填字段由 Rust 显式传入。所有外键默认 NO ACTION。金额为最小货币单位，unit_price 为主单位单价。带 cipher 的字段存加密封装，ref 指外部引用。跨表规则、触发器及权限见设计正文和脚本末段。

字段与 V1.3 实际建库目录逐表比对。标记“生成”的字段禁止手写。每表的普通外键引用 id，复合约束见表下。时间类型均有时区。

## 账户、企业与权限
### users　用户账号

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| email | 规范化邮箱 | text | 否 | — |
| password_hash | 密码哈希 | text | 否 | — |
| verified_at | 邮箱验证时间 | timestamptz | 是 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('active', 'locked', 'closed')) |
| mfa_ref | 多因素认证引用 | text | 是 | — |

组合规则　unique(email)，check(email=lower(trim(email)))。

### sessions　会话与撤销

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| audience | 会话端 | text | 否 | CHECK (audience IN ('buyer', 'supplier', 'admin')) |
| token_hash | 令牌摘要 | text | 否 | — |
| expires_at | 到期时间 | timestamptz | 否 | — |
| revoked_at | 撤销时间 | timestamptz | 是 | — |

组合规则　unique(token_hash)。

### tokens　验证及找回

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| purpose | 令牌用途 | text | 否 | CHECK (purpose IN ('verify', 'reset')) |
| token_hash | 令牌摘要 | text | 否 | — |
| expires_at | 到期时间 | timestamptz | 否 | — |
| used_at | 使用时间 | timestamptz | 是 | — |

组合规则　unique(token_hash)。

### roles　后台角色

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| code | 业务编码 | text | 否 | — |
| permissions | 权限集合 | jsonb | 否 | — |

组合规则　unique(code)。

### user_roles　平台授权

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| role_id | 平台角色 | uuid | 否 | REFERENCES roles(id) |

组合规则　unique(user_id,role_id)。

### companies　法人主体

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| country | 国家地区码 | varchar(2) | 否 | CHECK (country ~ '^[A-Z]{2}$') |
| legal_name | 法定名称 | text | 否 | — |
| reg_no | 注册编号 | text | 是 | — |
| contact_cipher | 联系方式密文 | text | 否 | — |

组合规则　unique(country,reg_no)。

### buyers　采购商

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| company_id | 企业 | uuid | 否 | REFERENCES companies(id) |

组合规则　unique(user_id)。

### addresses　地址簿

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| buyer_id | 采购商 | uuid | 否 | REFERENCES buyers(id) |
| country | 国家地区码 | varchar(2) | 否 | CHECK (country ~ '^[A-Z]{2}$') |
| address_cipher | 地址密文 | text | 否 | — |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |

### markets　地区准入

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| country | 国家地区码 | varchar(2) | 否 | CHECK (country ~ '^[A-Z]{2}$') |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| admission | 准入方式 | text | 否 | CHECK (admission IN ('interest', 'invite', 'open')) |
| rules | 准入规则 | jsonb | 否 | — |
| effective_at | 生效时间 | timestamptz | 否 | — |

组合规则　unique(country,version)。

### merchants　商家

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| company_id | 企业 | uuid | 否 | REFERENCES companies(id) |
| state | 业务状态 | text | 否 | CHECK (state IN ('draft', 'pending', 'rejected', 'approved', 'suspended')) |
| collection_ready | 收款就绪 | boolean | 否 | — |

组合规则　unique(company_id)。

### members　店铺成员

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| role_code | 成员角色 | text | 否 | — |
| enabled | 启用标志 | boolean | 否 | — |

组合规则　unique(merchant_id,user_id)。

### stores　独立店铺

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| slug | 网址别名 | text | 否 | — |
| title | 标题 | text | 否 | — |
| profile | 店铺介绍 | jsonb | 否 | — |

组合规则　unique(merchant_id)，unique(slug)。

### files　私有附件

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| owner_id | 所有者 | uuid | 否 | REFERENCES users(id) |
| merchant_id | 商家 | uuid | 是 | REFERENCES merchants(id) |
| object_key | 存储对象键 | text | 否 | — |
| scan_state | 扫描状态 | text | 否 | CHECK (scan_state IN ('pending', 'clean', 'blocked')) |
| mime | 媒体类型 | text | 否 | — |
| bytes | 文件字节数 | bigint | 否 | CHECK (bytes >= 0) |

组合规则　unique(object_key)。

### applications　招商与意向

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| market_id | 地区规则 | uuid | 否 | REFERENCES markets(id) |
| applicant_id | 申请人 | uuid | 否 | REFERENCES users(id) |
| merchant_id | 商家 | uuid | 是 | REFERENCES merchants(id) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| evidence | 证据引用 | jsonb | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('interest', 'draft', 'pending', 'approved', 'rejected')) |
| reviewer_id | 审核人 | uuid | 是 | REFERENCES users(id) |
| reason | 原因 | text | 是 | — |
| business_profile | 英文名、类目及发货地 | jsonb | 是 | 见 V1.3 约束 |

组合规则　unique(merchant_id,version)，check(state<>'rejected' or reason is not null)。

## 商品、线路与价格
### categories　分类树

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| parent_id | 上级类目 | uuid | 是 | REFERENCES categories(id) |
| code | 业务编码 | text | 否 | — |
| title | 标题 | text | 否 | — |
| attributes | 属性定义 | jsonb | 否 | — |
| enabled | 启用标志 | boolean | 否 | — |

组合规则　unique(code)。

### products　商品主档

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| category_id | 类目 | uuid | 否 | REFERENCES categories(id) |
| published_id | 已发布版本 | uuid | 是 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('draft', 'live', 'off')) |

组合规则　unique(merchant_id,id)，check(state<>'live' or published_id is not null)。

### revisions　商品审核版

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| product_id | 商品 | uuid | 否 | REFERENCES products(id) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| title | 标题 | text | 否 | — |
| origin | 原产地 | varchar(2) | 否 | CHECK (origin ~ '^[A-Z]{2}$') |
| mode | 业务模式 | text | 否 | CHECK (mode IN ('direct', 'quote', 'both')) |
| content | 展示内容 | jsonb | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('draft', 'pending', 'approved', 'rejected')) |
| reviewer_id | 审核人 | uuid | 是 | REFERENCES users(id) |
| reason | 原因 | text | 是 | — |

组合规则　unique(product_id,version)，unique(product_id,id)。

### skus　规格身份

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| product_id | 商品 | uuid | 否 | — |
| code | 业务编码 | text | 否 | — |
| enabled | 启用标志 | boolean | 否 | — |

组合规则　unique(merchant_id,code)，unique(merchant_id,id)，unique(product_id,id)，foreign key(merchant_id,product_id) references products(merchant_id,id)。

### offers　版本内规格

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| product_id | 商品 | uuid | 否 | REFERENCES products(id) |
| revision_id | 商品版本 | uuid | 否 | — |
| sku_id | 规格身份 | uuid | 否 | — |
| spec | 规格属性 | jsonb | 否 | — |
| unit | 计量单位 | text | 否 | — |
| moq | 最小起订量 | bigint | 否 | CHECK (moq > 0) |
| step | 采购步长 | bigint | 否 | CHECK (step > 0) |
| grams | 单件毛重克数 | bigint | 是 | CHECK (grams > 0) |

组合规则　unique(revision_id,sku_id)，unique(revision_id,spec)，foreign key(product_id,revision_id) references revisions(product_id,id)，foreign key(product_id,sku_id) references skus(product_id,id)。

### tiers　阶梯价

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| offer_id | 版本规格 | uuid | 否 | REFERENCES offers(id) |
| min_qty | 阶梯起始量 | bigint | 否 | CHECK (min_qty > 0) |
| unit_price | 主币种单价 | numeric(20,4) | 否 | CHECK (unit_price>0 AND unit_price<>'NaN'::numeric) |

组合规则　unique(offer_id,min_qty)。

### routes　可售线路

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| ship_from | 发货地 | varchar(2) | 否 | CHECK (ship_from ~ '^[A-Z]{2}$') |
| destination | 目的地 | varchar(2) | 否 | CHECK (destination ~ '^[A-Z]{2}$') |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| tax_rule | 税费规则 | jsonb | 否 | — |
| terms | 交易条款 | jsonb | 否 | — |
| enabled | 启用标志 | boolean | 否 | — |

组合规则　unique(ship_from,destination,version)。

### freight　运费模板

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| route_id | 配送线路 | uuid | 否 | REFERENCES routes(id) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| mode | 业务模式 | text | 否 | CHECK (mode IN ('fixed', 'weight', 'manual', 'blocked')) |
| base_fee | 首重或固定费 | bigint | 是 | CHECK (base_fee >= 0) |
| base_g | 首重克数 | bigint | 是 | CHECK (base_g > 0) |
| step_g | 续重克数 | bigint | 是 | CHECK (step_g > 0) |
| step_fee | 续重费 | bigint | 是 | CHECK (step_fee >= 0) |

组合规则　unique(merchant_id,route_id,version)，check(mode not in ('fixed','weight') or base_fee is not null)，check(mode<>'weight' or (base_g is not null and step_g is not null and step_fee is not null))。

### commissions　两级佣金

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 是 | REFERENCES merchants(id) |
| rate_bp | 佣金基点 | bigint | 否 | CHECK (rate_bp >= 0) |
| effective_at | 生效时间 | timestamptz | 否 | — |
| basis | 计佣基数 | text | 否 | — |

组合规则　check(rate_bp<=10000)。

### carts　购物车

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| buyer_id | 采购商 | uuid | 否 | REFERENCES buyers(id) |

组合规则　unique(buyer_id)。

### cart_lines　购物车行

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| cart_id | 购物车 | uuid | 否 | REFERENCES carts(id) |
| sku_id | 规格身份 | uuid | 否 | REFERENCES skus(id) |
| qty | 数量 | bigint | 否 | CHECK (qty > 0) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |

组合规则　unique(cart_id,sku_id)。

## 询价、报价与订单
### inquiries　定向询价

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| buyer_id | 采购商 | uuid | 否 | REFERENCES buyers(id) |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| state | 业务状态 | text | 否 | CHECK (state IN ('supplier', 'buyer', 'converted', 'refused', 'withdrawn', 'expired')) |
| destination | 目的地 | jsonb | 否 | — |
| current_quote | 当前报价版本 | uuid | 是 | — |
| due_at | 处理截止 | timestamptz | 是 | — |
| purpose | 询价用途 | text | 否 | negotiation（默认）或 freight |
| round_no | 响应轮次 | integer | 否 | 正数，默认 1 |
| response_since | 本轮起点 | timestamptz | 否 | 默认 now()，再议时重置 |
| expected_at | 期望交期 | timestamptz | 是 | 见 V1.3 约束 |
| note | 留言摘要 | text | 是 | 见 V1.3 约束 |
| attachment_ids | 附件标识集合 | uuid[] | 是 | 见 V1.3 约束 |

组合规则　unique(id,merchant_id)，unique(id,merchant_id,buyer_id)。

### inquiry_lines　需求行

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| inquiry_id | 询价单 | uuid | 否 | — |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| sku_id | 规格身份 | uuid | 否 | — |
| qty | 数量 | bigint | 否 | CHECK (qty > 0) |
| locked_price | 锁定公开单价 | numeric(20,4) | 是 | 运费询价必填，有限正数 |

组合规则　unique(inquiry_id,sku_id)，foreign key(inquiry_id,merchant_id) references inquiries(id,merchant_id)，foreign key(merchant_id,sku_id) references skus(merchant_id,id)。

### messages　询价留言

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| inquiry_id | 询价单 | uuid | 否 | REFERENCES inquiries(id) |
| author_id | 留言人 | uuid | 否 | REFERENCES users(id) |
| body | 正文 | text | 否 | — |
| file_id | 文件 | uuid | 是 | REFERENCES files(id) |

### quote_versions　正式报价

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| inquiry_id | 询价单 | uuid | 否 | — |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| buyer_id | 采购商 | uuid | 否 | REFERENCES buyers(id) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| expires_at | 到期时间 | timestamptz | 否 | — |
| goods | 商品金额最小单位 | bigint | 否 | CHECK (goods >= 0) |
| freight | 运费最小单位 | bigint | 否 | CHECK (freight >= 0) |
| tax | 税费最小单位 | bigint | 否 | CHECK (tax >= 0) |
| terms | 交易条款 | jsonb | 否 | — |
| round_no | 报价所属轮次 | integer | 否 | 正数，默认 1，必须为当前轮 |

组合规则　unique(inquiry_id,version)，unique(inquiry_id,id)，unique(id,merchant_id,buyer_id)，unique(id,merchant_id)，foreign key(inquiry_id,merchant_id,buyer_id) references inquiries(id,merchant_id,buyer_id)。

### quote_lines　协商行

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| quote_id | 报价版本 | uuid | 否 | — |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| sku_id | 规格身份 | uuid | 否 | — |
| qty | 数量 | bigint | 否 | CHECK (qty > 0) |
| unit_price | 主币种单价 | numeric(20,4) | 否 | CHECK (unit_price>0 AND unit_price<>'NaN'::numeric) |
| moq_override | 低起订量特批 | boolean | 否 | — |

组合规则　unique(quote_id,sku_id)，foreign key(quote_id,merchant_id) references quote_versions(id,merchant_id)，foreign key(merchant_id,sku_id) references skus(merchant_id,id)。

### accounts　渠道账户

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| provider | 渠道标识 | text | 否 | — |
| external_ref | 外部引用 | text | 否 | — |
| entity_id | 收款主体 | uuid | 否 | REFERENCES companies(id) |
| enabled | 启用标志 | boolean | 否 | — |

组合规则　unique(provider,external_ref)。

### orders　订单主档

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_no | 展示订单号 | text | 否 | — |
| buyer_id | 采购商 | uuid | 否 | REFERENCES buyers(id) |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| quote_id | 报价版本 | uuid | 是 | — |
| route_id | 配送线路 | uuid | 否 | REFERENCES routes(id) |
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| commission_id | 佣金规则 | uuid | 否 | REFERENCES commissions(id) |
| method | 支付方式 | text | 否 | CHECK (method IN ('online', 'bank')) |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| goods | 商品金额最小单位 | bigint | 否 | CHECK (goods >= 0) |
| freight | 运费最小单位 | bigint | 否 | CHECK (freight >= 0) |
| tax | 税费最小单位 | bigint | 否 | CHECK (tax >= 0) |
| total | 应付最小单位 | bigint | 否 | CHECK (total > 0) |
| expires_at | 到期时间 | timestamptz | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('pending', 'closing', 'active', 'completed', 'closed')) |
| payment_state | 支付状态 | text | 否 | CHECK (payment_state IN ('unpaid', 'processing', 'verifying', 'paid', 'partial_refund', 'refunded')) |
| shipping_state | 物流状态 | text | 否 | CHECK (shipping_state IN ('waiting', 'shipped', 'received')) |
| case_state | 售后状态 | text | 否 | CHECK (case_state IN ('none', 'open', 'resolved')) |
| settlement_state | 结算状态 | text | 否 | CHECK (settlement_state IN ('waiting', 'frozen', 'ready', 'paying', 'paid', 'exception')) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| completed_at | 完成时间 | timestamptz | 是 | — |
| verifying_since | 核实起点 | timestamptz | 是 | 仅 verifying 非空，自动维护 |
| ship_due_at | 承诺发货期限 | timestamptz | 是 | 快照规则计算 |
| delivery_due_at | 预计送达时间 | timestamptz | 是 | 不早于发货期限 |
| exclusion | 结算排除原因 | text | 是 | unpaid_closed / zero_due / direct_collection |
| preview_id | 唯一消费试算 | uuid | 是 | 见 V1.3 约束 |
| reconciliation_id | 同账户对账批次 | uuid | 是 | 见 V1.3 约束 |

组合规则　unique(order_no)，unique(id,merchant_id)，unique(id,account_id,currency,total)，check(total=goods+freight+tax)，check(currency='USD')，foreign key(quote_id,merchant_id,buyer_id) references quote_versions(id,merchant_id,buyer_id)。

### snapshots　下单快照

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| schema_version | 数据格式版本 | bigint | 否 | CHECK (schema_version > 0) |
| terms | 交易条款 | jsonb | 否 | — |
| address_cipher | 地址密文 | text | 否 | — |
| rate_bp | 佣金基点 | bigint | 否 | CHECK (rate_bp >= 0) |

组合规则　unique(order_id)，check(rate_bp<=10000)。

### order_lines　成交行

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | — |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| sku_id | 规格身份 | uuid | 否 | — |
| qty | 数量 | bigint | 否 | CHECK (qty > 0) |
| unit_price | 主币种单价 | numeric(20,4) | 否 | CHECK (unit_price>0 AND unit_price<>'NaN'::numeric) |
| amount | 金额最小单位 | bigint | 否 | CHECK (amount >= 0) |
| description | 成交商品快照 | jsonb | 否 | — |

组合规则　unique(order_id,sku_id)，unique(order_id,sku_id,qty)，foreign key(order_id,merchant_id) references orders(id,merchant_id)，foreign key(merchant_id,sku_id) references skus(merchant_id,id)，check(amount=round(unit_price*qty*100))。

### order_events　状态轨迹

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| actor_id | 操作用户 | uuid | 是 | REFERENCES users(id) |
| change_set | 状态前后值 | jsonb | 否 | — |
| reason | 原因 | text | 否 | — |

组合规则　unique(order_id,version)。

## 库存与交付
### stock　库存余额

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| sku_id | 规格身份 | uuid | 否 | — |
| on_hand | 实际在库 | bigint | 否 | CHECK (on_hand >= 0) |
| reserved | 已预占 | bigint | 否 | CHECK (reserved >= 0) |

组合规则　unique(merchant_id,sku_id)，check(reserved<=on_hand)，foreign key(merchant_id,sku_id) references skus(merchant_id,id)。

### reservations　库存预占

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | — |
| sku_id | 规格身份 | uuid | 否 | — |
| qty | 数量 | bigint | 否 | CHECK (qty > 0) |
| state | 业务状态 | text | 否 | CHECK (state IN ('active', 'consumed', 'released')) |

组合规则　unique(order_id,sku_id)，foreign key(order_id,sku_id,qty) references order_lines(order_id,sku_id,qty)。

### stock_moves　库存流水

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| sku_id | 规格身份 | uuid | 否 | REFERENCES skus(id) |
| source_id | 流水来源标识 | uuid | 否 | — |
| action | 动作类型 | text | 否 | CHECK (action IN ('initial', 'reserve', 'release', 'consume', 'return', 'adjust')) |
| delta_hand | 在库增减量 | bigint | 否 | — |
| delta_reserved | 预占增减量 | bigint | 否 | — |
| reason | 原因 | text | 否 | — |

组合规则　unique(source_id,sku_id,action)，check(delta_hand<>0 or delta_reserved<>0)。

### shipments　整单发货

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| carrier | 承运商 | text | 否 | — |
| tracking | 运单号 | text | 否 | — |
| shipped_at | 发货时间 | timestamptz | 否 | — |
| received_at | 到账或签收时间 | timestamptz | 是 | — |

组合规则　unique(order_id)。

## 收款与售后
### attempts　支付尝试

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| attempt_no | 支付尝试序号 | bigint | 否 | CHECK (attempt_no > 0) |
| request_key | 幂等请求号 | text | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('new', 'pending', 'unknown', 'paid', 'failed', 'closed')) |
| provider_ref | 渠道请求引用 | text | 是 | — |

组合规则　unique(order_id,attempt_no)，unique(request_key)。

### bank_instructions　转账指引

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| reference | 转账附言 | text | 否 | — |
| beneficiary_cipher | 受益人密文 | text | 否 | — |
| proof_id | 转账水单 | uuid | 是 | REFERENCES files(id) |

组合规则　unique(order_id)，unique(reference)。

### receipts　实收含异常款

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| external_tx | 渠道流水号 | text | 否 | — |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| amount | 金额最小单位 | bigint | 否 | CHECK (amount > 0) |
| received_at | 到账或签收时间 | timestamptz | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('unmatched', 'matched', 'exception', 'returned')) |
| payer_cipher | 付款人密文 | text | 是 | — |
| maker_id | 经办人 | uuid | 是 | 见 V1.3 约束 |
| reference | 附言 | text | 是 | 见 V1.3 约束 |
| evidence_ids | 证据文件标识集合 | uuid[] | 是 | 见 V1.3 约束 |

组合规则　unique(account_id,external_tx)，unique(id,account_id,currency,amount)。

### verifications　双人复核

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| receipt_id | 实收记录 | uuid | 否 | REFERENCES receipts(id) |
| maker_id | 经办人 | uuid | 否 | REFERENCES users(id) |
| checker_id | 复核人 | uuid | 否 | REFERENCES users(id) |
| decision | 复核决定 | text | 否 | CHECK (decision IN ('approve', 'reject')) |
| evidence | 证据引用 | jsonb | 否 | — |

组合规则　check(maker_id<>checker_id)。

### allocations　足额分配

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | — |
| receipt_id | 实收记录 | uuid | 否 | — |
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| amount | 金额最小单位 | bigint | 否 | CHECK (amount > 0) |

组合规则　unique(order_id)，unique(receipt_id)，foreign key(order_id,account_id,currency,amount) references orders(id,account_id,currency,total)，foreign key(receipt_id,account_id,currency,amount) references receipts(id,account_id,currency,amount)。

### cases　售后申请

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 否 | REFERENCES orders(id) |
| state | 业务状态 | text | 否 | CHECK (state IN ('open', 'review', 'dispute', 'refunding', 'failed', 'done', 'rejected')) |
| requested | 申请金额最小单位 | bigint | 否 | CHECK (requested > 0) |
| reason | 原因 | text | 否 | — |
| evidence | 证据引用 | jsonb | 否 | — |
| due_at | 处理截止 | timestamptz | 否 | — |
| requested_parts | 申请三项美分金额 | jsonb | 是 | 见 V1.3 约束 |

组合规则　unique(id,order_id)。

### refunds　正常退款

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| case_id | 售后单 | uuid | 否 | — |
| order_id | 订单 | uuid | 否 | REFERENCES allocations(order_id) |
| request_key | 幂等请求号 | text | 否 | — |
| goods | 商品金额最小单位 | bigint | 否 | CHECK (goods >= 0) |
| freight | 运费最小单位 | bigint | 否 | CHECK (freight >= 0) |
| tax | 税费最小单位 | bigint | 否 | CHECK (tax >= 0) |
| state | 业务状态 | text | 否 | CHECK (state IN ('pending', 'unknown', 'paid', 'failed')) |
| external_ref | 外部引用 | text | 是 | — |

组合规则　unique(request_key)，foreign key(case_id,order_id) references cases(id,order_id)，check(goods+freight+tax>0)。

### returns_unmatched　异常款退回

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| receipt_id | 实收记录 | uuid | 否 | REFERENCES receipts(id) |
| request_key | 幂等请求号 | text | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('pending', 'unknown', 'paid', 'failed')) |
| evidence | 证据引用 | jsonb | 否 | — |

组合规则　unique(receipt_id)，unique(request_key)。

## 记账与结算
### journals　会计凭证

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| posting_tx | 过账事务号 | xid8 | 否 | DEFAULT pg_current_xact_id() |
| book | 账套 | text | 否 | — |
| event_key | 事件去重键 | text | 否 | — |
| order_id | 订单 | uuid | 是 | REFERENCES orders(id) |
| reversal_id | 原始凭证 | uuid | 是 | REFERENCES journals(id) |
| memo | 记账摘要 | text | 否 | — |

组合规则　unique(book,event_key)。

### entries　借贷分录

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| journal_id | 会计凭证 | uuid | 否 | REFERENCES journals(id) |
| account_code | 会计科目 | text | 否 | — |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| side | 借贷方向 | text | 否 | CHECK (side IN ('debit', 'credit')) |
| amount | 金额最小单位 | bigint | 否 | CHECK (amount > 0) |

### payouts　出款指令

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| request_key | 幂等请求号 | text | 否 | — |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| amount | 金额最小单位 | bigint | 否 | CHECK (amount > 0) |
| state | 业务状态 | text | 否 | CHECK (state IN ('review', 'sending', 'unknown', 'paid', 'failed')) |
| external_ref | 外部引用 | text | 是 | — |
| cancelled_at | 撤销时刻 | timestamptz | 是 | 仅 review 允许，三字段同时设置 |
| cancelled_by | 撤销经办人 | uuid | 是 | users |
| cancel_reason | 撤销原因 | text | 是 | 非空白 |

组合规则　unique(request_key)，unique(id,merchant_id)。

### payout_items　结算明细

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| payout_id | 出款指令 | uuid | 否 | — |
| merchant_id | 商家 | uuid | 否 | REFERENCES merchants(id) |
| order_id | 订单 | uuid | 否 | — |
| adjustment_key | 调账业务号 | text | 否 | — |
| amount | 金额最小单位 | bigint | 否 | — |
| voided_at | 批次失效时间 | timestamptz | 是 | 由批次撤销触发器维护 |

组合规则　仅未撤销行唯一 (order_id,adjustment_key)，foreign key(payout_id,merchant_id) references payouts(id,merchant_id)，foreign key(order_id,merchant_id) references orders(id,merchant_id)，check(amount<>0)。

### statements　渠道账单

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| batch_no | 账单批次 | text | 否 | — |
| line_no | 账单行号 | bigint | 否 | CHECK (line_no > 0) |
| external_tx | 渠道流水号 | text | 否 | — |
| kind | 业务分类 | text | 否 | — |
| currency | 币种 | varchar(3) | 否 | CHECK (currency ~ '^[A-Z]{3}$') |
| amount | 金额最小单位 | bigint | 否 | — |
| import_id | 同账户同批次导入 | uuid | 是 | 见 V1.3 约束 |

组合规则　unique(account_id,batch_no,line_no)。

### differences　对账差异

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| batch_no | 账单批次 | text | 否 | — |
| statement_id | 账单行 | uuid | 是 | REFERENCES statements(id) |
| internal_ref | 内部凭证引用 | text | 是 | — |
| reason | 原因 | text | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('open', 'resolved')) |
| resolution | 处理依据 | jsonb | 是 | — |

组合规则　check(state<>'resolved' or resolution is not null)。

## 运营与可靠性
### idempotency　幂等结果

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| actor_id | 操作用户 | uuid | 否 | REFERENCES users(id) |
| operation | 命令名称 | text | 否 | — |
| request_key | 幂等请求号 | text | 否 | — |
| digest | 请求摘要 | text | 否 | — |
| result | 命令结果 | jsonb | 是 | — |
| expires_at | 到期时间 | timestamptz | 否 | — |

组合规则　unique(actor_id,operation,request_key)。

### inbox　渠道通知

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| account_id | 渠道账户 | uuid | 否 | REFERENCES accounts(id) |
| event_key | 事件去重键 | text | 否 | — |
| payload | 事件载荷 | jsonb | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('new', 'processing', 'done', 'error')) |
| available_at | 下次可处理时间 | timestamptz | 否 | — |

组合规则　unique(account_id,event_key)。

### outbox　业务事件

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| event_key | 事件去重键 | text | 否 | — |
| aggregate_id | 聚合根标识 | uuid | 否 | — |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| event_type | 事件类型 | text | 否 | — |
| payload | 事件载荷 | jsonb | 否 | — |

组合规则　unique(event_key)。

### delivery　消费租约

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| event_id | 业务事件 | uuid | 否 | REFERENCES outbox(id) |
| target | 目标对象 | text | 否 | — |
| recipient | 接收目标 | text | 否 | — |
| state | 业务状态 | text | 否 | CHECK (state IN ('ready', 'leased', 'done', 'failed')) |
| available_at | 下次可处理时间 | timestamptz | 否 | — |
| lease_token | 租约令牌 | uuid | 是 | — |
| attempts | 已领取次数 | bigint | 否 | CHECK (attempts >= 0) |

组合规则　unique(event_id,target,recipient)，check(state<>'leased' or lease_token is not null)。

### notifications　站内消息

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| event_id | 业务事件 | uuid | 否 | REFERENCES outbox(id) |
| user_id | 用户 | uuid | 否 | REFERENCES users(id) |
| content | 展示内容 | jsonb | 否 | — |
| read_at | 已读时间 | timestamptz | 是 | — |
| target_path | 站内路径 | text | 是 | 见 V1.3 约束 |

组合规则　unique(event_id,user_id)。

### content　内容与协议

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| kind | 业务分类 | text | 否 | — |
| slug | 网址别名 | text | 否 | — |
| locale | 语言地区 | text | 否 | — |
| version | 业务版本 | bigint | 否 | CHECK (version > 0) |
| body | 正文 | jsonb | 否 | — |
| starts_at | 开始时间 | timestamptz | 否 | — |
| ends_at | 结束时间 | timestamptz | 是 | — |

组合规则　unique(kind,slug,locale,version)，check(ends_at is null or starts_at<ends_at)。

### audit　操作审计

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| actor_id | 操作用户 | uuid | 是 | REFERENCES users(id) |
| request_id | 请求追踪号 | text | 否 | — |
| action | 动作类型 | text | 否 | — |
| target | 目标对象 | text | 否 | — |
| reason | 原因 | text | 否 | — |
| changes | 变更摘要 | jsonb | 否 | — |


## V1.2 新增业务记录
### case_decisions　裁决历史

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| case_id | 售后单 | uuid | 否 | cases |
| stage | 裁决层级 | text | 否 | supplier / platform |
| actor_id | 裁决人 | uuid | 否 | users |
| outcome | 裁决结果 | text | 否 | approve / reject |
| reason | 依据 | text | 否 | 非空白 |
| appeal_until | 申诉截止 | timestamptz | 是 | 仅商家拒绝必填，须晚于创建 |
| is_final | 终裁标志 | boolean | 是 | 生成，stage 非空保证实际有值 |

每个案件每级一次，禁止修改删除。

### holds　多原因冻结

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 订单 | uuid | 是 | orders |
| product_id | 商品 | uuid | 是 | products |
| scope | 阻断范围 | text | 否 | publish / ship / settle / all |
| source_key | 冻结来源 | text | 否 | 全局唯一 |
| reason | 冻结依据 | text | 否 | 非空白 |
| opened_by | 经办人 | uuid | 否 | users |
| released_by | 解除人 | uuid | 是 | users |
| released_at | 解除时刻 | timestamptz | 是 | 不早于创建 |
| release_reason | 解除原因 | text | 是 | 非空白 |

商品和订单二选一。解除信息三项同时填写，仅允许一次。

### fund_attempts　资金操作尝试

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| payout_id | 出款 | uuid | 是 | payouts |
| return_id | 异常款退回 | uuid | 是 | returns_unmatched |
| refund_id | 普通退款 | uuid | 是 | refunds |
| attempt_no | 指令内序号 | integer | 否 | 正数 |
| request_key | 本地尝试标识 | text | 否 | 全局唯一，非渠道业务号 |
| state | 尝试状态 | text | 否 | pending / unknown / paid / failed |
| provider_ref | 渠道引用 | text | 是 | 回执号 |
| evidence | 终态证据 | jsonb | 是 | 终态要求非空对象 |
| finished_at | 结束时间 | timestamptz | 是 | 仅终态必填 |

只关联一个父记录。父记录和序号唯一，非失败尝试最多一个。

### return_checks　退货验收

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 原订单 | uuid | 否 | 关联订单行及售后单 |
| case_id | 退款案件 | uuid | 否 | 同订单 cases |
| sku_id | 验收规格 | uuid | 否 | 同订单 order_lines |
| inspected_by | 验收人 | uuid | 否 | users |
| inspection_ref | 验收批号 | text | 否 | 与 SKU 联合唯一 |
| qty | 验收入库量 | bigint | 否 | 正整数，累计不超成交量 |
| evidence | 验收凭证 | jsonb | 否 | 非空对象 |

验收记录不可改删。入库流水以验收 ID、SKU 和 return 去重。

### disputes　拒付和追偿

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| order_id | 原订单 | uuid | 否 | allocations.order_id |
| kind | 工单类型 | text | 否 | chargeback / recovery |
| parent_id | 原拒付单 | uuid | 是 | 同订单 disputes，仅追偿可填 |
| external_key | 外部事件号 | text | 否 | 全局唯一，含渠道命名空间 |
| amount | 争议金额 | bigint | 否 | 正数，原单最小货币单位 |
| liable_party | 责任主体 | text | 否 | platform / merchant / buyer / channel / pending |
| assignee_id | 处理人 | uuid | 否 | users |
| evidence | 争议证据 | jsonb | 否 | 非空对象 |
| state | 工单状态 | text | 否 | open / resolved |
| journal_id | 处理凭证 | uuid | 是 | 同订单 journals |
| resolved_at | 结案时间 | timestamptz | 是 | 结案必填 |

结案要求凭证及明确责任方。结案记录不可再改。

### migration_review　升级复核

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| origin_table | 来源表 | text | 否 | 旧库表名 |
| row_id | 旧记录 | uuid | 否 | 与来源表联合唯一 |
| reason | 待核内容 | text | 否 | 升级脚本写入 |
| reviewed_by | 复核人 | uuid | 是 | users |
| reviewed_at | 确认时间 | timestamptz | 是 | 与复核人与结论同时写入 |
| resolution | 处理结论 | text | 是 | 非空白，注明凭证引用 |

跨表来源不建通用外键，按来源表和 ID 联查。

## V1.3　新增业务记录

### checkout_previews　试算快照

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| buyer_id | 买家 | uuid | 否 | 见 V1.3 约束 |
| merchant_id | 商家 | uuid | 否 | 见 V1.3 约束 |
| version | 并发版本 | text | 否 | 见 V1.3 约束 |
| payload | 预览明细与费用 | jsonb | 否 | 见 V1.3 约束 |
| expires_at | 过期时间 | timestamptz | 否 | 见 V1.3 约束 |

### approvals　财务双人审批

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| action | 授权动作 | text | 否 | 见 V1.3 约束 |
| target_id | 目标资源 | uuid | 否 | 见 V1.3 约束 |
| version | 并发版本 | text | 否 | 见 V1.3 约束 |
| maker_id | 经办人 | uuid | 否 | 见 V1.3 约束 |
| reason | 原因 | text | 否 | 见 V1.3 约束 |
| evidence_ids | 证据文件标识集合 | uuid[] | 否 | 见 V1.3 约束 |
| checker_id | 独立复核人 | uuid | 是 | 见 V1.3 约束 |
| consumed_at | 消费时间 | timestamptz | 是 | 见 V1.3 约束 |

### collection_changes　收款账户变更

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| merchant_id | 商家 | uuid | 否 | 见 V1.3 约束 |
| version | 并发版本 | text | 否 | 见 V1.3 约束 |
| maker_id | 经办人 | uuid | 否 | 见 V1.3 约束 |
| provider_account_ref | 渠道托管引用 | text | 否 | 见 V1.3 约束 |
| old_mask | 原账号掩码 | text | 否 | 见 V1.3 约束 |
| new_mask | 新账号掩码 | text | 否 | 见 V1.3 约束 |
| reason | 原因 | text | 否 | 见 V1.3 约束 |
| decision | 审核结果 | text | 否 | 'pending'::text |
| checker_id | 独立复核人 | uuid | 是 | 见 V1.3 约束 |
| reviewed_at | 复核时间 | timestamptz | 是 | 见 V1.3 约束 |
| review_reason | 复核依据 | text | 是 | 见 V1.3 约束 |

### statement_imports　账单导入

| 字段 | 说明 | 类型 | 可空 | 取值、引用或默认值 |
|---|---|---|---|---|
| account_id | 渠道账户 | uuid | 否 | 见 V1.3 约束 |
| batch_no | 渠道批次 | text | 否 | 见 V1.3 约束 |
| file_id | 上传文件 | uuid | 否 | 见 V1.3 约束 |
| maker_id | 经办人 | uuid | 否 | 见 V1.3 约束 |
| status | 导入进度 | text | 否 | 'queued'::text |
| lines | 总行数 | bigint | 否 | 0 |
| unresolved | 未决差异数 | bigint | 否 | 0 |
| reconciled_at | 对平时刻 | timestamptz | 是 | 见 V1.3 约束 |


### V1.3 约束与关联

新直购必须引用同店同买家未过期 priced 试算，唯一消费。审批按动作、目标和版本唯一，申请证据非空，与收款变更均禁止自审、重复消费。每商家限一条 pending 变更。账单按账户与批次唯一，queued、processing、done、failed 分开记录。仅 done 且行数正、未决数零可记录对平。重新结算前重核差异和覆盖度。旧记录缺少证明须补核。

## 跨表及访问路径补充

- products 的发布指针与商品 ID 联合指向 revisions。inquiries 的当前报价与询价 ID 联合指向 quote_versions。
- journals 增加 (id, order_id) 唯一约束，供拒付及追偿凭证使用。
- CREATE UNIQUE INDEX one_payment ON mall.attempts (order_id) WHERE (state = ANY (ARRAY['new', 'pending', 'unknown', 'paid']))
- CREATE INDEX audit_time ON mall.audit USING brin (created_at)
- CREATE INDEX buyers_company ON mall.buyers (company_id)
- CREATE INDEX time_to_appeal ON mall.case_decisions (appeal_until, case_id) WHERE (appeal_until IS NOT NULL)
- CREATE UNIQUE INDEX one_case ON mall.cases (order_id) WHERE (state = ANY (ARRAY['open', 'review', 'dispute', 'refunding', 'failed']))
- CREATE UNIQUE INDEX rate_platform ON mall.commissions (effective_at) WHERE (merchant_id IS NULL)
- CREATE UNIQUE INDEX rate_store ON mall.commissions (merchant_id, effective_at) WHERE (merchant_id IS NOT NULL)
- CREATE INDEX consumption ON mall.delivery (available_at, id) WHERE (state = ANY (ARRAY['ready', 'leased']))
- CREATE INDEX dispute_queue ON mall.disputes (assignee_id, created_at) WHERE (state = 'open')
- CREATE INDEX ledger_lookup ON mall.entries (journal_id, currency)
- CREATE UNIQUE INDEX one_fund_payout ON mall.fund_attempts (payout_id) WHERE (state <> 'failed')
- CREATE UNIQUE INDEX one_fund_refund ON mall.fund_attempts (refund_id) WHERE (state <> 'failed')
- CREATE UNIQUE INDEX one_fund_return ON mall.fund_attempts (return_id) WHERE (state <> 'failed')
- CREATE INDEX held_orders ON mall.holds (order_id, scope) WHERE (released_at IS NULL)
- CREATE INDEX held_products ON mall.holds (product_id) WHERE (released_at IS NULL)
- CREATE INDEX idempotency_expiry ON mall.idempotency (expires_at)
- CREATE INDEX webhook_pending ON mall.inbox (available_at, id) WHERE (state = ANY (ARRAY['new', 'error', 'processing']))
- CREATE INDEX buyer_inquiries ON mall.inquiries (buyer_id, state, created_at DESC, id DESC)
- CREATE INDEX response_due ON mall.inquiries (response_since, id) WHERE (state = 'supplier')
- CREATE INDEX supplier_inquiries ON mall.inquiries (merchant_id, state, due_at)
- CREATE INDEX inquiry_lines_sku ON mall.inquiry_lines (merchant_id, sku_id)
- CREATE INDEX messages_thread ON mall.messages (inquiry_id, created_at, id)
- CREATE INDEX review_backlog ON mall.migration_review (origin_table, row_id) WHERE (reviewed_at IS NULL)
- CREATE INDEX unread ON mall.notifications (user_id, created_at DESC) WHERE (read_at IS NULL)
- CREATE INDEX order_lines_sku ON mall.order_lines (merchant_id, sku_id)
- CREATE INDEX arrival_due ON mall.orders (delivery_due_at, id) WHERE (shipping_state = 'shipped')
- CREATE INDEX buyer_history ON mall.orders (buyer_id, created_at DESC, id DESC)
- CREATE INDEX closing_due ON mall.orders (expires_at, id) WHERE (state = 'pending')
- CREATE INDEX eligible_due ON mall.orders (completed_at, id) WHERE ((settlement_state = 'waiting') AND (exclusion IS NULL) AND (state = 'completed'))
- CREATE INDEX merchant_queue ON mall.orders (merchant_id, state, created_at DESC, id DESC)
- CREATE UNIQUE INDEX one_conversion ON mall.orders (quote_id) WHERE (quote_id IS NOT NULL)
- CREATE INDEX shipping_due ON mall.orders (ship_due_at, id) WHERE ((state = 'active') AND (shipping_state = 'waiting'))
- CREATE INDEX verifying_due ON mall.orders (verifying_since, id) WHERE (payment_state = 'verifying')
- CREATE UNIQUE INDEX live_item ON mall.payout_items (order_id, adjustment_key) WHERE (voided_at IS NULL)
- CREATE INDEX payout_detail ON mall.payout_items (payout_id)
- CREATE INDEX pending_review ON mall.payouts (created_at, id) WHERE ((state = 'review') AND (cancelled_at IS NULL))
- CREATE INDEX catalog_live ON mall.products (category_id, created_at DESC, id DESC) WHERE (state = 'live')
- CREATE UNIQUE INDEX one_case_refund_v12 ON mall.refunds (case_id) WHERE (state <> 'failed')
- CREATE INDEX refund_order ON mall.refunds (order_id, state)
- CREATE INDEX returns_by_order ON mall.return_checks (order_id, sku_id)
- CREATE INDEX review_queue ON mall.revisions (created_at, id) WHERE (state = 'pending')
- CREATE INDEX statement_match ON mall.statements (account_id, external_tx, kind)
- CREATE INDEX sku_activity ON mall.stock_moves (sku_id, created_at DESC)

- approval_once 约束动作、目标和版本唯一。one_collection 仅约束待审的商家变更。
