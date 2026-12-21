using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;

internal static class ReleaseTools
{
    // Extract the exact signed executable and license from the verified ZIP.
    // Never brand the shared cache or the Node process running the build.
    private static void Runtime(string destination)
    {
        const string version = "26.13.1";
        const string digest = "e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7";
        const string name = "node-v" + version + "-win-x64";
        string zip = Path.Combine(@"runtime\build\node-release",version,name + ".zip");
        WindowsPrerequisites.Fetch("https://nodejs.org/dist/v" + version + "/" + name + ".zip",zip,digest);
        Directory.CreateDirectory(destination);
        string output = Path.Combine(destination,"Grobys-Deck-Node.exe");
        string temp = output + "." + Guid.NewGuid().ToString("N") + ".exe";
        try {
            using (var archive = ZipFile.OpenRead(zip)) {
                archive.GetEntry(name + "/node.exe").ExtractToFile(temp);
                archive.GetEntry(name + "/LICENSE").ExtractToFile(Path.Combine(destination,"NODE-LICENSE.txt"),true);
            }
            WindowsPrerequisites.VerifySigner(temp,"OpenJS Foundation");
            Groby.RuntimeBrand.Apply(temp);
            if (FileVersionInfo.GetVersionInfo(temp).FileDescription != "Grobys Deck Runtime")
                throw new InvalidDataException("Runtime branding verification failed.");
            using (var check = Process.Start(new ProcessStartInfo(temp,
                "-e \"if(process.platform!=='win32'||process.arch!=='x64'||!process.allowedNodeEnvironmentFlags.has('--allow-net'))process.exit(1)\"")
                { UseShellExecute=false, CreateNoWindow=true })) {
                check.WaitForExit();
                if (check.ExitCode != 0) throw new InvalidDataException("Runtime startup or isolation check failed.");
            }
            WindowsPrerequisites.Commit(temp,output);
        } finally { File.Delete(temp); }
    }

    private static byte[] IconImage(int size, FontFamily font, string destination)
    {
        using (var bitmap = new Bitmap(size,size,PixelFormat.Format32bppArgb))
        using (var graphics = Graphics.FromImage(bitmap))
        using (var border = new GraphicsPath())
        using (var glyph = new GraphicsPath())
        using (var transform = new Matrix())
        using (var edge = new Pen(ColorTranslator.FromHtml("#233055"),Math.Max(1f,size*.025f)))
        using (var surface = new SolidBrush(ColorTranslator.FromHtml("#050507")))
        using (var accent = new SolidBrush(ColorTranslator.FromHtml("#a8002d")))
        using (var format = StringFormat.GenericTypographic)
        using (var stream = new MemoryStream())
        using (var writer = new BinaryWriter(stream)) {
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            int inset = Math.Max(1,(int)Math.Round(size*.055));
            int d = 2*Math.Max(2,(int)Math.Round(size*.1)), far = size-inset-d;
            border.AddArc(inset,inset,d,d,180,90);
            border.AddArc(far,inset,d,d,270,90);
            border.AddArc(far,far,d,d,0,90);
            border.AddArc(inset,far,d,d,90,90);
            border.CloseFigure();
            graphics.FillPath(surface,border);
            graphics.DrawPath(edge,border);
            glyph.AddString("G",font,(int)FontStyle.Bold,size*.8f,PointF.Empty,format);
            var bounds = glyph.GetBounds();
            transform.Translate((size-bounds.Width)/2-bounds.Left-size*.008f,(size-bounds.Height)/2-bounds.Top);
            glyph.Transform(transform);
            if (size >= 64)
                using (var glow = new Pen(Color.FromArgb(72,139,0,31),Math.Max(1.5f,size*.012f)) { LineJoin = LineJoin.Round })
                    graphics.DrawPath(glow,glyph);
            graphics.FillPath(accent,glyph);
            if (size == 256) {
                bitmap.Save(Path.Combine(destination,@"assets\Grobys-Deck.png"),ImageFormat.Png);
                bitmap.Save(Path.Combine(destination,@"public\core\Grobys-Deck.png"),ImageFormat.Png);
            }
            writer.Write(40); writer.Write(size); writer.Write(size*2);
            writer.Write((ushort)1); writer.Write((ushort)32); writer.Write(0); writer.Write(size*size*4);
            writer.Write(new byte[16]);
            for (int y=size-1;y>=0;y--) for (int x=0;x<size;x++) writer.Write(bitmap.GetPixel(x,y).ToArgb());
            writer.Write(new byte[((size+31)/32)*4*size]);
            return stream.ToArray();
        }
    }

    private static void Icon(string file, string destination)
    {
        Directory.CreateDirectory(Path.Combine(destination,"assets"));
        Directory.CreateDirectory(Path.Combine(destination,@"public\core"));
        var images = new List<byte[]>();
        int[] sizes = {16,24,32,48,64,128,256};
        using (var fonts = new PrivateFontCollection()) {
            fonts.AddFontFile(Path.GetFullPath(file));
            using (var family = fonts.Families[0])
                foreach (int size in sizes) images.Add(IconImage(size,family,destination));
        }
        using (var writer = new BinaryWriter(File.Create(Path.Combine(destination,@"assets\Grobys-Deck.ico")))) {
            writer.Write((ushort)0); writer.Write((ushort)1); writer.Write((ushort)sizes.Length);
            int offset = 6+16*sizes.Length;
            for (int i=0;i<sizes.Length;i++) {
                writer.Write((byte)sizes[i]); writer.Write((byte)sizes[i]); writer.Write((ushort)0);
                writer.Write((ushort)1); writer.Write((ushort)32);
                writer.Write(images[i].Length); writer.Write(offset); offset+=images[i].Length;
            }
            foreach (var bytes in images) writer.Write(bytes);
        }
    }

    internal static int Main(string[] args)
    {
        try {
            if (args[0]=="runtime") Runtime(args[1]);
            else if (args[0]=="icon") Icon(args[1],args.Length>2 ? args[2] : Directory.GetCurrentDirectory());
            else if (args[0]=="archive") ZipFile.CreateFromDirectory(args[1],args[2],CompressionLevel.Optimal,false);
            else return 2;
            return 0;
        } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
