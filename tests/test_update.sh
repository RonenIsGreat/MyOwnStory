#!/bin/sh
# nas/update.sh with a pretend docker: sh tests/test_update.sh
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
mkdir -p "$t/bin" "$t/app/data"; cp "$root/nas/update.sh" "$t/app/"; echo cats > "$t/app/data/cafe.json"; echo secret > "$t/app/data/config.local.json"
cat > "$t/bin/docker" <<'D'
#!/bin/sh
echo "$*" >> "$T/calls"
case "$*" in
  "inspect "*) cat "$T/running" ;;
  "compose pull -q") [ ! -e "$T/offline" ] || { echo no internet >&2; exit 1; } ;;
  "compose config --images") echo img:latest ;;
  "image inspect "*) cat "$T/latest" ;;
  "compose up -d") cp "$T/latest" "$T/running" ;;
  "exec "*) [ ! -e "$T/broken" ] ;;
esac
D
chmod +x "$t/bin/docker"
# the script puts the system's folders first: ours has to come before them
sed -i "s#^PATH=.*#PATH=$t/bin:\$PATH#" "$t/app/update.sh"
export T="$t" PAUSE=0
run() { : > "$t/calls"; out=$(sh "$t/app/update.sh" 2>&1); code=$?; }
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1: $out"; exit 1; fi; }
backups() { ls "$t/app/backups" 2>/dev/null | wc -l; }

echo sha256:a > "$t/running"; echo sha256:a > "$t/latest"; run
ok "nothing new: nothing is touched" '[ $code = 0 ] && ! grep -q "stop\|up -d" "$t/calls" && [ "$(backups)" -eq 0 ] && [ ! -e "$t/app/update.log" ]'
echo sha256:b > "$t/latest"; run
ok "a new version is started after a copy" '[ $code = 0 ] && grep -q "up -d" "$t/calls" && grep -q "rmi sha256:a" "$t/calls" && [ "$(backups)" -eq 1 ]'
ok "the copy has her data, not the passwords" 'l=$(tar -tzf "$t"/app/backups/*.tar.gz) && echo "$l" | grep -q cafe.json && ! echo "$l" | grep -q config.local'
touch "$t/offline"; run; rm "$t/offline"
ok "without internet the app stays up" '[ $code = 1 ] && ! grep -q "stop" "$t/calls" && grep -q "no internet" "$t/app/update.log"'
echo sha256:c > "$t/latest"; mv "$t/app/data" "$t/app/gone"; run; mv "$t/app/gone" "$t/app/data"
ok "no copy, no update" '[ $code = 1 ] && grep -q "compose start" "$t/calls" && ! grep -q "up -d" "$t/calls" && [ "$(backups)" -eq 1 ]'
touch "$t/broken"; run; rm "$t/broken"
ok "a version that doesn't answer is reported" '[ $code = 1 ] && grep -q "answer" "$t/app/update.log" && ! grep -q rmi "$t/calls"'
mkdir "$t/app/.updating"; echo sha256:d > "$t/latest"; run; rmdir "$t/app/.updating"
ok "one at a time" '[ $code = 0 ] && [ ! -s "$t/calls" ]'
for i in $(seq 10 40); do touch "$t/app/backups/2020-01-01-0000$i.tar.gz"; done; run
ok "old copies go, the newest stay" '[ "$(backups)" -eq 20 ] && [ "$(ls "$t/app/backups" | grep -vc ^2020)" -ge 3 ]'
ok "the lock is gone" '[ ! -e "$t/app/.updating" ]'
