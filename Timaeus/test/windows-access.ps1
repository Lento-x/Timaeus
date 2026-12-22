param([int]$OwnerId, [long]$Handle, [string]$Token, [string]$Query, [string]$Change, [string]$Next)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$element = [Windows.Automation.AutomationElement]
$root = $element::FromHandle([IntPtr]$Handle)
if (-not $root -or $root.Current.ProcessId -ne $OwnerId -or $root.Current.IsOffscreen) {
    throw 'Expected a visible smoke window belonging to the test process'
}

function Find-TimaeusControl($value, $property = $element::AutomationIdProperty) {
    $match = [Windows.Automation.PropertyCondition]::new($property, $value)
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        $node = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $match)
        if ($node -and -not $node.Current.IsOffscreen -and $node.Current.IsEnabled) { return $node }
        Start-Sleep -Milliseconds 75
    }
    throw "No visible control for $value"
}

function Set-TimaeusField($node, $value) {
    $node.SetFocus()
    $node.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($value)
}

# Require the unique test heading before activating any control.
$null = Find-TimaeusControl $Token $element::NameProperty
$open = Find-TimaeusControl 'btn-replace'
$open.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
$find = Find-TimaeusControl 'find-input'
Set-TimaeusField $find $Query
$null = Find-TimaeusControl '1 / 2' $element::NameProperty
$forward = Find-TimaeusControl $Next $element::NameProperty
$forward.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
$null = Find-TimaeusControl '2 / 2' $element::NameProperty
$status = Find-TimaeusControl 'find-status'
$description = $status.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
    ForEach-Object { $_.Current.Name } | Where-Object { $_ -like "*$Query*" }
$replace = Find-TimaeusControl 'replace-input'
Set-TimaeusField $replace $Change
$button = Find-TimaeusControl 'btn-replace-one'
$button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
$null = Find-TimaeusControl '1 / 1' $element::NameProperty
[PSCustomObject]@{
    query = $find.Current.Name
    next = $forward.Current.Name
    replace = $replace.Current.Name
    context = $description -join ' '
} | ConvertTo-Json -Compress
