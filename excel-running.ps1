# Discover running Excel instances without opening the requested file.
function Initialize-AtlasExcelDiscovery {
    if ('AtlasExcelDiscovery' -as [type]) { return }
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Text.RegularExpressions;

public static class AtlasExcelDiscovery {
    private delegate bool EnumProc(IntPtr hwnd, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr state);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int length);
    [DllImport("oleacc.dll")] private static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out object value);
    [DllImport("ole32.dll")] private static extern int GetRunningObjectTable(int reserved, out IRunningObjectTable table);
    [DllImport("ole32.dll")] private static extern int CreateBindCtx(int reserved, out IBindCtx context);
    private static string ClassName(IntPtr hwnd) {
        StringBuilder name = new StringBuilder(256);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }
    private static void Release(object value) {
        if (value != null && Marshal.IsComObject(value)) {
            try { Marshal.ReleaseComObject(value); } catch {}
        }
    }
    public static object[] RunningObjects() {
        List<object> objects = new List<object>();
        // Excel exposes its native object model through the EXCEL7 window.
        // This also finds separate Excel processes that GetActiveObject misses.
        EnumWindows(delegate(IntPtr top, IntPtr unused) {
            if (ClassName(top) == "XLMAIN") {
                EnumChildWindows(top, delegate(IntPtr child, IntPtr ignored) {
                    if (ClassName(child) == "EXCEL7") {
                        try {
                            Guid dispatch = new Guid("00020400-0000-0000-C000-000000000046");
                            object value;
                            if (AccessibleObjectFromWindow(child, 0xFFFFFFF0, ref dispatch, out value) == 0 && value != null)
                                objects.Add(value);
                        } catch {}
                    }
                    return true;
                }, IntPtr.Zero);
            }
            return true;
        }, IntPtr.Zero);
        // ROT.GetObject retrieves an existing object only. It never opens a file.
        IRunningObjectTable rot = null; IEnumMoniker entries = null; IBindCtx context = null;
        try {
            if (GetRunningObjectTable(0, out rot) == 0 && CreateBindCtx(0, out context) == 0) {
                rot.EnumRunning(out entries);
                IMoniker[] item = new IMoniker[1];
                while (entries.Next(1, item, IntPtr.Zero) == 0) {
                    IMoniker moniker = item[0]; item[0] = null;
                    try {
                        string name; moniker.GetDisplayName(context, null, out name);
                        if (Regex.IsMatch(name ?? "", @"\.xls(x|m|b)?$", RegexOptions.IgnoreCase)) {
                            object value; rot.GetObject(moniker, out value);
                            if (value != null) objects.Add(value);
                        }
                    } catch {} finally { Release(moniker); }
                }
            }
        } catch {} finally { Release(entries); Release(context); Release(rot); }
        return objects.ToArray();
    }
}
'@
}
function Get-AtlasRunningExcelObjects {
    $objects = @()
    try {
        Initialize-AtlasExcelDiscovery
        $objects += @([AtlasExcelDiscovery]::RunningObjects())
    } catch {}
    try { $objects += [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') } catch {}
    return $objects
}

function Get-WorkbookPathVariants($path) {
    $fullPath = [IO.Path]::GetFullPath([string]$path).TrimEnd('\')
    $variants = @($fullPath)
    # Excel can report a mapped drive path or its UNC equivalent. Expand both
    # forms so the selected workbook is still found when the same share is
    # mounted under a different drive letter on this computer.
    try {
        $network = New-Object -ComObject WScript.Network
        $drives = $network.EnumNetworkDrives()
        for ($index = 0; $index -lt $drives.Count; $index += 2) {
            $driveRoot = ([string]$drives.Item($index)).TrimEnd('\')
            $remoteRoot = ([string]$drives.Item($index + 1)).TrimEnd('\')
            if (!$driveRoot -or !$remoteRoot) { continue }
            if ($fullPath.StartsWith($driveRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
                $relative = $fullPath.Substring($driveRoot.Length).TrimStart('\')
                $variants += ($remoteRoot + '\' + $relative).TrimEnd('\')
            }
            if ($fullPath.StartsWith($remoteRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
                $relative = $fullPath.Substring($remoteRoot.Length).TrimStart('\')
                $variants += ($driveRoot + '\' + $relative).TrimEnd('\')
            }
        }
    } catch {}
    return @($variants | Select-Object -Unique)
}
function Find-OpenWorkbook($file, $runningObjects = $null) {
    $targetPaths = @(Get-WorkbookPathVariants $file)
    if ($null -eq $runningObjects) { $runningObjects = @(Get-AtlasRunningExcelObjects) }
    foreach ($running in @($runningObjects)) {
        try {
            # Native window, workbook ROT entry, or Excel.Application.
            $application = $running
            try { $application = $running.Application } catch {}
            $books = $application.Workbooks
            for ($index = 1; $index -le $books.Count; $index++) {
                $candidate = $books.Item($index)
                try {
                    $candidatePaths = @(Get-WorkbookPathVariants ([string]$candidate.FullName))
                    foreach ($candidatePath in $candidatePaths) {
                        foreach ($targetPath in $targetPaths) {
                            if ([string]::Equals($candidatePath, $targetPath, [StringComparison]::OrdinalIgnoreCase)) {
                                return @{Application=$application;Workbook=$candidate}
                            }
                        }
                    }
                } catch {}
            }
        } catch {}
    }
    return $null
}
