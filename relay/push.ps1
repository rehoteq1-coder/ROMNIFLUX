param([string]$Action)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pids = Join-Path $dir 'pids.txt'
$stopFile = Join-Path $dir 'stop.txt'
$dest = Join-Path $dir 'destinations.txt'
$ff = Join-Path $dir 'ffmpeg.exe'
if (-not (Test-Path $ff)) { $ff = 'ffmpeg' }
$src = 'rtsp://127.0.0.1:8554/omniflux'
$events = Join-Path $dir 'push-events.log'
function Log($msg) {
  try { Add-Content $events ("[" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "] " + $msg) -ErrorAction SilentlyContinue } catch {}
}
function StartPush($name, $url) {
  $log = Join-Path $dir ($name + '.log')
  $p = Start-Process -FilePath $ff -ArgumentList @('-hide_banner','-nostats','-loglevel','info','-rtsp_transport','tcp','-use_wallclock_as_timestamps','1','-fflags','+genpts','-i',$src,'-re','-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-vf','fps=30','-c:v','libx264','-preset','veryfast','-tune','zerolatency','-g','50','-force_key_frames','expr:gte(t,n_forced*2)','-pix_fmt','yuv420p','-b:v','1200k','-maxrate','1200k','-bufsize','2400k','-c:a','aac','-b:a','128k','-f','flv',$url) -RedirectStandardError $log -PassThru -WindowStyle Hidden
  Log ("push started pid " + $p.Id + " -> " + $url)
  Add-Content $pids $p.Id
  return $p
}
function KillRecorded {
  if (Test-Path $pids) {
    foreach ($line in (Get-Content $pids)) {
      if ([string]::IsNullOrWhiteSpace($line)) { continue }
      try { Stop-Process -Id $line -Force -ErrorAction SilentlyContinue } catch {}
    }
    Remove-Item $pids -ErrorAction SilentlyContinue
  }
}
if ($Action -eq 'start') {
  KillRecorded
  if (Test-Path $stopFile) { Remove-Item $stopFile -ErrorAction SilentlyContinue }
  $jobs = @()
  foreach ($line in (Get-Content $dest)) {
    if ($line -match '^\s*#' -or $line -notmatch '\|') { continue }
    $parts = $line -split '\|', 2
    $name = ($parts[0] -replace '[^A-Za-z0-9]', '_')
    $url = $parts[1].Trim()
    if (-not $url) { continue }
    try { $jobs += ,@($name, $url, (StartPush $name $url), (Get-Date)) } catch { Log ("push FAILED to start: " + $_.Exception.Message) }
  }
  if ($jobs.Count -eq 0) {
    Log ("no valid destination line in destinations.txt; retrying in 30 seconds")
    Start-Sleep -Seconds 30
    return
  }
  while ($true) {
    Start-Sleep -Seconds 5
    if (-not (Get-Process -Name mediamtx -ErrorAction SilentlyContinue)) {
      Log ("relay is not running anymore; push closed")
      KillRecorded
      return
    }
    if (Test-Path $stopFile) {
      Log ("stop requested; push closed")
      KillRecorded
      Remove-Item $stopFile -ErrorAction SilentlyContinue
      return
    }
    for ($i = 0; $i -lt $jobs.Count; $i++) {
      if ($jobs[$i][2].HasExited) {
        $life = [int]((Get-Date) - $jobs[$i][3]).TotalSeconds
        if ($life -lt 15) {
          Log ("push died after only " + $life + "s (destination or key may be rejected); retrying in 20s")
          Start-Sleep -Seconds 20
        } else {
          Log ("push pid " + $jobs[$i][2].Id + " exited after " + $life + "s; restarting it")
        }
        try { $jobs[$i][2] = StartPush $jobs[$i][0] $jobs[$i][1]; $jobs[$i][3] = Get-Date } catch { Log ("push FAILED to restart: " + $_.Exception.Message) }
      }
    }
  }
} elseif ($Action -eq 'stop') {
  New-Item -ItemType File -Path $stopFile -Force | Out-Null
  KillRecorded
}
