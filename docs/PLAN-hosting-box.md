# Plan: hosting, phase 3: a box for the builds

Part of `docs/PLAN-hosting.md`. Written 2026-12-14, to pick up after phase 2 (`docs/PLAN-hosting-cloudflare.md`):
Cloudflare serves everything, and this Mac builds and answers the Tunnel. Phase 3 moves that work to a rented machine
that is always on, so the data never goes stale and per-request answers (`/cells`, stations, the wind model, map tiles
not cached yet) don't depend on the Mac being awake.

## What the box does, and doesn't

- **Does:** our Open-Meteo and its four syncs, the conditions builder, the conditions API (for what is made per
  request), the map tile origin with nginx, the wind service, `pnpm ingest` on a schedule, and `cloudflared`.
- **Doesn't:** serve users directly (Cloudflare does, from R2 and its cache), hold anything that can't be rebuilt
  (R2 holds the tiles, core files, kept places and station history; `.env` is kept in the user's password manager),
  or open ports (the Tunnel dials out).
- If it stops, the app keeps working on the last data built; weather gets older by the hour.

## Requirements

- **CPU:** a MET Nordic build every hour must finish well inside the hour. Measured 2026-12-11 on the MacBook (12 cores
  for Docker): ~15 min; again with PMTiles on 2026-12-14: 684 s fetch + 133 s fitting + 7 s writing (~14 min). 8 dedicated cores or 16
  threads is the target; a shared-vCPU machine is worth trying first, since the work is a batch job.
- **Memory:** 32 GB (Open-Meteo's cache file, the builder's 1 GB of tiles in memory, fitting threads, nginx).
- **Disk:** ~150–250 GB NVMe: Open-Meteo's data sets (~4 GB synced + 2.3 GB history) and its cache (8 GB), the map
  tile cache (grows; nginx keeps a year), scratch space for archives being written (~1 GB a run), Docker images.
- **Network:** unmetered or several TB a month (the syncs download every 10 minutes; uploads to R2 ~700 MB an hour).
  A fixed IPv4 address: Statens vegvesen's DATEX access asks for one.
- **Place:** near Norway and near Cloudflare's Oslo and Stockholm edges; in the EU/EEA.

## Where (decision E, open)

To choose from live prices when ordering (Hetzner raised cloud prices in June 2026, then cut Helsinki's by 15 % in
November 2026):

| Option | For | Against |
|---|---|---|
| Hetzner dedicated (AX line), Helsinki or Falkenstein | most cores and disk per euro, unmetered traffic | monthly, a setup fee on some models; a hardware fault means a reinstall |
| Hetzner Cloud CCX (dedicated vCPU), Helsinki | hourly, resize with a click, snapshots | roughly double since June 2026 |
| Hetzner Cloud CPX (shared vCPU), Helsinki | cheapest per core | noisy neighbours may slow a build |
| UpCloud (Helsinki, Stockholm), Scaleway, OVH | alternatives near Norway | to compare if Hetzner doesn't fit |

The user orders and pays; Claude doesn't.

## Steps

1. **Order the machine** (the user): Ubuntu 24.04 LTS, the user's SSH key, a firewall that allows SSH only from the
   user's address (or no inbound at all, with SSH through Cloudflare Access or Tailscale).
2. **`infra/box/setup.sh`**, run once on a fresh machine: Docker and Compose, unattended security upgrades (with
   automatic reboot at night), Docker's log rotation (`max-size`), a `whitelark` user, the repo cloned read-only
   (a deploy key), `infra/.env` copied in by hand. Idempotent, so it can be run again.
3. **`infra/docker-compose.prod.yml`**, an override of today's file: no SeaweedFS (R2), `cloudflared`, the wind
   service, an `ingest` service on a schedule (a small loop, every hour), `restart: unless-stopped` everywhere,
   CPU and memory limits so the builder can't starve Open-Meteo, `BUILD_CONCURRENCY` and `SOURCE_REQUESTS` sized to
   the machine.
4. **`infra/deploy.sh`** on the Mac: ssh to the box, `git pull`, `docker compose … up -d --build`. Later, if wanted,
   a GitHub Action does the same on a push to `main`.
5. **First start:** the syncs fill the disk (a few minutes per group, measured 2026-12-11), then ICON's grid file
   (`infra/README.md`, "Sync notes": ask the server once for `icon_seamless` per region, then restart
   `open-meteo-sync-icon`). Let a warm-up request through before the builder's first run.
6. **Move over from the Mac:** stop the Mac's builder first (only one builder may write to R2), start the box's; the
   same Tunnel token on both lets both connectors run at once, so stop the Mac's `cloudflared` once the box answers.
7. **Watching it:**
   - a heartbeat after each build (a free uptime service such as healthchecks.io: the builder pings a URL from
     `HEARTBEAT_URL` when a run lands; it alerts by e-mail when pings stop for 2 hours);
   - an uptime check on `https://whitelark.app/api/conditions/status` through the Tunnel;
   - disk use (a weekly e-mail from a cron line is enough to start).
8. **Write `infra/HOSTING.md`:** how to set up a fresh box from nothing, how to deploy, where the secrets live, what to
   do when a check alerts.

## Later

- **More than one Open-Meteo instance** (from the roadmap): on separate machines behind a load balancer, each with its
  own disk and `cache.bin`, warmed up before taking traffic. Only when CPU says so.
- **The API as pay-per-use containers** (Cloudflare Containers, 1–4 vCPU) instead of on the box, if per-request use
  grows. They would reach Open-Meteo on the box over the Tunnel.
- **Our own terrain tiles** in R2 (roadmap, "Our own terrain tiles"), as PMTiles too.

## Status

- 2026-12-14: written; waits on phase 2.
