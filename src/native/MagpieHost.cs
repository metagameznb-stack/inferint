// Native TTS ABI from NVIDIA NeMo-Speech.cpp 0.3.0 (Apache-2.0).
// Platform partials (MagpieHost.Windows.cs / MagpieHost.Linux.cs) own the native
// library name and directory preparation; the wire protocol is unchanged.
using System;using System.Collections.Generic;using System.Diagnostics;using System.Runtime.InteropServices;using System.Text;using System.Web.Script.Serialization;
partial class MagpieHost {
 [StructLayout(LayoutKind.Sequential)] struct Model {public UIntPtr size;public IntPtr magpie,codec,tokenizer,normalizer;}
 [StructLayout(LayoutKind.Sequential)] struct Runtime {public UIntPtr size;public int speaker,threads,codecThreads,seed,steps,topK,chunkFrames,queue,history,future,window;public float temperature;public byte overrideTemperature;public float cfg;public byte overrideCfg;public byte useCfg;public byte local;public byte kv;public byte stateful;public byte codecCpu;public byte flush;public byte verbose;public int ltBackend,samplingBackend,uma,longform;public byte fp32;}
 [StructLayout(LayoutKind.Sequential)] struct Config {public UIntPtr size;public IntPtr model,runtime,language,voice;}
 [StructLayout(LayoutKind.Sequential)] struct Options {public UIntPtr size;public IntPtr id,language;public int speaker,seed,steps,topK;public float temperature;public byte overrideTemperature;public float cfg;public byte overrideCfg;public IntPtr voice;public int sampleRate;}
 [UnmanagedFunctionPointer(CallingConvention.Cdecl)] [return:MarshalAs(UnmanagedType.I1)] delegate bool Callback(IntPtr bytes,UIntPtr n,IntPtr user);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern Runtime nemo_speech_tts_runtime_config_default();
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern Options nemo_speech_tts_synthesis_options_default();
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int nemo_speech_tts_create(ref Config config,out IntPtr synthesizer);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern void nemo_speech_tts_destroy(IntPtr synthesizer);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int nemo_speech_tts_sample_rate(IntPtr synthesizer);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int nemo_speech_tts_speaker_count(IntPtr synthesizer);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern int nemo_speech_tts_synthesize_text(IntPtr synthesizer,ref Options options,IntPtr text,Callback callback,IntPtr user,IntPtr stats);
 [DllImport(Lib,CallingConvention=CallingConvention.Cdecl)] static extern IntPtr nemo_speech_tts_last_error();
 static JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=65536};static List<IntPtr> memory=new List<IntPtr>();
 static IntPtr Utf8(string value){byte[] bytes=Encoding.UTF8.GetBytes(value+"\0");IntPtr p=Marshal.AllocHGlobal(bytes.Length);Marshal.Copy(bytes,0,p,bytes.Length);memory.Add(p);return p;}
 static IntPtr Struct(object value){IntPtr p=Marshal.AllocHGlobal(Marshal.SizeOf(value));Marshal.StructureToPtr(value,p,false);memory.Add(p);return p;}
 static UIntPtr Size(Type t){return new UIntPtr((uint)Marshal.SizeOf(t));}static void Send(object row){Console.Out.WriteLine(Json.Serialize(row));Console.Out.Flush();}
 static int Main(){IntPtr engine=IntPtr.Zero;Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);
  try{string line=Console.ReadLine();if(line==null||line.Length>32768)throw new Exception("Invalid synthesis configuration");var row=Json.Deserialize<Dictionary<string,object>>(line);SpeechParent.Watch(Convert.ToInt32(row["parentPid"]));PrepareRuntime(Convert.ToString(row["runtime"]));
   Model model=new Model {size=Size(typeof(Model)),magpie=Utf8(Convert.ToString(row["model"])),codec=Utf8(Convert.ToString(row["codec"])),tokenizer=Utf8(Convert.ToString(row["tokenizer"]))};
   Runtime runtime=nemo_speech_tts_runtime_config_default();runtime.threads=Convert.ToInt32(row["threads"]);runtime.codecThreads=runtime.threads;runtime.verbose=0;runtime.ltBackend=row.ContainsKey("compute")&&Convert.ToString(row["compute"])=="cuda"?2:1;runtime.samplingBackend=runtime.ltBackend;
   Config config=new Config {size=Size(typeof(Config)),model=Struct(model),runtime=Struct(runtime),language=Utf8(Convert.ToString(row["language"]))};
   if(nemo_speech_tts_create(ref config,out engine)!=0)throw new Exception(Marshal.PtrToStringAnsi(nemo_speech_tts_last_error()));
   int rate=nemo_speech_tts_sample_rate(engine),speakers=nemo_speech_tts_speaker_count(engine);Send(new {type="ready",sampleRate=rate,speakers=speakers});
   while((line=Console.ReadLine())!=null){if(line.Length>32768)throw new Exception("Synthesis request too large");var req=Json.Deserialize<Dictionary<string,object>>(line);string id=Convert.ToString(req["id"]),text=Convert.ToString(req["text"]);int speaker=Convert.ToInt32(req["speaker"]);if(text.Length<1||text.Length>1200||speaker<0||speaker>=speakers)throw new Exception("Invalid synthesis request");
    Options options=nemo_speech_tts_synthesis_options_default();options.speaker=speaker;var watch=Stopwatch.StartNew();long total=0;int sequence=0;double first=-1;
    Callback callback=delegate(IntPtr p,UIntPtr length,IntPtr user){ulong count=length.ToUInt64();if(count>(ulong)(rate*240)||total+(long)count>rate*240L)return false;if(first<0)first=watch.Elapsed.TotalMilliseconds;for(ulong at=0;at<count;at+=8192){int n=(int)Math.Min(8192UL,count-at);byte[] pcm=new byte[n];Marshal.Copy(IntPtr.Add(p,(int)at),pcm,0,n);Send(new {type="audio",id=id,sequence=sequence++,sampleRate=rate,data=Convert.ToBase64String(pcm)});}total+=(long)count;return true;};
    IntPtr input=Utf8(text);int status=nemo_speech_tts_synthesize_text(engine,ref options,input,callback,IntPtr.Zero,IntPtr.Zero);GC.KeepAlive(callback);if(status!=0)throw new Exception(Marshal.PtrToStringAnsi(nemo_speech_tts_last_error()));
    Send(new {type="done",id=id,samples=total/2,sampleRate=rate,firstAudioMs=first,wallMs=watch.Elapsed.TotalMilliseconds});Marshal.FreeHGlobal(input);memory.Remove(input);
   }return 0;
  }catch(Exception e){Send(new {type="error",message=e.Message});return 1;}finally{if(engine!=IntPtr.Zero)nemo_speech_tts_destroy(engine);foreach(IntPtr p in memory)Marshal.FreeHGlobal(p);}
 }
}
