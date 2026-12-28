#!/usr/bin/env python3
"""渲染 02-接口清单.md（只读：读 I1 子集 OpenAPI + 02-接口实现约束.json）。

用法:
    python3 tools/render_endpoint_table.py <I1 子集 json> <实现约束 json> <输出 md>

校验（fail-closed）:
  - 子集内每个 operationId 必须有实现约束条目，且不得有多余条目。
退出码: 0 成功；1 校验失败；2 输入缺失。
"""
import json
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 4:
        print("用法: render_endpoint_table.py <子集 json> <约束 json> <输出 md>", file=sys.stderr)
        raise SystemExit(2)
    subset_file, cons_file, out_file = (Path(p) for p in sys.argv[1:4])
    for f in (subset_file, cons_file):
        if not f.is_file():
            print(f"render_endpoint_table: 缺少输入 {f}", file=sys.stderr)
            raise SystemExit(2)

    subset = json.loads(subset_file.read_text(encoding="utf-8"))
    cons = json.loads(cons_file.read_text(encoding="utf-8"))
    ann = cons["operations"]

    ops = []
    for path, item in subset["paths"].items():
        for method, op in item.items():
            ops.append((path, method.upper(), op))
    ops.sort(key=lambda x: (x[0], x[1]))

    ids = {op["operationId"] for _, _, op in ops}
    errors = []
    for oid in sorted(ids - set(ann)):
        errors.append(f"缺少实现约束: {oid}")
    for oid in sorted(set(ann) - ids):
        errors.append(f"实现约束指向不存在的操作: {oid}")
    if errors:
        for e in errors:
            print(f"FAIL {e}", file=sys.stderr)
        raise SystemExit(1)

    def param_names(op):
        out = []
        for p in op.get("parameters", []):
            if "$ref" in p:
                name = p["$ref"].split("/")[-1]
                out.append({"Cursor": "cursor", "Limit": "limit", "Idem": "Idempotency-Key",
                            "CSRF": "X-CSRF-Token", "Match": "If-Match"}.get(name, name))
            else:
                out.append(f"{p['name']}{'' if p.get('required') else '?'}")
        return out

    def body_name(op):
        rb = op.get("requestBody")
        if not rb:
            return "—"
        for ct, c in rb.get("content", {}).items():
            s = c.get("schema", {})
            name = s.get("$ref", "").split("/")[-1] if "$ref" in s else "内联"
            return f"`{name}`（{ct}）"
        return "—"

    def success(op):
        out = []
        for code, r in op.get("responses", {}).items():
            if code.startswith("2"):
                if "$ref" in r:
                    out.append(f"{code} {r['$ref'].split('/')[-1]}")
                else:
                    sch = r.get("content", {}).get("application/json", {}).get("schema", {})
                    name = sch.get("$ref", "").split("/")[-1] if "$ref" in sch else "内联"
                    hdr = ",".join(r.get("headers", {}).keys())
                    out.append(f"{code} `{name}`" + (f"（头：{hdr}）" if hdr else ""))
        return "；".join(out)

    lines = []
    lines.append("# I1 接口清单（56 个操作）")
    lines.append("")
    lines.append("| 项 | 内容 |")
    lines.append("|---|---|")
    lines.append("| 生成方式 | `tools/render_endpoint_table.py` 由 `02-OpenAPI-I1.json` + `02-接口实现约束.json` 渲染，禁止手改 |")
    lines.append("| 契约版本 | I1 契约冻结版 v1.0（2026-12-28） |")
    lines.append("| 契约来源 | BL-1 `B2B-OpenAPI.json`（OpenAPI 3.1.0，info.version 1.1.0）只读抽取；相对 BL-1 的偏离全部登记在 `02-OpenAPI-I1.overrides.json`（OV-01…OV-03，Q-30） |")
    lines.append("| 范围依据 | `Plan/Operations.csv` 中「最早页面轮次 == I1」的 56 个操作 |")
    lines.append("| 前缀 | 所有路径相对 `/api/v1`（OpenAPI `servers=[{url:/api/v1}]`） |")
    lines.append("| 错误响应 | 每个操作统一声明 400/401/403/404/409/422/429/503（`components.responses.Error4xx`），错误体为 `Problem` |")
    lines.append("| 幂等 | 除 `POST /auth/logout` 外，所有已登录写操作必须带 16–128 位 `Idempotency-Key`；`DELETE` 另带 `If-Match` |")
    lines.append("")
    lines.append("## 1　按端与权限分组")
    lines.append("")
    groups: dict[str, list] = {}
    for path, method, op in ops:
        groups.setdefault(op.get("x-access", "未标注"), []).append((path, method, op))
    for access in sorted(groups):
        items = groups[access]
        lines.append(f"### x-access = `{access}`（{len(items)} 个）")
        lines.append("")
        lines.append("| 方法 | 路径 | operationId | x-permission | x-rules |")
        lines.append("|---|---|---|---|---|")
        for path, method, op in sorted(items, key=lambda x: (x[0], x[1])):
            lines.append(f"| {method} | `{path}` | `{op['operationId']}` | "
                         f"`{op.get('x-permission') or '—'}` | "
                         f"{'、'.join(op.get('x-rules') or []) or '—'} |")
        lines.append("")

    lines.append("## 2　逐操作契约与实现约束")
    lines.append("")
    lines.append("说明：`参数` 中带 `?` 为可选；`DB 角色` 为该操作必须使用的数据库角色（见 01-模块边界.md §6 授权矩阵）；"
                 "`RLS 上下文` 为事务内必须 `set_config` 的 `app.*` 变量；`Q-xx` 指向 05-待确认清单.md——"
                 "P0（11 项）与 P1（14 项）已于 2026-12-28 冻结，P2（5 项）仍待定。")
    lines.append("")
    for path, method, op in ops:
        oid = op["operationId"]
        a = ann[oid]
        lines.append(f"### {method} `{path}` — `{oid}`")
        lines.append("")
        lines.append("| 项 | 内容 |")
        lines.append("|---|---|")
        lines.append(f"| 业务动作 | {op.get('summary', '')} |")
        lines.append(f"| 鉴权 | security={json.dumps(op.get('security'), ensure_ascii=False)}；x-access=`{op.get('x-access')}`；"
                     f"x-permission=`{op.get('x-permission') or '—'}` |")
        lines.append(f"| 参数 | {'、'.join(param_names(op)) or '—'} |")
        lines.append(f"| 请求体 | {body_name(op)} |")
        lines.append(f"| 成功响应 | {success(op)} |")
        lines.append(f"| 幂等键 | {a['idempotency']} |")
        lines.append(f"| CSRF / Origin | {a['csrf']} |")
        lines.append(f"| DB 角色（读） | {a['db_role_read']} |")
        lines.append(f"| DB 角色（写） | {a['db_role_write'] or '—'} |")
        lines.append(f"| RLS 上下文 | {'、'.join(a['rls_context']) or '—'} |")
        lines.append(f"| 事务范围 | {a['transaction']} |")
        lines.append(f"| 关键错误码 | {'、'.join(a['key_errors']) or '—'} |")
        for note in a.get("notes", []):
            lines.append(f"| 约束 | {note} |")
        if a.get("decisions"):
            lines.append(f"| 决策（见 05-待确认清单.md） | {'、'.join(a['decisions'])} |")
        lines.append("")

    out_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"render_endpoint_table: OK operations={len(ops)} -> {out_file}")


if __name__ == "__main__":
    main()
