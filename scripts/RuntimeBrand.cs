using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
namespace Groby {
  public static class RuntimeBrand {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr BeginUpdateResource(string path, bool delete);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateResource(IntPtr handle, IntPtr type, IntPtr name, ushort language, byte[] data, uint size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool EndUpdateResource(IntPtr handle, bool discard);
    static byte[] Wide(string text) { return Encoding.Unicode.GetBytes(text + "\0"); }
    static void Align(BinaryWriter w) { while (w.BaseStream.Position % 4 != 0) w.Write((byte)0); }
    static byte[] Block(string key, ushort type, byte[] value, params byte[][] children) {
      using (var s = new MemoryStream()) using (var w = new BinaryWriter(s)) {
        w.Write((ushort)0); w.Write((ushort)(type == 1 ? value.Length / 2 : value.Length)); w.Write(type);
        w.Write(Wide(key)); Align(w); w.Write(value);
        foreach (var child in children) { Align(w); w.Write(child); }
        var length = s.Length; s.Position = 0; w.Write(checked((ushort)length)); return s.ToArray();
      }
    }
    public static void Apply(string path) {
      var info = FileVersionInfo.GetVersionInfo(path);
      byte[] fixedInfo;
      using (var s = new MemoryStream()) using (var w = new BinaryWriter(s)) {
        w.Write(0xFEEF04BDu); w.Write(0x10000u);
        var hi = ((uint)info.FileMajorPart << 16) | (uint)info.FileMinorPart;
        var lo = ((uint)info.FileBuildPart << 16) | (uint)info.FilePrivatePart;
        w.Write(hi); w.Write(lo); w.Write(hi); w.Write(lo);
        w.Write(0x3Fu); w.Write(0u); w.Write(0x40004u); w.Write(1u); w.Write(0u); w.Write(0u); w.Write(0u);
        fixedInfo = s.ToArray();
      }
      var strings = Block("040904B0", 1, new byte[0],
        Block("FileDescription", 1, Wide("Grobys Deck Runtime")),
        Block("ProductName", 1, Wide("Groby’s Deck")),
        Block("CompanyName", 1, Wide("NameSRoby")),
        Block("OriginalFilename", 1, Wide("Grobys-Deck-Node.exe")),
        Block("InternalName", 1, Wide("Grobys Deck Runtime")),
        Block("FileVersion", 1, Wide(info.FileVersion ?? "")),
        Block("ProductVersion", 1, Wide(info.ProductVersion ?? "")),
        Block("LegalCopyright", 1, Wide(info.LegalCopyright ?? "")),
        Block("Comments", 1, Wide("Node.js runtime distributed with Groby’s Deck. See NODE-LICENSE.txt.")));
      var resource = Block("VS_VERSION_INFO", 0, fixedInfo,
        Block("StringFileInfo", 1, new byte[0], strings),
        Block("VarFileInfo", 1, new byte[0], Block("Translation", 0, new byte[]{9,4,176,4})));
      var handle = BeginUpdateResource(path, false);
      if (handle == IntPtr.Zero) throw new Win32Exception();
      bool commit = false;
      try {
        if (!UpdateResource(handle, new IntPtr(16), new IntPtr(1), 1033, resource, (uint)resource.Length)) throw new Win32Exception();
        commit = true;
      } finally { if (!EndUpdateResource(handle, !commit)) throw new Win32Exception(); }
    }
  }
}
