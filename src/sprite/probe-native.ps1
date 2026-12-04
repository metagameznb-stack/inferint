param([Parameter(Mandatory=$true)][string]$RuntimeDirectory)
$ErrorActionPreference = 'Stop'
# Query the pinned runtime's own GGML device-memory API. No model is loaded.
# This covers Vulkan vendors without treating AdapterRAM as free dedicated VRAM.
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class InferintSpriteDevices {
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr LoadLibraryEx(string p, IntPtr f, uint flags);
  [DllImport("kernel32", CharSet=CharSet.Ansi, SetLastError=true)] static extern IntPtr GetProcAddress(IntPtr h, string n);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void LoadAll(IntPtr path);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate UIntPtr Count();
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate IntPtr Get(UIntPtr index);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate IntPtr Text(IntPtr device);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void Memory(IntPtr device, out UIntPtr free, out UIntPtr total);
  public class Device { public string id; public string name; public ulong? freeBytes; public ulong? totalBytes; public string source="Pinned GGML Vulkan device-memory query"; }
  static Delegate Fn(IntPtr a, IntPtr b, string name, Type type) {
    IntPtr f=GetProcAddress(a,name); if(f==IntPtr.Zero)f=GetProcAddress(b,name);
    if(f==IntPtr.Zero)throw new Exception("Missing pinned GGML export: "+name);
    return Marshal.GetDelegateForFunctionPointer(f,type);
  }
  public static Device[] Read(string directory) {
    directory=Path.GetFullPath(directory);
    var a=LoadLibraryEx(Path.Combine(directory,"ggml-base.dll"),IntPtr.Zero,0x1100);
    var b=LoadLibraryEx(Path.Combine(directory,"ggml.dll"),IntPtr.Zero,0x1100);
    if(a==IntPtr.Zero||b==IntPtr.Zero)throw new Exception("Could not load the prepared local GGML runtime");
    var load=(LoadAll)Fn(b,a,"ggml_backend_load_all_from_path",typeof(LoadAll));
    byte[] bytes=Encoding.UTF8.GetBytes(directory+"\0"); IntPtr p=Marshal.AllocHGlobal(bytes.Length);
    try { Marshal.Copy(bytes,0,p,bytes.Length); load(p); } finally { Marshal.FreeHGlobal(p); }
    var count=(Count)Fn(b,a,"ggml_backend_dev_count",typeof(Count));
    var get=(Get)Fn(b,a,"ggml_backend_dev_get",typeof(Get));
    var name=(Text)Fn(b,a,"ggml_backend_dev_name",typeof(Text));
    var description=(Text)Fn(b,a,"ggml_backend_dev_description",typeof(Text));
    var memory=(Memory)Fn(b,a,"ggml_backend_dev_memory",typeof(Memory));
    ulong n=count().ToUInt64(); if(n>64)throw new Exception("Invalid device inventory");
    var output=new List<Device>();
    for(ulong i=0;i<n;i++) {
      var d=get(new UIntPtr(i));string id=Marshal.PtrToStringAnsi(name(d));
      if(!id.StartsWith("Vulkan",StringComparison.OrdinalIgnoreCase))continue;
      UIntPtr free,total;memory(d,out free,out total);ulong f=free.ToUInt64(),t=total.ToUInt64();
      output.Add(new Device {id=id,name=Marshal.PtrToStringAnsi(description(d)),freeBytes=t>0&&f<=t?(ulong?)f:null,totalBytes=t>0?(ulong?)t:null});
    }
    return output.ToArray();
  }
}
'@
ConvertTo-Json -InputObject @([InferintSpriteDevices]::Read($RuntimeDirectory)) -Compress
