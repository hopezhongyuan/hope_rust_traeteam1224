import os, subprocess, time, json, shutil, threading
from pathlib import Path

BIN = '/tmp/i0-02-review/target/debug/mall'
REPO_MIG = '/tmp/i0-02-review/db/migrations'
WORK = Path('/tmp/dba02-work')
EV = WORK / 'evidence'
ENV_BASE = dict(os.environ)
ENV_BASE['PGPASSFILE'] = '/tmp/dba02-work/no-passfile'
for k in ['PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGOPTIONS']:
    ENV_BASE.pop(k, None)

clusters = []
results = []

def record(name, data):
    results.append({'case': name, 'data': data})
    print(f'[{name}] {json.dumps(data, ensure_ascii=False)[:600]}', flush=True)

def run(cmd, env=None, timeout=60):
    t0 = time.monotonic()
    p = subprocess.run(cmd, env=env or ENV_BASE, capture_output=True, text=True, timeout=timeout)
    dt = time.monotonic() - t0
    return {'rc': p.returncode, 'elapsed_s': round(dt, 3), 'stdout': p.stdout, 'stderr': p.stderr}

class Cluster:
    def __init__(self, label, port):
        self.label = label
        self.port = port
        self.dir = WORK / f'cluster_{label}'
        self.sock = WORK / f'sock_{label}'
        for d in (self.dir, self.sock):
            if d.exists():
                shutil.rmtree(d)
            d.mkdir(mode=0o700)
        subprocess.run(['initdb', '-D', str(self.dir / 'data'), '--auth-local=trust', '--auth-host=reject', '--locale=C', '-E', 'UTF8', '-U', 'trae'], env=ENV_BASE, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['pg_ctl', '-D', str(self.dir / 'data'), '-l', str(self.dir / 'pg.log'), '-o', f"-k {self.sock} -h '' -p {port} -c listen_addresses='' -c shared_buffers=32MB -c max_connections=40", '-w', 'start'], env=ENV_BASE, check=True, stdout=subprocess.DEVNULL)
        clusters.append(self)

    def psql(self, db, sql, on_error_stop=True):
        args = ['psql', '-X', '-q', '-A', '-t', '-h', str(self.sock), '-p', str(self.port), '-U', 'trae', '-d', db]
        if on_error_stop:
            args += ['-v', 'ON_ERROR_STOP=1']
        args += ['-c', sql]
        return run(args)

    def create_db(self, name):
        r = self.psql('postgres', f'CREATE DATABASE {name}')
        assert r['rc'] == 0, r['stderr']
        return name

    def stop(self):
        subprocess.run(['pg_ctl', '-D', str(self.dir / 'data'), '-m', 'fast', '-w', 'stop'], env=ENV_BASE, stdout=subprocess.DEVNULL)

def mall_env(cluster, db, mdir, extra=None):
    e = dict(ENV_BASE)
    e.update({'PGHOST': str(cluster.sock), 'PGPORT': str(cluster.port), 'PGUSER': 'trae', 'PGDATABASE': db, 'MALL_MIGRATIONS_DIR': str(mdir)})
    if extra:
        e.update(extra)
    return e

def mrun(cluster, db, mdir, args=('migrate',), extra=None, timeout=60):
    return run([BIN, *args], env=mall_env(cluster, db, mdir, extra), timeout=timeout)

def mkdir_mig(name, files):
    d = WORK / f'migs_{name}'
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(mode=0o700)
    for fname, content in files.items():
        (d / fname).write_text(content)
    return d

t_start = subprocess.check_output(['date', '-u', '+%Y-%m-%dT%H:%M:%SZ'], text=True).strip()

# --- M1: real migrations baseline ---
m1 = Cluster('m1', 55721)
db1 = m1.create_db('db_mig')
r_st0 = mrun(m1, db1, REPO_MIG, ('migrate', '--status'))
r_dr0 = mrun(m1, db1, REPO_MIG, ('migrate', '--dry-run'))
after_ro = m1.psql(db1, "SELECT (SELECT count(*) FROM pg_namespace WHERE nspname IN ('mall','mall_meta')) || '|' || (SELECT to_regclass('mall_meta.schema_migrations') IS NULL);")['stdout'].strip()
r_a1 = mrun(m1, db1, REPO_MIG, ('migrate',))
ver_struct = m1.psql(db1, "SELECT json_agg(json_build_array(column_name, data_type, is_nullable, column_default)) FROM information_schema.columns WHERE table_schema='mall_meta' AND table_name='schema_migrations';")['stdout'].strip()
ver_constraints = m1.psql(db1, "SELECT string_agg(conname||':'||pg_get_constraintdef(oid), '; ') FROM pg_constraint WHERE conrelid='mall_meta.schema_migrations'::regclass;")['stdout'].strip()
ver_acl = m1.psql(db1, "SELECT nspname||'|owner='||pg_get_userbyid(nspowner)||'|acl='||COALESCE(nspacl::text,'NULL') FROM pg_namespace WHERE nspname='mall_meta';")['stdout'].strip()
ver_row = m1.psql(db1, "SELECT json_agg(row_to_json(t)) FROM (SELECT version, checksum, applied_by, duration_ms, (applied_at IS NOT NULL) AS has_ts FROM mall_meta.schema_migrations) t;")['stdout'].strip()
counts = m1.psql(db1, "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='mall')||'|'||(SELECT count(*) FROM information_schema.columns WHERE table_schema='mall')||'|'||(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r' AND c.relrowsecurity AND c.relforsrowsecurity)").copy()
# fix typo below with proper query
counts = m1.psql(db1, "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='mall')||'|'||(SELECT count(*) FROM information_schema.columns WHERE table_schema='mall')||'|'||(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)||'|'||(SELECT count(*) FROM pg_roles WHERE rolname LIKE 'mall\\_%' AND NOT rolcanlogin);")['stdout'].strip()
dump1 = run(['pg_dump', '-h', str(m1.sock), '-p', str(m1.port), '-U', 'trae', '-d', db1, '--schema-only'])
row_before2 = m1.psql(db1, "SELECT version||'|'||checksum||'|'||applied_at||'|'||duration_ms FROM mall_meta.schema_migrations;")['stdout']
r_a2 = mrun(m1, db1, REPO_MIG, ('migrate',))
dump2 = run(['pg_dump', '-h', str(m1.sock), '-p', str(m1.port), '-U', 'trae', '-d', db1, '--schema-only'])
row_after2 = m1.psql(db1, "SELECT version||'|'||checksum||'|'||applied_at||'|'||duration_ms FROM mall_meta.schema_migrations;")['stdout']
record('M1_real_baseline', {
    'status_initial': {'rc': r_st0['rc'], 'out': r_st0['stdout'].strip()},
    'dry_run_initial': {'rc': r_dr0['rc'], 'out': r_dr0['stdout'].strip()},
    'after_readonly_schemas_present_and_ver_table_missing': after_ro,
    'apply1': {'rc': r_a1['rc'], 'out': r_a1['stdout'].strip(), 'err': r_a1['stderr'].strip()},
    'version_struct': ver_struct,
    'version_constraints': ver_constraints,
    'version_acl': ver_acl,
    'version_row': ver_row,
    'mall_70_571_rls_7roles': counts,
    'apply2_idempotent': {'rc': r_a2['rc'], 'out': r_a2['stdout'].strip(), 'dump_identical': dump1['stdout'] == dump2['stdout'], 'version_row_identical': row_before2 == row_after2},
})

# --- M_half: real 0001 fails midway (pre-existing role) -> zero half-applied mall objects ---
mh = Cluster('half', 55722)
dbh = mh.create_db('db_half')
mh.psql('postgres', 'CREATE ROLE mall_buyer NOLOGIN;')
rh = mrun(mh, dbh, REPO_MIG, ('migrate',))
after_h = mh.psql(dbh, "SELECT (SELECT count(*) FROM pg_namespace WHERE nspname='mall')||'|'||(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mall')||'|'||(SELECT count(*) FROM mall_meta.schema_migrations)||'|'||(SELECT count(*) FROM pg_roles WHERE rolname='mall_supplier');")['stdout'].strip()
record('M_half_mid_fail_no_partial', {'rc': rh['rc'], 'err': rh['stderr'].strip(), 'mall_schemas|mall_objs|ver_rows|other_roles': after_h})

# --- M_srv: serve does not auto-migrate (fresh DB, start serve 2s) ---
ms = Cluster('srv', 55723)
dbs = ms.create_db('db_srv')
senv = mall_env(ms, dbs, REPO_MIG, {
    'MALL_BIND_ADDR': '127.0.0.1:58099', 'MALL_BUYER_HOST': 'buyer.localhost', 'MALL_SUPPLIER_HOST': 'supplier.localhost', 'MALL_ADMIN_HOST': 'admin.localhost',
})
proc = subprocess.Popen([BIN, 'serve'], env=senv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
time.sleep(2)
rc_serve = proc.poll()
proc.terminate()
out_s, err_s = proc.communicate(timeout=10)
srv_schema_cnt = ms.psql(dbs, "SELECT count(*) FROM pg_namespace WHERE nspname IN ('mall','mall_meta');")['stdout'].strip()
record('serve_no_automigrate', {'serve_still_running_at_2s': rc_serve is None, 'mall_and_mall_meta_schema_count': srv_schema_cnt})

# --- Custom scenarios cluster MF (no cluster roles created) ---
mf = Cluster('mf', 55724)

# (a) failure stop & resume
d_fail = mkdir_mig('fail', {
    '0001_ok.sql': 'CREATE TABLE t1(id int);\nINSERT INTO t1 VALUES (1);\n',
    '0002_bad.sql': 'CREATE TABLE t2(id int);\nINSERT INTO t2 VALUES (99);\nSELECT 1/0;\n',
    '0003_after.sql': 'CREATE TABLE t3(id int);\n',
})
dbf = mf.create_db('db_fail')
rf1 = mrun(mf, dbf, d_fail)
state_fail = mf.psql(dbf, "SELECT (SELECT count(*) FROM mall_meta.schema_migrations)||'|'||(SELECT version FROM mall_meta.schema_migrations)||'|'||(SELECT to_regclass('public.t1') IS NOT NULL)||'|'||(SELECT to_regclass('public.t2') IS NULL)||'|'||(SELECT to_regclass('public.t3') IS NULL)||'|'||(SELECT count(*) FROM t1);")['stdout'].strip()
(d_fail / '0002_bad.sql').write_text('CREATE TABLE t2(id int);\nINSERT INTO t2 VALUES (99);\n')
rf2 = mrun(mf, dbf, d_fail)
state_resumed = mf.psql(dbf, "SELECT (SELECT count(*) FROM mall_meta.schema_migrations)||'|'||(SELECT string_agg(version,',' ORDER BY version) FROM mall_meta.schema_migrations)||'|'||(SELECT count(*) FROM t1);")['stdout'].strip()
record('fail_stop_and_no_partial_and_resume', {
    'first_rc': rf1['rc'], 'first_err': rf1['stderr'].strip(), 'state_after_fail': state_fail,
    'rerun_after_fix_rc': rf2['rc'], 'state_after_resume': state_resumed,
})

# (b) transaction statements rejected
for tag, sql in [('begin_commit', 'BEGIN;\nCREATE TABLE tbc(id int);\nCOMMIT;\n'), ('commit_only', 'COMMIT;\n'), ('rollback_only', 'ROLLBACK;\n'), ('start_tx', 'START TRANSACTION;\nCREATE TABLE tst(id int);\n')]:
    d_tx = mkdir_mig(f'tx_{tag}', {'0001_t.sql': sql})
    dbtx = mf.create_db(f'db_tx_{tag}')
    rtx = mrun(mf, dbtx, d_tx)
    clean = mf.psql(dbtx, "SELECT (to_regclass('mall_meta.schema_migrations') IS NULL) AND (NOT EXISTS (SELECT 1 FROM pg_tables WHERE tablename IN ('tbc','tst')));")['stdout'].strip()
    record(f'tx_rejected_{tag}', {'rc': rtx['rc'], 'err': rtx['stderr'].strip(), 'zero_residue': clean})

# (c) numbering: gap / duplicate / not starting at 0001 / bad filename
for tag, files, expect in [
    ('gap', {'0001_a.sql': 'SELECT 1;\n', '0003_c.sql': 'SELECT 1;\n'}, 'gap'),
    ('dup', {'0001_a.sql': 'SELECT 1;\n', '0001_b.sql': 'SELECT 1;\n'}, 'duplicate'),
    ('start2', {'0002_a.sql': 'SELECT 1;\n'}, 'expected 0001'),
    ('badname', {'001_a.sql': 'SELECT 1;\n'}, '4-digit'),
    ('advisory_fn', {'0001_a.sql': 'SELECT pg_advisory_unlock_all();\n'}, 'advisory lock'),
]:
    d_n = mkdir_mig(f'num_{tag}', files)
    dbn = mf.create_db(f'db_num_{tag}')
    rn = mrun(mf, dbn, d_n)
    no_ver_tbl = mf.psql(dbn, "SELECT to_regclass('mall_meta.schema_migrations') IS NULL;")['stdout'].strip()
    record(f'numbering_or_static_{tag}', {'rc': rn['rc'], 'err': rn['stderr'].strip(), 'expect_substr': expect, 'version_table_absent': no_ver_tbl})

# (d) checksum tamper, applied file deleted (non-append), reordered DB row
d_t = mkdir_mig('tamper', {'0001_a.sql': 'CREATE TABLE t_ta(id int);\n', '0002_b.sql': 'CREATE TABLE t_tb(id int);\n'})
dbt = mf.create_db('db_tamper')
rt0 = mrun(mf, dbt, d_t)
with open(d_t / '0001_a.sql', 'a') as f:
    f.write('-- tampered\n')
rt1 = mrun(mf, dbt, d_t)
# restore 0001 exact content, delete 0002 -> non-append check
(d_t / '0001_a.sql').write_text('CREATE TABLE t_ta(id int);\n')
os.remove(d_t / '0002_b.sql')
rt2 = mrun(mf, dbt, d_t)
# unknown future applied row in version table
mf.psql(dbt, "INSERT INTO mall_meta.schema_migrations(version,checksum,applied_by,duration_ms) VALUES ('0003_ghost','deadbeef','trae',1);")
(d_t / '0002_b.sql').write_text('CREATE TABLE t_tb(id int);\n')
rt3 = mrun(mf, dbt, d_t)
record('checksum_tamper_nonappend_reorder', {
    'apply_ok_rc': rt0['rc'],
    'tamper_rc': rt1['rc'], 'tamper_err': rt1['stderr'].strip(),
    'deleted_applied_file_rc': rt2['rc'], 'deleted_applied_file_err': rt2['stderr'].strip(),
    'extra_db_version_rc': rt3['rc'], 'extra_db_version_err': rt3['stderr'].strip(),
})

# (e) unregistered non-empty mall schema rejected; non-socket PGHOST rejected; symlink rejected
dbu = mf.create_db('db_unreg')
mf.psql(dbu, 'CREATE SCHEMA mall; CREATE TABLE mall.preexist(id int);')
ru = mrun(mf, dbu, REPO_MIG)
unreg_intact = mf.psql(dbu, "SELECT to_regclass('mall.preexist') IS NOT NULL AND (SELECT count(*) FROM mall_meta.schema_migrations)=0;")['stdout'].strip()
r_tcp = mrun(mf, dbf, REPO_MIG, extra={'PGHOST': '127.0.0.1'})
d_sym = mkdir_mig('sym', {})
outside = WORK / 'outside_target.sql'
outside.write_text('CREATE TABLE t_sym(id int);\n')
os.symlink(str(outside), d_sym / '0001_link.sql')
dbsym = mf.create_db('db_sym')
rsym = mrun(mf, dbsym, d_sym)
record('preconditions_and_sec_guards', {
    'unregistered_mall_rc': ru['rc'], 'unregistered_mall_err': ru['stderr'].strip(), 'preexist_intact_no_ver_rows': unreg_intact,
    'tcp_host_rc': r_tcp['rc'], 'tcp_host_err': r_tcp['stderr'].strip(),
    'symlink_rc': rsym['rc'], 'symlink_err': rsym['stderr'].strip(),
    'symlink_residue_absent': mf.psql(dbsym, "SELECT to_regclass('public.t_sym') IS NULL AND to_regclass('mall_meta.schema_migrations') IS NULL;")['stdout'].strip(),
})

# (f) Advisory lock: external holder on real migrations -> fail fast with zero writes
dbl = mf.create_db('db_lock_ext')
holder_sql = "SELECT pg_advisory_lock(5566814505306769735); SELECT pg_sleep(15);"
holder = subprocess.Popen(['psql', '-X', '-h', str(mf.sock), '-p', str(mf.port), '-U', 'trae', '-d', dbl, '-Atc', holder_sql], env=ENV_BASE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
deadline = time.time() + 10
while time.time() < deadline:
    held = mf.psql(dbl, "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND ((classid::bigint << 32)|objid::bigint) = 5566814505306769735;")['stdout'].strip()
    if held == '1':
        break
    time.sleep(0.05)
r_ext = mrun(mf, dbl, REPO_MIG)
zero_after_ext = mf.psql(dbl, "SELECT count(*) FROM pg_namespace WHERE nspname IN ('mall','mall_meta');")['stdout'].strip()
holder.terminate()
holder.wait(timeout=5)
record('advisory_lock_external_holder_fail_fast', {'rc': r_ext['rc'], 'elapsed_s': r_ext['elapsed_s'], 'err': r_ext['stderr'].strip(), 'schemas_created_during_lock': zero_after_ext})

# (g) Advisory lock: two concurrent mall migrate -> dedicated lock connection, serialization, exactly once
d_slow = mkdir_mig('slow', {'0001_slow.sql': 'CREATE TABLE t_conc(id int);\nINSERT INTO t_conc SELECT g FROM generate_series(1,1000) g;\nSELECT pg_sleep(3);\n'})
dbc = mf.create_db('db_conc')
t1 = time.monotonic()
p1 = subprocess.Popen([BIN, 'migrate'], env=mall_env(mf, dbc, d_slow), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
holder_info = None
deadline = time.time() + 10
while time.time() < deadline:
    q = f"SELECT COALESCE((SELECT a.application_name || '|' || a.query FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype='advisory' AND ((l.classid::bigint << 32)|objid::bigint) = 5566814505306769735 AND l.granted), 'none');"
    row = mf.psql(dbc, q)['stdout'].strip()
    wcnt = mf.psql(dbc, "SELECT count(*) FROM pg_stat_activity WHERE application_name='mall-migrate' AND query LIKE '%pg_sleep(3)%' AND state='active';")['stdout'].strip()
    if row != 'none' and wcnt == '1':
        holder_info = row
        break
    time.sleep(0.05)
r_p2 = mrun(mf, dbc, d_slow, timeout=30)
out1, err1 = p1.communicate(timeout=30)
elapsed_p1 = round(time.monotonic() - t1, 3)
conc_rows = mf.psql(dbc, "SELECT (SELECT count(*) FROM t_conc)||'|'||(SELECT count(*) FROM mall_meta.schema_migrations);")['stdout'].strip()
record('advisory_lock_concurrent_two_migrates', {
    'lock_holder_observed': holder_info,
    'p1_rc': p1.returncode, 'p1_elapsed_s': elapsed_p1, 'p1_out': out1.strip(),
    'p2_rc': r_p2['rc'], 'p2_elapsed_s': r_p2['elapsed_s'], 'p2_err': r_p2['stderr'].strip(),
    't_conc_rows_and_version_rows': conc_rows,
})

t_end = subprocess.check_output(['date', '-u', '+%Y-%m-%dT%H:%M:%SZ'], text=True).strip()
for c in clusters:
    c.stop()

out_file = EV / 'migration_contract_results.json'
out_file.write_text(json.dumps({'utc_start': t_start, 'utc_end': t_end, 'results': results}, ensure_ascii=False, indent=2))
print('DONE', t_start, t_end)
