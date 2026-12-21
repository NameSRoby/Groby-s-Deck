using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Groby.Deck.WindowsHost
{
    internal sealed partial class DashboardWindow
    {
        private readonly JavaScriptSerializer watchJson = new JavaScriptSerializer { MaxJsonLength = 4096, RecursionLimit = 5 };
        private static readonly Regex WatchVideoId = new Regex("^[A-Za-z0-9_-]{11}$");
        private Panel watchClip;
        private WebView2 watchView;
        private Timer watchTimer;
        private string watchOwner, watchVideo;
        private int watchVolume = 20;
        private int watchVolumeRevision;
        private int watchNavigation;
        private bool readingWatch;
        private bool watchAdvertisement;
        private bool managingWatchExtensions;

        private void HandleYoutubeWatchMessage(CoreWebView2 shell, string json)
        {
            if (json.Length > 2048 || json.IndexOf("groby-youtube-watch", StringComparison.Ordinal) < 0) return;
            Dictionary<string, object> data;
            try { data = watchJson.Deserialize<Dictionary<string, object>>(json); }
            catch { return; }
            if (data == null || WatchField(data, "type") != "groby-youtube-watch") return;
            string owner = WatchField(data, "owner"), command = WatchField(data, "command");
            if (!Regex.IsMatch(owner, "^[a-zA-Z0-9_-]{1,80}$")) return;
            if (command == "hello") {
                SendYoutubeWatch(shell, owner, "ready", null);
                return;
            }
            if (command == "extensions") {
                Observe(ManageYoutubeExtensionsAsync(shell, owner));
                return;
            }
            if (command == "load") {
                string id = WatchField(data, "videoId");
                if (!WatchVideoId.IsMatch(id)) return;
                Observe(OpenYoutubeWatchAsync(shell, owner, id, WatchNumber(data, "volume", 0, 100)));
                return;
            }
            if (owner != watchOwner || watchView == null) return;
            if (command == "close") { CloseYoutubeWatch(); return; }
            if (command == "layout") {
                int viewportWidth = WatchNumber(data, "viewportWidth", 0, 24000);
                double scale = viewportWidth > 0 && browser.ClientSize.Width > 0
                    ? (double)browser.ClientSize.Width / viewportWidth
                    : DeviceDpi / 96.0 * browser.ZoomFactor;
                var target = new Rectangle(
                    (int)Math.Round(WatchNumber(data, "x", -20000, 20000) * scale),
                    (int)Math.Round(WatchNumber(data, "y", -20000, 20000) * scale),
                    (int)Math.Round(WatchNumber(data, "width", 0, 5000) * scale),
                    (int)Math.Round(WatchNumber(data, "height", 0, 5000) * scale));
                Rectangle clipped = Rectangle.Intersect(surface.ClientRectangle, target);
                if (clipped.Width <= 0 || clipped.Height <= 0 || overlay.Visible || watchVideo == null) {
                    watchClip.Hide();
                } else {
                    if (watchClip.Bounds != clipped) watchClip.Bounds = clipped;
                    var viewBounds = new Rectangle(target.X - clipped.X, target.Y - clipped.Y, target.Width, target.Height);
                    if (watchView.Bounds != viewBounds) watchView.Bounds = viewBounds;
                    if (!watchClip.Visible) watchClip.Show();
                }
                return;
            }
            var core = watchView.CoreWebView2;
            if (watchTimer != null && watchVideo != null) { watchTimer.Interval = 400; watchTimer.Start(); }
            if (command == "volume") {
                watchVolume = WatchNumber(data, "volume", 0, 100);
                watchVolumeRevision++;
            }
            if (command == "stop") {
                watchVideo = null;
                if (watchTimer != null) watchTimer.Stop();
                watchNavigation++;
                watchClip.Hide();
                if (core != null) core.Navigate("about:blank");
            }
            if (core == null || watchVideo == null || !IsRequestedWatchPage(core.Source, watchVideo)) return;
            if (command == "play")
                Observe(core.ExecuteScriptAsync("document.querySelector('video.html5-main-video')?.play().catch(() => {});"));
            if (command == "pause")
                Observe(core.ExecuteScriptAsync("document.querySelector('video.html5-main-video')?.pause();"));
        }

        private async Task OpenYoutubeWatchAsync(CoreWebView2 shell, string owner, string id, int volume)
        {
            if (watchView != null && watchOwner != owner) CloseYoutubeWatch();
            try {
                watchVolume = volume;
                watchVolumeRevision++;
                watchNavigation++;
                watchVideo = id;
                if (watchTimer != null) { watchTimer.Interval = 400; watchTimer.Start(); }
                watchAdvertisement = false;
                if (watchView != null) {
                    if (watchView.CoreWebView2 != null)
                        watchView.CoreWebView2.Navigate("https://www.youtube.com/watch?v=" + id);
                    return;
                }
                watchOwner = owner;
                watchClip = new Panel { Visible = false, BackColor = Color.Black };
                var view = new WebView2 { DefaultBackgroundColor = Color.Black, AllowExternalDrop = false };
                watchView = view;
                watchClip.Controls.Add(view);
                surface.Controls.Add(watchClip);
                watchClip.BringToFront();
                var options = new CoreWebView2EnvironmentOptions { AreBrowserExtensionsEnabled = true };
                var environment = await CoreWebView2Environment.CreateAsync(
                    null, DesktopPolicy.ProfilePath(root, port) + "-YouTube", options);
                if (watchView != view || disposed) return;
                await view.EnsureCoreWebView2Async(environment);
                if (watchView != view || disposed) return;
                var core = view.CoreWebView2;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e) {
                    Uri url;
                    if (e.Uri != "about:blank" && (!Uri.TryCreate(e.Uri, UriKind.Absolute, out url) ||
                        url.Scheme != "https" || !url.IsDefaultPort || !String.IsNullOrEmpty(url.UserInfo) ||
                        (url.Host != "www.youtube.com" && url.Host != "consent.youtube.com" && url.Host != "accounts.google.com")))
                        e.Cancel = true;
                };
                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
                core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e) { e.State = CoreWebView2PermissionState.Deny; };
                core.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs e) { e.Cancel = true; };
                core.ProcessFailed += delegate {
                    if (watchView != view) return;
                    SendYoutubeWatch(shell, owner, "unavailable", watchVideo);
                    CloseYoutubeWatch();
                };
                await core.AddScriptToExecuteOnDocumentCreatedAsync(@"(() => {
                    if (window !== window.top || location.origin !== 'https://www.youtube.com') return;
                    document.addEventListener('ended', event => {
                        const video = event.target;
                        if (!video.matches?.('#movie_player video.html5-main-video') ||
                            video.closest('.ad-showing,.ad-interrupting') || location.pathname !== '/watch') return;
                        window.grobyWatchEnded = [new URLSearchParams(location.search).get('v'), video.currentTime, video.duration];
                    }, true);
                })()");
                if (watchView != view || disposed) return;
                watchTimer = new Timer { Interval = 400 };
                watchTimer.Tick += async delegate { await ReadYoutubeWatchAsync(shell, view); };
                core.IsDocumentPlayingAudioChanged += delegate {
                    if (watchView != view || watchTimer == null || watchVideo == null) return;
                    watchTimer.Interval = 400;
                    Observe(ReadYoutubeWatchAsync(shell, view));
                };
                if (watchVideo != null) watchTimer.Start();
                if (watchVideo != null) core.Navigate("https://www.youtube.com/watch?v=" + watchVideo);
            } catch (Exception error) {
                if (watchOwner != owner) return;
                HostLog.Write(root, "YouTube watch page: " + error.GetType().Name);
                SendYoutubeWatch(shell, owner, "unavailable", watchVideo);
                CloseYoutubeWatch();
            }
        }

        private async Task ManageYoutubeExtensionsAsync(CoreWebView2 shell, string owner)
        {
            if (managingWatchExtensions || (watchView != null && watchOwner != owner)) return;
            managingWatchExtensions = true;
            try {
                if (watchView == null) await OpenYoutubeWatchAsync(shell, owner, null, watchVolume);
                var profile = watchView == null || watchView.CoreWebView2 == null ? null : watchView.CoreWebView2.Profile;
                if (profile == null) throw new InvalidOperationException();
                string inventory = Path.Combine(watchView.CoreWebView2.Environment.UserDataFolder, "groby-extensions.json");
                var installed = new HashSet<string>(File.Exists(inventory)
                    ? watchJson.Deserialize<string[]>(File.ReadAllText(inventory)) : new string[0]);
                using (var dialog = new Form {
                    Text = "YouTube browser extensions", StartPosition = FormStartPosition.CenterParent,
                    ClientSize = new Size(480, 265), FormBorderStyle = FormBorderStyle.FixedDialog,
                    ShowInTaskbar = false, MinimizeBox = false, MaximizeBox = false
                }) {
                    var help = new Label { Left = 14, Top = 12, Width = 450, Height = 32,
                        Text = "Extensions run in this YouTube pane. Add a trusted Chromium extension from its extracted folder." };
                    var list = new ListBox { Left = 14, Top = 52, Width = 452, Height = 140 };
                    var add = new Button { Left = 14, Top = 214, Width = 115, Text = "Add extension" };
                    var toggle = new Button { Left = 136, Top = 214, Width = 84, Text = "Enable" };
                    var remove = new Button { Left = 227, Top = 214, Width = 84, Text = "Remove" };
                    var done = new Button { Left = 382, Top = 214, Width = 84, Text = "Done", DialogResult = DialogResult.OK };
                    IReadOnlyList<CoreWebView2BrowserExtension> extensions = null;
                    Action updateButtons = delegate {
                        bool active = list.SelectedIndex >= 0;
                        toggle.Enabled = remove.Enabled = active;
                        toggle.Text = active && extensions[list.SelectedIndex].IsEnabled ? "Disable" : "Enable";
                    };
                    Func<Task> refresh = async delegate {
                        extensions = (await profile.GetBrowserExtensionsAsync())
                            .Where(extension => installed.Contains(extension.Id)).ToList();
                        list.Items.Clear();
                        foreach (var extension in extensions)
                            list.Items.Add(extension.Name + (extension.IsEnabled ? " (enabled)" : " (disabled)"));
                        if (list.Items.Count > 0) list.SelectedIndex = 0;
                        updateButtons();
                    };
                    Func<Func<Task>, Task> apply = async delegate(Func<Task> action) {
                        list.Enabled = add.Enabled = toggle.Enabled = remove.Enabled = false;
                        try { await action(); await refresh(); }
                        catch {
                            if (!dialog.IsDisposed) MessageBox.Show(dialog,
                                "The extension could not be changed. Check that the extracted extension supports Microsoft Edge.",
                                "YouTube browser extensions", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        } finally {
                            if (!dialog.IsDisposed) { list.Enabled = add.Enabled = true; updateButtons(); }
                        }
                    };
                    list.SelectedIndexChanged += delegate { updateButtons(); };
                    add.Click += async delegate {
                        using (var picker = new OpenFileDialog {
                            Title = "Select manifest.json from the extracted extension folder", FileName = "manifest.json",
                            Filter = "Extension manifest (manifest.json)|manifest.json", CheckFileExists = true
                        }) {
                            if (picker.ShowDialog(dialog) != DialogResult.OK) return;
                            await apply(async delegate {
                                var extension = await profile.AddBrowserExtensionAsync(Path.GetDirectoryName(picker.FileName));
                                installed.Add(extension.Id);
                                File.WriteAllText(inventory, watchJson.Serialize(installed.ToArray()));
                            });
                        }
                    };
                    toggle.Click += async delegate {
                        var extension = extensions[list.SelectedIndex];
                        await apply(() => extension.EnableAsync(!extension.IsEnabled));
                    };
                    remove.Click += async delegate {
                        var extension = extensions[list.SelectedIndex];
                        await apply(async delegate {
                            await extension.RemoveAsync();
                            installed.Remove(extension.Id);
                            File.WriteAllText(inventory, watchJson.Serialize(installed.ToArray()));
                        });
                    };
                    dialog.Controls.AddRange(new Control[] { help, list, add, toggle, remove, done });
                    dialog.CancelButton = done;
                    await refresh();
                    if (!disposed) dialog.ShowDialog(this);
                }
            } catch {
                if (!disposed) MessageBox.Show(this, "Extensions require a recent Microsoft Edge WebView2 Runtime.",
                    "YouTube browser extensions", MessageBoxButtons.OK, MessageBoxIcon.Information);
            } finally { managingWatchExtensions = false; }
        }

        private async Task ReadYoutubeWatchAsync(CoreWebView2 shell, WebView2 view)
        {
            string id = watchVideo;
            int navigation = watchNavigation;
            if (readingWatch || watchView != view || id == null) return;
            var core = view.CoreWebView2;
            Uri source;
            if (!Uri.TryCreate(core.Source, UriKind.Absolute, out source) || source.Scheme != "https" ||
                source.Host != "www.youtube.com" || !source.IsDefaultPort) return;
            readingWatch = true;
            try {
                string result = await core.ExecuteScriptAsync(@"(() => {
                    if (location.origin !== 'https://www.youtube.com') return null;
                    const ended = window.grobyWatchEnded;
                    if (ended?.[0] === '" + id + @"') return [0, ended[1], ended[2]];
                    if (location.pathname !== '/watch' || new URLSearchParams(location.search).get('v') !== '" + id + @"') return null;
                    const movie = document.querySelector('#movie_player');
                    const video = movie?.querySelector('video.html5-main-video');
                    if (!video) return null;
                    if (movie.matches('.ad-showing,.ad-interrupting')) return [];
                    if (!Number.isFinite(video.duration) || video.duration <= 0) return null;
                    if (video.grobyVolumeRevision !== " + watchVolumeRevision + @") {
                        video.grobyVolumeRevision = " + watchVolumeRevision + @";
                        video.volume = " + watchVolume + @" / 100;
                    }
                    return [video.ended ? 0 : video.paused ? 2 : 1, video.currentTime, video.duration];
                })()");
                if (watchView != view || watchNavigation != navigation || result == "null") return;
                var media = watchJson.Deserialize<object[]>(result);
                if (media == null) return;
                if (watchTimer != null) watchTimer.Interval = media.Length == 3 && Convert.ToInt32(media[0]) == 2 ? 1200 : 400;
                if (media.Length == 0) {
                    if (!watchAdvertisement) SendYoutubeWatch(shell, watchOwner, "advertisement", id);
                    watchAdvertisement = true;
                    return;
                }
                if (media.Length != 3) return;
                watchAdvertisement = false;
                shell.PostWebMessageAsJson(watchJson.Serialize(new {
                    type = "groby-youtube-watch", owner = watchOwner, kind = "media", videoId = id,
                    state = media[0], position = media[1], duration = media[2]
                }));
            } catch { }
            finally { readingWatch = false; }
        }

        private static bool IsRequestedWatchPage(string address, string id)
        {
            Uri url;
            return Uri.TryCreate(address, UriKind.Absolute, out url) && url.Scheme == "https" &&
                url.Host == "www.youtube.com" && url.IsDefaultPort && url.AbsolutePath == "/watch" &&
                Regex.IsMatch(url.Query, @"(?:^\?|&)v=" + Regex.Escape(id) + "(?:&|$)");
        }

        private void SendYoutubeWatch(CoreWebView2 shell, string owner, string kind, string id)
        {
            try { shell.PostWebMessageAsJson(watchJson.Serialize(new { type = "groby-youtube-watch", owner, kind, videoId = id })); }
            catch { }
        }

        private static string WatchField(Dictionary<string, object> data, string key)
        {
            object value;
            return data.TryGetValue(key, out value) ? value as string ?? "" : "";
        }

        private static int WatchNumber(Dictionary<string, object> data, string key, int min, int max)
        {
            object value;
            if (!data.TryGetValue(key, out value) || !(value is int)) return 0;
            return Math.Max(min, Math.Min(max, (int)value));
        }

        private void CloseYoutubeWatch()
        {
            watchOwner = watchVideo = null;
            if (watchTimer != null) { watchTimer.Dispose(); watchTimer = null; }
            if (watchClip != null) { surface.Controls.Remove(watchClip); watchClip.Dispose(); watchClip = null; }
            watchView = null;
        }
    }
}
