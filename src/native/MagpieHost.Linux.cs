// Linux native-library preparation for the Magpie TTS host. The NeMo-Speech.cpp
// 0.3.0 Linux runtime ships libnemo_speech_tts.so and its GGML/llama.cpp
// dependencies in the archive's lib/ directory, not next to the bin/ ASR
// executable; resolve the library by absolute path across the candidate
// locations. Its RPATH ($ORIGIN:$ORIGIN/../lib) then resolves dependencies.
using System;
using System.IO;
using System.Runtime.InteropServices;
partial class MagpieHost {
 const string Lib="libnemo_speech_tts.so";
 static void PrepareRuntime(string directory){NativeLibrary.SetDllImportResolver(typeof(MagpieHost).Assembly,(name,assembly,search)=>{
  if(name!=Lib)return IntPtr.Zero;
  foreach(var candidate in new[]{Path.Combine(directory,Lib),Path.Combine(directory,"..","lib",Lib),Path.Combine(directory,"..","lib64",Lib)})
   if(File.Exists(candidate))return NativeLibrary.Load(Path.GetFullPath(candidate));
  return NativeLibrary.Load(Lib);});}
}