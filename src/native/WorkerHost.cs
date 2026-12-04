using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.AccessControl;
using System.ComponentModel;
using System.Threading;
using System.Web.Script.Serialization;

public static partial class WorkerHost {
 static JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
 const uint CREATE_SUSPENDED=4, CREATE_UNICODE_ENVIRONMENT=0x400, EXTENDED_STARTUPINFO_PRESENT=0x80000, CREATE_NO_WINDOW=0x08000000;
 [StructLayout(LayoutKind.Sequential)] struct STARTUPINFO { public int cb; public string reserved,desktop,title; public int x,y,xSize,ySize,xCount,yCount,fill,flags; public short show,reserved2; public IntPtr reservedPtr,input,output,error; }
 [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO info; public IntPtr attributes; }
 [StructLayout(LayoutKind.Sequential)] struct PROCESSINFO { public IntPtr process,thread;public uint pid,tid; }
 [StructLayout(LayoutKind.Sequential)] struct SECURITY_CAPABILITIES { public IntPtr sid,capabilities;public uint count,reserved; }
 [StructLayout(LayoutKind.Sequential)] struct BASIC_LIMITS { public long processTime,jobTime;public uint flags;public UIntPtr minWorking,maxWorking;public uint activeProcess;public UIntPtr affinity;public uint priority,scheduling; }
 [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS { public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes; }
 [StructLayout(LayoutKind.Sequential)] struct EXTENDED_LIMITS { public BASIC_LIMITS basic;public IO_COUNTERS io;public UIntPtr processMemory,jobMemory,peakProcess,peakJob; }
 [StructLayout(LayoutKind.Sequential)] struct ACCOUNTING { public long user,kernel,periodUser,periodKernel;public uint pageFaults,total,active,terminated; }
 [StructLayout(LayoutKind.Sequential)] struct CPU_RATE { public uint flags,rate; }
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr environment,string cwd,ref STARTUPINFOEX info,out PROCESSINFO process);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,IntPtr data,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int type,out ACCOUNTING data,uint size,IntPtr returned);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
 [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
 [DllImport("kernel32.dll")] static extern uint WaitForMultipleObjects(uint count,IntPtr[] handles,bool all,uint milliseconds);
 [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
 [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr capabilities,uint count,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);

 static Exception Last(string operation) { int code=Marshal.GetLastWin32Error();return new Win32Exception(code,operation+": "+new Win32Exception(code).Message+" ("+code+")"); }
 static string S(Dictionary<string,object> data,string key) { object value;return data.TryGetValue(key,out value)&&value!=null?Convert.ToString(value):null; }
 static int N(Dictionary<string,object> data,string key,int fallback){object value;return data.TryGetValue(key,out value)?Convert.ToInt32(value):fallback;}
 static bool Elevated() { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
 static string Quote(string value) { if(value==null)return "\"\"";StringBuilder result=new StringBuilder("\"");int slashes=0;foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='\"'){result.Append('\\',slashes*2+1);result.Append(c);}else {result.Append('\\',slashes);result.Append(c);}slashes=0;}result.Append('\\',slashes*2);result.Append('"');return result.ToString(); }
 static string Absolute(string value) { if(String.IsNullOrEmpty(value)||!Path.IsPathRooted(value))throw new Exception("Absolute path required");return Path.GetFullPath(value); }
 static void NoLinks(string value) { for(string at=Path.GetFullPath(value);!String.IsNullOrEmpty(at);at=Path.GetDirectoryName(at)){if((Directory.Exists(at)||File.Exists(at))&&(File.GetAttributes(at)&FileAttributes.ReparsePoint)!=0)throw new Exception("Worker paths cannot traverse links");} }
 static void Grant(string folder,SecurityIdentifier sid,FileSystemRights rights,bool add){DirectoryInfo dir=new DirectoryInfo(folder);DirectorySecurity acl=dir.GetAccessControl();FileSystemAccessRule rule=new FileSystemAccessRule(sid,rights,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow);if(add)acl.AddAccessRule(rule);else acl.RemoveAccessRuleSpecific(rule);dir.SetAccessControl(acl);}
 static void SetJob<T>(IntPtr job,int kind,T value){int size=Marshal.SizeOf(typeof(T));IntPtr ptr=Marshal.AllocHGlobal(size);try{Marshal.StructureToPtr(value,ptr,false);if(!SetInformationJobObject(job,kind,ptr,(uint)size))throw Last("Set job limits");}finally{Marshal.FreeHGlobal(ptr);}}
 static void Report(string file,Dictionary<string,object> data){if(file==null)return;NoLinks(file);byte[] bytes=Encoding.UTF8.GetBytes(Json.Serialize(data));string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";using(FileStream stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);}

 static int Run(Dictionary<string,object> request){
  if(Elevated())throw new Exception("Current-user workers must run unelevated; relaunch Inferint normally. Installer elevation is not worker permission.");
  if(S(request,"expectedOwnerSid")!=null&&S(request,"expectedOwnerSid")!=WindowsIdentity.GetCurrent().User.Value)throw new Exception("Controller SID changed since approval");
  string exe=Absolute(S(request,"executable")),cwd=Absolute(S(request,"cwd")),report=Absolute(S(request,"reportPath")),isolation=S(request,"isolation")??"none";
  NoLinks(exe);NoLinks(cwd);NoLinks(Path.GetDirectoryName(report));if(!File.Exists(exe)||!Directory.Exists(cwd))throw new Exception("Worker executable or project does not exist");
  int timeout=N(request,"timeoutMs",60000),memory=N(request,"memoryMiB",1024),cpu=N(request,"cpuPercent",80),processes=N(request,"maxProcesses",64);
  if(timeout<100||timeout>1800000||memory<128||memory>8192||cpu<1||cpu>100||processes<1||processes>256)throw new Exception("Invalid worker resource limit");
  if(isolation!="none"&&isolation!="appcontainer")throw new Exception("Unsupported native isolation provider; host fallback forbidden");
  StringBuilder command=new StringBuilder(Quote(exe));object raw;if(request.TryGetValue("args",out raw)){foreach(object arg in (System.Collections.IEnumerable)raw){string value=Convert.ToString(arg);if(value.Length>10000)throw new Exception("Argument too large");command.Append(' ').Append(Quote(value));}}
  IntPtr parent=IntPtr.Zero,job=IntPtr.Zero,sid=IntPtr.Zero,attrs=IntPtr.Zero,capsPtr=IntPtr.Zero,environment=IntPtr.Zero;string profile=null,runtime=null;SecurityIdentifier identity=null;PROCESSINFO process=new PROCESSINFO();bool cwdGranted=false,runtimeGranted=false,launched=false;Dictionary<string,object> result=new Dictionary<string,object>();
  try{
   int parentId=N(request,"controllerPid",0);if(parentId<=0)throw new Exception("Controller process identity is required");if(System.Diagnostics.Process.GetProcessById(parentId).StartTime>System.Diagnostics.Process.GetCurrentProcess().StartTime)throw new Exception("Controller PID was reused");parent=OpenProcess(0x100000,false,(uint)parentId);if(parent==IntPtr.Zero)throw Last("Open controller identity");
   job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw Last("Create job");EXTENDED_LIMITS limits=new EXTENDED_LIMITS();limits.basic.flags=0x2000|0x8|0x100|0x200;limits.basic.activeProcess=(uint)processes;limits.processMemory=new UIntPtr((ulong)memory*1024*1024);limits.jobMemory=limits.processMemory;SetJob(job,9,limits);CPU_RATE rate=new CPU_RATE();rate.flags=1|4;rate.rate=(uint)cpu*100;SetJob(job,15,rate);
   STARTUPINFOEX startup=new STARTUPINFOEX();startup.info.cb=Marshal.SizeOf(typeof(STARTUPINFOEX));startup.info.flags=0x100|1;startup.info.show=0;startup.info.input=GetStdHandle(-10);startup.info.output=GetStdHandle(-11);startup.info.error=GetStdHandle(-12);uint flags=CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT;
   if(isolation=="appcontainer"){
    runtime=Absolute(S(request,"runtimeRoot"));NoLinks(runtime);if(!exe.StartsWith(runtime+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception("Isolated executable must come from the staged runtime");
    profile="Inferint.Run."+Guid.NewGuid().ToString("N");result["schema"]="harbor.native-worker/1";result["profile"]=profile;result["status"]="preparing_isolation";Report(report,result);int hr=CreateAppContainerProfile(profile,profile,"Ephemeral Inferint worker",IntPtr.Zero,0,out sid);if(hr<0)Marshal.ThrowExceptionForHR(hr);identity=new SecurityIdentifier(sid);
    Grant(cwd,identity,FileSystemRights.Modify,true);cwdGranted=true;Grant(runtime,identity,FileSystemRights.ReadAndExecute,true);runtimeGranted=true;
    IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);attrs=Marshal.AllocHGlobal(size);if(!InitializeProcThreadAttributeList(attrs,1,0,ref size))throw Last("Initialize worker attributes");
    SECURITY_CAPABILITIES caps=new SECURITY_CAPABILITIES();caps.sid=sid;capsPtr=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));Marshal.StructureToPtr(caps,capsPtr,false);
    if(!UpdateProcThreadAttribute(attrs,0,new IntPtr(0x00020009),capsPtr,new IntPtr(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES))),IntPtr.Zero,IntPtr.Zero))throw Last("Set AppContainer capabilities");startup.attributes=attrs;flags|=EXTENDED_STARTUPINFO_PRESENT;
   }else startup.info.cb=Marshal.SizeOf(typeof(STARTUPINFO));
   Dictionary<string,object> env=request.ContainsKey("environment")?(Dictionary<string,object>)request["environment"]:new Dictionary<string,object>();List<string> values=new List<string>();foreach(var pair in env){if(pair.Key.Contains("=")||pair.Key.IndexOf('\0')>=0||Convert.ToString(pair.Value).IndexOf('\0')>=0)throw new Exception("Invalid environment field");values.Add(pair.Key+"="+Convert.ToString(pair.Value));}values.Sort(StringComparer.OrdinalIgnoreCase);environment=Marshal.StringToHGlobalUni(String.Join("\0",values.ToArray())+"\0\0");
   result["schema"]="harbor.native-worker/1";result["ownerSid"]=WindowsIdentity.GetCurrent().User.Value;result["isolation"]=isolation;result["profile"]=profile;result["status"]="starting";Report(report,result);
   if(!CreateProcess(exe,command,IntPtr.Zero,IntPtr.Zero,true,flags,environment,cwd,ref startup,out process))throw Last("Create restricted worker");launched=true;
   if(!AssignProcessToJobObject(job,process.process))throw Last("Assign worker job before execution");result["pid"]=process.pid;result["status"]="running";Report(report,result);if(ResumeThread(process.thread)==0xffffffff)throw Last("Resume worker");
   uint wait=WaitForMultipleObjects(2,new IntPtr[]{process.process,parent},false,(uint)timeout),exit;if(wait==1){result["status"]="controller_lost";TerminateJobObject(job,125);WaitForSingleObject(process.process,2000);exit=125;}else if(wait==0x102){result["status"]="timeout";TerminateJobObject(job,124);WaitForSingleObject(process.process,2000);exit=124;}else if(wait!=0)throw Last("Wait for worker");else {GetExitCodeProcess(process.process,out exit);result["status"]="finished";}
   // A completed parent must not leave descendants running in the owned job.
   TerminateJobObject(job,exit);ACCOUNTING accounting;for(int i=0;i<100;i++){if(QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero)&&accounting.active==0)break;Thread.Sleep(20);}
   bool empty=QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero)&&accounting.active==0;result["terminationConfirmed"]=empty;result["exitCode"]=exit;if(!empty)result["status"]="termination_unconfirmed";Report(report,result);return empty?(int)exit:124;
  }finally{
   if(launched&&process.process!=IntPtr.Zero){TerminateProcess(process.process,125);WaitForSingleObject(process.process,2000);}if(job!=IntPtr.Zero){TerminateJobObject(job,125);CloseHandle(job);}if(process.thread!=IntPtr.Zero)CloseHandle(process.thread);if(process.process!=IntPtr.Zero)CloseHandle(process.process);
   if(parent!=IntPtr.Zero)CloseHandle(parent);
   if(attrs!=IntPtr.Zero){DeleteProcThreadAttributeList(attrs);Marshal.FreeHGlobal(attrs);}if(capsPtr!=IntPtr.Zero)Marshal.FreeHGlobal(capsPtr);if(environment!=IntPtr.Zero)Marshal.FreeHGlobal(environment);
   if(identity!=null){result["grantsRemoved"]=true;if(cwdGranted)try{Grant(cwd,identity,FileSystemRights.Modify,false);}catch{result["grantsRemoved"]=false;}if(runtimeGranted)try{Grant(runtime,identity,FileSystemRights.ReadAndExecute,false);}catch{result["grantsRemoved"]=false;}}
   if(sid!=IntPtr.Zero)FreeSid(sid);if(profile!=null){int deletion=DeleteAppContainerProfile(profile);result["profileRemoved"]=deletion>=0;try{Report(report,result);}catch{}}
  }
 }
 static int Cleanup(Dictionary<string,object> request){
  string report=Absolute(S(request,"reportPath")),cwd=Absolute(S(request,"cwd")),runtime=Absolute(S(request,"runtimeRoot"));NoLinks(report);NoLinks(cwd);NoLinks(runtime);
  Dictionary<string,object> metadata=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(report));string profile=S(metadata,"profile");if(profile==null)return 0;if(!System.Text.RegularExpressions.Regex.IsMatch(profile,"^(?:Inferint|Harbor)[.]Run[.][a-f0-9]{32}$"))throw new Exception("Invalid owned profile identity");
  IntPtr raw;int hr=DeriveAppContainerSidFromAppContainerName(profile,out raw);if(hr<0)Marshal.ThrowExceptionForHR(hr);try{SecurityIdentifier sid=new SecurityIdentifier(raw);Grant(cwd,sid,FileSystemRights.Modify,false);Grant(runtime,sid,FileSystemRights.ReadAndExecute,false);}finally{FreeSid(raw);}metadata["grantsRemoved"]=true;int removed=DeleteAppContainerProfile(profile);metadata["profileRemoved"]=removed>=0;Report(report,metadata);return removed>=0?0:126;
 }
 public static int Main(string[] args){try{Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
  if(args.Length==1&&args[0]=="project-files"){string input=Console.In.ReadToEnd();if(input.Length>16*1024*1024)throw new Exception("Project request too large");var request=Json.Deserialize<Dictionary<string,object>>(input);try{Console.WriteLine(Json.Serialize(ProjectOperation(request)));return 0;}catch(Exception error){Console.WriteLine(Json.Serialize(new {error=error.Message,mutationStarted=request.ContainsKey("mutationStarted")&&Convert.ToBoolean(request["mutationStarted"])}));return 125;}}
  if(args.Length==3&&args[0]=="owner-token-probe"){var request=ReadReviewedRequest(args[1],args[2]);controllerContext=new ControllerContext(request);try{Console.WriteLine(Json.Serialize(AsController(()=>new {sid=WindowsIdentity.GetCurrent().User.Value,elevated=Elevated()})));return 0;}finally{controllerContext.Dispose();controllerContext=null;}}
  if(args.Length==2&&args[0]=="scope-check"){if(Elevated())throw new Exception("Scope review must run as the normal user");var request=Json.Deserialize<Dictionary<string,object>>(ReadWorkerOutput(Absolute(args[1])));var roots=Scopes(request);foreach(string root in roots)CheckScopeTree(root);Console.WriteLine(Json.Serialize(new {validated=true,scopes=roots}));return 0;}
  if(args.Length==2&&args[0]=="read-output"){if(Elevated())throw new Exception("Output diagnostics must run unelevated");Console.Write(ReadWorkerOutput(Absolute(args[1])));return 0;}
  if(args.Length==3&&args[0]=="grant-scopes")return GrantScopes(args[1],args[2]);
  if(args.Length==3&&args[0]=="provision")return Provision(args[1],args[2]);
  if(args.Length==1&&args[0]=="accounts"){Console.WriteLine(Json.Serialize(Accounts()));return 0;}
  if(args.Length==1&&args[0]=="run-account"){string input=Console.In.ReadToEnd();if(input.Length>4*1024*1024)throw new Exception("Account request too large");return RunAccount(Json.Deserialize<Dictionary<string,object>>(input));}
  if(args.Length==2&&args[0]=="account-child")return AccountChild(args[1]);
  if(args.Length==1&&args[0]=="probe"){Console.WriteLine(Json.Serialize(new {schema="harbor.worker-probe/1",sid=WindowsIdentity.GetCurrent().User.Value,name=WindowsIdentity.GetCurrent().Name,elevated=Elevated(),jobObjects=true,appContainer=true}));return 0;}
  if(args.Length==1&&args[0]=="cleanup"){string input=Console.In.ReadToEnd();if(input.Length>16384)throw new Exception("Cleanup request too large");return Cleanup(Json.Deserialize<Dictionary<string,object>>(input));}
  if(args.Length==1&&args[0]=="run"){string input=Console.In.ReadToEnd();if(input.Length>4*1024*1024)throw new Exception("Worker request too large");return Run(Json.Deserialize<Dictionary<string,object>>(input));}
  throw new Exception("Unsupported worker operation");
 }catch(Exception error){if(args.Length==3&&args[0]=="provision")try{System.Windows.Forms.MessageBox.Show(error.Message,"Inferint setup could not complete",System.Windows.Forms.MessageBoxButtons.OK,System.Windows.Forms.MessageBoxIcon.Error);}catch{}Console.Error.WriteLine("Inferint worker: "+error.Message);return 125;}}
}
