# Workspace Deployment Rule

## Git Release & Push Workflow

Whenever the user asks to push changes or deploy a release (`push`, `deploy`, `push to git`, etc.):

1. Run `deploy-release.ps1` from `f:\xampp\htdocs\lead`:
   ```powershell
   .\deploy-release.ps1 -CommitMessage "<concise descriptive message>"
   ```
   This script automatically:
   - Rebuilds the production frontend & backend package into `release/` via `frontend/scripts/pack-release.cjs` (excluding `api/config/firebase-service-account.json`, `*.log`, and runtime uploads under `api/uploads/`).
   - Commits changes on `main` and pushes `main` to `origin` (`https://github.com/vishwaaniruddh/dhurandhar.git`).
   - Splits `release/` into the `deploy` branch (`git subtree split --prefix=release -b deploy`) and pushes `deploy` (`git push -u origin deploy --force`).

2. After the push succeeds, always give the user this exact server SSH command to pull the release live on `https://workforce.sarsspl.com/`:
   ```bash
   cd ~/domains/sarsspl.com/public_html/team_pulse && git fetch origin deploy && git reset --hard origin/deploy
   ```

3. Never include `firebase-service-account.json`, log files, or runtime files in `api/uploads/` in `release/` or Git commits.
