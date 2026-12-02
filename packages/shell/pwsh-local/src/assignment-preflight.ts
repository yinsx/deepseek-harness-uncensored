/**
 * Check assignment targets and return the validated PowerShell source.
 * The check runs in a child scope and fits on one physical terminal input line.
 */
export const PWSH_ASSIGNMENT_PREFLIGHT = `& {
  param([string]$dshSource);
  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { $dshSource; return };
  $dshErrors = $null;
  $dshTree = [System.Management.Automation.Language.Parser]::ParseInput($dshSource, [ref]$null, [ref]$dshErrors);
  if ($dshErrors.Count -ne 0) { throw [System.Management.Automation.ParseException]::new($dshErrors) };
  $dshProtected = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase);
  $dshReadOnly = [System.Management.Automation.ScopedItemOptions]::ReadOnly -bor [System.Management.Automation.ScopedItemOptions]::Constant;
  foreach ($dshName in 'Error','ExecutionContext','false','HOME','Host','IsCoreCLR','IsLinux','IsMacOS','IsWindows','PID','PSCulture','PSEdition','PSHOME','PSUICulture','PSVersionTable','ShellId','true') {
    $dshVariable = $ExecutionContext.SessionState.PSVariable.Get($dshName);
    if ($null -ne $dshVariable -and ($dshVariable.Options -band $dshReadOnly)) { $null = $dshProtected.Add($dshName) }
  };
  $dshAssignments = $dshTree.FindAll({ param($dshNode) $dshNode -is [System.Management.Automation.Language.AssignmentStatementAst] }, $true);
  foreach ($dshAssignment in $dshAssignments) {
    $dshTargets = [System.Collections.Generic.Stack[System.Management.Automation.Language.ExpressionAst]]::new();
    $dshTargets.Push($dshAssignment.Left);
    while ($dshTargets.Count -gt 0) {
      $dshTarget = $dshTargets.Pop();
      if ($dshTarget -is [System.Management.Automation.Language.VariableExpressionAst] -and $dshTarget.VariablePath.IsVariable) {
        $dshName = $dshTarget.VariablePath.UserPath -replace '^(?:(?:global|script|local|private|variable):)+', '';
        if ($dshProtected.Contains($dshName)) { throw ('Cannot assign to read-only PowerShell variable {0}. Use a different variable name.' -f $dshTarget.Extent.Text) }
      } elseif ($dshTarget -is [System.Management.Automation.Language.AttributedExpressionAst]) {
        $dshTargets.Push($dshTarget.Child)
      } elseif ($dshTarget -is [System.Management.Automation.Language.ArrayLiteralAst]) {
        foreach ($dshElement in $dshTarget.Elements) { $dshTargets.Push($dshElement) }
      }
    }
  };
  $dshSource
}`.replace(/\s*\n\s*/gu, ' ')
