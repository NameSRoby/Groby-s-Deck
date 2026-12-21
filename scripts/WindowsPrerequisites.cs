using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// Shared by the source bootstrap, release builder and standalone portable repair tool.
internal static class WindowsPrerequisites
{
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    internal static string Hash(Stream stream)
    {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    internal static string Hash(string file) { using (var input = File.OpenRead(file)) return Hash(input); }
    internal static T Read<T>(string file) { return Json.Deserialize<T>(File.ReadAllText(file)); }
    internal static void Commit(string temp, string target)
    {
        if (File.Exists(target)) File.Replace(temp, target, null);
        else File.Move(temp, target);
    }
    internal static void Fetch(string url, string file, string sha256)
    {
        if (File.Exists(file) && Hash(file) == sha256) return;
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        string part = file + "." + Guid.NewGuid().ToString("N") + ".part";
        Console.WriteLine("Downloading " + Path.GetFileName(file));
        try {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            using (var client = new WebClient()) {
                client.Headers[HttpRequestHeader.UserAgent] = "Grobys-Deck-Setup";
                for (int attempt = 0; ; attempt++) {
                    try { client.DownloadFile(url, part); break; }
                    catch (WebException) { if (attempt >= 2) throw; System.Threading.Thread.Sleep(1000); }
                }
            }
            if (Hash(part) != sha256) throw new InvalidDataException("Download checksum mismatch. Nothing was run.");
            Commit(part, file);
        } finally { File.Delete(part); }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct TrustFile {
        public uint Size;
        [MarshalAs(UnmanagedType.LPWStr)] public string Path;
        public IntPtr Handle, Subject;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct TrustData {
        public uint Size;
        public IntPtr Policy, Client;
        public uint UI, Revocation, Choice;
        public IntPtr File;
        public uint StateAction;
        public IntPtr State, Url;
        public uint Flags, Context;
        public IntPtr Settings;
    }
    [DllImport("wintrust.dll", ExactSpelling = true)]
    private static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);

    // Check Windows Authenticode policy and the signer. Offline installs use the
    // local trust cache. The manifest also pins the complete binary by SHA-256.
    internal static void VerifySigner(string path, string organization)
    {
        var file = new TrustFile { Size = (uint)Marshal.SizeOf(typeof(TrustFile)), Path = path };
        var action = new Guid("00AAC56B-CD44-11D0-8CC2-00C04FC295EE");
        var data = new TrustData { Size = (uint)Marshal.SizeOf(typeof(TrustData)), UI = 2,
            Choice = 1, Flags = 0x1000, File = Marshal.AllocHGlobal((int)file.Size) };
        try {
            Marshal.StructureToPtr(file, data.File, false);
            if (WinVerifyTrust(new IntPtr(-1), ref action, ref data) != 0)
                throw new InvalidDataException("Publisher signature verification failed. Nothing was run.");
            using (var certificate = X509Certificate.CreateFromSignedFile(path))
            using (var signer = new X509Certificate2(certificate))
                if (!Regex.IsMatch(signer.Subject, @"(?:^|,\s*)O=" + Regex.Escape(organization) + @"(?:,|$)"))
                    throw new InvalidDataException("Unexpected publisher. Nothing was run.");
        } finally {
            Marshal.DestroyStructure(data.File, typeof(TrustFile));
            Marshal.FreeHGlobal(data.File);
        }
    }

    internal sealed class Installer {
        public string file { get; set; }
        public string sha256 { get; set; }
        public string url { get; set; }
        public int minimumMajor { get; set; }
        public long size { get; set; }
    }
    private static bool Installed(int minimum)
    {
        const string key = @"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        foreach (var hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            foreach (var view in new[] { RegistryView.Registry32, RegistryView.Registry64 })
                using (var registry = RegistryKey.OpenBaseKey(hive, view))
                using (var client = registry.OpenSubKey(key)) {
                    Version version;
                    if (client != null && Version.TryParse(client.GetValue("pv") as string, out version)
                        && version.Major >= minimum) return true;
                }
        return false;
    }
    internal static int WebView(string root, string specFile, string mode)
    {
        var spec = Read<Dictionary<string,Installer>>(specFile)["webview2"];
        if (spec.minimumMajor < 114 || !Regex.IsMatch(spec.file, @"\A[A-Za-z0-9.-]+\.exe\z") ||
            !Regex.IsMatch(spec.sha256, @"\A[a-f0-9]{64}\z")) throw new InvalidDataException("Invalid WebView2 manifest.");
        bool restore = mode == "restore";
        if (!restore && mode != "verify" && Installed(spec.minimumMajor)) {
            Console.WriteLine("WebView2 is ready.");
            return 0;
        }
        if (mode == "check") return 2;
        string installer = Path.Combine(root, restore ? @"runtime\build\prerequisites" : @"optional-components\prerequisites", spec.file);
        if (restore) {
            if (new Uri(spec.url).GetLeftPart(UriPartial.Authority) != "https://msedge.sf.dl.delivery.mp.microsoft.com")
                throw new InvalidDataException("Invalid WebView2 package source.");
            Fetch(spec.url, installer, spec.sha256);
        }
        if (!File.Exists(installer) || Hash(installer) != spec.sha256 || new FileInfo(installer).Length != spec.size)
            throw new InvalidDataException("WebView2 installer missing or checksum mismatch. Extract the complete Windows ZIP.");
        VerifySigner(installer, "Microsoft Corporation");
        if (restore || mode == "verify") return 0;
        using (var child = Process.Start(new ProcessStartInfo(installer, "/silent /install") {
            UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden
        })) {
            child.WaitForExit();
            if (!Installed(spec.minimumMajor)) throw new InvalidOperationException("WebView2 setup failed (" + child.ExitCode + ").");
            return child.ExitCode == 3010 || child.ExitCode == 1641 ? 3010 : 0;
        }
    }

#if PORTABLE
    public static int Main(string[] args)
    {
        try {
            string scripts = AppDomain.CurrentDomain.BaseDirectory;
            string mode = args.Length == 0 ? "install" : args[0] == "--check" ? "check" : args[0] == "--verify" ? "verify" : "";
            if (mode == "") return 2;
            int result = WebView(Path.GetFullPath(Path.Combine(scripts, "..")), Path.Combine(scripts,"prerequisites.json"), mode);
            if (result == 3010) Console.WriteLine("Restart Windows to finish setup.");
            return result;
        } catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
    }
#endif
}
