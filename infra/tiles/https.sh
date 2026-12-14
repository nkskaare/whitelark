#!/bin/sh
# Run by the nginx image before it starts (/docker-entrypoint.d): the HTTPS listener only with a certificate.
if [ -f /etc/nginx/certs/localhost.crt ]; then
  cp /etc/nginx/tiles/https.conf /etc/nginx/conf.d/https.conf
  echo "tile cache: HTTPS with HTTP/2 on 8443"
else
  rm -f /etc/nginx/conf.d/https.conf
  echo "tile cache: no certificate (infra/tiles/make-cert.sh), HTTP only"
fi
