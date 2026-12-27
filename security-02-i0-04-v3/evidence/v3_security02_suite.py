#!/usr/bin/env python3
# Security-02 独立 v3 复验脚本（只读候选源码；仅操作自建私有临时 PG17 集群与合成数据）。
# 用法：source /tmp/hope-h27/env.sh && python3 v3_security02_suite.py <mall二进制> <候选仓库根> <日志输出路径>
import ast
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

BIN = sys.argv[1]
ROOT = pathlib.Path(sys.argv[2])
LOG_PATH = pathlib.Path(sys.argv[3])
SCRIPT = ROOT / 'db/verify/regenerate_expected_catalog.py'
COMMITTED = ROOT / 'db/verify/expected_catalog.txt'
ME = os.environ.get('USER', 'trae')
log_f = open(LOG_PATH, 'w')
failures = []

def log(s):
    print(s, flush=True)
    log_f.write(s + '\n')
    log_f.flush()

def fresh_cluster(tag, port):
    d = tempfile.mkdtemp(prefix=f'sec02v3-{tag}-')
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

def verify(env, extra_env=None, cwd=None):
    e = dict(env)
    for k, v in (extra_env or {}).items():
        if v is None:
            e.pop(k, None)
        else:
            e[k] = v
    return subprocess.run([BIN, 'verify'], env=e, cwd=cwd, capture_output=True, text=True, timeout=120)

def check_case(label, p, expected_exit, must_subs=()):
    combined = p.stdout + '\n' + p.stderr
    miss = [s for s in must_subs if s not in combined]
    ok = p.returncode == expected_exit and not miss
    log(f"[{label}] exit={p.returncode} expected={expected_exit} PASS={ok} missing_subs={miss}")
    if p.returncode != 0:
        log(f"    stderr: {p.stderr.strip().replace(chr(10), ' | ')[:460]}")
    else:
        log(f"    stdout_last: {p.stdout.strip().splitlines()[-1] if p.stdout.strip() else ''}")
    if not ok:
        failures.append(label)

# ================= Part A: regenerate_expected_catalog.py 安全性 =================
src = SCRIPT.read_text(encoding='utf-8')
tree = ast.parse(src)
imports = []
open_writes = []
subproc_calls = []
query_sqls = []
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        imports.extend(a.name.split('.')[0] for a in node.names)
    elif isinstance(node, ast.ImportFrom) and node.module:
        imports.append(node.module.split('.')[0])
    elif isinstance(node, ast.Call):
        fn = node.func
        name = fn.id if isinstance(fn, ast.Name) else (fn.attr if isinstance(fn, ast.Attribute) else '')
        if name == 'open':
            if len(node.args) >= 2 or node.keywords:
                open_writes.append('open with mode')
        if name in ('write_text', 'write_bytes'):
            open_writes.append(name)
        if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name) and fn.value.id == 'subprocess':
            shell_true = any(k.arg == 'shell' and isinstance(k.value, ast.Constant) and k.value.value for k in node.keywords)
            subproc_calls.append((fn.attr, shell_true))
for node in ast.walk(tree):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'query':
        # collect string constants inside first argument
        parts = sorted([v for v in ast.walk(node.args[0]) if isinstance(v, ast.Constant) and isinstance(v.value, str)], key=lambda v: (v.lineno, v.col_offset))
        s = ''.join(v.value for v in parts)
        query_sqls.append(s.strip()[:40])
all_select = all(s.startswith('SELECT ') for s in query_sqls)
log(f"[regen_script_ast] imports={sorted(set(imports))} subprocess_calls={subproc_calls} file_writes={open_writes} all_query_calls_SELECT={all_select} query_count={len(query_sqls)}")
assert set(imports) <= {'csv', 'io', 'os', 'subprocess', 'sys', '__future__'}
assert subproc_calls == [('run', False)] and not open_writes and all_select and len(query_sqls) == 17, query_sqls

d, env, pq = fresh_cluster('regen-live', 55700)
try:
    committed_bytes = COMMITTED.read_bytes()
    regen_env = dict(env, PGOPTIONS='-c default_transaction_read_only=on')
    before_rows = sum(int(pq(f'SELECT count(*) FROM mall."{t}"')) for t in pq("SELECT tablename FROM pg_tables WHERE schemaname='mall'").splitlines())
    before_acl_sum = pq("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall'")
    p = subprocess.run(['python3', str(SCRIPT)], env=regen_env, cwd='/tmp', capture_output=True, timeout=60)
    out_path = pathlib.Path('/tmp/sec02-v3-regen-output.txt')
    out_path.write_bytes(p.stdout)
    diff = subprocess.run(['cmp', str(out_path), str(COMMITTED)])
    after_rows = sum(int(pq(f'SELECT count(*) FROM mall."{t}"')) for t in pq("SELECT tablename FROM pg_tables WHERE schemaname='mall'").splitlines())
    log(f"[regen_script_live_readonly] exit={p.returncode} byte_identical_to_committed={diff.returncode == 0} stdout_bytes={len(p.stdout)} db_row_total_before={before_rows} after={after_rows} mall_relations={before_acl_sum}")
    assert p.returncode == 0 and diff.returncode == 0 and before_rows == after_rows == 0
finally:
    stop(d, env)

# ================= Part B: mall verify 篡改与污染测试 =================
port = 55710

# B0 clean + decoy runtime override + post-verify residual check
d, env, pq = fresh_cluster('clean-decoy', port); port += 1
try:
    dec = pathlib.Path(d) / 'decoy/db/verify'
    dec.mkdir(parents=True)
    (dec.parent / 'docs/baseline/BL-1').mkdir(parents=True)
    (dec / 'expected_catalog.txt').write_text('tables\t1\n')
    (dec.parent / 'docs/baseline/BL-1/B2B-Verify.sql').write_text('DROP TABLE mall.users;')
    p = verify(env, {'MALL_EXPECTED_CATALOG': str(dec / 'expected_catalog.txt'),
                     'MALL_VERIFY_SQL': str(dec.parent / 'docs/baseline/BL-1/B2B-Verify.sql')}, cwd=str(dec.parent))
    nz = []
    for t in pq("SELECT tablename FROM pg_tables WHERE schemaname='mall'").splitlines():
        c = pq(f'SELECT count(*) FROM mall."{t}"')
        if c != '0': nz.append((t, c))
    check_case('B00_clean_and_decoy_override_residue_zero', p, 0)
    log(f"    post_verify_nonzero_tables={nz}")
    assert not nz
finally:
    stop(d, env)

# Each entry: (label, mutate(pq)->state_str, expected_exit, must_subs)
cases = [
    ('B01_R1_policy_condition_rewrite',
     lambda pq: (pq("ALTER POLICY own_lines ON mall.cart_lines USING (true) WITH CHECK (true)"),
                 pq("SELECT qual||' / '||with_check FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'"))[1],
     3, ('policy changed: mall.cart_lines.own_lines',)),
    ('B02_R2_drop_all_merchants_policies',
     lambda pq: (pq("DO $b$ DECLARE r record; BEGIN FOR r IN SELECT policyname FROM pg_policies WHERE schemaname='mall' AND tablename='merchants' LOOP EXECUTE format('DROP POLICY %I ON mall.merchants', r.policyname); END LOOP; END $b$;"),
                 pq("SELECT count(*) FROM pg_policies WHERE schemaname='mall' AND tablename='merchants'"))[1],
     3, ('missing policy: mall.merchants.',)),
    ('B03_revoke_real_table_grant',
     lambda pq: (pq("REVOKE SELECT ON mall.audit FROM mall_command"),
                 pq("SELECT has_table_privilege('mall_command','mall.audit','SELECT')"))[1],
     3, ('missing table grant: mall.audit SELECT to mall_command',)),
    ('B04_revoke_real_column_grant',
     lambda pq: (pq("REVOKE UPDATE (reason) ON mall.applications FROM mall_admin"),
                 pq("SELECT has_column_privilege('mall_admin','mall.applications','reason','UPDATE')"))[1],
     3, ('missing column grant: mall.applications.reason UPDATE to mall_admin',)),
    ('B05_owner_change_alter_table_owner',
     lambda pq: (pq(f"ALTER TABLE mall.audit OWNER TO mall_jobs"),
                 pq("SELECT tableowner FROM pg_tables WHERE schemaname='mall' AND tablename='audit'"))[1],
     3, ('table owner changed: mall.audit',)),
    ('B06_revoke_owner_acl_select',
     lambda pq: (pq(f"REVOKE SELECT ON mall.audit FROM {ME}"),
                 pq("SELECT string_agg(x.privilege_type, ',' ORDER BY x.privilege_type) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) x WHERE n.nspname='mall' AND c.relname='audit' AND x.grantee=c.relowner"))[1],
     3, ('mall.audit',)),
    ('B07_grant_with_grant_option_extra_acl',
     lambda pq: (pq("GRANT SELECT ON mall.merchants TO mall_buyer WITH GRANT OPTION"),
                 pq("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) x JOIN pg_roles r ON r.oid=x.grantee WHERE n.nspname='mall' AND c.relname='merchants' AND r.rolname='mall_buyer' AND x.privilege_type='SELECT' AND x.is_grantable"))[1],
     3, ('table grant',)),
    ('B07b_owner_grant_option_change',
     lambda pq: (pq(f"REVOKE GRANT OPTION FOR SELECT ON mall.audit FROM {ME}"),
                 pq("SELECT string_agg(x.privilege_type || ':' || x.is_grantable, ',' ORDER BY x.privilege_type) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) x WHERE n.nspname='mall' AND c.relname='audit' AND x.grantee=c.relowner"))[1],
     None, ()),  # expect computed dynamically if state changes
    ('B08_role_membership_grant_mall_admin_to_mall_buyer',
     lambda pq: (pq("GRANT mall_admin TO mall_buyer"),
                 pq("SELECT count(*) FROM pg_auth_members am JOIN pg_roles g ON g.oid=am.roleid JOIN pg_roles m ON m.oid=am.member WHERE g.rolname='mall_admin' AND m.rolname='mall_buyer'"))[1],
     3, ('membership',)),
    ('B09_drop_index_nonconstraint',
     lambda pq: (pq("DROP INDEX mall.audit_time"),
                 pq("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relname='audit_time'"))[1],
     3, ('missing index: mall.audit.audit_time',)),
    ('B10_function_rename',
     lambda pq: (pq("ALTER FUNCTION mall.actor(text) RENAME TO actor_sec02_renamed"),
                 pq("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mall' AND p.proname='actor_sec02_renamed'"))[1],
     3, ('function',)),
    ('B11_alter_default_privileges_schema_mall',
     lambda pq: (pq("ALTER DEFAULT PRIVILEGES IN SCHEMA mall GRANT SELECT ON TABLES TO mall_buyer"),
                 pq("SELECT count(*) FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname='mall'"))[1],
     3, ('default ACL',)),
    ('B11b_alter_default_privileges_global_null_ns',
     lambda pq: (pq("ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO mall_buyer"),
                 pq("SELECT count(*) FROM pg_default_acl WHERE defaclnamespace IS NULL"))[1],
     3, ('default ACL',)),
    ('B12_role_noinherit',
     lambda pq: (pq("ALTER ROLE mall_buyer NOINHERIT"),
                 pq("SELECT rolinherit FROM pg_roles WHERE rolname='mall_buyer'"))[1],
     3, ('role mall_buyer attributes changed: inherit: expected true, found false',)),
]

for label, mut, exp_exit, subs in cases:
    d, env, pq = fresh_cluster(label[:20], port); port += 1
    try:
        # pre-mutation snapshot for specific checks
        pre = pq("SELECT relacl::text FROM pg_class WHERE oid='mall.audit'::regclass") if label in ('B06_revoke_owner_acl_select', 'B07b_owner_grant_option_change') else None
        state = mut(pq)
        log(f"[{label}_state] after_mutation={state!r}" + (f" relacl_changed={pre != pq('SELECT relacl::text FROM pg_class WHERE oid=\'mall.audit\'::regclass')}" if False else ''))
        if label in ('B06_revoke_owner_acl_select', 'B07b_owner_grant_option_change'):
            post_acl = pq("SELECT relacl::text FROM pg_class WHERE oid='mall.audit'::regclass")
            changed = (pre != post_acl)
            log(f"[{label}] relacl_before={pre} relacl_after={post_acl} acl_changed={changed}")
            if label == 'B07b_owner_grant_option_change':
                exp_exit = 3 if changed else 0
        # validate non-noop expectations
        if label == 'B03_revoke_real_table_grant' or label == 'B04_revoke_real_column_grant':
            assert state == 'f', f"expected privilege removed, got {state}"
        if label in ('B05_owner_change_alter_table_owner',):
            assert state == 'mall_jobs'
        if label == 'B07_grant_with_grant_option_extra_acl':
            assert state == '1'
        p = verify(env)
        check_case(label, p, exp_exit, subs)
    finally:
        stop(d, env)

# search_path pollution tests (must exit 0 with no false diffs)
d, env, pq = fresh_cluster('searchpath-pollute', port); port += 1
try:
    pq(f"ALTER DATABASE verify_db SET search_path = mall, public")
    pq(f"ALTER ROLE {ME} SET search_path = mall, public")
    p = verify(env, {'PGOPTIONS': '-c search_path=public,mall'})
    check_case('B13_search_path_pollution_db_role_pgoptions', p, 0)
    pq(f"ALTER DATABASE verify_db SET search_path = public, mall")
    pq(f"ALTER ROLE {ME} SET search_path = public, mall")
    p2 = verify(env, {'PGOPTIONS': '-c search_path=public,mall'})
    check_case('B14_search_path_public_first_pollution', p2, 0)
finally:
    stop(d, env)

log(f"=== V3_SUITE_SUMMARY failures={len(failures)} failed={failures} ===")
log_f.close()
sys.exit(1 if failures else 0)
