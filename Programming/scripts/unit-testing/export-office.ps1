param(
  [Parameter(Mandatory=$true)][string]$Workbook,
  [Parameter(Mandatory=$true)][string]$Pdf,
  [switch]$PreparePrintLayout,
  [switch]$FillCover
)
$ErrorActionPreference = 'Stop'
$inputPath = (Resolve-Path -LiteralPath $Workbook).Path
$pdfPath = [System.IO.Path]::GetFullPath($Pdf)
$excelApp = $null
$book = $null
try {
  $excelApp = New-Object -ComObject Excel.Application
  $excelApp.Visible = $false
  $excelApp.DisplayAlerts = $false
  $excelApp.AutomationSecurity = 3
  $book = $excelApp.Workbooks.Open($inputPath, 0, -not $FillCover)
  if ($FillCover) {
    # Native template text boxes are not editable through the documented artifact-tool API.
    # Modify their text only; keep every shape anchor, font and native workbook element.
    $cover = $book.Worksheets.Item('Cover')
    $cover.Shapes.Item('TextBox 3').TextFrame2.TextRange.Text = "Test Plan`nVersion 1.0"
    $cover.Shapes.Item('TextBox 4').TextFrame2.TextRange.Text = "AIMS - An Internet Media Store`nSubject: Software Design and Construction`nTEAM-07"
    $teamPath = Join-Path $PSScriptRoot 'team.json'
    $members = Get-Content -LiteralPath $teamPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $cover.Shapes.Item('TextBox 5').TextFrame2.TextRange.Text = ($members | ForEach-Object { $_.name + ' - ' + $_.studentId }) -join "`n"
    $cover.Shapes.Item('TextBox 5').TextFrame2.TextRange.Font.Size = 12
    $cover.Shapes.Item('TextBox 6').TextFrame2.TextRange.Text = 'Hanoi, November 2026'
  }
  if ($PreparePrintLayout) {
    # Excel cannot AutoFit merged cells. Measure each native merged text block in a
    # temporary unmerged cell, then distribute its measured height over source rows.
    $measure = $book.Worksheets.Add()
    $measure.Name = '_layout_measure'
    foreach ($sheetName in @('Instructions','Introduction','Overall Description','Testing Approach Strategy')) {
      $sheet = $book.Worksheets.Item($sheetName)
      $seen = @{}
      foreach ($cell in $sheet.UsedRange.Cells) {
        if ($cell.MergeCells -and $cell.Text) {
          $target = $cell.MergeArea
          $key = $target.Address()
          if ($seen.ContainsKey($key)) { continue }
          $seen[$key] = $true
          $sample = $measure.Range('A1')
          [void]$sample.Clear()
          $sample.ColumnWidth = [Math]::Min(250, ($target.Width - 4) / 5.25)
          $sample.Font.Name = 'Calibri'; $sample.Font.Size = 11
          $sample.WrapText = $true
          $sample.Value2 = $cell.Value2
          [void]$sample.EntireRow.AutoFit()
          $target.RowHeight = [Math]::Max(15, ($sample.RowHeight + 8) / $target.Rows.Count)
        }
      }
    }
    [void]$measure.Delete()
    [void]$book.Worksheets.Item('Table of Contents').Hyperlinks.Delete()
    foreach ($sheet in $book.Worksheets) {
      $lastRow = 1; $lastCol = 1
      foreach ($cell in $sheet.UsedRange.Cells) {
        if ($null -ne $cell.Value2 -and [string]$cell.Value2 -ne '') {
          $area = $cell.MergeArea
          $lastRow = [Math]::Max($lastRow, $area.Row + $area.Rows.Count - 1)
          $lastCol = [Math]::Max($lastCol, $area.Column + $area.Columns.Count - 1)
        }
      }
      $contentArea = $sheet.Range($sheet.Cells.Item(1,1),$sheet.Cells.Item($lastRow,$lastCol)).Address()
      $sheet.PageSetup.Zoom = $false
      $sheet.PageSetup.FitToPagesWide = 1
      $sheet.PageSetup.FitToPagesTall = $false
      $sheet.PageSetup.LeftMargin = $excelApp.InchesToPoints(0.3)
      $sheet.PageSetup.RightMargin = $excelApp.InchesToPoints(0.3)
      $sheet.PageSetup.TopMargin = $excelApp.InchesToPoints(0.4)
      $sheet.PageSetup.BottomMargin = $excelApp.InchesToPoints(0.4)
      $sheet.PageSetup.CenterFooter = 'TEAM-07 - &A - &P / &N'
      if ($sheet.Name -eq 'Cover') {
        $sheet.PageSetup.Orientation = 1
        $sheet.PageSetup.PaperSize = 9
        $sheet.PageSetup.PrintArea = '$A$1:$H$50'
        $sheet.PageSetup.FitToPagesTall = 1
      } elseif ($sheet.Name -eq 'Unit Testing Summary' -or $sheet.Name -eq 'Test Case Details') {
        $sheet.PageSetup.Orientation = 2
        $sheet.PageSetup.PaperSize = 8
        $sheet.PageSetup.PrintArea = $contentArea
        if ($sheet.Name -eq 'Unit Testing Summary') { $sheet.PageSetup.PrintTitleRows = '$1:$5' }
        if ($sheet.Name -eq 'Test Case Details') { $sheet.PageSetup.PrintTitleRows = '$1:$2' }
      } else {
        $sheet.PageSetup.Orientation = 1
        $sheet.PageSetup.PaperSize = 9
        $sheet.PageSetup.PrintArea = $contentArea
      }
    }
  }
  $excelApp.CalculateFull()
  if ($FillCover) { Write-Output 'Saving completed workbook'; $book.Save() }
  Write-Output 'Exporting native PDF'
  $book.ExportAsFixedFormat(0, $pdfPath)
  Write-Output "Exported $($book.Worksheets.Count) worksheets to PDF."
} finally {
  if ($book) { $book.Close($false); [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($book) }
  if ($excelApp) { $excelApp.Quit(); [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($excelApp) }
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
