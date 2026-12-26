#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <input-apk> <output-signed-apk>" >&2
  exit 1
fi

INPUT_APK="$1"
OUTPUT_APK="$2"

if [ ! -f "${INPUT_APK}" ]; then
  echo "Error: Input APK not found at '${INPUT_APK}'." >&2
  exit 1
fi

for var_name in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  if [ -z "${!var_name:-}" ]; then
    echo "Error: Required environment variable ${var_name} is unset or empty." >&2
    exit 1
  fi
done

RESOLVED_ANDROID_HOME="${ANDROID_HOME:-/usr/local/lib/android/sdk}"
if [ ! -d "${RESOLVED_ANDROID_HOME}/build-tools" ]; then
  echo "Error: Android build-tools directory not found under '${RESOLVED_ANDROID_HOME}/build-tools'." >&2
  exit 1
fi

BUILD_TOOLS_DIR=""
for candidate in $(ls -1 "${RESOLVED_ANDROID_HOME}/build-tools" | sort -Vr); do
  if [ -x "${RESOLVED_ANDROID_HOME}/build-tools/${candidate}/apksigner" ] && \
     [ -x "${RESOLVED_ANDROID_HOME}/build-tools/${candidate}/zipalign" ]; then
    BUILD_TOOLS_DIR="${RESOLVED_ANDROID_HOME}/build-tools/${candidate}"
    break
  fi
done

if [ -z "${BUILD_TOOLS_DIR}" ]; then
  echo "Error: Could not locate zipalign and apksigner in '${RESOLVED_ANDROID_HOME}/build-tools'." >&2
  exit 1
fi

ZIPALIGN="${BUILD_TOOLS_DIR}/zipalign"
APKSIGNER="${BUILD_TOOLS_DIR}/apksigner"
echo "Using Android build-tools: ${BUILD_TOOLS_DIR}"

TMP_KEYSTORE="$(mktemp "${TMPDIR:-/tmp}/subtitle-studio-ks.XXXXXX.keystore")"
TMP_ALIGNED=""
cleanup() {
  rm -f "${TMP_KEYSTORE}"
  if [ -n "${TMP_ALIGNED}" ]; then
    rm -f "${TMP_ALIGNED}"
  fi
}
trap cleanup EXIT

# Decode base64 keystore without printing secrets
printf '%s' "${ANDROID_KEYSTORE_BASE64}" | tr -d '\r\n' | base64 --decode > "${TMP_KEYSTORE}"
chmod 600 "${TMP_KEYSTORE}"

ALIGNED_APK="${INPUT_APK}"

# Preserve Android 15/16 16 KB page alignment: check before re-aligning
if "${ZIPALIGN}" -c -P 16 4 "${INPUT_APK}" >/dev/null 2>&1; then
  echo "Input APK is already 16 KB page-size aligned (-P 16 4)."
elif "${ZIPALIGN}" -c -p 4 "${INPUT_APK}" >/dev/null 2>&1; then
  echo "Input APK is already 4 KB page-size aligned (-p 4)."
else
  TMP_ALIGNED="$(mktemp "${TMPDIR:-/tmp}/subtitle-studio-aligned.XXXXXX.apk")"
  if "${ZIPALIGN}" -P 16 -f 4 "${INPUT_APK}" "${TMP_ALIGNED}" >/dev/null 2>&1; then
    echo "Aligned APK with 16 KB page alignment (-P 16 4)."
  else
    "${ZIPALIGN}" -p -f 4 "${INPUT_APK}" "${TMP_ALIGNED}" >/dev/null
    echo "Aligned APK with 4 KB page alignment fallback (-p 4)."
  fi
  ALIGNED_APK="${TMP_ALIGNED}"
fi

mkdir -p "$(dirname "${OUTPUT_APK}")"

# Sign using environment variable password references (never pass secrets on argv)
"${APKSIGNER}" sign \
  --ks "${TMP_KEYSTORE}" \
  --ks-key-alias "${ANDROID_KEY_ALIAS}" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
  --key-pass env:ANDROID_KEY_PASSWORD \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "${OUTPUT_APK}" \
  "${ALIGNED_APK}"

"${APKSIGNER}" verify --verbose --print-certs "${OUTPUT_APK}"
echo "Signed and verified Android APK: ${OUTPUT_APK}"
