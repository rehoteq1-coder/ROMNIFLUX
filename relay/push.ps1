param([string]$Action)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pids = Join-Path $dir 'pids.txt'
$state = Join-Path $dir 'push-state.txt'
$dest = Join-Path $dir 'destinations.txt'
$ff = Join-Path $dir 'ffmpeg.exe'
if (-not (Test-Path $ff)) { $ff = 'ffmpeg' }
$src = 'rtsp://127.0.0.1:8554/omniflux'
$events = Join-Path $dir 'push-events.log'
function Log($msg) {
  try { Add-Content $events ("[" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "] " + $msg) -ErrorAction SilentlyContinue } catch {}
}
function AlivePushers {
  $alive = @()
  if (Test-Path $pids) {
    foreach ($line in (Get-Content $pids)) {
      if ([string]::IsNullOrWhiteSpace($line)) { continue }
      $p = Get-Process -Id $line -ErrorAction SilentlyContinue
      if ($p) { $alive += $line }
    }
  }
  return $alive
}
if ($Action -eq 'start') {
  $alive = @(AlivePushers)
  $hash = ''
  try { $hash = (Get-FileHash $dest -Algorithm MD5).Hash } catch {}
  $saved = ''
  if (Test-Path $state) { try { $saved = (Get-Content $state -Raw).Trim() } catch {} }
  if ($alive.Count -gt 0 -and $hash -eq $saved) {
    Log ("push already running (pid " + ($alive -join ',') + "), keeping it")
    return
  }
  foreach ($procId in $alive) { try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {} }
  if (Test-Path $pids) { Remove-Item $pids -ErrorAction SilentlyContinue }
  Get-Content $dest | ForEach-Object {
    if ($_ -match '^\s*#' -or $_ -notmatch '\|') { return }
    $parts = $_ -split '\|', 2
    $name = ($parts[0] -replace '[^A-Za-z0-9]', '_')
    $url = $parts[1].Trim()
    if (-not $url) { return }
    $log = Join-Path $dir "$name.log"
    try {
      $p = Start-Process -FilePath $ff -ArgumentList @('-hide_banner','-nostats','-loglevel','info','-rtsp_transport','tcp','-i',$src,'-c:v','libx264','-preset','veryfast','-tune','zerolatency','-g','50','-pix_fmt','yuv420p','-b:v','2500k','-maxrate','2500k','-bufsize','5000k','-c:a','aac','-b:a','128k','-f','flv',$url) -RedirectStandardError $log -PassThru -WindowStyle Hidden
      Log ("push started pid " + $p.Id + " -> " + $url)
      Add-Content $pids $p.Id
    } catch {
      Log ("push FAILED to start: " + $_.Exception.Message)
    }
  }
  try { Set-Content $state $hash -ErrorAction SilentlyContinue } catch {}
} elseif ($Action -eq 'stop') {
  foreach ($procId in (AlivePushers)) { try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {} }
  Remove-Item $pids -ErrorAction SilentlyContinue
  Remove-Item $state -ErrorAction SilentlyContinue
}
