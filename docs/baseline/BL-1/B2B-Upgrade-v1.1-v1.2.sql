BEGIN;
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
COMMIT;
