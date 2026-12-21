using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

// Both entry points start in the checkout root, independent of the caller's directory.
internal static class WindowsSetup
{
    private static readonly string Root = Directory.GetCurrentDirectory();
    private const string Host = "Groby's Deck.exe";
    private const string Desktop = @"desktop\windows-host\";
    private const string Runtime = @"runtime\Grobys-Deck-Node.exe";
    private const string Cache = @"runtime\source-setup";
    private const string Sdk = @"runtime\desktop";
    private const string Prerequisites = Desktop + "prerequisites.json";
    private static readonly string[] Sources = {
        "GrobyDeckHost", "DashboardWindow", "DesktopPolicy", "DesktopBrowserActions", "YoutubeWatchPane",
        "MediaSessionWorker", "DeckInput", "WindowsCommands", "PrivateNetwork", "UpdateTransaction"
    };
    private static readonly string[] Libraries = { "NAudio.Core.dll", "NAudio.Wasapi.dll" };
    private static readonly string[] Audio = { @"scripts\windows-audio-control.cs", @"scripts\windows-soundboard.cs" };
    private static readonly string[] BuildInputs = Sources.Select(name => Desktop + name + ".cs").Concat(Audio)
        .Concat(Libraries.Select(name => @"integrations\soundboard\vendor\" + name))
        .Concat(new[] { Desktop + "webview2-sdk.json", Desktop + "app.manifest", @"assets\Grobys-Deck.ico",
            @"scripts\WindowsSetup.cs", @"scripts\WindowsPrerequisites.cs", @"scripts\windows-tools.rsp" }).ToArray();

    private sealed class Package {
        public string version { get; set; }
        public string asset { get; set; }
        public string sha256 { get; set; }
        public Dictionary<string,Library> files { get; set; }
    }
    private sealed class Library {
        public string entry { get; set; }
        public string sha256 { get; set; }
    }
    private static string Option(string[] args, string name, string fallback)
    {
        int index = Array.IndexOf(args, name);
        return index == -1 ? fallback : args[index+1];
    }
    private static string Quote(string value)
    {
        if (value.Contains("\"")) throw new ArgumentException("Unexpected quote in argument.");
        return "\"" + value + "\"";
    }
    private static int Run(string command, params string[] args)
    {
        using (var child = Process.Start(new ProcessStartInfo(Path.GetFullPath(command),String.Join(" ",args.Select(Quote))) {
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true
        })) {
            child.WaitForExit();
            return child.ExitCode;
        }
    }

    private static Package RestoreSdk()
    {
        var spec = WindowsPrerequisites.Read<Package>(Desktop + "webview2-sdk.json");
        if (!Regex.IsMatch(spec.version, @"\A\d+(\.\d+){3}\z") || spec.files.Count == 0 ||
            spec.files.Keys.Any(file => file != Path.GetFileName(file))) throw new InvalidDataException("Invalid WebView2 SDK manifest.");
        Directory.CreateDirectory(Sdk);
        if (spec.files.All(pair => File.Exists(Sdk + "\\" + pair.Key) &&
            WindowsPrerequisites.Hash(Sdk + "\\" + pair.Key) == pair.Value.sha256)) return spec;
        string package = Path.Combine(@"runtime\build\webview2-sdk",spec.version,"microsoft.web.webview2.nupkg");
        WindowsPrerequisites.Fetch("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/" + spec.version +
            "/microsoft.web.webview2." + spec.version + ".nupkg",package,spec.sha256);
        using (var zip = ZipFile.OpenRead(package)) {
            foreach (var pair in spec.files) {
                string file = Path.Combine(Sdk,pair.Key);
                if (File.Exists(file) && WindowsPrerequisites.Hash(file) == pair.Value.sha256) continue;
                string temp = file + "." + Guid.NewGuid().ToString("N");
                try {
                    zip.GetEntry(pair.Value.entry).ExtractToFile(temp);
                    if (WindowsPrerequisites.Hash(temp) != pair.Value.sha256) throw new InvalidDataException("WebView2 file checksum mismatch.");
                    WindowsPrerequisites.Commit(temp,file);
                } finally { File.Delete(temp); }
            }
        }
        return spec;
    }

    private static void Build(string output)
    {
        var spec = RestoreSdk();
        string destination = Path.GetDirectoryName(Path.GetFullPath(output));
        Directory.CreateDirectory(destination);
        string temporary = Path.Combine(destination, "host-" + Guid.NewGuid().ToString("N") + ".exe");
        var args = new List<string> {
            "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/warnaserror+", "/define:WINDOWS_NATIVE",
            "/out:" + temporary, "/win32manifest:" + Desktop + "app.manifest", @"/win32icon:assets\Grobys-Deck.ico"
        };
        foreach (var name in new[] { "System", "System.Core", "System.Drawing", "System.Windows.Forms", "System.Web.Extensions",
            "System.Runtime.InteropServices.WindowsRuntime", "System.Runtime", "System.Security", "System.IO.Compression",
            "System.IO.Compression.FileSystem", "Microsoft.CSharp", "netstandard" })
            args.Add("/reference:" + name + ".dll");
        foreach (var name in new[] { "Foundation", "Media", "Storage", "Management", "ApplicationModel", "System" })
            args.Add("/reference:" + Path.Combine(Environment.SystemDirectory, @"WinMetadata\Windows." + name + ".winmd"));
        foreach (var name in Libraries) args.Add(@"/reference:integrations\soundboard\vendor\" + name);
        foreach (var name in new[] { "Core", "WinForms" }) args.Add("/reference:" + Sdk + @"\Microsoft.Web.WebView2." + name + ".dll");
        args.AddRange(Sources.Select(name => Desktop + name + ".cs"));
        args.AddRange(Audio);
        string compiler = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),@"Microsoft.NET\Framework64\v4.0.30319\csc.exe");
        try {
            if (Run(compiler,args.ToArray()) != 0) throw new InvalidOperationException("Windows host compilation failed.");
            string deps = Path.Combine(destination,Sdk);
            if (!String.Equals(deps,Path.GetFullPath(Sdk),StringComparison.OrdinalIgnoreCase)) {
                Directory.CreateDirectory(deps);
                foreach (string file in spec.files.Keys) File.Copy(Path.Combine(Sdk,file),Path.Combine(deps,file),true);
            }
            WindowsPrerequisites.Commit(temporary,output);
        } finally { File.Delete(temporary); }
        Console.WriteLine("Built " + output);
    }

    private static void Extract(string archive, string stage)
    {
        var allowed = new Regex(@"\A(?:node_modules/|optional-components/(?:prerequisites|feature-packages/(?:song-request|twitch-integration))/|runtime/(?:Grobys-Deck-Node\.exe|music-to-light/cargo/release/groby-audio-probe\.exe|NODE-LICENSE\.txt|desktop/(?:Microsoft\.Web\.WebView2\.(?:Core|WinForms)\.dll|WebView2Loader\.dll|LICENSE\.WebView2\.txt))\z|package-lock\.json\z)");
        using (var zip = ZipFile.OpenRead(archive)) {
            foreach (var entry in zip.Entries) {
                string name = entry.FullName.Replace('\\','/');
                if (name.StartsWith("./")) name = name.Substring(2);
                if (!allowed.IsMatch(name) || name.EndsWith("/")) continue;
                if (name.Contains(":") || name.Split('/').Any(p => p == "" || p.EndsWith(".") || p.EndsWith(" ")))
                    throw new InvalidDataException("Unsafe archive entry.");
                string file = Path.GetFullPath(Path.Combine(stage,name));
                if (!file.StartsWith(stage + "\\",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Unsafe archive path.");
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                entry.ExtractToFile(file);
            }
        }
    }

    private static void RestoreRuntime(string offline)
    {
        var spec = WindowsPrerequisites.Read<Package>(@"scripts\source-runtime.json");
        string prefix = "Grobys-Deck-Windows-v" + spec.version;
        if (!Regex.IsMatch(spec.version,@"\A\d+\.\d+(?:\.\d+)?[a-z]?\z") ||
            (spec.asset != prefix + ".zip" && spec.asset != prefix + "-fresh-pc.zip") ||
            !Regex.IsMatch(spec.sha256,@"\A[a-f0-9]{64}\z")) throw new InvalidDataException("Invalid source runtime manifest.");
        Directory.CreateDirectory(Cache);
        string stamp = Path.Combine(Cache,"ready.json");
        string lockHash = WindowsPrerequisites.Hash("package-lock.json");
        const string verify = @"scripts\verify-source-runtime.js";
        if (offline == "" && File.Exists(Runtime) && File.Exists(stamp)) {
            try {
                var state = WindowsPrerequisites.Read<Dictionary<string,string>>(stamp);
                if (state["archive"] == spec.sha256 && String.Equals(state["lock"],lockHash,StringComparison.OrdinalIgnoreCase)
                    && Run(Runtime,verify,Root,Root) == 0) return;
            } catch (Exception) { Console.WriteLine("Restoring the pinned runtime."); }
        }
        string archive = offline == "" ? Path.Combine(Cache,spec.asset) : Path.GetFullPath(offline);
        if (offline == "") WindowsPrerequisites.Fetch("https://github.com/NameSRoby/Groby-s-Deck/releases/download/v" +
            spec.version + "/" + spec.asset,archive,spec.sha256);
        string stage = Path.Combine(Path.GetTempPath(),"groby-" + Guid.NewGuid().ToString("N").Substring(0,16));
        Directory.CreateDirectory(stage);
        try {
            using (var input = File.OpenRead(archive)) {
                if (WindowsPrerequisites.Hash(input) != spec.sha256) throw new InvalidDataException("Runtime checksum mismatch. Nothing was run.");
                Extract(archive,stage);
            }
            if (Run(Path.Combine(stage,Runtime),verify,Root,stage,"--install") != 0)
                throw new InvalidDataException("The pinned runtime did not pass installation checks.");
            File.WriteAllText(stamp, WindowsPrerequisites.Json.Serialize(new { archive = spec.sha256, @lock = lockHash }));
        } finally { Directory.Delete(stage,true); }
    }

    private static int Setup(string[] args)
    {
        RestoreRuntime(Option(args,"-ReleaseArchive",""));
        string stamp = Path.Combine(Cache,"host.sha256");
        string fingerprint = String.Join(":",BuildInputs.Select(f => WindowsPrerequisites.Hash(f)));
        if (!File.Exists(Host) || !File.Exists(stamp) || File.ReadAllText(stamp).Trim() != fingerprint) {
            Build(Host);
            File.WriteAllText(stamp,fingerprint);
        }
        int result = WindowsPrerequisites.WebView(Root,Prerequisites,"install");
        if (result == 3010) { Console.WriteLine("Restart Windows to finish setup."); return 0; }
        if (!args.Contains("-NoStart"))
            using (Process.Start(new ProcessStartInfo(Path.Combine(Root,Host)) { WorkingDirectory=Root, UseShellExecute=false })) { }
        return 0;
    }

    public static int Main(string[] args)
    {
        try {
            if (!Environment.Is64BitOperatingSystem || Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") == "ARM64")
                throw new PlatformNotSupportedException("Windows x64 is required.");
            switch (args[0]) {
                case "setup": return Setup(args);
                case "build": Build(Option(args,"-OutputPath",Host)); break;
                case "restore": RestoreSdk(); break;
                case "prerequisites": return WindowsPrerequisites.WebView(Root,Prerequisites,"restore");
                default: throw new ArgumentException("Unknown setup command.");
            }
            return 0;
        } catch (Exception ex) { Console.Error.WriteLine("[SETUP] " + ex.Message); return 1; }
    }
}
