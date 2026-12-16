// Windows native-library preparation for the Kokoro TTS host. The sherpa-onnx
// C API ships as sherpa-onnx-c-api.dll inside the staged runtime directory;
// SetDllDirectory makes the loader find it (and its sibling DLLs) there.
using System;
using System.Runtime.InteropServices;
partial class SpeechHost {
 const string Lib="sherpa-onnx-c-api.dll";
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool SetDllDirectory(string path);
 static void PrepareRuntime(string directory){if(!SetDllDirectory(directory))throw new Exception("Invalid native runtime directory");}
}