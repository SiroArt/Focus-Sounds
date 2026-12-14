#!/bin/sh
# Underruns the browser itself reports (AudioContext.playbackStats) while a style plays on a starved core.
# usage: tools/clickscan/underruns.sh <hooksBuild> <genreId> [hogs=5] [seconds=30]   (pins Chromium to core 3 and competes with busy loops)
D=$1; G=$2; H=${3:-5}; SEC=${4:-30}
S=${TMPDIR:-/tmp}/clickscan-$$; mkdir -p $S
printf '#!/bin/sh\nexec taskset -c 3 /usr/bin/chromium "$@"\n' > $S/chromium-pinned; chmod +x $S/chromium-pinned
P=""; i=0; while [ $i -lt $H ]; do taskset -c 3 sh -c 'while :; do :; done' & P="$P $!"; i=$((i+1)); done
WATCH=1 CHROMIUM=$S/chromium-pinned SKIP_OFFLINE=1 STATE="{\"genreId\":\"$G\",\"medley\":false}" DIST=$D node "$(dirname "$0")/capture.mjs" 11 $SEC $S/out >/dev/null 2>&1
kill $P 2>/dev/null
node -e "const j=require('$S/out/watch.json');const s=j.stats[j.stats.length-1].s;console.log('$G hogs=$H', 'underruns', s.underrunEvents, 'lost', s.underrunDuration.toFixed(2)+'s of', s.totalDuration.toFixed(0)+'s')"
rm -rf $S
