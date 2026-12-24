param(
    [string]$CommitMessage = "chore: release build"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "1/4 Building release bundle..." -ForegroundColor Cyan
Push-Location (Join-Path $RepoRoot "frontend")
try {
    node scripts/pack-release.cjs
    if ($LASTEXITCODE -ne 0) { throw "pack-release.cjs failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Push-Location $RepoRoot
try {
    Write-Host "2/4 Committing changes on main..." -ForegroundColor Cyan
    git add -A
    $pending = git status --porcelain
    if ($pending) {
        git commit -m $CommitMessage
        if ($LASTEXITCODE -ne 0) { throw "git commit failed" }
    } else {
        Write-Host "No file changes to commit." -ForegroundColor Yellow
    }

    Write-Host "3/4 Pushing main to origin..." -ForegroundColor Cyan
    git push -u origin main
    if ($LASTEXITCODE -ne 0) { throw "git push origin main failed" }

    Write-Host "4/4 Extracting release/ to deploy branch and pushing..." -ForegroundColor Cyan
    git branch -D deploy 2>$null
    git subtree split --prefix=release -b deploy
    if ($LASTEXITCODE -ne 0) { throw "git subtree split failed" }

    git push -u origin deploy --force
    if ($LASTEXITCODE -ne 0) { throw "git push origin deploy failed" }

    Write-Host "Done! Both 'main' and 'deploy' are pushed to origin." -ForegroundColor Green
} finally {
    Pop-Location
}
