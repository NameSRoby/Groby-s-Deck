using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Groby.Deck.WindowsHost
{
    // Executed from runtime/updates so the installed host can be replaced.
    // The managed inventory deliberately excludes configuration, installed
    // features, mods, secrets, recordings and all other mutable runtime state.
    internal sealed class UpdateTransaction
    {
        private const string Host = "Groby's Deck.exe";
        private const string Probe = @"runtime\music-to-light\cargo\release\groby-audio-probe.exe";
        private static readonly string[] Required = { Host, @"runtime\Grobys-Deck-Node.exe", @"src\app\optional\feature-enabled-server.js" };
        private static readonly string[] Inventory = {
            "src","public","assets","packages","integrations","node_modules","scripts","feature-packages","optional-components",
            "package.json","package-lock.json","README.md","LICENSE","THIRD_PARTY_NOTICES.md","RELEASE_BUILD.json",Host,
            @"runtime\Grobys-Deck-Node.exe",@"runtime\NODE-LICENSE.txt",Probe,
            @"runtime\desktop\Microsoft.Web.WebView2.Core.dll",@"runtime\desktop\Microsoft.Web.WebView2.WinForms.dll",
            @"runtime\desktop\WebView2Loader.dll",@"runtime\desktop\LICENSE.WebView2.txt"
        };
        private readonly string root, updates, pending, available, stage, operation, rollback;
        private readonly bool noLaunch, background, stop;
        private readonly int pid;

        private static string Option(string[] args, string name) {
            int index = Array.IndexOf(args,name);
            return index < 0 ? "" : args[index+1];
        }
        private UpdateTransaction(string[] args) {
            root = Path.GetFullPath(Option(args,"-Root")).TrimEnd('\\');
            if (root.Length < 4 || !File.Exists(Path.Combine(root,"package.json")) && !File.Exists(Path.Combine(root,"RELEASE_BUILD.json"))
                && !File.Exists(Path.Combine(root,@"runtime\updates\pending-health.json"))) throw new InvalidDataException();
            updates = Child(root,@"runtime\updates");
            // The CLR can preserve an 8.3 alias in BaseDirectory while
            // GetFullPath expands the same directory in the command line.
            string runnerDirectory = Path.GetFullPath(WindowsCommands.Root).TrimEnd('\\');
            if (!String.Equals(runnerDirectory,updates,StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
            pending = Child(updates,"pending-health.json");
            available = Child(updates,"available-rollback.json");
            stage = Child(updates,"staged.json");
            operation = Child(updates,"operation.json");
            rollback = Child(updates,"rollback");
            noLaunch = args.Contains("-NoLaunch");
            background = args.Contains("-Background");
            stop = args.Contains("-StopHost");
            if (!noLaunch && (!int.TryParse(Option(args,"-HostPid"),out pid) || pid <= 0)) throw new InvalidDataException();
        }

        internal static int Run(string[] args) {
            var task = new UpdateTransaction(args);
            string action = Option(args,"-Action");
            bool pendingOnly = action == "Rollback" && args.Contains("-PendingOnly");
            using (Lock(Child(task.updates,"transaction.lock"), pendingOnly)) {
                if (pendingOnly && !File.Exists(task.pending)) return 0;
                try {
                    if (action == "Apply") task.Apply();
                    else if (action == "Rollback") task.Rollback();
                    else return 2;
                    return 0;
                } catch (Exception ex) {
                    string reason = ex is InvalidDataException ? ex.Message : ex.GetType().Name;
                    Console.Error.WriteLine(reason);
                    task.Log(action + " failed: " + reason);
                    try { task.Phase("failed"); } catch { }
                    return 1;
                }
            }
        }

        private static FileStream Lock(string path, bool wait) {
            // An unhealthy new host may request recovery before Apply finishes.
            for (int attempt = 0; ; attempt++) {
                try { return new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); }
                catch (IOException) {
                    if (!wait || attempt >= 300) throw;
                    System.Threading.Thread.Sleep(200);
                }
            }
        }

        private static void Check(string file) {
            try {
                if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("Unsafe update link");
            } catch (FileNotFoundException) { } catch (DirectoryNotFoundException) { }
        }
        private static string Child(string parent, string relative) {
            string file = Path.GetFullPath(Path.Combine(parent,relative));
            if (!file.StartsWith(parent + "\\",StringComparison.OrdinalIgnoreCase) || file.Substring(parent.Length).Contains(":"))
                throw new InvalidDataException("Unsafe update path");
            for (string at = file; at.Length > parent.Length; at = Path.GetDirectoryName(at)) Check(at);
            return file;
        }
        private static Map Read(string file) { return WindowsCommands.Json.Deserialize<Map>(File.ReadAllText(file)); }
        private static void Write(string file, Map data) {
            string temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            File.WriteAllText(temp,WindowsCommands.Json.Serialize(data),new UTF8Encoding(false));
            if (File.Exists(file)) File.Replace(temp,file,null);
            else File.Move(temp,file);
        }
        private void Phase(string value) {
            if (!File.Exists(operation)) return;
            var state = Read(operation);
            state["phase"] = value;
            Write(operation,state);
        }
        private void Log(string value) {
            try { File.AppendAllText(Child(updates,"update.log"), DateTime.UtcNow.ToString("o") + " " + value + Environment.NewLine); }
            catch { }
        }
        private Process Start(string args) {
            return Process.Start(new ProcessStartInfo(Path.Combine(root,Host),args) {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                WindowStyle = background || args == "--stop" ? ProcessWindowStyle.Hidden : ProcessWindowStyle.Normal
            });
        }
        private void WaitForHost() {
            if (noLaunch) return;
            Process host;
            try { host = Process.GetProcessById(pid); } catch (ArgumentException) { return; }
            using (host) {
                if (stop) {
                    Phase("restarting");
                    using (var signal = Start("--stop"))
                        if (!signal.WaitForExit(10000)) throw new TimeoutException();
                }
                if (!host.WaitForExit(30000)) throw new TimeoutException();
            }
        }
        private void Launch(string flag) {
            if (noLaunch) return;
            using (var child = Start(flag + (background ? " --background" : ""))) {
                if (child == null) throw new InvalidOperationException("Launcher did not start");
                Log("Started " + flag + " host " + child.Id);
                // A failed process creation or an early exit must not leave the
                // user at a closed desktop. A running host owns its health check.
                if (flag != "--post-update") return;
                var elapsed = Stopwatch.StartNew();
                while (File.Exists(pending) && elapsed.ElapsedMilliseconds < 30000) {
                    if (!child.WaitForExit(200)) continue;
                    if (File.Exists(pending)) throw new InvalidDataException("New host exited before health confirmation");
                    break;
                }
            }
        }

        private static IEnumerable<string> Files(string folder) {
            foreach (string file in Directory.EnumerateFileSystemEntries(folder)) {
                Check(file);
                if (Directory.Exists(file)) {
                    foreach (var nested in Files(file)) yield return nested;
                } else yield return file;
            }
        }
        private static string Digest(string folder) {
            var records = new StringBuilder();
            using (var sha = SHA256.Create()) {
                foreach (string file in Files(folder).OrderBy(f => f,StringComparer.Ordinal)) {
                    using (var input = File.OpenRead(file))
                        records.Append(file.Substring(folder.Length+1)).Append('|').Append(Convert.ToBase64String(sha.ComputeHash(input))).Append('\n');
                }
                return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(records.ToString())));
            }
        }
        private static void Validate(string folder, Map state) {
            foreach (string entry in Required) {
                var info = new FileInfo(Child(folder,entry));
                if (!info.Exists || info.Length == 0) throw new InvalidDataException("Rollback snapshot or release is incomplete");
            }
            if (state == null) return;
            string actual = Digest(folder);
            object expected;
            if (state.TryGetValue("backupDigest", out expected)) {
                if (actual == expected as string) return;
            } else if (state.ContainsKey("previousVersion") && (string)state["previousVersion"] == "0.8.41") {
                // The published 0.8.41 updater wrote no digest. Only accept its
                // exact managed files (installer/portable, with/without audio).
                // The inventory is relative to the snapshot, independent of drive.
                switch (actual) {
                    case "xjjkfDm1dAphkRg4OnG4qvJvhPA7Q55tiFUFsPiH4jw=":
                    case "y/gvjT6ZRGtT9cN76KOhMbu0hnIdd/ALoHr3pJBRd8U=":
                    case "2bd0N8xngnm+kga334Hb5L4qg5u13EiL56wglpzjOfU=":
                    case "Vi/UeJDu7YGc3qdHBui3EUG5x5nVePsvjHA7hK0m0/o=":
                        return;
                }
            }
            throw new InvalidDataException("Rollback snapshot verification failed");
        }
        private static void Copy(string from, string to) {
            Check(from);
            if (Directory.Exists(from)) {
                Directory.CreateDirectory(to);
                foreach (var file in Directory.EnumerateFileSystemEntries(from)) Copy(file,Path.Combine(to,Path.GetFileName(file)));
            } else if (File.Exists(from)) {
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                File.Copy(from,to);
            }
        }
        private static void Discard(string folder) {
            try { Directory.Delete(folder,true); } catch { }
        }
        // Cleanup is optional and runs only after the new rollback pointer is durable.
        // Never enumerate old installations, trust an absolute path, or delete an
        // unverified backup. Older records without a digest stay available on disk.
        internal static Map CleanupRecord(string path) {
            try { Check(path); return Read(path); } catch { return null; }
        }
        internal static void RetireConfirmedFiles(string root, Map previous, Map staged, Map confirmed) {
            if (confirmed == null) return;
            // AppDomain.BaseDirectory includes a trailing separator. Child adds
            // its own separator when checking the installation boundary.
            root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
            if (root.Length < 4) return;
            try {
                string updates = Child(root, @"runtime\updates");
                try { File.Delete(Child(updates,"groby-update-runner.ps1")); }
                catch (Exception ex) { HostLog.Write(root,"Retired update helper retained: " + ex.GetType().Name); }
                string version = (string)confirmed["updatedVersion"];
                if (staged != null && true.Equals(staged["verified"]) && (string)staged["version"] == version) {
                    string name = Path.GetFileName((string)staged["archivePath"]);
                    string prefix = "Grobys-Deck-Windows-v" + version;
                    if (name == prefix + ".zip" || name == prefix + "-self-contained.zip") {
                        string file = Child(Child(updates, "downloads"), name);
                        string hash;
                        using (var input = File.OpenRead(file))
                        using (var sha = SHA256.Create())
                            hash = BitConverter.ToString(sha.ComputeHash(input)).Replace("-","");
                        if (String.Equals(hash, (string)staged["sha256"], StringComparison.OrdinalIgnoreCase)) File.Delete(file);
                    }
                }
            } catch (Exception ex) { HostLog.Write(root, "Update archive retained: " + ex.GetType().Name); }
            try {
                if (previous == null || !previous.ContainsKey("backupDigest") ||
                    !Object.Equals(previous["updatedVersion"], confirmed["previousVersion"])) return;
                string oldId = Path.GetFileName((string)previous["backupPath"]);
                string newId = Path.GetFileName((string)confirmed["backupPath"]);
                if (!Regex.IsMatch(oldId, @"\A[a-f0-9]{32}\z") || !Regex.IsMatch(newId, @"\A[a-f0-9]{32}\z") || oldId == newId) return;
                string folder = Child(root, @"runtime\updates\rollback");
                string prior = Child(folder,oldId);
                Validate(Child(folder,newId),confirmed);
                Validate(prior,previous);
                Directory.Delete(prior,true);
            } catch (Exception ex) { HostLog.Write(root, "Previous rollback retained: " + ex.GetType().Name); }
        }
        private static void Move(string from, string to) {
            Directory.CreateDirectory(Path.GetDirectoryName(to));
            for (int attempt = 0; ; attempt++) {
                try {
                    if (Directory.Exists(from)) Directory.Move(from,to);
                    else File.Move(from,to);
                    return;
                } catch (Exception ex) {
                    if (!(ex is IOException || ex is UnauthorizedAccessException) || attempt >= 30) throw;
                    System.Threading.Thread.Sleep(200);
                }
            }
        }
        // All moves stay on the installation volume. Keep the old entries
        // intact until the new launcher starts. Never move the rollback copy.
        private void SwitchFiles(string source, bool upgrade, Action launch) {
            bool omitProbe = upgrade && (Environment.OSVersion.Version.Build < 20348 || File.Exists(Path.Combine(root,@"config\music-to-light.disabled")));
            string displaced = Child(updates,"previous-" + Guid.NewGuid().ToString("N"));
            var undo = new Stack<Action>();
            try {
                foreach (var name in Inventory) {
                    string target = Child(root,name), old = Child(displaced,name), next = Child(source,name);
                    if (Directory.Exists(target) || File.Exists(target)) {
                        Move(target,old);
                        undo.Push(() => Move(old,target));
                    }
                    if (!(omitProbe && name == Probe) && (Directory.Exists(next) || File.Exists(next))) {
                        Move(next,target);
                        undo.Push(() => Move(target,next));
                    }
                }
                launch();
            } catch {
                bool restored = true;
                while (undo.Count > 0) {
                    try { undo.Pop()(); }
                    catch (Exception ex) { restored = false; Log("Undo failed: " + ex.GetType().Name); }
                }
                if (!restored) throw new IOException("Recovery files retained");
                Discard(displaced);
                if (upgrade) {
                    File.Delete(pending);
                    Log("Restored previous files after failed switch");
                }
                Launch("--post-rollback");
                throw;
            }
            Discard(displaced);
        }
        private void Rollback() {
            bool automatic = File.Exists(pending);
            string record = automatic ? pending : available;
            var state = Read(record);
            // An install may have moved since the previous host created the record.
            // Never follow the saved absolute path into another installation.
            string id = Path.GetFileName((string)state["backupPath"]);
            if (!Regex.IsMatch(id, @"\A(?:[a-fA-F0-9]{32}|[0-9]{14}-[0-9]+)\z"))
                throw new InvalidDataException("Unsafe rollback folder");
            string backup = Child(rollback,id);
            Validate(backup,state);
            string ready = Child(updates,"restore-" + Guid.NewGuid().ToString("N"));
            try {
                Copy(backup,ready);
                Validate(ready,state);
                WaitForHost();
                SwitchFiles(ready,false,delegate {
                    File.Delete(record);
                    try { Launch("--post-rollback"); }
                    catch { Write(record,state); throw; }
                });
            } finally { Discard(ready); }
            Phase(automatic ? "rolled-back" : "restored");
            Log("Restored " + state["previousVersion"]);
            Discard(backup);
        }
        private void Extract(Map staged, string target) {
            string file = Child(Child(updates,"downloads"), (string)staged["archivePath"]);
            using (var input = File.OpenRead(file)) {
                using (var sha = SHA256.Create()) {
                    if (!String.Equals(BitConverter.ToString(sha.ComputeHash(input)).Replace("-",""), (string)staged["sha256"], StringComparison.OrdinalIgnoreCase)) {
                        File.Delete(stage);
                        throw new InvalidDataException("Staged archive checksum changed");
                    }
                }
                input.Position = 0;
                using (var archive = new ZipArchive(input,ZipArchiveMode.Read)) {
                    foreach (var item in archive.Entries) {
                        if (item.FullName == "./" || item.FullName == ".") continue;
                        string path = Child(target,item.FullName.Replace('/','\\'));
                        if (item.Name.Length == 0 || path.EndsWith("\\")) Directory.CreateDirectory(path);
                        else {
                            Directory.CreateDirectory(Path.GetDirectoryName(path));
                            item.ExtractToFile(path);
                        }
                    }
                }
            }
            var release = Read(Path.Combine(target,"RELEASE_BUILD.json"));
            if ((string)release["version"] != (string)staged["version"] || (string)release["channel"] != "release")
                throw new InvalidDataException("Archive release identity does not match");
            Validate(target,null);
        }
        private void Apply() {
            if (File.Exists(pending)) throw new InvalidDataException("An earlier update still needs health confirmation");
            var staged = Read(stage);
            if (!true.Equals(staged["verified"]) || !Regex.IsMatch((string)staged["version"],@"\A(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?[a-z]?\z"))
                throw new InvalidDataException("Update is not verified");
            string id = Guid.NewGuid().ToString("N");
            string extract = Child(updates,"extract-" + id), backup = Child(rollback,id);
            bool retain = false;
            try {
                Directory.CreateDirectory(extract);
                Extract(staged,extract);
                string identity = Path.Combine(root,"RELEASE_BUILD.json");
                var current = Read(File.Exists(identity) ? identity : Path.Combine(root,"package.json"));
                using (new FileStream(Child(root,".write-" + id),FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose)) { }
                foreach (var name in Inventory) Copy(Child(root,name),Child(backup,name));
                var state = new Map {
                    {"previousVersion",current.ContainsKey("releaseVersion") ? current["releaseVersion"] : current["version"]},
                    {"updatedVersion",staged["version"]},{"backupPath",backup},{"backupDigest",Digest(backup)},{"createdAt",DateTime.UtcNow.ToString("o")}
                };
                Validate(backup,state);
                WaitForHost();
                try {
                    Write(pending,state);
                } catch {
                    Launch("--post-rollback");
                    throw;
                }
                retain = true;
                SwitchFiles(extract,true,delegate {
                    Log("Applied " + staged["version"] + ", awaiting health confirmation");
                    Launch("--post-update");
                });
            } finally {
                Discard(extract);
                if (!retain) Discard(backup);
            }
        }
    }
}
