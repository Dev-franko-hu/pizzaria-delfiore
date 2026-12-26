# Run as the Windows user who will operate the printer; no administrator required.
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion -lt [version]'5.1') { throw 'Instale Windows PowerShell 5.1 (WMF 5.1) antes de continuar.' }
$dest = Join-Path $env:LOCALAPPDATA 'DelfioreComandeira'
[IO.Directory]::CreateDirectory($dest) | Out-Null
foreach ($name in @('bridge-win7.ps1','print-windows.ps1','INICIAR-WIN7.bat')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $dest -Force
}
$configPath = Join-Path $dest 'config.local.json'
if ((Test-Path -LiteralPath $configPath) -and (Read-Host 'Configuracao existente. Alterar? (S/N)') -notmatch '^[Ss]$') {
  Write-Host 'Configuracao preservada.'
} else {
  $printers = @(Get-WmiObject Win32_Printer | Sort-Object Name)
  if (!$printers.Count) { throw 'Nenhuma impressora instalada. Instale o driver oficial e teste pelo Windows.' }
  for ($i=0; $i -lt $printers.Count; $i++) { Write-Host ("{0}: {1}" -f ($i+1),$printers[$i].Name) }
  $choice = 0
  if (![int]::TryParse((Read-Host 'Numero da impressora Elgin i9'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $printers.Count) { throw 'Escolha invalida.' }
  $site = Read-Host 'URL do site (Enter: https://pizzaria-delfiore.vercel.app)'
  if (!$site) { $site = 'https://pizzaria-delfiore.vercel.app' }
  $u = [uri]$site
  if (!$u.IsAbsoluteUri -or $u.Scheme -ne 'https' -or $u.AbsolutePath -ne '/' -or $u.UserInfo -or $u.Query -or $u.Fragment) { throw 'URL HTTPS invalida.' }
  $secret = Read-Host 'Cole a chave de 64 caracteres gerada no painel Comandas' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }
  if ($token -cnotmatch '^[0-9a-f]{64}$') { throw 'Chave invalida.' }
  $config = @{site=$u.GetLeftPart([UriPartial]::Authority);token=$token;mode='windows';printerName=$printers[$choice-1].Name;columns=48;pollSeconds=5}
  [IO.File]::WriteAllText($configPath,($config | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
  Remove-Variable token,config
}
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Startup'))) {
  $link = $shell.CreateShortcut((Join-Path $folder 'Delfiore Comandeira.lnk'))
  $link.TargetPath = Join-Path $dest 'INICIAR-WIN7.bat'
  $link.WorkingDirectory = $dest
  $link.Description = 'Conector de impressao Delfiore'
  $link.Save()
}
Write-Host 'Instalado. Abra Delfiore Comandeira na area de trabalho e envie um teste no painel.'
