#!/usr/bin/env python3
"""Security-02 independent adversarial tests for candidate f006918 (outside candidate repo)."""
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import time
from pathlib import Path

CAND = Path('/tmp/sec02-cand')
MALL = CAND / 'target' / 'debug' / 'mall'
BASE_MIG = CAND / 'db' / 'migrations'
WORK = Path('/tmp/sec02-e2e/runtime')
EVID = Path('/tmp/sec02-e2e/evidence')
WORK.mkdir(parents=True, exist_ok=True)
EVID.mkdir(parents=True, exist_ok=True)

ADV_KEY = int('4D414C4C5F4D4947', 16)
OS_USER = subprocess.check_output(['id', '-un'], text=True).strip()

results = {'candidate_sha': subprocess.check_output(['git', '-C', str(CAND), 'rev-parse', 'HEAD'], text=True).strip(),
           'mall_binary_sha256': hashlib.sha256(MALL.read_bytes()).hexdigest(),
           'groups': []}


def free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


def clean_env(extra):
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG') and k != 'MALL_MIGRATIONS_DIR'}
    env.update(extra)
    return env


def run_cmd(args, env=None, timeout=40):
    p = subprocess.run(args, env=env, capture_output=True, text=True, timeout=timeout)
    return {'rc': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr}


def redact(text, secrets):
    out = text
    for s in secrets:
        if s:
            out = out.replace(s, '<REDACTED_SECRET>')
    return out


class Cluster:
    def __init__(self, label, listen_tcp=False, extra_pg_hba=None, max_conn=30):
        self.label = label
        self.dir = WORK / f"{label}-{int(time.time()*1000)}-{free_port()}"
        self.dir.mkdir(mode=0o700)
        self.sock = self.dir / 'sock'
        self.sock.mkdir(mode=0o700)
        self.data = self.dir / 'db'
        self.port = free_port()
        self.listen_tcp = listen_tcp
        self.extra_pg_hba = extra_pg_hba or []
        self.max_conn = max_conn
        self.superuser = OS_USER

    def __enter__(self):
        init = run_cmd(['initdb', '-D', str(self.data), '--auth-local=trust', '--auth-host=scram-sha-256',
                        '--locale=C', '-E', 'UTF8', '-U', self.superuser])
        assert init['rc'] == 0, f"initdb failed: {init['stderr']}"
        hba_path = self.data / 'pg_hba.conf'
        lines = hba_path.read_text().splitlines()
        new_lines = (self.extra_pg_hba + lines) if self.extra_pg_hba else lines
        hba_path.write_text('\n'.join(new_lines) + '\n')
        host_arg = '127.0.0.1' if self.listen_tcp else ''
        opts = f"-k {self.sock} -h '{host_arg}' -p {self.port} -c shared_buffers=24MB -c max_connections={self.max_conn}"
        logf = self.dir / 'postgres.log'
        start = run_cmd(['pg_ctl', '-D', str(self.data), '-l', str(logf), '-o', opts, '-w', 'start'])
        assert start['rc'] == 0, f"pg_ctl start failed: {start['stderr']} {start['stdout']}"
        return self

    def __exit__(self, *exc):
        run_cmd(['pg_ctl', '-D', str(self.data), '-m', 'fast', '-w', 'stop'], timeout=30)
        shutil.rmtree(self.dir, ignore_errors=True)

    def sql(self, query, db='postgres', user=None):
        r = run_cmd(['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', str(self.sock),
                     '-p', str(self.port), '-U', user or self.superuser, '-d', db, '-c', query])
        if r['rc'] != 0:
            raise RuntimeError(f"psql failed: {r['stderr']} | SQL={query}")
        return r['stdout'].strip()

    def scalar(self, query, db='postgres', user=None):
        return self.sql(query, db=db, user=user)

    def mall(self, args, env_extra, timeout=40):
        env = clean_env(env_extra)
        env.setdefault('PGPORT', str(self.port))
        t0 = time.monotonic()
        p = subprocess.run([str(MALL)] + args, env=env, capture_output=True, text=True, timeout=timeout)
        dt = time.monotonic() - t0
        return {'rc': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr, 'elapsed_s': round(dt, 3)}

    def mall_popen(self, args, env_extra):
        env = clean_env(env_extra)
        env.setdefault('PGPORT', str(self.port))
        return subprocess.Popen([str(MALL)] + args, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    def adv_lock_count(self, db_name):
        return self.scalar(f"SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE l.locktype='advisory' AND d.datname='{db_name}'")


def write_mig(d, name, content):
    p = Path(d) / name
    p.write_text(content)
    return p


def rec(group_name, case_id, passed, expected, actual, evidence):
    return {'group': group_name, 'case': case_id, 'pass': bool(passed),
            'expected': expected, 'actual': actual, 'evidence': evidence}


# ---------------------------------------------------------------- Group 1: TCP refusal
def group_tcp_refusal():
    g = 'tcp_refusal'
    cases = []
    with Cluster(g, listen_tcp=True) as c:
        c.sql("CREATE ROLE tcp_user LOGIN PASSWORD 'TcpUserPw-Synthetic-123'")
        c.sql("CREATE DATABASE mall_tcp OWNER tcp_user")
        ready = run_cmd(['pg_isready', '-h', '127.0.0.1', '-p', str(c.port)])
        assert ready['rc'] == 0, f"TCP listener not ready: {ready}"
        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_ok.sql', 'CREATE TABLE tcp_should_not_exist(id int);\n')

        for case_id, host in [('tcp_ipv4_valid_creds', '127.0.0.1'),
                              ('tcp_hostname_localhost', 'localhost'),
                              ('tcp_ipv6_loopback', '::1'),
                              ('relative_nonabs_path', 'relative/socketdir')]:
            out = c.mall(['migrate'], {'PGHOST': host, 'PGUSER': 'tcp_user', 'PGDATABASE': 'mall_tcp',
                                       'PGPASSWORD': 'TcpUserPw-Synthetic-123', 'MALL_MIGRATIONS_DIR': str(mdir)})
            conns = c.scalar("SELECT count(*) FROM pg_stat_activity WHERE application_name LIKE 'mall-migrate%'")
            tab = c.scalar("SELECT to_regclass('public.tcp_should_not_exist') IS NULL", db='mall_tcp')
            ver = c.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL", db='mall_tcp')
            ok = (out['rc'] == 2 and 'refusing' in out['stderr'] and 'Unix socket' in out['stderr']
                  and conns == '0' and tab == 't' and ver == 't' and out['elapsed_s'] < 5)
            cases.append(rec(g, case_id, ok, 'exit 2, refusal message, 0 DB connections, no schema side effects',
                             {'rc': out['rc'], 'elapsed_s': out['elapsed_s'], 'mall_conns': conns, 'no_table': tab, 'no_version_table': ver,
                              'stderr': redact(out['stderr'], ['TcpUserPw-Synthetic-123'])},
                             'PGHOST=' + host))

        for sub in ['--status', '--dry-run']:
            out = c.mall(['migrate', sub], {'PGHOST': '127.0.0.1', 'PGUSER': 'tcp_user', 'PGDATABASE': 'mall_tcp',
                                            'PGPASSWORD': 'TcpUserPw-Synthetic-123', 'MALL_MIGRATIONS_DIR': str(mdir)})
            cases.append(rec(g, f'tcp_refused_for_{sub}', out['rc'] == 2, 'exit 2 before connecting',
                             {'rc': out['rc'], 'stderr': out['stderr'].strip()}, f'migrate {sub} with TCP PGHOST'))

        # positive control: Unix socket on same TCP-enabled cluster with real baseline
        base_out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'mall_tcp',
                                        'MALL_MIGRATIONS_DIR': str(BASE_MIG)})
        tables = c.scalar("SELECT count(*) FROM information_schema.tables WHERE table_schema='mall'", db='mall_tcp')
        cols = c.scalar("SELECT count(*) FROM information_schema.columns WHERE table_schema='mall'", db='mall_tcp')
        ver_rows = c.scalar("SELECT count(*) FROM mall_meta.schema_migrations", db='mall_tcp')
        cases.append(rec(g, 'unix_socket_positive_control_baseline', base_out['rc'] == 0 and tables == '70' and cols == '571' and ver_rows == '1',
                         'exit 0, 70 tables, 571 columns, 1 version row',
                         {'rc': base_out['rc'], 'tables': tables, 'cols': cols, 'version_rows': ver_rows},
                         'PGHOST=<private unix socket dir>, db/migrations baseline'))
    return {'group': g, 'pass': all(c['pass'] for c in cases), 'cases': cases}


# ---------------------------------------------------------------- Group 2: dedicated lock & release
def group_lock():
    g = 'lock_dedicated_and_release'
    cases = []

    # B1: dynamic SQL scanner bypass + unlock_all + try_advisory_lock on worker session
    with Cluster(g + '-b1', max_conn=40) as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_attack.sql', f"""
CREATE TABLE lock_attack_log(step text, info text);
DO $$
DECLARE r boolean;
BEGIN
  EXECUTE 'SELECT pg_' || 'advisory_unlock_all()';
  EXECUTE 'SELECT pg_' || 'try_advisory_lock({ADV_KEY})' INTO r;
  INSERT INTO lock_attack_log VALUES ('worker_try_lock', r::text);
END $$;
SELECT pg_sleep(3);
INSERT INTO lock_attack_log VALUES ('done', application_name());
""")
        # note: application_name() doesn't exist in PG -> replace with current_setting('application_name')
        write_mig(mdir, '0001_attack.sql', (mdir / '0001_attack.sql').read_text().replace('application_name()', "current_setting('application_name')"))

        base_env = {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)}
        p1 = c.mall_popen(['migrate'], base_env)
        holder_row = None
        deadline = time.time() + 15
        while time.time() < deadline:
            row = c.scalar(f"""
SELECT coalesce((SELECT a.application_name || '|' || a.pid FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
 WHERE l.locktype='advisory' AND ((l.classid::bigint << 32) | l.objid::bigint) = {ADV_KEY} LIMIT 1), 'none')
""")
            if row != 'none':
                # ensure worker is actually inside pg_sleep (script running on other session)
                w = c.scalar("SELECT count(*) FROM pg_stat_activity WHERE application_name='mall-migrate' AND query LIKE '%pg_sleep%'")
                if w == '1':
                    holder_row = row
                    break
            if p1.poll() is not None:
                break
            time.sleep(0.05)
        out1, err1 = p1.communicate(timeout=30)
        rc1 = p1.returncode
        ok_holder = holder_row is not None and holder_row.startswith('mall-migrate-lock|')
        holder_pid = int(holder_row.split('|')[1]) if holder_row and holder_row != 'none' else -1
        worker_pids = c.scalar(f"SELECT count(DISTINCT pid) FROM pg_stat_activity WHERE pid <> {holder_pid} AND datname='postgres'")  # info only

        # second process while p1 ran is tested in separate fresh timing below; here verify lock released after p1
        locks_after = c.scalar("SELECT count(*) FROM pg_locks WHERE locktype='advisory'")
        w_lock_val = c.scalar("SELECT info FROM lock_attack_log WHERE step='worker_try_lock'")
        done_app = c.scalar("SELECT info FROM lock_attack_log WHERE step='done'")

        # add 0002 and run third process immediately -> must acquire lock cleanly
        write_mig(mdir, '0002_after.sql', "INSERT INTO lock_attack_log VALUES ('0002', 'applied_after');\n")
        r3 = c.mall(['migrate'], base_env)
        locks_final = c.scalar("SELECT count(*) FROM pg_locks WHERE locktype='advisory'")
        has_0002 = c.scalar("SELECT count(*) FROM lock_attack_log WHERE step='0002'")
        cases.append(rec(g, 'dynamic_bypass_cannot_touch_lock_on_other_session_and_releases_after',
                         ok_holder and rc1 == 0 and w_lock_val == 'false' and locks_after == '0'
                         and done_app == 'mall-migrate' and r3['rc'] == 0 and has_0002 == '1' and locks_final == '0',
                         'worker bypasses lexical filter but try_advisory_lock=false (lock on mall-migrate-lock session), lock released after run, subsequent run applies 0002',
                         {'holder_session_app': holder_row, 'p1_rc': rc1, 'worker_try_advisory_lock': w_lock_val,
                          'done_app': done_app, 'locks_after_p1': locks_after, 'followup_rc': r3['rc'],
                          '0002_applied': has_0002, 'locks_final': locks_final, 'p1_stderr': err1.strip()},
                         'script dynamic concatenation EXECUTE pg_||advisory_unlock_all()'))

        # concurrency while lock held: fresh slow migration not yet applied? Use external lock or dedicated slow 0003
        write_mig(mdir, '0003_slow.sql', 'SELECT pg_sleep(3);\n')
        q1 = c.mall_popen(['migrate'], base_env)
        deadline = time.time() + 15
        seen = False
        while time.time() < deadline:
            n = c.scalar(f"SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND ((classid::bigint << 32) | objid::bigint) = {ADV_KEY}")
            if n == '1':
                seen = True
                break
            time.sleep(0.05)
        r_second = c.mall(['migrate'], base_env)
        out_q1, err_q1 = q1.communicate(timeout=30)
        ver_cnt = c.scalar('SELECT count(*) FROM mall_meta.schema_migrations')
        cases.append(rec(g, 'concurrent_second_migrate_blocked_by_dedicated_lock',
                         seen and q1.returncode == 0 and r_second['rc'] == 1 and 'advisory lock' in r_second['stderr'] and ver_cnt == '3',
                         'second process exit 1 lock unavailable, exactly one runner applies 0003',
                         {'runner_rc': q1.returncode, 'second_rc': r_second['rc'], 'version_rows': ver_cnt,
                          'second_stderr': r_second['stderr'].strip()},
                         'overlap verified via pg_locks polling'))

    # B2: failure rollback releases lock; crash SIGKILL releases lock; external holder blocks & releases
    with Cluster(g + '-b2') as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_fail.sql', 'CREATE TABLE before_fail(id int);\nSELECT 1/0;\n')
        env = {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)}
        f1 = c.mall(['migrate'], env)
        rolled_back = c.scalar("SELECT to_regclass('public.before_fail') IS NULL")
        vrows = c.scalar('SELECT count(*) FROM mall_meta.schema_migrations')
        locks_mid = c.scalar("SELECT count(*) FROM pg_locks WHERE locktype='advisory'")
        write_mig(mdir, '0001_fail.sql', 'CREATE TABLE after_fix(id int);\n')
        f2 = c.mall(['migrate'], env)
        cases.append(rec(g, 'failed_script_releases_lock_and_next_run_succeeds',
                         f1['rc'] == 1 and rolled_back == 't' and vrows == '0' and locks_mid == '0' and f2['rc'] == 0,
                         'failed run exit 1, rollback clean, advisory locks=0, retry exit 0',
                         {'fail_rc': f1['rc'], 'rollback_clean': rolled_back, 'version_rows_after_fail': vrows,
                          'locks_after_fail': locks_mid, 'retry_rc': f2['rc']},
                         'SELECT 1/0 failure then fixed retry'))

        # SIGKILL mid-migration on a dedicated fresh database
        c.sql('CREATE DATABASE sec02_kill')
        mdir2 = c.dir / 'mig_kill'
        mdir2.mkdir()
        write_mig(mdir2, '0001_kill.sql', 'CREATE TABLE killed_tbl(id int);\nINSERT INTO killed_tbl VALUES (1);\nSELECT pg_sleep(15);\n')
        env2 = dict(env, PGDATABASE='sec02_kill', MALL_MIGRATIONS_DIR=str(mdir2))
        pk = c.mall_popen(['migrate'], env2)
        deadline = time.time() + 15
        held = False
        while time.time() < deadline:
            n = c.adv_lock_count('sec02_kill')
            q = c.scalar("SELECT count(*) FROM pg_stat_activity WHERE datname='sec02_kill' AND query LIKE '%pg_sleep(15)%' AND state='active'")
            if n == '1' and q == '1':
                held = True
                break
            time.sleep(0.05)
        pk.kill()
        pk.communicate(timeout=10)
        t_rel0 = time.time()
        released = False
        while time.time() - t_rel0 < 10:
            if c.adv_lock_count('sec02_kill') == '0':
                released = True
                break
            time.sleep(0.1)
        rel_s = round(time.time() - t_rel0, 3)
        tbl_gone = c.scalar("SELECT to_regclass('public.killed_tbl') IS NULL", db='sec02_kill')
        pk2 = c.mall(['migrate'], env2, timeout=30)
        cases.append(rec(g, 'sigkill_mid_migration_releases_session_lock',
                         held and released and tbl_gone == 't' and pk2['rc'] == 0,
                         'SIGKILL releases server session lock promptly, uncommitted work rolled back, subsequent migrate succeeds',
                         {'observed_running': held, 'lock_released_within_s': rel_s if released else None,
                          'uncommitted_table_absent': tbl_gone, 'rerun_rc': pk2['rc']},
                         'kill -9 on mall process during pg_sleep(15)'))

        # external holder blocks and release unblocks on its own dedicated database
        c.sql('CREATE DATABASE sec02_ext')
        mdir3 = c.dir / 'mig_ext'
        mdir3.mkdir()
        write_mig(mdir3, '0001_ext.sql', 'CREATE TABLE ext_ok(id int);\n')
        holder = subprocess.Popen(['psql', '-X', '-q', '-h', str(c.sock), '-p', str(c.port), '-U', c.superuser, '-d', 'sec02_ext',
                                   '-c', f'SELECT pg_advisory_lock({ADV_KEY}); SELECT pg_sleep(20);'],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            deadline = time.time() + 10
            while time.time() < deadline:
                if c.adv_lock_count('sec02_ext') == '1':
                    break
                time.sleep(0.05)
            env3 = dict(env, PGDATABASE='sec02_ext', MALL_MIGRATIONS_DIR=str(mdir3))
            r_block = c.mall(['migrate'], env3)
            no_ver = c.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL", db='sec02_ext')
            holder_pid = holder_row_pid = c.scalar(f"SELECT pid FROM pg_stat_activity WHERE datname='sec02_ext' AND query LIKE '%pg_sleep(20)%'")
            term = c.scalar(f"SELECT pg_terminate_backend({holder_pid})")
        finally:
            holder.kill()
            holder.communicate(timeout=5)
        deadline = time.time() + 10
        while time.time() < deadline and c.adv_lock_count('sec02_ext') != '0':
            time.sleep(0.05)
        r_after = c.mall(['migrate'], env3)
        cases.append(rec(g, 'external_lock_holder_blocks_without_writes_then_releases',
                         r_block['rc'] == 1 and 'advisory lock' in r_block['stderr'] and no_ver == 't' and r_after['rc'] == 0,
                         'blocked run exit 1 with zero schema writes; after holder exit, migrate exit 0',
                         {'blocked_rc': r_block['rc'], 'no_version_table_when_blocked': no_ver, 'after_release_rc': r_after['rc']},
                         'external psql holds same advisory key'))
    return {'group': g, 'pass': all(x['pass'] for x in cases), 'cases': cases}


# ---------------------------------------------------------------- Group 3: GUC isolation
def group_guc():
    g = 'guc_isolation'
    cases = []
    with Cluster(g) as c:
        default_tz = c.scalar('SHOW TimeZone')
        default_ds = c.scalar('SHOW DateStyle')
        default_wm = c.scalar('SHOW work_mem')
        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_guc.sql', """
CREATE TABLE guc_probe(stage text, tz text, ds text, timeout_setting text, wm text, custom_guc text);
INSERT INTO guc_probe VALUES ('before_set', current_setting('TimeZone'), current_setting('DateStyle'), current_setting('statement_timeout'), current_setting('work_mem'), current_setting('sec02.custom_guc', true));
SET TimeZone = 'Pacific/Kiritimati';
SET DateStyle = 'SQL, DMY';
SET work_mem = '64MB';
SET sec02.custom_guc = 'LEAK_SENTINEL_GUC';
INSERT INTO guc_probe VALUES ('set_in_0001', current_setting('TimeZone'), current_setting('DateStyle'), current_setting('statement_timeout'), current_setting('work_mem'), current_setting('sec02.custom_guc', true));
SET statement_timeout = 80;
""")
        write_mig(mdir, '0002_verify.sql', """
SELECT pg_sleep(0.25);
INSERT INTO guc_probe VALUES ('after_0001', current_setting('TimeZone'), current_setting('DateStyle'), current_setting('statement_timeout'), current_setting('work_mem'), current_setting('sec02.custom_guc', true));
CREATE TABLE t_dates(d date);
INSERT INTO t_dates VALUES ('01/02/2026'::date);
""")
        out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)})
        get_row = lambda st: c.sql(f"SELECT stage || '|' || tz || '|' || ds || '|' || timeout_setting || '|' || wm || '|' || coalesce(custom_guc, '<NULL>') FROM guc_probe WHERE stage='{st}'").split('|')
        before_f = get_row('before_set')
        in1_f = get_row('set_in_0001')
        fields = get_row('after_0001')
        dval = c.scalar("SELECT to_char(d, 'YYYY-MM-DD') FROM t_dates")
        vcnt = c.scalar('SELECT count(*) FROM mall_meta.schema_migrations')
        ok = (out['rc'] == 0 and len(fields) == 6
              and fields[1:] == before_f[1:]
              and in1_f[1] == 'Pacific/Kiritimati' and in1_f[2] == 'SQL, DMY' and in1_f[4] == '64MB' and in1_f[5] == 'LEAK_SENTINEL_GUC'
              and fields[3] in ('0', '0ms')
              and dval == '2026-01-02' and vcnt == '2')
        cases.append(rec(g, 'session_set_gucs_do_not_leak_across_versions',
                         ok, '0002 runs pg_sleep(250ms) despite 0001 session statement_timeout=80ms, matches fresh-session baseline (identical to 0001 before_set) for TZ/DateStyle/work_mem/no custom GUC, ISO date 2026-01-02',
                         {'rc': out['rc'], 'stderr': out['stderr'].strip(), 'row_0001_set_values': in1_f,
                          'row_0001_before_set': before_f, 'row_0002': fields, 'date_parsed': dval, 'version_rows': vcnt},
                         '0001 uses SET (session, not SET LOCAL) committed before 0002'))
    return {'group': g, 'pass': all(x['pass'] for x in cases), 'cases': cases}


# ---------------------------------------------------------------- Group 4: symlink refusal
def group_symlink():
    g = 'symlink_refusal'
    cases = []

    # D1 absolute symlink to outside .sql file
    with Cluster(g + '-d1') as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        outside = c.dir / 'outside_payload.sql'
        outside.write_text('CREATE TABLE symlink_pwned(id int);\n')
        os.symlink(outside, mdir / '0001_outside_link.sql')
        out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)})
        no_tab = c.scalar("SELECT to_regclass('public.symlink_pwned') IS NULL")
        no_ver = c.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL")
        cases.append(rec(g, 'absolute_symlink_outside_rejected', out['rc'] == 1 and 'symbolic link' in out['stderr'] and no_tab == 't' and no_ver == 't',
                         'exit 1, symbolic link error, target not executed, no version table',
                         {'rc': out['rc'], 'stderr': out['stderr'].strip(), 'no_target_table': no_tab, 'no_version_table': no_ver},
                         'symlink -> ../outside_payload.sql'))

    # D2 dangling symlink (nonexistent target) -> lstat must catch as Symlink, not Io
    with Cluster(g + '-d2') as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        os.symlink(c.dir / 'does_not_exist.sql', mdir / '0001_dangling.sql')
        out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)})
        no_ver = c.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL")
        cases.append(rec(g, 'dangling_symlink_rejected_by_lstat', out['rc'] == 1 and 'symbolic link' in out['stderr'] and no_ver == 't',
                         'exit 1, symbolic link error (lstat) rather than canonicalize IO error',
                         {'rc': out['rc'], 'stderr': out['stderr'].strip(), 'no_version_table': no_ver},
                         'symlink -> nonexistent target'))

    # D3 symlink resolving INSIDE migrations dir (bypasses realpath check if lstat absent)
    with Cluster(g + '-d3') as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        (mdir / 'payload.txt').write_text('CREATE TABLE inner_link_pwned(id int);\n')
        os.symlink('payload.txt', mdir / '0001_inner_link.sql')
        out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)})
        no_tab = c.scalar("SELECT to_regclass('public.inner_link_pwned') IS NULL")
        no_ver = c.scalar("SELECT to_regclass('mall_meta.schema_migrations') IS NULL")
        cases.append(rec(g, 'relative_symlink_inside_dir_rejected', out['rc'] == 1 and 'symbolic link' in out['stderr'] and no_tab == 't' and no_ver == 't',
                         'exit 1 despite canonical target being inside dir',
                         {'rc': out['rc'], 'stderr': out['stderr'].strip(), 'no_target_table': no_tab, 'no_version_table': no_ver},
                         'relative symlink 0001_inner_link.sql -> payload.txt'))

    # D4 regular file positive control
    with Cluster(g + '-d4') as c:
        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_regular.sql', 'CREATE TABLE regular_ok(id int);\n')
        out = c.mall(['migrate'], {'PGHOST': str(c.sock), 'PGUSER': c.superuser, 'PGDATABASE': 'postgres', 'MALL_MIGRATIONS_DIR': str(mdir)})
        has_tab = c.scalar("SELECT to_regclass('public.regular_ok') IS NOT NULL")
        cases.append(rec(g, 'regular_file_positive_control', out['rc'] == 0 and has_tab == 't',
                         'exit 0 and table created for regular file', {'rc': out['rc'], 'table_exists': has_tab},
                         'regular 0001_regular.sql'))
    return {'group': g, 'pass': all(x['pass'] for x in cases), 'cases': cases}


# ---------------------------------------------------------------- Group 5: secret non-leakage
def group_secrets():
    g = 'password_and_connstring_nonleak'
    cases = []
    PW = 'Sec02!Sentinel_7f9c2e4aB8#Pwd'
    WRONG = 'Wrong!Sentinel_9d8e7f6aC5#Bad'
    with Cluster(g, extra_pg_hba=['local all sec02_migrator scram-sha-256']) as c:
        c.sql(f"CREATE ROLE sec02_migrator LOGIN PASSWORD '{PW}'")
        c.sql("CREATE DATABASE sec02_db OWNER sec02_migrator")

        def run_m(env_extra, args=('migrate',)):
            env = clean_env(env_extra)
            env.setdefault('PGPORT', str(c.port))
            t0 = time.monotonic()
            p = subprocess.run([str(MALL)] + list(args), env=env, capture_output=True, text=True, timeout=40)
            return {'rc': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr, 'elapsed_s': round(time.monotonic() - t0, 3)}

        mdir = c.dir / 'mig'
        mdir.mkdir()
        write_mig(mdir, '0001_ok.sql', 'CREATE TABLE sec02_ok(id int);\n')
        common = {'PGHOST': str(c.sock), 'PGPORT': str(c.port), 'PGUSER': 'sec02_migrator', 'PGDATABASE': 'sec02_db', 'MALL_MIGRATIONS_DIR': str(mdir)}

        # E1 wrong password over scram socket auth
        r1 = run_m(dict(common, PGPASSWORD=WRONG))
        leak1 = [s for s in (WRONG, PW) if s in (r1['stdout'] + r1['stderr'])]
        case1_ok = (r1['rc'] != 0 and not leak1 and 'postgres://' not in (r1['stdout'] + r1['stderr'])
                    and 'password=' not in (r1['stdout'] + r1['stderr']).lower())
        cases.append(rec(g, 'wrong_password_auth_error_does_not_leak_password_or_url', case1_ok,
                         'non-zero exit (1), neither wrong nor correct password nor password-bearing URL in output',
                         {'rc': r1['rc'], 'secrets_found_in_output': len(leak1), 'output_sanitized': (r1['stdout'] + r1['stderr']).strip()},
                         'SCRAM-SHA-256 socket auth with wrong PGPASSWORD'))

        # E2 correct password works, then SQL failure + RUST_LOG=trace does not leak PGPASSWORD or SQL statement
        r_ok = run_m(dict(common, PGPASSWORD=PW))
        tbl_ok = c.scalar("SELECT to_regclass('public.sec02_ok') IS NOT NULL", db='sec02_db')
        write_mig(mdir, '0002_fail.sql', "CREATE TABLE leak_probe(id int);\nINSERT INTO leak_probe VALUES (1);\nSELECT 'SQL_STMT_SECRET_SHOULD_NOT_BE_LOGGED'::integer;\n")
        r2 = run_m(dict(common, PGPASSWORD=PW, RUST_LOG='trace,sqlx=trace'))
        combined2 = r2['stdout'] + r2['stderr']
        leak2 = PW in combined2
        no_partial = c.scalar("SELECT to_regclass('public.leak_probe') IS NULL", db='sec02_db')
        vlist = c.scalar('SELECT string_agg(version, \',\' ORDER BY version) FROM mall_meta.schema_migrations', db='sec02_db')
        cases.append(rec(g, 'password_auth_and_sql_error_with_trace_env_do_not_leak_pgpw',
                         r_ok['rc'] == 0 and tbl_ok == 't' and r2['rc'] == 1 and not leak2 and no_partial == 't' and vlist == '0001_ok',
                         'correct PGPASSWORD authenticates (exit 0); failing 0002 rolls back (exit 1) with no PGPASSWORD in stdout/stderr even with RUST_LOG=trace',
                         {'ok_rc': r_ok['rc'], 'ok_table': tbl_ok, 'fail_rc': r2['rc'], 'pgpassword_leaked': leak2,
                          'sql_literal_echoed_in_db_error': ('SQL_STMT_SECRET_SHOULD_NOT_BE_LOGGED' in combined2),
                          'rollback_clean': no_partial, 'applied_versions': vlist,
                          'stderr_sanitized_excerpt': redact(r2['stderr'], [PW])[:600]},
                         'PGPASSWORD via env, RUST_LOG=trace,sqlx=trace, failing 0002'))

        # E3 config errors report key only, not bad value nor password
        r3 = run_m(dict(common, PGPORT='notaport-7f9c2e4a', PGPASSWORD=PW))
        s3 = r3['stdout'] + r3['stderr']
        r4 = run_m(dict(common, MALL_MIGRATE_CONNECT_TIMEOUT_SECS='bad-secs-9d8e', PGPASSWORD=PW))
        s4 = r4['stdout'] + r4['stderr']
        e3_ok = (r3['rc'] == 2 and 'PGPORT' in s3 and 'notaport-7f9c2e4a' not in s3 and PW not in s3
                 and r4['rc'] == 2 and 'MALL_MIGRATE_CONNECT_TIMEOUT_SECS' in s4 and 'bad-secs-9d8e' not in s4 and PW not in s4)
        cases.append(rec(g, 'config_errors_report_key_without_echoing_values', e3_ok,
                         'exit 2 and only key name reported, invalid raw value and PGPASSWORD absent',
                         {'pgport_rc': r3['rc'], 'pgport_stderr': r3['stderr'].strip(),
                          'timeout_rc': r4['rc'], 'timeout_stderr': r4['stderr'].strip()},
                         'PGPORT and MALL_MIGRATE_CONNECT_TIMEOUT_SECS invalid sentinels'))

        # E4 NonSocketHost known accepted Low: PGHOST echoed (acknowledged), PGPASSWORD must NOT be echoed
        r5 = run_m(dict(common, PGHOST='127.0.0.1', PGPASSWORD=PW))
        s5 = r5['stdout'] + r5['stderr']
        cases.append(rec(g, 'tcp_refusal_stderr_never_contains_pgpassword',
                         r5['rc'] == 2 and PW not in s5 and 'postgres://' not in s5,
                         'exit 2, PGPASSWORD absent from stderr (PGHOST echo itself tracked as written-accepted Low item)',
                         {'rc': r5['rc'], 'pgpassword_absent': PW not in s5, 'stderr': r5['stderr'].strip()},
                         'PGHOST=127.0.0.1 with PGPASSWORD set'))

        # E5 password never passed in argv while process running (fresh database)
        c.sql('CREATE DATABASE sec02_db5 OWNER sec02_migrator')
        mdir5 = c.dir / 'mig5'
        mdir5.mkdir()
        write_mig(mdir5, '0001_sleep.sql', 'SELECT pg_sleep(2);\n')
        common5 = dict(common, PGDATABASE='sec02_db5', MALL_MIGRATIONS_DIR=str(mdir5))
        p = subprocess.Popen([str(MALL), 'migrate'],
                             env=clean_env(dict(common5, PGPASSWORD=PW)),
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        time.sleep(0.6)
        argv_raw = Path(f'/proc/{p.pid}/cmdline').read_bytes().replace(b'\x00', b' ').decode() if p.poll() is None else 'exited'
        out5, err5 = p.communicate(timeout=10)
        cases.append(rec(g, 'password_not_on_command_line_argv',
                         p.returncode == 0 and PW not in argv_raw and PW not in (out5 + err5),
                         'exit 0, argv only mall migrate, no password in argv/stdout/stderr',
                         {'rc': p.returncode, 'argv': argv_raw.strip(), 'password_in_output': PW in (out5 + err5)},
                         '/proc/<pid>/cmdline inspection during running migration'))
    return {'group': g, 'pass': all(x['pass'] for x in cases), 'cases': cases}


def main():
    for fn in [group_tcp_refusal, group_lock, group_guc, group_symlink, group_secrets]:
        t0 = time.time()
        gres = fn()
        gres['duration_s'] = round(time.time() - t0, 2)
        results['groups'].append(gres)
        print(f"[{gres['group']}] pass={gres['pass']} duration={gres['duration_s']}s", flush=True)
        for c in gres['cases']:
            print(f"  {'PASS' if c['pass'] else 'FAIL'} {c['case']}", flush=True)
    all_cases = [c for g in results['groups'] for c in g['cases']]
    results['summary'] = {'total_cases': len(all_cases),
                          'passed_cases': sum(1 for c in all_cases if c['pass']),
                          'failed_cases': sum(1 for c in all_cases if not c['pass']),
                          'groups_passed': sum(1 for g in results['groups'] if g['pass']),
                          'groups_total': len(results['groups'])}
    (EVID / 'sec02_independent_results.json').write_text(json.dumps(results, indent=2, ensure_ascii=False))
    print('SUMMARY', json.dumps(results['summary']))


if __name__ == '__main__':
    main()
