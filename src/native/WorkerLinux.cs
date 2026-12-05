// Linux current-user execution uses transient user-systemd cgroups, not a
// shell/process-tree approximation. Windows account/AppContainer/file providers
// remain Windows-only. stdin JSON and the native receipt schema are unchanged.
using System;
using System.IO;
using System.Text;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

public static class WorkerHost {
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=64*1024*1024};
  static readonly UnixFileMode PrivateFile=UnixFileMode.UserRead|UnixFileMode.UserWrite;
  static readonly UnixFileMode PrivateDirectory=PrivateFile|UnixFileMode.UserExecute;
  [DllImport("libc")]static extern uint geteuid();
  [DllImport("libc",SetLastError=true)]static extern int statx(int fd,string name,int flags,uint mask,IntPtr data);
  static string S(Dictionary<string,object> d,string k){return d.TryGetValue(k,out var v)&&v!=null?Convert.ToString(v):null;}
  static int N(Dictionary<string,object> d,string k,int fallback){return d.TryGetValue(k,out var v)?Convert.ToInt32(v):fallback;}
  static string Absolute(string value){if(String.IsNullOrEmpty(value)||!Path.IsPathFullyQualified(value))throw new Exception("Absolute path required");return Path.GetFullPath(value);}
  static void NoLinks(string file){for(string p=Absolute(file);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p)){if(new FileInfo(p).LinkTarget!=null||new DirectoryInfo(p).LinkTarget!=null)throw new Exception("Worker paths cannot traverse links");}}
  static void NormalUser(){if(geteuid()==0)throw new Exception("Current-user workers must run unelevated; run Inferint as a normal user, not root");}
  static void OwnedPrivate(string file){
    NoLinks(file);var data=Marshal.AllocHGlobal(256);
    try{if(statx(-100,file,0x100,0x7ff,data)!=0)throw new Exception("Cannot inspect worker request identity");
      if(Marshal.ReadInt32(data,16)!=1||(uint)Marshal.ReadInt32(data,20)!=geteuid()||(Marshal.ReadInt16(data,28)&0xf000)!=0x8000||(File.GetUnixFileMode(file)&(UnixFileMode.GroupRead|UnixFileMode.GroupWrite|UnixFileMode.GroupExecute|UnixFileMode.OtherRead|UnixFileMode.OtherWrite|UnixFileMode.OtherExecute))!=0)throw new Exception("Worker request must be a private owned regular file");
    }finally{Marshal.FreeHGlobal(data);}
  }
  static Dictionary<string,object> Read(string file){NoLinks(file);return Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));}
  static void Report(string file,Dictionary<string,object> value){
    NoLinks(file);string temporary=file+"."+Guid.NewGuid().ToString("N")+".tmp";
    try{using(var output=new FileStream(temporary,new FileStreamOptions {Mode=FileMode.CreateNew,Access=FileAccess.Write,Share=FileShare.None,UnixCreateMode=PrivateFile})){byte[] bytes=Encoding.UTF8.GetBytes(Json.Serialize(value));output.Write(bytes);output.Flush(true);}File.Move(temporary,file,true);}
    finally{if(File.Exists(temporary))File.Delete(temporary);}
  }
  // PID reuse is checked using the kernel start counter, not just kill(pid,0).
  static string ProcessStamp(int pid){try{string s=File.ReadAllText("/proc/"+pid+"/stat");var fields=s.Substring(s.LastIndexOf(')')+2).Split(' ');if(fields[0]=="Z"||fields[0]=="X")return null;return fields[19];}catch{return null;}}
  static string Controller(int pid){
    string stamp=ProcessStamp(pid),self=ProcessStamp(Environment.ProcessId);
    if(pid<=0||stamp==null||UInt64.Parse(stamp)>UInt64.Parse(self))throw new Exception("Controller process identity is required");
    string uidLine=Array.Find(File.ReadAllLines("/proc/"+pid+"/status"),s=>s.StartsWith("Uid:"));
    if(uidLine==null||uidLine.Split((char[])null,StringSplitOptions.RemoveEmptyEntries)[1]!=geteuid().ToString())throw new Exception("Controller user identity changed");return stamp;
  }
  static ProcessStartInfo StartInfo(string executable,params string[] arguments){var p=new ProcessStartInfo(executable){UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardError=true,RedirectStandardInput=true};foreach(string a in arguments)p.ArgumentList.Add(a);return p;}
  static void UserBus(ProcessStartInfo p){p.Environment["XDG_RUNTIME_DIR"]="/run/user/"+geteuid();p.Environment["DBUS_SESSION_BUS_ADDRESS"]="unix:path=/run/user/"+geteuid()+"/bus";}
  static bool StopUnit(string unit){
    using(var p=new Process {StartInfo=StartInfo("/usr/bin/systemctl","--user","stop",unit)}){UserBus(p.StartInfo);if(!p.Start())return false;p.StandardInput.Close();var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();if(!p.WaitForExit(5000)){p.Kill(true);return false;}return p.ExitCode==0;}
  }
  static string Group(string text,string unit){
    if(String.IsNullOrEmpty(text)||!text.StartsWith('/')||text.Contains("..")||!text.EndsWith('/'+unit,StringComparison.Ordinal))throw new Exception("Invalid owned worker cgroup");
    return Path.GetFullPath("/sys/fs/cgroup"+text);
  }
  static bool EmptyGroup(string group){if(group==null)return false;try{return !Directory.Exists(group)||File.ReadAllText(Path.Combine(group,"cgroup.events")).Contains("populated 0");}catch{return false;}}
  // A manager can accept properties even when a controller is not delegated.
  // Read the kernel limits before starting the tool; never infer enforcement
  // solely from a successful systemd-run invocation.
  static void VerifyLimits(string group,Dictionary<string,object> r){
    long memory=Int64.Parse(File.ReadAllText(Path.Combine(group,"memory.max")).Trim());
    long tasks=Int64.Parse(File.ReadAllText(Path.Combine(group,"pids.max")).Trim());
    long swap=Int64.Parse(File.ReadAllText(Path.Combine(group,"memory.swap.max")).Trim());
    string[] cpu=File.ReadAllText(Path.Combine(group,"cpu.max")).Trim().Split(' ',StringSplitOptions.RemoveEmptyEntries);
    long quota=Int64.Parse(cpu[0]),period=Int64.Parse(cpu[1]);
    if(memory<=0||memory>(long)N(r,"memoryMiB",1024)*1024*1024||tasks<1||tasks>N(r,"maxProcesses",64)||swap!=0||quota<=0||period<=0||quota*100>period*(long)N(r,"_cpuQuota",0))throw new Exception("Linux cgroup limits are unavailable or exceed the approved limits; host fallback forbidden");
  }
  static void Validate(Dictionary<string,object> r){
    NormalUser();if(S(r,"expectedOwnerSid")!=null&&S(r,"expectedOwnerSid")!="uid:"+geteuid())throw new Exception("Controller identity changed since approval");
    if((S(r,"isolation")??"none")!="none")throw new Exception("Selected isolation provider is unavailable on Linux; host fallback forbidden");
    string exe=Absolute(S(r,"executable")),cwd=Absolute(S(r,"cwd")),report=Absolute(S(r,"reportPath"));NoLinks(exe);NoLinks(cwd);NoLinks(Path.GetDirectoryName(report));
    if(!File.Exists(exe)||!Directory.Exists(cwd))throw new Exception("Worker executable or project does not exist");
    int t=N(r,"timeoutMs",60000),m=N(r,"memoryMiB",1024),c=N(r,"cpuPercent",80),n=N(r,"maxProcesses",64);
    if(t<100||t>1800000||m<128||m>8192||c<1||c>100||n<1||n>256)throw new Exception("Invalid worker resource limit");
    Controller(N(r,"controllerPid",0));
    if(r.TryGetValue("args",out var args))foreach(object arg in (IEnumerable)args)if(Convert.ToString(arg).Length>10000||Convert.ToString(arg).Contains('\0'))throw new Exception("Argument too large or invalid");
    if(r.TryGetValue("environment",out var env))foreach(var p in (Dictionary<string,object>)env)if(p.Key.Contains('=')||p.Key.Contains('\0')||Convert.ToString(p.Value).Contains('\0'))throw new Exception("Invalid environment field");
  }
  static int Child(string file,string expectedHash){
    NormalUser();OwnedPrivate(file);byte[] bytes=File.ReadAllBytes(file);if(Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()!=expectedHash)throw new Exception("Worker request changed");
    var r=Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(bytes));Validate(r);
    string unit=S(r,"_unit"),line=File.ReadAllText("/proc/self/cgroup").Trim();
    if(!System.Text.RegularExpressions.Regex.IsMatch(unit??"","^inferint-worker-[a-f0-9]{32}[.]service$")||!line.StartsWith("0::"))throw new Exception("Owned cgroup is required");
    string group=Group(line.Substring(3),unit),control=S(r,"_control");
    Controller(N(r,"_supervisorPid",0));
    // This durable private handshake precedes the tool process. It lets the
    // outside supervisor prove group termination even after a very short run.
    Report(control,new Dictionary<string,object>{{"unit",unit},{"group",group}});
    VerifyLimits(group,r);
    var receipt=new Dictionary<string,object>{{"schema","harbor.native-worker/1"},{"ownerSid","uid:"+geteuid()},{"isolation","none"},{"profile",null},{"status","starting"}};
    var info=StartInfo(Absolute(S(r,"executable")));info.WorkingDirectory=Absolute(S(r,"cwd"));info.Environment.Clear();info.RedirectStandardInput=false;info.RedirectStandardOutput=false;info.RedirectStandardError=false;
    if(r.TryGetValue("environment",out var environment))foreach(var p in (Dictionary<string,object>)environment)info.Environment[p.Key]=Convert.ToString(p.Value);
    if(r.TryGetValue("args",out var args))foreach(object a in (IEnumerable)args)info.ArgumentList.Add(Convert.ToString(a));
    // Pin both owners before any user code can publish a readiness marker.
    int owner=N(r,"controllerPid",0),supervisor=N(r,"_supervisorPid",0);string ownerStamp=Controller(owner),supervisorStamp=Controller(supervisor);
    using(var child=new Process {StartInfo=info}){
      child.Start();receipt["pid"]=child.Id;receipt["status"]="running";Report(S(r,"reportPath"),receipt);
      var clock=Stopwatch.StartNew();
      while(!child.WaitForExit(25)){
        if(ProcessStamp(owner)!=ownerStamp||ProcessStamp(supervisor)!=supervisorStamp){receipt["status"]="controller_lost";Report(S(r,"reportPath"),receipt);return 125;}
        if(clock.ElapsedMilliseconds>=N(r,"timeoutMs",60000)){receipt["status"]="timeout";Report(S(r,"reportPath"),receipt);return 124;}
      }
      if(ProcessStamp(owner)!=ownerStamp||ProcessStamp(supervisor)!=supervisorStamp){receipt["status"]="controller_lost";Report(S(r,"reportPath"),receipt);return 125;}
      // systemd KillMode=control-group kills surviving descendants when this
      // service main exits; never wait forever on a descendant's inherited pipe.
      return child.ExitCode;
    }
  }
  static int Run(Dictionary<string,object> r,bool interactive=false){
    r["_interactive"]=interactive;
    Validate(r);if(!File.Exists("/usr/bin/systemd-run")||!File.Exists("/usr/bin/systemctl")||!File.Exists("/sys/fs/cgroup/cgroup.controllers"))throw new Exception("Linux native execution requires a user systemd manager and cgroup v2; host fallback forbidden");
    int owner=N(r,"controllerPid",0);string ownerStamp=Controller(owner);
    string report=Absolute(S(r,"reportPath")),unit="inferint-worker-"+Guid.NewGuid().ToString("N")+".service",temp=Path.Combine(Path.GetTempPath(),"inferint-worker-"+Guid.NewGuid().ToString("N"));NoLinks(Path.GetDirectoryName(temp));Directory.CreateDirectory(temp,PrivateDirectory);
    string input=Path.Combine(temp,"request.json"),control=Path.Combine(temp,"control.json"),group=null;bool launched=false,stopped=false;Process runner=null;
    var receipt=new Dictionary<string,object>{{"schema","harbor.native-worker/1"},{"ownerSid","uid:"+geteuid()},{"isolation","none"},{"profile",null},{"status","starting"}};Report(report,receipt);
    try{
      r["_unit"]=unit;r["_control"]=control;r["_supervisorPid"]=Environment.ProcessId;r["_cpuQuota"]=N(r,"cpuPercent",80)*Environment.ProcessorCount;Report(input,r);string hash=Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(input))).ToLowerInvariant();
      var info=StartInfo("/usr/bin/systemd-run","--user","--wait","--pipe","--quiet","--collect","--service-type=exec","--unit="+unit,
        "--property=MemoryMax="+N(r,"memoryMiB",1024)+"M","--property=MemorySwapMax=0","--property=OOMPolicy=kill","--property=CPUQuota="+N(r,"_cpuQuota",0)+"%",
        "--property=TasksMax="+N(r,"maxProcesses",64),"--property=KillMode=control-group","--property=TimeoutStopSec=2s",
        "--property=RuntimeMaxSec="+((N(r,"timeoutMs",60000)+6999)/1000)+"s",Environment.ProcessPath,"run-linux-child",input,hash);
      UserBus(info);runner=new Process {StartInfo=info};runner.Start();launched=true;
      if(interactive){_ = Console.OpenStandardInput().CopyToAsync(runner.StandardInput.BaseStream).ContinueWith(task=>{try{runner.StandardInput.Close();}catch{}});}
      else runner.StandardInput.Close();
      var output=runner.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());var error=runner.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
      string reason=null;var clock=Stopwatch.StartNew();bool cancelled=false;
      using(var termination=PosixSignalRegistration.Create(PosixSignal.SIGTERM,c=>{c.Cancel=true;cancelled=true;}))
      using(var interrupt=PosixSignalRegistration.Create(PosixSignal.SIGINT,c=>{c.Cancel=true;cancelled=true;})){
        while(!runner.WaitForExit(25)){
          if(cancelled||ProcessStamp(owner)!=ownerStamp){reason="controller_lost";break;}
          if(clock.ElapsedMilliseconds>=N(r,"timeoutMs",60000)+2000){reason="timeout";break;}
        }
        if(reason!=null)stopped=StopUnit(unit);
      }
      if(!runner.WaitForExit(5000)){stopped=StopUnit(unit);if(!runner.WaitForExit(2000))runner.Kill(true);}
      if(!Task.WaitAll(new[]{output,error},5000))throw new Exception("Worker output did not settle within its cleanup budget");
      if(File.Exists(control)){OwnedPrivate(control);var c=Read(control);if(S(c,"unit")!=unit)throw new Exception("Worker group changed");group=S(c,"group");if(group!=Group(group.Substring("/sys/fs/cgroup".Length),unit))throw new Exception("Invalid worker group");}
      try{receipt=Read(report);}catch{}
      if(group!=null&&!EmptyGroup(group)){stopped=StopUnit(unit);for(int i=0;i<100&&!EmptyGroup(group);i++)Thread.Sleep(20);}
      bool empty=group!=null?EmptyGroup(group):!receipt.ContainsKey("pid")&&runner.HasExited;
      // A quick service exit can precede the outside polling loop. Owner loss
      // during startup/finalization must not become a false finished receipt.
      if(reason==null&&S(receipt,"status")!="timeout"&&ProcessStamp(owner)!=ownerStamp)reason="controller_lost";
      string status=reason??(S(receipt,"status")=="timeout"||S(receipt,"status")=="controller_lost"?S(receipt,"status"):"finished");
      int code=status=="timeout"?124:status=="controller_lost"?125:runner.HasExited?runner.ExitCode:125;
      receipt["status"]=empty?status:"termination_unconfirmed";receipt["terminationConfirmed"]=empty;receipt["exitCode"]=code;Report(report,receipt);return empty?code:124;
    }finally{
      if(launched&&(runner==null||!runner.HasExited||group!=null&&!EmptyGroup(group)))StopUnit(unit);
      runner?.Dispose();foreach(string file in new[]{input,control})if(File.Exists(file))File.Delete(file);try{Directory.Delete(temp);}catch{}
    }
  }
  public static int Main(string[] args){
    Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);Console.Out.NewLine="\r\n";Console.Error.NewLine="\r\n";
    try{
      if(args.Length==1&&args[0]=="probe"){Console.WriteLine(Json.Serialize(new {schema="harbor.worker-probe/1",sid="uid:"+geteuid(),name=Environment.UserName,elevated=geteuid()==0,jobObjects=false,appContainer=false}));return 0;}
      if(args.Length==3&&args[0]=="run-linux-child")return Child(args[1],args[2]);
      // Versioned opt-in transport: configuration is a private hash-pinned file;
      // stdin/stdout/stderr are exclusively the helper's byte streams.
      if(args.Length==3&&args[0]=="interactive-v1"){
        OwnedPrivate(args[1]);byte[] bytes=File.ReadAllBytes(args[1]);
        if(bytes.Length>4*1024*1024||Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()!=args[2])throw new Exception("Interactive launch request changed");
        var r=Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(bytes));
        if(S(r,"schema")!="inferint.interactive-launch/1")throw new Exception("Unsupported interactive launch schema");
        return Run(r,true);
      }
      if(args.Length==1&&args[0]=="run"){string input=Console.In.ReadToEnd();if(input.Length>4*1024*1024)throw new Exception("Worker request too large");return Run(Json.Deserialize<Dictionary<string,object>>(input));}
      throw new Exception("Selected worker operation is Windows-only or unsupported on Linux; host fallback forbidden");
    }catch(Exception e){Console.Error.WriteLine("Inferint worker: "+e.Message);return 125;}
  }
}
