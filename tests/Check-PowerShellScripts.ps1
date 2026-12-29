#requires -version 5.1
<#
SwitchLAN Studio - verify PowerShell 5.1 script encoding and parser syntax.
Read-only: parses source files and prints results. Does not execute backend scripts.
#>
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$excludedPath = '\\(bin|obj|publish|node_modules|\.git|\.vs)\\'
$scriptFiles = @(Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $_.Extension -in @('.ps1','.psm1','.psd1') -and $_.FullName -notmatch $excludedPath
})
if ($scriptFiles.Count -eq 0) { throw '找不到 PowerShell 源文件。' }
$failed = $false
foreach ($file in $scriptFiles) {
    $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
    $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 239 -and $bytes[1] -eq 187 -and $bytes[2] -eq 191)
    if (-not $hasBom) {
        Write-Host ('[错误] 缺少 UTF-8 BOM：' + $file.Name) -ForegroundColor Red
        $failed = $true
    }
    try {
        $decoder = New-Object System.Text.UTF8Encoding -ArgumentList @($false, $true)
        $offset = if ($hasBom) { 3 } else { 0 }
        [void]$decoder.GetString($bytes, $offset, ($bytes.Length - $offset))
    } catch {
        Write-Host ('[错误] UTF-8 字节无效：' + $file.Name) -ForegroundColor Red
        $failed = $true
    }
    $crlf = 0
    $bareLf = 0
    for ($i = 0; $i -lt $bytes.Length; $i++) {
        if ($bytes[$i] -eq 10) {
            if ($i -gt 0 -and $bytes[$i - 1] -eq 13) { $crlf++ } else { $bareLf++ }
        }
    }
    if ($bareLf -gt 0 -or $crlf -eq 0) {
        Write-Host ('[错误] 需要 CRLF 行尾（检测到 CRLF=' + $crlf + '，裸 LF=' + $bareLf + '）：' + $file.Name) -ForegroundColor Red
        $failed = $true
    }
    $tokens = $null
    $parseErrors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$parseErrors)
    if (@($parseErrors).Count -gt 0) {
        $failed = $true
        Write-Host ('[错误] PowerShell 语法错误：' + $file.Name) -ForegroundColor Red
        foreach ($parseError in $parseErrors) {
            Write-Host ('  ' + $parseError.Extent.StartLineNumber + ' 行：' + $parseError.Message) -ForegroundColor Red
        }
    } elseif ($hasBom) {
        Write-Host ('[通过] UTF-8 BOM + 语法解析：' + $file.Name) -ForegroundColor Green
    }
}
if ($failed) { throw 'PowerShell 静态检查未通过。请将输出发给开发者。' }
Write-Host '检查完成：脚本编码和解析均通过。注意：这不等于在真实 Windows 系统上运行功能通过。' -ForegroundColor Green
