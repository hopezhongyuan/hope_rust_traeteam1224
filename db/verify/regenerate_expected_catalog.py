#!/usr/bin/env python3
"""只读再生成 `db/verify/expected_catalog.txt`（人工复核/提交，不接 CI 自动改写）。

用法：
  PGHOST=<Unix socket 目录> PGPORT=<端口> PGUSER=<测试超级用户/迁移执行者> PGDATABASE=<已迁移 0001+0002 的隔离库> \
    python3 db/verify/regenerate_expected_catalog.py > /tmp/expected_catalog.txt
  人工 diff/复核后自行覆盖并提交；脚本只执行 SELECT，不写数据库、不写仓库文件、不自动提交。
  基线须用超级用户执行 0001 与 0002 迁移后生成（owner=基线属主、无低权限 CREATEROLE 自动成员关系）。

约束：
  - 仅连接 PostgreSQL 17；连接会话设置 search_path=pg_catalog，所有 catalog 查询完全限定；
  - SQL 规范化与 Rust 侧 `verify::normalize_sql` 词法一致：仅折叠字面量外空白，
    单引号/E 字符串、双引号标识符与 dollar-quoted 函数体内部空白原样保留；
  - 清单字段使用 \\ \n \r \t 转义；空表达式使用 `-` 占位；角色 VALID UNTIL 为空用 `-`；
  - owner 记录 0001 基线迁移后的真实属主；表级/列级/函数/schema ACL 均含 owner 显式 ACL；
  - v4（DBA-01 N-2）：记录全部非预置系统角色及其全部属性（含 CONNLIMIT/VALID UNTIL），
    记录全部涉及非预置系统角色的 pg_auth_members（含 admin/inherit/set 选项）；
    预置 `pg_*` 角色用显式白名单排除。
"""

from __future__ import annotations

import csv
import io
import os
import subprocess
import sys

# 与 Rust 侧 verify::SYSTEM_PREDEFINED_ROLES 保持一致（PostgreSQL 17 预定义角色显式白名单）。
SYSTEM_PREDEFINED_ROLES = frozenset(
    {
        "pg_monitor",
        "pg_read_all_settings",
        "pg_read_all_stats",
        "pg_stat_scan_tables",
        "pg_signal_backend",
        "pg_checkpoint",
        "pg_use_reserved_connections",
        "pg_read_server_files",
        "pg_write_server_files",
        "pg_execute_server_program",
        "pg_database_owner",
        "pg_read_all_data",
        "pg_write_all_data",
        "pg_create_subscription",
        "pg_maintain",
    }
)


def sql_psql_env() -> dict[str, str]:
    env = os.environ.copy()
    options = env.get("PGOPTIONS", "").strip()
    env["PGOPTIONS"] = (options + " -c search_path=pg_catalog").strip()
    return env


def query(sql: str) -> list[list[str]]:
    cmd = [
        "psql",
        "-X",
        "-q",
        "--csv",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
    ]
    # 以字节读取再 UTF-8 解码，避免 text=True 的通用换行把函数体字面量内的 CRLF 改写为 LF。
    proc = subprocess.run(cmd, env=sql_psql_env(), capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(
            f"psql failed ({proc.returncode}): {proc.stderr.decode('utf-8', 'replace').strip()}"
        )
    text = proc.stdout.decode("utf-8")
    reader = csv.reader(io.StringIO(text, newline=""))
    return [row for row in reader if row]


def esc(value: str) -> str:
    out: list[str] = []
    for ch in value:
        if ch == "\\":
            out.append("\\\\")
        elif ch == "\n":
            out.append("\\n")
        elif ch == "\r":
            out.append("\\r")
        elif ch == "\t":
            out.append("\\t")
        else:
            out.append(ch)
    return "".join(out)


def is_ident_char(ch: str) -> bool:
    return ch.isalnum() or ch == "_"


def dollar_tag_at(chars: list[str], start: int) -> tuple[str, int] | None:
    n = len(chars)
    j = start + 1
    if j >= n:
        return None
    if chars[j] == "$":
        return ("$$", j + 1)
    if not (chars[j].isascii() and (chars[j].isalpha() or chars[j] == "_")):
        return None
    k = j + 1
    while k < n and (chars[k].isascii() and (chars[k].isalnum() or chars[k] == "_")):
        k += 1
    if k < n and chars[k] == "$":
        return ("".join(chars[start : k + 1]), k + 1)
    return None


def find_closing(chars: list[str], start: int, tag: str) -> int:
    tag_chars = list(tag)
    limit = len(chars) - len(tag_chars)
    i = start
    while i <= limit:
        if chars[i : i + len(tag_chars)] == tag_chars:
            return i
        i += 1
    return -1


def normalize_sql(text: str) -> str:
    chars = list(text)
    n = len(chars)
    out: list[str] = []
    i = 0
    pending_space = False
    while i < n:
        ch = chars[i]
        if ch.isspace():
            while i < n and chars[i].isspace():
                i += 1
            if out:
                pending_space = True
            continue
        if pending_space:
            out.append(" ")
            pending_space = False

        # -- line comment: keep content verbatim, trailing newline handled as whitespace
        if ch == "-" and i + 1 < n and chars[i + 1] == "-":
            out.append("--")
            i += 2
            while i < n and chars[i] != "\n":
                out.append(chars[i])
                i += 1
            continue
        # /* block comment */: keep content verbatim
        if ch == "/" and i + 1 < n and chars[i + 1] == "*":
            out.append("/*")
            i += 2
            while i < n:
                if chars[i] == "*" and i + 1 < n and chars[i + 1] == "/":
                    out.append("*/")
                    i += 2
                    break
                out.append(chars[i])
                i += 1
            continue

        # dollar-quoted string literal: preserve everything verbatim
        if ch == "$":
            tag_info = dollar_tag_at(chars, i)
            if tag_info is not None:
                tag, after_open = tag_info
                closing = find_closing(chars, after_open, tag)
                if closing != -1:
                    end = closing + len(tag)
                    out.extend(chars[i:end])
                    i = end
                    continue

        # single-quoted string literal: preserve whitespace/content verbatim
        if ch == "'":
            escape_string = bool(out) and out[-1] in ("E", "e") and (
                len(out) == 1 or not is_ident_char(out[-2])
            )
            out.append("'")
            i += 1
            while i < n:
                c = chars[i]
                out.append(c)
                if escape_string and c == "\\":
                    i += 1
                    if i < n:
                        out.append(chars[i])
                        i += 1
                    continue
                if c == "'":
                    if i + 1 < n and chars[i + 1] == "'":
                        out.append("'")
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            continue

        # double-quoted identifier: preserve whitespace/content verbatim
        if ch == '"':
            out.append('"')
            i += 1
            while i < n:
                c = chars[i]
                out.append(c)
                if c == '"':
                    if i + 1 < n and chars[i + 1] == '"':
                        out.append('"')
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            continue

        out.append(ch)
        i += 1
    return "".join(out)


def expr_field(raw: str) -> str:
    normalized = normalize_sql(raw)
    return "-" if normalized == "" else esc(normalized)


def bool_expr(col: str) -> str:
    return f"CASE WHEN {col} THEN 'true' ELSE 'false' END"


def is_system_predefined_role(name: str) -> bool:
    return name in SYSTEM_PREDEFINED_ROLES


def main() -> int:
    version = query("SELECT current_setting('server_version_num')::int")
    if not version or int(version[0][0]) // 10000 != 17:
        raise SystemExit(f"regenerate_expected_catalog: PostgreSQL 17 required, got {version}")

    tables = sorted(r[0] for r in query(
        "SELECT c.relname FROM pg_catalog.pg_class c "
        "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'mall' AND c.relkind = 'r'"
    ))
    table_owners = sorted(
        (r[0], r[1])
        for r in query(
            "SELECT c.relname, r.rolname FROM pg_catalog.pg_class c "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "JOIN pg_catalog.pg_roles r ON r.oid = c.relowner "
            "WHERE n.nspname = 'mall' AND c.relkind = 'r'"
        )
    )
    schemas = sorted(
        (r[0], r[1])
        for r in query(
            "SELECT n.nspname, r.rolname FROM pg_catalog.pg_namespace n "
            "JOIN pg_catalog.pg_roles r ON r.oid = n.nspowner WHERE n.nspname = 'mall'"
        )
    )
    if schemas != [("mall", schemas[0][1])] if schemas else True:
        raise SystemExit(f"regenerate_expected_catalog: expected exactly schema mall, got {schemas}")

    columns = sorted(
        (
            r[0],
            r[1],
            r[2],
            normalize_sql(r[3]) if r[3] else "",
        )
        for r in query(
            "SELECT c.relname || '.' || a.attname, "
            "pg_catalog.format_type(a.atttypid, a.atttypmod), "
            + bool_expr("a.attnotnull")
            + ", coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '') "
            "FROM pg_catalog.pg_class c "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid "
            "  AND a.attnum > 0 AND NOT a.attisdropped "
            "LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum "
            "WHERE n.nspname = 'mall' AND c.relkind = 'r'"
        )
    )
    roles = sorted(
        (
            r[0],
            r[1],
            r[2],
            r[3],
            r[4],
            r[5],
            r[6],
            r[7],
            r[8],
            r[9],
        )
        for r in query(
            "SELECT rolname, " + bool_expr("rolcanlogin") + ", " + bool_expr("rolsuper") + ", "
            + bool_expr("rolbypassrls") + ", " + bool_expr("rolcreaterole") + ", "
            + bool_expr("rolcreatedb") + ", " + bool_expr("rolreplication") + ", "
            + bool_expr("rolinherit") + ", rolconnlimit::text, "
            "coalesce(to_char(rolvaliduntil AT TIME ZONE 'UTC', "
            "'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'), '-') "
            "FROM pg_catalog.pg_roles ORDER BY rolname"
        )
        if not is_system_predefined_role(r[0])
    )
    constraints = sorted(
        (r[0], r[1], normalize_sql(r[2]))
        for r in query(
            "SELECT c.relname || '.' || con.conname, con.contype::text, "
            "pg_catalog.pg_get_constraintdef(con.oid) FROM pg_catalog.pg_constraint con "
            "JOIN pg_catalog.pg_class c ON c.oid = con.conrelid "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = 'mall' AND c.relkind = 'r'"
        )
    )
    policies = sorted(
        (
            r[0],
            r[1],
            r[2],
            r[3],
            normalize_sql(r[4]) if r[4] else "",
            normalize_sql(r[5]) if r[5] else "",
        )
        for r in query(
            "SELECT tablename || '.' || policyname, permissive, cmd, "
            "(SELECT pg_catalog.string_agg(u.role_name::text, ',' ORDER BY u.role_name::text) "
            " FROM pg_catalog.unnest(roles) AS u(role_name)), "
            "coalesce(qual, ''), coalesce(with_check, '') FROM pg_catalog.pg_policies "
            "WHERE schemaname = 'mall'"
        )
    )
    table_grants = sorted(
        (r[0], r[1], r[2], r[3])
        for r in query(
            "SELECT c.relname, "
            "CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(gr.rolname, '<unknown>') END, "
            "a.privilege_type, " + bool_expr("a.is_grantable") + " "
            "FROM pg_catalog.pg_class c "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a "
            "LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = a.grantee "
            "WHERE n.nspname = 'mall' AND c.relkind = 'r'"
        )
    )
    column_grants = sorted(
        (r[0], r[1], r[2], r[3], r[4])
        for r in query(
            "SELECT c.relname, att.attname, "
            "CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(gr.rolname, '<unknown>') END, "
            "a.privilege_type, " + bool_expr("a.is_grantable") + " "
            "FROM pg_catalog.pg_attribute att "
            "JOIN pg_catalog.pg_class c ON c.oid = att.attrelid "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a "
            "LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = a.grantee "
            "WHERE n.nspname = 'mall' AND c.relkind = 'r' AND att.attnum > 0 "
            "  AND NOT att.attisdropped"
        )
    )
    indexes = sorted(
        (r[0], normalize_sql(r[1]), r[2], r[3], r[4], r[5])
        for r in query(
            "SELECT tc.relname || '.' || ic.relname, pg_catalog.pg_get_indexdef(i.indexrelid), "
            + bool_expr("i.indisunique") + ", " + bool_expr("i.indisprimary") + ", "
            + bool_expr("i.indisvalid") + ", " + bool_expr("i.indisready") + " "
            "FROM pg_catalog.pg_index i "
            "JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid "
            "JOIN pg_catalog.pg_class tc ON tc.oid = i.indrelid "
            "JOIN pg_catalog.pg_namespace n ON n.oid = tc.relnamespace "
            "WHERE n.nspname = 'mall' AND tc.relkind = 'r'"
        )
    )
    triggers = sorted(
        (r[0], r[1], normalize_sql(r[2]))
        for r in query(
            "SELECT c.relname || '.' || t.tgname, t.tgenabled::text, "
            "pg_catalog.pg_get_triggerdef(t.oid) FROM pg_catalog.pg_trigger t "
            "JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid "
            "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = 'mall' AND NOT t.tgisinternal"
        )
    )
    functions = sorted(
        (r[0], r[1], normalize_sql(r[2]))
        for r in query(
            "SELECT p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', "
            "r.rolname, pg_catalog.pg_get_functiondef(p.oid) FROM pg_catalog.pg_proc p "
            "JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace "
            "JOIN pg_catalog.pg_roles r ON r.oid = p.proowner WHERE n.nspname = 'mall'"
        )
    )
    function_grants = sorted(
        (r[0], r[1], r[2], r[3])
        for r in query(
            "SELECT p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', "
            "CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(gr.rolname, '<unknown>') END, "
            "a.privilege_type, " + bool_expr("a.is_grantable") + " "
            "FROM pg_catalog.pg_proc p "
            "JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace "
            "CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) a "
            "LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = a.grantee WHERE n.nspname = 'mall'"
        )
    )
    schema_grants = sorted(
        (r[0], r[1], r[2], r[3])
        for r in query(
            "SELECT n.nspname, "
            "CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(gr.rolname, '<unknown>') END, "
            "a.privilege_type, " + bool_expr("a.is_grantable") + " "
            "FROM pg_catalog.pg_namespace n "
            "CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a "
            "LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = a.grantee WHERE n.nspname = 'mall'"
        )
    )
    default_acls = sorted(
        (r[0], r[1], r[2], r[3])
        for r in query(
            "SELECT r.rolname, coalesce(n.nspname, '-'), d.defaclobjtype::text, "
            "coalesce((SELECT pg_catalog.string_agg("
            "coalesce(gr.rolname, 'PUBLIC') || ':' || x.privilege_type || ':' || "
            + bool_expr("x.is_grantable")
            + ", ',' ORDER BY coalesce(gr.rolname, 'PUBLIC'), x.privilege_type, x.is_grantable) "
            "FROM pg_catalog.aclexplode(d.defaclacl) AS x "
            "LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = x.grantee), '-') "
            "FROM pg_catalog.pg_default_acl d "
            "JOIN pg_catalog.pg_roles r ON r.oid = d.defaclrole "
            "LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace"
        )
    )
    role_memberships = sorted(
        (r[0], r[1], r[2], r[3], r[4], r[5])
        for r in query(
            "SELECT gr.rolname, mr.rolname, gor.rolname, " + bool_expr("am.admin_option") + ", "
            + bool_expr("am.inherit_option") + ", " + bool_expr("am.set_option") + " "
            "FROM pg_catalog.pg_auth_members am "
            "JOIN pg_catalog.pg_roles gr ON gr.oid = am.roleid "
            "JOIN pg_catalog.pg_roles mr ON mr.oid = am.member "
            "JOIN pg_catalog.pg_roles gor ON gor.oid = am.grantor ORDER BY 1, 2, 3, 4, 5, 6"
        )
        if not (
            is_system_predefined_role(r[0]) and is_system_predefined_role(r[1])
        )
    )

    table_count = len(tables)
    if len(table_owners) != table_count:
        raise SystemExit("regenerate_expected_catalog: table owner count mismatch")

    lines: list[str] = [
        "# mall verify 目录基线 v4（表/owner / 列定义 / 约束 / 策略 / 索引 / 触发器 / 函数 / RLS / ACL / 全非系统角色与属性 / 成员关系）",
        "# 生成方式：只读脚本 db/verify/regenerate_expected_catalog.py 在 PostgreSQL 17 用测试超级用户执行 0001 与 0002 迁移后导出（会话 search_path=pg_catalog）",
        f"# 口径：{table_count} 表 / {len(columns)} 列 / {len(constraints)} 约束 / {len(policies)} 策略 / {len(indexes)} 索引 / {len(triggers)} 触发器 / {len(functions)} 函数 / {len(function_grants)} 函数授权 / {len(roles)} 角色（全部非系统角色，含基线属主角色与 0002 的应用连接角色 mall_app） / {table_count} 表 RLS+FORCE / {len(table_grants)} 表级授权 / {len(column_grants)} 列级授权 / {len(schema_grants)} schema 授权 / {len(default_acls)} default ACL / {len(role_memberships)} 角色成员关系",
        "# 注意：本文件格式已由 I0-04 v4 扩展（N-2 全非系统角色+全部属性/成员关系选项、N-3 自动成员关系规则）；I1-02（迁移 0002）新增应用连接角色 mall_app、7 条 mall_* → mall_app 成员关系基线与 grantor 环境归一规则；待 DBA-01 复核。",
        "# owner 别名口径（I0-04 v4 N-1）：仅当基线全部对象（70 表/20 函数/schema mall）属主一致且 live 全部对象属主一致等于同一个非应用角色（且非预置系统角色）时启用；映射后用 owner 哨兵逐条精确比对表级/列级/函数/schema ACL（含 owner 显式 ACL），不以计数中性放行。",
        "# 角色口径（I0-04 v4 N-2）：记录全部非预置系统角色（名称 + LOGIN/SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION/INHERIT/CONNLIMIT/VALID UNTIL）；预置 pg_* 角色以显式白名单排除；跨环境验证时基线属主角色与 live 初始超级用户/统一属主/验证连接角色按环境角色规则对应，其余角色严格逐项比对。mall_app 为 0002 创建的应用连接角色（LOGIN、无口令；口令与 rolconfig 不纳入基线）。",
        "# 成员关系口径（I0-04 v4 N-2/N-3 + I1-02）：记录全部 role 或 member 为非预置系统角色的 pg_auth_members（role/member/grantor/admin_option/inherit_option/set_option）。基线含 0002 建立的 7 条 mall_* → mall_app（admin_option=false、inherit_option=false、set_option=true）；role/member 与三个选项逐条严格比对，grantor 仅允许“基线 grantor=基线属主且 live grantor 为合法环境角色（初始超级用户/verify 连接角色/统一属主）”这一种差异，多余、缺失、选项变化一律 exit 3。仅当低权限 CREATEROLE 执行者（owner=执行者且非超级用户）严格满足“恰好 8 条 mall_* → 执行者（0001 的 7 个业务角色 + 0002 的 mall_app）、inherit_option=false、set_option=false、grantor=初始超级用户且 admin_option=true（或兼容 DBA 描述：grantor=执行者且 admin_option=false）”时允许该自动成员关系。",
        "# 规范化口径：仅折叠 SQL 字面量外空白；单引号/E 字符串、双引号标识符、dollar-quoted 函数体内部空白原样保留；字段转义 \\\\ \\n \\r \\t；空表达式为 -；角色 VALID UNTIL 为空为 -（UTC ISO8601）。",
        "# 覆盖范围：mall schema 普通表（relkind='r'）列表/属主/列定义/约束/策略/RLS/ACL、索引、触发器、函数定义与属主/ACL、schema mall 授权、pg_default_acl、全部非系统角色与涉及非系统角色的成员关系。",
        "# 不覆盖项（N-4 仅声明，登记后续项本轮不实现）：mall 内视图/序列（relkind<>'r'）、其它 schema 的表与对象、新建 schema、扩展（pg_extension）、角色密码/rolconfig/注释等其他属性（N-2 已列出的角色属性除外）、行级安全表达式外的对象安全属性等；请勿将本清单视为 PostgreSQL 实例全量安全基线。",
        f"tables\t{table_count}",
        f"table_owners\t{len(table_owners)}",
        f"schemas\t{len(schemas)}",
        f"columns\t{len(columns)}",
        f"roles\t{len(roles)}",
        f"rls_enabled\t{table_count}",
        f"rls_forced\t{table_count}",
        f"constraints\t{len(constraints)}",
        f"policies\t{len(policies)}",
        f"table_grants\t{len(table_grants)}",
        f"column_grants\t{len(column_grants)}",
        f"indexes\t{len(indexes)}",
        f"triggers\t{len(triggers)}",
        f"functions\t{len(functions)}",
        f"function_grants\t{len(function_grants)}",
        f"schema_grants\t{len(schema_grants)}",
        f"default_acls\t{len(default_acls)}",
        f"role_memberships\t{len(role_memberships)}",
    ]
    for (
        name,
        can_login,
        superuser,
        bypass_rls,
        create_role,
        create_db,
        replicate,
        inherit,
        conn_limit,
        valid_until,
    ) in roles:
        lines.append(
            "\t".join([
                "role", esc(name), can_login, superuser, bypass_rls, create_role, create_db,
                replicate, inherit, conn_limit, esc(valid_until),
            ])
        )
    for name in tables:
        lines.append("\t".join(["table", esc(name)]))
    for table, owner in table_owners:
        lines.append("\t".join(["table_owner", esc(table), esc(owner)]))
    for schema, owner in schemas:
        lines.append("\t".join(["schema", esc(schema), esc(owner)]))
    for key, type_name, not_null, default_expr in columns:
        lines.append(
            "\t".join(["column", esc(key), esc(type_name), not_null, expr_field(default_expr)])
        )
    for key, kind, definition in constraints:
        lines.append("\t".join(["constraint", esc(key), esc(kind), esc(definition)]))
    for key, permissive, command, roles_str, using_expr, with_check in policies:
        lines.append(
            "\t".join([
                "policy", esc(key), esc(permissive), esc(command), esc(roles_str),
                expr_field(using_expr), expr_field(with_check),
            ])
        )
    for table, grantee, privilege, grantable in table_grants:
        lines.append(
            "\t".join(["table_grant", esc(table), esc(grantee), esc(privilege), grantable])
        )
    for table, column, grantee, privilege, grantable in column_grants:
        lines.append(
            "\t".join([
                "column_grant", esc(table), esc(column), esc(grantee), esc(privilege), grantable,
            ])
        )
    for key, definition, unique, primary, valid, ready in indexes:
        lines.append(
            "\t".join([
                "index", esc(key), esc(definition), unique, primary, valid, ready,
            ])
        )
    for key, enabled, definition in triggers:
        lines.append("\t".join(["trigger", esc(key), esc(enabled), esc(definition)]))
    for key, owner, definition in functions:
        lines.append("\t".join(["function", esc(key), esc(owner), esc(definition)]))
    for function, grantee, privilege, grantable in function_grants:
        lines.append(
            "\t".join([
                "function_grant", esc(function), esc(grantee), esc(privilege), grantable,
            ])
        )
    for schema, grantee, privilege, grantable in schema_grants:
        lines.append(
            "\t".join(["schema_grant", esc(schema), esc(grantee), esc(privilege), grantable])
        )
    for role, namespace, objtype, entries in default_acls:
        lines.append(
            "\t".join([
                "default_acl", esc(role), esc(namespace), esc(objtype), esc(entries),
            ])
        )
    for role, member, grantor, admin_option, inherit_option, set_option in role_memberships:
        lines.append(
            "\t".join([
                "role_membership", esc(role), esc(member), esc(grantor), admin_option,
                inherit_option, set_option,
            ])
        )

    sys.stdout.write("\n".join(lines) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
