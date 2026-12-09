#!/bin/bash
# Build Puppy.app and install it to ~/Applications (no admin rights needed).
#
# electron-builder downloads helper tools from GitHub, which locked-down networks
# often block, so this assembles the bundle directly: Electron's own app shell + our
# built code + our icon, then an ad-hoc signature (valid for apps made on this Mac).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/tool-path.sh  # node, npm and git, even from an app opened in Finder (nvm included)

BUNDLE_ID="com.puppy.desktop"
DEST="$HOME/Applications/Puppy.app"   # fixed on purpose: nothing here can be pointed at another folder
SHELL_APP="node_modules/electron/dist/Electron.app"
BUILD_LOG="${TMPDIR:-/tmp}/puppy-desktop-build.log"   # $TMPDIR is per-user on macOS; /tmp is shared

[ -d "$SHELL_APP" ] || { echo "Electron is missing: run npm install first." >&2; exit 1; }
[ -f build/icon.icns ] || { echo "build/icon.icns is missing (see scripts/make-icns.sh)." >&2; exit 1; }

# Build first: if it fails, the app that is already installed stays put.
echo "Building the app code..."
npx electron-vite build >"$BUILD_LOG" 2>&1 || { echo "Build failed; see $BUILD_LOG" >&2; exit 1; }

# Replace an existing install, but only if it really is ours.
if [ -e "$DEST" ]; then
  existing_id=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$DEST/Contents/Info.plist" 2>/dev/null || true)
  if [ "$existing_id" != "$BUNDLE_ID" ]; then
    echo "Refusing to replace $DEST: it is not a Puppy app (bundle id '$existing_id')." >&2
    exit 1
  fi
fi

# Assemble beside the real one (same disk, so the final move is instant) and swap only once it is
# signed and verified: a failure anywhere below leaves the installed app exactly as it was.
mkdir -p "$HOME/Applications"
STAGING=$(mktemp -d "$HOME/Applications/.puppy-build.XXXXXX")
trap 'rm -rf "$STAGING"' EXIT
APP="$STAGING/Puppy.app"
PLIST="$APP/Contents/Info.plist"
set_plist() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST"; }

echo "Assembling Puppy.app ..."
ditto "$SHELL_APP" "$APP"          # ditto keeps symlinks and permissions intact

APP_DIR="$APP/Contents/Resources/app"
mkdir -p "$APP_DIR"
ditto out "$APP_DIR/out"
# puppySource/puppyCommit let the installed app update itself: where its code lives, and which commit this build is.
# The version comes from scripts/version.cjs, the same one the build bakes into the app.
# The commit goes in through the environment, not as an argument: a `node` that is a wrapper (nodejs-wheel's is a Python
# script) may drop arguments, and one did, on a teammate's Mac.
COMMIT=$(git rev-parse HEAD 2>/dev/null || echo unknown)
PUPPY_COMMIT="$COMMIT" node -p "JSON.stringify({ name: 'puppy-desktop', version: require('./scripts/version.cjs').puppyVersion(), main: './out/main/index.js', puppySource: process.cwd(), puppyCommit: process.env.PUPPY_COMMIT }, null, 2)" \
  > "$APP_DIR/package.json"
# Checked, because a build that cannot say which commit it is shows "update ready" for ever, and nothing else looks wrong.
[ "$(plutil -extract puppyCommit raw -o - "$APP_DIR/package.json" 2>/dev/null)" = "$COMMIT" ] ||
  { echo "Could not record which commit this build is (node: $(command -v node)), so the installed app was left alone." >&2; exit 1; }

cp build/icon.icns "$APP/Contents/Resources/electron.icns"   # the file Electron's plist points at
# Electron treats an executable literally named "Electron" as a dev copy (app.isPackaged
# stays false) and Activity Monitor would list it as "Electron". Rename it.
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/Puppy"
set_plist CFBundleExecutable Puppy
set_plist CFBundleName Puppy
set_plist CFBundleDisplayName Puppy
set_plist CFBundleIdentifier "$BUNDLE_ID"
set_plist NSHumanReadableCopyright "Puppy, a desktop app for Code Puppy"
# What macOS shows when the mic button first asks for the microphone (Electron's own line is a generic one).
set_plist NSMicrophoneUsageDescription "Puppy listens to your microphone only while you are dictating a message."
/usr/libexec/PlistBuddy -c "Delete :ElectronAsarIntegrity" "$PLIST" 2>/dev/null || true  # we ship unpacked files, not an asar

echo "Signing (ad hoc)..."
# Quiet when it works (it always says "replacing existing signature"), but never hide why it failed.
if ! sign_output=$(codesign --force --deep --sign - "$APP" 2>&1); then
  echo "$sign_output" >&2
  echo "Signing failed; the installed app was left as it was." >&2
  exit 1
fi
codesign --verify --deep --strict "$APP"

# The swap: the old app moves into staging (deleted on exit), the new one takes its place.
[ -e "$DEST" ] && mv "$DEST" "$STAGING/previous.app"
mv "$APP" "$DEST" || { [ -e "$STAGING/previous.app" ] && mv "$STAGING/previous.app" "$DEST"; echo "Could not install the new app; the old one is back." >&2; exit 1; }
touch "$DEST"   # nudge Finder/Dock to refresh the icon
echo "Done: $DEST"
