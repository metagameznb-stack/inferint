// Inferint user-session supervisor. This executable has no model dependency,
// window, administrator requirement, command shell or tool replay capability.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Collections;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Threading;
using System.Web.Script.Serialization;

static class LifecycleSupervisor {
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
    static string Root;
    static string Config;

    // 1. Small JSON helpers. Writes replace atomically; damaged policy stops launch.
    static Dictionary<string, object> Read(string file) {
        var info = new FileInfo(file);
        if (!info.Exists) return null;
        if (info.Length > 1024 * 1024 || (info.Attributes & FileAttributes.ReparsePoint) != 0) throw new Exception("Unsafe supervisor file");
        // Permit atomic replacement while reading one consistent open file.
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (var reader = new StreamReader(stream)) return Json.Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
    }
    static object Value(Dictionary<string, object> d, string key) { return d != null && d.ContainsKey(key) ? d[key] : null; }
    static string Text(Dictionary<string, object> d, string key) { return Convert.ToString(Value(d, key)); }
    static bool Yes(Dictionary<string, object> d, string key) { return Value(d, key) is bool && (bool)d[key]; }
    static long Number(Dictionary<string, object> d, string key) { return Value(d, key) == null ? 0 : Convert.ToInt64(d[key]); }
    static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; }
    static void Write(string name, object value) {
        string file = Path.Combine(Root, name), temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                byte[] bytes = Encoding.UTF8.GetBytes(Json.Serialize(value));
                stream.Write(bytes, 0, bytes.Length); stream.Flush(true);
            }
            if (File.Exists(file)) File.Replace(temp, file, null); else File.Move(temp, file);
        } finally { if (File.Exists(temp)) File.Delete(temp); }
    }
    static void Status(string state, string message, int launches) {
        Write("status.json", new { state, message, launches, supervisorPid = Process.GetCurrentProcess().Id, at = Now() });
    }

    // 2. Bind an observed heartbeat to the actual process and creation time.
    // The supervisor never terminates or adopts this process tree.
    static Process Observe(Dictionary<string, object> policy, out bool fresh) {
        fresh = false;
        var heartbeat = Read(Path.Combine(Root, "heartbeat.json"));
        if (heartbeat == null || Text(heartbeat, "dataRoot") != Text(policy, "dataRoot")) return null;
        try {
            var process = Process.GetProcessById((int)Number(heartbeat, "pid"));
            if (process.HasExited || !String.Equals(process.MainModule.FileName, Text(policy, "command"), StringComparison.OrdinalIgnoreCase)) { process.Dispose(); return null; }
            long started = (long)(process.StartTime.ToUniversalTime() - new DateTime(1970, 1, 1)).TotalSeconds;
            if (Math.Abs(started - Number(heartbeat, "processStarted")) > 3) { process.Dispose(); return null; }
            fresh = Now() - Number(heartbeat, "at") < 30000;
            return process;
        } catch (ArgumentException) { return null; }
          catch (InvalidOperationException) { return null; }
          catch (System.ComponentModel.Win32Exception) { throw new Exception("Application process identity is unavailable; inspect before restarting"); }
    }

    // 3. Approval pins are checked immediately before launch, never inferred from
    // a file name. Updated application bytes require a new setup review.
    static string Hash(string file) {
        using (var stream = File.OpenRead(file)) using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    static void Verify(Dictionary<string, object> policy) {
        foreach (string key in new [] { "command", "archive", "supervisor" }) {
            string hashKey = key == "command" ? "executableHash" : key + "Hash";
            string file = Text(policy, key);
            if (!Path.IsPathRooted(file) || !File.Exists(file) || Hash(file) != Text(policy, hashKey)) throw new Exception("Approved application changed; review automatic startup setup again");
        }
    }
    static string Quote(string value) {
        var output = new StringBuilder("\""); int slashes = 0;
        foreach (char c in value) {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') output.Append('\\', slashes * 2 + 1); else output.Append('\\', slashes);
            output.Append(c); slashes = 0;
        }
        output.Append('\\', slashes * 2); return output.Append('"').ToString();
    }
    static Process Launch(Dictionary<string, object> policy) {
        Verify(policy);
        // Leave at least 512 MiB free before starting the desktop host. Model
        // resource admission is checked separately by Inferint before runner start.
        var memory = new Microsoft.VisualBasic.Devices.ComputerInfo();
        if (memory.AvailablePhysicalMemory < 512UL * 1024 * 1024) throw new Exception("Less than 512 MiB of available RAM; free memory and resume supervision");
        var args = (IEnumerable)Value(policy, "args");
        var parts = new List<string>(); foreach (object arg in args) parts.Add(Quote(Convert.ToString(arg)));
        var start = new ProcessStartInfo(Text(policy, "command"), String.Join(" ", parts)) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(Text(policy, "command")) };
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        start.EnvironmentVariables["INFERINT_DATA_DIR"] = Text(policy, "dataRoot");
        start.EnvironmentVariables["INFERINT_SUPERVISED"] = "1";
        return Process.Start(start);
    }

    // 4. One independent monitor per data profile. The lock is released by the OS
    // on a crash. No model, saved tool or account credential is read here.
    [STAThread]
    static int Main(string[] args) {
        if (args.Length != 2 || args[0] != "--config" || !Path.IsPathRooted(args[1])) return 2;
        Config = Path.GetFullPath(args[1]); Root = Path.GetDirectoryName(Config);
        if (Path.GetFileName(Config) != "config.json") return 2;
        try {
            for (var dir = new DirectoryInfo(Root); dir != null; dir = dir.Parent)
                if ((dir.Attributes & FileAttributes.ReparsePoint) != 0) throw new Exception("Supervisor directories cannot be linked");
            using (var lease = new FileStream(Path.Combine(Root, "monitor.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) return Run();
        } catch (IOException) { return 0; } // Another monitor already owns the lock.
          catch { return 1; }
    }

    // 5. Recovery is bounded: initial start plus two retries, then model-free
    // review. A healthy ten-minute run replenishes the crash retry allowance.
    static int Run() {
        Process launched = null; long healthySince = 0, nextLaunch = 0;
        var saved = Read(Path.Combine(Root, "monitor-state.json"));
        int launches = saved == null ? 0 : (int)Number(saved, "launches");
        string resume = Text(saved, "resumeToken");
        string sessionEnding = Text(saved, "sessionEndingToken");
        while (true) {
            try {
                var policy = Read(Config);
                if (policy == null || Text(policy, "schema") != "inferint.lifecycle/1" || !String.Equals(Path.Combine(Text(policy, "dataRoot"), "lifecycle"), Root, StringComparison.OrdinalIgnoreCase)) throw new Exception("Startup policy identity mismatch");
                if (!Yes(policy, "enabled")) { Status("disabled", "Automatic restart is disabled", launches); return 0; }
                if (sessionEnding != Text(policy, "sessionEndingToken")) {
                    sessionEnding = Text(policy, "sessionEndingToken"); launches = 0;
                    nextLaunch = Number(policy, "sessionEndingAt") + 30000;
                    Write("monitor-state.json", new { launches, resumeToken = resume, sessionEndingToken = sessionEnding });
                }
                if (resume != Text(policy, "resumeToken")) { resume = Text(policy, "resumeToken"); launches = 0; nextLaunch = 0; }
                if (Yes(policy, "paused")) { Status("paused", "Paused until you choose Resume automatic restart", launches); Thread.Sleep(2000); continue; }
                if (Now() < Number(policy, "sessionEndingAt") + 30000) { Status("session_ending", "Windows session is ending; automatic relaunch is held", launches); Thread.Sleep(2000); continue; }
                bool fresh;
                using (var observed = Observe(policy, out fresh)) {
                    bool childAlive = launched != null && !launched.HasExited;
                    if (observed != null || childAlive) {
                        launches = Math.Max(1, launches);
                        if (fresh) { if (healthySince == 0) healthySince = Now(); if (Now() - healthySince >= 600000) launches = 1; }
                        else healthySince = 0;
                        Status(fresh ? "running" : "waiting", fresh ? "Inferint is running" : "Process exists; waiting for a fresh heartbeat. It will not be killed or duplicated.", launches);
                    } else {
                        healthySince = 0;
                        if (launches >= 3) Status("needs_review", "Initial start and two retries failed. Open Inferint manually, inspect recovery, then choose Resume automatic restart.", launches);
                        else if (Now() >= nextLaunch) {
                            if (launched != null) { launched.Dispose(); launched = null; }
                            launches++;
                            Write("monitor-state.json", new { launches, resumeToken = resume, sessionEndingToken = sessionEnding });
                            launched = Launch(policy);
                            nextLaunch = Now() + (launches == 1 ? 5000 : launches == 2 ? 10000 : 30000);
                            Status("starting", "Starting the approved Inferint application; no task replay is authorized", launches);
                        }
                    }
                }
                Write("monitor-state.json", new { launches, resumeToken = resume, sessionEndingToken = sessionEnding });
            } catch (Exception error) {
                Status("needs_review", error.Message, launches);
                // Configuration/resource/identity errors require explicit owner
                // review. Leave the monitor alive so Resume can be observed.
                launches = 3;
                Write("monitor-state.json", new { launches, resumeToken = resume, sessionEndingToken = sessionEnding });
            }
            Thread.Sleep(2000);
        }
    }
}
