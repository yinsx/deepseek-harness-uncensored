const removeItemNames = ['Remove-Item', 'del', 'erase', 'rd', 'ri', 'rm', 'rmdir'] as const
const commandNames = [...removeItemNames, 'Microsoft.PowerShell.Management\\Remove-Item']
  .map(name => `'${name}'`).join(',')

/** Cheap selection of scripts that may need the full recursive-removal check. */
export const PWSH_RECURSIVE_REMOVE_CANDIDATE = new RegExp(`\\b(?:${removeItemNames.join('|')})\\b|` + '`', 'iu')

/** Check statically identifiable targets of recursive Remove-Item calls. */
export const PWSH_RECURSIVE_REMOVE_CHECK = String.raw`
  $dshWindowsPaths = [Environment]::OSVersion.Platform -eq 'Win32NT';
  $dshSeparator = [IO.Path]::DirectorySeparatorChar;
  $dshPathComparison = if ($dshWindowsPaths) { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal };
  function Get-DshPreflightAbsolutePath {
    param([string]$dshPath);
    $dshPath = $dshPath -replace '^(?:Microsoft\.PowerShell\.Core\\)?FileSystem::', '';
    if ($dshWindowsPaths) {
      $dshPath = $dshPath -replace '^\\\\\?\\UNC\\', '\\';
      $dshPath = $dshPath -replace '^\\\\\?\\(?=[a-z]:)', '';
      if ($dshPath -notmatch '^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)') { return }
    } elseif (-not $dshPath.StartsWith('/')) { return };
    if ($dshPath.IndexOfAny([char[]]'*?') -ge 0) { return };
    try {
      $dshFullPath = [IO.Path]::GetFullPath($dshPath);
      $dshTrimmed = $dshFullPath.TrimEnd($dshSeparator, [IO.Path]::AltDirectorySeparatorChar);
      if ($dshTrimmed) { $dshTrimmed } else { $dshFullPath }
    }
    catch [ArgumentException] { return }
    catch [NotSupportedException] { return }
    catch [IO.PathTooLongException] { return }
  };
  function Get-DshPreflightRootVariable {
    param([string]$dshPath);
    if ($dshPath -match '^(?:(?:global|script|local|private|variable):)*home$') { return $HOME };
    if ($dshPath -match '^env:(USERPROFILE|APPDATA|LOCALAPPDATA|SystemRoot|WINDIR|ProgramData|ProgramFiles|ProgramFiles\(x86\)|DSH_HOME|DSH_UNCENSORED_HOME)$') {
      [Environment]::GetEnvironmentVariable($Matches[1])
    }
  };
  function Get-DshPreflightTarget {
    param($dshExpression);
    if ($dshExpression -is [System.Management.Automation.Language.ArrayLiteralAst]) {
      foreach ($dshItem in $dshExpression.Elements) { Get-DshPreflightTarget $dshItem };
      return
    };
    if ($dshExpression -is [System.Management.Automation.Language.StringConstantExpressionAst]) {
      Get-DshPreflightAbsolutePath $dshExpression.Value;
      return
    };
    if ($dshExpression -is [System.Management.Automation.Language.VariableExpressionAst]) {
      Get-DshPreflightAbsolutePath (Get-DshPreflightRootVariable $dshExpression.VariablePath.UserPath);
      return
    };
    if ($dshExpression -is [System.Management.Automation.Language.ExpandableStringExpressionAst]) {
      $dshValue = $dshExpression.Value;
      foreach ($dshNested in $dshExpression.NestedExpressions) {
        if ($dshNested -isnot [System.Management.Automation.Language.VariableExpressionAst]) { return };
        $dshRoot = Get-DshPreflightRootVariable $dshNested.VariablePath.UserPath;
        if (-not $dshRoot) { return };
        $dshValue = $dshValue.Replace($dshNested.Extent.Text, $dshRoot)
      };
      Get-DshPreflightAbsolutePath $dshValue
    }
  };
  $dshRoots = @($HOME, $env:USERPROFILE, $env:APPDATA, $env:LOCALAPPDATA, $env:SystemRoot, $env:WINDIR, $env:ProgramData, $env:ProgramFiles, [Environment]::GetEnvironmentVariable('ProgramFiles(x86)'), [Environment]::SystemDirectory, $env:DSH_HOME, $env:DSH_UNCENSORED_HOME);
  if ($HOME) { $dshRoots += [IO.Path]::Combine($HOME, '.dsh-uncensored') };
  $dshRoots = @(foreach ($dshRoot in $dshRoots) { if ($dshRoot) { Get-DshPreflightAbsolutePath $dshRoot } });
  $dshDeletes = $dshTree.FindAll({
    param($dshNode);
    $dshNode -is [System.Management.Automation.Language.CommandAst] -and $dshNode.GetCommandName() -in ${commandNames}
  }, $true);
  foreach ($dshDelete in $dshDeletes) {
    $dshElements = $dshDelete.CommandElements;
    $dshRecurse = $false;
    $dshPreview = $false;
    $dshPathArgs = @();
    $dshPositional = $null;
    for ($dshIndex = 1; $dshIndex -lt $dshElements.Count; $dshIndex++) {
      $dshElement = $dshElements[$dshIndex];
      if ($dshElement -isnot [System.Management.Automation.Language.CommandParameterAst]) {
        if ($null -eq $dshPositional) { $dshPositional = $dshElement };
        continue
      };
      $dshParameter = $dshElement.ParameterName;
      if ('Recurse'.StartsWith($dshParameter, [StringComparison]::OrdinalIgnoreCase)) {
        $dshRecurse = $null -eq $dshElement.Argument -or $dshElement.Argument.Extent.Text -ne '$false';
        continue
      };
      if ('WhatIf'.StartsWith($dshParameter, [StringComparison]::OrdinalIgnoreCase)) {
        $dshPreview = $null -eq $dshElement.Argument -or $dshElement.Argument.Extent.Text -eq '$true';
        continue
      };
      if ($dshParameter -in 'Force','Confirm','Verbose','Debug') { continue };
      $dshArgument = $dshElement.Argument;
      if ($null -eq $dshArgument -and $dshIndex + 1 -lt $dshElements.Count -and $dshElements[$dshIndex + 1] -isnot [System.Management.Automation.Language.CommandParameterAst]) {
        $dshIndex++;
        $dshArgument = $dshElements[$dshIndex]
      };
      if ($null -ne $dshArgument -and ($dshParameter -in 'PSPath','LP' -or 'Path'.StartsWith($dshParameter, [StringComparison]::OrdinalIgnoreCase) -or 'LiteralPath'.StartsWith($dshParameter, [StringComparison]::OrdinalIgnoreCase))) { $dshPathArgs += $dshArgument }
    };
    if (-not $dshRecurse -or $dshPreview) { continue };
    if ($dshPathArgs.Count -eq 0 -and $null -ne $dshPositional) { $dshPathArgs += $dshPositional };
    foreach ($dshArgument in $dshPathArgs) {
      foreach ($dshTarget in (Get-DshPreflightTarget $dshArgument)) {
        $dshDrive = Get-DshPreflightAbsolutePath ([IO.Path]::GetPathRoot($dshTarget + $dshSeparator));
        $dshCoversRoot = $dshTarget.Equals($dshDrive, $dshPathComparison);
        foreach ($dshRoot in $dshRoots) {
          if ($dshRoot.Equals($dshTarget, $dshPathComparison) -or $dshRoot.StartsWith($dshTarget + $dshSeparator, $dshPathComparison)) { $dshCoversRoot = $true; break }
        };
        if ($dshCoversRoot) { throw ('Recursive removal targets a protected directory ({0}). Choose a narrower path.' -f $dshArgument.Extent.Text) }
      }
    }
  }
`
