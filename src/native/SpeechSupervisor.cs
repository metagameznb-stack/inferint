using System;using System.Collections.Generic;using System.Diagnostics;using System.Runtime.InteropServices;using System.Text;using System.Web.Script.Serialization;
// Own the native server in a kill-on-close Job Object. Parent stdin EOF ends it.
class SpeechSupervisor {
 [StructLayout(LayoutKind.Sequential)] struct Basic {public long processTime,jobTime;public uint flags;public UIntPtr minWorking,maxWorking;public uint active;public UIntPtr affinity;public uint priority,scheduling;}
 [StructLayout(LayoutKind.Sequential)] struct Io {public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes;}
 [StructLayout(LayoutKind.Sequential)] struct Limits {public Basic basic;public Io io;public UIntPtr processMemory,jobMemory,peakProcess,peakJob;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int info,ref Limits value,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 static string Quote(string s){var b=new StringBuilder("\"");int slashes=0;foreach(char c in s){if(c=='\\'){slashes++;continue;}if(c=='\"'){b.Append('\\',slashes*2+1);b.Append(c);}else{b.Append('\\',slashes);b.Append(c);}slashes=0;}b.Append('\\',slashes*2);return b.Append('"').ToString();}
 static int Main(){IntPtr job=IntPtr.Zero;Process child=null;Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);try{
  string line=Console.ReadLine();if(line==null||line.Length>32768)throw new Exception("Invalid server launch");var json=new JavaScriptSerializer();var row=json.Deserialize<Dictionary<string,object>>(line);string executable=Convert.ToString(row["executable"]);var raw=(System.Collections.IEnumerable)row["args"];var args=new List<string>();foreach(object item in raw)args.Add(Quote(Convert.ToString(item)));
  job=CreateJobObject(IntPtr.Zero,null);Limits limits=new Limits();limits.basic.flags=0x2000;if(job==IntPtr.Zero||!SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(Limits))))throw new Exception("Speech process supervision is unavailable");
  child=new Process {StartInfo=new ProcessStartInfo(executable,String.Join(" ",args.ToArray())) {WorkingDirectory=System.IO.Path.GetDirectoryName(executable),UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true}};
  child.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){};child.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null)Console.Error.WriteLine(e.Data);};child.Start();if(!AssignProcessToJobObject(job,child.Handle)){child.Kill();throw new Exception("Could not bind owned speech process");}child.BeginOutputReadLine();child.BeginErrorReadLine();Console.Out.WriteLine(json.Serialize(new {pid=child.Id}));Console.Out.Flush();
  child.EnableRaisingEvents=true;child.Exited+=delegate{Environment.Exit(child.ExitCode);};while(Console.ReadLine()!=null){}return 0;
 }catch(Exception error){Console.Error.WriteLine(error.Message);return 1;}finally{if(job!=IntPtr.Zero)CloseHandle(job);if(child!=null)child.Dispose();}}
}
