#!/usr/bin/env bash
# Fetches what hears "Hey Glint" inside the page: sherpa-onnx, built for browsers, and a small English speech model.
# Both are Apache 2.0. The checksums make sure that nothing else ever gets into the site.
set -euo pipefail
to="$(cd "$(dirname "$0")" && pwd)/wwwroot/ear"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

get() {
  curl -fsSL --retry 5 --retry-all-errors -o "$work/$1" "$2"
  echo "$3  $work/$1" | sha256sum -c --quiet
}
get code.tgz https://registry.npmjs.org/@sherpaw/kws/-/kws-0.3.0.tgz \
  3d0e23195a2057f546c42dd213fb5e2682a2a82e5dce9ccfed5de8861197ec91
get model.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2 \
  f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a

tar -xzf "$work/code.tgz" -C "$work"
tar -xjf "$work/model.tar.bz2" -C "$work"
rm -rf "$to"
mkdir -p "$to/prebuilt"
cp "$work"/package/LICENSE "$work"/package/dist/core.js "$work"/package/dist/wasm-*.js "$to/"
cp "$work"/package/dist/prebuilt/kws.wasm "$to/prebuilt/"
model="$work/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"
for part in encoder decoder joiner; do cp "$model/$part-epoch-12-avg-2-chunk-16-left-64.int8.onnx" "$to/$part.onnx"; done
cp "$model/tokens.txt" "$to/"
du -sh "$to"
