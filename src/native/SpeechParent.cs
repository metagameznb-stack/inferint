using System;using System.Diagnostics;using System.Threading;
static class SpeechParent {
 public static void Watch(int pid){if(pid<=0)throw new Exception("Speech parent is unavailable");Process parent=Process.GetProcessById(pid);if(parent.HasExited)throw new Exception("Speech parent has exited");var guard=new Thread(delegate(){try{while(!parent.HasExited)Thread.Sleep(250);}catch{}Environment.Exit(1);});guard.IsBackground=true;guard.Start();}
}
