#!/usr/bin/env bash
# Sets up a fresh Ubuntu 24.04 machine to run Whitelark's builds (docs/PLAN-hosting-box.md, step 2). Run it on the
# box, as a user who may sudo; running it again is safe. It installs Docker, security updates that install and
# reboot by themselves at night, log rotation, a swap file, and clones the public repository to /opt/whitelark.
# It opens no ports. infra/.env (the keys) is not copied here: infra/box/deploy.sh --env sends it from the Mac.
#
#   curl -fsSL https://raw.githubusercontent.com/nkskaare/whitelark/main/infra/box/setup.sh | bash
set -euo pipefail

REPO=${WHITELARK_REPO:-https://github.com/nkskaare/whitelark.git}
DIR=/opt/whitelark
SWAP_GB=${SWAP_GB:-4}

say() { printf '\n== %s\n' "$*"; }

say "Packages: git, automatic security updates"
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ca-certificates curl git unattended-upgrades >/dev/null

# Docker from Docker's own apt repository: Ubuntu's Compose can be too old for `!override` in docker-compose.box.yml.
say "Docker and Compose, from Docker's repository"
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null

say "Security updates install by themselves, and reboot at 04:00 when they need to"
sudo tee /etc/apt/apt.conf.d/52whitelark >/dev/null <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
CONF
sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF

say "Docker: logs kept small, started at boot"
sudo mkdir -p /etc/docker
sudo tee /etc/docker/daemon.json >/dev/null <<'CONF'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "3" } }
CONF
sudo systemctl enable --now docker >/dev/null
sudo systemctl restart docker
sudo usermod -aG docker "$USER"

if ! swapon --show | grep -q /swapfile; then
  say "A ${SWAP_GB} GB swap file, against memory peaks"
  sudo fallocate -l "${SWAP_GB}G" /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

say "The code in $DIR"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  sudo mkdir -p "$DIR"
  sudo chown "$USER:$USER" "$DIR"
  git clone -q "$REPO" "$DIR"
fi

say "Done"
echo "Next, from the Mac: infra/box/deploy.sh --env   (sends infra/.env, then builds and starts the stack)"
echo "Log out and in once, so this user may run docker without sudo."
