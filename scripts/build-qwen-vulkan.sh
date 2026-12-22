#!/usr/bin/env bash
# Offline Linux x64 build. The source checkout is read only.
set -euo pipefail
cd "$(dirname "$0")/.."
source_repo="${1:?Pass the local llama.cpp Git checkout}"
commit=8642541b255bfb5dc39cd351a178be09013a55d6
[[ $(uname -sm) == 'Linux x86_64' ]]
git -C "$source_repo" cat-file -e "$commit^{commit}"
mkdir -p .cache
base=$(mktemp -d "$PWD/.cache/qwen-vulkan-build-XXXXXXXX")
echo "Building in $base"
mkdir -p "$base/source"
git -C "$source_repo" archive "$commit" | tar -x -C "$base/source"
cmake -S "$base/source" -B "$base/build" -G Ninja \
  "-DCMAKE_C_FLAGS=-ffile-prefix-map=$base=/usr/src/inferint-llama" \
  "-DCMAKE_CXX_FLAGS=-ffile-prefix-map=$base=/usr/src/inferint-llama" \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_VULKAN=ON \
  -DGGML_NATIVE=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF \
  -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_NUMBER=11960 -DLLAMA_BUILD_COMMIT=8642541b2 \
  -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF
nice -n 10 cmake --build "$base/build" --target llama-server -j 8
binary="$base/build/bin/llama-server"
if [[ "${2:-}" == "--compare-only" ]]; then
  sha256sum "$binary"
  exit 0
fi
pin=$(node -p 'require("./src/memory/qwen-model.json").linuxGpuFiles.find(p=>p.name==="llama-server").sha256')
printf '%s  %s\n' "$pin" "$binary" | sha256sum --check -
# Never overwrite a selected runtime or update a pin automatically.
dest="$PWD/.cache/qwen-memory/bundle/gpu"
mkdir -p "$dest"
if [[ -e "$dest/llama-server" ]]; then
  cmp "$binary" "$dest/llama-server"
else
  install -m 755 "$binary" "$base/verified-server"
  ln "$base/verified-server" "$dest/llama-server"
fi
echo "Verified $dest/llama-server"
