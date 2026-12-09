#!/bin/bash
# Bring this Mac's Puppy fully up to date, whatever state it is in: the one paste for teammates (README, "Get the latest").
# It runs straight from GitHub, so even a copy too old to update itself gets the newest version of this script:
#
#   cd "$(plutil -extract puppySource raw -o - ~/Applications/Puppy.app/Contents/Resources/app/package.json)" && git fetch -q origin && bash -c "$(git show origin/main:scripts/get-latest.sh)"
#
# `bash -c`, not a pipe: piped in, this script would be stdin, and the first command that reads stdin would eat the rest of it.
# For people who use Puppy. Nothing of theirs is lost: edits go to git stash, clashing commits to a branch of their own
# (scripts/catch-up.sh), and old copies of Puppy.app, which updates never reach, to the Trash.
set -euo pipefail
DEST="$HOME/Applications/Puppy.app"   # the only copy updates install to (scripts/make-app.sh)
BUNDLE_ID="com.puppy.desktop"
SYSTEM_APPS="${PUPPY_SYSTEM_APPS:-/Applications}"   # only tests point this elsewhere: they must never move a real app
say() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nStopped: %s\n' "$1" >&2; exit 1; }
puppy_running() { pgrep -xq Puppy; }

[ -d .git ] || fail "this is not Puppy's code folder. Paste the whole command: it starts by going there."

# Any copy, not only $DEST: a second copy still open is what keeps an old Puppy (and its "update ready") on screen,
# because Puppy runs once and the freshly installed one would hand over to it and quit.
say "Quitting Puppy"
if puppy_running; then
  osascript -e "quit app id \"$BUNDLE_ID\"" >/dev/null 2>&1 || true
  for _ in $(seq 20); do puppy_running || break; sleep 1; done
  if puppy_running; then pkill -x Puppy || true; sleep 2; fi
  puppy_running && fail "Puppy would not quit. Quit it yourself (Cmd+Q), then paste the command again."
fi
echo "Puppy is closed."

say "Getting the latest code"
# GitHub's copy, as this folder's may be too old to have it. eval rather than `source <(...)`, which some bash 3 builds read as empty.
eval "$(git show origin/main:scripts/catch-up.sh)"
catch_up || fail "$CATCH_UP_FAILURE"
echo "Code is at $(git log -1 --format='%h %s')"
[ -z "$CATCH_UP_NOTES" ] || echo "$CATCH_UP_NOTES"

say "Moving old copies of Puppy to the Trash"
moved=0
here=$(pwd -P)   # physical paths on both sides: a symlink on the way (/var is /private/var) makes text comparisons lie
while IFS= read -r copy; do
  [ -n "$copy" ] && [ "$copy" != "$DEST" ] || continue
  real=$(cd "$copy" 2>/dev/null && pwd -P) || continue
  case "$real" in "$here"/*) continue ;; esac   # build leftovers inside the code folder are not apps anyone opens
  [ "$(plutil -extract CFBundleIdentifier raw -o - "$copy/Contents/Info.plist" 2>/dev/null)" = "$BUNDLE_ID" ] || continue
  moved=1
  if mv "$copy" "$HOME/.Trash/$(basename "$copy" .app) (old copy $(date +%H%M%S)-$RANDOM).app"; then
    echo "Moved to the Trash: $copy"
  else
    echo "Could not move $copy: drag it to the Trash yourself."
  fi
done < <({ mdfind "kMDItemCFBundleIdentifier == '$BUNDLE_ID'" 2>/dev/null; ls -d "$SYSTEM_APPS"/*Puppy*.app "$HOME"/Desktop/*Puppy*.app "$HOME"/Downloads/*Puppy*.app 2>/dev/null; } | sort -u)
[ "$moved" = 1 ] && echo "If Puppy was in your Dock, open it once and choose Options > Keep in Dock again." || echo "None found."

say "Installing the latest Puppy"
exec bash scripts/setup.sh
