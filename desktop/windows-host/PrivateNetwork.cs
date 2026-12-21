using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32;

namespace Groby.Deck.WindowsHost
{
    // Only the explicit local setup action may request elevation. No caller-supplied
    // path, port or rule properties are accepted by the elevated process.
    internal static class PrivateNetwork
    {
        private const int Inbound = 1, Allow = 1, Private = 2;
        private static readonly string ProgramPath = Path.Combine(WindowsCommands.Root, "runtime", "Grobys-Deck-Node.exe");

        private static bool Ours(dynamic rule, string name)
        {
            if (!String.Equals((string)rule.ApplicationName, ProgramPath, StringComparison.OrdinalIgnoreCase)) return false;
            if (rule.Name == name) return true;
            // Windows displays the friendly name for rules created by earlier builds.
            using (var key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules")) {
                string saved = key == null ? null : key.GetValue(name) as string;
                return saved != null && saved.Contains("|Name=" + (string)rule.Name + "|") &&
                    saved.IndexOf("|App=" + ProgramPath + "|",StringComparison.OrdinalIgnoreCase) >= 0;
            }
        }

        private static bool Inspect(dynamic rules, string name, bool apply)
        {
            bool found = false, ready = true;
            foreach (dynamic rule in rules) {
                if (!String.Equals((string)rule.ApplicationName, ProgramPath, StringComparison.OrdinalIgnoreCase) ||
                    rule.Direction != Inbound || rule.Action != Allow) continue;
                bool owned = Ours(rule,name);
                found |= owned;
                if (rule.Profiles != Private || rule.RemoteAddresses != "LocalSubnet" || rule.EdgeTraversal || (owned && !rule.Enabled)) {
                    ready = false;
                    if (apply) {
                        rule.RemoteAddresses = "LocalSubnet";
                        rule.Profiles = Private;
                        rule.EdgeTraversal = false;
                        if (owned) rule.Enabled = true;
                    }
                }
            }
            if (!found && apply) {
                dynamic rule = Activator.CreateInstance(Type.GetTypeFromProgID("HNetCfg.FWRule"));
                rule.Name = name;
                rule.ApplicationName = ProgramPath;
                rule.Direction = Inbound;
                rule.Action = Allow;
                rule.Profiles = Private;
                rule.RemoteAddresses = "LocalSubnet";
                rule.EdgeTraversal = false;
                rule.Enabled = true;
                rules.Add(rule);
            }
            return found && ready;
        }

        internal static int Run(string[] args)
        {
            if (args.Length != 3 && args.Length != 4) return 2;
            string name;
            using (var sha = SHA256.Create())
                name = "RaveLink.Core.Private." + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(ProgramPath.ToLowerInvariant()))).Replace("-", "").Substring(0,16);
            if (args[2] == "Plan") {
                WindowsCommands.Send(new { name, program = ProgramPath, direction = "Inbound", profile = "Private", remoteAddress = "LocalSubnet", action = "Allow" });
                return 0;
            }
            if (args[2] != "Apply" || !File.Exists(ProgramPath)) return 2;
            dynamic policy = Activator.CreateInstance(Type.GetTypeFromProgID("HNetCfg.FwPolicy2"));
            if (!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)) {
                try { if (Inspect(policy.Rules, name, false)) return 0; } catch { }
                if (args.Length != 3) return 1;
                using (var child = Process.Start(new ProcessStartInfo(Path.Combine(WindowsCommands.Root,"Groby's Deck.exe"), "--native firewall Apply elevated") {
                    Verb = "runas", UseShellExecute = true, WindowStyle = ProcessWindowStyle.Hidden
                })) return child.WaitForExit(110000) ? child.ExitCode : 1;
            }
            Inspect(policy.Rules, name, true);
            return Inspect(policy.Rules, name, false) ? 0 : 1;
        }
    }
}
