# Bring the current branch up to date with GitHub whatever is in the way, losing nothing. Sourced by setup.sh and
# update-app.sh: Puppy's code folder belongs to people who use Puppy, not work on it, so their edits and commits must
# never be what stops an update. Only as much is moved out of the way as has to be, in this order:
#   1. a plain fast-forward, when nothing of yours is in the way (the usual case: then nothing is touched)
#   2. npm's own rewrite of package-lock.json is dropped (another npm version, same packages; npm install makes it again)
#   3. your uncommitted edits are set aside with git stash
#   4. your own commits are replayed on top of GitHub's, or, if they clash, kept on a branch of their own
# Leaves CATCH_UP_NOTES (what was set aside, in plain words, for the person) or CATCH_UP_FAILURE (why it could not).
# Safe under `set -euo pipefail` (setup.sh runs that way).

# A stash and a replay are commits, and git wants a name for them. On a Mac where git was never told one, they are Puppy's.
as_someone() {
  if git config user.email >/dev/null 2>&1; then
    "$@"
  else
    GIT_AUTHOR_NAME=Puppy GIT_AUTHOR_EMAIL=puppy@localhost GIT_COMMITTER_NAME=Puppy GIT_COMMITTER_EMAIL=puppy@localhost "$@"
  fi
}

# "a, b, c and 2 more", from file names one a line on stdin.
name_files() {
  local files count
  files=$(grep . || true)
  count=$(printf '%s' "$files" | grep -c . || true)
  printf '%s' "$(printf '%s\n' "$files" | head -3 | paste -sd ',' - | sed 's/,/, /g')"
  if [ "$count" -gt 3 ]; then printf ' and %s more' "$((count - 3))"; fi
  return 0
}

fast_forward() { git merge --ff-only --quiet '@{u}' >/dev/null 2>&1; }

catch_up() {
  CATCH_UP_NOTES="" CATCH_UP_FAILURE=""
  local branch edited saved
  branch=$(git symbolic-ref --quiet --short HEAD) || { CATCH_UP_FAILURE="The code in $(pwd) is not on a branch, so there is nothing to bring up to date."; return 1; }
  git fetch --quiet || { CATCH_UP_FAILURE="Puppy could not reach GitHub to get the new code. Are you online?"; return 1; }
  fast_forward && return 0

  git checkout -- package-lock.json 2>/dev/null || true
  edited=$(git diff --name-only HEAD | name_files)
  if [ -n "$edited" ]; then
    as_someone git stash push --quiet -m "Set aside by Puppy's update, $(date '+%Y-%m-%d %H:%M')" ||
      { CATCH_UP_FAILURE="Your uncommitted edits to $edited are in the way, and Puppy could not set them aside."; return 1; }
    CATCH_UP_NOTES="Your uncommitted edits to $edited were set aside. To see them: git stash show -p. To bring them back: git stash pop."
  fi
  fast_forward && return 0

  if as_someone git rebase --quiet '@{u}' >/dev/null 2>&1; then
    CATCH_UP_NOTES="${CATCH_UP_NOTES:+$CATCH_UP_NOTES }Your own commits were put back on top of the new code."
    return 0
  fi
  git rebase --abort >/dev/null 2>&1 || true
  saved="puppy-saved-$(date +%Y%m%d-%H%M%S)"
  # Not redirected: if even this fails (a file of yours that git does not track, in the new code's way), update.log has git's words.
  if git branch "$saved" && git switch --quiet -C "$branch" '@{u}'; then
    CATCH_UP_NOTES="${CATCH_UP_NOTES:+$CATCH_UP_NOTES }Your own commits clash with the new code, so they were kept on the branch $saved, and this copy now matches GitHub."
    return 0
  fi
  CATCH_UP_FAILURE="Something in $(pwd) is in the way of the new code, and Puppy could not move it aside."
  return 1
}
