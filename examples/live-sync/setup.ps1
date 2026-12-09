# Windows setup for the live sync. Copy this folder to the machine that has the data,
# fill in settings.json, then run in PowerShell inside the folder:
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
$ErrorActionPreference = "Stop"
$dir = $PSScriptRoot
Write-Host "`n== Set up live sync ==" -ForegroundColor Cyan
if (-not (Test-Path "$dir\settings.json")) { throw "settings.json missing - copy settings.example.json and fill it in." }

# 1) Find or install Python
function Find-Python {
  foreach ($c in @("$env:LOCALAPPDATA\Programs\Python\Python313\python.exe", "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe")) { if (Test-Path $c) { return $c } }
  $py = Get-Command py -ErrorAction SilentlyContinue
  if ($py) { $p = & py -3 -c "import sys;print(sys.executable)" 2>$null; if ($LASTEXITCODE -eq 0 -and $p) { return $p.Trim() } }
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -notlike "*WindowsApps*") { return $cmd.Source }
  return $null
}
$python = Find-Python
if (-not $python) {
  Write-Host "Installing Python ..." -ForegroundColor Yellow
  winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Null
  $python = Find-Python
  if (-not $python) { throw "Python install failed. Install it from python.org and run this script again." }
}
$pythonw = Join-Path (Split-Path $python) "pythonw.exe"
& $python -m pip install --user --quiet --disable-pip-version-check cryptography
Write-Host "Python ready: $python" -ForegroundColor Green

# 2) Password + token (input is hidden, passed via environment only)
function Read-Secret($prompt) { $s = Read-Host $prompt -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
do {
  $env:PA_PASSWORD = Read-Secret "App password"
  $env:PA_TOKEN = Read-Secret "GitHub token (gists: read and write)"
  & $python "$dir\make_config.py"
} while ($LASTEXITCODE -ne 0)
Remove-Item Env:PA_PASSWORD, Env:PA_TOKEN

# 3) Test run
& $python "$dir\sync.py" --once
$err = Select-String -Path "$dir\sync.log" -Pattern "ERROR" -SimpleMatch -ErrorAction SilentlyContinue | Select-Object -Last 1
if ($err) { throw "Upload failed: $($err.Line)" }
Write-Host "Test run ok - data is in the gist" -ForegroundColor Green

# 4) Start hidden at every sign-in, and start now
$action   = New-ScheduledTaskAction -Execute $pythonw -Argument "`"$dir\sync.py`"" -WorkingDirectory $dir
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "PocketArtifactsSync" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "PocketArtifactsSync"
Write-Host "`nDone. The sync runs in the background and restarts at every sign-in." -ForegroundColor Cyan
Write-Host "Log: $dir\sync.log"
