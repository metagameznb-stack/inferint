// Linux native-library preparation for the Magpie TTS host. NeMo-Speech.cpp
// 0.3.0 ships libnemo_speech_tts.so inside the staged runtime directory;
// resolve it by absolute path. Its dependencies (GGML/llama.cpp shared libs)
// come from LD_LIBRARY_PATH set by the launcher or rpath.
using System;
using System.IO;
using System.Runtime.InteropServices;
partial class MagpieHost {
 const string Lib="libnemo_speech_tts.so";
 static void PrepareRuntime(string directory){NativeLibrary.SetDllImportResolver(typeof(MagpieHost).Assembly,(name,assembly,search)=>name==Lib?NativeLibrary.Load(Path.Combine(directory,Lib)):IntPtr.Zero);}
}