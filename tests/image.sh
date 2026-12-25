#!/bin/sh
# Starts the Docker image as the NAS does (its own user, a time zone, an empty data folder), looks at the page and stops it.
# sh tests/image.sh IMAGE
set -eu
name=mystory-image-test
trap 'docker rm -f $name >/dev/null 2>&1; docker volume rm $name >/dev/null 2>&1' EXIT
docker volume create $name >/dev/null
docker run --rm -v $name:/data "$1" chown 1026:100 /data
docker run -d --name $name --user 1026:100 -e TZ=Pacific/Auckland -v $name:/data "$1" >/dev/null
get='import sys, urllib.request as u; r = u.urlopen("http://127.0.0.1:8765/" + sys.argv[1]).read(); print(len(r)); assert sys.argv[2].encode() in r'
i=0
until docker exec $name python -c "$get" "" "My Own Story"; do
  i=$((i + 1)); [ $i -lt 20 ] || { docker logs $name; exit 1; }
  sleep 1
done
docker exec $name python -c "$get" cafe-catalog.json levels
docker exec $name python -c "$get" api/status auth
docker exec $name python -c 'import time; assert time.tzname[0] == "NZST", time.tzname'
docker exec $name sh -c 'touch /data/x && test ! -e /app/config.local.json && test ! -e /app/data'
docker stop -t 20 $name >/dev/null
docker logs $name 2>&1 | grep "MyOwnStory stopped"
test "$(docker inspect -f '{{.State.ExitCode}}' $name)" = 0
echo "The image works"
