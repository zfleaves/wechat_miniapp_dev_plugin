using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;

// Capture only the selected IDE HWND. No desktop capture or window activation.
class Capture {
    struct Rect { public int X, Y, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder text, int max);
    delegate bool WindowCallback(IntPtr h, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr data);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out Rect rect, int size);

    static bool IsIde(IntPtr h, out uint pid) {
        GetWindowThreadProcessId(h, out pid);
        var title = new System.Text.StringBuilder(512);
        GetWindowText(h, title, title.Capacity);
        if (title.ToString() != "WeChat Web Devtools" || !IsWindowVisible(h)) return false;
        try {
            using (var process = Process.GetProcessById((int)pid))
                return process.ProcessName == "微信开发者工具" || process.ProcessName == "wechatdevtools";
        } catch (ArgumentException) { return false; }
    }

    static void ListWindows() {
        EnumWindows(delegate(IntPtr h, IntPtr unused) {
            uint pid;
            if (!IsIde(h, out pid)) return true;
            // DWMWA_EXTENDED_FRAME_BOUNDS excludes invisible resize borders, as does WGC.
            Rect r;
            if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
            var screen = System.Windows.Forms.Screen.FromHandle(h).Bounds;
            Console.WriteLine("{0} {1} {2} {3} {4} {5} {6} {7} {8} {9} {10} {11}|WeChat Web Devtools",
                h, r.X, r.Y, r.Right-r.X, r.Bottom-r.Y, IsZoomed(h)?1:0, IsIconic(h)?1:0,
                GetForegroundWindow()!=h?1:0, GetDpiForWindow(h), screen.Width, screen.Height, pid);
            return true;
        }, IntPtr.Zero);
    }

    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IGraphicsCaptureItemInterop {
        [return: MarshalAs(UnmanagedType.IUnknown)]
        object CreateForWindow(IntPtr window, ref Guid iid);
    }
    [ComImport, Guid("5B0D3235-4DBA-4D44-865E-8F1D0E4FD04D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMemoryBufferByteAccess {
        void GetBuffer(out IntPtr data, out uint capacity);
    }
    [DllImport("d3d11.dll", PreserveSig=false)]
    static extern void D3D11CreateDevice(IntPtr adapter, int type, IntPtr software, uint flags,
        IntPtr levels, uint count, uint sdk, out IntPtr device, IntPtr level, IntPtr context);
    [DllImport("d3d11.dll", PreserveSig=false)]
    static extern void CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, [MarshalAs(UnmanagedType.IInspectable)] out object device);

    static IDirect3DDevice CreateDevice() {
        IntPtr d3d, dxgi = IntPtr.Zero;
        D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out d3d, IntPtr.Zero, IntPtr.Zero);
        try {
            var iid = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(d3d, ref iid, out dxgi));
            object device;
            CreateDirect3D11DeviceFromDXGIDevice(dxgi, out device);
            return (IDirect3DDevice)device;
        } finally {
            if (dxgi != IntPtr.Zero) Marshal.Release(dxgi);
            Marshal.Release(d3d);
        }
    }

    static void CopyPixels(Direct3D11CaptureFrame frame, Rectangle crop, byte[] pixels) {
        var op = SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface);
        var timer = Stopwatch.StartNew();
        while (op.Status == Windows.Foundation.AsyncStatus.Started) {
            if (timer.ElapsedMilliseconds > 2000) throw new TimeoutException("WGC surface timeout");
            Thread.Sleep(1);
        }
        using (var bitmap = op.GetResults())
        using (var buffer = bitmap.LockBuffer(BitmapBufferAccessMode.Read))
        using (var reference = buffer.CreateReference()) {
            IntPtr data;
            uint capacity;
            ((IMemoryBufferByteAccess)reference).GetBuffer(out data, out capacity);
            var plane = buffer.GetPlaneDescription(0);
            int offset = plane.StartIndex + crop.Y * plane.Stride + crop.X * 4;
            int row = crop.Width * 4;
            if (offset < 0 || plane.Stride < row || offset + (long)(crop.Height-1)*plane.Stride + row > capacity)
                throw new IOException("Invalid WGC surface stride");
            for (int i=0; i<crop.Height; i++)
                Marshal.Copy(IntPtr.Add(data, offset + i*plane.Stride), pixels, i*row, row);
        }
    }

    static int Record(IntPtr hwnd, uint pid, Direct3D11CaptureFramePool pool, Rectangle bounds, string[] args) {
        bool snapshot = args.Length == 1;
        var crop = snapshot ? bounds : new Rectangle(int.Parse(args[1]), int.Parse(args[2]), int.Parse(args[3]), int.Parse(args[4]));
        int fps = snapshot ? 1 : int.Parse(args[5]);
        if (!bounds.Contains(crop) || crop.Width<=0 || crop.Height<=0 || fps<1 || fps>60) return 3;
        var pixels = new byte[checked(crop.Width*crop.Height*4)];
        var clock = Stopwatch.StartNew();
        long written = 0;
        var sinceFrame = Stopwatch.StartNew();
        using (var output = Console.OpenStandardOutput()) {
            while ((snapshot || !File.Exists(args[8])) && clock.Elapsed.TotalHours < 4) {
                uint current;
                if (IsIconic(hwnd) || !IsWindowVisible(hwnd) || GetWindowThreadProcessId(hwnd,out current)==0 || current!=pid) return 4;
                using (var frame = pool.TryGetNextFrame()) {
                    if (frame != null) {
                        if (frame.ContentSize.Width != bounds.Width || frame.ContentSize.Height != bounds.Height) return 4;
                        CopyPixels(frame, crop, pixels);
                        sinceFrame.Restart();
                        if (snapshot) {
                            using (var bmp = new Bitmap(bounds.Width,bounds.Height,PixelFormat.Format32bppRgb)) {
                                var bits = bmp.LockBits(bounds, ImageLockMode.WriteOnly, bmp.PixelFormat);
                                try { Marshal.Copy(pixels,0,bits.Scan0,pixels.Length); }
                                finally { bmp.UnlockBits(bits); }
                                bmp.Save(output,ImageFormat.Png);
                            }
                            return 0;
                        }
                        if (written==0) clock.Restart();
                    } else if (sinceFrame.ElapsedMilliseconds > 5000) {
                        throw new TimeoutException("WGC frame stream stalled");
                    } else if (written==0) {
                        if (clock.ElapsedMilliseconds>3000) throw new TimeoutException("WGC first frame timeout");
                        Thread.Sleep(10);
                        continue;
                    }
                }
                output.Write(pixels,0,pixels.Length);
                long delay = ++written*1000/fps - clock.ElapsedMilliseconds;
                if (delay>0) Thread.Sleep((int)delay);
            }
        }
        return 0;
    }

    static int Main(string[] args) {
        try {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            if (args.Length == 0) { ListWindows(); return 0; }
            var h = new IntPtr(long.Parse(args[0]));
            uint pid;
            if (!IsIde(h, out pid) || IsIconic(h) || (args.Length>1 && pid!=uint.Parse(args[9]))) return 2;
            if (!GraphicsCaptureSession.IsSupported()) throw new NotSupportedException("WGC unavailable");
            var factory = (IGraphicsCaptureItemInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
            var iid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
            var item = (GraphicsCaptureItem)factory.CreateForWindow(h,ref iid);
            Rect rect;
            if (DwmGetWindowAttribute(h,9,out rect,16)!=0) return 2;
            var bounds = new Rectangle(0,0,rect.Right-rect.X,rect.Bottom-rect.Y);
            if (args.Length>1 && (bounds.Width!=int.Parse(args[6]) || bounds.Height!=int.Parse(args[7]))) return 3;
            var size = item.Size;
            size.Width = bounds.Width;
            size.Height = bounds.Height;
            using (var device = CreateDevice())
            using (var pool = Direct3D11CaptureFramePool.CreateFreeThreaded(device, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, size))
            using (var session = pool.CreateCaptureSession(item)) {
                session.StartCapture();
                return Record(h,pid,pool,bounds,args);
            }
        } catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
    }
}

