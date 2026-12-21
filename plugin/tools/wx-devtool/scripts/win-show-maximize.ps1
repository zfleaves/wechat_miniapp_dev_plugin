param([switch]$TopMost, [switch]$ClearTopMost, [switch]$Force)
# win-show-maximize.ps1 — 找到「微信开发者工具」真正可见的那个窗口，置顶 + 最大化，并回读状态
# （MainWindowHandle 有时指向不是实际显示/可最大化的窗口，所以这里用 EnumWindows 枚举选面积最大的可见窗口）
# 幂等：已最大化（且要求置顶时已置顶）则输出 ALREADY 并直接返回，**不动窗口**（避免画面闪一下像重载）
# 输出：PRE / ALREADY / STAT <zoomed> <iconic> <left> <top> <w> <h> <hwnd>
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WShow {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int index);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
  public const int GWL_EXSTYLE = -20;
  public const int WS_EX_TOPMOST = 0x00000008;
  public static bool IsTopMost(IntPtr hWnd) { return (GetWindowLong(hWnd, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0; }
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

$script:pids = @(Get-Process | Where-Object { $_.ProcessName -like '*微信开发者工具*' } | Select-Object -ExpandProperty Id | ForEach-Object { [int]$_ })
$script:best = $null
$script:bestArea = 0

$cb = [WShow+EnumProc]{
  param($h, $l)
  $wpid = 0
  [WShow]::GetWindowThreadProcessId($h, [ref]$wpid) | Out-Null
  if (($script:pids -contains [int]$wpid) -and [WShow]::IsWindowVisible($h)) {
    $sb = New-Object System.Text.StringBuilder 256
    [WShow]::GetWindowText($h, $sb, 256) | Out-Null
    if ($sb.Length -gt 0) {
      $r = New-Object WShow+RECT
      [WShow]::GetWindowRect($h, [ref]$r) | Out-Null
      $area = ($r.Right - $r.Left) * ($r.Bottom - $r.Top)
      if ($area -gt $script:bestArea) { $script:bestArea = $area; $script:best = $h; $script:bestRect = $r }
    }
  }
  return $true
}
[WShow]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null

if ($ClearTopMost) {
  if ($script:best) { [WShow]::SetWindowPos([IntPtr]$script:best, [WShow]::HWND_NOTOPMOST, 0, 0, 0, 0, 0x0001 -bor 0x0002) | Out-Null }
  Write-Output 'TOPMOST-CLEARED'; exit 0
}
if (-not $script:best) { Write-Output 'NONE'; exit 0 }
$h0 = [IntPtr]$script:best
Write-Output ('PRE ' + [WShow]::IsZoomed($h0) + ' ' + [WShow]::IsIconic($h0))

# 幂等短路：已最大化且（未要求置顶 或 已置顶）→ 只把窗口提到前台（不重排/不重绘窗口几何），避免"重新加载"观感
$zoomed = [WShow]::IsZoomed($h0)
$iconic = [WShow]::IsIconic($h0)
$topmostOk = (-not $TopMost) -or [WShow]::IsTopMost($h0)
if ((-not $Force) -and $zoomed -and (-not $iconic) -and $topmostOk) {
  [WShow]::SetForegroundWindow($h0) | Out-Null      # 提到前台：模拟器窗口不在前台时不重绘，截屏会拿到旧帧
  Start-Sleep -Milliseconds 150
  $r0 = New-Object WShow+RECT
  [WShow]::GetWindowRect($h0, [ref]$r0) | Out-Null
  Write-Output ('ALREADY ' + $zoomed + ' ' + $iconic + ' ' + $r0.Left + ' ' + $r0.Top + ' ' + ($r0.Right - $r0.Left) + ' ' + ($r0.Bottom - $r0.Top) + ' ' + [int64]$h0)
  exit 0
}

$h = [IntPtr]$script:best
[WShow]::ShowWindow($h, 9) | Out-Null                 # SW_RESTORE
Start-Sleep -Milliseconds 350
[WShow]::ShowWindow($h, 3) | Out-Null                 # SW_MAXIMIZE
Start-Sleep -Milliseconds 350
[WShow]::ShowWindow($h, 3) | Out-Null                 # 再触发一次（从最小化恢复后首次常被忽略）
Start-Sleep -Milliseconds 250
[WShow]::SetForegroundWindow($h) | Out-Null
if ($TopMost) { [WShow]::SetWindowPos($h, [WShow]::HWND_TOPMOST, 0, 0, 0, 0, 0x0001 -bor 0x0002) | Out-Null }
Start-Sleep -Milliseconds 200

$r2 = New-Object WShow+RECT
[WShow]::GetWindowRect($h, [ref]$r2) | Out-Null
Write-Output ('STAT ' + [WShow]::IsZoomed($h) + ' ' + [WShow]::IsIconic($h) + ' ' + $r2.Left + ' ' + $r2.Top + ' ' + ($r2.Right - $r2.Left) + ' ' + ($r2.Bottom - $r2.Top) + ' ' + [int64]$h)
