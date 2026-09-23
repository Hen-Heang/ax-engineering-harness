<#
.SYNOPSIS
    Installs the AX Engineering Harness CLI and the global /ax-init Claude Code skill.

.DESCRIPTION
    There is no npm release yet, so this builds the CLI from source and links it.
    Run it from a clone, or let it fetch one:

        irm https://raw.githubusercontent.com/Hen-Heang/ax-engineering-harness/main/install.ps1 | iex

    It is safe to run more than once. It writes to three places and nowhere else:
    the source directory it builds in, npm's global prefix (the `ax` command), and
    your Claude configuration directory (the /ax-init skill, which is never
    overwritten without -Force).

    It contains no credentials and asks for none. Cloning uses the public URL, and
    npm uses whatever authentication you have already configured.

.PARAMETER Ref
    Branch or tag to fetch when cloning. Ignored when building from a local clone.

.PARAMETER InstallDir
    Where to keep the fetched source. Defaults to %LOCALAPPDATA%\ax-harness.

.PARAMETER Source
    An existing clone to build from instead of fetching one.

.PARAMETER SkipSkill
    Install the CLI but not the global /ax-init skill.

.PARAMETER Force
    Replace an existing /ax-init skill whose contents differ from this version.

.EXAMPLE
    .\install.ps1
    Builds from this clone and installs everything.

.EXAMPLE
    .\install.ps1 -Source C:\src\ax-engineering-harness -SkipSkill
#>
[CmdletBinding()]
param(
    [string] $Ref = 'main',
    [string] $InstallDir = (Join-Path $env:LOCALAPPDATA 'ax-harness'),
    [string] $Source,
    [switch] $SkipSkill,
    [switch] $Force
)

$ErrorActionPreference = 'Stop'

$RepositoryUrl = 'https://github.com/Hen-Heang/ax-engineering-harness.git'
$MinimumNodeMajor = 24
$UnsupportedNodeMajor = 27

function Write-Step {
    param([string] $Message)
    Write-Host ''
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Stop-Install {
    param([string] $Message, [string[]] $Hints = @())
    Write-Host ''
    Write-Host "Install failed: $Message" -ForegroundColor Red
    foreach ($hint in $Hints) { Write-Host "  $hint" }
    exit 1
}

# npm reports failure through its exit code rather than by throwing, so every call
# to it is checked explicitly. Without this a failed build would be followed by a
# cheerful success message.
function Assert-LastExitCode {
    param([string] $What)
    if ($LASTEXITCODE -ne 0) {
        Stop-Install "$What failed (exit code $LASTEXITCODE)." @(
            'Scroll up for the output that explains why.'
        )
    }
}

function Test-HarnessRoot {
    param([string] $Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    $manifest = Join-Path $Path 'package.json'
    if (-not (Test-Path -LiteralPath $manifest)) { return $false }
    try {
        $name = (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).name
    } catch {
        return $false
    }
    return $name -eq 'ax-engineering-harness'
}

Write-Host 'AX Engineering Harness installer'
Write-Host '--------------------------------'

# ---------------------------------------------------------------- prerequisites

Write-Step 'Checking prerequisites'

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
    Stop-Install 'Node.js was not found on PATH.' @(
        "AX needs Node $MinimumNodeMajor or newer.",
        'Install it from https://nodejs.org (the LTS build), then run this again.'
    )
}

$nodeVersion = (& node --version).Trim().TrimStart('v')
$nodeMajor = 0
if (-not [int]::TryParse($nodeVersion.Split('.')[0], [ref] $nodeMajor)) {
    Stop-Install "Could not read the Node.js version (got '$nodeVersion')."
}
if ($nodeMajor -lt $MinimumNodeMajor) {
    Stop-Install "Node.js $nodeVersion is too old." @(
        "AX needs Node $MinimumNodeMajor or newer. Upgrade from https://nodejs.org and run this again."
    )
}
if ($nodeMajor -ge $UnsupportedNodeMajor) {
    # Stating the limit is more useful than refusing: it may well work.
    Write-Warning "Node.js $nodeVersion is newer than this release was tested against (< $UnsupportedNodeMajor)."
}
Write-Host "  node    $nodeVersion"

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Stop-Install 'npm was not found on PATH.' @(
        'It normally ships with Node.js. Reinstall Node from https://nodejs.org.'
    )
}
Write-Host "  npm     $((& npm --version).Trim())"

# ----------------------------------------------------------------------- source

Write-Step 'Locating the harness source'

$root = $null
if (-not [string]::IsNullOrWhiteSpace($Source)) {
    $resolved = (Resolve-Path -LiteralPath $Source).Path
    if (-not (Test-HarnessRoot $resolved)) {
        Stop-Install "-Source does not look like an ax-engineering-harness checkout: $resolved"
    }
    $root = $resolved
} elseif (Test-HarnessRoot $PSScriptRoot) {
    # Running from a clone, which is the normal case during development.
    $root = $PSScriptRoot
} else {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        Stop-Install 'git was not found on PATH, and there is no local checkout to build from.' @(
            'Install Git from https://git-scm.com, or clone the repository yourself and',
            'run this script from inside it.'
        )
    }

    if (Test-Path -LiteralPath (Join-Path $InstallDir '.git')) {
        # Somebody else's work may be in here. Updating is fine; discarding is not,
        # so a dirty checkout stops the install rather than being reset.
        $dirty = & git -C $InstallDir status --porcelain
        if ($LASTEXITCODE -ne 0) { Stop-Install "Could not read the checkout at $InstallDir." }
        if ($dirty) {
            Stop-Install "The checkout at $InstallDir has uncommitted changes." @(
                'Nothing was touched. Commit or remove them, or pass -Source to build',
                'from a different clone.'
            )
        }
        Write-Host "  updating $InstallDir"
        & git -C $InstallDir fetch --depth 1 origin $Ref
        Assert-LastExitCode 'git fetch'
        & git -C $InstallDir checkout --detach FETCH_HEAD
        Assert-LastExitCode 'git checkout'
    } else {
        if (Test-Path -LiteralPath $InstallDir) {
            $existing = Get-ChildItem -LiteralPath $InstallDir -Force
            if ($existing) {
                Stop-Install "$InstallDir already exists and is not an ax-engineering-harness checkout." @(
                    'Pass -InstallDir to choose somewhere else, or remove that directory yourself.'
                )
            }
        }
        Write-Host "  cloning into $InstallDir"
        & git clone --depth 1 --branch $Ref $RepositoryUrl $InstallDir
        Assert-LastExitCode 'git clone'
    }
    $root = (Resolve-Path -LiteralPath $InstallDir).Path
}

Write-Host "  source  $root"

# ------------------------------------------------------------------------ build

Write-Step 'Installing dependencies'
Push-Location $root
try {
    & npm install
    Assert-LastExitCode 'npm install'

    Write-Step 'Building the harness and the CLI'
    & npm run build --workspace '@ax-harness/core'
    Assert-LastExitCode 'building @ax-harness/core'
    & npm run build --workspace '@ax-harness/cli'
    Assert-LastExitCode 'building @ax-harness/cli'
} finally {
    Pop-Location
}

Write-Step 'Linking the ax command'
Push-Location (Join-Path $root 'packages\cli')
try {
    & npm link
    Assert-LastExitCode 'npm link'
} finally {
    Pop-Location
}

# ----------------------------------------------------------------- verification

Write-Step 'Verifying the installation'

$prefix = (& npm prefix -g).Trim()
$axCommand = Join-Path $prefix 'ax.cmd'
if (-not (Test-Path -LiteralPath $axCommand)) {
    Stop-Install "npm link did not produce $axCommand." @(
        'Run `npm link` inside packages\cli and read its output.'
    )
}

$reported = (& $axCommand --version).Trim()
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($reported)) {
    Stop-Install 'The ax command was installed but did not run.'
}
Write-Host "  ax      $reported"

$onPath = Get-Command ax -ErrorAction SilentlyContinue
if (-not $onPath) {
    Write-Warning "ax was installed to $prefix, which is not on this session's PATH."
    Write-Host '  Open a new terminal, or add that directory to PATH, before using `ax`.'
}

# ------------------------------------------------------------------ claude skill

if ($SkipSkill) {
    Write-Step 'Skipping the Claude Code skill (-SkipSkill)'
} else {
    Write-Step 'Installing the global /ax-init skill'
    # The skill text lives in the harness repository and is written by the CLI, so
    # this script never carries a second copy of it that could drift.
    $skillArgs = @('claude-skill', '--write')
    if ($Force) { $skillArgs += '--force' }
    & $axCommand @skillArgs
    if ($LASTEXITCODE -ne 0) {
        Write-Warning 'The CLI is installed, but the /ax-init skill was not written. See the output above.'
    }
}

# ----------------------------------------------------------------------- summary

Write-Host ''
Write-Host 'AX Engineering Harness installed.' -ForegroundColor Green
Write-Host ''
Write-Host 'Next:'
Write-Host ''
Write-Host '  cd <your-project>'
Write-Host '  claude'
Write-Host ''
Write-Host 'Then run:'
Write-Host ''
Write-Host '  /ax-init'
Write-Host ''
Write-Host 'Once a project is initialized it has its own commands, all prefixed ax-:'
Write-Host ''
Write-Host '  /ax-task /ax-plan /ax-dev /ax-debug /ax-review /ax-ui-review /ax-verify'
Write-Host '  /ax-git /ax-pr /ax-deploy     (delivery: preview first, act only on an approved plan)'
Write-Host ''
Write-Host 'Or use the CLI directly:'
Write-Host ''
Write-Host '  ax init          # preview an adoption; writes nothing'
Write-Host '  ax init --write  # create the files it listed'
Write-Host '  ax doctor        # what is declared, what exists, what could run'
Write-Host '  ax quality       # the declared pipeline; --execute runs it'
Write-Host '  ax git / ax pr / ax ci / ax deploy   # delivery; each previews unless --execute'
Write-Host '  ax migrate       # bring an older workspace up to date'
Write-Host ''
Write-Host "To remove it later: npm rm -g @ax-harness/cli"
Write-Host ''
