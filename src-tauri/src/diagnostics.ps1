# Fixed read-only Windows counters, no operator-supplied command text.
$ErrorActionPreference = 'Stop'
$result = [ordered]@{ cpuPercent=$null; appCpuPercent=$null; gpuPercent=$null; appGpuPercent=$null; memoryTotalBytes=$null; memoryUsedBytes=$null; appMemoryBytes=$null; processCount=$null }
$root = [int]$env:RBRWX_DIAGNOSTIC_PID
$ids = @($root)
$logical = $null
try {
  $logical = [int](Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
  $cpu = Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"
  if ($null -ne $cpu.PercentProcessorTime) { $result.cpuPercent = [double]$cpu.PercentProcessorTime }
} catch {}
try {
  $os = Get-CimInstance Win32_OperatingSystem
  if ($os.TotalVisibleMemorySize -gt 0 -and $null -ne $os.FreePhysicalMemory) {
    $result.memoryTotalBytes = [double]$os.TotalVisibleMemorySize * 1024
    $result.memoryUsedBytes = ([double]$os.TotalVisibleMemorySize - [double]$os.FreePhysicalMemory) * 1024
  }
} catch {}
try {
  $procs = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
  do {
    $oldCount = $ids.Count
    $ids = @($ids + @($procs | Where-Object { [int]$_.ProcessId -ne $PID -and $ids -contains [int]$_.ParentProcessId } | ForEach-Object { [int]$_.ProcessId }) | Sort-Object -Unique)
  } while ($ids.Count -gt $oldCount)
  $result.processCount = $ids.Count
  $app = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains [int]$_.IDProcess })
  if ($app.Count -gt 0) {
    $mem = @($app | Where-Object { $null -ne $_.WorkingSetPrivate })
    if ($mem.Count -eq $app.Count) { $result.appMemoryBytes = [double]($mem | Measure-Object WorkingSetPrivate -Sum).Sum }
    if ($logical -gt 0 -and @($app | Where-Object { $null -ne $_.PercentProcessorTime }).Count -eq $app.Count) {
      $result.appCpuPercent = [math]::Min(100,[math]::Round([double]($app | Measure-Object PercentProcessorTime -Sum).Sum / $logical,1))
    }
  }
} catch {}
try {
  $engines = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.Name -match '^pid_\d+_' -and $null -ne $_.UtilizationPercentage })
  if ($engines.Count -gt 0) {
    function Peak-Engine($rows) {
      $groups = @($rows | Group-Object { $_.Name -replace '^pid_\d+_', '' })
      if ($groups.Count -eq 0) { return 0 }
      $peak = ($groups | ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum } | Measure-Object -Maximum).Maximum
      return [math]::Min(100,[math]::Round([double]$peak,1))
    }
    $result.gpuPercent = Peak-Engine $engines
    if ($null -ne $result.processCount) {
      $ours = @($engines | Where-Object { $_.Name -match '^pid_(\d+)_' -and $ids -contains [int]$Matches[1] })
      $result.appGpuPercent = Peak-Engine $ours
    }
  }
} catch {}
$result | ConvertTo-Json -Compress
