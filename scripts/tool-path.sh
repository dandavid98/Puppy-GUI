# Where Puppy's scripts find node, npm and git. Sourced (from the repo root) by setup.sh, make-app.sh and update-app.sh,
# because an update runs them from an app opened in Finder, whose PATH has none of what your shell's startup files add.
# So: the usual install folders, plus nvm's newest node. nvm only adds itself in an interactive shell, and the app stops
# asking your shell for its PATH after 3 seconds, which loading nvm can take longer than (seen on a teammate's Mac: they
# had edited these scripts by hand to get updates to find node). Safe under `set -euo pipefail`.
nvm_node=$(ls -d "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin 2>/dev/null | sort -V | tail -1 || true)
export PATH="$HOME/.local/bin${nvm_node:+:$nvm_node}:/opt/homebrew/bin:/usr/local/bin:$PATH" NODE_NO_WARNINGS=1
unset nvm_node
