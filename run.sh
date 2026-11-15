#!/usr/bin/env bash
# Run kopimew directly on this computer (no Docker), with HTTPS so phones can use
# location, camera and microphone. Makes a self-signed certificate the first time.
# For the full production stack use Docker instead: `make up`.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data/certs
IP="${KOPIMEW_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
IP="${IP:-127.0.0.1}"
PORT="${KOPIMEW_PORT:-8443}"
if [ ! -f data/certs/cert.pem ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout data/certs/key.pem -out data/certs/cert.pem \
    -subj "/CN=kopimew" -addext "subjectAltName=IP:${IP},IP:127.0.0.1,DNS:localhost" >/dev/null 2>&1
  echo "Made a certificate for ${IP}"
fi
echo "kopimew → https://${IP}:${PORT}  (on this computer: https://localhost:${PORT})"
exec uv run kopimew serve --port "$PORT" --cert data/certs/cert.pem --key data/certs/key.pem "$@"
