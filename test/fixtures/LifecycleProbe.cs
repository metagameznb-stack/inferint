// Disposable application used by the native supervisor qualification. It records
// starts and heartbeats; it cannot execute tools, load models or access the web.
using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Web.Script.Serialization;

class LifecycleProbe {
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static void Save(string file, object value) {
        string temp = file + ".probe.tmp";
        File.WriteAllText(temp, Json.Serialize(value));
        if (File.Exists(file)) File.Replace(temp, file, null); else File.Move(temp, file);
    }
    static void Main() {
        string root = Environment.GetEnvironmentVariable("INFERINT_DATA_DIR");
        int count = File.Exists(Path.Combine(root, "starts.txt")) ? Int32.Parse(File.ReadAllText(Path.Combine(root, "starts.txt"))) + 1 : 1;
        File.WriteAllText(Path.Combine(root, "starts.txt"), count.ToString());
        using (var process = Process.GetCurrentProcess()) {
            long started = (long)(process.StartTime.ToUniversalTime() - new DateTime(1970, 1, 1)).TotalSeconds;
            Save(Path.Combine(root, "probe.json"), new { pid = process.Id, count, started, executable = process.MainModule.FileName });
            while (true) {
                long at = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
                Save(Path.Combine(root, "lifecycle", "heartbeat.json"), new { pid = process.Id, processStarted = started, dataRoot = root, at });
                Thread.Sleep(500);
            }
        }
    }
}
