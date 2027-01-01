# Run under the signed-in Windows account with this checkout and its Git credentials.
param([switch]$CheckOnly, [ValidatePattern('^[0-9a-f]{40}$')][string]$ActivateRevision)
$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path "$PSScriptRoot/../..")
$local = (Resolve-Path .promin-local).Path
function Test-K2BActivationPaused {
    # A one-time, explicitly selected show update leaves the scheduled hold intact.
    if ($ActivateRevision) { return $false }
    $hold = Join-Path $local 'k2-pause-until'
    if (!(Test-Path -LiteralPath $hold)) { return $false }
    $until = [DateTimeOffset]::Parse((Get-Content -Raw -LiteralPath $hold).Trim())
    return [DateTimeOffset]::Now -lt $until
}
if (Test-K2BActivationPaused) { return }
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER = 'rust-lld'
$env:CARGO_TARGET_DIR = "$local/k2-target"
$target = Get-Content "$local/k2-host"
$options = @('-o','BatchMode=yes','-o','ConnectTimeout=8','-o','StrictHostKeyChecking=yes',
    '-o','HostKeyAlias=[127.0.0.1]:12222','-o','UserKnownHostsFile=.promin-local/k2known',
    '-i',"$HOME/.ssh/id_ed25519")
$line = git ls-remote --exit-code origin refs/heads/main
if ($LASTEXITCODE -or $line -notmatch '^([0-9a-f]{40})\s') { throw 'Cannot read main' }
$sha = $Matches[1]
if ($ActivateRevision -and $ActivateRevision -ne $sha) { throw 'Requested revision is not the current main' }
$installed = if (Test-Path "$local/k2-revision") { Get-Content "$local/k2-revision" }
if ($installed -eq $sha) { return }
if ((git rev-parse --verify --quiet refs/promin/k2-main) -ne $sha) {
    git fetch -q --no-tags origin refs/heads/main:refs/promin/k2-main
    if ($LASTEXITCODE -or (git rev-parse refs/promin/k2-main) -ne $sha) { throw 'Fetch failed or main changed' }
}
# Replacing the server restarts the HDMI session. Compare exactly the inputs
# shipped to the board, keeping the installed SHA accurate on a skipped build.
$inputs = @('Cargo.toml','Cargo.lock','src','web')
if ($installed -match '^[0-9a-f]{40}$' -and (git rev-parse --verify --quiet "$installed^{commit}")) {
    git diff --quiet --no-ext-diff $installed $sha -- @inputs
    if ($LASTEXITCODE -eq 0) { return }
    if ($LASTEXITCODE -ne 1) { throw 'Failed to compare projector sources' }
}
if ($CheckOnly) { return 'build' }
$source = "$local/k2-target/source-$sha"
New-Item -Force -ItemType Directory $source | Out-Null
git archive -o "$local/k2.tar" $sha @inputs
if ($LASTEXITCODE) { throw 'Archive failed' }
tar.exe -xf "$local/k2.tar" -C $source
if ($LASTEXITCODE) { throw 'Extract failed' }
# Give the application a revision-specific compiler input even when archived
# sources have older timestamps than the shared Cargo cache.
cargo rustc --manifest-path "$source/Cargo.toml" --locked --release --target aarch64-unknown-linux-musl --bin promin -- --cfg "promin_revision_$sha"
if ($LASTEXITCODE) { throw 'Build failed' }
$binary = "$env:CARGO_TARGET_DIR/aarch64-unknown-linux-musl/release/promin"
$bytes = [Text.Encoding]::GetEncoding(28591)
$image = $bytes.GetString([IO.File]::ReadAllBytes($binary))
foreach ($file in 'engine.js','studio.js') {
    $script = $bytes.GetString([IO.File]::ReadAllBytes("$source/web/$file"))
    if (!$image.Contains($script)) { throw "Missing bundled $file for $sha" }
}
$hash = (Get-FileHash $binary).Hash.ToLowerInvariant()
scp @options $binary "${target}:incoming"
if ($LASTEXITCODE) { throw 'Transfer failed' }
# The operator may have started a hold while the build was running.
if (Test-K2BActivationPaused) { return }
$activate = @'
set -eu
test "$(sha256sum incoming | cut -d ' ' -f1)" = HASH
chmod 700 incoming
if test -x current; then cp current previous.tmp; else cp /usr/local/bin/promin previous.tmp; fi
mv previous.tmp previous
if test -f promin-data/room.json; then cp promin-data/room.json room.before; fi
old=$(cat server.pid)
mv incoming current
kill "$old"
sleep 3
if test "$(cat server.pid)" != "$old" && wget -T 3 -qO- http://127.0.0.1:8787/health | grep -qx Promin; then
    echo REVISION >revision
else
    mv previous current
    kill "$(cat server.pid)" || true
    exit 1
fi
'@
($activate.Replace('HASH',$hash).Replace('REVISION',$sha).Replace("`r",'')) | ssh @options $target "tr -d '\r' | /bin/sh"
if ($LASTEXITCODE) { throw 'Activation failed' }
$sha | Set-Content -Encoding ascii "$local/k2-revision"
