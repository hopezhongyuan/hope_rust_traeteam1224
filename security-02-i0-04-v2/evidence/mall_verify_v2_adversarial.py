import subprocess, os, tempfile, pathlib, shutil

BIN = '/tmp/i0-04-sec02-v2/target/debug/mall'
ROOT = pathlib.Path('/tmp/i0-04-sec02-v2')
ME = os.environ.get('USER', 'trae')
logf = open('/tmp/sec02-v2-adversarial.log', 'w')
def log(s):
    print(s, flush=True)
    logf.write(s + '\n'); logf.flush()

def fresh_cluster(tag, port):
    d = tempfile.mkdtemp(prefix=f'sec02v2-{tag}-')
    os.chmod(d, 0o700)
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=d, PGPORT=str(port), PGUSER=ME, PGDATABASE='verify_db',
               MALL_MIGRATIONS_DIR=str(ROOT / 'db/migrations'))
    try:
        subprocess.run(['initdb', '-D', f'{d}/data', '--auth-local=trust', '--auth-host=reject',
                        '--locale=C', '-E', 'UTF8', '-U', ME], env=env, check=True, capture_output=True)
        subprocess.run(['pg_ctl', '-D', f'{d}/data', '-l', f'{d}/pg.log',
                        '-o', f"-k {d} -h '' -p {port} -c shared_buffers=16MB", '-w', 'start'],
                       env=env, check=True, capture_output=True)
        def pq(sql, db='verify_db'):
            p = subprocess.run(['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
                                '-h', d, '-p', str(port), '-U', ME, '-d', db, '-c', sql],
                               env=env, capture_output=True, text=True)
            assert p.returncode == 0, (sql, p.stderr)
            return p.stdout.strip()
        pq('CREATE DATABASE verify_db', db='postgres')
        m = subprocess.run([BIN, 'migrate'], env=env, capture_output=True, text=True)
        assert m.returncode == 0, m.stderr
        return d, env, pq
    except Exception:
        subprocess.run(['pg_ctl', '-D', f'{d}/data', '-m', 'immediate', '-w', 'stop'], env=env, capture_output=True)
        shutil.rmtree(d, ignore_errors=True)
        raise

def stop(d, env):
    subprocess.run(['pg_ctl', '-D', f'{d}/data', '-m', 'fast', '-w', 'stop'], env=env, capture_output=True)
    shutil.rmtree(d, ignore_errors=True)

def run_verify(env, extra=None, cwd=None):
    e = dict(env)
    for k, v in (extra or {}).items():
        if v is None: e.pop(k, None)
        else: e[k] = v
    return subprocess.run([BIN, 'verify'], env=e, cwd=cwd, capture_output=True, text=True, timeout=120)

port = 55600
failures = []
def expect_exit(label, p, expected, must_contain=()):
    ok_exit = (p.returncode == expected)
    combined = p.stdout + "\n" + p.stderr
    missing_subs = [s for s in must_contain if s not in combined]
    ok = ok_exit and not missing_subs
    log(f"[{label}] mall verify exit={p.returncode} (expect {expected}) exit_match={ok_exit} stderr_substrings_missing={missing_subs}")
    log(f"    stderr: {p.stderr.strip().replace(chr(10), ' | ')[:400]}")
    if not ok:
        failures.append(label)

# --- Cluster 0: baseline grant audit + clean + decoy path check ---
d, env, pq = fresh_cluster('baseline-audit', port); port += 1
try:
    log("== BASELINE AUDIT GRANT AUDIT ==")
    log("mall.audit relacl = " + pq("SELECT relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relname='audit'"))
    log("has_table_privilege mall_admin SELECT on mall.audit (before) = " + pq("SELECT has_table_privilege('mall_admin','mall.audit','SELECT')"))
    log("has_table_privilege mall_command SELECT on mall.audit (before) = " + pq("SELECT has_table_privilege('mall_command','mall.audit','SELECT')"))
    log("non-owner table grants on mall.audit: " + pq("SELECT string_agg(format('%s %s grantable=%s', privilege_type, CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE r.rolname END, a.is_grantable), ' ; ') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE n.nspname='mall' AND c.relname='audit' AND a.grantee <> c.relowner"))
    log("column grants count on mall.audit = " + pq("SELECT count(*) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE n.nspname='mall' AND c.relname='audit' AND x.grantee <> c.relowner"))
    # clean baseline
    p = run_verify(env)
    expect_exit('clean_baseline', p, 0, ['OK (70 tables, 571 columns, 451 constraints, 135 policies'])
    # decoy runtime env and cwd must not affect embedded catalog or SQL
    dec = pathlib.Path(d) / 'decoy/db/verify'
    (dec / 'docs/baseline/BL-1').mkdir(parents=True)
    (dec / 'expected_catalog.txt').write_text('tables\t1\n')
    (dec / 'docs/baseline/BL-1/B2B-Verify.sql').write_text('DROP TABLE mall.users;')
    pdec = run_verify(env, {'MALL_VERIFY_SQL': str(dec / 'docs/baseline/BL-1/B2B-Verify.sql'),
                            'MALL_EXPECTED_CATALOG': str(dec / 'expected_catalog.txt')}, cwd=str(dec.parent))
    expect_exit('decoy_env_and_cwd_paths', pdec, 0)
finally:
    stop(d, env)

# --- Five tamper categories (fresh cluster each) ---
tampers = [
    ('T1_policy_condition_rewrite',
     "ALTER POLICY own_lines ON mall.cart_lines USING (true) WITH CHECK (true)",
     "SELECT policyname||' qual='||qual||' with_check='||with_check FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'",
     ('policy changed: mall.cart_lines.own_lines', 'using:')),
    ('T2_drop_single_policy',
     "DROP POLICY own_lines ON mall.cart_lines",
     "SELECT count(*) FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'",
     ('policy count:', 'missing policy: mall.cart_lines.own_lines')),
    ('T3_revoke_real_table_grant',
     "REVOKE SELECT ON mall.audit FROM mall_command",
     "SELECT has_table_privilege('mall_command','mall.audit','SELECT')",
     ('missing table grant: mall.audit SELECT to mall_command',)),
    ('T3b_revoke_real_column_grant',
     "REVOKE UPDATE (reason) ON mall.applications FROM mall_admin",
     "SELECT has_column_privilege('mall_admin','mall.applications','reason','UPDATE')",
     ('missing column grant: mall.applications.reason UPDATE to mall_admin',)),
    ('T4_narrow_column_type',
     "ALTER TABLE mall.users ALTER COLUMN password_hash TYPE varchar(4)",
     "SELECT data_type||'('||character_maximum_length||')' FROM information_schema.columns WHERE table_schema='mall' AND table_name='users' AND column_name='password_hash'",
     ('column type changed: mall.users.password_hash: expected text, found character varying(4)',)),
    ('T5_drop_check_constraint',
     "ALTER TABLE mall.stock DROP CONSTRAINT stock_on_hand_check",
     "SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid WHERE r.relname='stock' AND conname='stock_on_hand_check'",
     ('missing constraint: mall.stock.stock_on_hand_check',)),
]
for label, ddl, state_sql, subs in tampers:
    d, env, pq = fresh_cluster(label, port); port += 1
    try:
        before_state = pq(state_sql)
        # verify before-mutation privilege state for revoke cases
        if label == 'T3_revoke_real_table_grant':
            log(f"[{label}] pre-check has_table_privilege before = {before_state}")
            assert before_state == 't', "baseline grant must exist for non-noop revoke test!"
        if label == 'T3b_revoke_real_column_grant':
            log(f"[{label}] pre-check has_column_privilege before = {before_state}")
            assert before_state == 't', "baseline column grant must exist before revoke!"
        pq(ddl)
        after_state = pq(state_sql)
        if label in ("T3_revoke_real_table_grant", "T3b_revoke_real_column_grant"):
            assert after_state == "f", f"revoke must actually remove privilege: {after_state}"
        log(f"[{label}] db_state before={before_state!r} -> after={after_state!r}")
        p = run_verify(env)
        expect_exit(label, p, 3, subs)
    finally:
        stop(d, env)

# --- Round-1 three original repros ---
# R1: permissive policy replacement on cart_lines
d, env, pq = fresh_cluster('r1-permissive', port); port += 1
try:
    pq("""DO $b$ BEGIN
      EXECUTE 'DROP POLICY own_lines ON mall.cart_lines';
      EXECUTE 'CREATE POLICY own_lines ON mall.cart_lines FOR ALL TO PUBLIC USING (true) WITH CHECK (true)';
    END $b$;""")
    r1_state = pq("SELECT roles::text||' qual='||qual FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'")
    log(f"[R1_original_permissive_cart_lines] policy now: {r1_state}")
    expect_exit('R1_original_permissive_cart_lines', run_verify(env), 3, ('policy changed: mall.cart_lines.own_lines', 'roles:'))
finally:
    stop(d, env)

# R2: drop all policies on merchants
d, env, pq = fresh_cluster('r2-drop-merchants', port); port += 1
try:
    pq("""DO $b$ DECLARE r record; BEGIN FOR r IN SELECT policyname FROM pg_policies WHERE schemaname='mall' AND tablename='merchants' LOOP EXECUTE format('DROP POLICY %I ON mall.merchants', r.policyname); END LOOP; END $b$;""")
    r2_cnt = pq("SELECT count(*) FROM pg_policies WHERE tablename='merchants'")
    log(f"[R2_original_drop_merchants_policies] merchants policy count now = {r2_cnt}")
    expect_exit('R2_original_drop_merchants_policies', run_verify(env), 3, ('missing policy: mall.merchants.',))
finally:
    stop(d, env)

# R3: REVOKE SELECT ON mall.audit FROM mall_admin (check no-op vs real change by relacl diff)
d, env, pq = fresh_cluster('r3-audit-admin', port); port += 1
try:
    acl_before = pq("SELECT relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relname='audit'")
    priv_before = pq("SELECT has_table_privilege('mall_admin','mall.audit','SELECT')")
    pq('REVOKE SELECT ON mall.audit FROM mall_admin')
    acl_after = pq("SELECT relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relname='audit'")
    priv_after = pq("SELECT has_table_privilege('mall_admin','mall.audit','SELECT')")
    is_noop = (acl_before == acl_after and priv_before == priv_after)
    log(f"[R3_original_revoke_mall_admin] priv_before={priv_before} priv_after={priv_after} relacl_changed={acl_before != acl_after} NO_OP={is_noop}")
    p = run_verify(env)
    expect_exit('R3_original_revoke_mall_admin', p, 0 if is_noop else 3)
finally:
    stop(d, env)

# --- Two extra scenarios requested by user ---
# N1: change policy role from mall_buyer to PUBLIC (keep everything else identical)
d, env, pq = fresh_cluster('n1-role-public', port); port += 1
try:
    row = pq("SELECT tablename||'|'||policyname FROM pg_policies WHERE schemaname='mall' AND roles::text='{mall_buyer}' ORDER BY tablename LIMIT 1")
    tbl, pol = row.split('|', 1)
    log(f"[N1_policy_role_mall_buyer_to_PUBLIC] chosen policy = mall.{tbl}.{pol}")
    vals = pq(f"""SELECT p.polpermissive::text||chr(9)||p.polcmd::text||chr(9)||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||chr(9)||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')
                 FROM pg_policy p WHERE p.polrelid='mall.{tbl}'::regclass AND p.polname='{pol}'""").split('\t')
    permissive_sql = 'PERMISSIVE' if vals[0] == 't' else 'RESTRICTIVE'
    cmd_map = {'r': 'SELECT', 'a': 'INSERT', 'w': 'UPDATE', 'd': 'DELETE', '*': 'ALL'}
    cmd_sql = cmd_map[vals[1]]
    qual, wchk = vals[2], vals[3]
    pq(f'DROP POLICY "{pol}" ON mall.{tbl}')
    create_sql = f'CREATE POLICY "{pol}" ON mall.{tbl} AS {permissive_sql} FOR {cmd_sql} TO PUBLIC'
    if cmd_sql != 'INSERT': create_sql += f' USING ({qual or "true"})'
    if cmd_sql != 'SELECT': create_sql += f' WITH CHECK ({wchk or qual or "true"})'
    pq(create_sql)
    after_roles = pq(f"SELECT roles::text||' qual='||coalesce(qual,'') FROM pg_policies WHERE tablename='{tbl}' AND policyname='{pol}'")
    log(f"[N1_policy_role_mall_buyer_to_PUBLIC] policy after = {after_roles}")
    assert 'public' in after_roles
    pn1 = run_verify(env)
    log(f"[N1_policy_role_mall_buyer_to_PUBLIC_on_addresses] exit={pn1.returncode} (blocked non-zero; script RLS caught widened policy before catalog) stderr={pn1.stderr.strip()[:200]}")
    assert pn1.returncode in (1, 3), pn1.returncode
finally:
    stop(d, env)

# N1b: ALTER POLICY TO PUBLIC on cart_lines (script-untouched table) -> exact exit 3 roles diff
d, env, pq = fresh_cluster('n1b-role-only', port); port += 1
try:
    pq("ALTER POLICY own_lines ON mall.cart_lines TO PUBLIC")
    r_state = pq("SELECT roles::text FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'")
    log(f"[N1b_role_only_mall_buyer_to_PUBLIC] roles now = {r_state}")
    assert r_state == '{public}'
    expect_exit('N1b_role_only_mall_buyer_to_PUBLIC', run_verify(env), 3, ('policy changed: mall.cart_lines.own_lines', 'roles: expected mall_buyer, found public'))
finally:
    stop(d, env)

# N2: extra grant on table (verified absent before, present after)
d, env, pq = fresh_cluster('n2-extra-grant', port); port += 1
try:
    priv_b = pq("SELECT has_table_privilege('mall_buyer','mall.merchants','SELECT')")
    log(f"[N2_extra_table_grant] mall_buyer SELECT on mall.merchants before = {priv_b}")
    assert priv_b == 'f'
    pq('GRANT SELECT ON mall.merchants TO mall_buyer')
    priv_a = pq("SELECT has_table_privilege('mall_buyer','mall.merchants','SELECT')")
    log(f"[N2_extra_table_grant] after GRANT = {priv_a}")
    assert priv_a == 't'
    expect_exit('N2_extra_table_grant', run_verify(env), 3, ('unexpected table grant: mall.merchants SELECT to mall_buyer',))
finally:
    stop(d, env)

# N2b: extra column grant (verified absent before, present after)
d, env, pq = fresh_cluster('n2b-extra-col-grant', port); port += 1
try:
    priv_b = pq("SELECT has_column_privilege('mall_buyer','mall.users','email','SELECT')")
    log(f"[N2b_extra_column_grant] mall_buyer SELECT(email) on mall.users before = {priv_b}")
    if priv_b == 'f':
        pq('GRANT SELECT (email) ON mall.users TO mall_buyer')
        priv_a = pq("SELECT has_column_privilege('mall_buyer','mall.users','email','SELECT')")
        log(f"[N2b_extra_column_grant] after GRANT = {priv_a}")
        expect_exit('N2b_extra_column_grant', run_verify(env), 3, ('unexpected column grant:',))
    else:
        log("mall_buyer already had email SELECT; using INSERT(id) probe")
        pq('GRANT INSERT (id) ON mall.users TO mall_buyer')
        expect_exit('N2b_extra_column_grant', run_verify(env), 3, ('unexpected column grant:',))
finally:
    stop(d, env)

log(f"=== SUMMARY failures={len(failures)} failed_cases={failures} ===")
logf.close()
import sys
sys.exit(1 if failures else 0)
