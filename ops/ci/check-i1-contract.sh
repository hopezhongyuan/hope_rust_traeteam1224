#!/usr/bin/env bash
# I1 契约冻结版 v1.0 与模拟数据一致性门禁（fail-closed，任一步失败即非零退出）。
#
# 校验内容：
#   1. 从 docs/baseline/BL-1 + contracts/openapi/i1/02-OpenAPI-I1.overrides.json 重建 I1 子集与清单，
#      并与落仓文件逐字节比对（漂移即失败）；
#   2. 子集忠实性：范围、逐字段相等、组件逐字段相等、无悬空引用、计数、覆盖登记、元数据；
#   3. 渲染漂移：由子集 + 实现约束重新渲染 02-接口清单.md 并比对；
#   4. 模拟数据：mocks/ 全部样例符合契约 schema，错误码在码表中；
#   5. 校验和与文件清单：SHA256SUMS.txt 全量校验，且目录内不得出现清单外文件。
# 本脚本只读仓库文件，只在临时目录写中间产物。
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${script_dir}/../.." && pwd)"
cd "${root}"

dir="contracts/openapi/i1"
bl1="docs/baseline/BL-1"

export PYTHONDONTWRITEBYTECODE=1

if ! command -v python3 >/dev/null 2>&1; then
  echo "check-i1-contract: python3 不可用" >&2
  exit 1
fi

for required in \
  "${bl1}/B2B-OpenAPI.json" \
  "docs/baseline/Plan/Operations.csv" \
  "${dir}/02-OpenAPI-I1.json" \
  "${dir}/02-OpenAPI-I1.manifest.json" \
  "${dir}/02-OpenAPI-I1.overrides.json" \
  "${dir}/02-接口实现约束.json" \
  "${dir}/02-接口清单.md" \
  "${dir}/03-错误码表.md" \
  "${dir}/mocks/index.json" \
  "${dir}/SHA256SUMS.txt"; do
  if [[ ! -f "${required}" ]]; then
    echo "check-i1-contract: 缺少输入 ${required}" >&2
    exit 1
  fi
done

tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

echo "check-i1-contract: 1/5 重建 I1 子集并比对漂移"
python3 "${dir}/tools/build_i1_openapi.py" \
  "${bl1}" "${tmp}/openapi.json" "${tmp}/manifest.json" "${dir}/02-OpenAPI-I1.overrides.json"
diff -u "${dir}/02-OpenAPI-I1.json" "${tmp}/openapi.json"
diff -u "${dir}/02-OpenAPI-I1.manifest.json" "${tmp}/manifest.json"

echo "check-i1-contract: 2/5 子集忠实性（BL-1 + 已登记覆盖）"
python3 "${dir}/tools/check_i1_subset.py" \
  "${bl1}" "${dir}/02-OpenAPI-I1.json" "${dir}/02-OpenAPI-I1.manifest.json" "${dir}/02-OpenAPI-I1.overrides.json"

echo "check-i1-contract: 3/5 渲染漂移（02-接口清单.md 禁止手改）"
python3 "${dir}/tools/render_endpoint_table.py" \
  "${dir}/02-OpenAPI-I1.json" "${dir}/02-接口实现约束.json" "${tmp}/endpoints.md"
diff -u "${dir}/02-接口清单.md" "${tmp}/endpoints.md"

echo "check-i1-contract: 4/5 模拟数据与错误码"
python3 "${dir}/tools/check_mocks.py" \
  "${dir}/02-OpenAPI-I1.json" "${dir}/mocks" "${dir}/03-错误码表.md" "${dir}/02-接口实现约束.json"

echo "check-i1-contract: 5/5 校验和与文件清单"
(
  cd "${dir}"
  sha256sum --strict -c SHA256SUMS.txt
  expected="$(mktemp)"
  actual="$(mktemp)"
  trap 'rm -f "${expected}" "${actual}"' EXIT
  awk '{ sub(/^\*/, "", $2); print $2 }' SHA256SUMS.txt | LC_ALL=C sort > "${expected}"
  find . -type f ! -name 'SHA256SUMS.txt' | sed 's|^\./||' | LC_ALL=C sort > "${actual}"
  if ! diff -u "${expected}" "${actual}"; then
    echo "check-i1-contract: ${dir} 出现 SHA256SUMS.txt 之外的文件或缺件" >&2
    exit 1
  fi
)

echo "check-i1-contract: OK"
