#!/bin/bash
# Makes a fresh Ubuntu server run the atlas and keep itself up to date. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(id -u)" != 0 ]; then
  echo 'Run this as root.' >&2
  exit 1
fi
[ -f .env ] || cp .env.example .env

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy docker.io docker-compose-v2 unattended-upgrades

# Security updates install themselves. If one needs a restart, it happens at night.
cat > /etc/apt/apt.conf.d/60yesterglobe <<'CONF'
APT::Periodic::Enable "1";
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
CONF

# On a small server an update of the system must not push the atlas out of memory.
if [ -z "$(swapon --show --noheadings)" ] && [ "$(awk '/^MemTotal/ {print $2}' /proc/meminfo)" -lt 3000000 ]; then
  [ -f /swapfile ] || fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile > /dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Passwords are guessed all day long. Only if there is a key, or nobody could log in any more.
if [ -s /root/.ssh/authorized_keys ]; then
  echo 'PasswordAuthentication no' > /etc/ssh/sshd_config.d/00-keys-only.conf
  systemctl reload ssh
fi

cat > /etc/systemd/system/yesterglobe-update.service <<UNIT
[Unit]
Description=Fetch the newest version of the atlas
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart="$PWD/update.sh"
UNIT
cat > /etc/systemd/system/yesterglobe-update.timer <<'UNIT'
[Unit]
Description=Look for a new version of the atlas every five minutes

[Timer]
OnBootSec=1min
OnUnitInactiveSec=5min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload

./update.sh
systemctl enable --now yesterglobe-update.timer
docker compose ps
[ -f config/operator.json ] ||
  echo 'There is no config/operator.json yet, so the page with legal notice and privacy is missing.'
