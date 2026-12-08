// The same synthetic probe is compiled against the legacy serializer to capture
// golden bytes, then against the worker's .NET 10 codec on both operating systems.
using System;
using System.Text;
using System.Web.Script.Serialization;
class WorkerCodecProbe {
  public static int Main(){Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);Console.Out.NewLine="\r\n";var json=new JavaScriptSerializer {MaxJsonLength=64*1024*1024};string line;while((line=Console.ReadLine())!=null)Console.WriteLine(json.Serialize(json.Deserialize<object>(line)));return 0;}
}
