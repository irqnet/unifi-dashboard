#!/bin/sh
# Builds the LG TV app (IPK) for one dashboard:
#   webos/build.sh https://status.example.com [output directory]
# Needs Node.js; the LG packaging tool is fetched with npx.
set -eu

url=${1:-}
case "$url" in
  http://?*|https://?*) ;;
  *) echo "Usage: $0 https://status.example.com [output directory]" >&2; exit 1 ;;
esac
url=${url%/}
case "$url" in
  *[!A-Za-z0-9.:/_-]*) echo "Unexpected character in the address: $url" >&2; exit 1 ;;
esac

dir=$(cd "$(dirname "$0")" && pwd)
out=${2:-$dir/dist}
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cp -R "$dir/app" "$tmp/app"
sed "s|__DASHBOARD_URL__|$url|" "$dir/app/index.html" > "$tmp/app/index.html"
npx --yes --package=@webos-tools/cli@3 ares-package --no-minify "$tmp/app" --outdir "$out"
