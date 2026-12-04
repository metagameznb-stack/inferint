// Native setup dialogs do not require the Windows Desktop/WinForms runtime.
// Keep the existing account confirmation/error UI on Windows only.
using System;
using System.Runtime.InteropServices;
namespace System.Windows.Forms {
  public enum MessageBoxButtons:uint {OK=0,OKCancel=1}
  public enum MessageBoxIcon:uint {Error=0x10,Warning=0x30}
  public enum DialogResult {OK=1,Cancel=2}
  public static class MessageBox {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int MessageBoxW(IntPtr owner,string text,string title,uint type);
    public static DialogResult Show(string text,string title,MessageBoxButtons buttons,MessageBoxIcon icon){return (DialogResult)MessageBoxW(IntPtr.Zero,text,title,(uint)buttons|(uint)icon);}
  }
}
