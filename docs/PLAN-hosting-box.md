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

Measured 2026-12-15 on the Mac's Docker (12 Apple cores, 15.6 GB for Docker), with the whole stack running:

- **Memory:** what the processes hold themselves (cgroup `anon`, during a build): builder 3.7 GB (most of it
  `TILE_MEMORY_MB`, 1024), API 0.45 GB, Open-Meteo 0.3 GB, the five syncs and the map tiles ~0.2 GB; SeaweedFS
  (0.6 GB) goes with R2. **~5 GB with the system: 8 GB is enough**, the rest is file cache (Open-Meteo keeps ~3 GB of
  weather data cached; reads are faster with more, but it can be dropped). Docker's own figure (~12 GB) counts that
  cache. On 8 GB: a 2–4 GB swap file against peaks, and `TILE_MEMORY_MB` lower if needed.
- **Disk:** Open-Meteo's data 14.8 GB, the map tile cache 0.3 GB, images ~2 GB, archives being written ~1 GB.
  **~40 GB used; 128–256 GB** leaves room for the tile cache to grow and for more models.
- **CPU:** measured 2026-12-15 with a second builder and Open-Meteo pinned to 4 of the Mac's cores (`--cpuset-cpus`),
  the regular builder paused: a full MET Nordic run (09Z, 18 220 tiles fetched, 33 760 written) took **963 s fetch +
  122 s fitting + 14 s writing ≈ 18 min**, against ~10 min on all 12 cores (470 s + 128 s). It used **~2 900
  core-seconds** (builder 2 150, Open-Meteo 750), 2.6 of the 4 cores on average: part of the time goes to waiting, not
  computing. The other models (ECMWF, GFS, ICON, ICON-CH: 2–4 min each when a run lands, every 3–6 h), daily products
  (~4 min a day) and stations (~3 min) come on top, rarely in the same hour.
  - 4 shared vCores: if a vCore is half to two thirds of an Apple core (a guess), a MET Nordic run takes ~25–35 min.
    **Hourly, with room.** If a run is ever late, the builder builds the newest and skips the one between; nothing
    breaks.
  - 8 shared vCores: ~15 min. Only worth it for more models or regions.
- **Network:** unmetered or several TB a month (the syncs download every 10 minutes; uploads to R2 ~700 MB an hour,
  ~500 GB a month). A fixed IPv4 address: Statens vegvesen's DATEX access asks for one.
- **CPU architecture:** either. Open-Meteo's image and ours run as arm64 on the Mac today, so ARM servers work.
- **Place:** near Norway and near Cloudflare's Oslo and Stockholm edges; in the EU/EEA.

## Where (decision E)

**Decided 2026-12-15: Oracle Cloud's free tier first; Contabo Cloud VPS 4 (€7.20) if Oracle has no capacity, reclaims
the machine, or a MET Nordic run takes much over an hour.** Nothing in the setup is Oracle-specific (Ubuntu, Docker,
the Tunnel), so moving is a fresh `setup.sh` on the other box.

Prices read 2026-12-15 from the providers' own pages (monthly, 12-month contract where noted; check VAT when ordering):

| Option | Cores, RAM, disk | Per month | Notes |
|---|---|---|---|
| netcup VPS 2000 G12.5 (x86 or ARM64) | 8 shared vCores, 16 GB, 256 GB | €26.92 | 12 months; traffic included; Nuremberg/Vienna. If we add models or regions. |
| **Contabo Cloud VPS 4** (x86) | 4 vCPU, 8 GB, 100 GB SSD, 200 Mbit/s, unmetered | **€7.20** incl. VAT (€5.76 net, 24 months; €8.00 otherwise) | Same size as the VPS 1000 for half. Contabo's cores are known to be slower and less steady (oversold); with ~3× slack in the hourly budget, it should still keep up. SSD, not NVMe. Germany. **The pick under €10.** |
| Oracle Cloud Always Free, Ampere A1 (ARM64) | 2 cores, 12 GB, 200 GB | €0 | Cut from 4 cores/24 GB in June 2026; may be cut again, capacity often short at sign-up. 2 cores: MET Nordic ~40–60 min a run, so every 1–2 h. Worth trying first, with Contabo as the fallback. |
| netcup VPS 500 G12.5 | 2 vCores, 4 GB, 64 GB | €6.94 | Too little memory (~5 GB needed). |
| AWS, Google Cloud, Azure free tiers | 1–2 GB machines | €0 for a while | Too small, and not lasting: AWS gives new accounts (since July 2025) $100–200 of credits for 6 months; Google's always-free e2-micro is 1 GB in US regions only, plus $300 for 90 days. Their outbound traffic (~$0.09–0.12 per GB, ~500 GB a month to R2) alone would be €40–60 a month. Oracle includes 10 TB. |
| netcup VPS 1000 G12.5 (x86 or ARM64) | 4 vCores, 8 GB, 128 GB | €14.50 | Memory fits (with swap); MET Nordic hourly (~25–35 min a run). Steadier cores than Contabo. |
| netcup RS 2000 G12.5 | 8 dedicated EPYC cores, 16 GB, 256 GB NVMe | €40.70 | If shared cores turn out too slow. |
| Hetzner Cloud CPX/CCX | — | — | Every plan "currently unavailable" on hetzner.com (also reported since Nov 2026); prices didn't load. |
| Hetzner server auction | i5-13500, 64 GB, 2 × 512 GB NVMe | €71.70 | Cheapest in the auction (with IPv4); more than needed. |

**A Raspberry Pi at home instead** (looked at 2026-12-15): a Pi 5 with 8 GB is $175–200 since the memory price rises
of 2026 (16 GB: $385), plus an NVMe hat and SSD (~€60; an SD card won't last under Open-Meteo's writes), power supply
and case (~€25): **~€260–300**, power ~€5–10 a year. Against €7.20 a month that pays back in about 3 years, against
€14.50 in about 2. Its four Cortex-A76 cores are roughly a third to half of an Apple core each, so a MET Nordic run
would take ~35–50 min: hourly, just. Other costs: the home connection carries ~500 GB a month up to R2 and the syncs'
downloads, the box stops with a power cut or a router restart, no fixed IPv4 (DATEX), and the hardware is ours to
replace. The Tunnel dials out, so no ports need opening. Sensible if the Pi has other uses; not as a cost saving.

The user orders and pays; Claude doesn't.

## Steps

1. **Order the machine** (the user): Ubuntu 24.04 LTS, the user's SSH key, a firewall that allows SSH only from the
   user's address (or no inbound at all, with SSH through Cloudflare Access or Tailscale). On Oracle:
   - Sign up at oracle.com/cloud/free (a card is asked for to check identity; Always Free resources aren't charged).
   - **Home region: Sweden Central (Stockholm).** It can't be changed later, and Always Free machines run only there.
   - Create an instance: shape `VM.Standard.A1.Flex`, 2 OCPUs, 12 GB; image Canonical Ubuntu 24.04 (aarch64); boot
     volume 200 GB (the whole free allowance); the SSH public key. "Out of capacity": try another availability
     domain, or again later.
   - Optional: upgrading the account to Pay As You Go keeps the free resources free and makes capacity easier to get,
     and Oracle doesn't reclaim the machine as idle. It also means anything beyond the free tier is billed, so set a
     budget alert at €1. (Always Free machines are reclaimed when under 20 % CPU for 7 days; the builds keep ours
     above that.)
   - The VCN's security list: SSH (22) from the user's address only; nothing else inbound.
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
- 2026-12-15: sizing and prices (above): 8 GB is enough; cores decide between netcup VPS 1000 (€14.50, 4 cores) and
  VPS 2000 (€26.92, 8 cores).
- 2026-12-15: timed on 4 cores: a MET Nordic run in ~18 min on the Mac, ~2 900 core-seconds. The VPS 1000 (€14.50)
  keeps up hourly; it's the pick, to be confirmed by the user.
- 2026-12-15: decision E: Oracle's free tier first, Contabo as the fallback.
- 2026-12-15: under €10: Contabo Cloud VPS 4 (€7.20, 4 vCPU, 8 GB) or Oracle's free tier (2 ARM cores, 12 GB). A
  Raspberry Pi pays back in ~3 years at today's prices.
- 2026-12-18: the user has an Oracle Cloud account. Steps 2–4 written: `infra/box/setup.sh` (Docker from Docker's
  repository, nightly security updates with reboot, log rotation, a 4 GB swap file, the repo in `/opt/whitelark`),
  `infra/docker-compose.box.yml` (Open-Meteo with 3 GB cache and its syncs, the builder writing to R2 with 2 source
  workers; the API, map tiles and local bucket left out until the Tunnel), `infra/box/deploy.sh` (from the Mac: send
  `infra/.env` with `--env`, pull, rebuild; `logs`, `ps`). The ingest loop, `cloudflared`, the wind service and the
  heartbeat wait for steps 6–7. Not yet run on a box.
