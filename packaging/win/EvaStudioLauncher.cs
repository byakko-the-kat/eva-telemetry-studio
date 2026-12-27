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
[assembly: AssemblyVersion("1.3.1.0")]
[assembly: AssemblyFileVersion("1.3.1.0")]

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
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ptr, (uint)length))
                {
                    CloseHandle(job);
                    return IntPtr.Zero;
                }
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
            return job;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        private const int SW_RESTORE = 9;

        public static bool TryFocusWindowByTitle(string titleSubstring)
        {
            IntPtr found = IntPtr.Zero;
            try
            {
                EnumWindows((hWnd, lParam) =>
                {
                    if (!IsWindowVisible(hWnd)) return true;
                    int len = GetWindowTextLength(hWnd);
                    if (len <= 0) return true;
                    var sb = new StringBuilder(len + 1);
                    GetWindowText(hWnd, sb, sb.Capacity);
                    string title = sb.ToString();
                    if (title.IndexOf(titleSubstring, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        found = hWnd;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);

                if (found != IntPtr.Zero)
                {
                    if (IsIconic(found)) ShowWindow(found, SW_RESTORE);
                    SetForegroundWindow(found);
                    return true;
                }
            }
            catch { }
            return false;
        }
    }

    sealed class StudioAppContext : ApplicationContext
    {
        private const int RuntimeApiVersion = 1;
        private const int RestartExitCode = 42;
        // CRITICAL: .NET 4.8 Encoding.UTF8 emits a 3-byte BOM that breaks Node's JSON.parse()!
        private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);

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
        private readonly Control _uiInvoker;
        private readonly NotifyIcon _tray;
        private readonly object _lifecycleLock = new object();

        private IntPtr _jobHandle;
        private Process _nodeProc;
        private StreamWriter _logWriter;
        private int _launchGeneration;
        private int _exitingFlag; // 0 = running, 1 = shutting down (Interlocked)

        private bool IsExiting
        {
            get { return Interlocked.CompareExchange(ref _exitingFlag, 0, 0) != 0; }
        }

        public StudioAppContext(string baseDir)
        {
            _baseDir = baseDir;
            _bundledAppDir = Path.Combine(baseDir, "app");
            _nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
            _binDir = Path.Combine(baseDir, "bin");
            _bundledVersion = ReadBundledVersion(_bundledAppDir);

            // Hidden control bound to main STA UI thread so all MessageBox/Tray/ExitThread calls marshal safely
            _uiInvoker = new Control();
            var _forceHandle = _uiInvoker.Handle;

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

            try
            {
                Directory.CreateDirectory(_dataDir);
                Directory.CreateDirectory(_cacheDir);
                Directory.CreateDirectory(_exportsDir);
                Directory.CreateDirectory(_updatesDir);
                Directory.CreateDirectory(logsDir);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "EVA Telemetry Studio could not create its data folders:\n" + ex.Message,
                    "EVA Telemetry Studio",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                Environment.Exit(1);
                return;
            }

            _token = GenerateToken();
            _port = PickFreePort(4000, 4020);
            _url = "http://127.0.0.1:" + _port;
            _jobHandle = NativeJob.CreateKillOnCloseJob();

            var menu = new ContextMenuStrip();
            menu.Items.Add("Open EVA Telemetry Studio", null, (s, e) => OpenOrFocusUrl(_url));
            menu.Items.Add("Open New Browser Tab", null, (s, e) => OpenUrl(_url));
            menu.Items.Add("Open Exports Folder", null, (s, e) => OpenFolder(ResolveCurrentExportsDir()));
            menu.Items.Add("View Server Log", null, (s, e) => OpenLogFile(_logFile));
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
            _tray.DoubleClick += (s, e) => OpenOrFocusUrl(_url);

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

            try
            {
                _logWriter = new StreamWriter(_logFile, false, Utf8NoBom) { AutoFlush = true };
            }
            catch { }

            ThreadPool.QueueUserWorkItem(_ => BootServer(true, true));
        }

        private void RunOnUi(Action action)
        {
            try
            {
                if (_uiInvoker != null && !_uiInvoker.IsDisposed && _uiInvoker.IsHandleCreated)
                {
                    if (_uiInvoker.InvokeRequired)
                    {
                        _uiInvoker.Invoke(action);
                    }
                    else
                    {
                        action();
                    }
                    return;
                }
            }
            catch { }
            action();
        }

        private static void WriteTextAtomic(string filePath, string content)
        {
            string dir = Path.GetDirectoryName(filePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = filePath + "." + Process.GetCurrentProcess().Id + "." + DateTime.UtcNow.Ticks + ".tmp";
            File.WriteAllText(tmp, content, Utf8NoBom);
            try
            {
                if (File.Exists(filePath))
                {
                    File.Replace(tmp, filePath, null);
                }
                else
                {
                    File.Move(tmp, filePath);
                }
            }
            catch
            {
                try
                {
                    if (File.Exists(filePath)) File.Delete(filePath);
                    File.Move(tmp, filePath);
                }
                catch
                {
                    try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
                    throw;
                }
            }
        }

        private static string ReadBundledVersion(string appDir)
        {
            try
            {
                string pkgPath = Path.Combine(appDir, "package.json");
                if (File.Exists(pkgPath))
                {
                    var js = new JavaScriptSerializer();
                    var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(pkgPath, Utf8NoBom));
                    object val;
                    if (dict != null && dict.TryGetValue("version", out val) && val != null)
                    {
                        return val.ToString();
                    }
                }
            }
            catch { }
            return "1.3.1";
        }

        private bool HasFreshPendingHotPatch()
        {
            try
            {
                if (!File.Exists(_activeUpdateFile)) return false;
                var js = new JavaScriptSerializer();
                var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(_activeUpdateFile, Utf8NoBom));
                if (dict == null) return false;
                object pvObj, attObj;
                if (!dict.TryGetValue("pendingVerify", out pvObj) || !(pvObj is bool) || !(bool)pvObj) return false;
                int attempts = 0;
                if (dict.TryGetValue("attempts", out attObj) && attObj != null)
                {
                    int.TryParse(attObj.ToString(), out attempts);
                }
                return attempts == 0;
            }
            catch
            {
                return false;
            }
        }

        private static bool TryParseSemver(string ver, out int major, out int minor, out int patch, out string pre)
        {
            major = minor = patch = 0;
            pre = "";
            string s = (ver ?? "").Trim();
            if (s.StartsWith("v", StringComparison.OrdinalIgnoreCase)) s = s.Substring(1);
            int dash = s.IndexOf('-');
            if (dash >= 0)
            {
                pre = s.Substring(dash + 1);
                s = s.Substring(0, dash);
            }
            string[] parts = s.Split('.');
            if (parts.Length < 2) return false;
            if (!int.TryParse(parts[0], out major) || major < 0) return false;
            if (!int.TryParse(parts[1], out minor) || minor < 0) return false;
            if (parts.Length > 2 && (!int.TryParse(parts[2], out patch) || patch < 0)) return false;
            return true;
        }

        private static int CompareSemver(string a, string b)
        {
            int aMaj, aMin, aPat, bMaj, bMin, bPat;
            string aPre, bPre;
            if (!TryParseSemver(a, out aMaj, out aMin, out aPat, out aPre)) return 0;
            if (!TryParseSemver(b, out bMaj, out bMin, out bPat, out bPre)) return 0;
            if (aMaj != bMaj) return aMaj > bMaj ? 1 : -1;
            if (aMin != bMin) return aMin > bMin ? 1 : -1;
            if (aPat != bPat) return aPat > bPat ? 1 : -1;
            bool aHasPre = !string.IsNullOrEmpty(aPre);
            bool bHasPre = !string.IsNullOrEmpty(bPre);
            if (!aHasPre && bHasPre) return 1;
            if (aHasPre && !bHasPre) return -1;
            return string.Compare(aPre, bPre, StringComparison.Ordinal);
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
                WriteTextAtomic(_rollbackFile, js.Serialize(payload));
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
                var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(_activeUpdateFile, Utf8NoBom));
                if (dict == null) return;

                object vObj, dObj, apiObj, pvObj, attObj, bundledObj;
                if (!dict.TryGetValue("version", out vObj) || !dict.TryGetValue("dir", out dObj)) return;
                string ver = vObj != null ? vObj.ToString().Trim() : "";
                string dir = dObj != null ? dObj.ToString().Trim() : "";
                if (string.IsNullOrEmpty(ver) || string.IsNullOrEmpty(dir)) return;

                // Fail closed if runtimeApi is missing or unparseable
                int runtimeApi;
                if (!dict.TryGetValue("runtimeApi", out apiObj) || apiObj == null || !int.TryParse(apiObj.ToString(), out runtimeApi))
                {
                    WriteLog("[Launcher] Ignoring hot-patch v" + ver + ": missing/invalid runtimeApi");
                    return;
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

                // If portable folder moved on disk since patch install, discard stale junction pointer cleanly without false error rollback
                if (dict.TryGetValue("bundledAppDir", out bundledObj) && bundledObj != null)
                {
                    string recordedBundled = bundledObj.ToString().Trim();
                    if (!string.IsNullOrEmpty(recordedBundled) &&
                        !string.Equals(Path.GetFullPath(recordedBundled), Path.GetFullPath(_bundledAppDir), StringComparison.OrdinalIgnoreCase))
                    {
                        try { File.Delete(_activeUpdateFile); } catch { }
                        WriteLog("[Launcher] Portable folder moved; cleared stale hot-patch links cleanly.");
                        return;
                    }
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
                int attempts = pendingVerify ? 1 : 0; // Fail closed if corrupt while pendingVerify
                if (dict.TryGetValue("attempts", out attObj) && attObj != null)
                {
                    int parsedAtt;
                    if (int.TryParse(attObj.ToString(), out parsedAtt))
                    {
                        attempts = parsedAtt;
                    }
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
                        WriteTextAtomic(_activeUpdateFile, js.Serialize(dict));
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
            if (IsExiting) return;

            string appDir;
            bool isHotPatch;
            string hotVersion;
            int myGen;
            Process proc;

            lock (_lifecycleLock)
            {
                if (IsExiting) return;
                if (_nodeProc != null)
                {
                    try { _nodeProc.Dispose(); } catch { }
                    _nodeProc = null;
                }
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
                    StandardOutputEncoding = Utf8NoBom,
                    StandardErrorEncoding = Utf8NoBom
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
                    if (IsExiting) return;
                    int exitCode = -1;
                    try { exitCode = proc.ExitCode; } catch { }
                    if (exitCode == RestartExitCode || (exitCode == 0 && HasFreshPendingHotPatch()))
                    {
                        WriteLog("[Launcher] In-place restart requested (" + (exitCode == RestartExitCode ? "exit code 42" : "pending hot-patch staged") + "). Relaunching...");
                        ThreadPool.QueueUserWorkItem(_ =>
                        {
                            Thread.Sleep(250);
                            bool shouldRestart;
                            lock (_lifecycleLock)
                            {
                                shouldRestart = !IsExiting && myGen == _launchGeneration;
                            }
                            if (shouldRestart)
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
                        if (!NativeJob.AssignProcessToJobObject(_jobHandle, proc.Handle))
                        {
                            WriteLog("[Launcher] Warning: AssignProcessToJobObject returned false (err=" + Marshal.GetLastWin32Error() + ")");
                        }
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
                    RunOnUi(() =>
                    {
                        MessageBox.Show(
                            "EVA Telemetry Studio failed to start.\nCheck log: " + _logFile,
                            "EVA Telemetry Studio",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        ShutdownAndExit();
                    });
                    return;
                }
            }

            // Wait for /api/health outside the lifecycle lock
            int maxChecks = isHotPatch ? 52 : 80;
            bool ready = false;
            for (int i = 0; i < maxChecks; i++)
            {
                bool stale;
                lock (_lifecycleLock) { stale = IsExiting || myGen != _launchGeneration; }
                if (stale) return;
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
                    var js = new JavaScriptSerializer();
                    var inst = new Dictionary<string, object>();
                    inst["port"] = _port;
                    inst["token"] = _token;
                    WriteTextAtomic(_instanceFile, js.Serialize(inst));
                }
                catch { }
                if (openBrowserWhenReady)
                {
                    OpenUrl(_url);
                    RunOnUi(() =>
                    {
                        try
                        {
                            _tray.ShowBalloonTip(2500, "EVA Telemetry Studio", "Running at " + _url + " - right-click tray icon to quit.", ToolTipIcon.Info);
                        }
                        catch { }
                    });
                }
            }
            else
            {
                bool stillCurrent;
                lock (_lifecycleLock) { stillCurrent = !IsExiting && myGen == _launchGeneration; }
                if (!stillCurrent) return;

                // Do not roll back if the server intentionally exited with code 42 for restart
                try
                {
                    if (proc.HasExited && proc.ExitCode == RestartExitCode) return;
                }
                catch { }

                if (isHotPatch)
                {
                    try { if (!proc.HasExited) proc.Kill(); } catch { }
                    RecordRollback(hotVersion, "Hot-patched server failed health check within timeout");
                    Thread.Sleep(250);
                    BootServer(openBrowserWhenReady, false);
                }
                else
                {
                    RunOnUi(() =>
                    {
                        MessageBox.Show(
                            "EVA Telemetry Studio failed to start.\nCheck log: " + _logFile,
                            "EVA Telemetry Studio",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        ShutdownAndExit();
                    });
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
                using (var sr = new StreamReader(resp.GetResponseStream(), Utf8NoBom))
                {
                    if (resp.StatusCode != HttpStatusCode.OK) return false;
                    string body = sr.ReadToEnd();
                    var js = new JavaScriptSerializer();
                    var dict = js.Deserialize<Dictionary<string, object>>(body);
                    if (dict == null) return false;
                    object okObj, appObj, tokObj;
                    if (!dict.TryGetValue("ok", out okObj) || !(okObj is bool) || !(bool)okObj) return false;
                    if (!dict.TryGetValue("app", out appObj) || !string.Equals(appObj != null ? appObj.ToString() : "", "eva-telemetry-studio", StringComparison.Ordinal)) return false;
                    if (!string.IsNullOrEmpty(expectedToken))
                    {
                        if (!dict.TryGetValue("token", out tokObj) || !string.Equals(tokObj != null ? tokObj.ToString() : "", expectedToken, StringComparison.Ordinal)) return false;
                    }
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool HasActiveClients(string baseUrl)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
                req.Proxy = null;
                req.Timeout = 800;
                req.ReadWriteTimeout = 800;
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Utf8NoBom))
                {
                    if (resp.StatusCode != HttpStatusCode.OK) return false;
                    var js = new JavaScriptSerializer();
                    var dict = js.Deserialize<Dictionary<string, object>>(sr.ReadToEnd());
                    object cObj;
                    int count;
                    if (dict != null && dict.TryGetValue("activeClients", out cObj) && cObj != null && int.TryParse(cObj.ToString(), out count))
                    {
                        return count > 0;
                    }
                }
            }
            catch { }
            return false;
        }

        public static void OpenOrFocusUrl(string url)
        {
            // If a Studio tab is already open and visible in a browser window, bring it to front instead of spawning a duplicate tab
            if (HasActiveClients(url) && NativeJob.TryFocusWindowByTitle("EVA Telemetry Studio"))
            {
                return;
            }
            OpenUrl(url);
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
                    var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(stateFile, Utf8NoBom));
                    object val;
                    if (dict != null && dict.TryGetValue("customExportsDir", out val) && val != null)
                    {
                        string custom = val.ToString().Trim();
                        if (!string.IsNullOrEmpty(custom) && Directory.Exists(custom)) return custom;
                    }
                }
            }
            catch { }
            return _exportsDir;
        }

        private static void OpenFolder(string dirPath)
        {
            try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + dirPath + "\"") { UseShellExecute = false }); }
            catch { }
        }

        private static void OpenLogFile(string logPath)
        {
            try { Process.Start(new ProcessStartInfo("notepad.exe", "\"" + logPath + "\"") { UseShellExecute = false }); }
            catch
            {
                try { Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + logPath + "\"") { UseShellExecute = false }); }
                catch { }
            }
        }

        private void ShutdownAndExit()
        {
            if (Interlocked.Exchange(ref _exitingFlag, 1) != 0) return;

            Process procToStop;
            lock (_lifecycleLock)
            {
                _launchGeneration++;
                procToStop = _nodeProc;
            }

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
                if (procToStop != null && !procToStop.HasExited)
                {
                    try { procToStop.StandardInput.WriteLine("QUIT"); } catch { }
                    procToStop.WaitForExit(2500);
                }
            }
            catch { }

            Cleanup();
            RunOnUi(() => ExitThread());
        }

        private void Cleanup()
        {
            try { if (File.Exists(_instanceFile)) File.Delete(_instanceFile); } catch { }

            RunOnUi(() =>
            {
                try { if (_tray != null) { _tray.Visible = false; _tray.Dispose(); } } catch { }
            });

            lock (_lifecycleLock)
            {
                try
                {
                    if (_nodeProc != null)
                    {
                        if (!_nodeProc.HasExited) _nodeProc.Kill();
                        _nodeProc.Dispose();
                        _nodeProc = null;
                    }
                }
                catch { }
                if (_jobHandle != IntPtr.Zero)
                {
                    NativeJob.CloseHandle(_jobHandle);
                    _jobHandle = IntPtr.Zero;
                }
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
                    var utf8NoBom = new UTF8Encoding(false);
                    for (int wait = 0; wait < 12; wait++)
                    {
                        if (File.Exists(instFile))
                        {
                            try
                            {
                                var js = new JavaScriptSerializer();
                                var dict = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(instFile, utf8NoBom));
                                object pObj, tObj;
                                int port;
                                if (dict != null && dict.TryGetValue("port", out pObj) && pObj != null && int.TryParse(pObj.ToString(), out port) && port > 0)
                                {
                                    string tok = dict.TryGetValue("token", out tObj) && tObj != null ? tObj.ToString() : null;
                                    string url = "http://127.0.0.1:" + port;
                                    if (StudioAppContext.CheckHealth(url, tok))
                                    {
                                        StudioAppContext.OpenOrFocusUrl(url);
                                        return;
                                    }
                                }
                            }
                            catch { }
                        }
                        Thread.Sleep(250);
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
