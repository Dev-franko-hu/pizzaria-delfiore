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
$doc.DefaultPageSettings.Landscape=$false
$doc.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(0,0,0,0)
$script:ticketRows=@()
if ([IO.Path]::GetExtension($ReceiptPath) -eq '.json') {
 $layout=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($ReceiptPath,[Text.Encoding]::UTF8))
 if ($layout.version -ne 1 -or $layout.width -ne 198) { throw 'Layout de comanda invalido.' }
 $script:ticketRows=@($layout.rows)
} else {
 # Compatibility with an older server, including queued test prints.
 $script:ticketRows=@(foreach ($line in [IO.File]::ReadAllLines($ReceiptPath,[Text.Encoding]::UTF8)) {
  [pscustomobject]@{height=12;cells=@([pscustomobject]@{text=$line;x=0;size=8.6;right=$false})}
 })
}
if (!$script:ticketRows.Count) { throw 'Comanda vazia.' }
$points=0.0
foreach ($r in $script:ticketRows) {
 if ($r.height -lt 1 -or $r.height -gt 40) {throw 'Linha invalida.'}
 $points+=[double]$r.height
}
# Printer paper dimensions use hundredths of an inch, drawing uses points.
$pages=[Math]::Max(1.0,[Math]::Ceiling($points / 2409.0))
$feed=if ($pages -gt 1) {56} else {28}
$length=[int][Math]::Ceiling($points * 100 / 72 / $pages + $feed)
$doc.DefaultPageSettings.PaperSize=[Drawing.Printing.PaperSize]::new('Delfiore 80mm',315,$length)
$script:receiptIndex=0
$doc.add_PrintPage({
 param($sender,$ev)
 $g=$ev.Graphics
 $g.PageUnit=[Drawing.GraphicsUnit]::Point
 $g.TextRenderingHint=[Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
 $bounds=$ev.PageSettings.PrintableArea
 $paper=$ev.PageBounds
 $usable=[Math]::Min(198.0,[double]$bounds.Width * 0.72 - 2)
 if ($usable -lt 150) {throw 'Selecione a bobina de 80 mm no driver.'}
 $scale=$usable/198
 $x=[Math]::Max(0.0,([Math]::Min(315.0,[double]$paper.Width)*0.72-$usable)/2-$bounds.Left*0.72)
 $x=[Math]::Min($x,[Math]::Max(0.0,$bounds.Width*0.72-$usable-1))
 $y=[Math]::Max(0.0,8.5-$bounds.Top*0.72)
 $bottom=[Math]::Min([double]$bounds.Height*0.72-1,($paper.Height-$bounds.Top)*0.72-8.5)
 $fmt=[Drawing.StringFormat]::GenericTypographic.Clone()
 $fmt.FormatFlags=[Drawing.StringFormatFlags]::NoWrap
 $pen=[Drawing.Pen]::new([Drawing.Color]::Black,[single]0.65)
 $fonts=@{}
 $start=$script:receiptIndex
 try {
  while ($script:receiptIndex -lt $script:ticketRows.Count) {
   $r=$script:ticketRows[$script:receiptIndex]
   $h=[double]$r.height*$scale
   if ($y+$h -gt $bottom) {break}
   if ($r.rule -or $r.dots) {
    $a=$x; $b=$x+$usable; $mid=$y+$h/2
    $pen.DashPattern=[single[]]@(4.6,2.6)
    if ($r.dots) {
     $a=$x+$r.dots[0]*$scale; $b=$x+$r.dots[1]*$scale; $mid=$y+$h-3*$scale
     $pen.DashPattern=[single[]]@(1,3)
    }
    $g.DrawLine($pen,[single]$a,[single]$mid,[single]$b,[single]$mid)
   }
   foreach ($cell in $r.cells) {
    $size=[double]$cell.size*$scale
    $key=[string]$size
    if (!$fonts.ContainsKey($key)) {
     $fonts[$key]=[Drawing.Font]::new('Arial',[single]$size,[Drawing.FontStyle]::Regular,[Drawing.GraphicsUnit]::Point)
    }
    $font=$fonts[$key]
    $left=$x+$cell.x*$scale
    if ($cell.right) {
     $left-=$g.MeasureString([string]$cell.text,$font,[int]10000,$fmt).Width
    }
    $pos=[Drawing.PointF]::new([single]$left,[single]($y+($h-$size*1.12)/2))
    $g.DrawString([string]$cell.text,$font,[Drawing.Brushes]::Black,$pos,$fmt)
   }
   $y+=$h
   $script:receiptIndex++
  }
  if ($start -eq $script:receiptIndex) {throw 'Papel sem area util para imprimir.'}
  $ev.HasMorePages=($script:receiptIndex -lt $script:ticketRows.Count)
 } finally {
  foreach ($font in $fonts.Values) {$font.Dispose()}
  $fmt.Dispose();$pen.Dispose()
 }
})
try{$doc.Print()}finally{$doc.Dispose()}
