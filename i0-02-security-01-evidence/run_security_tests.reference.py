import os, subprocess, tempfile, time, socket, shutil, json, hashlib, sys
from pathlib import Path

SRC = Path('/tmp/i002-review-src')
MALL = SRC / 'target/debug/mall'
EV = Path('/tmp/sec01-evidence')
LOGP = EV / 'security-01-live-tests.log'
logf = LOGP.open('w')
results = []

def log(s=''):
    logf.write(s + '\n')
    logf.flush()
    print(s, flush=True)

def base_env():
    e = dict(os.environ)
    for k in list(e):
        if k.startswith('PG') or k in ('MALL_MIGRATIONS_DIR','MALL_MIGRATE_CONNECT_TIMEOUT_SECS','RUST_LOG','RUST_LOG_STYLE'):
            e.pop(k, None)
    return e

def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p

def run(cmd, env=None, cwd=SRC, timeout=60, label=None, expect_rc=None, input_text=None, quiet=False):
    t0 = time.time()
    p = subprocess.run([str(x) for x in cmd], env=env or base_env(), cwd=str(cwd), capture_output=True, text=True, timeout=timeout, input=input_text)
    dt = time.time() - t0
    out, err = p.stdout, p.stderr
    if len(out) > 12000: out = out[:12000] + '\n...[TRUNCATED]'
    if len(err) > 12000: err = err[:12000] + '\n...[TRUNCATED]'
    if not quiet:
        log(f"\n=== {label or 'CMD'} ===\n$ {' '.join(str(x) for x in cmd)}\n[elapsed={dt:.3f}s rc={p.returncode}]\n[stdout]\n{out}\n[stderr]\n{err}")
    ok = True
    if expect_rc is not None:
        allowed = expect_rc if isinstance(expect_rc, (tuple, list)) else (expect_rc,)
        ok = p.returncode in allowed
        if not ok:
            log(f"!!! UNEXPECTED RC for {label}: expected={expect_rc} got={p.returncode}")
            results.append((label or 'cmd', False))
        else:
            results.append((label or 'cmd', True))
    return p

class Cluster:
    def __init__(self, tag):
        self.root = Path(tempfile.mkdtemp(prefix=f'sec01-{tag}-', dir='/tmp'))
        os.chmod(self.root, 0o700)
        self.data = self.root / 'db'
        self.sock = str(self.root)
        self.port = free_port()
        self.super = 'sec01_root'
        self.super_pw = 'SYNTH_ROOT_PW_7b6a5c4d3e2f'
        pwfile = self.root / 'pwfile'
        pwfile.write_text(self.super_pw + '\n')
        os.chmod(pwfile, 0o600)
        run(['initdb', '-D', self.data, '-U', self.super, f'--pwfile={pwfile}',
             '--auth-local=scram-sha-256', '--auth-host=scram-sha-256', '--locale=C', '-E', 'UTF8'],
            label=f'{tag}:initdb', expect_rc=0)
        pwfile.unlink()
        opts = f"-k {self.root} -h 127.0.0.1 -p {self.port} -c shared_buffers=32MB -c max_connections=30 -c log_statement=none"
        self.pglog = self.root / 'postgres.log'
        run(['pg_ctl', '-D', self.data, '-l', self.pglog, '-o', opts, '-w', 'start'], label=f'{tag}:pg_start', expect_rc=0)
    def stop(self):
        run(['pg_ctl', '-D', self.data, '-m', 'fast', '-w', 'stop'], label=f'stop_{self.root.name}')
        shutil.rmtree(self.root, ignore_errors=True)
    def psql_env(self, user, pw):
        e = base_env()
        e.update({'PGHOST': self.sock, 'PGPORT': str(self.port), 'PGUSER': user, 'PGDATABASE': 'postgres', 'PGPASSWORD': pw})
        return e
    def sql(self, sql, db='postgres', user=None, pw=None, label=None, expect_rc=None, vars=None, quiet=False):
        user = user or self.super
        if pw is None:
            pw = self.super_pw if user == self.super else SYNTH_USER_PWS[user]
        cmd = ['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1']
        for k, v in (vars or {}).items():
            cmd += ['-v', f'{k}={v}']
        cmd += ['-h', self.sock, '-p', str(self.port), '-U', user, '-d', db, '-f', '-']
        e = self.psql_env(user, pw)
        e['PGDATABASE'] = db
        return run(cmd, env=e, label=label or f'psql:{label}', expect_rc=expect_rc, input_text=sql, quiet=quiet)
    def mall(self, mode_args, mdir, db, user='mall_migrator', pw=None, host=None, extra_env=None, label=None, expect_rc=None):
        e = base_env()
        e.update({'PGHOST': host or self.sock, 'PGPORT': str(self.port), 'PGUSER': user, 'PGDATABASE': db, 'MALL_MIGRATIONS_DIR': str(mdir)})
        if pw is not None: e['PGPASSWORD'] = pw
        if extra_env: e.update(extra_env)
        return run([MALL] + list(mode_args), env=e, label=label or f'mall:{db}:{user}', expect_rc=expect_rc)

SYNTH_USER_PWS = {}

c = Cluster('main')
try:
    # Roles for migration and low-priv app logins
    for r, pw in [('mall_migrator','SYNTH_MIGRATOR_PW_1a2b3c4d'), ('sec01_buyer_login','SYNTH_BUYER_PW_5e6f7a8b'), ('sec01_sup_login','SYNTH_SUP_PW_9c0d1e2f')]:
        SYNTH_USER_PWS[r] = pw
    c.sql("""
CREATE ROLE mall_migrator LOGIN CREATEROLE NOSUPERUSER NOCREATEDB NOBYPASSRLS INHERIT PASSWORD 'SYNTH_MIGRATOR_PW_1a2b3c4d';
CREATE ROLE sec01_buyer_login LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD 'SYNTH_BUYER_PW_5e6f7a8b';
CREATE ROLE sec01_sup_login LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD 'SYNTH_SUP_PW_9c0d1e2f';
CREATE DATABASE mall_base;
GRANT CREATE ON DATABASE mall_base TO mall_migrator;
CREATE DATABASE mall_tcp;
GRANT CREATE ON DATABASE mall_tcp TO mall_migrator;
CREATE DATABASE mall_sess;
GRANT CREATE ON DATABASE mall_sess TO mall_migrator;
CREATE DATABASE mall_lock;
GRANT CREATE ON DATABASE mall_lock TO mall_migrator;
CREATE DATABASE mall_symlink;
GRANT CREATE ON DATABASE mall_symlink TO mall_migrator;
CREATE DATABASE mall_lock2;
GRANT CREATE ON DATABASE mall_lock2 TO mall_migrator;
CREATE DATABASE mall_dup;
GRANT CREATE ON DATABASE mall_dup TO mall_migrator;
CREATE DATABASE mall_sess_clean;
GRANT CREATE ON DATABASE mall_sess_clean TO mall_migrator;
""", label='setup:roles_dbs', expect_rc=0)

    mdir = SRC / 'db/migrations'
    c.mall(['migrate'], mdir, 'mall_base', pw=SYNTH_USER_PWS['mall_migrator'], label='baseline:apply_non_superuser_createrole', expect_rc=0)
    c.mall(['migrate'], mdir, 'mall_base', pw=SYNTH_USER_PWS['mall_migrator'], label='baseline:second_run_idempotent', expect_rc=0)
    c.mall(['migrate', '--status'], mdir, 'mall_base', pw=SYNTH_USER_PWS['mall_migrator'], label='baseline:status', expect_rc=0)

    for _db in ('mall_tcp','mall_sess','mall_lock','mall_lock2','mall_symlink','mall_sess_clean'):
        c.sql("GRANT CREATE ON SCHEMA public TO mall_migrator;", db=_db, label=f'setup:public_create_{_db}', expect_rc=0)
    c.sql("GRANT mall_buyer TO sec01_buyer_login; GRANT mall_supplier TO sec01_sup_login;", label='setup:grant_roles_after_baseline', expect_rc=0)

    # Catalog checks
    r = c.sql("""
SELECT 'role_flags|' || rolname || '|login=' || rolcanlogin || '|super=' || rolsuper || '|bypass=' || rolbypassrls || '|createrole=' || rolcreaterole || '|createdb=' || rolcreatedb
FROM pg_roles WHERE rolname LIKE 'mall_%' ORDER BY rolname;
SELECT 'mall_role_summary|' || count(*) || '|bad=' || count(*) FILTER (WHERE rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
FROM pg_roles WHERE rolname IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command');
SELECT 'table_counts|tables=' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r')
 || '|cols=' || (SELECT count(*) FROM information_schema.columns WHERE table_schema='mall')
 || '|enable=' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r' AND c.relrowsecurity)
 || '|force=' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r' AND c.relforcerowsecurity);
SELECT 'non_migrator_owned_tables|' || count(*) FROM pg_tables WHERE schemaname='mall' AND tableowner <> 'mall_migrator';
SELECT 'tables_owned_by_app_roles|' || count(*) FROM pg_tables WHERE schemaname='mall' AND tableowner IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command');
SELECT 'role_memberships_between_7|' || count(*) FROM pg_auth_members WHERE roleid IN (SELECT oid FROM pg_roles WHERE rolname IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command')) AND member IN (SELECT oid FROM pg_roles WHERE rolname IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback','mall_command'));
SELECT 'role_membership_detail|' || r.rolname || '->' || m.rolname || '|admin=' || am.admin_option || '|inherit=' || am.inherit_option || '|set=' || am.set_option FROM pg_auth_members am JOIN pg_roles r ON r.oid=am.roleid JOIN pg_roles m ON m.oid=am.member WHERE r.rolname LIKE 'mall_%' OR m.rolname LIKE 'mall_%' ORDER BY r.rolname, m.rolname;
SELECT 'zero_policy_tables|' || count(*) FROM pg_tables t WHERE schemaname='mall' AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname=t.schemaname AND p.tablename=t.tablename);
SELECT 'public_policy_count|' || count(*) FROM pg_policies WHERE schemaname='mall' AND ('public' = ANY(roles) OR roles IS NULL OR cardinality(roles)=0);
SELECT 'policy_total|' || count(*) FROM pg_policies WHERE schemaname='mall';
SELECT 'only_coordinated|' || string_agg(t.tablename, ',' ORDER BY t.tablename) FROM pg_tables t WHERE schemaname='mall' AND (SELECT array_agg(p.policyname::text ORDER BY p.policyname::text) FROM pg_policies p WHERE p.schemaname=t.schemaname AND p.tablename=t.tablename) = ARRAY['coordinated'];
SELECT 'noncmd_priv_on_only_coordinated|' || count(*) FROM information_schema.role_table_grants g JOIN pg_tables t ON t.schemaname=g.table_schema AND t.tablename=g.table_name
 WHERE g.table_schema='mall' AND g.grantee IN ('mall_buyer','mall_supplier','mall_admin','mall_finance','mall_jobs','mall_callback')
 AND (SELECT array_agg(p.policyname::text) FROM pg_policies p WHERE p.schemaname=t.schemaname AND p.tablename=t.tablename) = ARRAY['coordinated'];
SELECT 'target_policies|' || tablename || '|' || policyname || '|' || cmd || '|roles=' || roles::text || '|qual=' || coalesce(qual,'') || '|with_check=' || coalesce(with_check,'') FROM pg_policies WHERE schemaname='mall' AND tablename IN ('orders','stores','users') ORDER BY tablename, policyname;
SELECT 'users_acl|' || grantee || ':' || string_agg(privilege_type, ',') FROM information_schema.role_table_grants WHERE table_schema='mall' AND table_name='users' GROUP BY grantee ORDER BY grantee;
""", db='mall_base', label='catalog:roles_rls_policies', expect_rc=0)

    # Run B2B-Verify.sql on migrated DB (rolls back itself)
    run(['psql','-X','-q','-v','ON_ERROR_STOP=1','-h',c.sock,'-p',str(c.port),'-U',c.super,'-d','mall_base','-f',str(SRC/'docs/baseline/BL-1/B2B-Verify.sql')],
        env={**base_env(), 'PGPASSWORD': c.super_pw}, label='verify:B2B-Verify.sql', expect_rc=0)

    # Synthetic tenants A & B (committed only in isolated temp DB)
    fixture = r"""
SET search_path = mall, public;
INSERT INTO users(id,email,password_hash,state) VALUES
 ('10000000-0000-0000-0000-00000000000a','a@example.invalid','synth-hash-a','active'),
 ('10000000-0000-0000-0000-00000000000b','b@example.invalid','synth-hash-b','active');
INSERT INTO companies(id,country,legal_name,contact_cipher) VALUES
 ('20000000-0000-0000-0000-00000000000a','CN','Tenant A','ct-a'),
 ('20000000-0000-0000-0000-00000000000b','CN','Tenant B','ct-b');
INSERT INTO merchants(id,company_id,state,collection_ready) VALUES
 ('30000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-00000000000a','approved',true),
 ('30000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-00000000000b','approved',true);
INSERT INTO buyers(id,user_id,company_id) VALUES
 ('40000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-00000000000a'),
 ('40000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-00000000000b');
INSERT INTO members(merchant_id,user_id,role_code,enabled) VALUES
 ('30000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-00000000000a','owner',true),
 ('30000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','owner',true);
INSERT INTO stores(merchant_id,slug,title,profile) VALUES
 ('30000000-0000-0000-0000-00000000000a','store-a','Store A','{}'),
 ('30000000-0000-0000-0000-00000000000b','store-b','Store B','{}');
INSERT INTO routes(id,ship_from,destination,version,tax_rule,terms,enabled) VALUES
 ('50000000-0000-0000-0000-000000000001','CN','US',1,'{}','{}',true);
INSERT INTO accounts(id,provider,external_ref,entity_id,enabled) VALUES
 ('60000000-0000-0000-0000-00000000000a','demo','acct-a','20000000-0000-0000-0000-00000000000a',true),
 ('60000000-0000-0000-0000-00000000000b','demo','acct-b','20000000-0000-0000-0000-00000000000b',true);
INSERT INTO commissions(id,merchant_id,rate_bp,effective_at,basis) VALUES
 ('70000000-0000-0000-0000-00000000000a','30000000-0000-0000-0000-00000000000a',500,now(),'goods'),
 ('70000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-00000000000b',500,now(),'goods');
INSERT INTO checkout_previews(id,buyer_id,merchant_id,version,payload,expires_at) VALUES ('90000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-00000000000a','30000000-0000-0000-0000-00000000000a','v1','{"route_status":"priced"}',now()+interval '1 hour'),('90000000-0000-0000-0000-00000000000b','40000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-00000000000b','v1','{"route_status":"priced"}',now()+interval '1 hour');
INSERT INTO orders(id,order_no,buyer_id,merchant_id,preview_id,route_id,account_id,commission_id,method,currency,goods,freight,tax,total,expires_at,state,payment_state,shipping_state,case_state,settlement_state,version) VALUES
 ('80000000-0000-0000-0000-00000000000a','SEC01-ORD-A','40000000-0000-0000-0000-00000000000a','30000000-0000-0000-0000-00000000000a','90000000-0000-0000-0000-00000000000a','50000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-00000000000a','70000000-0000-0000-0000-00000000000a','online','USD',100000,0,0,100000,now()+interval '1 day','pending','unpaid','waiting','none','waiting',1),
 ('80000000-0000-0000-0000-00000000000b','SEC01-ORD-B','40000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-00000000000b','90000000-0000-0000-0000-00000000000b','50000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-00000000000b','70000000-0000-0000-0000-00000000000b','online','USD',200000,0,0,200000,now()+interval '1 day','pending','unpaid','waiting','none','waiting',1);
"""
    c.sql(fixture, db='mall_base', label='fixture:two_tenants', expect_rc=0)

    # Pool-size-1 rotation on single connection for buyer A -> anonymous -> buyer B -> cross checks
    rot = r"""
SET ROLE mall_buyer;
SELECT 'rot|no_context_orders|' || count(*) FROM mall.orders;
RESET ROLE;
BEGIN;
SET LOCAL ROLE mall_buyer;
SELECT 'rot|ctx_incomplete_only_buyer_id|' || count(*) FROM mall.orders WHERE current_setting('app.user_id', true) IS NULL OR true;
COMMIT;
BEGIN;
SET LOCAL ROLE mall_buyer;
SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000a',true);
SELECT set_config('app.buyer_id','40000000-0000-0000-0000-00000000000a',true);
SELECT 'rot|buyerA_sees|' || string_agg(order_no,',') || '|crossB_rows=' || (SELECT count(*) FROM mall.orders WHERE order_no='SEC01-ORD-B') FROM mall.orders;
SELECT 'rot|buyerA_stores_acl_test';
COMMIT;
SELECT 'rot|after_commit|role=' || current_user || '|buyer_ctx=' || coalesce(current_setting('app.buyer_id', true),'NULL') || '|user_ctx=' || coalesce(current_setting('app.user_id', true),'NULL');
BEGIN;
SET LOCAL ROLE mall_buyer;
SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000b',true);
SELECT set_config('app.buyer_id','40000000-0000-0000-0000-00000000000b',true);
SELECT 'rot|buyerB_sees|' || string_agg(order_no,',') FROM mall.orders;
COMMIT;
SET ROLE mall_buyer;
SELECT 'rot|anon_after_commit_orders|' || count(*) FROM mall.orders;
RESET ROLE;
"""
    # simplify ctx incomplete query to avoid referencing unset in filter oddly
    rot = rot.replace("SELECT 'rot|ctx_incomplete_only_buyer_id|' || count(*) FROM mall.orders WHERE current_setting('app.user_id', true) IS NULL OR true;",
                      "SELECT set_config('app.buyer_id','40000000-0000-0000-0000-00000000000a',true); SELECT 'rot|ctx_missing_user_id|' || count(*) FROM mall.orders;")
    c.sql(rot, db='mall_base', user='sec01_buyer_login', label='rls:orders_rotation_pool1_buyerA_anon_buyerB', expect_rc=0)

    # Rollback also clears context and role
    c.sql(r"""
BEGIN;
SET LOCAL ROLE mall_buyer;
SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000a',true);
SELECT set_config('app.buyer_id','40000000-0000-0000-0000-00000000000a',true);
SELECT 'rollback_before|' || count(*) FROM mall.orders;
ROLLBACK;
SELECT 'rollback_after|' || current_user || '|ctx=' || coalesce(current_setting('app.buyer_id', true),'NULL');
SET ROLE mall_buyer;
SELECT 'rollback_anon|' || count(*) FROM mall.orders;
RESET ROLE;
""", db='mall_base', user='sec01_buyer_login', label='rls:rollback_clears_context', expect_rc=0)

    # Cross-tenant writes on orders as buyer must be denied by ACL; verify DB unchanged
    c.sql("SET ROLE mall_buyer; SELECT set_config('app.buyer_id','40000000-0000-0000-0000-00000000000a',false); UPDATE mall.orders SET goods=999 WHERE order_no='SEC01-ORD-B';",
          db='mall_base', user='sec01_buyer_login', label='rls:buyer_cross_update_orders_denied', expect_rc=(1,3))
    c.sql("SET ROLE mall_buyer; INSERT INTO mall.orders(order_no) VALUES ('HACK');",
          db='mall_base', user='sec01_buyer_login', label='rls:buyer_insert_orders_denied', expect_rc=(1,3))

    # Supplier on stores + orders: no ctx, A ctx, cross update 0 rows, cross insert denied, spoof merchant ctx still scoped by user
    sup = r"""
SET ROLE mall_supplier;
SELECT 'sup|no_context_stores|' || count(*) FROM mall.stores;
RESET ROLE;
BEGIN;
SET LOCAL ROLE mall_supplier;
SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000a',true);
SELECT set_config('app.merchant_id','30000000-0000-0000-0000-00000000000a',true);
SELECT 'sup|A_sees_stores|' || string_agg(title,',') FROM mall.stores;
SELECT 'sup|A_sees_orders|' || string_agg(order_no,',') FROM mall.orders;
UPDATE mall.stores SET title='CROSS_TENANT_HACK' WHERE merchant_id='30000000-0000-0000-0000-00000000000b';
SELECT 'sup|A_update_B_rows_above|B_title=' || title FROM mall.stores WHERE merchant_id='30000000-0000-0000-0000-00000000000b';
COMMIT;
"""
    # Note SELECT after update same txn under RLS cannot see B (0 rows); verify B title via superuser separately
    sup = sup.replace("SELECT 'sup|A_update_B_rows_above|B_title=' || title FROM mall.stores WHERE merchant_id='30000000-0000-0000-0000-00000000000b';", "")
    c.sql(sup, db='mall_base', user='sec01_sup_login', label='rls:supplier_stores_orders_rotation_and_cross_update', expect_rc=0)
    c.sql("SET ROLE mall_supplier; SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000a',false); SELECT set_config('app.merchant_id','30000000-0000-0000-0000-00000000000b',false); SELECT 'sup|spoof_merchantB_with_userA_members=' || count(*) FROM mall.members; SELECT 'sup|spoof_merchantB_with_userA_stores=' || count(*) FROM mall.stores;",
          db='mall_base', user='sec01_sup_login', label='rls:supplier_spoof_merchant_context', expect_rc=0)
    c.sql("SET ROLE mall_supplier; SELECT set_config('app.user_id','10000000-0000-0000-0000-00000000000a',false); UPDATE mall.stores SET merchant_id='30000000-0000-0000-0000-00000000000b' WHERE slug='store-a';",
          db='mall_base', user='sec01_sup_login', label='rls:supplier_change_store_merchant_column_denied', expect_rc=(1,3))
    c.sql("SELECT 'verify_post_cross_writes|' || string_agg(slug||'='||title,',' ORDER BY slug) FROM mall.stores; SELECT 'orders_goods|' || string_agg(order_no||'='||goods,',' ORDER BY order_no) FROM mall.orders;",
          db='mall_base', label='verify:no_cross_write_side_effect', expect_rc=0)

    # users policy and ACL behavior
    c.sql("SET ROLE mall_buyer; SELECT count(*) FROM mall.users;",
          db='mall_base', user='sec01_buyer_login', label='rls:users_direct_select_denied_acl', expect_rc=(1,3))
    c.sql(r"""
BEGIN;
GRANT SELECT ON mall.users TO mall_buyer;
SET LOCAL ROLE mall_buyer;
SELECT 'users|rls_without_matching_policy_rows=' || count(*) FROM mall.users;
ROLLBACK;
SELECT 'users|grant_rolled_back_has_priv=' || has_table_privilege('mall_buyer','mall.users','SELECT');
SET ROLE mall_command;
SELECT 'users|mall_command_explicit_policy_rows=' || count(*) FROM mall.users;
RESET ROLE;
SET ROLE mall_command;
SELECT 'orders|mall_command_coordinated_sees_all=' || count(*) FROM mall.orders;
RESET ROLE;
""", db='mall_base', label='rls:users_policy_default_deny_and_command_scope', expect_rc=0)

    # Initial session GUCs check via mall behavior indirectly: check psql and SQLx startup params later in session test
    # TCP / tls-none scope test with pg_stat_ssl during running migration
    tcpdir = Path('/tmp/sec01-run/tcp-migs'); tcpdir.mkdir(exist_ok=True)
    (tcpdir/'0001_tcp_sleep.sql').write_text("CREATE TABLE public.tcp_marker(id int); INSERT INTO public.tcp_marker VALUES(1); SELECT 'SQL_STATEMENT_SECRET_CANARY_abc123'; SELECT pg_sleep(5);\n")
    e_tcp = base_env()
    e_tcp.update({'PGHOST':'127.0.0.1','PGPORT':str(c.port),'PGUSER':'mall_migrator','PGPASSWORD':SYNTH_USER_PWS['mall_migrator'],'PGDATABASE':'mall_tcp','MALL_MIGRATIONS_DIR':str(tcpdir),'RUST_LOG':'trace','MALL_LOG_FORMAT':'pretty'})
    p1 = subprocess.Popen([str(MALL),'migrate'], env=e_tcp, cwd=str(SRC), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    seen = None
    for _ in range(100):
        q = c.sql("SELECT coalesce(string_agg(a.client_addr::text || '|ssl=' || s.ssl || '|app=' || a.application_name, ','), 'NONE') FROM pg_stat_activity a JOIN pg_stat_ssl s ON s.pid=a.pid WHERE a.application_name='mall-migrate' AND a.datname='mall_tcp';",
                  label='tcp:poll_pg_stat_ssl', quiet=True)
        val = q.stdout.strip()
        if val and val != 'NONE':
            seen = val
            break
        time.sleep(0.1)
    out1, err1 = p1.communicate(timeout=30)
    log(f"\n=== tcp:mall_migrate_over_tcp_result ===\nrc={p1.returncode}\nstdout={out1}\nstderr={err1}\npg_stat_ssl_seen={seen}\nSQL_CANARY_IN_STDOUT={'SQL_STATEMENT_SECRET_CANARY_abc123' in out1}\nSQL_CANARY_IN_STDERR={'SQL_STATEMENT_SECRET_CANARY_abc123' in err1}")

    # Wrong password error leak check with canary
    canary_pw = 'WRONG_PASSWORD_CANARY_z9y8x7w6'
    results.append(('tcp:migrator_connected_over_tcp', p1.returncode == 0))
    results.append(('tcp:pg_stat_ssl_reports_ssl_false_on_loopback', seen is not None and 'ssl=false' in seen))
    log(f"TCP_ASSERT rc={p1.returncode} pg_stat_ssl={seen} stdout_canary={'SQL_STATEMENT_SECRET_CANARY_abc123' in out1} stderr_canary={'SQL_STATEMENT_SECRET_CANARY_abc123' in err1}")
    p_wrong = c.mall(['migrate','--status'], tcpdir, 'mall_tcp', user='mall_migrator', pw=canary_pw, host='127.0.0.1', label='leak:wrong_password_error', expect_rc=1)
    log(f"LEAK_CHECK wrong_password_canary_in_output={canary_pw in (p_wrong.stdout+p_wrong.stderr)}")

    # DB error detail leakage probe (canary constructed by SQL expression, check stderr)
    c.sql("CREATE TABLE public.dup_target(email text UNIQUE); INSERT INTO public.dup_target VALUES('dup-detail-canary-7788@example.invalid'); GRANT INSERT ON public.dup_target TO mall_migrator;", db='mall_dup', label='leak:seed_unique_email', expect_rc=0)
    dupdir = Path('/tmp/sec01-run/dup-migs'); dupdir.mkdir(exist_ok=True)
    (dupdir/'0001_dup.sql').write_text("INSERT INTO public.dup_target(email) VALUES('dup-detail-canary-' || '7788@example.invalid');\n")
    p_dup = c.mall(['migrate'], dupdir, 'mall_dup', pw=SYNTH_USER_PWS['mall_migrator'], label='leak:unique_violation_error_detail', expect_rc=1)
    log(f"LEAK_CHECK db_detail_canary_in_stderr={'dup-detail-canary-7788@example.invalid' in p_dup.stderr} rolled_back={c.sql(chr(34)+chr(34)) if False else ''}")
    rb = c.sql("SELECT count(*) FROM mall_meta.schema_migrations;", db='mall_dup', label='leak:failed_migration_version_count', expect_rc=0)
    pglog_text = c.pglog.read_text(errors='replace')
    log(f"LOG_CHECK sql_canary_in_postgres_log={'SQL_STATEMENT_SECRET_CANARY_abc123' in pglog_text} wrong_pw_in_postgres_log={canary_pw in pglog_text} migrator_pw_in_postgres_log={SYNTH_USER_PWS['mall_migrator'] in pglog_text}")

    # Session GUC tamper test across two migrations in same process
    sessdir = Path('/tmp/sec01-run/sess-migs'); sessdir.mkdir(exist_ok=True)
    (sessdir/'0001_session_set.sql').write_text("""CREATE TABLE public.sess_probe(step text, tz text, ds text, parsed_date text);
INSERT INTO public.sess_probe VALUES ('0001_before', current_setting('TimeZone'), current_setting('DateStyle'), '2026-01-02'::date::text);
SET TimeZone = 'Asia/Shanghai';
SET DateStyle = 'SQL, DMY';
""")
    (sessdir/'0002_session_read.sql').write_text("""INSERT INTO public.sess_probe VALUES ('0002_after_commit', current_setting('TimeZone'), current_setting('DateStyle'), '01/02/2026'::date::text);
""")
    c.mall(['migrate'], sessdir, 'mall_sess', pw=SYNTH_USER_PWS['mall_migrator'], label='session:two_migrations_session_SET_tamper', expect_rc=0)
    c.sql("SELECT step || '|tz=' || tz || '|ds=' || ds || '|date=' || parsed_date FROM public.sess_probe ORDER BY step;", db='mall_sess', label='session:probe_values', expect_rc=0)
    # Fresh connection defaults
    c.mall(['migrate'], sessdir, 'mall_sess', pw=SYNTH_USER_PWS['mall_migrator'], label='session:new_process_clean_connection', expect_rc=0)
    cleandir = Path('/tmp/sec01-run/sess-clean-migs'); cleandir.mkdir(exist_ok=True)
    (cleandir/'0001_defaults.sql').write_text("CREATE TABLE public.sess_defaults(tz text, ds text); INSERT INTO public.sess_defaults VALUES (current_setting('TimeZone'), current_setting('DateStyle'));\n")
    c.mall(['migrate'], cleandir, 'mall_sess_clean', pw=SYNTH_USER_PWS['mall_migrator'], label='session:fresh_process_initial_gucs', expect_rc=0)
    c.sql("SELECT 'fresh_gucs|' || tz || '|' || ds FROM public.sess_defaults;", db='mall_sess_clean', label='session:fresh_gucs_values', expect_rc=0)

    # Advisory lock bypass by migration script releasing session lock: same version on two DBs, cluster-wide lock key
    for dbx in ('mall_lock','mall_lock2'):
        c.sql("CREATE TABLE public.race_log(tag text, ts timestamptz DEFAULT clock_timestamp()); GRANT INSERT ON public.race_log TO mall_migrator;", db=dbx, label=f'lock:create_race_log_{dbx}', expect_rc=0)
    la = Path('/tmp/sec01-run/lock-shared'); la.mkdir(exist_ok=True)
    (la/'0001_parallel.sql').write_text("SELECT pg_advisory_unlock_all(); INSERT INTO public.race_log(tag) VALUES ('start_' || current_database()); SELECT pg_sleep(3); INSERT INTO public.race_log(tag) VALUES ('end_' || current_database());\n")
    def lock_env(dbname):
        e = base_env()
        e.update({'PGHOST':c.sock,'PGPORT':str(c.port),'PGUSER':'mall_migrator','PGPASSWORD':SYNTH_USER_PWS['mall_migrator'],'PGDATABASE':dbname,'MALL_MIGRATIONS_DIR':str(la)})
        return e
    pa = subprocess.Popen([str(MALL),'migrate'], env=lock_env('mall_lock'), cwd=str(SRC), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    pb = subprocess.Popen([str(MALL),'migrate'], env=lock_env('mall_lock2'), cwd=str(SRC), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time.sleep(1.2)
    mid = c.sql("SELECT 'advisory_locks=' || (SELECT count(*) FROM pg_locks WHERE locktype='advisory') || '|sleeping_mall_sessions=' || (SELECT count(*) FROM pg_stat_activity WHERE datname IN ('mall_lock','mall_lock2') AND application_name='mall-migrate' AND state='active' AND query LIKE '%pg_sleep(3)%');", label='lock:midflight_lock_and_sessions', expect_rc=0)
    oa, ea = pa.communicate(timeout=30)
    ob, eb = pb.communicate(timeout=30)
    log(f"\n=== lock:bypass_concurrent_processes ===\nP1(mall_lock)_rc={pa.returncode} out={oa} err={ea}\nP2(mall_lock2)_rc={pb.returncode} out={ob} err={eb}\nmidflight: {mid.stdout.strip()}")
    ts_map = {}
    for dbx in ('mall_lock','mall_lock2'):
        c.sql("SELECT tag || '|' || to_char(ts, 'HH24:MI:SS.MS') FROM public.race_log ORDER BY ts; SELECT 'version=' || version FROM mall_meta.schema_migrations;", db=dbx, label=f'lock:timestamps_and_versions_{dbx}', expect_rc=0)
        rts = c.sql("SELECT tag || '=' || extract(epoch FROM ts)::text FROM public.race_log;", db=dbx, quiet=True)
        ts_map[dbx] = dict(line.split('=') for line in rts.stdout.strip().splitlines() if '=' in line)
    t1s, t1e = float(ts_map['mall_lock']['start_mall_lock']), float(ts_map['mall_lock']['end_mall_lock'])
    t2s, t2e = float(ts_map['mall_lock2']['start_mall_lock2']), float(ts_map['mall_lock2']['end_mall_lock2'])
    overlap = max(t1s, t2s) < min(t1e, t2e)
    log(f"LOCK_OVERLAP_ASSERT p1_rc={pa.returncode} p2_rc={pb.returncode} start_delta={abs(t2s-t1s):.4f}s p1_dur={t1e-t1s:.4f}s p2_dur={t2e-t2s:.4f}s overlap={overlap} midflight='{mid.stdout.strip()}'")
    results.append(('lock:both_runs_exit0_after_script_unlocks', pa.returncode==0 and pb.returncode==0))
    results.append(('lock:concurrent_overlap_proven', overlap))
    results.append(('lock:advisory_lock_released_midflight', 'advisory_locks=0' in mid.stdout and 'sleeping_mall_sessions=2' in mid.stdout))

    # Control test: no unlock in script, external advisory lock holder blocks both migrators
    ctrl = Path('/tmp/sec01-run/lock-ctrl'); ctrl.mkdir(exist_ok=True)
    (ctrl/'0002_ctrl.sql').write_text("INSERT INTO public.race_log(tag) VALUES ('CTRL');\n")
    key = 0x4D414C4C5F4D4947
    ec = base_env(); ec.update({'PGHOST':c.sock,'PGPORT':str(c.port),'PGUSER':c.super,'PGDATABASE':'mall_lock','PGPASSWORD':c.super_pw})
    holder = subprocess.Popen(['psql','-X','-q','-h',c.sock,'-p',str(c.port),'-U',c.super,'-d','mall_lock','-c',f'SELECT pg_advisory_lock({key}); SELECT pg_sleep(10);'], env=ec, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        for _ in range(50):
            held = c.sql(f"SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid::bigint = {(key>>32)&0xffffffff} AND objid::bigint = {key & 0xffffffff};", label='lock:external_holder_poll', quiet=True).stdout.strip()
            if held.endswith('1'): break
            time.sleep(0.1)
        pc = subprocess.run([str(MALL),'migrate'], env={**base_env(),'PGHOST':c.sock,'PGPORT':str(c.port),'PGUSER':'mall_migrator','PGPASSWORD':SYNTH_USER_PWS['mall_migrator'],'PGDATABASE':'mall_lock','MALL_MIGRATIONS_DIR':str(ctrl)}, cwd=str(SRC), capture_output=True, text=True)
        log(f"\n=== lock:external_holder_blocks_migrator ===\nrc={pc.returncode}\nout={pc.stdout}\nerr={pc.stderr}")
    finally:
        holder.kill(); holder.wait()

    # Path traversal / symlink tests
    outdir = Path('/tmp/sec01-run/outside-migs'); outdir.mkdir(exist_ok=True)
    outside_sql = outdir / 'outside_payload.sql'
    outside_sql.write_text("CREATE TABLE public.symlink_escape_executed(id int); INSERT INTO public.symlink_escape_executed VALUES (1);\n")
    sdir = Path('/tmp/sec01-run/symlink-migs'); sdir.mkdir(exist_ok=True)
    (sdir/'0001_ok.sql').write_text("CREATE TABLE public.symlink_first(id int);\n")
    if (sdir/'0002_outside.sql').is_symlink() or (sdir/'0002_outside.sql').exists(): (sdir/'0002_outside.sql').unlink()
    (sdir/'0002_outside.sql').symlink_to(outside_sql)
    (sdir/'0003_.._Bad-Slug.sql').write_text("SELECT 1;\n")
    c.mall(['migrate'], sdir, 'mall_symlink', pw=SYNTH_USER_PWS['mall_migrator'], label='path:invalid_filename_rejected_before_apply', expect_rc=1)
    (sdir/'0003_.._Bad-Slug.sql').unlink()
    c.mall(['migrate'], sdir, 'mall_symlink', pw=SYNTH_USER_PWS['mall_migrator'], label='path:symlink_sql_outside_dir_followed', expect_rc=0)
    c.sql("SELECT 'symlink_escape_table_exists=' || (to_regclass('public.symlink_escape_executed') IS NOT NULL) || '|versions=' || (SELECT string_agg(version,',') FROM mall_meta.schema_migrations);", db='mall_symlink', label='path:symlink_escape_result', expect_rc=0)

    # Secret hygiene scan on git tracked content and history
    cd = '/tmp/i002-review-src'
    for label, cmd in [
        ('hygiene:tracked_files', ['git','grep','-nIE','(BEGIN [A-Z ]*PRIVATE KEY|postgres(ql)?://[^ /"]+:[^ @"]+@|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})', 'HEAD']),
        ('hygiene:env_dump_patterns', ['git','grep','-nE','(printenv|set -x|env \\||PGPASSWORD[[:space:]]*=[[:space:]]*[^[:space:]"$])', 'HEAD', '--', ':!docs/baseline']),
    ]:
        p = run(cmd, cwd=cd, label=label)
    p_env = run(['git','log','--all','--oneline','--','.env'], cwd=cd, label='hygiene:.env_history')
    # Scan all historical added lines for credential URLs/password literals (synthetic)
    p_hist = run(['bash','-c',"git rev-list HEAD | xargs -I{} git grep -nIE '(postgres(ql)?://[^ /\"]+:[^ @\"]+@|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20,})' {} || true"], cwd=cd, label='hygiene:all_commit_blobs_secret_urls')

    log('\n=== SUMMARY_JSON ===')
    # Structured summary data gathered from explicit checks done above (manual assertions recorded by caller)
    bad=[name for name,ok in results if not ok]
    log('FAILED_EXPECTATIONS=' + repr(bad))
    log('PASSED_EXPECTATION_COUNT=' + str(sum(1 for _,ok in results if ok)) + '/' + str(len(results)))
    log('ALL_LIVE_STEPS_COMPLETED')
    sys.exit(2 if bad else 0)
finally:
    c.stop()
