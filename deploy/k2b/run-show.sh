#!/bin/sh
umask 077
while true; do
    binary=/usr/local/bin/promin
    if [ -x ./current ]; then binary=./current; fi
    "$binary" 127.0.0.1 &
    pid=$!
    echo "$pid" >server.pid
    wait "$pid"
    sleep 1
done
