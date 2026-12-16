// Linux speech supervisor: same stdin/stdout protocol as the Windows Job Object
// supervisor (read one {executable,args} line, spawn the owned server, print
// {"pid":N}, end when stdin reaches EOF). Containment without Job Objects:
// kill the child when stdin EOFs, when this process exits, or when the child
// exits (propagate its code). Argument quoting uses ProcessStartInfo.ArgumentList
// instead of the Windows command-line quoting rules.
using System;using System.Collections.Generic;using System.Diagnostics;using System.IO;using System.Text;using System.Web.Script.Serialization;
class SpeechSupervisor {
 static int Main(){
  Process child=null;Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);try{
   string line=Console.ReadLine();if(line==null||line.Length>32768)throw new Exception("Invalid server launch");var json=new JavaScriptSerializer();var row=json.Deserialize<Dictionary<string,object>>(line);string executable=Convert.ToString(row["executable"]);
   var info=new ProcessStartInfo(executable){WorkingDirectory=Path.GetDirectoryName(executable),UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
   var raw=(System.Collections.IEnumerable)row["args"];foreach(object item in raw)info.ArgumentList.Add(Convert.ToString(item));
   child=new Process{StartInfo=info};
   child.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){};child.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null)Console.Error.WriteLine(e.Data);};
   child.Start();
   child.BeginOutputReadLine();child.BeginErrorReadLine();
   Console.Out.WriteLine(json.Serialize(new {pid=child.Id}));Console.Out.Flush();
   child.EnableRaisingEvents=true;child.Exited+=delegate{Environment.Exit(child.ExitCode);};
   AppDomain.CurrentDomain.ProcessExit+=delegate{try{if(!child.HasExited)child.Kill();}catch{}};
   while(Console.ReadLine()!=null){}
   return 0;
  }catch(Exception error){Console.Error.WriteLine(error.Message);return 1;}finally{if(child!=null){try{if(!child.HasExited)child.Kill();}catch{}child.Dispose();}}}
}