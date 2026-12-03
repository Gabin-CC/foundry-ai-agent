# Automatic deployment

`deploy.sh` keeps the server checkout `/opt/foundry-ai-agent` in sync with
`main`. A systemd timer runs it every 5 minutes, so **merging a pull request
into `main` deploys it**. The same script and units are used by
[foundry-vtt-mcp-server](https://github.com/Gabin-CC/foundry-vtt-mcp-server/tree/main/deploy)
(instance `foundry-mcp`); both copies are identical.

What one run does (logs: `journalctl -u foundry-deploy@foundry-agent`):

1. refuses to deploy if tracked files were modified by hand (untracked and
   ignored files are fine: `.env`, `.rules/`, `.state/`, `rules-private/*.json`,
   `node_modules/`...); fix it by committing the change upstream, or `git stash`;
2. `git fetch origin main`; nothing to do when already up to date;
3. fast-forward only;
4. `npm ci --omit=dev` when `package.json` or `package-lock.json` changed;
5. `npm test` (about 2 s), `systemctl restart foundry-agent` (up to 180 s while
   a model request finishes), then the service must be active and still up
   without restart 30 s later (a bad configuration makes it exit and restart);
6. on failure: back to the previous commit (and its dependencies), restart, and
   that commit is not retried until a new one arrives on `main` (or `--force`).

Root runs an installed copy (`/usr/local/sbin/foundry-deploy`), never the file
from the checkout; `git` and `npm` run as `foundry-agent`, the checkout owner.

## One-time migration: turn /opt/foundry-ai-agent into a git checkout

Until now the files were copied by hand. These commands keep every local-only
file in place: `git init` + `git reset --mixed` only write `.git/`, they never
touch the working files.

Local-only files found on the server (2026-12-02), all untracked or ignored:

| Path | What |
|---|---|
| `.env` | secrets (ignored) |
| `.state/` | bridge checkpoint (ignored) |
| `.rules/`, `.rules-backup-20261202/` | rules index and SRD PDF (ignored / untracked) |
| `rules-private/access.json`, `rules-private/editions.json` | private rules configuration (ignored) |
| `node_modules/` | dependencies (ignored) |
| `Descente_en_Averne.scanned.pdf`, `Vecna_Au_Seuil_du_Neant.scanned.pdf` | 470 MB of private books (untracked) |
| `scripts/gen-eval-responses.mjs` | script that is not in the repository (untracked) |
| `assets/._agent-demo.png`, `assets/._ai-avatar.png` | macOS metadata, can be deleted |
| `/var/lib/foundry-agent/` (outside the checkout) | OpenCode configuration and credentials, untouched |

Every tracked file on the server was identical to commit `b037a45` (main on
2026-12-02).

```bash
# As root on the Foundry server.
AG() { runuser -u foundry-agent -- env HOME=/var/lib/foundry-agent git -C /opt/foundry-ai-agent "$@"; }

# 0. Safety copy (without node_modules and the large PDFs, which are not modified).
tar -czf /root/foundry-ai-agent-pre-git-$(date +%F).tgz -C /opt \
  --exclude='foundry-ai-agent/node_modules' --exclude='foundry-ai-agent/*.scanned.pdf' foundry-ai-agent

# 1. The service user owns the checkout (some files were root-owned).
chown -R foundry-agent:foundry-agent /opt/foundry-ai-agent

# 2. Git metadata only.
AG init -q -b main
AG remote add origin https://github.com/Gabin-CC/foundry-ai-agent.git
AG fetch -q origin
AG reset -q --mixed b037a45          # the version that is deployed today
AG branch -q --set-upstream-to=origin/main main

# 3. Checks: the first command MUST print nothing (no tracked file differs);
#    the second lists only the local files of the table above.
AG status --short --untracked-files=no
AG status --short
rm -f /opt/foundry-ai-agent/assets/._*.png
```

If step 3 lists modified files, stop: compare with `AG diff`. If the files were
updated to a newer `main` in the meantime, `AG reset -q --mixed origin/main`
and check again. To undo the migration: `rm -rf /opt/foundry-ai-agent/.git`.

`scripts/gen-eval-responses.mjs` stays as an untracked file; commit it to the
repository or move it out (e.g. `/var/lib/foundry-agent/`) so that a future
file of the same name on `main` cannot block a deployment (git refuses to
overwrite an untracked file; the deployment then stops without changing anything).

## Install the automatic deployment (as root)

```bash
cd /opt/foundry-ai-agent
install -m 755 deploy/deploy.sh /usr/local/sbin/foundry-deploy
install -m 644 deploy/foundry-deploy@.service deploy/foundry-deploy@.timer /etc/systemd/system/
install -d -m 755 /etc/foundry-deploy
install -m 644 deploy/foundry-agent.deploy.env /etc/foundry-deploy/foundry-agent.env
systemctl daemon-reload

foundry-deploy --config /etc/foundry-deploy/foundry-agent.env --dry-run   # what would be deployed
systemctl start foundry-deploy@foundry-agent.service                      # first deployment
journalctl -u foundry-deploy@foundry-agent -n 30 --no-pager
systemctl enable --now foundry-deploy@foundry-agent.timer
```

Day to day: pause with `systemctl stop foundry-deploy@foundry-agent.timer`;
deploy now with `systemctl start foundry-deploy@foundry-agent.service`; retry a
failed commit with `foundry-deploy --config /etc/foundry-deploy/foundry-agent.env --force`;
roll back by reverting the commit on GitHub. Never edit files in
`/opt/foundry-ai-agent` that are tracked by git.

### Exact-commit CI gate

Update the installed root-owned deploy script and `/etc/foundry-deploy/*.env` together. Set REQUIRE_CI=1, CI_REPO and CI_WORKFLOW as in the example. Pending, failed or unavailable CI leaves the checkout unchanged; --force does not bypass this gate. Public GitHub API access is required. The shared script matches the MCP implementation. A service liveness check is not a functional dialogue test; run a real smoke test with the intended deployment configuration before release.
