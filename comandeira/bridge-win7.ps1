# Windows 7 SP1 + Windows PowerShell 5.1 + .NET Framework 4.7.2 or later.
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'config.local.json'))
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion -lt [version]'5.1') { throw 'Windows PowerShell 5.1 is required.' }
# Require TLS 1.2, normal certificate and hostname validation.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$c = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$uri = [uri]$c.site
if (!$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $uri.AbsolutePath -ne '/' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) { throw 'Use a URL HTTPS sem caminho.' }
if ($c.token -cnotmatch '^[0-9a-f]{64}$') { throw 'Chave invalida; gere no painel Comandas.' }
if ($c.mode -notin @('windows','preview')) { throw 'Escolha windows ou preview.' }
if ($c.columns -notin @(32,42,48)) { throw 'Colunas invalidas.' }
if ($c.mode -eq 'windows' -and [string]::IsNullOrWhiteSpace($c.printerName)) { throw 'Informe o nome da impressora.' }
$site = $uri.GetLeftPart([UriPartial]::Authority)
$headers = @{ Authorization = 'Bearer ' + $c.token }
$poll = [Math]::Max(3,[Math]::Min(30,[int]$c.pollSeconds))
if (!$c.pollSeconds) { $poll = 5 }
# One local instance. The API also leases one job globally.
$mutex = New-Object Threading.Mutex($false,'Local\DelfioreComandeira')
$locked = $false
function Invoke-PrintApi($route,$body) {
  Invoke-RestMethod -Uri ($site + '/api/print/' + $route) -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body (ConvertTo-Json -InputObject $body -Compress) -TimeoutSec 15 -MaximumRedirection 0
}
function Get-DeviceState {
  if ($c.mode -eq 'preview') { return 'preview' }
  try {
    $p = Get-WmiObject -Class Win32_Printer -ErrorAction Stop | Where-Object { $_.Name -eq $c.printerName } | Select-Object -First 1
    if (!$p -or $p.WorkOffline -or $p.PrinterStatus -eq 7 -or $p.ExtendedPrinterStatus -in @(7,9,11,16) -or $p.DetectedErrorState -in @(3,4,5,6,7,8,9,10,11)) { return 'unavailable' }
    if ((Get-Service -Name Spooler).Status -ne 'Running') { return 'unavailable' }
    return 'ready'
  } catch { return 'unavailable' }
}
function Format-Receipt([string]$text,[int]$width) {
  $lines = New-Object 'System.Collections.Generic.List[string]'
  foreach ($raw in ($text -split "\r?\n")) {
    $line = ($raw -replace '[\x00-\x1F\x7F-\x9F]',' ').TrimEnd()
    while ($line.Length -gt $width) {
      $n = $line.LastIndexOf(' ',$width)
      if ($n -le 0) { $n = $width }
      $lines.Add($line.Substring(0,$n))
      $line = $line.Substring($n).TrimStart()
    }
    $lines.Add($line)
  }
  return [string]::Join([Environment]::NewLine,$lines.ToArray())
}
function Send-Receipt($job) {
  if ($job.id -cnotmatch '^\d{13}-[0-9a-f]{20}$' -or $job.text -isnot [string] -or $job.text.Length -gt 100000) { throw 'Comanda invalida.' }
  $receipt = Format-Receipt $job.text $c.columns
  if ($c.mode -eq 'preview') {
    if ($job.kind -ne 'test') { throw 'Preview recebe apenas testes.' }
    $dir = Join-Path $PSScriptRoot 'testes'
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    [IO.File]::WriteAllText((Join-Path $dir ($job.id + '.txt')),$receipt,[Text.Encoding]::UTF8)
    return 'simulated'
  }
  # The temporary file is unique, inside the user's profile, and removed in finally.
  $extension = '.txt'
  if ($job.layout.version -eq 1) {
    $receipt = ConvertTo-Json -InputObject $job.layout -Depth 8 -Compress
    $extension = '.json'
  }
  $file = Join-Path $env:LOCALAPPDATA ('Delfiore-' + [guid]::NewGuid().ToString('N') + $extension)
  try {
    [IO.File]::WriteAllText($file,$receipt,[Text.Encoding]::UTF8)
    $scriptPath = Join-Path $PSScriptRoot 'print-windows.ps1'
    # The child receives strings through environment variables, not executable code.
    $env:DELFIORE_PRINTER = [string]$c.printerName
    $env:DELFIORE_RECEIPT = $file
    $env:DELFIORE_COLUMNS = [string]$c.columns
    $env:DELFIORE_PRINT_SCRIPT = $scriptPath
    $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList '-NoProfile -NonInteractive -Command "& $env:DELFIORE_PRINT_SCRIPT -PrinterName $env:DELFIORE_PRINTER -ReceiptPath $env:DELFIORE_RECEIPT -Columns ([int]$env:DELFIORE_COLUMNS)"' -WindowStyle Hidden -PassThru
    try {
      if (!$child.WaitForExit(50000)) { $child.Kill(); throw 'Tempo de impressao excedido.' }
      if ($child.ExitCode -ne 0) { throw 'Falha no spooler.' }
    } finally { $child.Dispose() }
    return 'sent'
  } finally {
    Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    Remove-Item Env:DELFIORE_PRINTER,Env:DELFIORE_RECEIPT,Env:DELFIORE_COLUMNS,Env:DELFIORE_PRINT_SCRIPT -ErrorAction SilentlyContinue
  }
}
try {
  try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
  if (!$locked) { throw 'A comandeira ja esta aberta.' }
  Write-Host 'Delfiore - Comandeira USB. Mantenha esta janela aberta.'
  while ($true) {
    try {
      $device = Get-DeviceState
      $response = Invoke-PrintApi 'claim' @{testOnly=($c.mode -eq 'preview');deviceState=$device}
      $job = $response.job
      if ($job) {
        $status = 'needs_review'; $message = 'Falha no dispositivo; confira antes de reenviar.'
        try { $status = Send-Receipt $job; $message = '' } catch { Write-Warning $message }
        $ack = @{id=$job.id;lease=$job.lease;status=$status;error=$message}
        $confirmed = $false
        # Retry acknowledgement only; never the physical print.
        for ($i=0; $i -lt 3; $i++) {
          try { Invoke-PrintApi 'ack' $ack | Out-Null; $confirmed=$true; break }
          catch { Start-Sleep -Seconds 2 }
        }
        if (!$confirmed) { Write-Warning 'Confirmacao perdida: confira a fila e o papel. Nao reenvie sem conferir.' }
        else { Write-Host ((Get-Date -Format 'HH:mm:ss') + ' ' + $job.id + ' ' + $status) }
      }
    } catch {
      if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { throw 'Chave revogada ou invalida. Configure uma nova chave.' }
      Write-Warning 'Sem comunicacao com a API. Nova tentativa em instantes.'
    }
    Start-Sleep -Seconds $poll
  }
} finally { if ($locked) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
