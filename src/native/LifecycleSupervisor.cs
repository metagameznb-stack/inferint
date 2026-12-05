// Inferint model-free, current-user supervisor for Windows and Linux. This executable has no model dependency,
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
    static readonly bool Linux = OperatingSystem.IsLinux();
    static readonly StringComparison Paths = OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal;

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
            if (process.HasExited || !String.Equals(process.MainModule.FileName, Text(policy, "command"), Paths)) { process.Dispose(); return null; }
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
    [System.Runtime.InteropServices.DllImport("libc")]static extern uint geteuid();
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential,CharSet=System.Runtime.InteropServices.CharSet.Auto)]
    class MemoryStatus {public uint length=(uint)System.Runtime.InteropServices.Marshal.SizeOf<MemoryStatus>();public uint load;public ulong totalPhysical,availablePhysical,totalPage,availablePage,totalVirtual,availableVirtual,extended;}
    [System.Runtime.InteropServices.DllImport("kernel32.dll",CharSet=System.Runtime.InteropServices.CharSet.Auto)]static extern bool GlobalMemoryStatusEx(MemoryStatus status);
    static long AvailableMemory(){
        if(Linux){string line=Array.Find(File.ReadAllLines("/proc/meminfo"),v=>v.StartsWith("MemAvailable:"));if(line==null)throw new Exception("Available memory is unknown");return Int64.Parse(line.Split((char[])null,StringSplitOptions.RemoveEmptyEntries)[1])*1024;}
        var memory=new MemoryStatus();if(!GlobalMemoryStatusEx(memory))throw new Exception("Available memory is unknown");return (long)memory.availablePhysical;
    }
    static string Systemctl(params string[] args){
        var start=new ProcessStartInfo("/usr/bin/systemctl"){UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardError=true};
        start.ArgumentList.Add("--user");foreach(string arg in args)start.ArgumentList.Add(arg);
        start.Environment["XDG_RUNTIME_DIR"]="/run/user/"+geteuid();start.Environment["DBUS_SESSION_BUS_ADDRESS"]="unix:path=/run/user/"+geteuid()+"/bus";
        using(var p=Process.Start(start)){var output=p.StandardOutput.ReadToEndAsync();var error=p.StandardError.ReadToEndAsync();if(!p.WaitForExit(5000)){p.Kill(true);throw new Exception("Desktop session check timed out");}if(p.ExitCode!=0)return null;return output.GetAwaiter().GetResult();}
    }
    static bool GraphicalSession(){return (Systemctl("is-active","graphical-session.target")??"").Trim()=="active";}
    static Dictionary<string,string> SessionEnvironment(){
        string env=Systemctl("show-environment");if(env==null)throw new Exception("Desktop environment is unavailable");
        var result=new Dictionary<string,string>();
        foreach(string line in env.Split('\n')){int equal=line.IndexOf('=');if(equal<1)continue;string name=line.Substring(0,equal),value=line.Substring(equal+1);if(new[]{"DISPLAY","WAYLAND_DISPLAY","XDG_RUNTIME_DIR","DBUS_SESSION_BUS_ADDRESS","XAUTHORITY","XDG_SESSION_TYPE","XDG_CURRENT_DESKTOP"}.Contains(name))result[name]=value;}
        if(!result.ContainsKey("DISPLAY")&&!result.ContainsKey("WAYLAND_DISPLAY"))throw new Exception("Desktop display is unavailable; waiting for sign-in");
        return result;
    }
    static Process Launch(Dictionary<string, object> policy) {
        Verify(policy);
        // Leave at least 512 MiB free before starting the desktop host. Model
        // resource admission is checked separately by Inferint before runner start.
        if (AvailableMemory() < 512L * 1024 * 1024) throw new Exception("Less than 512 MiB of available RAM; free memory and resume supervision");
        var args = (IEnumerable)Value(policy, "args");
        var start = new ProcessStartInfo(Text(policy, "command")) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(Text(policy, "command")) };
        foreach (object arg in args) start.ArgumentList.Add(Convert.ToString(arg));
        if(Linux){
            if(Text(policy,"launchMode")=="headless"){start.Environment["XDG_RUNTIME_DIR"]="/run/user/"+geteuid();start.Environment["DBUS_SESSION_BUS_ADDRESS"]="unix:path=/run/user/"+geteuid()+"/bus";start.Environment.Remove("DISPLAY");start.Environment.Remove("WAYLAND_DISPLAY");}
            else foreach(var pair in SessionEnvironment())start.Environment[pair.Key]=pair.Value;
        }
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        start.EnvironmentVariables["INFERINT_DATA_DIR"] = Text(policy, "dataRoot");
        start.EnvironmentVariables["INFERINT_SUPERVISED"] = "1";
        return Process.Start(start);
    }

    // 4. One independent monitor per data profile. The lock is released by the OS
    // on a crash. No model, saved tool or account credential is read here.
    [STAThread]
    static int Main(string[] args) {
        if(args.Length>0 && args[0].StartsWith("--windows-",StringComparison.Ordinal))return LifecycleWindows.Run(args);
        if (args.Length != 2 || args[0] != "--config" || !Path.IsPathRooted(args[1])) return 2;
        if(Linux && geteuid()==0)return 2;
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
        long revision = Number(saved,"revision");
        while (true) {
            try {
                var policy = Read(Config);
                if (policy == null || Text(policy, "schema") != "inferint.lifecycle/1" || !String.Equals(Path.Combine(Text(policy, "dataRoot"), "lifecycle"), Root, Paths)) throw new Exception("Startup policy identity mismatch");
                if(revision!=Number(policy,"revision")){revision=Number(policy,"revision");launches=0;nextLaunch=0;}
                if (!Yes(policy, "enabled")) { Status("disabled", "Automatic restart is disabled", launches); return 0; }
                if (sessionEnding != Text(policy, "sessionEndingToken")) {
                    sessionEnding = Text(policy, "sessionEndingToken"); launches = 0;
                    nextLaunch = Number(policy, "sessionEndingAt") + 30000;
                    Write("monitor-state.json", new { launches, revision, resumeToken = resume, sessionEndingToken = sessionEnding });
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
                        var beat=Read(Path.Combine(Root,"heartbeat.json"));
                        bool locked=fresh&&Value(beat,"protectedStorageReady") is bool&&!Yes(beat,"protectedStorageReady");
                        Status(locked?"waiting_for_unlock":fresh ? "running" : "waiting", locked?"Inferint is running; unlock OS-protected storage to continue.":fresh ? "Inferint is running" : "Process exists; waiting for a fresh heartbeat. It will not be killed or duplicated.", launches);
                    } else {
                        healthySince = 0;
                        // Observe a valid existing app even in a remote/headless
                        // session, but never launch a desktop without sign-in.
                        if(Linux&&Text(policy,"launchMode")!="headless"&&!GraphicalSession()) {Status("waiting_for_session","Waiting for desktop sign-in; no model, tool or secret is loaded",launches);Thread.Sleep(2000);continue;}
                        if(!Linux&&Text(policy,"launchMode")!="headless"&&!Environment.UserInteractive){Status("waiting_for_session","Desktop startup requires an interactive Windows sign-in; no model, tool or secret is loaded",launches);Thread.Sleep(2000);continue;}
                        if (launches >= 3) Status("needs_review", "Initial start and two retries failed. Open Inferint manually, inspect recovery, then choose Resume automatic restart.", launches);
                        else if (Now() >= nextLaunch) {
                            if (launched != null) { launched.Dispose(); launched = null; }
                            launches++;
                            Write("monitor-state.json", new { launches, revision, resumeToken = resume, sessionEndingToken = sessionEnding });
                            launched = Launch(policy);
                            nextLaunch = Now() + (launches == 1 ? 5000 : launches == 2 ? 10000 : 30000);
                            Status("starting", "Starting the approved Inferint application; no task replay is authorized", launches);
                        }
                    }
                }
                Write("monitor-state.json", new { launches, revision, resumeToken = resume, sessionEndingToken = sessionEnding });
            } catch (Exception error) {
                Status("needs_review", error.Message, launches);
                // Configuration/resource/identity errors require explicit owner
                // review. Leave the monitor alive so Resume can be observed.
                launches = 3;
                Write("monitor-state.json", new { launches, revision, resumeToken = resume, sessionEndingToken = sessionEnding });
            }
            Thread.Sleep(2000);
        }
    }
}
