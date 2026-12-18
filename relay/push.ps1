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
function ReadDestinations {
  $urls = @()
  foreach ($line in (Get-Content $dest)) {
    if ($line -match '^\s*#' -or $line -notmatch '\|') { continue }
    $url = ($line -split '\|', 2)[1].Trim()
    if ($url) { $urls += $url }
  }
  return $urls
}
function StartPush {
  $urls = ReadDestinations
  if ($urls.Count -eq 0) { return $null }
  # Plain flv branches only. The fifo buffering options were dropped: their
  # option parsing leaked queue_size to the flv slave and killed the second
  # branch on this ffmpeg build.
  $chain = ($urls | ForEach-Object { "[f=flv:onfail=ignore]$_" }) -join '|'
  $log = Join-Path $dir 'push.log'
  # ultrafast keeps the encode ahead of the live rate on the shared laptop.
  $p = Start-Process -FilePath $ff -ArgumentList @('-hide_banner','-nostats','-loglevel','info','-rtsp_transport','tcp','-use_wallclock_as_timestamps','1','-fflags','+genpts','-i',$src,'-map','0:v','-map','0:a','-vf','fps=30','-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-g','60','-force_key_frames','expr:gte(t,n_forced*2)','-pix_fmt','yuv420p','-b:v','1800k','-maxrate','1800k','-bufsize','3600k','-x264-params','nal-hrd=cbr:force-cfr=1','-c:a','aac','-b:a','128k','-f','tee',$chain) -RedirectStandardError $log -PassThru -WindowStyle Hidden
  Log ("push started pid " + $p.Id + " -> " + ($urls -join ' AND '))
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
  # SINGLE-INSTANCE GUARD. Repeated restarts used to leave several caretakers
  # alive at once (the old stop file was wiped 3s after a stop, so a running
  # caretaker could miss it), and two senders on the same Facebook key kick
  # each other off every ~10 seconds: the death loop in push-events.log.
  # Only ONE caretaker may hold this lock; stop.txt now stays in place until
  # this caretaker owns the lock, so every older caretaker sees it and exits.
  $mutex = New-Object System.Threading.Mutex($false, 'ROMNIFLUX_PUSH_WATCHER')
  $acquired = $false
  while (-not $acquired) {
    try { $acquired = $mutex.WaitOne(5000) } catch { $acquired = $true }
    if (-not $acquired) { Log ("another push caretaker is still holding the lock; waiting for it to exit") }
  }
  KillRecorded
  if (Test-Path $stopFile) { Remove-Item $stopFile -ErrorAction SilentlyContinue }
  $job = StartPush
  if (-not $job) {
    Log ("no valid destination line in destinations.txt; retrying in 30 seconds")
    Start-Sleep -Seconds 30
    return
  }
  $startedAt = Get-Date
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
    if ($job.HasExited) {
      $life = [int]((Get-Date) - $startedAt).TotalSeconds
      if ($life -lt 15) {
        Log ("push died after only " + $life + "s (destination or key may be rejected); retrying in 20s")
        Start-Sleep -Seconds 20
      } else {
        Log ("push pid " + $job.Id + " exited after " + $life + "s; restarting it")
      }
      try { $job = StartPush; $startedAt = Get-Date } catch { Log ("push FAILED to restart: " + $_.Exception.Message) }
    }
  }
} elseif ($Action -eq 'stop') {
  New-Item -ItemType File -Path $stopFile -Force | Out-Null
  KillRecorded
}
