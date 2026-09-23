#!/usr/bin/env bash
#
# Installs the AX Engineering Harness CLI and the global /ax-init Claude Code skill.
#
# There is no npm release yet, so this builds the CLI from source and links it.
# Run it from a clone, or let it fetch one:
#
#   curl -fsSL https://raw.githubusercontent.com/Hen-Heang/ax-engineering-harness/main/install.sh | bash
#
# It is safe to run more than once. It writes to three places and nowhere else: the
# source directory it builds in, npm's global prefix (the `ax` command), and your
# Claude configuration directory (the /ax-init skill, never overwritten without
# --force). It contains no credentials and asks for none.
#
# Options:
#   --ref <name>       Branch or tag to fetch when cloning. Default: main.
#   --install-dir <p>  Where to keep fetched source. Default: ~/.local/share/ax-harness.
#   --source <path>    An existing clone to build from instead of fetching one.
#   --skip-skill       Install the CLI but not the /ax-init skill.
#   --force            Replace an existing /ax-init skill whose contents differ.

set -euo pipefail

REPOSITORY_URL='https://github.com/Hen-Heang/ax-engineering-harness.git'
MINIMUM_NODE_MAJOR=24
UNSUPPORTED_NODE_MAJOR=27

ref='main'
install_dir="${XDG_DATA_HOME:-$HOME/.local/share}/ax-harness"
source_dir=''
skip_skill=0
force=0

step() { printf '\n==> %s\n' "$1"; }

fail() {
  printf '\nInstall failed: %s\n' "$1" >&2
  shift
  for hint in "$@"; do printf '  %s\n' "$hint" >&2; done
  exit 1
}

# Piped through `curl | bash`, $0 is the shell rather than this file, so the header
# cannot be read back out of it. Print the options directly in that case.
usage() {
  if [ -f "${BASH_SOURCE[0]:-}" ]; then
    sed -n '3,21p' "${BASH_SOURCE[0]}" | sed 's/^#\{1,\} \{0,1\}//'
    return
  fi
  cat <<'USAGE'
Installs the AX Engineering Harness CLI and the global /ax-init Claude Code skill.

Options:
  --ref <name>       Branch or tag to fetch when cloning. Default: main.
  --install-dir <p>  Where to keep fetched source. Default: ~/.local/share/ax-harness.
  --source <path>    An existing clone to build from instead of fetching one.
  --skip-skill       Install the CLI but not the /ax-init skill.
  --force            Replace an existing /ax-init skill whose contents differ.
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --ref) ref="${2:?--ref needs a value}"; shift 2 ;;
    --install-dir) install_dir="${2:?--install-dir needs a value}"; shift 2 ;;
    --source) source_dir="${2:?--source needs a value}"; shift 2 ;;
    --skip-skill) skip_skill=1; shift ;;
    --force) force=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) fail "Unknown option $1" 'Run with --help to see the options.' ;;
  esac
done

is_harness_root() {
  [ -n "${1:-}" ] && [ -f "$1/package.json" ] &&
    grep -q '"name": *"ax-engineering-harness"' "$1/package.json"
}

printf 'AX Engineering Harness installer\n'
printf -- '--------------------------------\n'

# ---------------------------------------------------------------- prerequisites

step 'Checking prerequisites'

command -v node >/dev/null 2>&1 || fail 'Node.js was not found on PATH.' \
  "AX needs Node $MINIMUM_NODE_MAJOR or newer." \
  'Install it from https://nodejs.org (the LTS build), then run this again.'

node_version="$(node --version | sed 's/^v//')"
node_major="${node_version%%.*}"
case "$node_major" in
  '' | *[!0-9]*) fail "Could not read the Node.js version (got '$node_version')." ;;
esac
[ "$node_major" -ge "$MINIMUM_NODE_MAJOR" ] || fail "Node.js $node_version is too old." \
  "AX needs Node $MINIMUM_NODE_MAJOR or newer. Upgrade from https://nodejs.org and run this again."
if [ "$node_major" -ge "$UNSUPPORTED_NODE_MAJOR" ]; then
  # Stating the limit is more useful than refusing: it may well work.
  printf 'warning: Node.js %s is newer than this release was tested against (< %s).\n' \
    "$node_version" "$UNSUPPORTED_NODE_MAJOR" >&2
fi
printf '  node    %s\n' "$node_version"

command -v npm >/dev/null 2>&1 || fail 'npm was not found on PATH.' \
  'It normally ships with Node.js. Reinstall Node from https://nodejs.org.'
printf '  npm     %s\n' "$(npm --version)"

# ----------------------------------------------------------------------- source

step 'Locating the harness source'

script_dir=''
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [ -n "$source_dir" ]; then
  is_harness_root "$source_dir" ||
    fail "--source does not look like an ax-engineering-harness checkout: $source_dir"
  root="$(cd "$source_dir" && pwd)"
elif is_harness_root "$script_dir"; then
  # Running from a clone, which is the normal case during development.
  root="$script_dir"
else
  command -v git >/dev/null 2>&1 ||
    fail 'git was not found on PATH, and there is no local checkout to build from.' \
      'Install Git from https://git-scm.com, or clone the repository yourself and' \
      'run this script from inside it.'

  if [ -d "$install_dir/.git" ]; then
    # Somebody else's work may be in here. Updating is fine; discarding is not, so a
    # dirty checkout stops the install rather than being reset.
    if [ -n "$(git -C "$install_dir" status --porcelain)" ]; then
      fail "The checkout at $install_dir has uncommitted changes." \
        'Nothing was touched. Commit or remove them, or pass --source to build' \
        'from a different clone.'
    fi
    printf '  updating %s\n' "$install_dir"
    git -C "$install_dir" fetch --depth 1 origin "$ref"
    git -C "$install_dir" checkout --detach FETCH_HEAD
  else
    if [ -d "$install_dir" ] && [ -n "$(ls -A "$install_dir" 2>/dev/null)" ]; then
      fail "$install_dir already exists and is not an ax-engineering-harness checkout." \
        'Pass --install-dir to choose somewhere else, or remove that directory yourself.'
    fi
    printf '  cloning into %s\n' "$install_dir"
    git clone --depth 1 --branch "$ref" "$REPOSITORY_URL" "$install_dir"
  fi
  root="$(cd "$install_dir" && pwd)"
fi

printf '  source  %s\n' "$root"

# ------------------------------------------------------------------------ build

step 'Installing dependencies'
(cd "$root" && npm install)

step 'Building the harness and the CLI'
(cd "$root" && npm run build --workspace @ax-harness/core)
(cd "$root" && npm run build --workspace @ax-harness/cli)

step 'Linking the ax command'
(cd "$root/packages/cli" && npm link)

# ----------------------------------------------------------------- verification

step 'Verifying the installation'

prefix="$(npm prefix -g)"
ax_command="$prefix/bin/ax"
if [ ! -x "$ax_command" ]; then ax_command="$prefix/ax"; fi
[ -x "$ax_command" ] || fail "npm link did not produce an ax executable under $prefix." \
  'Run `npm link` inside packages/cli and read its output.'

reported="$("$ax_command" --version)"
[ -n "$reported" ] || fail 'The ax command was installed but did not run.'
printf '  ax      %s\n' "$reported"

if ! command -v ax >/dev/null 2>&1; then
  printf 'warning: ax was installed under %s, which is not on this shell PATH.\n' "$prefix" >&2
  printf '  Open a new shell, or add that directory to PATH, before using ax.\n' >&2
fi

# ----------------------------------------------------------------- claude skill

if [ "$skip_skill" -eq 1 ]; then
  step 'Skipping the Claude Code skill (--skip-skill)'
else
  step 'Installing the global /ax-init skill'
  # The skill text lives in the harness repository and is written by the CLI, so this
  # script never carries a second copy of it that could drift.
  skill_args='--write'
  if [ "$force" -eq 1 ]; then skill_args='--write --force'; fi
  # shellcheck disable=SC2086
  "$ax_command" claude-skill $skill_args ||
    printf 'warning: the CLI is installed, but the /ax-init skill was not written.\n' >&2
fi

# ----------------------------------------------------------------------- summary

printf '\n'
printf 'AX Engineering Harness installed.\n'
printf '\n'
printf 'Next:\n\n'
printf '  cd <your-project>\n'
printf '  claude\n'
printf '\nThen run:\n\n'
printf '  /ax-init\n'
printf '\nOnce a project is initialized it has its own commands, all prefixed ax-:\n\n'
printf '  /ax-task /ax-plan /ax-dev /ax-debug /ax-review /ax-ui-review /ax-verify\n'
printf '  /ax-git /ax-pr /ax-deploy     (delivery: preview first, act only on an approved plan)\n'
printf '\nOr use the CLI directly:\n\n'
printf '  ax init          # preview an adoption; writes nothing\n'
printf '  ax init --write  # create the files it listed\n'
printf '  ax doctor        # what is declared, what exists, what could run\n'
printf '  ax quality       # the declared pipeline; --execute runs it\n'
printf '  ax git / ax pr / ax ci / ax deploy   # delivery; each previews unless --execute\n'
printf '  ax migrate       # bring an older workspace up to date\n'
printf '\nTo remove it later: npm rm -g @ax-harness/cli\n\n'
