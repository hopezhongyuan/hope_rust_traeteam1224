#!/usr/bin/env python3
"""I1 冻结版相对 BL-1 原件的偏离（覆盖）施加器。

由 tools/build_i1_openapi.py 与 tools/check_i1_subset.py 共用，保证「抽取」与「校验」
对 BL-1 原件施加同一组、同一顺序的覆盖；未在覆盖文件中登记的偏离一律判失败。

覆盖文件（02-OpenAPI-I1.overrides.json）结构:
  overrides[]: {id, decision, title, reason, patterns[], expected_matches, before, after}

路径语法: 以 "/" 分隔的键路径；"*" 匹配任意单个键；数组下标写作数字段。
fail-closed: 命中数必须等于 expected_matches，且命中节点必须与 before 深度相等，
             否则抛 OverrideError（调用方以非零退出码失败）。
"""
import copy
import json
from pathlib import Path

REQUIRED_KEYS = ("id", "decision", "title", "reason", "patterns",
                 "expected_matches", "before", "after")


class OverrideError(Exception):
    """覆盖文件缺失、结构非法、命中数不符或 before 与基线不一致。"""


def load(path) -> dict:
    file = Path(path)
    if not file.is_file():
        raise OverrideError(f"缺少覆盖文件: {file}")
    try:
        doc = json.loads(file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise OverrideError(f"覆盖文件不是合法 JSON: {file}: {exc}") from exc
    overrides = doc.get("overrides")
    if not isinstance(overrides, list) or not overrides:
        raise OverrideError(f"覆盖文件缺少非空 overrides 数组: {file}")
    seen = set()
    for ov in overrides:
        if not isinstance(ov, dict):
            raise OverrideError(f"覆盖条目不是对象: {ov!r}")
        for key in REQUIRED_KEYS:
            if key not in ov:
                raise OverrideError(f"覆盖条目缺少 {key}: {ov.get('id', ov)!r}")
        if ov["id"] in seen:
            raise OverrideError(f"覆盖 id 重复: {ov['id']}")
        seen.add(ov["id"])
        if not isinstance(ov["patterns"], list) or not ov["patterns"]:
            raise OverrideError(f"{ov['id']}: patterns 必须是非空数组")
        if not isinstance(ov["expected_matches"], int) or ov["expected_matches"] < 1:
            raise OverrideError(f"{ov['id']}: expected_matches 必须是正整数")
        if not isinstance(ov["before"], dict) or not isinstance(ov["after"], dict):
            raise OverrideError(f"{ov['id']}: before/after 必须是对象")
    return doc


def _collect(node, segments, parent=None, key=None):
    if not segments:
        if parent is None:
            raise OverrideError("覆盖路径不得指向根对象")
        yield parent, key
        return
    head, rest = segments[0], segments[1:]
    if isinstance(node, dict):
        for child_key, child in node.items():
            if head == "*" or head == child_key:
                yield from _collect(child, rest, node, child_key)
    elif isinstance(node, list):
        for index, child in enumerate(node):
            if head == "*" or head == str(index):
                yield from _collect(child, rest, node, index)


def apply(spec: dict, doc: dict):
    """返回 (施加覆盖后的深拷贝, 施加报告)。不修改入参。"""
    patched = copy.deepcopy(spec)
    report = []
    for ov in doc["overrides"]:
        matches = []
        for pattern in ov["patterns"]:
            segments = [s for s in str(pattern).split("/") if s != ""]
            if not segments:
                raise OverrideError(f"{ov['id']}: 非法路径 {pattern!r}")
            matches.extend(_collect(patched, segments))
        if len(matches) != ov["expected_matches"]:
            raise OverrideError(
                f"{ov['id']}: 命中 {len(matches)} 处，预期 {ov['expected_matches']} 处"
                f"（patterns={ov['patterns']}）"
            )
        for parent, key in matches:
            if parent[key] != ov["before"]:
                raise OverrideError(
                    f"{ov['id']}: 命中节点与 before 不一致（BL-1 基线可能已变更）: {key!r}"
                )
        for parent, key in matches:
            parent[key] = copy.deepcopy(ov["after"])
        report.append({"id": ov["id"], "decision": ov["decision"],
                       "matches": len(matches)})
    return patched, report


def ids(doc: dict) -> list:
    return [ov["id"] for ov in doc["overrides"]]
