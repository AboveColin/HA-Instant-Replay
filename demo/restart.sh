#!/bin/sh
# Starts the demo house again in the background and waits until it is ready.
# PYTHON chooses the environment, DEMO_FOLDER and DEMO_PORT where it runs.
cd "$(dirname "$0")/.." || exit 1
python="${PYTHON:-.venv/bin/python}"
folder="${DEMO_FOLDER:-.demo}"
log="$folder.log"
pid="$folder.pid"
if [ -f "$pid" ]; then
  kill "$(cat "$pid")" 2>/dev/null
  while kill -0 "$(cat "$pid")" 2>/dev/null; do sleep 0.2; done
fi
rm -f "$folder/access.json"
"$python" demo/run.py --folder "$folder" --port "${DEMO_PORT:-8199}" > "$log" 2>&1 &
echo $! > "$pid"
for second in $(seq 1 180); do
  [ -f "$folder/access.json" ] && { tail -1 "$log"; exit 0; }
  kill -0 "$(cat "$pid")" 2>/dev/null || break
  grep -q "Setup failed for 'frontend'" "$log" && { kill "$(cat "$pid")"; break; }
  sleep 1
done
grep -m 5 ERROR "$log" || tail -20 "$log"
exit 1
