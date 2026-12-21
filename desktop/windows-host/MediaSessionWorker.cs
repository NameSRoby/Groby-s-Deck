using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Media.Control;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;

// Runs only in the headless child. WinRT calls live on one MTA thread. Events
// only wake the reader, never access a session or write into the protocol.
namespace Groby.Deck.WindowsHost
{
    internal sealed class MediaSessionWorker
    {
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly AutoResetEvent changed = new AutoResetEvent(false);
        private volatile bool closed;
        private string pending;
        private string artworkKey, hash, artwork = "";
        private DateTime attempted;
        private Manager manager;

        // Use the metadata shipped with Windows. No developer SDK is required.
        private static T Wait<T>(Windows.Foundation.IAsyncOperation<T> operation)
        {
            using (var done = new ManualResetEventSlim()) {
                operation.Completed = (result, status) => done.Set();
                done.Wait();
                return operation.GetResults();
            }
        }

        internal static int Run(string provider, string action)
        {
            int result = 1;
            var thread = new Thread(delegate() {
                try { new MediaSessionWorker().Start(provider, action); result = 0; }
                catch { /* The supervisor owns fallback and retry. */ }
            });
            thread.SetApartmentState(ApartmentState.MTA);
            thread.Start();
            thread.Join();
            return result;
        }

        private static bool Matches(string source, string provider)
        {
            string id = (source ?? "").ToLowerInvariant();
            bool apple = id.Contains("apple") && id.Contains("music");
            switch (provider) {
                case "auto": return apple || id.Contains("tidal") || id.Contains("spotify");
                case "tidal": return id.Contains("tidal");
                case "spotify": return id.Contains("spotify");
                case "apple-music": return apple;
                default: return false;
            }
        }

        private Session Find(string provider)
        {
            var current = manager.GetCurrentSession();
            return manager.GetSessions().Where(s => Matches(s.SourceAppUserModelId, provider))
                .OrderByDescending(s => s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                .ThenByDescending(s => current != null && current.SourceAppUserModelId == s.SourceAppUserModelId)
                .ThenBy(s => s.SourceAppUserModelId).FirstOrDefault();
        }

        private void Command(string id, string provider, string action)
        {
            bool ok = false;
            string error = "media_control_unavailable";
            try {
                var targets = manager.GetSessions().Where(s => Matches(s.SourceAppUserModelId, provider)).Take(2).ToArray();
                if (targets.Length != 1 || provider == "auto") error = "media_session_unavailable";
                else {
                    var session = targets[0];
                    switch (action) {
                        case "pause": ok = Wait(session.TryPauseAsync()); break;
                        case "resume": ok = Wait(session.TryPlayAsync()); break;
                        case "next": ok = Wait(session.TrySkipNextAsync()); break;
                        case "previous": ok = Wait(session.TrySkipPreviousAsync()); break;
                    }
                    error = ok ? "" : "media_control_rejected";
                }
            } catch { }
            Console.WriteLine(json.Serialize(new { type = "controlReply", id, ok, error }));
        }

        private void ReadCommands()
        {
            try {
                for (;;) {
                    string line = Console.ReadLine();
                    if (line == null || line.Length > 80 || Interlocked.CompareExchange(ref pending, line, null) != null) break;
                    changed.Set();
                }
            } catch (IOException) { }
            finally { closed = true; changed.Set(); }
        }

        private void Start(string provider, string action)
        {
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
            manager = Wait(Manager.RequestAsync());
            if (action != "observe") { Command("0", provider, action); return; }
            manager.SessionsChanged += (sender, args) => changed.Set();
            manager.CurrentSessionChanged += (sender, args) => changed.Set();
            new Thread(ReadCommands) { IsBackground = true }.Start();
            Console.WriteLine(json.Serialize(new { type = "controlReady" }));
            string previous = null;
            DateTime last = DateTime.MinValue;
            while (!closed) {
                string request = Interlocked.Exchange(ref pending, null);
                if (request != null) {
                    var parts = request.Split(':');
                    long id;
                    if (parts.Length != 3 || !long.TryParse(parts[0], out id)) return;
                    Command(parts[0], parts[1], parts[2]);
                }
                string fingerprint;
                object snapshot;
                bool available;
                try {
                    var session = Find(provider);
                    available = session != null;
                    snapshot = Snapshot(session, provider, out fingerprint);
                } catch {
                    available = false;
                    snapshot = Snapshot(null, provider, out fingerprint);
                }
                if (previous != fingerprint || (DateTime.UtcNow - last).TotalSeconds >= 5) {
                    Console.WriteLine(json.Serialize(snapshot));
                    previous = fingerprint;
                    last = DateTime.UtcNow;
                }
                changed.WaitOne(available ? 1000 : 5000);
            }
        }

        private object Snapshot(Session session, string provider, out string fingerprint)
        {
            if (session == null) {
                artworkKey = hash = null;
                artwork = "";
                fingerprint = "";
                return new { schemaVersion = 2, available = false, source = provider };
            }
            var media = Wait(session.TryGetMediaPropertiesAsync());
            var status = session.GetPlaybackInfo().PlaybackStatus.ToString();
            var timeline = session.GetTimelineProperties();
            var now = DateTimeOffset.UtcNow;
            long positionMs = (long)timeline.Position.TotalMilliseconds;
            long durationMs = (long)timeline.EndTime.TotalMilliseconds;
            if (status == "Playing" && timeline.LastUpdatedTime.Year > 2000)
                positionMs += Math.Max(0, (long)(now - timeline.LastUpdatedTime).TotalMilliseconds);
            if (durationMs > 0) positionMs = Math.Min(positionMs, durationMs);
            string source = session.SourceAppUserModelId, title = media.Title, artist = media.Artist, album = media.AlbumTitle;
            string key = json.Serialize(new[] { source, title, artist, album });
            RefreshArtwork(key, DateTime.UtcNow, () => ReadArtwork(media));
            fingerprint = key + "|" + status + "|" + durationMs + "|" + (status == "Playing" ? positionMs / 2000 : positionMs) + "|" + hash;
            return new { schemaVersion = 2, available = true, source, title, artist, album, status,
                artworkUrl = artwork, positionMs, durationMs, observedAt = now.ToUnixTimeMilliseconds() };
        }

        private void RefreshArtwork(string key, DateTime now, Action load)
        {
            if (artworkKey != key) {
                artworkKey = key;
                hash = null;
                artwork = "";
                attempted = DateTime.MinValue;
            }
            if ((now - attempted).TotalSeconds >= 2) {
                attempted = now;
                try { load(); } catch { /* Retain only this track's last successful cover. */ }
            }
        }

        private void ReadArtwork(GlobalSystemMediaTransportControlsSessionMediaProperties media)
        {
            if (media.Thumbnail == null) return;
            byte[] data;
            using (var stream = Wait(media.Thumbnail.OpenReadAsync()))
            using (var reader = new Windows.Storage.Streams.DataReader(stream.GetInputStreamAt(0))) {
                if (stream.Size < 1 || stream.Size > 1048576) return;
                uint size = (uint)stream.Size;
                if (Wait(reader.LoadAsync(size)) != size) return;
                data = new byte[size];
                reader.ReadBytes(data);
            }
            SetArtwork(data);
        }

        private void SetArtwork(byte[] data)
        {
            string digest;
            using (var sha = SHA256.Create()) digest = Convert.ToBase64String(sha.ComputeHash(data));
            if (hash == digest) return;
            using (var input = new MemoryStream(data, false))
            using (var image = Image.FromStream(input))
            using (var small = new Bitmap(128, 128))
            using (var output = new MemoryStream()) {
                if (image.Width > 8192 || image.Height > 8192) return;
                double scale = 128.0 / Math.Max(image.Width, image.Height);
                int w = Math.Max(1, (int)Math.Round(image.Width * scale)), h = Math.Max(1, (int)Math.Round(image.Height * scale));
                using (var graphics = Graphics.FromImage(small)) {
                    graphics.Clear(Color.Black);
                    graphics.DrawImage(image, (128 - w) / 2, (128 - h) / 2, w, h);
                }
                var codec = ImageCodecInfo.GetImageEncoders().First(c => c.MimeType == "image/jpeg");
                foreach (long quality in new long[] { 85, 70, 55, 40, 25 }) {
                    using (var parameters = new EncoderParameters(1)) {
                        parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
                        output.SetLength(0);
                        output.Position = 0;
                        small.Save(output, codec, parameters);
                    }
                    if (output.Length > 9000) continue;
                    artwork = "data:image/jpeg;base64," + Convert.ToBase64String(output.ToArray());
                    hash = digest;
                    break;
                }
            }
        }
    }
}
