#!/usr/bin/env bash
# 确认 web/dist 每个普通文件的字节都出现在编译出的 mall 二进制中（构建期嵌入证据）。
# 用法：bash ops/ci/check-embedded.sh [binary] [dist]
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${script_dir}/../.." && pwd)"
binary="${1:-${root}/target/debug/mall}"
dist="${2:-${root}/web/dist}"

if [[ ! -f "${binary}" ]]; then
  echo "check-embedded: missing binary ${binary}" >&2
  exit 1
fi
if [[ ! -d "${dist}" ]]; then
  echo "check-embedded: missing dist directory ${dist}" >&2
  exit 1
fi

python3 - "${binary}" "${dist}" <<'PY'
import pathlib
import sys

binary_path = sys.argv[1]
dist = pathlib.Path(sys.argv[2])
binary = pathlib.Path(binary_path).read_bytes()
assets = [path for path in sorted(dist.rglob("*")) if path.is_file() and not path.is_symlink()]
if not assets:
    print(f"check-embedded: no files under {dist}", file=sys.stderr)
    sys.exit(1)
missing = []
empty = []
for asset in assets:
    body = asset.read_bytes()
    if len(body) == 0:
        empty.append(str(asset.relative_to(dist)))
        continue
    if binary.find(body) == -1:
        missing.append(str(asset.relative_to(dist)))
if empty:
    print(
        "check-embedded: empty asset files are not accepted: " + ", ".join(empty),
        file=sys.stderr,
    )
    sys.exit(1)
if missing:
    print("check-embedded: missing embedded assets: " + ", ".join(missing), file=sys.stderr)
    sys.exit(1)
print(f"check-embedded: OK ({len(assets)} web/dist files embedded in {binary_path})")
PY
