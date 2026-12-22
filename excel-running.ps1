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
