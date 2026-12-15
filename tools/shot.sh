#!/bin/bash
# Headless screenshot of the dev server for visual checks.
# usage: tools/shot.sh "<query string>" out.png [width height budget_ms]
Q="$1"; OUT="$2"; W="${3:-1440}"; H="${4:-900}"; B="${5:-20000}"
CHROME="/Applications/Google Chrome 2.app/Contents/MacOS/Google Chrome"
PROFILE="${TMPDIR:-/tmp}/aether-chrome-profile"
mkdir -p "$PROFILE"
"$CHROME" --headless=new --user-data-dir="$PROFILE" --no-first-run --disable-extensions \
  --use-angle=metal --enable-gpu --ignore-gpu-blocklist --enable-webgl \
  --hide-scrollbars --window-size="$W,$H" --virtual-time-budget="$B" \
  --enable-logging=stderr --v=0 \
  --screenshot="$OUT" "http://127.0.0.1:5192/?$Q" 2>&1 | grep -E "CONSOLE|Error|error|AETHER" | grep -v -E "Fontconfig|dbus|GCM|registration_request|DEPRECATED_ENDPOINT|on_device_model|optimization_guide" | head -40
