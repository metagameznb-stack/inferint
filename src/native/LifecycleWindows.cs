// Windows-only enrollment for a least-privilege, password-logon boot task.
// The normal monitor and worker protocols are untouched. This helper is used
// only by the desktop's reviewed startup action, never by chat or remote tools.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

static class LifecycleWindows {
    static string Phase="entry";
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=1024*1024};
    static readonly StringComparison Paths=StringComparison.OrdinalIgnoreCase;
    static string Text(Dictionary<string,object> d,string key){return d.TryGetValue(key,out var v)?Convert.ToString(v):"";}
    static bool Yes(Dictionary<string,object> d,string key){return d.TryGetValue(key,out var v)&&v is bool b&&b;}
    static long Now(){return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();}
    static string Hash(Stream stream){stream.Position=0;string result=Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();stream.Position=0;return result;}
    static string Hash(string file){using(var stream=File.OpenRead(file))return Hash(stream);}
    static string Quote(string value){return "\""+System.Text.RegularExpressions.Regex.Replace(System.Text.RegularExpressions.Regex.Replace(value,@"(\\*)""","$1$1\\\""),@"(\\+)$","$1$1")+"\"";}
    static string Sid(string account){return account.StartsWith("S-1-",StringComparison.Ordinal)?new SecurityIdentifier(account).Value:((SecurityIdentifier)new NTAccount(account).Translate(typeof(SecurityIdentifier))).Value;}
    static void NoLinks(string file){for(string at=Path.GetFullPath(file);;at=Path.GetDirectoryName(at)){if((File.GetAttributes(at)&FileAttributes.ReparsePoint)!=0)throw new Exception();if(Path.GetDirectoryName(at)==null)break;}}
    static FileStream Open(string file){NoLinks(file);var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read);if(stream.Length>1024*1024){stream.Dispose();throw new Exception();}return stream;}
    static Dictionary<string,object> Read(Stream stream){stream.Position=0;using(var reader=new StreamReader(stream,Encoding.UTF8,true,4096,true))return Json.Deserialize<Dictionary<string,object>>(reader.ReadToEnd());}

    // 1. Request bytes, expiry, disabled policy and executable pins must all
    // agree. Files stay read-locked during enrollment, including the UAC delay.
    sealed class Review:IDisposable {
        public FileStream Request,Config,Monitor;
        public Dictionary<string,object> Plan;
        public string ConfigPath,Name;
        public long Expires;
        public Review(string file,string expected){
            try{
                if(!Path.IsPathFullyQualified(file)||!System.Text.RegularExpressions.Regex.IsMatch(expected??"","^[a-f0-9]{64}$"))throw new Exception();
                Phase="request bytes";Request=Open(file);if(Hash(Request)!=expected)throw new Exception();var r=Read(Request);
                if(Text(r,"schema")!="inferint.windows-startup/1"||!Guid.TryParse(Text(r,"id"),out var id)||Path.GetFileName(file)!="windows-startup-"+id.ToString()+".json")throw new Exception();
                Phase="request identity and expiry";Expires=Convert.ToInt64(r["expiresAt"]);Fresh();
                ConfigPath=Path.GetFullPath(Text(r,"config"));Plan=(Dictionary<string,object>)r["plan"];Name=Text(Plan,"taskName");
                if(!Path.IsPathFullyQualified(Text(r,"config"))||!String.Equals(Path.GetDirectoryName(file),Path.GetDirectoryName(ConfigPath),Paths)||Path.GetFileName(ConfigPath)!="config.json"||!String.Equals(Path.Combine(Text(Plan,"dataRoot"),"lifecycle","config.json"),ConfigPath,Paths)||Text(Plan,"schema")!="inferint.lifecycle/1"||!System.Text.RegularExpressions.Regex.IsMatch(Name,"^Inferint-[a-f0-9]{16}$"))throw new Exception();
                Phase="disabled policy";Config=Open(ConfigPath);if(Hash(Config)!=Text(r,"configHash"))throw new Exception();
                var disabled=new Dictionary<string,object>(Plan);disabled["enabled"]=false;if(Json.Serialize(disabled)!=Json.Serialize(Read(Config)))throw new Exception();
                if(Yes(Plan,"startAtBoot")&&Text(Plan,"launchMode")!="headless")throw new Exception();
                Phase="executable pins";if(Yes(Plan,"enabled"))foreach(string key in new[]{"command","archive","supervisor"}){
                    string target=Text(Plan,key);if(!Path.IsPathFullyQualified(target))throw new Exception();NoLinks(target);
                    if(Hash(target)!=Text(Plan,key=="command"?"executableHash":key+"Hash"))throw new Exception();
                }
                if(!String.Equals(Path.GetFullPath(Text(Plan,"supervisor")),Environment.ProcessPath,Paths))throw new Exception();
            }catch{Dispose();throw;}
        }
        public void Fresh(){if(Expires<Now()||Expires>Now()+300000)throw new Exception();}
        public void WaitForMonitor(){
            string file=Path.Combine(Path.GetDirectoryName(ConfigPath),"monitor.lock");
            if(!File.Exists(file))return;NoLinks(file);
            var clock=Stopwatch.StartNew();
            while(true){Fresh();try{Monitor=new FileStream(file,FileMode.Open,FileAccess.ReadWrite,FileShare.None);return;}catch(IOException){if(clock.ElapsedMilliseconds>10000)throw new Exception();System.Threading.Thread.Sleep(100);}}
        }
        public void Dispose(){Monitor?.Dispose();Config?.Dispose();Request?.Dispose();}
    }

    // 2. Definitions contain exactly one pinned monitor action. They never run
    // as SYSTEM, an administrator token, S4U, or an arbitrary requested account.
    static dynamic Definition(dynamic scheduler,Review review,string sid){
        var p=review.Plan;dynamic d=scheduler.NewTask(0);
        d.RegistrationInfo.Description="Inferint user-session supervisor "+review.Name;
        d.Principal.UserId=sid;d.Principal.LogonType=Yes(p,"startAtBoot")?1:3;d.Principal.RunLevel=0;
        if(Yes(p,"startAtBoot")){dynamic boot=d.Triggers.Create(8);boot.Enabled=true;boot.Delay="PT30S";}
        if(Yes(p,"startAtLogin")){dynamic login=d.Triggers.Create(9);login.UserId=sid;login.Enabled=true;}
        d.Settings.Enabled=true;d.Settings.ExecutionTimeLimit="PT0S";d.Settings.DisallowStartIfOnBatteries=false;d.Settings.StopIfGoingOnBatteries=false;d.Settings.StartWhenAvailable=true;
        d.Settings.MultipleInstances=2;d.Settings.RestartCount=2;d.Settings.RestartInterval="PT1M";
        // Logoff must not stop the password-logon background monitor.
        d.Settings.AllowDemandStart=true;
        dynamic action=d.Actions.Create(0);action.Path=Text(p,"supervisor");action.Arguments="--config "+Quote(review.ConfigPath);action.WorkingDirectory=Path.GetDirectoryName(Text(p,"supervisor"));
        return d;
    }
    static dynamic Existing(dynamic folder,Review review,string sid){
        dynamic task=null;
        try{task=folder.GetTask(review.Name);}catch(COMException e) when(e.HResult==unchecked((int)0x80070002)||e.HResult==unchecked((int)0x8004130F)){return null;}
        dynamic d=task.Definition;
        if(d.RegistrationInfo.Description!="Inferint user-session supervisor "+review.Name||Sid((string)d.Principal.UserId)!=sid||(int)d.Principal.RunLevel!=0||!new[]{1,3}.Contains((int)d.Principal.LogonType)||(int)d.Actions.Count!=1)throw new Exception();
        dynamic action=d.Actions.Item(1);
        if((int)action.Type!=0||!String.Equals((string)action.Path,Text(review.Plan,"supervisor"),Paths)||(string)action.Arguments!="--config "+Quote(review.ConfigPath))throw new Exception();
        return task;
    }

    // 3. Native secure-desktop credential UI. The password never becomes JSON,
    // argv, environment, a receipt, a log, or a Node/Electron value. Unmanaged
    // buffers are zeroed; the short-lived helper exits after the COM call.
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]struct Info {public int size;public IntPtr parent;public string message,caption;public IntPtr banner;}
    [DllImport("credui.dll",CharSet=CharSet.Unicode,ExactSpelling=true),DefaultDllImportSearchPaths(DllImportSearchPath.System32)]static extern uint CredUIPromptForWindowsCredentialsW(ref Info info,uint error,ref uint package,IntPtr input,uint inputSize,out IntPtr output,out uint outputSize,IntPtr save,uint flags);
    [DllImport("credui.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true),DefaultDllImportSearchPaths(DllImportSearchPath.System32)][return:MarshalAs(UnmanagedType.Bool)]static extern bool CredUnPackAuthenticationBufferW(uint flags,IntPtr buffer,uint size,IntPtr user,ref uint userSize,IntPtr domain,ref uint domainSize,IntPtr password,ref uint passwordSize);
    [DllImport("user32.dll",CharSet=CharSet.Unicode),DefaultDllImportSearchPaths(DllImportSearchPath.System32)]static extern int MessageBoxW(IntPtr parent,string text,string title,uint flags);
    static void Clear(IntPtr buffer,int bytes){if(buffer==IntPtr.Zero)return;for(int i=0;i<bytes;i++)Marshal.WriteByte(buffer,i,0);Marshal.FreeCoTaskMem(buffer);}
    static void Enroll(dynamic folder,dynamic definition,Review review,string sid){
        string account=((NTAccount)new SecurityIdentifier(sid).Translate(typeof(NTAccount))).Value;
        var info=new Info {size=Marshal.SizeOf<Info>(),caption="Inferint — start before sign-in",message="Windows will store the startup credential for "+account+". Enter that account's password, not a Windows Hello PIN. Inferint itself does not save it."};
        IntPtr packed=IntPtr.Zero,user=IntPtr.Zero,domain=IntPtr.Zero,password=IntPtr.Zero;uint packedSize=0,package=0;const int capacity=4096;
        try{
            uint result=CredUIPromptForWindowsCredentialsW(ref info,0,ref package,IntPtr.Zero,0,out packed,out packedSize,IntPtr.Zero,0x1000);
            if(result==1223)throw new System.ComponentModel.Win32Exception(1223);if(result!=0||packedSize>65536)throw new Exception();
            user=Marshal.AllocCoTaskMem(capacity*2);domain=Marshal.AllocCoTaskMem(capacity*2);password=Marshal.AllocCoTaskMem(capacity*2);uint u=capacity,d=capacity,p=capacity;
            if(!CredUnPackAuthenticationBufferW(1,packed,packedSize,user,ref u,domain,ref d,password,ref p))throw new Exception();
            string name=Marshal.PtrToStringUni(user),dom=Marshal.PtrToStringUni(domain),login=String.IsNullOrEmpty(dom)?name:dom+"\\"+name;
            if(Sid(login)!=sid||p<=1)throw new Exception();
            review.Fresh();
            string secret=Marshal.PtrToStringUni(password);
            try{folder.RegisterTaskDefinition(review.Name,definition,6,sid,secret,1,null);}finally{secret=null;}
        }finally{Clear(password,capacity*2);Clear(domain,capacity*2);Clear(user,capacity*2);Clear(packed,checked((int)packedSize));}
    }

    // 4. The unelevated launcher binds the caller SID before UAC. Elevation is
    // used only to enroll/remove a boot task, never to start the app or monitor.
    public static int Run(string[] args){
        if(!OperatingSystem.IsWindows())return 2;
        bool elevated=args.Length==4&&args[0]=="--windows-register";
        try{
            bool check=args.Length==3&&args[0]=="--windows-task-validate";
            if(!check&&!elevated&&!(args.Length==3&&args[0]=="--windows-startup"))return 2;
            using(var review=new Review(args[1],args[2])){
                string sid=elevated?new SecurityIdentifier(args[3]).Value:WindowsIdentity.GetCurrent().User.Value;
                if(!sid.StartsWith("S-1-5-21-",StringComparison.Ordinal))throw new Exception();
                if(!check&&!elevated){
                    var start=new ProcessStartInfo(Environment.ProcessPath){UseShellExecute=true,Verb="runas",WorkingDirectory=Path.GetDirectoryName(Environment.ProcessPath)};
                    foreach(string arg in new[]{"--windows-register",args[1],args[2],sid})start.ArgumentList.Add(arg);
                    using(var child=Process.Start(start)){child.WaitForExit();return child.ExitCode;}
                }
                if(elevated&&!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))throw new Exception();
                Phase="scheduler connection";dynamic scheduler=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service",true));scheduler.Connect();dynamic folder=scheduler.GetFolder("\\");
                if(check){
                    Phase="definition";dynamic definition=Definition(scheduler,review,sid);
                    Phase="schema validation";
                    folder.RegisterTaskDefinition(review.Name,definition,1,sid,null,Yes(review.Plan,"startAtBoot")?1:3,null);
                    Console.Write(Json.Serialize(new{valid=true,logonType=(int)definition.Principal.LogonType,runLevel=(int)definition.Principal.RunLevel,triggers=(int)definition.Triggers.Count,action=(string)definition.Actions.Item(1).Arguments}));return 0;
                }
                Existing(folder,review,sid);review.Fresh();review.WaitForMonitor();
                if(!Yes(review.Plan,"enabled")||(!Yes(review.Plan,"startAtBoot")&&!Yes(review.Plan,"startAtLogin"))){if(Existing(folder,review,sid)!=null)folder.DeleteTask(review.Name,0);return 0;}
                dynamic target=Definition(scheduler,review,sid);
                if(Yes(review.Plan,"startAtBoot"))Enroll(folder,target,review,sid);
                else folder.RegisterTaskDefinition(review.Name,target,6,sid,null,3,null);
                // Readback requires the same principal, permission level, action
                // and exact definition. A success message alone is insufficient.
                dynamic saved=Existing(folder,review,sid);
                dynamic actual=saved.Definition;
                if((int)actual.Principal.LogonType!=(int)target.Principal.LogonType||(int)actual.Triggers.Count!=(int)target.Triggers.Count||!actual.Settings.Enabled||(string)actual.Settings.ExecutionTimeLimit!="PT0S"||(int)actual.Settings.MultipleInstances!=2)throw new Exception();
                for(int i=1;i<=(int)target.Triggers.Count;i++){
                    dynamic a=actual.Triggers.Item(i),b=target.Triggers.Item(i);
                    if((int)a.Type!=(int)b.Type||!a.Enabled||((int)a.Type==8&&(string)a.Delay!="PT30S")||((int)a.Type==9&&Sid((string)a.UserId)!=sid))throw new Exception();
                }
                return 0;
            }
        }catch(System.ComponentModel.Win32Exception e) when(e.NativeErrorCode==1223){return 1223;}
        catch(Exception error){
            if(args[0]=="--windows-task-validate")Console.Error.Write("Windows startup validation: "+Phase+" "+error.GetType().Name+" 0x"+error.HResult.ToString("x"));
            if(elevated)MessageBoxW(IntPtr.Zero,"Startup setup did not complete. Check the selected account password (not a PIN), batch-logon permission and Task Scheduler. The new Inferint policy remains disabled; review startup settings again.","Inferint startup needs review",0x10);
            return 13;
        }
    }
}
