param([switch]$Capture, [switch]$Restore, [long]$Hwnd = 0, [switch]$WasTopMost)
# win-topmost.ps1 — 「录屏前谁在最前」的取证 / 还原
#   -Capture                    输出 "CAPTURE <hwnd> <topmost:0|1> <title>"：录屏前处于**前台**的窗口（排除开发者工具自身）
#   -Restore -Hwnd N [-WasTopMost]   录屏结束：把该窗口重新**提到前台**；它原先若还是置顶窗口，再补回置顶
# 为什么不是只抓"TOPMOST"：多数时候用户并没有把某个窗口钉成置顶，只抓 TOPMOST 会记成空、什么都不还原。
# 正确做法是记「谁在前台」，录完把他放回前台（原来置顶的就同时补回置顶）。
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WTop {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int index);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int n);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public const int GWL_EXSTYLE = -20;
  public const int WS_EX_TOPMOST = 0x00000008;
  public static bool IsTopMost(IntPtr h) { return (GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0; }
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

if ($Restore) {
  if ($Hwnd -le 0) { Write-Output 'RESTORE NONE'; exit 0 }
  $h = [IntPtr]$Hwnd
  # 若它当时是最小化，先还原；再提到前台；原来置顶的补回置顶
  if ([WTop]::IsWindowVisible($h)) { [void][WTop]::ShowWindow($h, 9) }
  $ok = [WTop]::SetForegroundWindow($h)
  if ($WasTopMost) { [void][WTop]::SetWindowPos($h, [WTop]::HWND_TOPMOST, 0, 0, 0, 0, 0x0043) }
  Write-Output ('RESTORED ' + $Hwnd + ' fg=' + $ok)
  exit 0
}

# 开发者工具自身的 pid（排除，否则会把"我们自己"记成用户的前台窗口）
$idePids = @(Get-Process | Where-Object { $_.ProcessName -like '*微信开发者工具*' } | Select-Object -ExpandProperty Id | ForEach-Object { [int]$_ })

$h = [WTop]::GetForegroundWindow()
$wpid = 0
[WTop]::GetWindowThreadProcessId($h, [ref]$wpid) | Out-Null
$sb = New-Object System.Text.StringBuilder 256
[WTop]::GetWindowText($h, $sb, 256) | Out-Null
$title = $sb.ToString()
# 排除判据：进程名含"微信开发者工具"，或标题是开发者工具的两个已知标题
$isIde = ($idePids -contains [int]$wpid) -or ($title -like '*微信开发者工具*') -or ($title -like '*WeChat Web Devtools*')
if (($h -eq [IntPtr]::Zero) -or $isIde -or (-not [WTop]::IsWindowVisible($h))) {
  Write-Output 'CAPTURE NONE'
  exit 0
}
$top = if ([WTop]::IsTopMost($h)) { 1 } else { 0 }
Write-Output ('CAPTURE ' + [int64]$h + ' ' + $top + ' ' + $title)

