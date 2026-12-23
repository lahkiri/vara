# VARA in Docker

**English** · [العربية](ar/DOCKER.md)

The agent runs in a container, works on one folder you give it, and you open it in a browser. The container is also a good fence: nothing the agent runs can reach the rest of the machine.

You need Docker with Compose 2.24 or newer (`docker compose version`), git, and about 1 GB of space.

## Start

```bash
git clone https://github.com/lahkiri/vara.git && cd vara/deploy
cp vara.env.example .env
mkdir -p workspace && sudo chown 1000:1000 workspace
docker compose up -d --build
docker compose logs vara
```

The log shows a **login link, once**. Open it on the same machine: `http://127.0.0.1:7777/#token=…`. Then add a model under Settings → Models and start working. Your browser stays signed in.

**The container is on a server?** The port is open to that machine only, on purpose. From your computer:

```bash
ssh -L 7777:127.0.0.1:7777 you@your-server      # then open the link
```

For an address of your own with HTTPS, see [below](#your-own-domain-with-https).

## Work on your own project

By default the agent works in `deploy/workspace`. To give it another folder, add this to `deploy/.env` and start again:

```bash
VARA_WORKSPACE=/home/me/my-project
```

VARA runs as user 1000, not as root, so that folder must belong to user 1000 (`id -u` shows yours). For commits, add your name to `.env` too:

```bash
GIT_AUTHOR_NAME=Your Name
GIT_AUTHOR_EMAIL=you@example.com
GIT_COMMITTER_NAME=Your Name
GIT_COMMITTER_EMAIL=you@example.com
```

## More tools inside

The image has Node.js, npm, git, ripgrep and an SSH client. The agent cannot install system packages itself: it is not root and the image is read-only. Add them once:

```bash
docker build -t vara:local - <<'EOF'
FROM vara:local
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
USER node
EOF
docker compose up -d
```

After an update, build the image again and repeat this.

## Everyday commands

Run these in `deploy/`:

| You want to | Type |
| --- | --- |
| See what it says | `docker compose logs -f vara` |
| Check the install | `docker compose exec vara vara doctor --server` |
| Run one task | `docker compose exec vara vara run "explain this project"` |
| Store a key without the browser | `docker compose exec vara vara secret set OPENAI_API_KEY` |
| Stop, start | `docker compose stop`, `docker compose up -d` |
| Update | `git pull && docker compose up -d --build` |
| Remove the container, keep the data | `docker compose down` |
| Remove everything, sessions and keys too | `docker compose down --volumes` |

**A lost login link.** Make a new one; the old one stops working:

```bash
docker compose stop
docker compose run --rm vara serve --rotate-token      # note the link, then Ctrl+C
docker compose up -d
```

## Your data

Sessions, settings and the encrypted keys are in the volume `vara_vara-data`. Updates keep it. To back it up:

```bash
docker compose stop
docker run --rm -v vara_vara-data:/data -v "$PWD":/out busybox tar czf /out/vara-data.tgz -C /data .
docker compose up -d
```

The key that opens the vault is in there as well: treat that file like a password.

## Your own domain with HTTPS

1. Point a DNS name at the server.
2. In `deploy/.env`: `VARA_PUBLIC_HOST=vara.example.com` and `VARA_TRUST_PROXY=1`. Then `docker compose up -d`.
3. Put a proxy in front, on the same machine: [Caddyfile](../deploy/Caddyfile) is the shortest and gets the certificate itself; [nginx.conf](../deploy/nginx.conf) if you use nginx. Change the name in the file.

Then open `https://vara.example.com/#token=…` with the token from your link. Why each line of the proxy is there: [DEPLOYMENT §5](DEPLOYMENT.md#5-behind-a-reverse-proxy-tls).

Do not change the port line to `"7777:7777"`: that puts a login page over plain HTTP on the internet.

## Without Compose

```bash
docker build -t vara .
docker run -d --name vara -p 127.0.0.1:7777:7777 -v vara-data:/data -v "$PWD":/workspace vara
docker logs vara
```

Run it in the repository's own folder. Compose adds a read-only system, no extra rights and a limit for the logs; prefer it for anything that stays.

## Problems

| Problem | What to do |
| --- | --- |
| "Permission denied" in `/workspace` | The folder does not belong to user 1000: `sudo chown -R 1000:1000 <folder>` |
| The page does not open from another computer | On purpose: use the SSH tunnel, or a domain with HTTPS |
| No link in the log | It is shown on the first start only. Make a new one, [above](#everyday-commands) |
| The page answers that the host name is not allowed | Set `VARA_PUBLIC_HOST` to the name in the address bar, without `https://` |
| `env_file` is not understood | An old Compose: update to 2.24 or newer |
| `apt-get` or `npm install -g` fails inside | [More tools inside](#more-tools-inside) |
| The container restarts again and again | `docker compose logs vara`: the last line says why |

## Checked

Everything in "Start", the lost link, the backup, extra tools, "Without Compose" and both proxies run as they are written here in [a check of their own](../.github/workflows/server.yml), on Linux (x64), whenever something they depend on changes. Docker Desktop on Windows and macOS, and ARM servers, use the same files and have not been tried by us.

Every setting: [DEPLOYMENT §2](DEPLOYMENT.md#2-settings).
