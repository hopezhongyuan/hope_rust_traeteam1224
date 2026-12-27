#!/usr/bin/env python3
# Security-02 独立复现脚本：mall verify 隔离测试库行为、回滚残留、注入防护与策略/授权漏报。
# 前置：PATH 中已有 PostgreSQL 17 initdb/pg_ctl/psql（H27 环境先 source /tmp/hope-h27/env.sh）。
# 用法：python3 mall_verify_repro.py /path/to/mall-binary /path/to/repo-root
import os, pathlib, shutil, subprocess, sys, tempfile

BIN = sys.argv[1]
ROOT = pathlib.Path(sys.argv[2])
ME = os.environ.get('USER', 'trae')
results = []

def record(name, exit_code, detail):
    line = f"[{name}] exit={exit_code} | {detail}"
    print(line, flush=True)
    results.append((name, exit_code))

def start_cluster(tag, port):
    d = tempfile.mkdtemp(prefix=f'sec02-pg-{tag}-')
    os.chmod(d, 0o700)
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=d, PGPORT=str(port), PGUSER=ME, PGDATABASE='verify_db',
               MALL_MIGRATIONS_DIR=str(ROOT / 'db/migrations'))
    subprocess.run(['initdb', '-D', f'{d}/data', '--auth-local=trust', '--auth-host=reject',
                    '--locale=C', '-E', 'UTF8', '-U', ME], env=env, check=True, capture_output=True)
    subprocess.run(['pg_ctl', '-D', f'{d}/data', '-l', f'{d}/pg.log',
                    '-o', f"-k {d} -h '' -p {port} -c shared_buffers=16MB", '-w', 'start'],
                   env=env, check=True, capture_output=True)
    def pq(sql, db='verify_db', ok=True):
        p = subprocess.run(['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
                            '-h', d, '-p', str(port), '-U', ME, '-d', db, '-c', sql],
                           env=env, capture_output=True, text=True)
        if ok:
            assert p.returncode == 0, p.stderr
        return p
    pq('CREATE DATABASE verify_db', db='postgres')
    m = subprocess.run([BIN, 'migrate'], env=env, capture_output=True, text=True)
    assert m.returncode == 0, m.stderr
    return d, env, pq

def stop_cluster(d, env):
    subprocess.run(['pg_ctl', '-D', f'{d}/data', '-m', 'fast', '-w', 'stop'], env=env, capture_output=True)
    shutil.rmtree(d, ignore_errors=True)

def nonzero_tables(pq):
    tables = pq("SELECT tablename FROM pg_tables WHERE schemaname='mall'").stdout.splitlines()
    out = []
    for t in tables:
        c = pq(f'SELECT count(*) FROM mall."{t}"').stdout.strip()
        if c != '0':
            out.append((t, c))
    return len(tables), out

def verify(env, extra_env=None, cwd=None):
    e = dict(env)
    for k, v in (extra_env or {}).items():
        if v is None: e.pop(k, None)
        else: e[k] = v
    return subprocess.run([BIN, 'verify'], env=e, cwd=cwd, capture_output=True, text=True, timeout=120)

port = 55550
# 1. 正常库 + 外部诱饵脚本/清单不可控 + 全表零残留
d, env, pq = start_cluster('clean', port); port += 1
try:
    decoy = pathlib.Path(d) / 'decoy/docs/baseline/BL-1'
    decoy.mkdir(parents=True)
    (decoy / 'B2B-Verify.sql').write_text('DROP TABLE mall.users;')
    decoy_cat = pathlib.Path(d) / 'decoy-catalog.txt'
    decoy_cat.write_text('tables 1\n')
    p = verify(env, {'MALL_VERIFY_SQL': str(decoy / 'B2B-Verify.sql'),
                     'MALL_EXPECTED_CATALOG': str(decoy_cat)}, cwd=str(decoy.parents[2]))
    ntab, nz = nonzero_tables(pq)
    idle = pq("SELECT count(*) FROM pg_stat_activity WHERE state='idle in transaction' AND application_name='mall-verify'").stdout.strip()
    record('clean_and_decoy_paths', p.returncode, f"nonzero_tables={nz} idle_in_tx={idle} users_exists={pq('SELECT count(*) FROM mall.users').stdout.strip() == '0'}")
    for k, v in [('tcp_host', '127.0.0.1'), ('rel_host', 'relative/dir'), ('missing_host', None)]:
        p2 = verify(env, {'PGHOST': v})
        record(f'host_check_{k}', p2.returncode, p2.stderr.strip()[:120])
    for k, v in [('pgdatabase_sql_inj', {'PGDATABASE': 'verify_db"; DROP TABLE mall.users; --'}),
                 ('pguser_sql_inj', {'PGUSER': "x' OR '1'='1"}),
                 ('pgport_bad', {'PGPORT': '55479; DROP TABLE'})]:
        p3 = verify(env, v)
        record(f'input_injection_{k}', p3.returncode, f"users_count={pq('SELECT count(*) FROM mall.users').stdout.strip()}")
finally:
    stop_cluster(d, env)

# 2. 脚本中途失败 -> exit 1 且全部 70 表回滚无残留
d, env, pq = start_cluster('midfail', port); port += 1
try:
    pq('REVOKE INSERT ON mall.inbox FROM mall_callback')
    p = verify(env)
    ntab, nz = nonzero_tables(pq)
    idle = pq("SELECT count(*) FROM pg_stat_activity WHERE state='idle in transaction'").stdout.strip()
    record('mid_script_failure_rollback', p.returncode, f"nonzero_tables={nz} idle_in_tx={idle} stderr={p.stderr.strip()[:110]}")
finally:
    stop_cluster(d, env)

# 3. 应 exit 3 的目录/RLS/角色差异
for name, sql in [
    ('rename_column', 'ALTER TABLE mall.applications RENAME COLUMN business_profile TO business_profile_broken'),
    ('no_force_rls', 'ALTER TABLE mall.users NO FORCE ROW LEVEL SECURITY'),
    ('disable_rls', 'ALTER TABLE mall.users DISABLE ROW LEVEL SECURITY'),
    ('role_login', 'ALTER ROLE mall_jobs LOGIN'),
    ('extra_mall_role', 'CREATE ROLE mall_extra_role NOLOGIN'),
]:
    d, env, pq = start_cluster(name, port); port += 1
    try:
        pq(sql)
        p = verify(env)
        record(f'expected_mismatch_{name}', p.returncode, p.stderr.splitlines()[0] if p.stderr else '')
    finally:
        stop_cluster(d, env)

# 4. 漏报复现：冻结契约要求比对的策略与列授权缺失/放宽仍返回 0（预期修复后应为 3）
leaks = [
    ('permissive_policy_cart_lines',
     """
     DO $b$ BEGIN
       EXECUTE 'DROP POLICY own_lines ON mall.cart_lines';
       EXECUTE 'CREATE POLICY own_lines ON mall.cart_lines FOR ALL TO PUBLIC USING (true) WITH CHECK (true)';
     END $b$;
     """,
     "SELECT policyname||' roles='||roles::text||' qual='||qual FROM pg_policies WHERE tablename='cart_lines' AND policyname='own_lines'"),
    ('drop_all_policies_merchants',
     "DO $b$ DECLARE r record; BEGIN FOR r IN SELECT policyname FROM pg_policies WHERE schemaname='mall' AND tablename='merchants' LOOP EXECUTE format('DROP POLICY %I ON mall.merchants', r.policyname); END LOOP; END $b$;",
     "SELECT count(*) FROM pg_policies WHERE tablename='merchants'"),
    ('revoke_select_audit_from_admin',
     'REVOKE SELECT ON mall.audit FROM mall_admin',
     "SELECT has_table_privilege('mall_admin', 'mall.audit', 'SELECT')"),
    ('type_drift_password_hash_varchar4',
     'ALTER TABLE mall.users ALTER COLUMN password_hash TYPE varchar(4)',
     "SELECT data_type||'('||character_maximum_length||')' FROM information_schema.columns WHERE table_schema='mall' AND table_name='users' AND column_name='password_hash'"),
    ('drop_check_stock_on_hand',
     'ALTER TABLE mall.stock DROP CONSTRAINT stock_on_hand_check',
     "SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid WHERE r.relname='stock' AND conname='stock_on_hand_check'"),
]
for name, ddl, check_sql in leaks:
    d, env, pq = start_cluster(name, port); port += 1
    try:
        pq(ddl)
        state = pq(check_sql).stdout.strip()
        p = verify(env)
        record(f'FALSE_PASS_PROBE_{name}', p.returncode, f"db_state_after_drift=[{state}] last_stdout={p.stdout.splitlines()[-1] if p.stdout else ''}")
    finally:
        stop_cluster(d, env)

print("DONE", flush=True)
