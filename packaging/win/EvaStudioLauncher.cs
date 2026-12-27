using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("EVA Telemetry Studio")]
[assembly: AssemblyDescription("Evangelion Entry-Plug Telemetry HUD Studio & Video Renderer")]
[assembly: AssemblyCompany("EVA Telemetry Studio")]
[assembly: AssemblyProduct("EVA Telemetry Studio")]
[assembly: AssemblyCopyright("MIT License - byakko-the-kat")]
[assembly: AssemblyVersion("1.2.3.0")]
[assembly: AssemblyFileVersion("1.2.3.0")]

namespace EvaStudioLauncher
{
    static class NativeJob
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        public const int JobObjectExtendedLimitInformation = 9;
        public const uint JOB_OBJECT_LIMIT_BREAKAWAY_OK = 0x00000800;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetInformationJobObject(
            IntPtr hJob,
            int infoClass,
            IntPtr lpJobObjectInfo,
            uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        public static IntPtr CreateKillOnCloseJob()
        {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) return IntPtr.Zero;

            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;

            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(job, JobObjectExtendedLimitInformation, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
            return job;
        }
    }

    sealed class StudioAppContext : ApplicationContext
    {
        private const int RuntimeApiVersion = 1;
        private const int RestartExitCode = 42;

        private readonly string _baseDir;
        private readonly string _bundledAppDir;
        private readonly string _bundledVersion;
        private readonly string _nodeExe;
        private readonly string _binDir;
        private readonly string _dataDir;
        private readonly string _cacheDir;
        private readonly string _exportsDir;
        private readonly string _updatesDir;
        private readonly string _activeUpdateFile;
        private readonly string _rollbackFile;
        private readonly string _logFile;
        private readonly string _instanceFile;
        private readonly string _token;
        private readonly int _port;
        private readonly string _url;
        private readonly NotifyIcon _tray;
        private readonly IntPtr _jobHandle;
        private readonly object _lifecycleLock = new object();

        private Process _nodeProc;
        private StreamWriter _logWriter;
        private int _launchGeneration;
        private volatile bool _exiting;

        public StudioAppContext(string baseDir)
        {
            _baseDir = baseDir;
            _bundledAppDir = Path.Combine(baseDir, "app");
            _nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
            _binDir = Path.Combine(baseDir, "bin");
            _bundledVersion = ReadBundledVersion(_bundledAppDir);

            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string videos = Environment.GetFolderPath(Environment.SpecialFolder.MyVideos);
            if (string.IsNullOrEmpty(videos))
            {
                videos = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Videos");
            }

            _dataDir = Path.Combine(roaming, "EVA Telemetry Studio");
            _cacheDir = Path.Combine(local, "EVA Telemetry Studio");
            _exportsDir = Path.Combine(videos, "EVA Telemetry Studio");
            _updatesDir = Path.Combine(_dataDir, "updates");
            _activeUpdateFile = Path.Combine(_updatesDir, "active.json");
            _rollbackFile = Path.Combine(_updatesDir, "last-rollback.json");
            string logsDir = Path.Combine(_cacheDir, "logs");
            _logFile = Path.Combine(logsDir, "server.log");
            _instanceFile = Path.Combine(_cacheDir, "instance.json");

            Directory.CreateDirectory(_dataDir);
            Directory.CreateDirectory(_cacheDir);
            Directory.CreateDirectory(_exportsDir);
            Directory.CreateDirectory(_updatesDir);
            Directory.CreateDirectory(logsDir);

            _token = GenerateToken();
            _port = PickFreePort(4000, 4020);
            _url = "http://127.0.0.1:" + _port;
            _jobHandle = NativeJob.CreateKillOnCloseJob();

            var menu = new ContextMenuStrip();
            menu.Items.Add("Open EVA Telemetry Studio", null, (s, e) => OpenUrl(_url));
            menu.Items.Add("Open Exports Folder", null, (s, e) => OpenPath(ResolveCurrentExportsDir()));
            menu.Items.Add("View Server Log", null, (s, e) => OpenPath(_logFile));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quit EVA Telemetry Studio", null, (s, e) => ShutdownAndExit());

            Icon appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application;
            _tray = new NotifyIcon
            {
                Icon = appIcon,
                Text = "EVA Telemetry Studio (" + _url + ")",
                ContextMenuStrip = menu,
                Visible = true
            };
            _tray.DoubleClick += (s, e) => OpenUrl(_url);

            if (!File.Exists(_nodeExe) || !File.Exists(Path.Combine(_bundledAppDir, "server.js")))
            {
                MessageBox.Show(
                    "EVA Telemetry Studio files are incomplete.\nMissing runtime/node.exe or app/server.js.\nPlease re-extract the full ZIP archive.",
                    "EVA Telemetry Studio",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                Cleanup();
                Environment.Exit(1);
                return;
            }

            _logWriter = new StreamWriter(_logFile, false, Encoding.UTF8) { AutoFlush = true };
            ThreadPool.QueueUserWorkItem(_ => BootServer(true, true));
        }

        private static string ReadBundledVersion(string appDir)
        {
            try
            {
                string pkgPath = Path.Combine(appDir, "package.json");
                if (File.Exists(pkgPath))
                {
                    var js = new JavaScriptSerializer();
                    var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(pkgPath, Encoding.UTF8));
                    object val;
                    if (dict != null && dict.TryGetValue("version", out val) && val != null)
                    {
                        return val.ToString();
                    }
                }
            }
            catch { }
            return "1.2.2";
        }

        private static int[] ParseSemver(string ver)
        {
            string s = (ver ?? "").Trim();
            if (s.StartsWith("v", StringComparison.OrdinalIgnoreCase)) s = s.Substring(1);
            int dash = s.IndexOf('-');
            if (dash >= 0) s = s.Substring(0, dash);
            string[] parts = s.Split('.');
            int[] nums = new int[3];
            for (int i = 0; i < 3 && i < parts.Length; i++)
            {
                int parsed;
                if (int.TryParse(parts[i], out parsed)) nums[i] = parsed;
            }
            return nums;
        }

        private static int CompareSemver(string a, string b)
        {
            int[] pa = ParseSemver(a);
            int[] pb = ParseSemver(b);
            for (int i = 0; i < 3; i++)
            {
                if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
            }
            return 0;
        }

        private static string GenerateToken()
        {
            byte[] bytes = new byte[16];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            var sb = new StringBuilder(32);
            foreach (byte b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }

        private static int PickFreePort(int start, int end)
        {
            for (int p = start; p <= end; p++)
            {
                try
                {
                    var listener = new TcpListener(IPAddress.Loopback, p);
                    listener.Start();
                    listener.Stop();
                    return p;
                }
                catch { }
            }
            var ep = new TcpListener(IPAddress.Loopback, 0);
            ep.Start();
            int chosen = ((IPEndPoint)ep.LocalEndpoint).Port;
            ep.Stop();
            return chosen;
        }

        private void RecordRollback(string failedVersion, string reason)
        {
            try { if (File.Exists(_activeUpdateFile)) File.Delete(_activeUpdateFile); } catch { }
            try
            {
                var js = new JavaScriptSerializer();
                var payload = new Dictionary<string, object>();
                payload["failedVersion"] = failedVersion ?? "unknown";
                payload["reason"] = reason ?? "Unknown error";
                payload["rolledBackAt"] = DateTime.UtcNow.ToString("o");
                File.WriteAllText(_rollbackFile, js.Serialize(payload), Encoding.UTF8);
            }
            catch { }
            WriteLog("[Launcher] Rolled back hot-patch v" + (failedVersion ?? "unknown") + ": " + reason);
        }

        private void ResolveAppDir(bool allowHotPatch, out string appDir, out bool isHotPatch, out string hotVersion)
        {
            appDir = _bundledAppDir;
            isHotPatch = false;
            hotVersion = null;

            if (!allowHotPatch || !File.Exists(_activeUpdateFile)) return;

            try
            {
                var js = new JavaScriptSerializer();
                var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(_activeUpdateFile, Encoding.UTF8));
                if (dict == null) return;

                object vObj, dObj, apiObj, pvObj, attObj;
                if (!dict.TryGetValue("version", out vObj) || !dict.TryGetValue("dir", out dObj)) return;
                string ver = vObj != null ? vObj.ToString() : "";
                string dir = dObj != null ? dObj.ToString() : "";
                if (string.IsNullOrEmpty(ver) || string.IsNullOrEmpty(dir)) return;

                int runtimeApi = RuntimeApiVersion;
                if (dict.TryGetValue("runtimeApi", out apiObj) && apiObj != null)
                {
                    int.TryParse(apiObj.ToString(), out runtimeApi);
                }
                if (runtimeApi != RuntimeApiVersion)
                {
                    WriteLog("[Launcher] Ignoring hot-patch v" + ver + ": runtimeApi " + runtimeApi + " != " + RuntimeApiVersion);
                    return;
                }

                // If user manually installed a newer or equal full portable ZIP, ignore stale hot-patch
                if (CompareSemver(ver, _bundledVersion) <= 0)
                {
                    try { File.Delete(_activeUpdateFile); } catch { }
                    WriteLog("[Launcher] Bundled v" + _bundledVersion + " >= hot-patch v" + ver + "; using bundled app.");
                    return;
                }

                if (!File.Exists(Path.Combine(dir, "server.js")))
                {
                    RecordRollback(ver, "Missing server.js in hot-patch directory");
                    return;
                }

                bool pendingVerify = false;
                if (dict.TryGetValue("pendingVerify", out pvObj) && pvObj is bool)
                {
                    pendingVerify = (bool)pvObj;
                }
                int attempts = 0;
                if (dict.TryGetValue("attempts", out attObj) && attObj != null)
                {
                    int.TryParse(attObj.ToString(), out attempts);
                }

                if (pendingVerify && attempts >= 1)
                {
                    RecordRollback(ver, "Previous boot failed before health confirmation");
                    return;
                }

                if (pendingVerify)
                {
                    dict["attempts"] = attempts + 1;
                    try
                    {
                        File.WriteAllText(_activeUpdateFile, js.Serialize(dict), Encoding.UTF8);
                    }
                    catch { }
                }

                appDir = dir;
                isHotPatch = true;
                hotVersion = ver;
            }
            catch (Exception ex)
            {
                WriteLog("[Launcher] Error reading active.json, falling back to bundled app: " + ex.Message);
            }
        }

        private void BootServer(bool openBrowserWhenReady, bool allowHotPatch)
        {
            if (_exiting) return;

            string appDir;
            bool isHotPatch;
            string hotVersion;
            int myGen;
            Process proc;

            lock (_lifecycleLock)
            {
                if (_exiting) return;
                ResolveAppDir(allowHotPatch, out appDir, out isHotPatch, out hotVersion);
                _launchGeneration++;
                myGen = _launchGeneration;

                WriteLog("[Launcher] Booting " + (isHotPatch ? ("hot-patch v" + hotVersion) : ("bundled v" + _bundledVersion)) + " on " + _url);

                var psi = new ProcessStartInfo
                {
                    FileName = _nodeExe,
                    Arguments = "\"" + Path.Combine(appDir, "server.js") + "\"",
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    RedirectStandardInput = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };

                string origPath = Environment.GetEnvironmentVariable("PATH") ?? "";
                psi.EnvironmentVariables["PATH"] = _binDir + ";" + Path.Combine(_baseDir, "runtime") + ";" + origPath;
                psi.EnvironmentVariables["PORT"] = _port.ToString();
                psi.EnvironmentVariables["EVA_BUNDLED_APP"] = "1";
                psi.EnvironmentVariables["EVA_BUNDLED_APP_DIR"] = _bundledAppDir;
                psi.EnvironmentVariables["EVA_BUNDLED_VERSION"] = _bundledVersion;
                psi.EnvironmentVariables["EVA_RUNTIME_API"] = RuntimeApiVersion.ToString();
                psi.EnvironmentVariables["EVA_HOT_UPDATE_ACTIVE"] = isHotPatch ? "1" : "0";
                psi.EnvironmentVariables["EVA_SUPPORTS_RESTART"] = "1";
                psi.EnvironmentVariables["EVA_DISABLE_PARENT_SCAN"] = "1";
                psi.EnvironmentVariables["EVA_INSTANCE_TOKEN"] = _token;
                psi.EnvironmentVariables["EVA_DATA_DIR"] = _dataDir;
                psi.EnvironmentVariables["EVA_CACHE_DIR"] = _cacheDir;
                psi.EnvironmentVariables["EVA_EXPORTS_DIR"] = _exportsDir;
                psi.EnvironmentVariables["EVA_FFMPEG_PATH"] = Path.Combine(_binDir, "ffmpeg.exe");
                psi.EnvironmentVariables["EVA_FFPROBE_PATH"] = Path.Combine(_binDir, "ffprobe.exe");

                proc = new Process { StartInfo = psi, EnableRaisingEvents = true };
                proc.OutputDataReceived += (s, e) => { if (e.Data != null) WriteLog(e.Data); };
                proc.ErrorDataReceived += (s, e) => { if (e.Data != null) WriteLog("[ERR] " + e.Data); };
                proc.Exited += (s, e) =>
                {
                    if (_exiting) return;
                    int exitCode = -1;
                    try { exitCode = proc.ExitCode; } catch { }
                    if (exitCode == RestartExitCode)
                    {
                        WriteLog("[Launcher] In-place restart requested (exit code 42). Relaunching...");
                        ThreadPool.QueueUserWorkItem(_ =>
                        {
                            Thread.Sleep(250);
                            if (!_exiting && myGen == _launchGeneration)
                            {
                                BootServer(false, true);
                            }
                        });
                    }
                    else
                    {
                        WriteLog("[Launcher] Server process exited with code " + exitCode);
                    }
                };

                try
                {
                    proc.Start();
                    if (_jobHandle != IntPtr.Zero)
                    {
                        NativeJob.AssignProcessToJobObject(_jobHandle, proc.Handle);
                    }
                    proc.BeginOutputReadLine();
                    proc.BeginErrorReadLine();
                    _nodeProc = proc;
                }
                catch (Exception ex)
                {
                    WriteLog("[Launcher] Failed to spawn node.exe: " + ex.Message);
                    if (isHotPatch)
                    {
                        RecordRollback(hotVersion, "Failed to spawn hot-patch process: " + ex.Message);
                        ThreadPool.QueueUserWorkItem(_ => BootServer(openBrowserWhenReady, false));
                        return;
                    }
                    MessageBox.Show(
                        "EVA Telemetry Studio failed to start.\nCheck log: " + _logFile,
                        "EVA Telemetry Studio",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    ShutdownAndExit();
                    return;
                }
            }

            // Wait for /api/health outside the lifecycle lock
            int maxChecks = isHotPatch ? 52 : 80;
            bool ready = false;
            for (int i = 0; i < maxChecks; i++)
            {
                if (_exiting || myGen != _launchGeneration) return;
                bool hasExited = false;
                try { hasExited = proc.HasExited; } catch { hasExited = true; }
                if (hasExited) break;
                if (CheckHealth(_url, _token))
                {
                    ready = true;
                    break;
                }
                Thread.Sleep(250);
            }

            if (ready)
            {
                try
                {
                    File.WriteAllText(_instanceFile, "{\"port\":" + _port + ",\"token\":\"" + _token + "\"}", Encoding.UTF8);
                }
                catch { }
                if (openBrowserWhenReady)
                {
                    OpenUrl(_url);
                    try
                    {
                        _tray.ShowBalloonTip(2500, "EVA Telemetry Studio", "Running at " + _url + " — right-click tray icon to quit.", ToolTipIcon.Info);
                    }
                    catch { }
                }
            }
            else if (!_exiting && myGen == _launchGeneration)
            {
                if (isHotPatch)
                {
                    try { if (!proc.HasExited) proc.Kill(); } catch { }
                    RecordRollback(hotVersion, "Hot-patched server failed health check within timeout");
                    Thread.Sleep(250);
                    BootServer(openBrowserWhenReady, false);
                }
                else
                {
                    MessageBox.Show(
                        "EVA Telemetry Studio failed to start.\nCheck log: " + _logFile,
                        "EVA Telemetry Studio",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    ShutdownAndExit();
                }
            }
        }

        private void WriteLog(string line)
        {
            try
            {
                lock (this)
                {
                    if (_logWriter != null) _logWriter.WriteLine(line);
                }
            }
            catch { }
        }

        public static bool CheckHealth(string baseUrl, string expectedToken)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
                req.Proxy = null;
                req.Timeout = 1000;
                req.ReadWriteTimeout = 1000;
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    string body = sr.ReadToEnd();
                    if (!body.Contains("eva-telemetry-studio")) return false;
                    if (!string.IsNullOrEmpty(expectedToken) && !body.Contains(expectedToken)) return false;
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        public static void OpenUrl(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch { }
        }

        private string ResolveCurrentExportsDir()
        {
            try
            {
                string stateFile = Path.Combine(_dataDir, ".studio-state.json");
                if (File.Exists(stateFile))
                {
                    var js = new JavaScriptSerializer();
                    var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(stateFile, Encoding.UTF8));
                    object val;
                    if (dict != null && dict.TryGetValue("customExportsDir", out val) && val != null)
                    {
                        string custom = val.ToString();
                        if (!string.IsNullOrEmpty(custom) && Directory.Exists(custom)) return custom;
                    }
                }
            }
            catch { }
            return _exportsDir;
        }

        private static void OpenPath(string target)
        {
            try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
            catch { }
        }

        private void ShutdownAndExit()
        {
            if (_exiting) return;
            _exiting = true;

            try
            {
                var req = (HttpWebRequest)WebRequest.Create(_url + "/api/shutdown");
                req.Method = "POST";
                req.Proxy = null;
                req.Timeout = 1500;
                req.Headers.Add("x-eva-token", _token);
                req.ContentLength = 0;
                using (req.GetResponse()) { }
            }
            catch { }

            try
            {
                if (_nodeProc != null && !_nodeProc.HasExited)
                {
                    try { _nodeProc.StandardInput.WriteLine("QUIT"); } catch { }
                    _nodeProc.WaitForExit(2500);
                }
            }
            catch { }

            Cleanup();
            ExitThread();
        }

        private void Cleanup()
        {
            try { if (File.Exists(_instanceFile)) File.Delete(_instanceFile); } catch { }
            try { if (_tray != null) { _tray.Visible = false; _tray.Dispose(); } } catch { }
            try
            {
                if (_nodeProc != null && !_nodeProc.HasExited) _nodeProc.Kill();
            }
            catch { }
            if (_jobHandle != IntPtr.Zero)
            {
                NativeJob.CloseHandle(_jobHandle);
            }
            try
            {
                lock (this)
                {
                    if (_logWriter != null) { _logWriter.Dispose(); _logWriter = null; }
                }
            }
            catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool createdNew;
            using (var mutex = new Mutex(true, "Local\\EVATelemetryStudio_SingleInstance", out createdNew))
            {
                if (!createdNew)
                {
                    string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                    string instFile = Path.Combine(local, "EVA Telemetry Studio", "instance.json");
                    if (File.Exists(instFile))
                    {
                        try
                        {
                            string txt = File.ReadAllText(instFile, Encoding.UTF8);
                            int idx = txt.IndexOf("\"port\":", StringComparison.Ordinal);
                            if (idx >= 0)
                            {
                                int start = idx + 7;
                                int end = start;
                                while (end < txt.Length && char.IsDigit(txt[end])) end++;
                                int port;
                                if (int.TryParse(txt.Substring(start, end - start), out port) && port > 0)
                                {
                                    string url = "http://127.0.0.1:" + port;
                                    if (StudioAppContext.CheckHealth(url, null))
                                    {
                                        StudioAppContext.OpenUrl(url);
                                        return;
                                    }
                                }
                            }
                        }
                        catch { }
                    }
                    StudioAppContext.OpenUrl("http://127.0.0.1:4000");
                    return;
                }

                string baseDir = AppDomain.CurrentDomain.BaseDirectory;
                Application.Run(new StudioAppContext(baseDir));
            }
        }
    }
}
