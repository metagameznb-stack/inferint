// C ABI layout follows sherpa-onnx 2.0.1 c-api.h (Apache-2.0, k2-fsa).
// Persistent CPU synthesis worker. stdout is bounded JSON/PCM; diagnostics use stderr.
// Platform partials (SpeechHost.Windows.cs / SpeechHost.Linux.cs) own the native
// library name and directory preparation; the wire protocol below is unchanged.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
partial class SpeechHost {
 [StructLayout(LayoutKind.Sequential)] struct Vits {public IntPtr model,lexicon,tokens,data;public float noise,noiseW,length;public IntPtr dict;}
 [StructLayout(LayoutKind.Sequential)] struct Matcha {public IntPtr model,vocoder,lexicon,tokens,data;public float noise,length;public IntPtr dict;}
 [StructLayout(LayoutKind.Sequential)] struct Kokoro {public IntPtr model,voices,tokens,data;public float length;public IntPtr dict,lexicon,lang;}
 [StructLayout(LayoutKind.Sequential)] struct Kitten {public IntPtr model,voices,tokens,data;public float length;public IntPtr lexicon;}
 [StructLayout(LayoutKind.Sequential)] struct Zip {public IntPtr tokens,encoder,decoder,vocoder,data,lexicon;public float feat,t,rms,guidance;}
 [StructLayout(LayoutKind.Sequential)] struct Pocket {public IntPtr flow,main,encoder,decoder,text,vocab,scores;public int cache;}
 [StructLayout(LayoutKind.Sequential)] struct Super {public IntPtr duration,text,vector,vocoder,json,unicode,style;}
 [StructLayout(LayoutKind.Sequential)] struct Model {public Vits vits;public int threads,debug;public IntPtr provider;public Matcha matcha;public Kokoro kokoro;public Kitten kitten;public Zip zip;public Pocket pocket;public Super super;}
 [StructLayout(LayoutKind.Sequential)] struct Config {public Model model;public IntPtr fsts;public int sentences;public IntPtr fars;public float silence;}
 [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int Callback(IntPtr samples,int count);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern IntPtr SherpaOnnxCreateOfflineTts(ref Config config);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern void SherpaOnnxDestroyOfflineTts(IntPtr tts);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int SherpaOnnxOfflineTtsSampleRate(IntPtr tts);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int SherpaOnnxOfflineTtsNumSpeakers(IntPtr tts);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern IntPtr SherpaOnnxOfflineTtsGenerateWithCallback(IntPtr tts,IntPtr text,int speaker,float speed,Callback callback);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern void SherpaOnnxDestroyOfflineTtsGeneratedAudio(IntPtr audio);
 static JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=65536};
 static List<IntPtr> Strings=new List<IntPtr>();
 static IntPtr Utf8(string value){byte[] data=Encoding.UTF8.GetBytes((value??"")+"\0");IntPtr p=Marshal.AllocHGlobal(data.Length);Marshal.Copy(data,0,p,data.Length);Strings.Add(p);return p;}
 static string Str(Dictionary<string,object> row,string key,string fallback=""){object value;return row.TryGetValue(key,out value)?Convert.ToString(value):fallback;}
 static void Send(object value){Console.Out.WriteLine(Json.Serialize(value));Console.Out.Flush();}
 static int Main(){IntPtr tts=IntPtr.Zero;Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);
  try{
   string first=Console.ReadLine();if(first==null||first.Length>32768)throw new Exception("Invalid worker configuration");
   var row=Json.Deserialize<Dictionary<string,object>>(first);SpeechParent.Watch(Convert.ToInt32(row["parentPid"]));string runtime=Str(row,"runtime"),root=Str(row,"root");
   if(!Path.IsPathRooted(runtime)||!Path.IsPathRooted(root))throw new Exception("Invalid native runtime directory");
  PrepareRuntime(runtime);
   Config config=new Config();config.model.threads=Convert.ToInt32(row["threads"]);if(config.model.threads<1||config.model.threads>8)throw new Exception("Invalid thread count");
   config.model.provider=Utf8("cpu");config.model.kokoro.model=Utf8(Path.Combine(root,Str(row,"modelFile","model.onnx")));config.model.kokoro.voices=Utf8(Path.Combine(root,"voices.bin"));config.model.kokoro.tokens=Utf8(Path.Combine(root,"tokens.txt"));config.model.kokoro.data=Utf8(Path.Combine(root,"espeak-ng-data"));config.model.kokoro.lexicon=Utf8(Path.Combine(root,"lexicon-us-en.txt"));config.model.kokoro.lang=Utf8(Str(row,"language","en-us"));config.model.kokoro.length=1;config.sentences=1;config.silence=1;
   tts=SherpaOnnxCreateOfflineTts(ref config);if(tts==IntPtr.Zero)throw new Exception("TTS model could not initialize");
   int rate=SherpaOnnxOfflineTtsSampleRate(tts),speakers=SherpaOnnxOfflineTtsNumSpeakers(tts);Send(new {type="ready",sampleRate=rate,speakers=speakers});
   string line;while((line=Console.ReadLine())!=null){
    if(line.Length>32768)throw new Exception("Worker request exceeds limit");var request=Json.Deserialize<Dictionary<string,object>>(line);string id=Str(request,"id"),text=Str(request,"text");int speaker=Convert.ToInt32(request["speaker"]);float speed=Convert.ToSingle(request["speed"]);
    if(id.Length>80||text.Length<1||text.Length>1200||speaker<0||speaker>=speakers||speed<0.5||speed>2)throw new Exception("Invalid synthesis request");
    var watch=Stopwatch.StartNew();long samples=0;double firstMs=-1;int sequence=0;
    Callback callback=delegate(IntPtr ptr,int count){
     if(count<0||count>rate*120)return 0;if(firstMs<0)firstMs=watch.Elapsed.TotalMilliseconds;
     if(samples+count>rate*120)return 0;
     float[] values=new float[count];Marshal.Copy(ptr,values,0,count);samples+=count;
     for(int at=0;at<count;at+=4096){int n=Math.Min(4096,count-at);byte[] pcm=new byte[n*2];for(int i=0;i<n;i++){float v=values[at+i];if(float.IsNaN(v)||float.IsInfinity(v))v=0;short s=(short)Math.Round(Math.Max(-1,Math.Min(1,v))*32767);pcm[2*i]=(byte)(s&255);pcm[2*i+1]=(byte)((s>>8)&255);}Send(new {type="audio",id=id,sequence=sequence++,sampleRate=rate,data=Convert.ToBase64String(pcm)});}return 1;
    };
    IntPtr input=Utf8(text),audio=SherpaOnnxOfflineTtsGenerateWithCallback(tts,input,speaker,speed,callback);
    if(audio==IntPtr.Zero)throw new Exception("TTS generation failed");SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio);GC.KeepAlive(callback);
    Send(new {type="done",id=id,samples=samples,sampleRate=rate,firstAudioMs=firstMs,wallMs=watch.Elapsed.TotalMilliseconds});
    Marshal.FreeHGlobal(input);Strings.Remove(input);
   }return 0;
  }catch(Exception error){Send(new {type="error",message=error.Message});return 1;}
  finally{if(tts!=IntPtr.Zero)SherpaOnnxDestroyOfflineTts(tts);foreach(IntPtr p in Strings)Marshal.FreeHGlobal(p);}
 }
}
