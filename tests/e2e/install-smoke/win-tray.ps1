# #200: find this app's icon in the Windows notification area with UI Automation and click it
# with the real mouse (SetCursorPos + mouse_event), the way a person would. New icons usually
# start in the hidden-icons flyout, so that is opened when the icon is not on the taskbar.
# Prints one JSON line: {"where": "taskbar" | "overflow", "name", "x", "y"}.
param([Parameter(Mandatory = $true)][string]$Name)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class RealMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  public static void LeftClick(int x, int y) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(150);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(80);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
  }
}
'@
[RealMouse]::SetProcessDPIAware() | Out-Null
$A = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$all = [System.Windows.Automation.Condition]::TrueCondition

function Find-Icon($root) {
  if (-not $root) { return $null }
  foreach ($e in $root.FindAll($scope::Descendants, $all)) {
    $c = $e.Current
    # the flyout's names can start with an invisible mark (e.g. U+200E), so match anywhere
    if ($c.ClassName -like 'SystemTray.*' -and $c.Name -like "*$Name*") { return $e }
  }
  return $null
}
function Top-Window($class) {
  $cond = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, $class)
  return $A::RootElement.FindFirst($scope::Children, $cond)
}
function Click-Center($e) {
  $r = $e.Current.BoundingRectangle
  $x = [int]($r.X + $r.Width / 2); $y = [int]($r.Y + $r.Height / 2)
  [RealMouse]::LeftClick($x, $y)
  return @($x, $y)
}

$taskbar = Top-Window 'Shell_TrayWnd'
if (-not $taskbar) { throw 'no taskbar (Shell_TrayWnd) on this desktop' }
$where = 'taskbar'
$icon = $null
for ($i = 0; $i -lt 20 -and -not $icon; $i++) {
  $icon = Find-Icon $taskbar
  if (-not $icon) { Start-Sleep -Milliseconds 500 }
}
if (-not $icon) {
  $where = 'overflow'
  $chevron = $null
  foreach ($e in $taskbar.FindAll($scope::Descendants, $all)) {
    if ($e.Current.ClassName -like 'SystemTray.*' -and $e.Current.Name -eq 'Show Hidden Icons') { $chevron = $e; break }
  }
  if (-not $chevron) { throw "icon '$Name' not on the taskbar and no 'Show Hidden Icons' button" }
  Click-Center $chevron | Out-Null
  for ($i = 0; $i -lt 20 -and -not $icon; $i++) {
    Start-Sleep -Milliseconds 500
    $icon = Find-Icon (Top-Window 'TopLevelWindowForOverflowXamlIsland')
  }
  if (-not $icon) {
    $names = @()
    foreach ($w in @($taskbar, (Top-Window 'TopLevelWindowForOverflowXamlIsland'))) {
      if ($w) { foreach ($e in $w.FindAll($scope::Descendants, $all)) { if ($e.Current.ClassName -like 'SystemTray.*') { $names += $e.Current.Name } } }
    }
    throw "icon '$Name' not found; notification area has: $($names -join ' | ')"
  }
}
$name = $icon.Current.Name
$xy = Click-Center $icon
@{ where = $where; name = $name; x = $xy[0]; y = $xy[1] } | ConvertTo-Json -Compress
