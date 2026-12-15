// Local Excel event monitor. Runs in its own STA process and never changes workbooks.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[ComVisible(true)]
[Guid("00024413-0000-0000-C000-000000000046")]
[InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
public interface IExcelEvents {
    [DispId(0x61f)] void WorkbookOpen([MarshalAs(UnmanagedType.IDispatch)] object book);
    [DispId(0x620)] void WorkbookActivate([MarshalAs(UnmanagedType.IDispatch)] object book);
    [DispId(0x619)] void SheetActivate([MarshalAs(UnmanagedType.IDispatch)] object sheet);
    [DispId(0x622)] void WorkbookBeforeClose([MarshalAs(UnmanagedType.IDispatch)] object book,
        [In, Out, MarshalAs(UnmanagedType.VariantBool)] ref bool cancel);
}

[ComVisible(true)]
[ClassInterface(ClassInterfaceType.None)]
public sealed class ExcelEvents : IExcelEvents {
    private readonly Action<string> signal;
    public ExcelEvents(Action<string> signal) { this.signal = signal; }
    public void WorkbookOpen(object book) { signal("workbook-open"); }
    public void WorkbookActivate(object book) { signal("workbook-activate"); }
    public void SheetActivate(object sheet) { signal("sheet-activate"); }
    // Excel can still cancel closing in its save dialog. Confirm using Workbooks later.
    public void WorkbookBeforeClose(object book, ref bool cancel) { signal("before-close"); }
}

internal sealed class Monitor : ApplicationContext {
    private object excel;
    private IConnectionPoint connection;
    private int cookie;
    private ExcelEvents sink;
    private readonly System.Windows.Forms.Timer reserve = new System.Windows.Forms.Timer();
    private readonly System.Windows.Forms.Timer wake = new System.Windows.Forms.Timer();
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private string lastState = "", lastBooks = "";
    private string source = "reserve";
    private int failures, absent;
    private bool connected;

    private static long Now() {
        return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
    }
    private void Send(object value) {
        try { Console.WriteLine(json.Serialize(value)); Console.Out.Flush(); } catch { }
    }
    private static void Release(object value) {
        if (value != null && Marshal.IsComObject(value)) {
            try { Marshal.ReleaseComObject(value); } catch { }
        }
    }
    public Monitor() {
        reserve.Interval = 300;
        reserve.Tick += delegate { source = "reserve"; Tick(); };
        wake.Interval = 50;
        wake.Tick += delegate { wake.Stop(); Tick(); };
        reserve.Start();
        wake.Start();
    }
    private void Signal(string name) {
        Send(new { kind = "signal", eventName = name, at = Now() });
        source = name;
        wake.Stop();
        wake.Start();
    }
    private void Attach() {
        excel = Marshal.GetActiveObject("Excel.Application");
        try {
            Guid iid = new Guid("00024413-0000-0000-C000-000000000046");
            ((IConnectionPointContainer)excel).FindConnectionPoint(ref iid, out connection);
            sink = new ExcelEvents(Signal);
            connection.Advise(sink, out cookie);
            Send(new { kind = "monitor", mode = "events", at = Now() });
        } catch {
            // Some Excel configurations do not expose events. Polling remains available.
            DetachEvents();
            Send(new { kind = "monitor", mode = "reserve", at = Now() });
        }
        connected = true;
        reserve.Interval = 1000;
        absent = 0;
    }
    private void DetachEvents() {
        if (connection != null && cookie != 0) {
            try { connection.Unadvise(cookie); } catch { }
        }
        cookie = 0;
        Release(connection);
        connection = null;
        sink = null;
    }
    private void Detach() {
        DetachEvents();
        Release(excel);
        excel = null;
        connected = false;
        reserve.Interval = 300;
    }
    private void State(string status, string book, string sheet) {
        string signature = status + "\n" + book + "\n" + sheet;
        if (signature == lastState) return;
        lastState = signature;
        Send(new { kind = "state", status = status, workbook = book, sheet = sheet, source = source, at = Now() });
    }
    private void Books(List<string> books) {
        books.Sort(StringComparer.OrdinalIgnoreCase);
        string signature = String.Join("\n", books.ToArray());
        if (signature == lastBooks) return;
        lastBooks = signature;
        Send(new { kind = "books", workbooks = books.ToArray(), at = Now() });
    }
    private void Tick() {
        object books = null, book = null, sheet = null;
        try {
            if (excel == null) Attach();
            dynamic app = excel;
            books = app.Workbooks;
            dynamic collection = books;
            int count = (int)collection.Count;
            List<string> paths = new List<string>();
            for (int i = 1; i <= count; i++) {
                object item = null;
                try {
                    item = collection.Item(i);
                    string full = (string)((dynamic)item).FullName;
                    if (!String.IsNullOrEmpty(full)) paths.Add(full);
                } finally { Release(item); }
            }
            // Publish only complete snapshots. A rejected COM call must never close a viewer.
            book = app.ActiveWorkbook;
            if (book == null) {
                Books(paths);
                State("no-workbook", "", "");
            } else {
                sheet = app.ActiveSheet;
                if (sheet == null) return;
                string full = (string)((dynamic)book).FullName;
                string name = (string)((dynamic)sheet).Name;
                Books(paths);
                State("active", full, name);
            }
            failures = 0;
        } catch {
            failures++;
            if (failures >= 4 && connected) Detach();
            if (!Process.GetProcessesByName("EXCEL").Any()) {
                absent++;
                if (absent >= 2) {
                    Detach();
                    Books(new List<string>());
                    State("no-excel", "", "");
                    failures = 0;
                }
            } else { absent = 0; }
        } finally {
            Release(sheet); Release(book); Release(books);
            source = "reserve";
        }
    }
    protected override void Dispose(bool disposing) {
        if (disposing) { reserve.Dispose(); wake.Dispose(); Detach(); }
        base.Dispose(disposing);
    }
}

internal static class Program {
    [STAThread]
    private static void Main() {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        // Stop when the parent closes its input, including an unexpected app exit.
        Thread parent = new Thread(delegate() { try { Console.ReadLine(); } catch { } Environment.Exit(0); });
        parent.IsBackground = true;
        parent.Start();
        Application.Run(new Monitor());
    }
}
