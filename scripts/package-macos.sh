#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Auto-detect an installed Developer ID Application certificate unless overridden.
signing_identity="${APPLE_SIGNING_IDENTITY:-}"
if [ -z "$signing_identity" ]; then
  signing_identity=$(security find-identity -v -p codesigning 2>/dev/null \
    | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' \
    | head -n 1 || true)
fi

notary_profile="${NOTARY_PROFILE:-}"

if [ "${1:-}" = "--release" ]; then
  if [[ "$signing_identity" != "Developer ID Application: "* || -z "$notary_profile" ]]; then
    echo "Public builds require a Developer ID Application identity and NOTARY_PROFILE." >&2
    exit 1
  fi
  xcrun notarytool history --keychain-profile "$notary_profile" >/dev/null
elif [ "$#" -gt 0 ]; then
  echo "Usage: npm run package [-- --release]" >&2
  exit 2
fi

npm run tauri -- build --bundles app -- --locked

app_bundle="src-tauri/target/release/bundle/macos/3am_S3Dock.app"
version=$(node -p "JSON.parse(require('fs').readFileSync('package.json','utf8')).version")
arch=$(uname -m)
artifact="3am_S3Dock-${version}-macOS-${arch}"
mkdir -p releases

if [ -n "$signing_identity" ]; then
  printf 'Signing %s with %s (Hardened Runtime + timestamp)...\n' "$app_bundle" "$signing_identity"
  codesign --force --deep --options runtime --timestamp --sign "$signing_identity" "$app_bundle"
  codesign --verify --deep --strict --verbose=2 "$app_bundle"
else
  printf 'WARNING: No "Developer ID Application" certificate found. Falling back to ad-hoc signing (will be blocked by Gatekeeper on other Macs).\n' >&2
  codesign --force --deep --sign - "$app_bundle"
  codesign --verify --deep --strict "$app_bundle"
fi

# Create notarization-ready ZIP of the signed .app
ditto -c -k --sequesterRsrc --keepParent "$app_bundle" "releases/${artifact}.zip"

if [ -n "$signing_identity" ] && [ -n "$notary_profile" ]; then
  printf 'Submitting %s.zip for Apple notarization (profile: %s)...\n' "$artifact" "$notary_profile"
  xcrun notarytool submit "releases/${artifact}.zip" --keychain-profile "$notary_profile" --wait
  xcrun stapler staple "$app_bundle"
  xcrun stapler validate "$app_bundle"
  spctl --assess --type execute --verbose=4 "$app_bundle"
  # Re-zip the stapled .app so ZIP downloads also carry the stapled ticket
  rm -f "releases/${artifact}.zip"
  ditto -c -k --sequesterRsrc --keepParent "$app_bundle" "releases/${artifact}.zip"
fi

staging=$(mktemp -d "${TMPDIR:-/tmp}/s3dock-dmg.XXXXXX")
trap 'rm -rf "$staging"' EXIT
ditto "$app_bundle" "$staging/3am_S3Dock.app"
ln -s /Applications "$staging/Applications"
hdiutil create -ov -volname "3am_S3Dock" -srcfolder "$staging" -format UDZO "releases/${artifact}.dmg"
hdiutil verify "releases/${artifact}.dmg"

if [ -n "$signing_identity" ]; then
  codesign --force --timestamp --sign "$signing_identity" "releases/${artifact}.dmg"
  if [ -n "$notary_profile" ]; then
    printf 'Submitting %s.dmg for Apple notarization...\n' "$artifact"
    xcrun notarytool submit "releases/${artifact}.dmg" --keychain-profile "$notary_profile" --wait
    xcrun stapler staple "releases/${artifact}.dmg"
    xcrun stapler validate "releases/${artifact}.dmg"
    spctl --assess --type open --context context:primary-signature --verbose=4 "releases/${artifact}.dmg"
  fi
fi

(cd releases && shasum -a 256 "${artifact}.zip" "${artifact}.dmg" > SHA256SUMS.txt)
printf 'Packaged releases/%s.zip and .dmg\n' "$artifact"
