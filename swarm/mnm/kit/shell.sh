# Read by the shell of MnM's Claude agents before each command (BASH_ENV, see hook.mjs): test commands go through `kit typed`, everything else runs as it is.
unset BASH_ENV
if [ -n "$MNM_BASH_ENV" ] && [ -r "$MNM_BASH_ENV" ]; then . "$MNM_BASH_ENV"; fi
MNM_KIT="${BASH_SOURCE[0]%/*}/kit.mjs"
if [ "$MNM_PLAIN" != 1 ] && [ -r "$MNM_KIT" ]; then
  _mnm() { command node "$MNM_KIT" $MNM_WHO typed -- "$@"; }
  node() { if [ "$1" = --test ]; then _mnm node "$@"; else command node "$@"; fi; }
  python() { if [ "$1" = -m ] && { [ "$2" = pytest ] || [ "$2" = unittest ]; }; then _mnm python "$@"; else command python "$@"; fi; }
  python3() { if [ "$1" = -m ] && { [ "$2" = pytest ] || [ "$2" = unittest ]; }; then _mnm python3 "$@"; else command python3 "$@"; fi; }
  pytest() { _mnm pytest "$@"; }
fi
