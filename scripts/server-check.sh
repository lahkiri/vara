#!/usr/bin/env bash
# Runs what docs/DOCKER.md and docs/DEPLOYMENT.md tell people to type, on a throw-away machine (GitHub's):
#   scripts/server-check.sh docker | systemd
set -euo pipefail
cd "$(dirname "$0")/.."
step() { printf '\n== %s\n' "$*"; }
want() { [ "$1" = "$2" ] || { echo "expected $2, got $1: ${3:-}"; exit 1; }; echo "ok: ${3:-}"; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
wait_up() { for _ in $(seq 1 60); do curl -sf "$1/api/health" >/dev/null && return 0; sleep 1; done; echo "no answer at $1"; return 1; }
token_in() { grep -oE '#token=[A-Za-z0-9_-]+' | head -1 | cut -d= -f2; }

if [ "$1" = docker ]; then
  cd deploy
  step 'the guide: build and start'
  cp vara.env.example .env
  mkdir -p workspace && sudo chown 1000:1000 workspace
  docker compose up -d --build
  wait_up http://127.0.0.1:7777
  T=$(docker compose logs vara | token_in)
  [ -n "$T" ] || { docker compose logs vara; exit 1; }
  step 'who may come in'
  want "$(code http://127.0.0.1:7777/api/sessions)" 401 'no token, no entry'
  want "$(code -H "authorization: Bearer $T" http://127.0.0.1:7777/api/sessions)" 200 'the link from the log signs in'
  step 'what it runs as, and what it may write'
  want "$(docker compose exec -T vara id -u)" 1000 'not root'
  docker compose exec -T vara sh -c 'echo hi > /workspace/a.txt && git -C /workspace init -q && rg -q hi /workspace'
  want "$(cat workspace/a.txt)" hi 'the project folder is shared with this machine'
  if docker compose exec -T vara sh -c 'echo x > /app/x' 2>/dev/null; then echo 'the image is writable'; exit 1; fi
  step 'the doctor'
  docker compose exec -T vara vara --version
  docker compose exec -T vara vara doctor --server || true
  step 'healthy, and the same link after a restart'
  for _ in $(seq 1 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' vara)" = healthy ] && break; sleep 2; done
  want "$(docker inspect -f '{{.State.Health.Status}}' vara)" healthy 'docker calls it healthy'
  docker compose stop
  want "$(docker inspect -f '{{.State.ExitCode}}' vara)" 0 'a clean stop'
  docker compose up -d && wait_up http://127.0.0.1:7777
  want "$(code -H "authorization: Bearer $T" http://127.0.0.1:7777/api/sessions)" 200 'still signed in'
  step 'a lost link'
  docker compose stop
  docker compose run --rm -T vara serve --rotate-token > /tmp/rotate.log 2>&1 &
  sleep 12
  docker ps -q --filter name=vara-run | xargs -r docker stop >/dev/null
  N=$(token_in < /tmp/rotate.log || true); cat /tmp/rotate.log | sed 's/#token=.*/#token=.../'
  docker compose up -d && wait_up http://127.0.0.1:7777
  want "$(code -H "authorization: Bearer $T" http://127.0.0.1:7777/api/sessions)" 401 'the old link is dead'
  want "$(code -H "authorization: Bearer $N" http://127.0.0.1:7777/api/sessions)" 200 'the new one works'
  step 'the backup'
  docker compose stop
  docker run --rm -v vara_vara-data:/data -v "$PWD":/out busybox tar czf /out/vara-data.tgz -C /data .
  tar tzf vara-data.tgz | grep -q 'host/owner-token.sha256' && echo 'ok: the data is in it'
  step 'more tools inside'
  docker build -q -t vara:local - <<'EOF'
FROM vara:local
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
USER node
EOF
  docker compose up -d && wait_up http://127.0.0.1:7777
  docker compose exec -T vara python3 --version
  step 'one container, without compose'
  docker compose down
  docker run -d --name vara -p 127.0.0.1:7777:7777 -v vara-one:/data -v "$PWD/workspace":/workspace vara:local
  wait_up http://127.0.0.1:7777
  echo 'docker: all good'
fi

if [ "$1" = systemd ]; then
  step 'install where a service can read it'
  sudo mkdir -p /opt/vara && sudo tar -xzf release/out/vara-linux-x64.tar.gz -C /opt/vara
  sudo ln -sf /opt/vara/vara/vara /usr/local/bin/vara
  vara --version
  step 'the guide'
  sudo useradd --system --create-home --home-dir /var/lib/vara --shell /usr/sbin/nologin vara
  sudo install -d -o vara -g vara -m 0750 /var/lib/vara/workspace
  sudo cp deploy/vara.service /etc/systemd/system/vara.service
  sudo install -d -m 0750 -o root -g vara /etc/vara
  sudo cp deploy/vara.env.example /etc/vara/vara.env && sudo chmod 640 /etc/vara/vara.env && sudo chgrp vara /etc/vara/vara.env
  sudo sed -i 's/^VARA_PUBLIC_HOST=.*/VARA_PUBLIC_HOST=vara.example.com/; s/^VARA_TRUST_PROXY=.*/VARA_TRUST_PROXY=1/' /etc/vara/vara.env
  sudo systemd-analyze verify /etc/systemd/system/vara.service
  sudo systemctl daemon-reload && sudo systemctl enable --now vara
  wait_up http://127.0.0.1:7777 || { sudo journalctl -u vara -n 40 --no-pager; exit 1; }
  T=$(sudo journalctl -u vara --no-pager | token_in)
  want "$(code -H "authorization: Bearer $T" http://127.0.0.1:7777/api/sessions)" 200 'the link from the journal signs in'
  sudo systemctl restart vara && wait_up http://127.0.0.1:7777
  want "$(code -H "authorization: Bearer $T" http://127.0.0.1:7777/api/sessions)" 200 'and still does after a restart'

  echo '127.0.0.1 vara.example.com' | sudo tee -a /etc/hosts >/dev/null
  behind() {
    want "$(code -k https://vara.example.com/api/health)" 200 "$1 passes requests on"
    want "$(code -k -H "authorization: Bearer $T" https://vara.example.com/api/sessions)" 200 "$1: signed in by its name"
    head -c 30000000 /dev/urandom > /tmp/30mb.bin
    want "$(code -k -H "authorization: Bearer $T" -H 'x-file-name: big.bin' -H 'content-type: application/octet-stream' --data-binary @/tmp/30mb.bin https://vara.example.com/api/uploads)" 200 "$1: a file of 30 MB"
  }
  step 'nginx'
  sudo apt-get install -y -qq nginx >/dev/null
  sudo mkdir -p /etc/letsencrypt/live/vara.example.com
  sudo openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=vara.example.com -keyout /etc/letsencrypt/live/vara.example.com/privkey.pem -out /etc/letsencrypt/live/vara.example.com/fullchain.pem 2>/dev/null
  sudo rm -f /etc/nginx/sites-enabled/default
  sudo cp deploy/nginx.conf /etc/nginx/conf.d/vara.conf
  # The package has just started nginx with its own page: let that one go before ours takes the ports.
  sudo systemctl stop nginx; sleep 3
  sudo nginx -t
  # GitHub's machine may keep a proxy of its own on 127.0.0.2:443, which leaves no room for "every address": take 127.0.0.1.
  sudo sed -i -E 's/listen (80|443)/listen 127.0.0.1:\1/' /etc/nginx/conf.d/vara.conf
  sudo systemctl start nginx || { sudo journalctl -u nginx -n 20 --no-pager; sudo ss -ltnp | grep -E ':(80|443) '; exit 1; }
  behind nginx
  sudo systemctl stop nginx

  step 'Caddy'
  curl -fsSL 'https://caddyserver.com/api/download?os=linux&arch=amd64' -o /tmp/caddy && chmod +x /tmp/caddy
  # Its own certificate: this name is not ours to ask Let's Encrypt for.
  (printf '{\n\tlocal_certs\n\tdefault_bind 127.0.0.1\n}\n'; cat deploy/Caddyfile) > /tmp/Caddyfile
  sudo /tmp/caddy start --config /tmp/Caddyfile --adapter caddyfile >/tmp/caddy.log 2>&1 || { cat /tmp/caddy.log; exit 1; }
  sleep 4
  behind Caddy

  step 'the doctor, and a clean stop'
  sudo -u vara env VARA_HOME=/var/lib/vara/data VARA_CWD=/var/lib/vara/workspace vara doctor --server || true
  sudo systemctl stop vara
  want "$(systemctl show -p Result --value vara)" success 'stopped cleanly'
  echo 'systemd: all good'
fi
