using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Groby.Deck.WindowsHost
{
    internal static class WindowsCommands
    {
        internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { RecursionLimit = 12 };
        internal static void Send(object result) { Console.WriteLine(Json.Serialize(result)); }
        private static object Get(Map obj, string key) {
            object value;
            return obj != null && obj.TryGetValue(key, out value) ? value : null;
        }
        private static string Text(Map obj, string key) { return Get(obj,key) as string ?? ""; }

        internal static int Run(string[] args)
        {
            if (args.Length < 2) return 2;
            var utf8 = new UTF8Encoding(false, true);
            Console.SetIn(new StreamReader(Console.OpenStandardInput(), utf8));
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), utf8) { AutoFlush = true });
            Console.SetError(new StreamWriter(Console.OpenStandardError(), utf8) { AutoFlush = true });
            try {
                switch (args[1]) {
                    case "protect": case "unprotect": return Vault(args[1] == "protect");
                    case "deck": case "audio": case "soundboard": return Bridge(args[1]);
                    case "input-check": Send(new { ok = true, inputSize = RaveLinkDeckInput.InputSize(), pointerSize = IntPtr.Size }); return 0;
                    case "spotify-running": return Running("Spotify") ? 10 : 0;
                    case "tidal-running": return Running("TIDAL") ? 10 : 0;
                    case "spotify-discover": return Discover();
                    case "spotify-launch": return Launch();
                    case "firewall": return PrivateNetwork.Run(args);
                    case "update": return UpdateTransaction.Run(args);
                    default: return 2;
                }
            } catch {
                // No input, paths, provider details or credentials on the error channel.
                return 1;
            }
        }

        // Stable vault wire format: base64 of hexadecimal DPAPI bytes. Only values
        // cross the private pipe. Keys stay in Core, preserving case and spelling.
        private static int Vault(bool protect)
        {
            // Only vault messages need space for the encoded 512 KiB payload.
            // Keep the other native commands on their existing JSON limits.
            var vaultJson = new JavaScriptSerializer { RecursionLimit = 12, MaxJsonLength = 4 * 1024 * 1024 };
            string[] values = vaultJson.Deserialize<string[]>(Console.In.ReadToEnd());
            for (int i = 0; i < values.Length; i++) {
                if (protect) {
                    byte[] plain = Encoding.Unicode.GetBytes(values[i]);
                    try {
                        var cipher = ProtectedData.Protect(plain, null, DataProtectionScope.CurrentUser);
                        values[i] = Convert.ToBase64String(Encoding.ASCII.GetBytes(BitConverter.ToString(cipher).Replace("-", "").ToLowerInvariant()));
                    } finally { Array.Clear(plain, 0, plain.Length); }
                } else {
                    string hex = Encoding.ASCII.GetString(Convert.FromBase64String(values[i]));
                    if (hex.Length % 2 != 0 || !Regex.IsMatch(hex, @"\A[0-9a-fA-F]+\z")) return 1;
                    var cipher = new byte[hex.Length / 2];
                    for (int j = 0; j < cipher.Length; j++) cipher[j] = Convert.ToByte(hex.Substring(j * 2, 2), 16);
                    var plain = ProtectedData.Unprotect(cipher, null, DataProtectionScope.CurrentUser);
                    try { values[i] = Encoding.Unicode.GetString(plain); }
                    finally { Array.Clear(plain, 0, plain.Length); }
                }
            }
            Console.WriteLine(vaultJson.Serialize(values));
            return 0;
        }

        private static void LoadSoundboard()
        {
            string folder = Path.Combine(Root, "integrations", "soundboard");
            foreach (var lib in Json.Deserialize<Map[]>(File.ReadAllText(Path.Combine(folder, "libraries.json")))) {
                string name = Text(lib,"file");
                if (name != "NAudio.Core.dll" && name != "NAudio.Wasapi.dll") throw new InvalidDataException();
                var bytes = File.ReadAllBytes(Path.Combine(folder,"vendor",name));
                using (var sha = SHA256.Create())
                    if (BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant() != Text(lib,"sha256"))
                        throw new InvalidDataException();
                Assembly.Load(bytes);
            }
            AppDomain.CurrentDomain.AssemblyResolve += (sender, request) =>
                AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(a => a.FullName == request.Name);
        }

        private static int Bridge(string mode)
        {
            if (mode == "soundboard") LoadSoundboard();
            Send(new { ready = true });
            try {
                string line;
                while ((line = Console.ReadLine()) != null) {
                    string id = "";
                    try {
                        if (line.Length > 16384) throw new InvalidDataException();
                        var request = Json.Deserialize<Map>(line);
                        id = Text(request,"id");
                        if (!Regex.IsMatch(id, @"\A[0-9]{1,12}\z")) throw new InvalidDataException();
                        string op = Text(request,"operation");
                        var p = Get(request,"payload") as Map;
                        object value = mode == "audio" ? Audio(op,p) : mode == "deck" ? Deck(op,p) : Sound(op,p);
                        Send(new { id, ok = true, value });
                    } catch (Exception ex) {
                        string code = ex.GetBaseException().Message;
                        if (!Regex.IsMatch(code, @"\A(desktop|audio|soundboard)_[a-z_]{1,60}\z"))
                            code = mode == "audio" ? "audio_device_unavailable" : mode == "deck" ? "desktop_action_failed" : "soundboard_playback_failed";
                        Send(new { id, ok = false, code });
                    }
                }
            } finally { if (mode == "soundboard") Groby.Soundboard.Player.Stop(""); }
            return 0;
        }

        private static object Deck(string op, Map p)
        {
            switch (op) {
                case "text": RaveLinkDeckInput.Text(Text(p,"text")); break;
                case "keys":
                    var keys = Get(p,"keys") as System.Collections.IList;
                    if (keys == null || keys.Count > 5) throw new Exception("desktop_hotkey_invalid");
                    RaveLinkDeckInput.Keys(keys.Cast<object>().Select(k => checked((ushort)(int)k)).ToArray());
                    break;
                case "open":
                    string target = Text(p,"target");
                    if (target.Length > 2048 || Regex.IsMatch(target, @"[\x00-\x1f]") ||
                        !Regex.IsMatch(target, @"\A(https?://|[a-z]:[\\/])", RegexOptions.IgnoreCase))
                        throw new Exception("desktop_target_invalid");
                    using (Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })) { }
                    break;
                default: throw new Exception("desktop_action_invalid");
            }
            return new { ok = true };
        }

        private static int Level(object value, string error)
        {
            if (!(value is int) || (int)value < 0 || (int)value > 100) throw new Exception(error);
            return (int)value;
        }

        private static object Audio(string op, Map p)
        {
            if (op == "audio.status") return RaveLink.WindowsAudio.Control.Read();
            string target = Text(p,"target"), action = Text(p,"action");
            if (op != "audio.set" || !Regex.IsMatch(target, @"\A(system|microphone|(?:device|app):[a-f0-9]{64})\z") ||
                (action != "volume" && action != "mute" && action != "toggle-mute") ||
                (action == "mute" && !(Get(p,"muted") is bool))) throw new Exception("audio_command_invalid");
            return RaveLink.WindowsAudio.Control.Apply(target,action,
                action == "volume" ? Level(Get(p,"level"),"audio_command_invalid") : 0, true.Equals(Get(p,"muted")));
        }

        private static object Sound(string op, Map p)
        {
            if (op == "soundboard.status") return Groby.Soundboard.Player.Status();
            string clip = Text(p,"clip"), mode = Text(p,"mode");
            if (op == "soundboard.stop") return Groby.Soundboard.Player.Stop(clip);
            var outputs = Get(p,"outputs") as System.Collections.IList;
            if (op != "soundboard.play" || !Regex.IsMatch(clip,@"\A[a-f0-9]{64}\.(wav|mp3)\z") ||
                outputs == null || outputs.Count < 1 || outputs.Count > 8 ||
                outputs.Cast<object>().Any(o => !Regex.IsMatch(o as string ?? "",@"\A(default|device:[a-f0-9]{64})\z")) ||
                (mode != "restart" && mode != "overlap" && mode != "toggle")) throw new Exception("soundboard_request_invalid");
            return Groby.Soundboard.Player.Play(clip,Text(p,"file"),outputs.Cast<string>().ToArray(),
                Level(Get(p,"volume"),"soundboard_request_invalid"),mode);
        }

        private static bool Running(string name)
        {
            var processes = Process.GetProcessesByName(name);
            foreach (var process in processes) process.Dispose();
            return processes.Length > 0;
        }

        private static int Discover()
        {
            var paths = new List<string>();
            foreach (var process in Process.GetProcessesByName("Spotify"))
                using (process) {
                    try { paths.Add(Path.GetDirectoryName(process.MainModule.FileName)); }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            try {
                var manager = new Windows.Management.Deployment.PackageManager();
                foreach (var app in manager.FindPackagesForUser("", "SpotifyAB.SpotifyMusic_zpdnekdrzrea0"))
                    paths.Add(app.InstalledLocation.Path);
            } catch { /* Store registration may be inaccessible. */ }
            Send(paths.Distinct(StringComparer.OrdinalIgnoreCase).ToArray());
            return 0;
        }

        private static int Launch()
        {
            var request = Json.Deserialize<Map>(Console.In.ReadToEnd());
            if (Running("Spotify")) { Send(new { ok = false, error = "spotify_close_client_required" }); return 1; }
            string file = Text(request,"executable"), apps = Text(request,"apps");
            if (true.Equals(Get(request,"store"))) {
                file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Microsoft","WindowsApps","Spotify.exe");
                if (!File.Exists(file)) { Send(new { ok = false, error = "spotify_store_alias_unavailable" }); return 1; }
            }
            if (!Path.IsPathRooted(file) || !String.Equals(Path.GetFileName(file),"Spotify.exe",StringComparison.OrdinalIgnoreCase) ||
                !Path.IsPathRooted(apps) || apps.Contains("\"") || apps.EndsWith("\\")) return 1;
            using (var child = Process.Start(new ProcessStartInfo(file, "--app-directory=\"" + apps + "\"") {
                UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden
            })) Send(new { ok = true, launched = true, launcherPid = child.Id });
            return 0;
        }
    }
}
