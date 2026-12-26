#!/usr/bin/env bash
set -euo pipefail

# Sync branded Subtitle Studio Android launcher icons into a generated
# Tauri Android project's res/ directory after `tauri android init --ci`.
#
# Usage:
#   bash scripts/sync-android-icons.sh [RES_DIR] [SRC_DIR]

RES_DIR="${1:-apps/native/src-tauri/gen/android/app/src/main/res}"
SRC_DIR="${2:-apps/native/src-tauri/icons/android}"

DENSITIES=("mipmap-mdpi" "mipmap-hdpi" "mipmap-xhdpi" "mipmap-xxhdpi" "mipmap-xxxhdpi")
ICON_FILES=(
  "ic_launcher.png"
  "ic_launcher_round.png"
  "ic_launcher_foreground.png"
  "ic_launcher_background.png"
)

if [ ! -d "${SRC_DIR}" ]; then
  echo "Error: source Android icons directory not found: ${SRC_DIR}" >&2
  exit 1
fi

if [ ! -d "${RES_DIR}" ]; then
  echo "Error: target Android res directory not found: ${RES_DIR}" >&2
  exit 1
fi

# 1. Validate all required densities and PNG files exist in source directory.
for density in "${DENSITIES[@]}"; do
  density_dir="${SRC_DIR}/${density}"
  if [ ! -d "${density_dir}" ]; then
    echo "Error: missing source mipmap directory: ${density_dir}" >&2
    exit 1
  fi
  for icon in "${ICON_FILES[@]}"; do
    if [ ! -f "${density_dir}/${icon}" ]; then
      echo "Error: missing source icon file: ${density_dir}/${icon}" >&2
      exit 1
    fi
  done
done

# 2. Remove conflicting default Tauri launcher vectors/drawables & adaptive XMLs.
shopt -s nullglob
for conflict in \
  "${RES_DIR}"/drawable*/ic_launcher_foreground.xml \
  "${RES_DIR}"/drawable*/ic_launcher_background.xml \
  "${RES_DIR}"/mipmap-anydpi-v26/ic_launcher*.xml; do
  rm -f "${conflict}"
done
shopt -u nullglob

# 3. Copy all branded mipmap PNGs into target res directory.
for density in "${DENSITIES[@]}"; do
  target_dir="${RES_DIR}/${density}"
  mkdir -p "${target_dir}"
  cp -f "${SRC_DIR}/${density}/"*.png "${target_dir}/"
done

# 4. Write clean adaptive icon XMLs pointing explicitly to @mipmap/* resources.
ANYDPI_DIR="${RES_DIR}/mipmap-anydpi-v26"
mkdir -p "${ANYDPI_DIR}"

cat > "${ANYDPI_DIR}/ic_launcher.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
EOF

cat > "${ANYDPI_DIR}/ic_launcher_round.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
EOF

# 5. Strictly verify SHA-256 hashes of mipmap-xxxhdpi adaptive layers.
verify_sha256() {
  local rel_path="$1"
  local src_file="${SRC_DIR}/${rel_path}"
  local dst_file="${RES_DIR}/${rel_path}"

  if [ ! -f "${dst_file}" ]; then
    echo "Error: expected synced icon missing: ${dst_file}" >&2
    exit 1
  fi

  local src_hash dst_hash
  src_hash="$(sha256sum "${src_file}" | awk '{print $1}')"
  dst_hash="$(sha256sum "${dst_file}" | awk '{print $1}')"

  if [ "${src_hash}" != "${dst_hash}" ]; then
    echo "Error: SHA-256 mismatch for ${rel_path} (src=${src_hash}, dst=${dst_hash})" >&2
    exit 1
  fi
}

verify_sha256 "mipmap-xxxhdpi/ic_launcher_foreground.png"
verify_sha256 "mipmap-xxxhdpi/ic_launcher_background.png"

echo "Synced and verified Subtitle Studio Android icons into ${RES_DIR}"
