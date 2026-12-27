BEGIN;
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
COMMIT;
