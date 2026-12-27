-- 0001_baseline_v1_3.sql · I0-02 受控副本（写入人 DBA-01，验收 QA-01，禁止自审）
-- 来源：docs/baseline/BL-1/B2B-Schema.sql（BL-1 只读镜像，1354 行，72339 字节，
--       SHA256 63664dd211a0e5881bfb217493132f4ccaf61a89c97be116eb1501a2f8940d3b）
-- 生成方式：逐字节复制原件全部行，仅删除第 2 行 `BEGIN;` 与第 1354 行 `COMMIT;`，
--           并在文件头追加本注释块；其余内容、注释、顺序与换行（CRLF）零改动，
--           未改写任何 SQL 语义（冻结决议 D-03；I0-冻结包 B.5）。
-- 原因：迁移器按 D-03/B.3 为每个版本包裹事务并在同一事务写入版本行，迁移文件不得自带事务语句；
--       原件自带的 `SET LOCAL search_path` 在迁移器事务内语义不变。
-- 编号：0001（迁移号由 DBA-01 统一分配，只追加、不复用、不跳号）；对应 BL-1 数据版本 V1.3。
-- 集群级七角色（mall_buyer/mall_supplier/mall_admin/mall_finance/mall_jobs/mall_callback/
-- mall_command，均 NOLOGIN）仍由本迁移创建；版本表 mall_meta.schema_migrations 由迁移器在 mall 之外创建，
-- 不计入 70 张业务表 / 571 个字段口径。
-- B2B PostgreSQL V1.3 fresh install, single transaction.

CREATE SCHEMA mall;

SET LOCAL search_path = mall, pg_catalog;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  password_hash text NOT NULL,
  verified_at timestamptz,
  state text NOT NULL CHECK (state IN ('active', 'locked', 'closed')),
  mfa_ref text,
  unique(email),
  check(email=lower(trim(email)))
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES users(id),
  audience text NOT NULL CHECK (audience IN ('buyer', 'supplier', 'admin')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  unique(token_hash)
);

CREATE TABLE tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES users(id),
  purpose text NOT NULL CHECK (purpose IN ('verify', 'reset')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  unique(token_hash)
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  code text NOT NULL,
  permissions jsonb NOT NULL,
  unique(code)
);

CREATE TABLE user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES users(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  unique(user_id,role_id)
);

CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  country varchar(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  legal_name text NOT NULL,
  reg_no text,
  contact_cipher text NOT NULL,
  unique(country,reg_no)
);

CREATE TABLE buyers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES users(id),
  company_id uuid NOT NULL REFERENCES companies(id),
  unique(user_id)
);

CREATE TABLE addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  buyer_id uuid NOT NULL REFERENCES buyers(id),
  country varchar(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  address_cipher text NOT NULL,
  version bigint NOT NULL CHECK (version > 0)
);

CREATE TABLE markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  country varchar(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  version bigint NOT NULL CHECK (version > 0),
  admission text NOT NULL CHECK (admission IN ('interest', 'invite', 'open')),
  rules jsonb NOT NULL,
  effective_at timestamptz NOT NULL,
  unique(country,version)
);

CREATE TABLE merchants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  company_id uuid NOT NULL REFERENCES companies(id),
  state text NOT NULL CHECK (state IN ('draft', 'pending', 'rejected', 'approved', 'suspended')),
  collection_ready boolean NOT NULL,
  unique(company_id)
);

CREATE TABLE members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role_code text NOT NULL,
  enabled boolean NOT NULL,
  unique(merchant_id,user_id)
);

CREATE TABLE stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  slug text NOT NULL,
  title text NOT NULL,
  profile jsonb NOT NULL,
  unique(merchant_id),
  unique(slug)
);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL REFERENCES users(id),
  merchant_id uuid REFERENCES merchants(id),
  object_key text NOT NULL,
  scan_state text NOT NULL CHECK (scan_state IN ('pending', 'clean', 'blocked')),
  mime text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  unique(object_key)
);

CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  market_id uuid NOT NULL REFERENCES markets(id),
  applicant_id uuid NOT NULL REFERENCES users(id),
  merchant_id uuid REFERENCES merchants(id),
  version bigint NOT NULL CHECK (version > 0),
  evidence jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('interest', 'draft', 'pending', 'approved', 'rejected')),
  reviewer_id uuid REFERENCES users(id),
  reason text,
  unique(merchant_id,version),
  check(state<>'rejected' or reason is not null)
);

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  parent_id uuid REFERENCES categories(id),
  code text NOT NULL,
  title text NOT NULL,
  attributes jsonb NOT NULL,
  enabled boolean NOT NULL,
  unique(code)
);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  category_id uuid NOT NULL REFERENCES categories(id),
  published_id uuid,
  state text NOT NULL CHECK (state IN ('draft', 'live', 'off')),
  unique(merchant_id,id),
  check(state<>'live' or published_id is not null)
);

CREATE TABLE revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id uuid NOT NULL REFERENCES products(id),
  version bigint NOT NULL CHECK (version > 0),
  title text NOT NULL,
  origin varchar(2) NOT NULL CHECK (origin ~ '^[A-Z]{2}$'),
  mode text NOT NULL CHECK (mode IN ('direct', 'quote', 'both')),
  content jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('draft', 'pending', 'approved', 'rejected')),
  reviewer_id uuid REFERENCES users(id),
  reason text,
  unique(product_id,version),
  unique(product_id,id)
);

CREATE TABLE skus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  product_id uuid NOT NULL,
  code text NOT NULL,
  enabled boolean NOT NULL,
  unique(merchant_id,code),
  unique(merchant_id,id),
  unique(product_id,id),
  foreign key(merchant_id,product_id) references products(merchant_id,id)
);

CREATE TABLE offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id uuid NOT NULL REFERENCES products(id),
  revision_id uuid NOT NULL,
  sku_id uuid NOT NULL,
  spec jsonb NOT NULL,
  unit text NOT NULL,
  moq bigint NOT NULL CHECK (moq > 0),
  step bigint NOT NULL CHECK (step > 0),
  grams bigint CHECK (grams > 0),
  unique(revision_id,sku_id),
  unique(revision_id,spec),
  foreign key(product_id,revision_id) references revisions(product_id,id),
  foreign key(product_id,sku_id) references skus(product_id,id)
);

CREATE TABLE tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  offer_id uuid NOT NULL REFERENCES offers(id),
  min_qty bigint NOT NULL CHECK (min_qty > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price>0 AND unit_price<>'NaN'::numeric),
  unique(offer_id,min_qty)
);

CREATE TABLE routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  ship_from varchar(2) NOT NULL CHECK (ship_from ~ '^[A-Z]{2}$'),
  destination varchar(2) NOT NULL CHECK (destination ~ '^[A-Z]{2}$'),
  version bigint NOT NULL CHECK (version > 0),
  tax_rule jsonb NOT NULL,
  terms jsonb NOT NULL,
  enabled boolean NOT NULL,
  unique(ship_from,destination,version)
);

CREATE TABLE freight (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  route_id uuid NOT NULL REFERENCES routes(id),
  version bigint NOT NULL CHECK (version > 0),
  mode text NOT NULL CHECK (mode IN ('fixed', 'weight', 'manual', 'blocked')),
  base_fee bigint CHECK (base_fee >= 0),
  base_g bigint CHECK (base_g > 0),
  step_g bigint CHECK (step_g > 0),
  step_fee bigint CHECK (step_fee >= 0),
  unique(merchant_id,route_id,version),
  check(mode not in ('fixed','weight') or base_fee is not null),
  check(mode<>'weight' or (base_g is not null and step_g is not null and step_fee is not null))
);

CREATE TABLE commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid REFERENCES merchants(id),
  rate_bp bigint NOT NULL CHECK (rate_bp >= 0),
  effective_at timestamptz NOT NULL,
  basis text NOT NULL,
  check(rate_bp<=10000)
);

CREATE TABLE carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  buyer_id uuid NOT NULL REFERENCES buyers(id),
  unique(buyer_id)
);

CREATE TABLE cart_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  cart_id uuid NOT NULL REFERENCES carts(id),
  sku_id uuid NOT NULL REFERENCES skus(id),
  qty bigint NOT NULL CHECK (qty > 0),
  version bigint NOT NULL CHECK (version > 0),
  unique(cart_id,sku_id)
);

CREATE TABLE inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  buyer_id uuid NOT NULL REFERENCES buyers(id),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  state text NOT NULL CHECK (state IN ('supplier', 'buyer', 'converted', 'refused', 'withdrawn', 'expired')),
  destination jsonb NOT NULL,
  current_quote uuid,
  due_at timestamptz,
  unique(id,merchant_id),
  unique(id,merchant_id,buyer_id)
);

CREATE TABLE inquiry_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  inquiry_id uuid NOT NULL,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  sku_id uuid NOT NULL,
  qty bigint NOT NULL CHECK (qty > 0),
  unique(inquiry_id,sku_id),
  foreign key(inquiry_id,merchant_id) references inquiries(id,merchant_id),
  foreign key(merchant_id,sku_id) references skus(merchant_id,id)
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  inquiry_id uuid NOT NULL REFERENCES inquiries(id),
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  file_id uuid REFERENCES files(id)
);

CREATE TABLE quote_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  inquiry_id uuid NOT NULL,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  buyer_id uuid NOT NULL REFERENCES buyers(id),
  version bigint NOT NULL CHECK (version > 0),
  expires_at timestamptz NOT NULL,
  goods bigint NOT NULL CHECK (goods >= 0),
  freight bigint NOT NULL CHECK (freight >= 0),
  tax bigint NOT NULL CHECK (tax >= 0),
  terms jsonb NOT NULL,
  unique(inquiry_id,version),
  unique(inquiry_id,id),
  unique(id,merchant_id,buyer_id),
  unique(id,merchant_id),
  foreign key(inquiry_id,merchant_id,buyer_id) references inquiries(id,merchant_id,buyer_id)
);

CREATE TABLE quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  quote_id uuid NOT NULL,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  sku_id uuid NOT NULL,
  qty bigint NOT NULL CHECK (qty > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price>0 AND unit_price<>'NaN'::numeric),
  moq_override boolean NOT NULL,
  unique(quote_id,sku_id),
  foreign key(quote_id,merchant_id) references quote_versions(id,merchant_id),
  foreign key(merchant_id,sku_id) references skus(merchant_id,id)
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  provider text NOT NULL,
  external_ref text NOT NULL,
  entity_id uuid NOT NULL REFERENCES companies(id),
  enabled boolean NOT NULL,
  unique(provider,external_ref)
);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_no text NOT NULL,
  buyer_id uuid NOT NULL REFERENCES buyers(id),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  quote_id uuid,
  route_id uuid NOT NULL REFERENCES routes(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  commission_id uuid NOT NULL REFERENCES commissions(id),
  method text NOT NULL CHECK (method IN ('online', 'bank')),
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  goods bigint NOT NULL CHECK (goods >= 0),
  freight bigint NOT NULL CHECK (freight >= 0),
  tax bigint NOT NULL CHECK (tax >= 0),
  total bigint NOT NULL CHECK (total > 0),
  expires_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'closing', 'active', 'completed', 'closed')),
  payment_state text NOT NULL CHECK (payment_state IN ('unpaid', 'processing', 'verifying', 'paid', 'partial_refund', 'refunded')),
  shipping_state text NOT NULL CHECK (shipping_state IN ('waiting', 'shipped', 'received')),
  case_state text NOT NULL CHECK (case_state IN ('none', 'open', 'resolved')),
  settlement_state text NOT NULL CHECK (settlement_state IN ('waiting', 'frozen', 'ready', 'paying', 'paid', 'exception')),
  version bigint NOT NULL CHECK (version > 0),
  completed_at timestamptz,
  unique(order_no),
  unique(id,merchant_id),
  unique(id,account_id,currency,total),
  check(total=goods+freight+tax),
  check(currency='USD'),
  foreign key(quote_id,merchant_id,buyer_id) references quote_versions(id,merchant_id,buyer_id)
);

CREATE TABLE snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  schema_version bigint NOT NULL CHECK (schema_version > 0),
  terms jsonb NOT NULL,
  address_cipher text NOT NULL,
  rate_bp bigint NOT NULL CHECK (rate_bp >= 0),
  unique(order_id),
  check(rate_bp<=10000)
);

CREATE TABLE order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  sku_id uuid NOT NULL,
  qty bigint NOT NULL CHECK (qty > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price>0 AND unit_price<>'NaN'::numeric),
  amount bigint NOT NULL CHECK (amount >= 0),
  description jsonb NOT NULL,
  unique(order_id,sku_id),
  unique(order_id,sku_id,qty),
  foreign key(order_id,merchant_id) references orders(id,merchant_id),
  foreign key(merchant_id,sku_id) references skus(merchant_id,id),
  check(amount=round(unit_price*qty*100))
);

CREATE TABLE order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  version bigint NOT NULL CHECK (version > 0),
  actor_id uuid REFERENCES users(id),
  change_set jsonb NOT NULL,
  reason text NOT NULL,
  unique(order_id,version)
);

CREATE TABLE stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  sku_id uuid NOT NULL,
  on_hand bigint NOT NULL CHECK (on_hand >= 0),
  reserved bigint NOT NULL CHECK (reserved >= 0),
  unique(merchant_id,sku_id),
  check(reserved<=on_hand),
  foreign key(merchant_id,sku_id) references skus(merchant_id,id)
);

CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL,
  sku_id uuid NOT NULL,
  qty bigint NOT NULL CHECK (qty > 0),
  state text NOT NULL CHECK (state IN ('active', 'consumed', 'released')),
  unique(order_id,sku_id),
  foreign key(order_id,sku_id,qty) references order_lines(order_id,sku_id,qty)
);

CREATE TABLE stock_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sku_id uuid NOT NULL REFERENCES skus(id),
  source_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('initial', 'reserve', 'release', 'consume', 'return', 'adjust')),
  delta_hand bigint NOT NULL,
  delta_reserved bigint NOT NULL,
  reason text NOT NULL,
  unique(source_id,sku_id,action),
  check(delta_hand<>0 or delta_reserved<>0)
);

CREATE TABLE shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  carrier text NOT NULL,
  tracking text NOT NULL,
  shipped_at timestamptz NOT NULL,
  received_at timestamptz,
  unique(order_id)
);

CREATE TABLE attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  attempt_no bigint NOT NULL CHECK (attempt_no > 0),
  request_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('new', 'pending', 'unknown', 'paid', 'failed', 'closed')),
  provider_ref text,
  unique(order_id,attempt_no),
  unique(request_key)
);

CREATE TABLE bank_instructions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  reference text NOT NULL,
  beneficiary_cipher text NOT NULL,
  proof_id uuid REFERENCES files(id),
  unique(order_id),
  unique(reference)
);

CREATE TABLE receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  external_tx text NOT NULL,
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount bigint NOT NULL CHECK (amount > 0),
  received_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('unmatched', 'matched', 'exception', 'returned')),
  payer_cipher text,
  unique(account_id,external_tx),
  unique(id,account_id,currency,amount)
);

CREATE TABLE verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  receipt_id uuid NOT NULL REFERENCES receipts(id),
  maker_id uuid NOT NULL REFERENCES users(id),
  checker_id uuid NOT NULL REFERENCES users(id),
  decision text NOT NULL CHECK (decision IN ('approve', 'reject')),
  evidence jsonb NOT NULL,
  check(maker_id<>checker_id)
);

CREATE TABLE allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts(id),
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount bigint NOT NULL CHECK (amount > 0),
  unique(order_id),
  unique(receipt_id),
  foreign key(order_id,account_id,currency,amount) references orders(id,account_id,currency,total),
  foreign key(receipt_id,account_id,currency,amount) references receipts(id,account_id,currency,amount)
);

CREATE TABLE cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES orders(id),
  state text NOT NULL CHECK (state IN ('open', 'review', 'dispute', 'refunding', 'failed', 'done', 'rejected')),
  requested bigint NOT NULL CHECK (requested > 0),
  reason text NOT NULL,
  evidence jsonb NOT NULL,
  due_at timestamptz NOT NULL,
  unique(id,order_id)
);

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  case_id uuid NOT NULL,
  order_id uuid NOT NULL REFERENCES allocations(order_id),
  request_key text NOT NULL,
  goods bigint NOT NULL CHECK (goods >= 0),
  freight bigint NOT NULL CHECK (freight >= 0),
  tax bigint NOT NULL CHECK (tax >= 0),
  state text NOT NULL CHECK (state IN ('pending', 'unknown', 'paid', 'failed')),
  external_ref text,
  unique(request_key),
  foreign key(case_id,order_id) references cases(id,order_id),
  check(goods+freight+tax>0)
);

CREATE TABLE returns_unmatched (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  receipt_id uuid NOT NULL REFERENCES receipts(id),
  request_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'unknown', 'paid', 'failed')),
  evidence jsonb NOT NULL,
  unique(receipt_id),
  unique(request_key)
);

CREATE TABLE journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  posting_tx xid8 NOT NULL DEFAULT pg_current_xact_id(),
  book text NOT NULL,
  event_key text NOT NULL,
  order_id uuid REFERENCES orders(id),
  reversal_id uuid REFERENCES journals(id),
  memo text NOT NULL,
  unique(book,event_key)
);

CREATE TABLE entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  journal_id uuid NOT NULL REFERENCES journals(id),
  account_code text NOT NULL,
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  side text NOT NULL CHECK (side IN ('debit', 'credit')),
  amount bigint NOT NULL CHECK (amount > 0)
);

CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  request_key text NOT NULL,
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount bigint NOT NULL CHECK (amount > 0),
  state text NOT NULL CHECK (state IN ('review', 'sending', 'unknown', 'paid', 'failed')),
  external_ref text,
  unique(request_key),
  unique(id,merchant_id)
);

CREATE TABLE payout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payout_id uuid NOT NULL,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  order_id uuid NOT NULL,
  adjustment_key text NOT NULL,
  amount bigint NOT NULL,
  unique(order_id,adjustment_key),
  foreign key(payout_id,merchant_id) references payouts(id,merchant_id),
  foreign key(order_id,merchant_id) references orders(id,merchant_id),
  check(amount<>0)
);

CREATE TABLE statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  batch_no text NOT NULL,
  line_no bigint NOT NULL CHECK (line_no > 0),
  external_tx text NOT NULL,
  kind text NOT NULL,
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount bigint NOT NULL,
  unique(account_id,batch_no,line_no)
);

CREATE TABLE differences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  batch_no text NOT NULL,
  statement_id uuid REFERENCES statements(id),
  internal_ref text,
  reason text NOT NULL,
  state text NOT NULL CHECK (state IN ('open', 'resolved')),
  resolution jsonb,
  check(state<>'resolved' or resolution is not null)
);

CREATE TABLE idempotency (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL REFERENCES users(id),
  operation text NOT NULL,
  request_key text NOT NULL,
  digest text NOT NULL,
  result jsonb,
  expires_at timestamptz NOT NULL,
  unique(actor_id,operation,request_key)
);

CREATE TABLE inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  event_key text NOT NULL,
  payload jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('new', 'processing', 'done', 'error')),
  available_at timestamptz NOT NULL,
  unique(account_id,event_key)
);

CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_key text NOT NULL,
  aggregate_id uuid NOT NULL,
  version bigint NOT NULL CHECK (version > 0),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  unique(event_key)
);

CREATE TABLE delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES outbox(id),
  target text NOT NULL,
  recipient text NOT NULL,
  state text NOT NULL CHECK (state IN ('ready', 'leased', 'done', 'failed')),
  available_at timestamptz NOT NULL,
  lease_token uuid,
  attempts bigint NOT NULL CHECK (attempts >= 0),
  unique(event_id,target,recipient),
  check(state<>'leased' or lease_token is not null)
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES outbox(id),
  user_id uuid NOT NULL REFERENCES users(id),
  content jsonb NOT NULL,
  read_at timestamptz,
  unique(event_id,user_id)
);

CREATE TABLE content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  slug text NOT NULL,
  locale text NOT NULL,
  version bigint NOT NULL CHECK (version > 0),
  body jsonb NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  unique(kind,slug,locale,version),
  check(ends_at is null or starts_at<ends_at)
);

CREATE TABLE audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES users(id),
  request_id text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  reason text NOT NULL,
  changes jsonb NOT NULL
);


ALTER TABLE products ADD FOREIGN KEY(id,published_id) REFERENCES revisions(product_id,id);
ALTER TABLE inquiries ADD FOREIGN KEY(id,current_quote) REFERENCES quote_versions(inquiry_id,id);
CREATE UNIQUE INDEX one_conversion ON orders(quote_id) WHERE quote_id IS NOT NULL;
CREATE UNIQUE INDEX one_case ON cases(order_id) WHERE state IN ('open','review','dispute','refunding','failed');
CREATE UNIQUE INDEX one_payment ON attempts(order_id) WHERE state IN ('new','pending','unknown','paid');
CREATE UNIQUE INDEX rate_platform ON commissions(effective_at) WHERE merchant_id IS NULL;
CREATE UNIQUE INDEX rate_store ON commissions(merchant_id,effective_at) WHERE merchant_id IS NOT NULL;
CREATE INDEX buyer_history ON orders(buyer_id,created_at DESC,id DESC);
CREATE INDEX merchant_queue ON orders(merchant_id,state,created_at DESC,id DESC);
CREATE INDEX closing_due ON orders(expires_at,id) WHERE state='pending';
CREATE INDEX buyer_inquiries ON inquiries(buyer_id,state,created_at DESC,id DESC);
CREATE INDEX supplier_inquiries ON inquiries(merchant_id,state,due_at);
CREATE INDEX messages_thread ON messages(inquiry_id,created_at,id);
CREATE INDEX catalog_live ON products(category_id,created_at DESC,id DESC) WHERE state='live';
CREATE INDEX sku_activity ON stock_moves(sku_id,created_at DESC);
CREATE INDEX consumption ON delivery(available_at,id) WHERE state IN ('ready','leased');
CREATE INDEX webhook_pending ON inbox(available_at,id) WHERE state IN ('new','error','processing');
CREATE INDEX ledger_lookup ON entries(journal_id,currency);
CREATE INDEX refund_order ON refunds(order_id,state);
CREATE INDEX statement_match ON statements(account_id,external_tx,kind);
CREATE INDEX payout_detail ON payout_items(payout_id);
CREATE INDEX unread ON notifications(user_id,created_at DESC) WHERE read_at IS NULL;
CREATE INDEX audit_time ON audit USING brin(created_at);
CREATE INDEX idempotency_expiry ON idempotency(expires_at);
CREATE INDEX buyers_company ON buyers(company_id);
CREATE INDEX inquiry_lines_sku ON inquiry_lines(merchant_id,sku_id);
CREATE INDEX order_lines_sku ON order_lines(merchant_id,sku_id);
CREATE INDEX review_queue ON revisions(created_at,id) WHERE state='pending';

CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append only: %', TG_TABLE_NAME USING ERRCODE='23514'; END $$;

CREATE FUNCTION validate_journal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF NEW.posting_tx <> pg_current_xact_id()
    OR NOT EXISTS(SELECT FROM entries WHERE journal_id=NEW.id)
    OR EXISTS(SELECT FROM entries WHERE journal_id=NEW.id GROUP BY currency
              HAVING sum(CASE side WHEN 'debit' THEN amount ELSE -amount END)<>0)
 THEN RAISE EXCEPTION 'empty, invalid or unbalanced journal' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON journals
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_journal();

CREATE FUNCTION check_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM journals WHERE id=NEW.journal_id AND posting_tx=pg_current_xact_id())
 THEN RAISE EXCEPTION 'journal sealed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER same_transaction BEFORE INSERT ON entries FOR EACH ROW EXECUTE FUNCTION check_entry();
CREATE FUNCTION recheck_balance() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF (SELECT sum(CASE side WHEN 'debit' THEN amount ELSE -amount END) FROM entries
     WHERE journal_id=NEW.journal_id AND currency=NEW.currency)<>0
 THEN RAISE EXCEPTION 'unbalanced entries' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced_entries AFTER INSERT ON entries DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION recheck_balance();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON entries FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON journals FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON stock_moves FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON order_events FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON snapshots FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON order_lines FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON quote_versions FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON quote_lines FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON allocations FOR EACH ROW EXECUTE FUNCTION reject_change();

-- Restricted reader policy examples. Write roles are NOT granted here.
CREATE FUNCTION actor(scope text) RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.'||scope,true),'')::uuid
$$;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_read ON orders FOR SELECT USING (buyer_id=mall.actor('buyer_id') OR merchant_id=mall.actor('merchant_id'));
ALTER TABLE inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE inquiries FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_read ON inquiries FOR SELECT USING (buyer_id=mall.actor('buyer_id') OR merchant_id=mall.actor('merchant_id'));
ALTER TABLE quote_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE quote_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_read ON quote_versions FOR SELECT USING (buyer_id=mall.actor('buyer_id') OR merchant_id=mall.actor('merchant_id'));
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE files FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_read ON files FOR SELECT USING (owner_id=mall.actor('user_id'));
REVOKE ALL ON SCHEMA mall FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mall FROM PUBLIC;
-- V1.2, run once as isolated schema owner with CREATEROLE. Stop application writers.
SET LOCAL search_path = mall, pg_catalog;
-- Refuse to reuse existing cluster roles without review.
CREATE ROLE mall_buyer NOLOGIN;
CREATE ROLE mall_supplier NOLOGIN;
CREATE ROLE mall_admin NOLOGIN;
CREATE ROLE mall_finance NOLOGIN;
CREATE ROLE mall_jobs NOLOGIN;
CREATE ROLE mall_callback NOLOGIN;
CREATE ROLE mall_command NOLOGIN;
ALTER TABLE inquiries NO FORCE ROW LEVEL SECURITY;
ALTER TABLE orders NO FORCE ROW LEVEL SECURITY;
ALTER TABLE quote_versions NO FORCE ROW LEVEL SECURITY;

-- Q01-Q07
ALTER TABLE inquiries ADD COLUMN purpose text NOT NULL DEFAULT 'negotiation' CHECK(purpose IN ('negotiation','freight')),
 ADD COLUMN round_no integer NOT NULL DEFAULT 1 CHECK(round_no>0), ADD COLUMN response_since timestamptz;
UPDATE inquiries SET response_since=created_at;
ALTER TABLE inquiries ALTER COLUMN response_since SET DEFAULT now(), ALTER COLUMN response_since SET NOT NULL;
ALTER TABLE quote_versions ADD COLUMN round_no integer NOT NULL DEFAULT 1 CHECK(round_no>0);
ALTER TABLE inquiry_lines ADD COLUMN locked_price numeric(20,4) CHECK(locked_price>0 AND locked_price<'NaN'::numeric);
CREATE INDEX response_due ON inquiries(response_since,id) WHERE state='supplier';
CREATE FUNCTION check_round() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
DECLARE q inquiries%ROWTYPE; v quote_versions%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='inquiries' THEN
  IF NEW.purpose<>OLD.purpose THEN RAISE EXCEPTION 'immutable purpose'; END IF;
  IF NEW.state='supplier' AND OLD.state IN ('buyer','expired') THEN
   NEW.round_no:=OLD.round_no+1; NEW.response_since:=clock_timestamp(); NEW.current_quote:=NULL;
  ELSIF (NEW.round_no,NEW.response_since) IS DISTINCT FROM (OLD.round_no,OLD.response_since) THEN RAISE EXCEPTION 'invalid round'; END IF;
  IF NEW.state IN ('buyer','converted') THEN
   SELECT * INTO STRICT v FROM quote_versions WHERE id=NEW.current_quote AND inquiry_id=NEW.id AND round_no=NEW.round_no;
   IF NEW.purpose='freight' AND (NOT EXISTS(SELECT FROM inquiry_lines WHERE inquiry_id=NEW.id)
   OR EXISTS(SELECT FROM inquiry_lines l WHERE l.inquiry_id=NEW.id AND NOT EXISTS
     (SELECT FROM quote_lines x WHERE x.quote_id=v.id AND x.sku_id=l.sku_id AND x.qty=l.qty AND x.unit_price=l.locked_price AND NOT x.moq_override))
   OR v.goods IS DISTINCT FROM (SELECT sum(round(qty*locked_price*100)) FROM inquiry_lines WHERE inquiry_id=NEW.id))
   THEN RAISE EXCEPTION 'incomplete freight quote'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='quote_lines' THEN SELECT * INTO STRICT v FROM quote_versions WHERE id=NEW.quote_id;
 ELSE v.inquiry_id:=NEW.inquiry_id; END IF;
 SELECT * INTO STRICT q FROM inquiries WHERE id=v.inquiry_id FOR UPDATE;
 IF TG_TABLE_NAME='quote_versions' THEN
  IF NEW.round_no<>q.round_no THEN RAISE EXCEPTION 'stale quote round'; END IF;
 ELSIF TG_TABLE_NAME='inquiry_lines' THEN
  IF q.purpose='freight' AND NEW.locked_price IS NULL THEN RAISE EXCEPTION 'missing locked price'; END IF;
  IF EXISTS(SELECT FROM quote_versions WHERE inquiry_id=q.id) THEN RAISE EXCEPTION 'requirements sealed'; END IF;
 ELSE
  IF v.round_no<>q.round_no OR q.current_quote=v.id OR q.state NOT IN ('supplier','buyer') THEN RAISE EXCEPTION 'quote sealed'; END IF;
  IF q.purpose='freight' AND (NEW.moq_override OR NOT EXISTS(SELECT FROM inquiry_lines WHERE inquiry_id=q.id AND sku_id=NEW.sku_id AND qty=NEW.qty AND locked_price=NEW.unit_price)) THEN RAISE EXCEPTION 'freight price changed'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER round_guard BEFORE UPDATE ON inquiries FOR EACH ROW EXECUTE FUNCTION check_round();
CREATE TRIGGER round_match BEFORE INSERT ON quote_versions FOR EACH ROW EXECUTE FUNCTION check_round();
CREATE TRIGGER freight_guard BEFORE INSERT ON quote_lines FOR EACH ROW EXECUTE FUNCTION check_round();
CREATE TRIGGER price_guard BEFORE INSERT ON inquiry_lines FOR EACH ROW EXECUTE FUNCTION check_round();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON inquiry_lines FOR EACH ROW EXECUTE FUNCTION reject_change();

-- D03/D04/D06
CREATE TABLE case_decisions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 case_id uuid NOT NULL REFERENCES cases, stage text NOT NULL CHECK(stage IN ('supplier','platform')),
 actor_id uuid NOT NULL REFERENCES users, outcome text NOT NULL CHECK(outcome IN ('approve','reject')),
 reason text NOT NULL CHECK(btrim(reason)<>''), appeal_until timestamptz,
 is_final boolean GENERATED ALWAYS AS (stage='platform') STORED,
 UNIQUE(case_id,stage), CHECK((stage='supplier' AND outcome='reject')=(appeal_until IS NOT NULL)),
 CHECK(appeal_until IS NULL OR appeal_until>created_at));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON case_decisions FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE FUNCTION adjudicate() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
DECLARE s text;
BEGIN
 IF TG_TABLE_NAME='case_decisions' THEN
  SELECT state INTO STRICT s FROM cases WHERE id=NEW.case_id FOR UPDATE;
  IF NOT ((s IN ('open','review') AND NEW.stage='supplier') OR (s='dispute' AND NEW.stage='platform')) THEN RAISE EXCEPTION 'invalid decision stage'; END IF;
  UPDATE cases SET state=CASE NEW.outcome WHEN 'reject' THEN 'rejected' ELSE 'refunding' END WHERE id=NEW.case_id;
 ELSE
  IF OLD.state<>NEW.state AND NOT (
 (OLD.state='open' AND NEW.state IN ('review','dispute','refunding','rejected')) OR
 (OLD.state='review' AND NEW.state IN ('dispute','refunding','rejected')) OR
 (OLD.state='dispute' AND NEW.state IN ('refunding','rejected')) OR
 (OLD.state='rejected' AND NEW.state='dispute') OR
 (OLD.state='refunding' AND NEW.state IN ('done','failed')) OR (OLD.state='failed' AND NEW.state='refunding'))
 THEN RAISE EXCEPTION 'invalid case transition'; END IF;
 IF NEW.state='refunding' AND OLD.state NOT IN ('refunding','failed') AND NOT EXISTS
 (SELECT FROM case_decisions WHERE case_id=OLD.id AND outcome='approve' AND stage=CASE WHEN OLD.state='dispute' THEN 'platform' ELSE 'supplier' END)
 THEN RAISE EXCEPTION 'approval required'; END IF;
 IF OLD.state='rejected' AND NEW.state<>OLD.state AND (NEW.state<>'dispute'
    OR EXISTS(SELECT FROM case_decisions WHERE case_id=OLD.id AND is_final)
    OR NOT EXISTS(SELECT FROM case_decisions WHERE case_id=OLD.id AND stage='supplier' AND outcome='reject' AND appeal_until>clock_timestamp()))
  THEN RAISE EXCEPTION 'appeal denied'; END IF;
  IF NEW.state='rejected' AND OLD.state<>NEW.state AND NOT EXISTS(SELECT FROM case_decisions WHERE case_id=OLD.id AND outcome='reject' AND stage=CASE WHEN OLD.state='dispute' THEN 'platform' ELSE 'supplier' END) THEN RAISE EXCEPTION 'decision required'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER decide AFTER INSERT ON case_decisions FOR EACH ROW EXECUTE FUNCTION adjudicate();
CREATE TRIGGER appeal BEFORE UPDATE OF state ON cases FOR EACH ROW EXECUTE FUNCTION adjudicate();

-- O02, P03, H02, L04
ALTER TABLE orders ADD COLUMN verifying_since timestamptz, ADD COLUMN ship_due_at timestamptz,
 ADD COLUMN delivery_due_at timestamptz, ADD COLUMN exclusion text CHECK(exclusion IN ('unpaid_closed','zero_due','direct_collection')),
 ADD CONSTRAINT dates_ordered CHECK(delivery_due_at>=ship_due_at),
 ADD CONSTRAINT no_excluded_batch CHECK(exclusion IS NULL OR settlement_state NOT IN ('ready','paying'));
UPDATE orders SET verifying_since=created_at WHERE payment_state='verifying';
UPDATE orders SET exclusion='unpaid_closed' WHERE state='closed' AND payment_state='unpaid' AND settlement_state='waiting';
ALTER TABLE orders ADD CHECK ((payment_state='verifying')=(verifying_since IS NOT NULL));
CREATE INDEX verifying_due ON orders(verifying_since,id) WHERE payment_state='verifying';
CREATE INDEX shipping_due ON orders(ship_due_at,id) WHERE state='active' AND shipping_state='waiting';
CREATE INDEX arrival_due ON orders(delivery_due_at,id) WHERE shipping_state='shipped';
CREATE INDEX eligible_due ON orders(completed_at,id) WHERE settlement_state='waiting' AND exclusion IS NULL AND state='completed';

CREATE TABLE holds(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 order_id uuid REFERENCES orders, product_id uuid REFERENCES products,
 scope text NOT NULL CHECK(scope IN ('publish','ship','settle','all')),
 source_key text NOT NULL UNIQUE, reason text NOT NULL CHECK(btrim(reason)<>''),
 opened_by uuid NOT NULL REFERENCES users, released_by uuid REFERENCES users,
 released_at timestamptz, release_reason text,
 CHECK((product_id IS NOT NULL AND order_id IS NULL AND scope='publish') OR
       (order_id IS NOT NULL AND product_id IS NULL AND scope<>'publish')),
 CHECK((released_at IS NULL AND released_by IS NULL AND release_reason IS NULL) OR
 (released_at IS NOT NULL AND released_at>=created_at AND released_by IS NOT NULL AND nullif(btrim(release_reason),'') IS NOT NULL)));
CREATE INDEX held_orders ON holds(order_id,scope) WHERE released_at IS NULL;
CREATE INDEX held_products ON holds(product_id) WHERE released_at IS NULL;
CREATE FUNCTION manage_hold() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR
 (to_jsonb(NEW)-ARRAY['released_at','released_by','release_reason'])<>(to_jsonb(OLD)-ARRAY['released_at','released_by','release_reason'])) THEN RAISE EXCEPTION 'release only'; END IF;
 IF NEW.product_id IS NOT NULL THEN
  PERFORM FROM products WHERE id=NEW.product_id FOR UPDATE;
  IF TG_OP='INSERT' THEN UPDATE products SET state='off' WHERE id=NEW.product_id; END IF;
 ELSE
  PERFORM FROM orders WHERE id=NEW.order_id FOR UPDATE;
  IF TG_OP='INSERT' AND NEW.scope IN ('settle','all') THEN
   UPDATE orders SET settlement_state=CASE WHEN settlement_state='paying' THEN 'exception' ELSE 'frozen' END
   WHERE id=NEW.order_id AND settlement_state IN ('waiting','ready','paying');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hold_change BEFORE INSERT OR UPDATE ON holds FOR EACH ROW EXECUTE FUNCTION manage_hold();
CREATE TRIGGER immutable BEFORE DELETE ON holds FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE FUNCTION enforce_hold() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF TG_TABLE_NAME='products' THEN
  IF NEW.state='live' AND EXISTS(SELECT FROM holds WHERE product_id=NEW.id AND released_at IS NULL) THEN RAISE EXCEPTION 'publication blocked'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.payment_state='verifying' THEN
  NEW.verifying_since:=CASE WHEN TG_OP='UPDATE' AND OLD.payment_state='verifying' THEN OLD.verifying_since ELSE clock_timestamp() END;
 ELSE NEW.verifying_since:=NULL; END IF;
 IF NEW.state='closed' AND NEW.payment_state='unpaid' THEN NEW.exclusion:='unpaid_closed'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.shipping_state='shipped' AND OLD.shipping_state='waiting' AND (NEW.payment_state<>'paid' OR NEW.case_state='open' OR EXISTS(SELECT FROM holds WHERE order_id=NEW.id AND released_at IS NULL AND scope IN ('ship','all'))) THEN RAISE EXCEPTION 'shipment blocked'; END IF;
  IF NEW.settlement_state IN ('ready','paying','waiting') AND NEW.settlement_state<>OLD.settlement_state AND EXISTS(SELECT FROM holds WHERE order_id=NEW.id AND released_at IS NULL AND scope IN ('settle','all')) THEN RAISE EXCEPTION 'settlement blocked'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hold_guard BEFORE INSERT OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION enforce_hold();
CREATE TRIGGER publish_guard BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION enforce_hold();

-- Y01-Y06 and X01-X05
ALTER TABLE payouts ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancelled_by uuid REFERENCES users,
 ADD COLUMN cancel_reason text, ADD CONSTRAINT cancellation_valid CHECK(
 (cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL) OR
 (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND NULLIF(trim(cancel_reason),'') IS NOT NULL AND state='review'));
ALTER TABLE payout_items DROP CONSTRAINT payout_items_order_id_adjustment_key_key, ADD COLUMN voided_at timestamptz;
CREATE UNIQUE INDEX live_item ON payout_items(order_id,adjustment_key) WHERE voided_at IS NULL;
CREATE INDEX pending_review ON payouts(created_at,id) WHERE state='review' AND cancelled_at IS NULL;
CREATE FUNCTION payout_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
DECLARE p payouts%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='payout_items' THEN
  SELECT * INTO STRICT p FROM payouts WHERE id=NEW.payout_id FOR UPDATE;
  IF TG_OP='UPDATE' THEN
   IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR NEW.voided_at IS DISTINCT FROM p.cancelled_at OR
    to_jsonb(OLD)-'voided_at'<>to_jsonb(NEW)-'voided_at' THEN RAISE EXCEPTION 'invalid item edit'; END IF;
  ELSIF p.cancelled_at IS NOT NULL OR p.state<>'review' OR NEW.voided_at IS NOT NULL OR NOT EXISTS
   (SELECT FROM orders WHERE id=NEW.order_id AND currency=p.currency AND exclusion IS NULL AND settlement_state='ready' AND case_state<>'open')
   THEN RAISE EXCEPTION 'ineligible item'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'review' OR NEW.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'start in review'; END IF;
  RETURN NEW;
 END IF;
 IF (OLD.id,OLD.merchant_id,OLD.currency,OLD.amount,OLD.request_key) IS DISTINCT FROM
 (NEW.id,NEW.merchant_id,NEW.currency,NEW.amount,NEW.request_key) THEN RAISE EXCEPTION 'payout identity'; END IF;
 IF OLD.state<>NEW.state AND NOT ((OLD.state='review' AND NEW.state='sending') OR
 (OLD.state='sending' AND NEW.state IN ('unknown','paid','failed')) OR
 (OLD.state='unknown' AND NEW.state IN ('paid','failed')) OR (OLD.state='failed' AND NEW.state='review'))
 THEN RAISE EXCEPTION 'invalid payout transition'; END IF;
 IF OLD.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'batch cancelled'; END IF;
 IF NEW.cancelled_at IS NOT NULL AND OLD.state<>'review' THEN RAISE EXCEPTION 'not reviewable'; END IF;
 IF NEW.state='sending' AND OLD.state<>'sending' THEN
  PERFORM FROM orders o JOIN payout_items i ON o.id=i.order_id WHERE i.payout_id=NEW.id ORDER BY o.id FOR UPDATE OF o;
  IF OLD.state<>'review' OR NEW.amount IS DISTINCT FROM (SELECT sum(amount) FROM payout_items WHERE payout_id=NEW.id AND voided_at IS NULL)
    OR EXISTS(SELECT FROM payout_items i JOIN orders o ON o.id=i.order_id WHERE i.payout_id=NEW.id AND
    (o.settlement_state<>'ready' OR o.exclusion IS NOT NULL OR o.case_state='open' OR o.currency<>NEW.currency OR EXISTS(SELECT FROM holds WHERE order_id=o.id AND released_at IS NULL AND scope IN ('all','settle'))))
   THEN RAISE EXCEPTION 'batch invalid'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payout_guard BEFORE INSERT OR UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION payout_guard();
CREATE TRIGGER item_guard BEFORE INSERT OR UPDATE ON payout_items FOR EACH ROW EXECUTE FUNCTION payout_guard();
CREATE FUNCTION void_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN UPDATE payout_items SET voided_at=NEW.cancelled_at WHERE payout_id=NEW.id; RETURN NEW; END $$;
CREATE TRIGGER void_batch AFTER UPDATE ON payouts FOR EACH ROW WHEN (NEW.cancelled_at IS NOT NULL) EXECUTE FUNCTION void_items();

CREATE TABLE fund_attempts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 payout_id uuid REFERENCES payouts, return_id uuid REFERENCES returns_unmatched, refund_id uuid REFERENCES refunds,
 attempt_no integer NOT NULL CHECK(attempt_no>0), request_key text NOT NULL UNIQUE,
 state text NOT NULL CHECK(state IN ('pending','unknown','failed','paid')),
 provider_ref text, evidence jsonb, finished_at timestamptz,
 CHECK(num_nonnulls(payout_id,return_id,refund_id)=1),
 CHECK((state IN ('failed','paid'))=(finished_at IS NOT NULL)),
 CHECK(state NOT IN ('paid','failed') OR (evidence IS NOT NULL AND jsonb_typeof(evidence)='object' AND evidence<>'{}')),
 UNIQUE(payout_id,attempt_no), UNIQUE(return_id,attempt_no), UNIQUE(refund_id,attempt_no));
CREATE UNIQUE INDEX one_fund_payout ON fund_attempts(payout_id) WHERE state<>'failed';
CREATE UNIQUE INDEX one_fund_return ON fund_attempts(return_id) WHERE state<>'failed';
CREATE UNIQUE INDEX one_fund_refund ON fund_attempts(refund_id) WHERE state<>'failed';
CREATE UNIQUE INDEX one_case_refund_v12 ON refunds(case_id) WHERE state<>'failed';
CREATE FUNCTION fund_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
DECLARE s text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.state IN ('paid','failed') OR NEW.state NOT IN ('unknown','paid','failed') OR
   (NEW.id,NEW.payout_id,NEW.return_id,NEW.refund_id,NEW.request_key,NEW.attempt_no,NEW.created_at) IS DISTINCT FROM
   (OLD.id,OLD.payout_id,OLD.return_id,OLD.refund_id,OLD.request_key,OLD.attempt_no,OLD.created_at) THEN RAISE EXCEPTION 'attempt sealed'; END IF;
 ELSE
  IF NEW.state<>'pending' THEN RAISE EXCEPTION 'start pending'; END IF;
  IF NEW.payout_id IS NOT NULL THEN SELECT state INTO s FROM payouts WHERE id=NEW.payout_id AND cancelled_at IS NULL FOR UPDATE;
  ELSIF NEW.return_id IS NOT NULL THEN SELECT state INTO s FROM returns_unmatched WHERE id=NEW.return_id FOR UPDATE;
  ELSE SELECT state INTO s FROM refunds WHERE id=NEW.refund_id FOR UPDATE; END IF;
  IF s IS NULL OR s NOT IN ('sending','pending') THEN RAISE EXCEPTION 'invalid parent'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fund_guard BEFORE INSERT OR UPDATE ON fund_attempts FOR EACH ROW EXECUTE FUNCTION fund_guard();
CREATE TRIGGER immutable BEFORE DELETE ON fund_attempts FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE FUNCTION retry_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF TG_TABLE_NAME='returns_unmatched' AND OLD.state<>NEW.state AND NOT (
 (OLD.state='pending' AND NEW.state IN ('unknown','paid','failed')) OR
 (OLD.state='unknown' AND NEW.state IN ('paid','failed')) OR (OLD.state='failed' AND NEW.state='pending')) THEN RAISE EXCEPTION 'invalid return transition'; END IF;
 IF TG_TABLE_NAME='refunds' AND OLD.state<>NEW.state AND NOT (
 (OLD.state='pending' AND NEW.state IN ('unknown','paid','failed')) OR (OLD.state='unknown' AND NEW.state IN ('paid','failed'))) THEN RAISE EXCEPTION 'invalid refund transition'; END IF;
 IF OLD.request_key<>NEW.request_key THEN RAISE EXCEPTION 'immutable channel key'; END IF;
 IF OLD.state='paid' AND NEW.state<>'paid' THEN RAISE EXCEPTION 'paid is final'; END IF;
 IF NEW.state<>OLD.state AND NEW.state IN ('review','pending','failed') AND EXISTS
 (SELECT FROM fund_attempts WHERE (payout_id=OLD.id OR return_id=OLD.id OR refund_id=OLD.id) AND state<>'failed')
 THEN RAISE EXCEPTION 'unresolved or paid'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER retry_guard BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION retry_guard();
CREATE TRIGGER retry_guard BEFORE UPDATE ON returns_unmatched FOR EACH ROW EXECUTE FUNCTION retry_guard();
CREATE TRIGGER retry_guard BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION retry_guard();

-- Return acceptance and chargeback recourse
CREATE TABLE return_checks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 order_id uuid NOT NULL, case_id uuid NOT NULL, sku_id uuid NOT NULL, inspected_by uuid NOT NULL REFERENCES users,
 inspection_ref text NOT NULL, qty bigint NOT NULL CHECK(qty>0), evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object' AND evidence<>'{}'),
 UNIQUE(inspection_ref,sku_id), FOREIGN KEY(case_id,order_id) REFERENCES cases(id,order_id),
 FOREIGN KEY(order_id,sku_id) REFERENCES order_lines(order_id,sku_id));
CREATE INDEX returns_by_order ON return_checks(order_id,sku_id);
CREATE FUNCTION receive_goods() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
DECLARE o orders%ROWTYPE;
BEGIN
 SELECT * INTO STRICT o FROM orders WHERE id=NEW.order_id FOR UPDATE;
 IF NOT EXISTS(SELECT FROM cases WHERE id=NEW.case_id AND order_id=o.id AND state IN ('refunding','done')) THEN RAISE EXCEPTION 'return not approved'; END IF;
 IF o.shipping_state='waiting' OR NOT EXISTS(SELECT FROM shipments WHERE order_id=o.id) OR
  (SELECT sum(qty) FROM return_checks WHERE order_id=o.id AND sku_id=NEW.sku_id)>
  (SELECT qty FROM order_lines WHERE order_id=o.id AND sku_id=NEW.sku_id)
 THEN RAISE EXCEPTION 'invalid return quantity or shipment'; END IF;
 UPDATE stock SET on_hand=on_hand+NEW.qty WHERE merchant_id=o.merchant_id AND sku_id=NEW.sku_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing stock'; END IF;
 INSERT INTO stock_moves(sku_id,source_id,action,delta_hand,delta_reserved,reason)
 VALUES(NEW.sku_id,NEW.id,'return',NEW.qty,0,'accepted goods');
 RETURN NEW;
END $$;
CREATE TRIGGER receive AFTER INSERT ON return_checks FOR EACH ROW EXECUTE FUNCTION receive_goods();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON return_checks FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE FUNCTION return_proof() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF NEW.delta_reserved<>0 OR NEW.delta_hand<=0 OR NOT (
  EXISTS(SELECT FROM return_checks WHERE id=NEW.source_id AND sku_id=NEW.sku_id AND qty=NEW.delta_hand)
  OR EXISTS(SELECT FROM refunds r JOIN orders o ON o.id=r.order_id JOIN order_lines l ON l.order_id=o.id
   WHERE r.id=NEW.source_id AND r.state='paid' AND o.shipping_state='waiting' AND o.payment_state='refunded'
   AND r.goods+r.freight+r.tax=o.total AND l.sku_id=NEW.sku_id AND l.qty=NEW.delta_hand))
 THEN RAISE EXCEPTION 'missing proof'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER proof BEFORE INSERT ON stock_moves FOR EACH ROW WHEN (NEW.action='return') EXECUTE FUNCTION return_proof();
CREATE FUNCTION verify_shipment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 PERFORM FROM orders WHERE id=NEW.order_id AND state='active' AND payment_state='paid' AND case_state<>'open' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM holds WHERE order_id=NEW.order_id AND released_at IS NULL AND scope IN ('ship','all'))
 THEN RAISE EXCEPTION 'shipment denied'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER shipment_guard BEFORE INSERT ON shipments FOR EACH ROW EXECUTE FUNCTION verify_shipment();
ALTER TABLE journals ADD UNIQUE(id,order_id);
CREATE TABLE disputes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 order_id uuid NOT NULL REFERENCES allocations(order_id), kind text NOT NULL CHECK(kind IN ('chargeback','recovery')),
 parent_id uuid, external_key text NOT NULL UNIQUE, amount bigint NOT NULL CHECK(amount>0),
 liable_party text NOT NULL CHECK(liable_party IN ('platform','merchant','buyer','channel','pending')),
 assignee_id uuid NOT NULL REFERENCES users, evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object' AND evidence<>'{}'),
 state text NOT NULL CHECK(state IN ('open','resolved')), journal_id uuid, resolved_at timestamptz,
 UNIQUE(id,order_id), FOREIGN KEY(parent_id,order_id) REFERENCES disputes(id,order_id),
 FOREIGN KEY(journal_id,order_id) REFERENCES journals(id,order_id),
 CHECK(parent_id IS NULL OR (parent_id<>id AND kind='recovery')),
 CHECK((state='open' AND resolved_at IS NULL) OR (state='resolved' AND resolved_at IS NOT NULL AND liable_party<>'pending' AND journal_id IS NOT NULL)));
CREATE FUNCTION dispute_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.state='resolved' OR
 (OLD.order_id,OLD.kind,OLD.external_key,OLD.parent_id,OLD.amount) IS DISTINCT FROM
 (NEW.order_id,NEW.kind,NEW.external_key,NEW.parent_id,NEW.amount)) THEN RAISE EXCEPTION 'dispute sealed'; END IF;
 IF NEW.parent_id IS NOT NULL AND NOT EXISTS(SELECT FROM disputes WHERE id=NEW.parent_id AND order_id=NEW.order_id AND kind='chargeback')
 THEN RAISE EXCEPTION 'invalid chargeback parent'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dispute_guard BEFORE INSERT OR UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION dispute_guard();
CREATE INDEX dispute_queue ON disputes(assignee_id,created_at) WHERE state='open';


-- Non-destructive record of ambiguous pre-upgrade facts.
CREATE TABLE migration_review(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 origin_table text NOT NULL, row_id uuid NOT NULL, reason text NOT NULL,
 reviewed_by uuid REFERENCES users, reviewed_at timestamptz, resolution text,
 UNIQUE(origin_table,row_id), CHECK((reviewed_at IS NULL AND reviewed_by IS NULL AND resolution IS NULL)
 OR (reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL AND nullif(trim(resolution),'') IS NOT NULL)));
INSERT INTO migration_review(origin_table,row_id,reason)
 SELECT 'inquiries',id,'confirm purpose, rounds, timestamps' FROM inquiries
 UNION ALL SELECT 'orders',id,'check verification, holds, due dates and eligibility' FROM orders
 UNION ALL SELECT 'cases',id,'decision provenance' FROM cases WHERE state='rejected'
 UNION ALL SELECT 'payouts',id,'verify prior instructions' FROM payouts WHERE state<>'paid'
 UNION ALL SELECT 'returns_unmatched',id,'verify prior instructions' FROM returns_unmatched WHERE state<>'paid'
 UNION ALL SELECT 'refunds',id,'verify prior instructions' FROM refunds WHERE state<>'paid'
 UNION ALL SELECT 'products',id,'check unpublished reasons' FROM products WHERE state='off';

-- Per-role policy and table/column privileges. No production login creation.
DROP POLICY scoped_read ON orders;
DROP POLICY scoped_read ON files;
DROP POLICY scoped_read ON inquiries;
DROP POLICY scoped_read ON quote_versions;
REVOKE ALL ON ALL TABLES IN SCHEMA mall FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mall FROM PUBLIC;
GRANT USAGE ON SCHEMA mall TO mall_buyer,mall_supplier,mall_admin,mall_finance,mall_callback,mall_jobs,mall_command;
GRANT EXECUTE ON FUNCTION actor(text) TO mall_buyer,mall_supplier,mall_admin,mall_finance,mall_callback,mall_jobs,mall_command;

DO $roles$
DECLARE t text; r text; spec record;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='mall' LOOP
  EXECUTE format('ALTER TABLE mall.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE mall.%I FORCE ROW LEVEL SECURITY',t);
  -- Trusted transaction coordinator of the monolith, not an end-user session.
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON mall.%I TO mall_command',t);
  EXECUTE format('CREATE POLICY coordinated ON mall.%I TO mall_command USING(true) WITH CHECK(true)',t);
 END LOOP;
 FOR spec IN SELECT * FROM (VALUES
 ('mall_admin','applications merchants stores products revisions categories markets routes holds cases case_decisions content files','holds case_decisions content markets routes categories','applications merchants stores products revisions categories holds cases content files'),
 ('mall_finance','orders cases refunds returns_unmatched payouts payout_items fund_attempts statements differences disputes receipts verifications allocations accounts journals entries holds bank_instructions','fund_attempts payouts payout_items statements differences disputes verifications holds','fund_attempts payouts payout_items differences disputes holds'),
 ('mall_jobs','inbox delivery outbox notifications orders inquiries','notifications delivery','inbox delivery'),
 ('mall_callback','inbox','inbox','')
 ) AS g(role_name,rd,ins,upd) LOOP
  r:=spec.role_name;
  FOREACH t IN ARRAY string_to_array(spec.rd,' ') LOOP
   EXECUTE format('GRANT SELECT ON mall.%I TO %I',t,r);
   EXECUTE format('CREATE POLICY %I ON mall.%I TO %I USING(true) WITH CHECK(true)',r,t,r);
  END LOOP;
  FOREACH t IN ARRAY string_to_array(spec.ins,' ') LOOP
   EXECUTE format('GRANT INSERT ON mall.%I TO %I',t,r);
  END LOOP;
  FOREACH t IN ARRAY string_to_array(spec.upd,' ') LOOP
   EXECUTE format('GRANT UPDATE ON mall.%I TO %I',t,r);
  END LOOP;
 END LOOP;
END $roles$;
GRANT DELETE ON cart_lines TO mall_command;
REVOKE INSERT,UPDATE ON migration_review FROM mall_command;
GRANT SELECT,UPDATE ON migration_review TO mall_admin;
CREATE POLICY review_read ON migration_review TO mall_admin USING(true) WITH CHECK(true);
REVOKE UPDATE ON migration_review FROM mall_admin;
GRANT UPDATE(reviewed_by,reviewed_at,resolution) ON migration_review TO mall_admin;
REVOKE UPDATE ON entries,journals,quote_lines,quote_versions,order_lines,stock_moves,snapshots,allocations,audit,order_events,case_decisions,return_checks,inquiry_lines FROM mall_command;
-- complex cross-table mutations use only the coordinated transaction role
REVOKE INSERT,UPDATE ON holds,case_decisions,products,cases FROM mall_admin;
REVOKE INSERT,UPDATE ON holds,payouts,payout_items,fund_attempts FROM mall_finance;
REVOKE UPDATE ON merchants,stores,revisions,applications,files FROM mall_admin;
GRANT UPDATE(state,reviewer_id,reason) ON applications,revisions TO mall_admin;
GRANT UPDATE(scan_state) ON files TO mall_admin;
GRANT SELECT ON buyers,addresses,carts,cart_lines TO mall_buyer;
GRANT INSERT,UPDATE ON addresses,carts,cart_lines TO mall_buyer;
GRANT DELETE ON cart_lines TO mall_buyer;
CREATE POLICY self_buyer ON buyers TO mall_buyer USING(user_id=actor('user_id') AND id=actor('buyer_id'));
CREATE POLICY own_address ON addresses TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers)) WITH CHECK(buyer_id IN (SELECT id FROM buyers));
CREATE POLICY own_cart ON carts TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers)) WITH CHECK(buyer_id IN (SELECT id FROM buyers));
CREATE POLICY own_lines ON cart_lines TO mall_buyer USING(cart_id IN (SELECT id FROM carts)) WITH CHECK(cart_id IN (SELECT id FROM carts));
GRANT SELECT ON members,stores,products,skus TO mall_supplier;
GRANT UPDATE(title,profile) ON stores TO mall_supplier;
CREATE POLICY self_member ON members TO mall_supplier USING(enabled AND user_id=actor('user_id') AND merchant_id=actor('merchant_id'));
CREATE POLICY own_store ON stores TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members)) WITH CHECK(merchant_id IN (SELECT merchant_id FROM members));
CREATE POLICY own_products ON products TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members));
CREATE POLICY own_skus ON skus TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members));
GRANT SELECT ON orders,order_lines,inquiries,quote_versions,quote_lines,inquiry_lines,messages,files,notifications,shipments TO mall_supplier,mall_buyer;
GRANT INSERT ON messages TO mall_supplier,mall_buyer;
GRANT UPDATE(read_at) ON notifications TO mall_supplier,mall_buyer;
CREATE POLICY own_notice ON notifications TO mall_supplier,mall_buyer USING(user_id=actor('user_id')) WITH CHECK(user_id=actor('user_id'));
CREATE POLICY own_file ON files TO mall_supplier,mall_buyer USING(owner_id=actor('user_id'));
CREATE POLICY mine ON orders TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers));
CREATE POLICY mine ON inquiries TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers));
CREATE POLICY mine ON quote_versions TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers));
CREATE POLICY store_read ON orders TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members));
CREATE POLICY store_read ON inquiries TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members));
CREATE POLICY store_read ON quote_versions TO mall_supplier USING(merchant_id IN (SELECT merchant_id FROM members));
CREATE POLICY visible ON order_lines TO mall_buyer,mall_supplier USING(order_id IN (SELECT id FROM orders));
CREATE POLICY visible ON shipments TO mall_buyer,mall_supplier USING(order_id IN (SELECT id FROM orders));
CREATE POLICY visible ON quote_lines TO mall_buyer,mall_supplier USING(quote_id IN (SELECT id FROM quote_versions));
CREATE POLICY visible ON inquiry_lines TO mall_buyer,mall_supplier USING(inquiry_id IN (SELECT id FROM inquiries));
CREATE POLICY visible ON messages TO mall_buyer,mall_supplier USING(inquiry_id IN (SELECT id FROM inquiries))
 WITH CHECK(author_id=actor('user_id') AND inquiry_id IN (SELECT id FROM inquiries WHERE state IN ('supplier','buyer'))
 AND (file_id IS NULL OR file_id IN (SELECT id FROM files WHERE scan_state='clean')));
REVOKE SELECT ON inbox FROM mall_callback;
CREATE POLICY callback_new ON inbox AS RESTRICTIVE FOR INSERT TO mall_callback WITH CHECK(state='new');
REVOKE UPDATE ON merchants,users FROM mall_jobs;
REVOKE UPDATE ON users,roles,user_roles FROM mall_finance;
REVOKE UPDATE ON orders FROM mall_finance;
CREATE INDEX review_backlog ON migration_review(origin_table,row_id) WHERE reviewed_at IS NULL;
CREATE INDEX time_to_appeal ON case_decisions(appeal_until,case_id) WHERE appeal_until IS NOT NULL;

SET LOCAL search_path=mall,pg_catalog;
CREATE TABLE checkout_previews(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT now(),
 buyer_id uuid NOT NULL REFERENCES buyers, merchant_id uuid NOT NULL REFERENCES merchants,
 version text NOT NULL, payload jsonb NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
 UNIQUE(id,buyer_id,merchant_id));
ALTER TABLE orders ADD COLUMN preview_id uuid UNIQUE,
 ADD FOREIGN KEY(preview_id,buyer_id,merchant_id) REFERENCES checkout_previews(id,buyer_id,merchant_id),
 ADD CHECK(quote_id IS NULL OR preview_id IS NULL);
CREATE FUNCTION preview_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.preview_id IS DISTINCT FROM OLD.preview_id THEN RAISE EXCEPTION 'immutable preview'; END IF;
 ELSIF NEW.quote_id IS NULL AND NOT EXISTS(SELECT FROM checkout_previews WHERE id=NEW.preview_id AND expires_at>clock_timestamp() AND payload->>'route_status'='priced') THEN RAISE EXCEPTION 'valid priced preview required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valid_preview BEFORE INSERT OR UPDATE OF preview_id ON orders FOR EACH ROW EXECUTE FUNCTION preview_guard();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON checkout_previews FOR EACH ROW EXECUTE FUNCTION reject_change();

CREATE TABLE approvals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 action text NOT NULL CHECK(action IN ('unmatched_return','reversal','refund_retry','payout_retry','return_retry')),
 target_id uuid NOT NULL, version text NOT NULL, maker_id uuid NOT NULL REFERENCES users,
 reason text NOT NULL, evidence_ids uuid[] NOT NULL CHECK(cardinality(evidence_ids)>0),
 checker_id uuid REFERENCES users, consumed_at timestamptz,
 CHECK(checker_id<>maker_id), CHECK((checker_id IS NULL)=(consumed_at IS NULL)));
CREATE UNIQUE INDEX approval_once ON approvals(action,target_id,version);
CREATE TABLE collection_changes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(),
 merchant_id uuid NOT NULL REFERENCES merchants,version text NOT NULL, maker_id uuid NOT NULL REFERENCES users,
 provider_account_ref text NOT NULL, old_mask text NOT NULL,new_mask text NOT NULL,reason text NOT NULL,
 decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','approved','rejected')),
 checker_id uuid REFERENCES users, reviewed_at timestamptz, review_reason text,
 CHECK(checker_id<>maker_id),CHECK((decision='pending')=(checker_id IS NULL)),
 CHECK((checker_id IS NULL)=(reviewed_at IS NULL)), CHECK(decision<>'rejected' OR nullif(trim(review_reason),'') IS NOT NULL));
CREATE UNIQUE INDEX one_collection ON collection_changes(merchant_id) WHERE decision='pending';
CREATE FUNCTION review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.checker_id IS NOT NULL THEN RAISE EXCEPTION 'start pending'; END IF;
 ELSIF OLD.checker_id IS NOT NULL OR NEW.checker_id IS NULL OR
 (to_jsonb(NEW)-ARRAY['checker_id','consumed_at','decision','reviewed_at','review_reason']) IS DISTINCT FROM
 (to_jsonb(OLD)-ARRAY['checker_id','consumed_at','decision','reviewed_at','review_reason'])
 THEN RAISE EXCEPTION 'sealed review'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER decision_guard BEFORE INSERT OR UPDATE ON approvals FOR EACH ROW EXECUTE FUNCTION review_guard();
CREATE TRIGGER decision_guard BEFORE INSERT OR UPDATE ON collection_changes FOR EACH ROW EXECUTE FUNCTION review_guard();
CREATE TABLE statement_imports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT now(),
 account_id uuid NOT NULL REFERENCES accounts,batch_no text NOT NULL,file_id uuid NOT NULL REFERENCES files,
 maker_id uuid NOT NULL REFERENCES users,status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','done','failed')),
 lines bigint NOT NULL DEFAULT 0 CHECK(lines>=0),unresolved bigint NOT NULL DEFAULT 0 CHECK(unresolved>=0),
 reconciled_at timestamptz, UNIQUE(account_id,batch_no),CHECK(reconciled_at IS NULL OR (status='done' AND unresolved=0 AND lines>0)));
ALTER TABLE statements ADD COLUMN import_id uuid;
ALTER TABLE statement_imports ADD UNIQUE(id,account_id,batch_no);
ALTER TABLE statements ADD FOREIGN KEY(import_id,account_id,batch_no) REFERENCES statement_imports(id,account_id,batch_no);
ALTER TABLE orders ADD COLUMN reconciliation_id uuid;
ALTER TABLE statement_imports ADD UNIQUE(id,account_id);
ALTER TABLE orders ADD FOREIGN KEY(reconciliation_id,account_id) REFERENCES statement_imports(id,account_id);
ALTER TABLE receipts ADD COLUMN maker_id uuid REFERENCES users, ADD COLUMN reference text, ADD COLUMN evidence_ids uuid[];
ALTER TABLE inquiries ADD COLUMN expected_at timestamptz, ADD COLUMN note text, ADD COLUMN attachment_ids uuid[];
ALTER TABLE cases ADD COLUMN requested_parts jsonb;
ALTER TABLE applications ADD COLUMN business_profile jsonb;
ALTER TABLE notifications ADD COLUMN target_path text CHECK(target_path ~ '^/[^/]');
CREATE FUNCTION check_reconciled() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,mall AS $$
BEGIN
 IF NEW.settlement_state IN ('ready','paying') AND NOT EXISTS(
 SELECT FROM statement_imports i WHERE i.id=NEW.reconciliation_id AND i.account_id=NEW.account_id AND i.reconciled_at IS NOT NULL
 AND NOT EXISTS(SELECT FROM differences x WHERE x.account_id=i.account_id AND x.batch_no=i.batch_no AND x.state='open'))
 THEN RAISE EXCEPTION 'unreconciled'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER reconcile_guard BEFORE UPDATE OF settlement_state,reconciliation_id ON orders FOR EACH ROW EXECUTE FUNCTION check_reconciled();
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['checkout_previews','approvals','collection_changes','statement_imports'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('GRANT SELECT, INSERT ON %I TO mall_command',t);
 EXECUTE format('CREATE POLICY coordinated ON %I TO mall_command USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;
GRANT UPDATE ON approvals,collection_changes,statement_imports TO mall_command;
GRANT SELECT ON approvals,collection_changes,statement_imports TO mall_finance;
CREATE POLICY finance_read ON approvals FOR SELECT TO mall_finance USING(true);
CREATE POLICY finance_read ON collection_changes FOR SELECT TO mall_finance USING(true);
CREATE POLICY finance_read ON statement_imports FOR SELECT TO mall_finance USING(true);
GRANT SELECT ON checkout_previews TO mall_buyer;
CREATE POLICY scoped_preview ON checkout_previews FOR SELECT TO mall_buyer USING(buyer_id IN (SELECT id FROM buyers));
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mall FROM PUBLIC;
