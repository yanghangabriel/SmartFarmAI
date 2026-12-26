#!/bin/sh
set -eu
umask 077

password_file=/mosquitto/data/passwords
mosquitto_passwd -b -c "$password_file" smartfarm-worker "$MQTT_WORKER_PASSWORD"
mosquitto_passwd -b "$password_file" north-01 "$MQTT_NORTH_PASSWORD"
mosquitto_passwd -b "$password_file" south-01 "$MQTT_SOUTH_PASSWORD"
chown -R mosquitto:mosquitto /mosquitto/data
exec mosquitto -c /mosquitto/config/mosquitto.conf
