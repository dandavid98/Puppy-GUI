# Where Puppy's scripts find node, npm and git. Sourced (from the repo root) by setup.sh, make-app.sh and update-app.sh,
# because an update runs them from an app opened in Finder, whose PATH has none of what your shell's startup files add.
# Your PATH comes first: the node you chose (in Terminal, say nvm's) is the node that builds. After it, the places node
# usually is, for when your PATH has none: nvm's newest (nvm only adds itself in an interactive shell, and the app stops
# asking your shell for its PATH after 3 seconds, which loading nvm can exceed), ~/.local/bin, Homebrew. Putting
# ~/.local/bin ahead of your PATH, as this once did, built with a nodejs-wheel wrapper instead of a teammate's nvm node.
# Safe under `set -euo pipefail`.
nvm_node=$(ls -d "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin 2>/dev/null | sort -V | tail -1 || true)
export PATH="$PATH${nvm_node:+:$nvm_node}:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin" NODE_NO_WARNINGS=1
unset nvm_node
