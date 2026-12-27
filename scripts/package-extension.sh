#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(node -p "require(process.argv[1]).version" "${root}/manifest.json")"
output_arg="${1:-${root}/dist/webscrubby-chrome-extension-${version}.zip}"
package_dir="${2:-}"

mkdir -p "$(dirname "${output_arg}")"
output_dir="$(cd "$(dirname "${output_arg}")" && pwd)"
output="${output_dir}/$(basename "${output_arg}")"

if [ -z "${package_dir}" ]; then
  package_dir="$(mktemp -d)"
  cleanup_package_dir=true
else
  cleanup_package_dir=false
  mkdir "${package_dir}"
fi

cleanup() {
  if [ "${cleanup_package_dir}" = true ]; then
    rm -rf "${package_dir}"
  fi
}
trap cleanup EXIT

copy_file() {
  local source="$1"
  local target="${package_dir}/${source}"
  mkdir -p "$(dirname "${target}")"
  cp "${root}/${source}" "${target}"
}

copy_file "manifest.json"
copy_file "LICENSE"
copy_file "NOTICE.txt"
copy_file "popup.html"
copy_file "popup.css"
copy_file "popup.js"
copy_file "background.js"
copy_file "content.js"
copy_file "offscreen.html"
copy_file "offscreen.js"
copy_file "rules/query-params.json"
copy_file "src/scrubber.js"
copy_file "assets/webscrubby-logo.svg"
for size in 16 32 48 128; do
  copy_file "assets/icons/icon-${size}.png"
done

node -e "const fs = require('fs'); const path = process.argv[1]; const manifest = JSON.parse(fs.readFileSync(path, 'utf8')); delete manifest.key; fs.writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');" "${package_dir}/manifest.json"

rm -f "${output}"
(
  cd "${package_dir}"
  export TZ=UTC
  find . -type f -exec touch -t 200001010000 {} +
  find . -type f | LC_ALL=C sort | zip -Xq "${output}" -@
)

echo "Packaged ${output}"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "package_path=${output}" >> "${GITHUB_OUTPUT}"
  echo "package_name=$(basename "${output}")" >> "${GITHUB_OUTPUT}"
fi

