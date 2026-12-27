-- Run only in an isolated, empty test database after B2B-Schema.sql with a test superuser.
BEGIN;
SET LOCAL search_path=mall,pg_catalog;
DO $$
DECLARE
 usr uuid; co uuid; mer uuid; other uuid; buyer uuid; cat uuid; prod uuid; sku uuid;
 route uuid; acct uuid; rate uuid; iq uuid; quote uuid; ord uuid; rc uuid; j uuid;
BEGIN
 INSERT INTO users(email,password_hash,state) VALUES('demo@example.invalid','test','active') RETURNING id INTO usr;
 INSERT INTO companies(country,legal_name,contact_cipher) VALUES('CN','demo','test') RETURNING id INTO co;
 INSERT INTO merchants(company_id,state,collection_ready) VALUES(co,'approved',true) RETURNING id INTO mer;
 INSERT INTO buyers(user_id,company_id) VALUES(usr,co) RETURNING id INTO buyer;
 INSERT INTO companies(country,legal_name,contact_cipher) VALUES('CN','demo2','test') RETURNING id INTO co;
 INSERT INTO merchants(company_id,state,collection_ready) VALUES(co,'approved',true) RETURNING id INTO other;
 INSERT INTO categories(code,title,attributes,enabled) VALUES('test','test','{}',true) RETURNING id INTO cat;
 INSERT INTO products(merchant_id,category_id,state) VALUES(mer,cat,'draft') RETURNING id INTO prod;
 INSERT INTO skus(merchant_id,product_id,code,enabled) VALUES(mer,prod,'x',true) RETURNING id INTO sku;
 INSERT INTO stock(merchant_id,sku_id,on_hand,reserved) VALUES(mer,sku,100,0);
 BEGIN
  INSERT INTO stock(merchant_id,sku_id,on_hand,reserved) VALUES(other,sku,100,0);
  RAISE EXCEPTION 'foreign SKU accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  UPDATE stock SET reserved=101 WHERE sku_id=sku;
  RAISE EXCEPTION 'oversold';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO routes(ship_from,destination,version,tax_rule,terms,enabled) VALUES('CN','US',1,'{}','{}',true) RETURNING id INTO route;
 INSERT INTO accounts(provider,external_ref,entity_id,enabled) VALUES('demo','demo',co,true) RETURNING id INTO acct;
 INSERT INTO commissions(rate_bp,effective_at,basis) VALUES(500,now(),'goods') RETURNING id INTO rate;
 INSERT INTO inquiries(buyer_id,merchant_id,state,destination) VALUES(buyer,mer,'buyer','{}') RETURNING id INTO iq;
 INSERT INTO quote_versions(inquiry_id,merchant_id,buyer_id,version,expires_at,goods,freight,tax,terms)
 VALUES(iq,mer,buyer,1,now()+interval '7 days',100000,10000,0,'{}') RETURNING id INTO quote;
 INSERT INTO orders(order_no,buyer_id,merchant_id,quote_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version)
 VALUES('T1',buyer,mer,quote,route,acct,rate,'online','USD',100000,10000,0,110000,now()+interval '30 min','pending','unpaid','waiting','none','waiting',1) RETURNING id INTO ord;
 BEGIN
  INSERT INTO orders(order_no,buyer_id,merchant_id,quote_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version)
  SELECT 'T2',buyer,mer,quote,route,acct,rate,'online','USD',100000,10000,0,110000,now()+interval '30 min','pending','unpaid','waiting','none','waiting',1;
  RAISE EXCEPTION 'converted twice';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 INSERT INTO order_lines(order_id,merchant_id,sku_id,qty,unit_price,amount,description) VALUES(ord,mer,sku,100,10,100000,'{}');
 BEGIN
  INSERT INTO reservations(order_id,sku_id,qty,state) VALUES(ord,sku,101,'active');
  RAISE EXCEPTION 'invalid reservation';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 INSERT INTO receipts(account_id,external_tx,currency,amount,received_at,state) VALUES(acct,'short','USD',109999,now(),'unmatched') RETURNING id INTO rc;
 BEGIN
  INSERT INTO allocations(order_id,receipt_id,account_id,currency,amount) VALUES(ord,rc,acct,'USD',110000);
  RAISE EXCEPTION 'short receipt allocated';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 INSERT INTO receipts(account_id,external_tx,currency,amount,received_at,state) VALUES(acct,'full','USD',110000,now(),'matched') RETURNING id INTO rc;
 INSERT INTO allocations(order_id,receipt_id,account_id,currency,amount) VALUES(ord,rc,acct,'USD',110000);
 BEGIN
  INSERT INTO verifications(receipt_id,maker_id,checker_id,decision,evidence) VALUES(rc,usr,usr,'approve','{}');
  RAISE EXCEPTION 'self approval';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO journals(book,event_key,memo) VALUES('A','bad','test') RETURNING id INTO j;
  INSERT INTO entries(journal_id,account_code,currency,side,amount) VALUES(j,'cash','USD','debit',110000);
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'unbalanced';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO journals(book,event_key,memo) VALUES('A','good','test') RETURNING id INTO j;
 INSERT INTO entries(journal_id,account_code,currency,side,amount) VALUES(j,'cash','USD','debit',110000),(j,'merchant','USD','credit',105000),(j,'fee','USD','credit',5000);
 SET CONSTRAINTS ALL IMMEDIATE;
 BEGIN
  DELETE FROM entries WHERE journal_id=j;
  RAISE EXCEPTION 'removed entries';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO members(merchant_id,user_id,role_code,enabled) VALUES(mer,usr,'owner',true);
 INSERT INTO stores(merchant_id,slug,title,profile) VALUES(mer,'a','a','{}'),(other,'b','b','{}');
 PERFORM set_config('test.account',acct::text,true); PERFORM set_config('test.user',usr::text,true);
 PERFORM set_config('test.buyer',buyer::text,true);
 PERFORM set_config('test.good',mer::text,true);
 PERFORM set_config('test.bad',other::text,true);
END $$;
-- Every negative assertion checks its error category. Any unexpected success aborts the test.
CREATE FUNCTION pg_temp.denied(stmt text, code text DEFAULT 'P0001') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE stmt;
 EXCEPTION WHEN OTHERS THEN IF SQLSTATE=code THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'unexpected success: %',stmt;
END $$;
SET LOCAL ROLE mall_command;
DO $$
DECLARE o uuid; m uuid; b uuid; u uuid; sk uuid; c uuid; q uuid; v uuid; p uuid; rt uuid; orig timestamptz; j uuid;
BEGIN
 SELECT id,merchant_id,buyer_id INTO STRICT o,m,b FROM orders WHERE order_no='T1';
 SELECT sku_id INTO STRICT sk FROM order_lines WHERE order_id=o;
 u:=current_setting('test.user')::uuid;
 -- 1. Merchant rejection, appeal, final decision
 INSERT INTO cases(order_id,state,requested,reason,evidence,due_at) VALUES(o,'review',100,'test','{}',now()+interval '2 days') RETURNING id INTO c;
 INSERT INTO case_decisions(case_id,stage,actor_id,outcome,reason,appeal_until)
 VALUES(c,'supplier',u,'reject','reason',now()+interval '1 day');
 UPDATE cases SET state='dispute' WHERE id=c;
 INSERT INTO case_decisions(case_id,stage,actor_id,outcome,reason) VALUES(c,'platform',u,'reject','final');
 PERFORM pg_temp.denied(format('UPDATE cases SET state=''dispute'' WHERE id=%L',c));
 -- Expired supplier decision: no appeal even if the original record was imported
 INSERT INTO cases(order_id,state,requested,reason,evidence,due_at) VALUES(o,'review',100,'expired','{}',now()) RETURNING id INTO c;
 INSERT INTO case_decisions(case_id,stage,actor_id,outcome,reason,created_at,appeal_until)
 VALUES(c,'supplier',u,'reject','expired',now()-interval '2 days',now()-interval '1 day');
 PERFORM pg_temp.denied(format('UPDATE cases SET state=''dispute'' WHERE id=%L',c));
 SELECT product_id INTO p FROM skus WHERE id=sk;
 INSERT INTO revisions(product_id,version,title,origin,mode,content,state) VALUES(p,1,'product','CN','direct','{}','approved') RETURNING id INTO v;
 UPDATE products SET published_id=v,state='live' WHERE id=p;
 INSERT INTO holds(product_id,scope,source_key,reason,opened_by) VALUES(p,'publish','moderation','blocked',u);
 IF NOT EXISTS(SELECT FROM products WHERE id=p AND state='off') THEN RAISE EXCEPTION 'not taken down'; END IF;
 PERFORM pg_temp.denied(format('UPDATE products SET state=''live'' WHERE id=%L',p));
 UPDATE holds SET released_at=clock_timestamp(),released_by=u,release_reason='resolved' WHERE product_id=p;
 UPDATE products SET state='live' WHERE id=p;
 -- 2. Multiple independent holds
 INSERT INTO holds(order_id,scope,reason,opened_by,source_key) VALUES(o,'all','risk',u,'risk'),(o,'settle','case',u,'case');
 PERFORM pg_temp.denied(format('INSERT INTO shipments(order_id,carrier,tracking,shipped_at) VALUES(%L,''x'',''blocked'',now())',o));
 UPDATE holds SET released_at=clock_timestamp(),released_by=u,release_reason='clear' WHERE source_key='risk';
 PERFORM pg_temp.denied(format('UPDATE orders SET settlement_state=''waiting'' WHERE id=%L',o));
 UPDATE holds SET released_at=clock_timestamp(),released_by=u,release_reason='clear' WHERE source_key='case';
 UPDATE orders SET settlement_state='waiting' WHERE id=o;
 -- 3. Freight-only quote and superseded round
 INSERT INTO inquiries(buyer_id,merchant_id,state,destination,purpose) VALUES(b,m,'supplier','{}','freight') RETURNING id INTO q;
 INSERT INTO inquiry_lines(inquiry_id,merchant_id,sku_id,qty,locked_price) VALUES(q,m,sk,10,12);
 INSERT INTO quote_versions(inquiry_id,merchant_id,buyer_id,version,expires_at,goods,freight,tax,terms) VALUES(q,m,b,1,now()+interval '1 day',12000,2800,0,'{}') RETURNING id INTO v;
 PERFORM pg_temp.denied(format('INSERT INTO quote_lines(quote_id,merchant_id,sku_id,qty,unit_price,moq_override) VALUES(%L,%L,%L,10,13,false)',v,m,sk));
 INSERT INTO quote_lines(quote_id,merchant_id,sku_id,qty,unit_price,moq_override) VALUES(v,m,sk,10,12,false);
 UPDATE inquiries SET state='buyer',current_quote=v WHERE id=q;
 UPDATE inquiries SET state='supplier' WHERE id=q;
 IF NOT EXISTS(SELECT FROM inquiries WHERE id=q AND round_no=2 AND current_quote IS NULL) THEN RAISE EXCEPTION 'round mismatch'; END IF;
 PERFORM pg_temp.denied(format('INSERT INTO quote_versions(inquiry_id,merchant_id,buyer_id,version,expires_at,goods,freight,tax,terms) VALUES(%L,%L,%L,2,now(),1,0,0,''{}'')',q,m,b));
 -- 4. Stable verification clock and ordered due dates
 UPDATE orders SET payment_state='verifying' WHERE id=o RETURNING verifying_since INTO orig;
 UPDATE orders SET verifying_since=now()+interval '3 days' WHERE id=o;
 IF orig IS NULL OR NOT EXISTS(SELECT FROM orders WHERE id=o AND verifying_since=orig) THEN RAISE EXCEPTION 'clock changed'; END IF;
 PERFORM pg_temp.denied(format('UPDATE orders SET ship_due_at=now(),delivery_due_at=now()-interval ''1 day'' WHERE id=%L',o),'23514');
 UPDATE orders SET payment_state='paid',state='active',ship_due_at=now(),delivery_due_at=now()+interval '7 days' WHERE id=o;
 -- 5. An unresolved external operation cannot be issued a second time
 INSERT INTO returns_unmatched(receipt_id,request_key,state,evidence) SELECT id,'return1','pending','{}' FROM receipts WHERE external_tx='short' RETURNING id INTO rt;
 INSERT INTO fund_attempts(return_id,attempt_no,request_key,state) VALUES(rt,1,'x1','pending');
 UPDATE fund_attempts SET state='unknown' WHERE return_id=rt;
 PERFORM pg_temp.denied(format('INSERT INTO fund_attempts(return_id,attempt_no,request_key,state) VALUES(%L,2,''x2'',''pending'')',rt),'23505');
 PERFORM pg_temp.denied(format('UPDATE returns_unmatched SET state=''failed'' WHERE id=%L',rt));
 UPDATE fund_attempts SET state='failed',finished_at=now(),evidence='{"confirmed":true}' WHERE return_id=rt;
 UPDATE returns_unmatched SET state='failed' WHERE id=rt;
 UPDATE returns_unmatched SET state='pending' WHERE id=rt;
 INSERT INTO fund_attempts(return_id,attempt_no,request_key,state) VALUES(rt,2,'x2','pending');
 PERFORM pg_temp.denied(format('UPDATE returns_unmatched SET request_key=''new'' WHERE id=%L',rt));
 -- 6. Voided review frees item identity, excludes zero-due rows
 PERFORM pg_temp.denied(format('UPDATE orders SET settlement_state=''ready'' WHERE id=%L',o));
 INSERT INTO files(owner_id,object_key,scan_state,mime,bytes) VALUES(u,'demo','clean','text/csv',12) RETURNING id INTO j;
 INSERT INTO statement_imports(account_id,batch_no,file_id,maker_id) VALUES(current_setting('test.account')::uuid,'test',j,u) RETURNING id INTO v;
 PERFORM pg_temp.denied(format('UPDATE statement_imports SET reconciled_at=now() WHERE id=%L',v),'23514');
 UPDATE statement_imports SET status='done',lines=1,reconciled_at=now() WHERE id=v;
 UPDATE orders SET reconciliation_id=v WHERE id=o;
 INSERT INTO users(email,password_hash,state) VALUES('check@example.invalid','test','active') RETURNING id INTO p;
 INSERT INTO approvals(action,target_id,version,maker_id,reason,evidence_ids) VALUES('reversal',o,'1',u,'reason',ARRAY[j]);
 PERFORM pg_temp.denied('UPDATE approvals SET checker_id=maker_id,consumed_at=now()','23514');
 UPDATE approvals SET checker_id=p,consumed_at=now();
 PERFORM pg_temp.denied('UPDATE approvals SET consumed_at=now()');
 INSERT INTO collection_changes(merchant_id,version,maker_id,provider_account_ref,old_mask,new_mask,reason) VALUES(m,'v1',u,'test','111','222','test');
 PERFORM pg_temp.denied('UPDATE collection_changes SET checker_id=maker_id,decision=''approved'',reviewed_at=now()','23514');
 UPDATE collection_changes SET checker_id=p,decision='approved',reviewed_at=now();
 INSERT INTO checkout_previews(buyer_id,merchant_id,version,payload,expires_at) VALUES(b,m,'test','{"route_status":"priced"}',now()+interval '1 day') RETURNING id INTO v;
 INSERT INTO orders(order_no,buyer_id,merchant_id,preview_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version)
 SELECT 'direct',b,m,v,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,'pending','unpaid','waiting','none','waiting',1 FROM orders WHERE id=o;
 PERFORM pg_temp.denied('INSERT INTO orders(order_no,buyer_id,merchant_id,preview_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version) SELECT ''repeat'',buyer_id,merchant_id,preview_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version FROM orders WHERE order_no=''direct''','23505');
 UPDATE orders SET exclusion='zero_due' WHERE id=o;
 PERFORM pg_temp.denied(format('UPDATE orders SET settlement_state=''ready'' WHERE id=%L',o),'23514');
 UPDATE orders SET exclusion=NULL,settlement_state='ready' WHERE id=o;
 INSERT INTO payouts(merchant_id,request_key,currency,amount,state) VALUES(m,'batch1','USD',105000,'review') RETURNING id INTO p;
 INSERT INTO payout_items(payout_id,merchant_id,order_id,adjustment_key,amount) VALUES(p,m,o,'base',105000);
 UPDATE payouts SET cancelled_by=u,cancelled_at=now(),cancel_reason='rebuild' WHERE id=p;
 PERFORM pg_temp.denied(format('UPDATE payouts SET state=''sending'' WHERE id=%L',p));
 INSERT INTO payouts(merchant_id,request_key,currency,amount,state) VALUES(m,'batch2','USD',105000,'review') RETURNING id INTO p;
 INSERT INTO payout_items(payout_id,merchant_id,order_id,adjustment_key,amount) VALUES(p,m,o,'base',105000);
 UPDATE payouts SET state='sending' WHERE id=p;
 INSERT INTO fund_attempts(payout_id,attempt_no,request_key,state) VALUES(p,1,'pay1','pending');
 PERFORM pg_temp.denied(format('INSERT INTO fund_attempts(payout_id,attempt_no,request_key,state) VALUES(%L,2,''pay2'',''pending'')',p),'23505');
 UPDATE payouts SET state='unknown' WHERE id=p;
 PERFORM pg_temp.denied(format('UPDATE payouts SET state=''review'' WHERE id=%L',p));
 -- 7. Return evidence, cumulative cap, linked recourse
 PERFORM pg_temp.denied(format('INSERT INTO stock_moves(sku_id,source_id,action,delta_hand,delta_reserved,reason) VALUES(%L,gen_random_uuid(),''return'',1,0,''invalid'')',sk));
 UPDATE orders SET shipping_state='shipped' WHERE id=o;
 INSERT INTO shipments(order_id,carrier,tracking,shipped_at) VALUES(o,'carrier','abc',now());
 INSERT INTO cases(order_id,state,requested,reason,evidence,due_at) VALUES(o,'done',500,'return','{}',now()) RETURNING id INTO c;
 INSERT INTO return_checks(order_id,case_id,sku_id,inspected_by,inspection_ref,qty,evidence) VALUES(o,c,sk,u,'parcel',5,'{"proof":"test"}');
 IF NOT EXISTS(SELECT FROM stock WHERE sku_id=sk AND on_hand=105) THEN RAISE EXCEPTION 'incorrect balance'; END IF;
 PERFORM pg_temp.denied(format('INSERT INTO return_checks(order_id,case_id,sku_id,inspected_by,inspection_ref,qty,evidence) VALUES(%L,%L,%L,%L,''another'',96,''{"proof":1}'')',o,c,sk,u));
 INSERT INTO disputes(order_id,kind,external_key,amount,liable_party,assignee_id,evidence,state) VALUES(o,'chargeback','cb',500,'pending',u,'{"proof":1}','open') RETURNING id INTO j;
 INSERT INTO disputes(order_id,kind,parent_id,external_key,amount,liable_party,assignee_id,evidence,state) VALUES(o,'recovery',j,'rec',500,'merchant',u,'{"proof":2}','open');
 PERFORM pg_temp.denied('UPDATE disputes SET state=''resolved'',resolved_at=now() WHERE external_key=''rec''','23514');
 SET CONSTRAINTS ALL DEFERRED;
 INSERT INTO journals(order_id,book,event_key,memo) VALUES(o,'A','recovery','test') RETURNING id INTO j;
 INSERT INTO entries(journal_id,account_code,currency,side,amount) VALUES(j,'recovery','USD','debit',500),(j,'clearing','USD','credit',500);
 SET CONSTRAINTS ALL IMMEDIATE;
 UPDATE disputes SET state='resolved',resolved_at=now(),journal_id=j WHERE external_key='rec';
 PERFORM pg_temp.denied('UPDATE disputes SET amount=100 WHERE external_key=''rec''');
END $$;
RESET ROLE;
-- 8. Permission boundary checks using real non-owner database roles
SELECT set_config('app.user_id',current_setting('test.user'),true), set_config('app.merchant_id',current_setting('test.good'),true);
SET LOCAL ROLE mall_supplier;
DO $$ BEGIN
 UPDATE stores SET title='mine' WHERE slug='a'; IF NOT FOUND THEN RAISE EXCEPTION 'own write denied'; END IF;
 UPDATE stores SET title='foreign' WHERE slug='b'; IF FOUND THEN RAISE EXCEPTION 'foreign store write'; END IF;
 PERFORM set_config('app.merchant_id',current_setting('test.bad'),true);
 IF EXISTS(SELECT FROM orders) OR EXISTS(SELECT FROM stores) THEN RAISE EXCEPTION 'tenant leak'; END IF;
 PERFORM pg_temp.denied('UPDATE orders SET payment_state=''paid''','42501');
END $$;
RESET ROLE;
SET LOCAL ROLE mall_buyer;
DO $$ BEGIN
 IF EXISTS(SELECT FROM orders) THEN RAISE EXCEPTION 'missing buyer scope'; END IF;
 PERFORM set_config('app.buyer_id',current_setting('test.buyer'),true);
 IF (SELECT count(*) FROM orders)<>2 THEN RAISE EXCEPTION 'buyer scope'; END IF;
 INSERT INTO addresses(buyer_id,country,address_cipher,version) VALUES(actor('buyer_id'),'US','test',1);
 PERFORM pg_temp.denied('UPDATE addresses SET buyer_id=gen_random_uuid()','42501');
 PERFORM pg_temp.denied('UPDATE orders SET state=''completed''','42501');
END $$;
RESET ROLE;
SET LOCAL ROLE mall_admin;
INSERT INTO content(kind,slug,locale,version,body,starts_at) VALUES('help','test','en',1,'{}',now());
SELECT pg_temp.denied('UPDATE receipts SET state=''matched''','42501');
RESET ROLE;
SET LOCAL ROLE mall_callback;
INSERT INTO inbox(account_id,event_key,payload,state,available_at) VALUES(current_setting('test.account')::uuid,'event','{}','new',now());
SELECT pg_temp.denied('UPDATE inbox SET state=''done''','42501');
RESET ROLE;
SET LOCAL ROLE mall_jobs;
DO $$ BEGIN
 UPDATE inbox SET state='processing' WHERE event_key='event';
 IF NOT FOUND THEN RAISE EXCEPTION 'job denied'; END IF;
 PERFORM pg_temp.denied('UPDATE orders SET settlement_state=''paid''','42501');
END $$;
RESET ROLE;
SET LOCAL ROLE mall_finance;
INSERT INTO statements(account_id,batch_no,line_no,external_tx,kind,currency,amount) VALUES(current_setting('test.account')::uuid,'b',1,'full','pay','USD',110000);
SELECT pg_temp.denied('DELETE FROM entries','42501');
RESET ROLE;
ROLLBACK;
