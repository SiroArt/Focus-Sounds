#!/bin/sh
# Opens Focus Sounds in its own Chromium window. No server needed.
dir=$(cd "$(dirname "$0")" && pwd)
[ -f "$dir/dist-single/index.html" ] || (cd "$dir" && npm run build)
exec chromium --app="file://$dir/dist-single/index.html"
