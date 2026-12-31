# Regenerate checked-in Windows icons and the PNG preview with Windows PowerShell.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
function New-MarkPng([int]$size) {
    $bitmap = [Drawing.Bitmap]::new($size,$size)
    $g = [Drawing.Graphics]::FromImage($bitmap)
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'Half'
    $g.ScaleTransform(($size/48.0),($size/48.0))
    $navy = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0b203b'))
    $white = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#f1fcff'))
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#32e2db'),6)
    $pen.LineJoin = 'Round'
    $tile = [Drawing.Drawing2D.GraphicsPath]::new()
    $tile.AddArc(0,0,24,24,180,90)
    $tile.AddArc(24,0,24,24,270,90)
    $tile.AddArc(24,24,24,24,0,90)
    $tile.AddArc(0,24,24,24,90,90)
    $tile.CloseFigure()
    $g.FillPath($navy,$tile)
    $points = [Drawing.Point[]]@([Drawing.Point]::new(11,34),[Drawing.Point]::new(11,13),[Drawing.Point]::new(24,26),[Drawing.Point]::new(37,13),[Drawing.Point]::new(37,34))
    $g.DrawLines($pen,$points)
    foreach ($x in 6,32) {
        $g.FillRectangle($white,$x,29,10,10)
        $g.FillRectangle($navy,($x+3),32,4,4)
    }
    $g.Dispose()
    $stream = [IO.MemoryStream]::new()
    $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
    $bytes = $stream.ToArray()
    foreach ($item in $bitmap,$tile,$pen,$white,$navy,$stream) { $item.Dispose() }
    return ,$bytes
}
[IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'mark.png'),(New-MarkPng 512))
$sizes = 16,20,24,32,40,48,64,96,128,256
$ico = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($ico)
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
$frames = @{}
foreach ($size in $sizes) {
    $frames[$size] = New-MarkPng $size
    $edge = [byte]($size % 256)
    $writer.Write([byte[]]@($edge,$edge,0,0))
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([int]$frames[$size].Length)
    $writer.Write([int]$offset)
    $offset += $frames[$size].Length
}
foreach ($size in $sizes) { $writer.Write([byte[]]$frames[$size]) }
[IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'muislink.ico'),$ico.ToArray())
$writer.Dispose()
$ico.Dispose()
