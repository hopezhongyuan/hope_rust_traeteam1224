#!/usr/bin/env python3
"""校验 mocks/ 固定样例符合 I1 契约（只读，不写文件）。

用法:
    python3 tools/check_mocks.py <I1 子集 json> <mocks 目录> <错误码表 md> [实现约束 json]

校验项（fail-closed）:
  1. mocks/index.json 覆盖 mocks/ 下全部 JSON（除 index.json），且条目文件都存在。
  2. 每个样例按其 schema（I1 子集 components.schemas）校验：type / required /
     additionalProperties / properties / items / enum / const / pattern /
     minLength / maxLength / minimum / maximum / maxProperties / format / oneOf / $ref。
  3. 错误样例的 code 必须出现在 03-错误码表.md 的码表中。
  4. 02-接口实现约束.json 中每个 key_errors 码必须在码表中（给出该参数时）。
退出码: 0 通过；1 校验失败；2 输入缺失。
"""
import json
import re
import sys
from pathlib import Path

UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
DT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
URI_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")


class Ctx:
    def __init__(self, schemas):
        self.schemas = schemas
        self.errors: list[str] = []


def resolve(ctx: Ctx, schema):
    if isinstance(schema, dict) and "$ref" in schema:
        name = schema["$ref"].split("/")[-1]
        if name not in ctx.schemas:
            ctx.errors.append(f"悬空 $ref: {schema['$ref']}")
            return {}
        return ctx.schemas[name]
    return schema


def validate(ctx: Ctx, value, schema, where: str) -> None:
    schema = resolve(ctx, schema)
    if not isinstance(schema, dict) or not schema:
        return

    if "oneOf" in schema:
        matched = 0
        sub_errors = []
        for option in schema["oneOf"]:
            probe = Ctx(ctx.schemas)
            validate(probe, value, option, where)
            if not probe.errors:
                matched += 1
            else:
                sub_errors.extend(probe.errors)
        if matched != 1:
            ctx.errors.append(f"{where}: oneOf 命中 {matched} 个分支（应为 1）；分支错误示例 {sub_errors[:2]}")
        return

    if "const" in schema and value != schema["const"]:
        ctx.errors.append(f"{where}: const 期望 {schema['const']!r}，实际 {value!r}")
    if "enum" in schema and value not in schema["enum"]:
        ctx.errors.append(f"{where}: 值 {value!r} 不在 enum {schema['enum']} 内")

    expected = schema.get("type")
    if expected == "object":
        if not isinstance(value, dict):
            ctx.errors.append(f"{where}: 期望 object，实际 {type(value).__name__}")
            return
        for key in schema.get("required", []):
            if key not in value:
                ctx.errors.append(f"{where}: 缺少必填字段 {key}")
        props = schema.get("properties", {})
        ap = schema.get("additionalProperties", True)
        for key, sub in value.items():
            if key in props:
                validate(ctx, sub, props[key], f"{where}.{key}")
            elif ap is False:
                ctx.errors.append(f"{where}: 出现未声明字段 {key}（additionalProperties=false）")
            elif isinstance(ap, dict):
                validate(ctx, sub, ap, f"{where}.{key}")
        if "maxProperties" in schema and len(value) > schema["maxProperties"]:
            ctx.errors.append(f"{where}: 属性数 {len(value)} 超过 maxProperties {schema['maxProperties']}")
    elif expected == "array":
        if not isinstance(value, list):
            ctx.errors.append(f"{where}: 期望 array，实际 {type(value).__name__}")
            return
        item_schema = schema.get("items", {})
        for i, item in enumerate(value):
            validate(ctx, item, item_schema, f"{where}[{i}]")
    elif expected == "string":
        if not isinstance(value, str):
            ctx.errors.append(f"{where}: 期望 string，实际 {type(value).__name__}")
            return
        if "minLength" in schema and len(value) < schema["minLength"]:
            ctx.errors.append(f"{where}: 长度 {len(value)} < minLength {schema['minLength']}")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            ctx.errors.append(f"{where}: 长度 {len(value)} > maxLength {schema['maxLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            ctx.errors.append(f"{where}: 值 {value!r} 不匹配 pattern {schema['pattern']!r}")
        fmt = schema.get("format")
        if fmt == "uuid" and not UUID_RE.match(value):
            ctx.errors.append(f"{where}: 不是合法 uuid: {value!r}")
        elif fmt == "date-time" and not DT_RE.match(value):
            ctx.errors.append(f"{where}: 不是合法 date-time: {value!r}")
        elif fmt == "email" and not EMAIL_RE.match(value):
            ctx.errors.append(f"{where}: 不是合法 email: {value!r}")
        elif fmt == "uri" and not URI_RE.match(value):
            ctx.errors.append(f"{where}: 不是合法 uri: {value!r}")
    elif expected == "integer":
        if isinstance(value, bool) or not isinstance(value, int):
            ctx.errors.append(f"{where}: 期望 integer，实际 {type(value).__name__}")
            return
        if "minimum" in schema and value < schema["minimum"]:
            ctx.errors.append(f"{where}: {value} < minimum {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            ctx.errors.append(f"{where}: {value} > maximum {schema['maximum']}")
    elif expected == "boolean":
        if not isinstance(value, bool):
            ctx.errors.append(f"{where}: 期望 boolean，实际 {type(value).__name__}")
    elif expected == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            ctx.errors.append(f"{where}: 期望 number，实际 {type(value).__name__}")


def main() -> None:
    if len(sys.argv) < 4:
        print("用法: check_mocks.py <子集 json> <mocks 目录> <错误码表 md> [实现约束 json]",
              file=sys.stderr)
        raise SystemExit(2)
    subset_file = Path(sys.argv[1])
    mocks_dir = Path(sys.argv[2])
    codes_md = Path(sys.argv[3])
    cons_file = Path(sys.argv[4]) if len(sys.argv) > 4 else None
    for f in (subset_file, mocks_dir, codes_md):
        if not f.exists():
            print(f"check_mocks: 缺少输入 {f}", file=sys.stderr)
            raise SystemExit(2)

    subset = json.loads(subset_file.read_text(encoding="utf-8"))
    schemas = subset["components"]["schemas"]
    index = json.loads((mocks_dir / "index.json").read_text(encoding="utf-8"))
    ctx = Ctx(schemas)

    listed = {entry["file"] for entry in index["files"]}
    on_disk = {str(p.relative_to(mocks_dir)) for p in mocks_dir.rglob("*.json")
               if p.name != "index.json"}
    for missing in sorted(on_disk - listed):
        ctx.errors.append(f"mocks/index.json 未登记: {missing}")
    for ghost in sorted(listed - on_disk):
        ctx.errors.append(f"mocks/index.json 指向不存在的文件: {ghost}")

    for entry in index["files"]:
        path = mocks_dir / entry["file"]
        if not path.is_file():
            continue
        payload = json.loads(path.read_text(encoding="utf-8"))
        schema_name = entry["schema"]
        if schema_name not in schemas:
            ctx.errors.append(f"{entry['file']}: schema {schema_name} 不在 I1 子集中")
            continue
        validate(ctx, payload, schemas[schema_name], entry["file"])

    # 错误码交叉校验：只取码表章节（§2 入口层 + §3 业务层）的第一列，避免把字段名误当错误码
    md = codes_md.read_text(encoding="utf-8")
    code_row = re.compile(r"^\| `([A-Za-z_][A-Za-z0-9_]*)` \|", re.MULTILINE)

    def section(start_marker: str, end_marker: str) -> str:
        start = md.find(start_marker)
        end = md.find(end_marker, start + 1) if start >= 0 else -1
        if start < 0:
            ctx.errors.append(f"错误码表缺少章节标题: {start_marker}")
            return ""
        return md[start:end if end > 0 else len(md)]

    documented = set(code_row.findall(section("## 2", "## 3")))
    documented |= set(code_row.findall(section("## 3", "## 4")))
    for entry in index["files"]:
        if entry["schema"] != "Problem":
            continue
        path = mocks_dir / entry["file"]
        if not path.is_file():
            continue
        code = json.loads(path.read_text(encoding="utf-8")).get("code")
        if code not in documented:
            ctx.errors.append(f"{entry['file']}: 错误码 {code!r} 未出现在错误码表中")

    if cons_file is not None:
        if not cons_file.is_file():
            print(f"check_mocks: 缺少输入 {cons_file}", file=sys.stderr)
            raise SystemExit(2)
        cons = json.loads(cons_file.read_text(encoding="utf-8"))
        for oid, ann in cons["operations"].items():
            for code in ann.get("key_errors", []):
                if code not in documented:
                    ctx.errors.append(f"实现约束 {oid}: 错误码 {code!r} 未出现在错误码表中")

    if ctx.errors:
        for e in ctx.errors:
            print(f"FAIL {e}", file=sys.stderr)
        print(f"check_mocks: {len(ctx.errors)} 项失败", file=sys.stderr)
        raise SystemExit(1)

    print(f"check_mocks: OK files={len(listed)} schemas={len(schemas)} "
          f"documented_codes={len(documented)}")


if __name__ == "__main__":
    main()
