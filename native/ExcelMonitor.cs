// Local Excel event monitor. Runs in its own STA process and never changes workbooks.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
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
    [DispId(0x616)] void SheetSelectionChange([MarshalAs(UnmanagedType.IDispatch)] object sheet, [MarshalAs(UnmanagedType.IDispatch)] object target);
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
    public void SheetSelectionChange(object sheet, object target) { signal("selection-change"); }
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
    private uint excelPid;
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    private sealed class Headers {
        public readonly List<int[]> Yield = new List<int[]>();
        public int InvestmentRow;
        public readonly List<int> Ends = new List<int>();
    }
    private readonly Dictionary<string, Headers> headers = new Dictionary<string, Headers>();
    private static string Normal(string value) {
        string text = (value ?? "").Normalize(NormalizationForm.FormD);
        return Regex.Replace(Regex.Replace(text, @"[\u0300-\u036f]", "").ToLowerInvariant(), @"[^a-z0-9]+", " ").Trim();
    }
    private Headers ReadHeaders(object sheet, string key) {
        Headers result;
        if (headers.TryGetValue(key, out result)) return result;
        result = new Headers();
        object range = null;
        try {
            range = ((dynamic)sheet).Range["A1:AD160"];
            object[,] values = (object[,])((dynamic)range).Value2;
            for (int row = values.GetLowerBound(0); row <= values.GetUpperBound(0); row++) {
                for (int col = values.GetLowerBound(1); col <= values.GetUpperBound(1); col++) {
                    string raw = values[row, col] as string;
                    if (String.IsNullOrEmpty(raw)) continue;
                    string text = Normal(raw);
                    if (text == "rendimento acumulado do dia") result.Yield.Add(new int[] { row, col });
                    if (text == "conta investimento" || text == "conta aplicacao") result.InvestmentRow = row;
                    if (text.StartsWith("saldo final conta ")) result.Ends.Add(row);
                }
            }
            if (headers.Count >= 128) headers.Clear();
            headers[key] = result;
        } catch { } finally { Release(range); }
        return result;
    }
    private void Interaction(dynamic app, object sheet, string full, string name) {
        if (!Regex.IsMatch(name ?? "", @"\d[\d.]*\s*[-–]\s*[0-9X]", RegexOptions.IgnoreCase)) return;
        object cell = null, selection = null, window = null;
        try {
            Headers layout = ReadHeaders(sheet, full + "\n" + name);
            uint foregroundPid;
            GetWindowThreadProcessId(GetForegroundWindow(), out foregroundPid);
            bool foreground = excelPid != 0 && foregroundPid == excelPid;
            int row = 0, column = 0, scrollRow = 0;
            selection = app.Selection;
            if (selection != null && Convert.ToDouble(((dynamic)selection).CountLarge) == 1) {
                cell = app.ActiveCell;
                if (cell != null) { row = (int)((dynamic)cell).Row; column = (int)((dynamic)cell).Column; }
            }
            window = app.ActiveWindow;
            if (window != null) scrollRow = (int)((dynamic)window).ScrollRow;
            bool visible = false;
            object visibleRange = null, visibleRows = null;
            try {
                if (window != null) {
                    visibleRange = ((dynamic)window).VisibleRange;
                    visibleRows = ((dynamic)visibleRange).Rows;
                    int count = (int)((dynamic)visibleRows).Count;
                    visible = row >= scrollRow && row < scrollRow + count;
                }
            } finally { Release(visibleRows); Release(visibleRange); }
            bool target = false;
            foreach (int[] header in layout.Yield) {
                if (column != header[1] || row <= header[0]) continue;
                bool ended = layout.Ends.Any(end => end > header[0] && end <= row);
                bool next = layout.Yield.Any(h => h[1] == column && h[0] > header[0] && h[0] <= row);
                if (visible && !ended && !next) target = true;
            }
            Send(new { kind = "interaction", workbook = full, sheet = name, row = row, column = column,
                scrollRow = scrollRow, investmentRow = layout.InvestmentRow, target = target,
                foreground = foreground, at = Now() });
        } catch { /* Excel may be busy; stale heartbeats must never trigger a copy. */ }
        finally { Release(window); Release(cell); Release(selection); }
    }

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
        try { GetWindowThreadProcessId(new IntPtr(Convert.ToInt64(((dynamic)excel).Hwnd)), out excelPid); } catch { excelPid = 0; }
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
        reserve.Interval = 350;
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
                Interaction(app, sheet, full, name);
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
