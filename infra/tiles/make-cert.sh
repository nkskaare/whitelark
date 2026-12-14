#!/bin/sh
# A certificate for the local tile cache over HTTPS, so the browser can use HTTP/2 there: many tiles at once over one
# connection instead of a line of 6 (browsers speak HTTP/2 only over HTTPS). It is for localhost only and signs
# nothing else: not a certificate authority. Kept in infra/tiles/certs/ (git-ignored). Then trust it once, on this Mac:
#
#   security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db infra/tiles/certs/localhost.crt
#
# and restart the cache (docker compose -f infra/docker-compose.yml up -d tiles). To take the trust away again:
#   security delete-certificate -c "Whitelark local tile cache" ~/Library/Keychains/login.keychain-db
set -e
dir="$(dirname "$0")/certs"
mkdir -p "$dir"
if [ -f "$dir/localhost.crt" ]; then echo "$dir/localhost.crt exists already"; exit 0; fi
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 397 \
  -keyout "$dir/localhost.key" -out "$dir/localhost.crt" \
  -subj "/CN=Whitelark local tile cache" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "keyUsage=critical,digitalSignature" \
  -addext "extendedKeyUsage=serverAuth"
chmod 600 "$dir/localhost.key"
echo "Made $dir/localhost.crt (valid 397 days, localhost only)."
