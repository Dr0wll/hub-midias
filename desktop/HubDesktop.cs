using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Management;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace HubDesktopApp
{
    internal sealed class SessionInfo
    {
        public string Key;
        public string Title;
        public string Mode;
        public int SteamId;
        public string ExePath;
        public string ExeDir;
        public int Pid;
        public long StartedAtSec;
        public long StartedAtMs;
        public bool ReachedRunning;
        public int MissCount;
    }

    internal sealed class FinishedInfo
    {
        public string Id;
        public string Key;
        public string Title;
        public string Mode;
        public long StartedAtMs;
        public long EndedAtMs;
        public int DurationSec;
        public string Reason;
        public bool Saved;
    }

    internal sealed class HubAppContext : ApplicationContext
    {
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false);
        private static readonly Dictionary<string, string> MimeMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".css",  "text/css; charset=utf-8" },
            { ".js",   "application/javascript; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".svg",  "image/svg+xml" },
            { ".png",  "image/png" },
            { ".jpg",  "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".webp", "image/webp" },
            { ".ico",  "image/x-icon" },
            { ".txt",  "text/plain; charset=utf-8" }
        };

        private static readonly HashSet<string> BlockedExeDirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        private readonly int _port;
        private readonly string _hubRoot;
        private readonly string _execsFile;
        private readonly object _sync = new object();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly Control _uiInvoker;
        private readonly HttpListener _listener;
        private readonly Thread _serverThread;
        private readonly NotifyIcon _trayIcon;
        private readonly ToolStripMenuItem _statusItem;
        private readonly ToolStripMenuItem _stopItem;
        private readonly System.Windows.Forms.Timer _pollTimer;

        private SessionInfo _session;
        private FinishedInfo _lastFinished;
        private volatile bool _shuttingDown;

        static HubAppContext()
        {
            BlockedExeDirs.Add(@"C:\");
            BlockedExeDirs.Add(@"D:\");
            BlockedExeDirs.Add(@"E:\");
            BlockedExeDirs.Add(@"C:\WINDOWS");
            BlockedExeDirs.Add(@"C:\WINDOWS\SYSTEM32");
            BlockedExeDirs.Add(@"C:\PROGRAM FILES");
            BlockedExeDirs.Add(@"C:\PROGRAM FILES (X86)");
            string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (!string.IsNullOrEmpty(profile))
            {
                BlockedExeDirs.Add(profile.ToUpperInvariant());
                BlockedExeDirs.Add(Path.Combine(profile, "Downloads").ToUpperInvariant());
            }
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.Desktop);
            if (!string.IsNullOrEmpty(desktop))
            {
                BlockedExeDirs.Add(desktop.ToUpperInvariant());
            }
        }

        public HubAppContext(int port, bool openBrowser)
        {
            _port = port;
            _hubRoot = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            _execsFile = Path.Combine(_hubRoot, @"desktop\execs.json");

            _uiInvoker = new Control();
            IntPtr ensureHandle = _uiInvoker.Handle;
            if (ensureHandle == IntPtr.Zero) { }

            Icon appIcon = null;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }
            if (appIcon == null) appIcon = SystemIcons.Application;

            _statusItem = new ToolStripMenuItem("Aguardando jogo...");
            _statusItem.Enabled = false;

            _stopItem = new ToolStripMenuItem("Parar monitoramento");
            _stopItem.Enabled = false;
            _stopItem.Click += delegate
            {
                lock (_sync)
                {
                    CompleteSessionLocked("manual");
                }
                UpdateTrayStatus();
            };

            ToolStripMenuItem openItem = new ToolStripMenuItem("Abrir Hub Desktop");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += delegate { Program.OpenAppWindow(_port); };

            ToolStripMenuItem folderItem = new ToolStripMenuItem("Abrir pasta do Hub");
            folderItem.Click += delegate
            {
                try { Process.Start("explorer.exe", _hubRoot); } catch { }
            };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("Sair");
            exitItem.Click += delegate { ShutdownClean(); };

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add(openItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(_statusItem);
            menu.Items.Add(_stopItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(folderItem);
            menu.Items.Add(exitItem);

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "Hub Desktop";
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { Program.OpenAppWindow(_port); };

            _listener = new HttpListener();
            _listener.Prefixes.Add(string.Format("http://localhost:{0}/", _port));
            _listener.Start();

            _serverThread = new Thread(ServerLoop);
            _serverThread.IsBackground = true;
            _serverThread.Start();

            _pollTimer = new System.Windows.Forms.Timer();
            _pollTimer.Interval = 2000;
            _pollTimer.Tick += delegate
            {
                lock (_sync)
                {
                    UpdateSessionStateLocked();
                }
                UpdateTrayStatus();
            };
            _pollTimer.Start();

            if (openBrowser)
            {
                Program.OpenAppWindow(_port);
            }
        }

        private void UpdateTrayStatus()
        {
            SessionInfo cur;
            lock (_sync)
            {
                cur = _session;
            }
            if (cur != null)
            {
                long elapsed = Math.Max(0, GetUnixSeconds() - cur.StartedAtSec);
                string tStr = FormatClock(elapsed);
                string prefix = cur.ReachedRunning ? "● Jogando: " : "● Abrindo: ";
                string fullTxt = prefix + cur.Title + " (" + tStr + ")";
                _statusItem.Text = fullTxt.Length > 64 ? fullTxt.Substring(0, 61) + "..." : fullTxt;
                _stopItem.Enabled = true;
                string tip = "Hub Desktop — " + cur.Title + " (" + tStr + ")";
                _trayIcon.Text = tip.Length > 63 ? tip.Substring(0, 60) + "..." : tip;
            }
            else
            {
                _statusItem.Text = "Aguardando jogo...";
                _stopItem.Enabled = false;
                _trayIcon.Text = "Hub Desktop";
            }
        }

        private static string FormatClock(long seg)
        {
            long h = seg / 3600;
            long m = (seg % 3600) / 60;
            long s = seg % 60;
            if (h > 0) return string.Format("{0:00}:{1:00}:{2:00}", h, m, s);
            return string.Format("{0:00}:{1:00}", m, s);
        }

        private void ShutdownClean()
        {
            if (_shuttingDown) return;
            _shuttingDown = true;
            try { _pollTimer.Stop(); _pollTimer.Dispose(); } catch { }
            try { _trayIcon.Visible = false; _trayIcon.Dispose(); } catch { }
            try { if (_listener.IsListening) _listener.Stop(); _listener.Close(); } catch { }
            try { _uiInvoker.Dispose(); } catch { }
            ExitThread();
        }

        private void ServerLoop()
        {
            while (!_shuttingDown && _listener.IsListening)
            {
                HttpListenerContext ctx;
                try
                {
                    ctx = _listener.GetContext();
                }
                catch
                {
                    if (_shuttingDown || !_listener.IsListening) break;
                    continue;
                }
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    HandleRequest((HttpListenerContext)state);
                }, ctx);
            }
        }

        private void HandleRequest(HttpListenerContext ctx)
        {
            HttpListenerRequest req = ctx.Request;
            string method = (req.HttpMethod ?? "GET").ToUpperInvariant();
            string path = req.Url != null ? req.Url.AbsolutePath : "/";

            try
            {
                if (method == "OPTIONS")
                {
                    ctx.Response.StatusCode = 204;
                    ctx.Response.Headers.Add("Access-Control-Allow-Origin", "*");
                    ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                    ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                    ctx.Response.Close();
                    return;
                }

                if (path == "/api/ping" && method == "GET")
                {
                    string steamPath = "";
                    int runningAppId = 0;
                    ReadSteamInfo(out steamPath, out runningAppId);
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["desktop"] = true;
                    payload["native"] = "csharp";
                    payload["port"] = _port;
                    payload["steamPath"] = steamPath;
                    payload["runningAppId"] = runningAppId;
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/execs" && method == "GET")
                {
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    lock (_sync)
                    {
                        payload["ok"] = true;
                        payload["execs"] = ReadExecsStore();
                    }
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/execs" && method == "POST")
                {
                    Dictionary<string, object> body = ReadJsonBody(req);
                    string key = GetStr(body, "key");
                    if (string.IsNullOrEmpty(key))
                    {
                        SendError(ctx, "Chave de mídia inválida.", 400);
                        return;
                    }
                    Dictionary<string, object> execs;
                    lock (_sync)
                    {
                        execs = ReadExecsStore();
                        object rawCfg;
                        if (!body.TryGetValue("config", out rawCfg) || rawCfg == null)
                        {
                            if (execs.ContainsKey(key)) execs.Remove(key);
                        }
                        else
                        {
                            Dictionary<string, object> cfgDict = rawCfg as Dictionary<string, object>;
                            Dictionary<string, object> cleanCfg = new Dictionary<string, object>();
                            cleanCfg["mode"] = cfgDict != null ? GetStr(cfgDict, "mode") : "";
                            cleanCfg["exePath"] = cfgDict != null ? GetStr(cfgDict, "exePath") : "";
                            cleanCfg["args"] = cfgDict != null ? GetStr(cfgDict, "args") : "";
                            execs[key] = cleanCfg;
                        }
                        SaveExecsStore(execs);
                    }
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["execs"] = execs;
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/browse" && method == "POST")
                {
                    Dictionary<string, object> body = ReadJsonBody(req);
                    string mode = GetStr(body, "mode") == "file" ? "file" : "exe";
                    string title = GetStr(body, "title");
                    string picked = PickFileOnStaThread(mode, title);
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["path"] = picked ?? "";
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/session" && method == "GET")
                {
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    lock (_sync)
                    {
                        UpdateSessionStateLocked();
                        long now = GetUnixSeconds();
                        payload["ok"] = true;
                        if (_session != null)
                        {
                            long elapsed = Math.Max(0, now - _session.StartedAtSec);
                            payload["active"] = true;
                            payload["session"] = SerializeSession(_session);
                            payload["elapsedSec"] = elapsed;
                        }
                        else
                        {
                            payload["active"] = false;
                            payload["session"] = null;
                            payload["elapsedSec"] = 0;
                        }
                        payload["finished"] = _lastFinished != null ? SerializeFinished(_lastFinished) : null;
                    }
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/ack" && method == "POST")
                {
                    Dictionary<string, object> body = ReadJsonBody(req);
                    string id = GetStr(body, "id");
                    lock (_sync)
                    {
                        if (_lastFinished != null && _lastFinished.Id == id)
                        {
                            _lastFinished = null;
                        }
                    }
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/stop" && method == "POST")
                {
                    FinishedInfo fin;
                    lock (_sync)
                    {
                        fin = CompleteSessionLocked("manual");
                    }
                    try { _uiInvoker.BeginInvoke((MethodInvoker)delegate { UpdateTrayStatus(); }); } catch { }
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["finished"] = fin != null ? SerializeFinished(fin) : null;
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/launch" && method == "POST")
                {
                    Dictionary<string, object> body = ReadJsonBody(req);
                    string key = GetStr(body, "key");
                    string title = GetStr(body, "title");
                    string mode = GetStr(body, "mode") == "steam" ? "steam" : "exec";
                    string steamIdStr = DigitsOnly(GetStr(body, "steamId"));
                    int steamIdNum = 0;
                    int.TryParse(steamIdStr, out steamIdNum);
                    string exePath = GetStr(body, "exePath").Trim().Trim('"');
                    string argsRaw = GetStr(body, "args").Trim();

                    if (string.IsNullOrEmpty(key))
                    {
                        SendError(ctx, "Mídia não informada.", 400);
                        return;
                    }

                    SessionInfo created;
                    lock (_sync)
                    {
                        UpdateSessionStateLocked();
                        if (_session != null)
                        {
                            SendError(ctx, "Já existe um jogo em execução (" + _session.Title + ").", 409);
                            return;
                        }

                        long nowSec = GetUnixSeconds();
                        long nowMs = GetUnixMilliseconds();

                        if (mode == "steam")
                        {
                            if (steamIdNum <= 0)
                            {
                                SendError(ctx, "Steam AppID não configurado para este jogo.", 400);
                                return;
                            }
                            Process.Start("steam://rungameid/" + steamIdNum);
                            created = new SessionInfo
                            {
                                Key = key,
                                Title = title,
                                Mode = "steam",
                                SteamId = steamIdNum,
                                ExePath = "",
                                ExeDir = "",
                                Pid = 0,
                                StartedAtSec = nowSec,
                                StartedAtMs = nowMs,
                                ReachedRunning = false,
                                MissCount = 0
                            };
                        }
                        else
                        {
                            if (string.IsNullOrEmpty(exePath) || !File.Exists(exePath))
                            {
                                SendError(ctx, "Arquivo executável não encontrado neste PC.", 400);
                                return;
                            }
                            string target = exePath;
                            string finalArgs = argsRaw;
                            string workDir = Path.GetDirectoryName(target);
                            if (string.Equals(Path.GetExtension(exePath), ".lnk", StringComparison.OrdinalIgnoreCase))
                            {
                                string lnkTarget, lnkArgs, lnkWork;
                                ResolveShortcut(exePath, out lnkTarget, out lnkArgs, out lnkWork);
                                if (!string.IsNullOrEmpty(lnkTarget)) target = lnkTarget;
                                if (!string.IsNullOrEmpty(lnkArgs) && string.IsNullOrEmpty(finalArgs)) finalArgs = lnkArgs;
                                if (!string.IsNullOrEmpty(lnkWork)) workDir = lnkWork;
                                else if (!string.IsNullOrEmpty(target)) workDir = Path.GetDirectoryName(target);
                            }
                            if (string.IsNullOrEmpty(target) || !File.Exists(target))
                            {
                                SendError(ctx, "Destino do atalho não encontrado.", 400);
                                return;
                            }
                            ProcessStartInfo psi = new ProcessStartInfo();
                            psi.FileName = target;
                            psi.UseShellExecute = true;
                            if (!string.IsNullOrEmpty(finalArgs)) psi.Arguments = finalArgs;
                            if (!string.IsNullOrEmpty(workDir) && Directory.Exists(workDir)) psi.WorkingDirectory = workDir;
                            Process proc = Process.Start(psi);
                            created = new SessionInfo
                            {
                                Key = key,
                                Title = title,
                                Mode = "exec",
                                SteamId = 0,
                                ExePath = target,
                                ExeDir = Path.GetDirectoryName(target) ?? "",
                                Pid = proc != null ? proc.Id : 0,
                                StartedAtSec = nowSec,
                                StartedAtMs = nowMs,
                                ReachedRunning = true,
                                MissCount = 0
                            };
                        }

                        _lastFinished = null;
                        _session = created;
                    }

                    try { _uiInvoker.BeginInvoke((MethodInvoker)delegate { UpdateTrayStatus(); }); } catch { }

                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["session"] = SerializeSession(created);
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/shutdown" && method == "POST")
                {
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    SendJson(ctx, payload, 200);
                    try { _uiInvoker.BeginInvoke((MethodInvoker)delegate { ShutdownClean(); }); } catch { }
                    return;
                }

                if (method == "GET")
                {
                    SendStatic(ctx, path);
                    return;
                }

                ctx.Response.StatusCode = 404;
                ctx.Response.Close();
            }
            catch (Exception ex)
            {
                try { SendError(ctx, ex.Message, 500); } catch { }
            }
        }

        private string PickFileOnStaThread(string mode, string title)
        {
            string result = "";
            if (_uiInvoker.InvokeRequired)
            {
                _uiInvoker.Invoke((MethodInvoker)delegate
                {
                    result = ShowPickerDialog(mode, title);
                });
            }
            else
            {
                result = ShowPickerDialog(mode, title);
            }
            return result;
        }

        private static string ShowPickerDialog(string mode, string title)
        {
            using (OpenFileDialog dlg = new OpenFileDialog())
            using (Form owner = new Form())
            {
                owner.TopMost = true;
                owner.ShowInTaskbar = false;
                owner.FormBorderStyle = FormBorderStyle.FixedToolWindow;
                owner.StartPosition = FormStartPosition.Manual;
                owner.Location = new Point(-32000, -32000);
                owner.Size = new Size(1, 1);
                owner.Show();
                owner.Activate();

                if (!string.IsNullOrEmpty(title)) dlg.Title = title;
                else dlg.Title = mode == "exe" ? "Selecionar executável ou atalho do jogo" : "Selecionar arquivo ou ROM";

                dlg.Filter = mode == "exe"
                    ? "Executáveis e atalhos (*.exe;*.lnk;*.bat;*.cmd)|*.exe;*.lnk;*.bat;*.cmd|Todos os arquivos (*.*)|*.*"
                    : "Todos os arquivos (*.*)|*.*";
                dlg.CheckFileExists = true;
                dlg.Multiselect = false;

                DialogResult res = dlg.ShowDialog(owner);
                owner.Close();
                return res == DialogResult.OK ? dlg.FileName : "";
            }
        }

        private Dictionary<string, object> ReadExecsStore()
        {
            if (!File.Exists(_execsFile)) return new Dictionary<string, object>();
            try
            {
                string raw = File.ReadAllText(_execsFile, Utf8NoBom);
                if (string.IsNullOrWhiteSpace(raw)) return new Dictionary<string, object>();
                Dictionary<string, object> parsed = _json.Deserialize<Dictionary<string, object>>(raw);
                return parsed ?? new Dictionary<string, object>();
            }
            catch
            {
                return new Dictionary<string, object>();
            }
        }

        private void SaveExecsStore(Dictionary<string, object> map)
        {
            string dir = Path.GetDirectoryName(_execsFile);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
            string raw = _json.Serialize(map ?? new Dictionary<string, object>());
            File.WriteAllText(_execsFile, raw, Utf8NoBom);
        }

        private static Dictionary<string, object> SerializeSession(SessionInfo s)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["key"] = s.Key;
            d["title"] = s.Title;
            d["mode"] = s.Mode;
            d["startedAtMs"] = s.StartedAtMs;
            d["reachedRunning"] = s.ReachedRunning;
            return d;
        }

        private static Dictionary<string, object> SerializeFinished(FinishedInfo f)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["id"] = f.Id;
            d["key"] = f.Key;
            d["title"] = f.Title;
            d["mode"] = f.Mode;
            d["startedAtMs"] = f.StartedAtMs;
            d["endedAtMs"] = f.EndedAtMs;
            d["durationSec"] = f.DurationSec;
            d["reason"] = f.Reason;
            d["saved"] = f.Saved;
            return d;
        }

        private FinishedInfo CompleteSessionLocked(string reason)
        {
            if (_session == null) return null;
            long now = GetUnixSeconds();
            int dur = (int)Math.Max(0, now - _session.StartedAtSec);
            bool recordable = _session.ReachedRunning || reason == "manual";
            FinishedInfo fin = new FinishedInfo
            {
                Id = Guid.NewGuid().ToString("N"),
                Key = _session.Key,
                Title = _session.Title,
                Mode = _session.Mode,
                StartedAtMs = _session.StartedAtMs,
                EndedAtMs = GetUnixMilliseconds(),
                DurationSec = recordable ? dur : 0,
                Reason = reason,
                Saved = recordable
            };
            _session = null;
            _lastFinished = fin;
            return fin;
        }

        private void UpdateSessionStateLocked()
        {
            if (_session == null) return;
            long now = GetUnixSeconds();
            long elapsed = Math.Max(0, now - _session.StartedAtSec);
            bool alive = _session.Mode == "steam"
                ? TestSteamAppRunning(_session.SteamId)
                : TestExecProcessAlive(_session);

            if (alive)
            {
                _session.ReachedRunning = true;
                _session.MissCount = 0;
                return;
            }

            if (!_session.ReachedRunning)
            {
                int grace = _session.Mode == "steam" ? 60 : 15;
                if (elapsed >= grace) CompleteSessionLocked("timeout");
                return;
            }

            _session.MissCount++;
            int maxMiss = _session.Mode == "steam" ? 3 : 2;
            if (_session.MissCount >= maxMiss)
            {
                CompleteSessionLocked("exited");
            }
        }

        private static void ReadSteamInfo(out string steamPath, out int runningAppId)
        {
            steamPath = "";
            runningAppId = 0;
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam"))
                {
                    if (key != null)
                    {
                        object sp = key.GetValue("SteamPath");
                        if (sp != null) steamPath = sp.ToString();
                        object ra = key.GetValue("RunningAppID");
                        if (ra != null) runningAppId = Convert.ToInt32(ra);
                    }
                }
            }
            catch { }
        }

        private static bool TestSteamAppRunning(int appId)
        {
            if (appId <= 0) return false;
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam"))
                {
                    if (key != null)
                    {
                        object ra = key.GetValue("RunningAppID");
                        if (ra != null && Convert.ToInt32(ra) == appId) return true;
                    }
                }
                using (RegistryKey appKey = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam\Apps\" + appId))
                {
                    if (appKey != null)
                    {
                        object runVal = appKey.GetValue("Running");
                        if (runVal != null && Convert.ToInt32(runVal) == 1) return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static bool IsSafeDirWatch(string dirPath)
        {
            if (string.IsNullOrWhiteSpace(dirPath)) return false;
            string norm = dirPath.Trim().TrimEnd('\\').ToUpperInvariant();
            if (norm.Length <= 3) return false;
            return !BlockedExeDirs.Contains(norm);
        }

        private static bool TestExecProcessAlive(SessionInfo s)
        {
            if (s.Pid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById(s.Pid))
                    {
                        if (!p.HasExited) return true;
                    }
                }
                catch { }
            }

            try
            {
                using (ManagementObjectSearcher searcher = new ManagementObjectSearcher("SELECT ProcessId, ParentProcessId, ExecutablePath FROM Win32_Process"))
                using (ManagementObjectCollection procs = searcher.Get())
                {
                    if (s.Pid > 0)
                    {
                        foreach (ManagementObject obj in procs)
                        {
                            try
                            {
                                object ppidObj = obj["ParentProcessId"];
                                if (ppidObj != null && Convert.ToInt32(ppidObj) == s.Pid)
                                {
                                    s.Pid = Convert.ToInt32(obj["ProcessId"]);
                                    return true;
                                }
                            }
                            finally { obj.Dispose(); }
                        }
                    }

                    if (IsSafeDirWatch(s.ExeDir))
                    {
                        string prefix = s.ExeDir.TrimEnd('\\') + "\\";
                        using (ManagementObjectSearcher searcher2 = new ManagementObjectSearcher("SELECT ProcessId, ExecutablePath FROM Win32_Process WHERE ExecutablePath IS NOT NULL"))
                        using (ManagementObjectCollection procs2 = searcher2.Get())
                        {
                            foreach (ManagementObject obj2 in procs2)
                            {
                                try
                                {
                                    object ep = obj2["ExecutablePath"];
                                    if (ep != null && ep.ToString().StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                                    {
                                        s.Pid = Convert.ToInt32(obj2["ProcessId"]);
                                        return true;
                                    }
                                }
                                finally { obj2.Dispose(); }
                            }
                        }
                    }
                }
            }
            catch { }

            return false;
        }

        private static void ResolveShortcut(string lnkPath, out string target, out string args, out string workDir)
        {
            target = "";
            args = "";
            workDir = "";
            object shell = null;
            object sc = null;
            try
            {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                if (t == null) return;
                shell = Activator.CreateInstance(t);
                sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                if (sc != null)
                {
                    Type st = sc.GetType();
                    object tv = st.InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null);
                    object av = st.InvokeMember("Arguments", BindingFlags.GetProperty, null, sc, null);
                    object wv = st.InvokeMember("WorkingDirectory", BindingFlags.GetProperty, null, sc, null);
                    if (tv != null) target = tv.ToString();
                    if (av != null) args = av.ToString();
                    if (wv != null) workDir = wv.ToString();
                }
            }
            catch { }
            finally
            {
                try { if (sc != null && Marshal.IsComObject(sc)) Marshal.ReleaseComObject(sc); } catch { }
                try { if (shell != null && Marshal.IsComObject(shell)) Marshal.ReleaseComObject(shell); } catch { }
            }
        }

        private Dictionary<string, object> ReadJsonBody(HttpListenerRequest req)
        {
            if (!req.HasEntityBody) return new Dictionary<string, object>();
            try
            {
                using (StreamReader reader = new StreamReader(req.InputStream, Encoding.UTF8))
                {
                    string txt = reader.ReadToEnd();
                    if (string.IsNullOrWhiteSpace(txt)) return new Dictionary<string, object>();
                    Dictionary<string, object> dict = _json.Deserialize<Dictionary<string, object>>(txt);
                    return dict ?? new Dictionary<string, object>();
                }
            }
            catch
            {
                return new Dictionary<string, object>();
            }
        }

        private void SendStatic(HttpListenerContext ctx, string relPath)
        {
            HttpListenerResponse resp = ctx.Response;
            if (string.IsNullOrEmpty(relPath) || relPath == "/") relPath = "index.html";
            string cleanRel = relPath.TrimStart('/').Replace('/', '\\');
            if (cleanRel.Contains("..") || cleanRel.StartsWith(@"desktop\", StringComparison.OrdinalIgnoreCase))
            {
                resp.StatusCode = 403;
                resp.Close();
                return;
            }
            string fullPath = Path.GetFullPath(Path.Combine(_hubRoot, cleanRel));
            if (!fullPath.StartsWith(_hubRoot + "\\", StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                resp.StatusCode = 404;
                resp.Close();
                return;
            }
            string ext = Path.GetExtension(fullPath);
            string ctype;
            if (!MimeMap.TryGetValue(ext ?? "", out ctype)) ctype = "application/octet-stream";
            byte[] bytes = File.ReadAllBytes(fullPath);
            resp.StatusCode = 200;
            resp.ContentType = ctype;
            resp.Headers.Add("Cache-Control", "no-store");
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
            resp.Close();
        }

        private void SendError(HttpListenerContext ctx, string msg, int code)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["ok"] = false;
            d["error"] = msg ?? "Erro desconhecido.";
            SendJson(ctx, d, code);
        }

        private void SendJson(HttpListenerContext ctx, object data, int statusCode)
        {
            HttpListenerResponse resp = ctx.Response;
            resp.StatusCode = statusCode;
            resp.ContentType = "application/json; charset=utf-8";
            resp.Headers.Add("Cache-Control", "no-store");
            resp.Headers.Add("Access-Control-Allow-Origin", "*");
            resp.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            resp.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
            string raw = _json.Serialize(data ?? new Dictionary<string, object>());
            byte[] bytes = Utf8NoBom.GetBytes(raw);
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
            resp.Close();
        }

        private static string GetStr(Dictionary<string, object> d, string key)
        {
            object v;
            return (d != null && d.TryGetValue(key, out v) && v != null) ? v.ToString() : "";
        }

        private static string DigitsOnly(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            StringBuilder sb = new StringBuilder(s.Length);
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] >= '0' && s[i] <= '9') sb.Append(s[i]);
            }
            return sb.ToString();
        }

        private static long GetUnixSeconds()
        {
            return DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        }

        private static long GetUnixMilliseconds()
        {
            return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            int port = 43123;
            bool openBrowser = true;

            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    string a = args[i] ?? "";
                    if (string.Equals(a, "--no-browser", StringComparison.OrdinalIgnoreCase))
                    {
                        openBrowser = false;
                    }
                    else if (a.StartsWith("--port=", StringComparison.OrdinalIgnoreCase))
                    {
                        int parsed;
                        if (int.TryParse(a.Substring(7), out parsed) && parsed > 0 && parsed < 65536)
                        {
                            port = parsed;
                        }
                    }
                }
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, "HubMidiasDesktop_" + port, out createdNew))
            {
                if (!createdNew)
                {
                    if (openBrowser) OpenAppWindow(port);
                    return;
                }

                try
                {
                    using (HubAppContext ctx = new HubAppContext(port, openBrowser))
                    {
                        Application.Run(ctx);
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Não foi possível iniciar o Hub Desktop na porta " + port + ":\n\n" + ex.Message,
                        "Hub Desktop",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                }
            }
        }

        internal static void OpenAppWindow(int port)
        {
            string url = string.Format("http://localhost:{0}/?desktop=1", port);
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe")
            };
            string edgeExe = null;
            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    edgeExe = candidates[i];
                    break;
                }
            }

            if (edgeExe != null)
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    @"HubMidiasDesktop\EdgeProfile"
                );
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = edgeExe;
                psi.Arguments = string.Format("--app={0} --user-data-dir=\"{1}\" --window-size=1600,960 --class=HubMidiasDesktop", url, profileDir);
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            else
            {
                Process.Start(url);
            }
        }
    }
}
