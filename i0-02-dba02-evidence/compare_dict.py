import re, subprocess, sys, json

sock, port, db = sys.argv[1], sys.argv[2], sys.argv[3]

def run_sql(sql):
    p = subprocess.run(
        ['psql', '-X', '-q', '-h', sock, '-p', port, '-U', 'trae', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t'],
        input=sql, capture_output=True, text=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr)
    return p.stdout

md = open('/tmp/i0-02-review/docs/baseline/BL-1/B2B-Dictionary.md', encoding='utf-8').read()
tables = {}
cur = None
for line in md.splitlines():
    m = re.match(r'^###\s+([a-z0-9_]+)\b', line)
    if m:
        cur = m.group(1)
        tables[cur] = []
        continue
    if cur and line.startswith('|'):
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        if cells[0] == '字段' or cells[0].startswith('---'):
            continue
        tables[cur].append(cells)

types = sorted({r[2] for rows in tables.values() for r in rows} | {'uuid', 'timestamptz'})
cols_sql = ', '.join(f'c{i} {t}' for i, t in enumerate(types))
out = run_sql(f"CREATE TEMP TABLE _t({cols_sql}); SELECT json_agg(format_type(a.atttypid, a.atttypmod) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid='_t'::regclass AND a.attnum>0;")
# run_sql returns only stdout; CREATE TABLE emits no tag with -q. Parse last JSON line.
last_json = [l for l in out.strip().splitlines() if l.startswith('[')][-1]
canon = dict(zip(types, json.loads(last_json)))

sql = """SELECT json_agg(row_to_json(q)) FROM (
SELECT c.relname AS t, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS typ, (NOT a.attnotnull) AS nullable, COALESCE(pg_get_expr(d.adbin, d.adrelid), '') AS def, a.attgenerated::text AS gen
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid
LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
WHERE n.nspname='mall' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname, a.attnum) q;"""
out = run_sql(sql)
actual = {}
for r in json.loads(out.strip()):
    actual.setdefault(r['t'], {})[r['col']] = (r['typ'], r['nullable'], r['def'], r['gen'])

mismatches = []
gen_fields = []
for t, rows in tables.items():
    exp_cols = {r[0]: r for r in rows}
    exp_cols.setdefault('id', ['id', '', 'uuid', '否', '默认 gen_random_uuid()'])
    exp_cols.setdefault('created_at', ['created_at', '', 'timestamptz', '否', '默认 now()'])
    act_cols = set(actual.get(t, {}))
    if set(exp_cols) != act_cols:
        mismatches.append((t, 'col_set_diff', sorted(set(exp_cols) - act_cols), sorted(act_cols - set(exp_cols))))
        continue
    for col, r in exp_cols.items():
        typ, nullable, extra = canon[r[2]], (r[3] == '是'), r[4]
        a_typ, a_null, a_def, a_gen = actual[t][col]
        if typ != a_typ:
            mismatches.append((t, col, 'type', typ, a_typ))
        if nullable != a_null:
            mismatches.append((t, col, 'nullable', nullable, a_null))
        if a_gen == 's':
            gen_fields.append((t, col, a_def))
        if col in ('id', 'created_at'):
            want_def = 'gen_random_uuid()' if col == 'id' else 'now()'
            if a_def != want_def:
                mismatches.append((t, col, 'default', want_def, a_def))

result = {
    'dict_tables': len(tables),
    'db_mall_tables': len(actual),
    'total_cols_compared': sum(len(v) + 2 for v in tables.values()),
    'mismatch_count': len(mismatches),
    'mismatches': mismatches,
    'generated_columns': gen_fields,
}
print(json.dumps(result, ensure_ascii=False, indent=2))
