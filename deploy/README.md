# Auto-deploy on the server

The server updates itself: every 2 minutes `scripts/autodeploy.sh` checks GitHub. When `master`
has a new commit **and every CI check on it passed**, it pulls, rebuilds and restarts Meowfee
(`compose.small.yaml`). If the new version isn't healthy within 4 minutes it goes back to the
previous commit and skips the bad one until a newer commit arrives.

Every run also keeps the website's Android download current: when GitHub has a newer release,
its APK is fetched into `downloads/` and served at `https://meowfee.com/download/meowfee.apk`
(the link never changes), with `latest.json` (version, size, date, SHA-256) for the site to show.
So releasing is just pushing a `v*` tag; the site has the new APK about 2 minutes after the
release build finishes.

It never touches `.env` or your data. It refuses to deploy if tracked files were edited on the
server, or if the server has commits that aren't on GitHub.

Note: database migrations run when the app starts. A rollback restores the old code but does
not undo a migration that already ran, so keep migrations backwards-compatible.

## Install (on the server, once)

The paths and user assume the Azure VM layout (`/home/azureuser/meowfee`); edit the service
file if yours differ. `gh auth login` must have been done.

```bash
cd ~/meowfee
sudo cp deploy/meowfee-autodeploy.service deploy/meowfee-autodeploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now meowfee-autodeploy.timer
```

## Using the full setup (compose.yaml)

The script uses `compose.small.yaml` unless told otherwise. If the server runs the full
setup (PostgreSQL + Redis in containers), point it at `compose.yaml`, or auto-deploy will
start the small setup next to it:

```bash
sudo mkdir -p /etc/systemd/system/meowfee-autodeploy.service.d
printf "[Service]\nEnvironment=MEOWFEE_COMPOSE_FILE=compose.yaml\n" | sudo tee /etc/systemd/system/meowfee-autodeploy.service.d/compose.conf
sudo systemctl daemon-reload
```

Keep server-specific changes (like a `www` redirect in the Caddyfile) in Git, not edited on
the server: auto-deploy stops while tracked files differ from GitHub.

## Everyday

| What | Command |
|---|---|
| What did it do? | `journalctl -u meowfee-autodeploy -n 50` |
| Follow it live | `journalctl -u meowfee-autodeploy -f` |
| Run a check now | `sudo systemctl start meowfee-autodeploy` |
| When is the next check? | `systemctl list-timers meowfee-autodeploy.timer` |
| Pause auto-deploy | `sudo systemctl stop meowfee-autodeploy.timer` |
| Resume | `sudo systemctl start meowfee-autodeploy.timer` |
| Retry a commit it rolled back | `rm ~/.local/state/meowfee/failed-commit` |

## Email forwarding (optional)

To let people forward bank alert emails into Meowfee, see `email-worker/README.md`.
