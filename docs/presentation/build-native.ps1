param(
    [string]$OutputName = 'AUreka-v2-draft'
)
$ErrorActionPreference = 'Stop'
$spec = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'deck.json') | ConvertFrom-Json
$buildDir = Join-Path $PSScriptRoot 'build'
$renderDir = Join-Path $PSScriptRoot 'renders'
New-Item -ItemType Directory -Force -Path $buildDir, $renderDir | Out-Null
$pptxPath = Join-Path $buildDir ($OutputName + '.pptx')
$pdfPath = Join-Path $buildDir ($OutputName + '.pdf')

function Get-Rgb([string]$hexColor) {
    $red = [Convert]::ToInt32($hexColor.Substring(0, 2), 16)
    $green = [Convert]::ToInt32($hexColor.Substring(2, 2), 16)
    $blue = [Convert]::ToInt32($hexColor.Substring(4, 2), 16)
    return $red + ($green * 256) + ($blue * 65536)
}
function Set-LineStyle($line, $color, $weight) {
    if ($color) {
        $line.Visible = -1
        $line.ForeColor.RGB = Get-Rgb $color
        if ($weight) { $line.Weight = [single]$weight }
    } else { $line.Visible = 0 }
}
function Add-Notes($slide, $pageSpec) {
    $lines = [System.Collections.Generic.List[string]]::new()
    $lines.Add('Notes')
    foreach ($cue in $pageSpec.notes) { $lines.Add($cue) }
    $lines.Add('')
    $lines.Add('')
    $lines.Add('Sources')
    foreach ($source in $pageSpec.sources) { $lines.Add($source) }
    $notesBody = $slide.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange
    $notesBody.Text = $lines -join "`r"
    $notesBody.Font.Name = $spec.font
    $notesBody.Font.Size = 12
    for ($i = 1; $i -le $lines.Count; $i++) {
        $paragraph = $notesBody.Paragraphs($i, 1)
        $heading = $lines[$i-1] -eq 'Notes' -or $lines[$i-1] -eq 'Sources'
        $paragraph.Font.Bold = $(if ($heading) { -1 } else { 0 })
        $paragraph.ParagraphFormat.Bullet.Visible = $(if ($heading -or $lines[$i-1] -eq '') { 0 } else { -1 })
    }
}

$powerpoint = New-Object -ComObject PowerPoint.Application
$priorPresentationCount = $powerpoint.Presentations.Count
$presentation = $null
$links = [System.Collections.Generic.List[object]]::new()
$textMetrics = [System.Collections.Generic.List[object]]::new()
try {
    # A windowless presentation keeps the local authoring job in the background.
    $presentation = $powerpoint.Presentations.Add(0)
    $presentation.PageSetup.SlideWidth = [single]$spec.width
    $presentation.PageSetup.SlideHeight = [single]$spec.height
    foreach ($page in $spec.slides) {
        $slide = $presentation.Slides.Add($presentation.Slides.Count + 1, 12)
        $slide.Name = 'AUreka_' + [string]$page.number
        $slide.FollowMasterBackground = 0
        $slide.Background.Fill.Solid()
        $slide.Background.Fill.ForeColor.RGB = Get-Rgb $page.background
        $slide.SlideShowTransition.EntryEffect = 1793
        $slide.SlideShowTransition.AdvanceOnClick = -1
        $slide.SlideShowTransition.AdvanceOnTime = 0
        $slide.SlideShowTransition.Hidden = $(if ($page.appendix) { -1 } else { 0 })
        $itemIndex = 0
        foreach ($e in $page.items) {
            $itemIndex++
            $shape = $null
            if ($e.type -eq 'text') {
                $shape = $slide.Shapes.AddTextbox(1, [single]$e.x, [single]$e.y, [single]$e.w, [single]$e.h)
                $shape.Name = $(if ($e.role) { [string]$e.role } else { 'Text' }) + '_' + $itemIndex
                $frame = $shape.TextFrame
                $frame.MarginLeft = 0
                $frame.MarginRight = 0
                $frame.MarginTop = 0
                $frame.MarginBottom = 0
                $frame.WordWrap = -1
                $frame.VerticalAnchor = 1
                $shape.TextFrame2.AutoSize = 0
                $range = $frame.TextRange
                $range.Text = [string]$e.text
                $range.Font.Name = [string]$spec.font
                $range.Font.Size = [single]$e.size
                $range.Font.Bold = $(if ($e.bold) { -1 } else { 0 })
                $range.Font.Italic = $(if ($e.italic) { -1 } else { 0 })
                $range.Font.Underline = $(if ($e.underline) { -1 } else { 0 })
                $range.Font.Color.RGB = Get-Rgb $e.color
                $range.ParagraphFormat.Alignment = $(if ($e.align -eq 'center') { 2 } elseif ($e.align -eq 'right') { 3 } else { 1 })
                $range.ParagraphFormat.SpaceBefore = 0
                $range.ParagraphFormat.SpaceAfter = 0
                $range.ParagraphFormat.LineRuleWithin = -1
                $range.ParagraphFormat.SpaceWithin = 1.02
                $range.ParagraphFormat.Bullet.Visible = 0
                $textMetrics.Add([pscustomobject]@{slide=$page.number;name=$shape.Name;text=$e.text;boxHeight=$e.h;boundHeight=$range.BoundHeight;boxWidth=$e.w;boundWidth=$range.BoundWidth;fontSize=$e.size})
            } elseif ($e.type -eq 'shape') {
                $shape = $slide.Shapes.AddShape([int]$e.shape, [single]$e.x, [single]$e.y, [single]$e.w, [single]$e.h)
                if ($e.fill) {
                    $shape.Fill.Visible = -1
                    $shape.Fill.Solid()
                    $shape.Fill.ForeColor.RGB = Get-Rgb $e.fill
                } else { $shape.Fill.Visible = 0 }
                Set-LineStyle $shape.Line $e.line $(if ($e.weight) {$e.weight} else {1})
                if ($e.shape -eq 5) { $shape.Adjustments.Item(1) = 0.12 }
                $shape.Name = 'Diagram_' + $itemIndex
            } elseif ($e.type -eq 'line') {
                $shape = $slide.Shapes.AddLine([single]$e.x, [single]$e.y, [single]$e.x2, [single]$e.y2)
                Set-LineStyle $shape.Line $e.color $e.weight
                if ($e.arrow) { $shape.Line.EndArrowheadStyle = 2 }
                $shape.Name = 'Connector_' + $itemIndex
            } elseif ($e.type -eq 'image') {
                Add-Type -AssemblyName System.Drawing
                $imageInfo = [System.Drawing.Image]::FromFile([string]$e.file)
                try { $ratio = $imageInfo.Width / $imageInfo.Height } finally { $imageInfo.Dispose() }
                $shape = $slide.Shapes.AddPicture([string]$e.file, 0, -1, [single]$e.x, [single]$e.y, [single]$e.w, [single]$e.h)
                $pictureW = [Math]::Max([double]$e.w, [double]$e.h * $ratio)
                $pictureH = $pictureW / $ratio
                $crop = $shape.PictureFormat.Crop
                $crop.ShapeWidth = [single]$e.w
                $crop.ShapeHeight = [single]$e.h
                $crop.PictureWidth = [single]$pictureW
                $crop.PictureHeight = [single]$pictureH
                $maxOffset = ($pictureW - [double]$e.w) / 2
                $desiredOffset = -(([double]$e.focusX - 0.5) * $pictureW)
                $crop.PictureOffsetX = [single][Math]::Max(-$maxOffset, [Math]::Min($maxOffset, $desiredOffset))
                $crop.PictureOffsetY = 0
                $shape.Left = [single]$e.x
                $shape.Top = [single]$e.y
                $shape.Name = 'Concept illustration_' + $itemIndex
            } elseif ($e.type -eq 'video') {
                # Embed the MP4 in the PPTX so the deck stays self-contained.
                $shape = $slide.Shapes.AddMediaObject2([string]$e.file, 0, -1, [single]$e.x, [single]$e.y, [single]$e.w, [single]$e.h)
                if ($e.poster) {
                    try { $shape.MediaFormat.SetDisplayPictureFromFile([string]$e.poster) }
                    catch { Write-Warning ('Poster frame not applied: ' + $_.Exception.Message) }
                }
                $shape.Name = 'Concept animation_' + $itemIndex
            }
            if ($null -ne $shape) {
                try { $shape.Shadow.Visible = 0 } catch { }
                if ($e.target -or $e.url) { $links.Add([pscustomobject]@{shape=$shape;target=$e.target;url=$e.url}) }
            }
        }
        Add-Notes $slide $page
    }
    foreach ($link in $links) {
        $click = $link.shape.ActionSettings.Item(1)
        $click.Action = 7
        if ($link.target) {
            $destination = $presentation.Slides.Item([int]$link.target)
            $click.Hyperlink.Address = ''
            $click.Hyperlink.SubAddress = [string]$destination.SlideID + ',' + [string]$destination.SlideIndex + ',' + [string]$destination.Name
        } else { $click.Hyperlink.Address = [string]$link.url }
    }
    $presentation.SaveAs($pptxPath, 24)
    # The reference PDF includes every case and source slide, even though the pitch
    # skips those slides during linear playback and opens them through hyperlinks.
    foreach ($slide in $presentation.Slides) { $slide.SlideShowTransition.Hidden = 0 }
    $presentation.SaveAs($pdfPath, 32)
    for ($i = 1; $i -le $presentation.Slides.Count; $i++) {
        $presentation.Slides.Item($i).Export((Join-Path $renderDir ('Slide' + $i + '.PNG')), 'PNG', 1600, 900)
    }
    $textMetrics | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $buildDir 'text-metrics.json') -Encoding UTF8
    Write-Output ('Built ' + $presentation.Slides.Count + ' slides with ' + $links.Count + ' native hyperlink actions.')
    Write-Output $pptxPath
    Write-Output $pdfPath
} finally {
    if ($null -ne $presentation) { $presentation.Saved = -1; $presentation.Close() }
    if ($priorPresentationCount -eq 0 -and $powerpoint.Presentations.Count -eq 0) { $powerpoint.Quit() }
    [System.Runtime.Interopservices.Marshal]::ReleaseComObject($powerpoint) | Out-Null
}
