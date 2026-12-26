#!/bin/sh
set -eu
umask 077
mkdir -p /mosquitto/data/tls
cp /run/mqtt-tls/server.pem /run/mqtt-tls/server-key.pem /mosquitto/data/tls/
chmod 600 /mosquitto/data/tls/server*
exec /bin/sh /smartfarm-passwords.sh
