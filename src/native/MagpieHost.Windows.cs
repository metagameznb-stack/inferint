// Windows native-library preparation for the Magpie TTS host. NeMo-Speech.cpp
// 0.3.0 ships nemo_speech_tts.dll (and sibling DLLs) inside the staged runtime
// directory; SetDllDirectory makes the loader find them there.
using System;
using System.Runtime.InteropServices;
partial class MagpieHost {
 const string Lib="nemo_speech_tts.dll";
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool SetDllDirectory(string value);
 static void PrepareRuntime(string directory){SetDllDirectory(directory);}
}