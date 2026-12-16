param([string]$Action)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pids = Join-Path $dir 'pids.txt'
$ff = Join-Path $dir 'ffmpeg.exe'
if (-not (Test-Path $ff)) { $ff = 'ffmpeg' }
$src = 'rtsp://127.0.0.1:8554/omniflux'
if ($Action -eq 'start') {
  Get-Content (Join-Path $dir 'destinations.txt') | ForEach-Object {
    if ($_ -match '^\s*#' -or $_ -notmatch '\|') { return }
    $parts = $_ -split '\|', 2
    $name = ($parts[0] -replace '[^A-Za-z0-9]', '_')
    $url = $parts[1].Trim()
    if (-not $url) { return }
    $p = Start-Process -FilePath $ff -ArgumentList @('-hide_banner','-loglevel','warning','-rtsp_transport','tcp','-i',$src,'-c:v','libx264','-preset','veryfast','-tune','zerolatency','-g','50','-pix_fmt','yuv420p','-b:v','2500k','-maxrate','2500k','-bufsize','5000k','-c:a','aac','-b:a','128k','-f','flv',$url) -RedirectStandardError (Join-Path $dir "$name.log") -PassThru -WindowStyle Hidden
    Add-Content $pids $p.Id
  }
} elseif ($Action -eq 'stop') {
  if (Test-Path $pids) {
    Get-Content $pids | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } catch {} }
    Remove-Item $pids -ErrorAction SilentlyContinue
  }
}
