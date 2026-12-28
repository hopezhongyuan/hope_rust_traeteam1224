#!/usr/bin/env python3
"""从 BL-1 原件抽取 I1 子集 OpenAPI（只读抽取 + 已登记覆盖，零未登记改写）。

用法:
    python3 tools/build_i1_openapi.py <BL-1 目录> <输出 json> <清单 json> <覆盖 json>

规则:
  1. 范围来自 Plan/Operations.csv 中「最早页面轮次 == I1」的操作（方法 + 路径）。
  2. 先按 <覆盖 json> 对 BL-1 原件施加已登记偏离（Q-30 等），再抽取；
     未登记的偏离不可能进入产物。
  3. 每个操作对象按（覆盖后的）BL-1 原样深拷贝，保留 x-access / x-permission / x-rules 等扩展。
  4. components 只保留被引用到的 parameters / responses / schemas（含传递闭包）。
  5. 除已登记覆盖外不新增、不删除、不改写任何字段；仅在根对象追加 x-i1-subset 元数据。
退出码: 0 成功；2 参数、输入缺失或覆盖施加失败（fail-closed）。
"""
import csv
import json
import sys
from pathlib import Path

import i1_overrides


def fail(msg: str) -> None:
    print(f"build_i1_openapi: {msg}", file=sys.stderr)
    raise SystemExit(2)


def collect_refs(node, out: set) -> None:
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str) and value.startswith("#/components/"):
                out.add(value)
            else:
                collect_refs(value, out)
    elif isinstance(node, list):
        for value in node:
            collect_refs(value, out)


def main() -> None:
    if len(sys.argv) != 5:
        fail("用法: build_i1_openapi.py <BL-1 目录> <输出 json> <清单 json> <覆盖 json>")
    bl1 = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    manifest_path = Path(sys.argv[3])
    overrides_path = Path(sys.argv[4])

    spec_file = bl1 / "B2B-OpenAPI.json"
    ops_file = bl1.parent / "Plan" / "Operations.csv"
    for f in (spec_file, ops_file, overrides_path):
        if not f.is_file():
            fail(f"缺少输入文件: {f}")

    raw_spec = json.loads(spec_file.read_text(encoding="utf-8"))
    try:
        overrides_doc = i1_overrides.load(overrides_path)
        spec, applied = i1_overrides.apply(raw_spec, overrides_doc)
    except i1_overrides.OverrideError as exc:
        fail(str(exc))
    override_ids = i1_overrides.ids(overrides_doc)
    with ops_file.open(encoding="utf-8-sig", newline="") as fh:
        rows = [r for r in csv.DictReader(fh) if r["最早页面轮次"] == "I1"]
    if not rows:
        fail("Operations.csv 中没有 I1 操作")

    wanted = {(r["方法"], r["路径（相对 /api/v1）"]): r["operationId"] for r in rows}

    paths = {}
    included = []
    for path, item in spec["paths"].items():
        keep = {}
        for method, op in item.items():
            key = (method.upper(), path)
            if key in wanted:
                if op.get("operationId") != wanted[key]:
                    fail(f"operationId 不一致: {key} -> {op.get('operationId')} != {wanted[key]}")
                keep[method] = op
                included.append({"method": method.upper(), "path": path,
                                 "operationId": op["operationId"],
                                 "x_access": op.get("x-access"),
                                 "x_permission": op.get("x-permission"),
                                 "x_rules": op.get("x-rules", [])})
        if keep:
            paths[path] = keep

    found = {(i["method"], i["path"]) for i in included}
    missing = sorted(set(wanted) - found)
    if missing:
        fail(f"BL-1 OpenAPI 缺少以下 I1 操作: {missing}")

    comp_refs: set = set()
    collect_refs(paths, comp_refs)

    components = {}
    src_params = spec["components"].get("parameters", {})
    src_resps = spec["components"].get("responses", {})
    src_schemas = spec["components"].get("schemas", {})

    # 统一工作表：parameters / responses / schemas 三类引用一并求传递闭包，
    # 避免 Error4xx -> Problem -> details(Preview|StockConflict) 这类间接引用被漏掉。
    pending = set(comp_refs)
    while pending:
        ref = pending.pop()
        if not ref.startswith("#/components/"):
            fail(f"未处理的引用: {ref}")
        kind, _, name = ref[len("#/components/"):].partition("/")
        if kind not in ("parameters", "responses", "schemas"):
            fail(f"未处理的组件类别: {ref}")
        bucket = components.setdefault(kind, {})
        if name in bucket:
            continue
        source = {"parameters": src_params, "responses": src_resps, "schemas": src_schemas}[kind]
        if name not in source:
            fail(f"components.{kind} 缺少 {name}")
        bucket[name] = source[name]
        collect_refs(source[name], pending)

    for kind in ("parameters", "responses", "schemas"):
        if kind in components:
            components[kind] = {k: components[kind][k] for k in sorted(components[kind])}

    # 固定 components 的键顺序，保证重复构建字节一致（工作表是集合，遍历顺序不稳定）
    # securitySchemes 4 个全部保留（体积小且避免误删）
    ordered_components = {}
    for kind in ("parameters", "responses", "schemas"):
        if kind in components:
            ordered_components[kind] = components[kind]
    ordered_components["securitySchemes"] = spec["components"]["securitySchemes"]
    components = ordered_components

    used_tags = []
    seen = set()
    for op in [op for item in paths.values() for op in item.values()]:
        for tag in op.get("tags", []):
            if tag not in seen:
                seen.add(tag)
                used_tags.append(tag)
    tags = [t for t in spec.get("tags", []) if t.get("name") in seen]

    subset = {
        "openapi": spec["openapi"],
        "info": {
            "title": spec["info"]["title"],
            "version": spec["info"]["version"],
            "description": spec["info"]["description"],
        },
        "servers": spec["servers"],
        "tags": tags,
        "paths": paths,
        "components": components,
        "x-i1-subset": {
            "source": "BL-1 / B2B-OpenAPI.json (OpenAPI 3.1.0, info.version 1.1.0)",
            "scope": "Plan/Operations.csv 中「最早页面轮次 == I1」的 56 个操作",
            "extraction": "只读深拷贝；除 02-OpenAPI-I1.overrides.json 登记的偏离外，未新增/删除/改写任何字段、枚举、示例或扩展",
            "overrides": ", ".join(override_ids),
            "operations": len(included),
            "paths": len(paths),
            "schemas": len(components.get("schemas", {})),
            "parameters": len(components.get("parameters", {})),
            "responses": len(components.get("responses", {})),
        },
    }

    out_path.write_text(json.dumps(subset, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    manifest = {
        "source_spec": str(spec_file),
        "source_operations_csv": str(ops_file),
        "openapi": spec["openapi"],
        "info_version": spec["info"]["version"],
        "counts": subset["x-i1-subset"],
        "overrides": {
            "file": str(overrides_path),
            "ids": override_ids,
            "applied": applied,
            "total_matches": sum(item["matches"] for item in applied),
        },
        "operations": sorted(included, key=lambda x: (x["path"], x["method"])),
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"operations={len(included)} paths={len(paths)} "
          f"schemas={len(components.get('schemas', {}))} "
          f"parameters={len(components.get('parameters', {}))} "
          f"responses={len(components.get('responses', {}))} "
          f"overrides={len(override_ids)}")


if __name__ == "__main__":
    main()
