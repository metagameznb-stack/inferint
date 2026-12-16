// Linux native-library preparation for the Kokoro TTS host. The sherpa-onnx
// C API ships as libsherpa-onnx-c-api.so inside the staged runtime directory;
// resolve it by absolute path so the host works regardless of loader defaults.
// The library's own dependencies (onnxruntime, espeak-ng) come from
// LD_LIBRARY_PATH set by the launcher (src/speech/native.cjs) or rpath.
using System;
using System.IO;
using System.Runtime.InteropServices;
partial class SpeechHost {
 const string Lib="libsherpa-onnx-c-api.so";
 static void PrepareRuntime(string directory){NativeLibrary.SetDllImportResolver(typeof(SpeechHost).Assembly,(name,assembly,search)=>name==Lib?NativeLibrary.Load(Path.Combine(directory,Lib)):IntPtr.Zero);}
}