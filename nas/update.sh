#!/bin/sh
# Gets the newest version of My Own Story when there is one. The NAS runs this every 15 minutes as root (Control Panel >
# Task Scheduler). Before an update the app finishes the scene it is writing, and her data is copied to backups/.
# What it did is in update.log.
PATH=/usr/local/bin:/usr/bin:/bin:$PATH
KEEP=20 # backups
cd "$(dirname "$0")" || exit 1
umask 077
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a update.log; }

# one at a time; a lock left behind by a NAS that was switched off doesn't count for long
find . -maxdepth 1 -name .updating -mmin +60 -exec rmdir {} \;
mkdir .updating 2>/dev/null || exit 0
trap 'rmdir .updating' EXIT

old=$(docker inspect -f '{{.Image}}' myownstory 2>/dev/null)
if ! out=$(docker compose pull -q 2>&1); then
  say "Couldn't look for a new version: $(echo "$out" | tail -n 1)"
  exit 1
fi
new=$(docker image inspect -f '{{.Id}}' "$(docker compose config --images)" 2>/dev/null)
[ -n "$new" ] || { say "Couldn't find the new version"; exit 1; }
if [ "$old" = "$new" ]; then
  echo "Nothing new"
  exit 0
fi

say "New version: ${new#sha256:}"
docker compose stop >/dev/null 2>&1
mkdir -p backups
copy="backups/$(date '+%Y-%m-%d-%H%M%S')-before-$(echo "${new#sha256:}" | cut -c1-8).tar.gz"
if ! { tar -czf backups/.unfinished --exclude=config.local.json data && mv backups/.unfinished "$copy"; }; then # not without a copy
  rm -f backups/.unfinished
  docker compose start >/dev/null 2>&1
  say "Couldn't copy her data, so the old version stays"
  exit 1
fi
ls -1 backups/*.tar.gz | sort -r | tail -n +$((KEEP + 1)) | while read -r f; do rm -f "$f"; done

if ! out=$(docker compose up -d 2>&1); then
  say "The new version didn't start: $(echo "$out" | tail -n 1)"
  exit 1
fi
i=0
until docker exec myownstory python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8765/', timeout=4)" >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 20 ] || { say "The new version started but doesn't answer. To go back, put an earlier number in VERSION in .env"; exit 1; }
  sleep "${PAUSE:-3}"
done
say "Updated. Her data from before is in $copy"
[ -z "$old" ] || docker rmi "$old" >/dev/null 2>&1 # only this app's old version
exit 0
