#!/usr/bin/env python3
"""校验 02-OpenAPI-I1.json 是 BL-1 原件的忠实 I1 子集（只读校验，不写文件）。

用法:
    python3 tools/check_i1_subset.py <BL-1 目录> <I1 子集 json> [清单 json]

校验项（任一不满足即非零退出，fail-closed）:
  1. 范围：子集路径+方法集合 == Plan/Operations.csv 中「最早页面轮次 == I1」的操作集合。
  2. 忠实：每个操作对象与 BL-1 原件逐字段深度相等（含 x-access/x-permission/x-rules）。
  3. 自洽：子集内所有 $ref 都能在子集 components 内解析；无悬空引用。
  4. 计数：operations/paths/schemas/parameters/responses 与清单、x-i1-subset 一致。
  5. 元数据：openapi 版本、info.version、servers 与原件一致；根对象只多出 x-i1-subset。
退出码: 0 通过；1 校验失败；2 输入缺失或无法解析。
"""
import csv
import json
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 3:
        print("用法: check_i1_subset.py <BL-1 目录> <I1 子集 json> [清单 json]", file=sys.stderr)
        raise SystemExit(2)
    bl1 = Path(sys.argv[1])
    subset_file = Path(sys.argv[2])
    manifest_file = Path(sys.argv[3]) if len(sys.argv) > 3 else None

    spec_file = bl1 / "B2B-OpenAPI.json"
    ops_file = bl1.parent / "Plan" / "Operations.csv"
    for f in (spec_file, ops_file, subset_file):
        if not f.is_file():
            print(f"check_i1_subset: 缺少输入文件 {f}", file=sys.stderr)
            raise SystemExit(2)

    spec = json.loads(spec_file.read_text(encoding="utf-8"))
    subset = json.loads(subset_file.read_text(encoding="utf-8"))
    with ops_file.open(encoding="utf-8-sig", newline="") as fh:
        wanted = {(r["方法"], r["路径（相对 /api/v1）"]): r["operationId"]
                  for r in csv.DictReader(fh) if r["最早页面轮次"] == "I1"}

    errors: list[str] = []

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

    # 3 自洽引用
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

    # 4 计数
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
    if manifest_file is not None:
        if not manifest_file.is_file():
            print(f"check_i1_subset: 缺少清单 {manifest_file}", file=sys.stderr)
            raise SystemExit(2)
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        for key, value in counts.items():
            if manifest.get("counts", {}).get(key) != value:
                errors.append(f"清单 counts.{key}={manifest.get('counts', {}).get(key)} 与实际 {value} 不一致")
        listed = {(o["method"], o["path"]) for o in manifest.get("operations", [])}
        if listed != set(got):
            errors.append("清单 operations 与子集操作集合不一致")

    # 5 元数据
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
          f"responses={counts['responses']}")


if __name__ == "__main__":
    main()
