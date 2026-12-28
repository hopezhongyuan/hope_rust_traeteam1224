#!/usr/bin/env python3
"""校验 02-OpenAPI-I1.json 是 BL-1 原件（+ 已登记覆盖）的忠实 I1 子集（只读校验，不写文件）。

用法:
    python3 tools/check_i1_subset.py <BL-1 目录> <I1 子集 json> <清单 json> <覆盖 json>

校验项（任一不满足即非零退出，fail-closed）:
  1. 范围：子集路径+方法集合 == Plan/Operations.csv 中「最早页面轮次 == I1」的操作集合。
  2. 忠实：每个操作对象与 BL-1 原件逐字段深度相等（含 x-access/x-permission/x-rules）。
  3. 组件忠实：子集 components 的每个条目与 BL-1 原件深度相等（含覆盖后的 Problem/Ack/响应头）。
  4. 自洽：子集内所有 $ref 都能在子集 components 内解析；无悬空引用。
  5. 计数：operations/paths/schemas/parameters/responses 与清单、x-i1-subset 一致。
  6. 覆盖：覆盖文件可施加（命中数与 before 全部匹配），且清单与 x-i1-subset 登记的覆盖一致。
  7. 元数据：openapi 版本、info.version、servers 与原件一致；根对象只多出 x-i1-subset。
退出码: 0 通过；1 校验失败；2 输入缺失或无法解析。
"""
import csv
import json
import sys
from pathlib import Path

import i1_overrides


def main() -> None:
    if len(sys.argv) != 5:
        print("用法: check_i1_subset.py <BL-1 目录> <I1 子集 json> <清单 json> <覆盖 json>",
              file=sys.stderr)
        raise SystemExit(2)
    bl1 = Path(sys.argv[1])
    subset_file = Path(sys.argv[2])
    manifest_file = Path(sys.argv[3])
    overrides_file = Path(sys.argv[4])

    spec_file = bl1 / "B2B-OpenAPI.json"
    ops_file = bl1.parent / "Plan" / "Operations.csv"
    for f in (spec_file, ops_file, subset_file, manifest_file, overrides_file):
        if not f.is_file():
            print(f"check_i1_subset: 缺少输入文件 {f}", file=sys.stderr)
            raise SystemExit(2)

    raw_spec = json.loads(spec_file.read_text(encoding="utf-8"))
    subset = json.loads(subset_file.read_text(encoding="utf-8"))
    manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    with ops_file.open(encoding="utf-8-sig", newline="") as fh:
        wanted = {(r["方法"], r["路径（相对 /api/v1）"]): r["operationId"]
                  for r in csv.DictReader(fh) if r["最早页面轮次"] == "I1"}

    errors: list[str] = []

    # 6 覆盖施加（必须先成功，后续忠实性比对才对「覆盖后的 BL-1」进行）
    try:
        overrides_doc = i1_overrides.load(overrides_file)
        spec, applied = i1_overrides.apply(raw_spec, overrides_doc)
    except i1_overrides.OverrideError as exc:
        print(f"FAIL 覆盖无法施加: {exc}", file=sys.stderr)
        print("check_i1_subset: 1 项失败", file=sys.stderr)
        raise SystemExit(1)
    override_ids = i1_overrides.ids(overrides_doc)

    # 1 + 2 范围与忠实性
    got: dict[tuple[str, str], str] = {}
    for path, item in subset["paths"].items():
        for method, op in item.items():
            got[(method.upper(), path)] = op.get("operationId")
            src = spec["paths"].get(path, {}).get(method)
            if src is None:
                errors.append(f"子集出现 BL-1 不存在的操作: {method.upper()} {path}")
            elif src != op:
                errors.append(f"操作与 BL-1 不一致（字段被改写）: {method.upper()} {path}")
    for key, oid in wanted.items():
        if key not in got:
            errors.append(f"子集缺少 I1 操作: {key[0]} {key[1]} ({oid})")
        elif got[key] != oid:
            errors.append(f"operationId 不一致: {key} -> {got[key]} != {oid}")
    for key in got:
        if key not in wanted:
            errors.append(f"子集包含非 I1 操作: {key[0]} {key[1]}")

    # 3 组件忠实性
    src_components = spec.get("components", {})
    sub_components = subset.get("components", {})
    for kind in ("parameters", "responses", "schemas", "securitySchemes"):
        sub_bucket = sub_components.get(kind, {})
        src_bucket = src_components.get(kind, {})
        for name, obj in sub_bucket.items():
            if name not in src_bucket:
                errors.append(f"子集 components.{kind}.{name} 在 BL-1 中不存在")
            elif src_bucket[name] != obj:
                errors.append(f"components.{kind}.{name} 与 BL-1（+已登记覆盖）不一致")
    if sub_components.get("securitySchemes") != src_components.get("securitySchemes"):
        errors.append("securitySchemes 与 BL-1 不一致")
    extra_kinds = set(sub_components) - {"parameters", "responses", "schemas", "securitySchemes"}
    if extra_kinds:
        errors.append(f"子集 components 出现未登记的类别: {sorted(extra_kinds)}")

    # 4 自洽引用
    def walk(node, where: str) -> None:
        if isinstance(node, dict):
            for k, v in node.items():
                if k == "$ref" and isinstance(v, str):
                    if not v.startswith("#/components/"):
                        errors.append(f"非法引用 {v} @ {where}")
                        continue
                    kind, _, name = v[len("#/components/"):].partition("/")
                    if name not in subset.get("components", {}).get(kind, {}):
                        errors.append(f"悬空引用 {v} @ {where}")
                else:
                    walk(v, f"{where}/{k}")
        elif isinstance(node, list):
            for i, v in enumerate(node):
                walk(v, f"{where}[{i}]")

    walk(subset["paths"], "paths")
    walk(subset.get("components", {}), "components")

    # 5 计数
    counts = {
        "operations": sum(len(item) for item in subset["paths"].values()),
        "paths": len(subset["paths"]),
        "schemas": len(subset.get("components", {}).get("schemas", {})),
        "parameters": len(subset.get("components", {}).get("parameters", {})),
        "responses": len(subset.get("components", {}).get("responses", {})),
    }
    meta = subset.get("x-i1-subset", {})
    for key, value in counts.items():
        if meta.get(key) != value:
            errors.append(f"x-i1-subset.{key}={meta.get(key)} 与实际 {value} 不一致")
        if manifest.get("counts", {}).get(key) != value:
            errors.append(f"清单 counts.{key}={manifest.get('counts', {}).get(key)} 与实际 {value} 不一致")
    listed = {(o["method"], o["path"]) for o in manifest.get("operations", [])}
    if listed != set(got):
        errors.append("清单 operations 与子集操作集合不一致")

    # 6 覆盖登记一致性
    if meta.get("overrides") != ", ".join(override_ids):
        errors.append(f"x-i1-subset.overrides={meta.get('overrides')!r} 与覆盖文件 {override_ids} 不一致")
    manifest_overrides = manifest.get("overrides", {})
    if manifest_overrides.get("ids") != override_ids:
        errors.append("清单 overrides.ids 与覆盖文件不一致")
    if manifest_overrides.get("applied") != applied:
        errors.append("清单 overrides.applied 与实际施加结果不一致")
    if manifest_overrides.get("total_matches") != sum(item["matches"] for item in applied):
        errors.append("清单 overrides.total_matches 与实际施加结果不一致")

    # 7 元数据
    if subset.get("openapi") != spec.get("openapi"):
        errors.append("openapi 版本与原件不一致")
    if subset.get("info", {}).get("version") != spec.get("info", {}).get("version"):
        errors.append("info.version 与原件不一致")
    if subset.get("servers") != spec.get("servers"):
        errors.append("servers 与原件不一致")
    extra_root = set(subset) - set(spec) - {"x-i1-subset"}
    if extra_root:
        errors.append(f"根对象出现原件没有的键: {sorted(extra_root)}")

    if errors:
        for e in errors:
            print(f"FAIL {e}", file=sys.stderr)
        print(f"check_i1_subset: {len(errors)} 项失败", file=sys.stderr)
        raise SystemExit(1)

    print(f"check_i1_subset: OK operations={counts['operations']} paths={counts['paths']} "
          f"schemas={counts['schemas']} parameters={counts['parameters']} "
          f"responses={counts['responses']} overrides={len(override_ids)} "
          f"override_matches={sum(item['matches'] for item in applied)}")


if __name__ == "__main__":
    main()
