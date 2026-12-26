param(
 [Parameter(Mandatory=$true)][string]$PrinterName,
 [Parameter(Mandatory=$true)][string]$ReceiptPath,
 [ValidateSet(32,42,48)][int]$Columns=48
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$doc=New-Object System.Drawing.Printing.PrintDocument
$doc.PrinterSettings.PrinterName=$PrinterName
if(-not $doc.PrinterSettings.IsValid){$doc.Dispose();throw 'Impressora nao encontrada ou driver indisponivel.'}
$doc.DocumentName='Comanda Delfiore'
$doc.PrintController=New-Object System.Drawing.Printing.StandardPrintController
$doc.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(10,10,10,10)
$script:receiptLines=[System.IO.File]::ReadAllLines($ReceiptPath,[System.Text.Encoding]::UTF8)
$script:receiptIndex=0
$doc.add_PrintPage({
 param($sender,$ev)
 $fontSize=9.0
 $font=New-Object System.Drawing.Font('Courier New',$fontSize)
 try{
  while($ev.Graphics.MeasureString(('M' * $Columns),$font).Width -gt $ev.MarginBounds.Width -and $fontSize -gt 5.5){
   $font.Dispose()
   $fontSize-=0.5
   $font=New-Object System.Drawing.Font('Courier New',$fontSize)
  }
  if($ev.Graphics.MeasureString(('M' * $Columns),$font).Width -gt $ev.MarginBounds.Width){throw 'Ajuste a largura do papel e o numero de colunas.'}
  $boldFont=New-Object System.Drawing.Font('Courier New',$fontSize,[System.Drawing.FontStyle]::Bold)
  $lineHeight=[Math]::Max($font.GetHeight($ev.Graphics),$boldFont.GetHeight($ev.Graphics))+1
  $y=$ev.MarginBounds.Top
  if($lineHeight -gt $ev.MarginBounds.Height){throw 'Ajuste as dimensoes do papel no driver.'}
  while($script:receiptIndex -lt $script:receiptLines.Length -and ($y+$lineHeight) -le $ev.MarginBounds.Bottom){
   $line=$script:receiptLines[$script:receiptIndex]
   $emphasis=($script:receiptIndex -lt 2 -or $line -match '^(TOTAL:|ITENS$|PEDIDO CANCELADO|NAO PREPARAR|OBS GERAL:|PAGAMENTO CONFIRMADO|A RECEBER|REENVIO)')
   $drawFont=$font
   if($emphasis -and $ev.Graphics.MeasureString($line,$boldFont).Width -le $ev.MarginBounds.Width){$drawFont=$boldFont}
   $x=$ev.MarginBounds.Left
   if($script:receiptIndex -lt 2){$x+=[Math]::Max(0,($ev.MarginBounds.Width-$ev.Graphics.MeasureString($line,$drawFont).Width)/2)}
   $ev.Graphics.DrawString($line,$drawFont,[System.Drawing.Brushes]::Black,[single]$x,[single]$y)
   $script:receiptIndex++
   $y+=$lineHeight
  }
  $ev.HasMorePages=($script:receiptIndex -lt $script:receiptLines.Length)
 }finally{if($boldFont){$boldFont.Dispose()};$font.Dispose()}
})
try{$doc.Print()}finally{$doc.Dispose()}
