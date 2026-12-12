using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Management;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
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
        private readonly string _aboutCacheFile;
        private readonly string _colorCacheFile;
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
            _aboutCacheFile = Path.Combine(_hubRoot, @"desktop\about-cache.json");
            _colorCacheFile = Path.Combine(_hubRoot, @"desktop\color-cache.json");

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
                    ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type, X-IGDB-Id, X-IGDB-Tok");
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
                    payload["installedSteamIds"] = GetInstalledSteamAppIds();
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
                    payload["installedSteamIds"] = GetInstalledSteamAppIds();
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

                if (path == "/api/steam-install" && method == "POST")
                {
                    Dictionary<string, object> body = ReadJsonBody(req);
                    string steamId = DigitsOnly(GetStr(body, "steamId"));
                    int appId = 0;
                    if (!int.TryParse(steamId, out appId) || appId <= 0)
                    {
                        SendError(ctx, "Steam AppID inválido.", 400);
                        return;
                    }
                    try
                    {
                        Process.Start(new ProcessStartInfo("steam://install/" + appId) { UseShellExecute = true });
                    }
                    catch (Exception ex)
                    {
                        SendError(ctx, "Falha ao abrir instalação na Steam: " + ex.Message, 500);
                        return;
                    }
                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["steamId"] = appId.ToString();
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/color" && method == "GET")
                {
                    Dictionary<string, string> qs = ParseQuery(req.Url != null ? req.Url.Query : "");
                    string key = GetMapStr(qs, "key").Trim();
                    string url = GetMapStr(qs, "url").Trim();
                    bool refresh = GetMapStr(qs, "refresh") == "1";
                    string cacheKey = !string.IsNullOrEmpty(key) ? key : (!string.IsNullOrEmpty(url) ? "u:" + url.GetHashCode().ToString(CultureInfo.InvariantCulture) : "");

                    if (!refresh && !string.IsNullOrEmpty(cacheKey) && !string.IsNullOrEmpty(url))
                    {
                        Dictionary<string, object> cached = null;
                        lock (_sync)
                        {
                            Dictionary<string, object> cacheMap = ReadJsonFileStore(_colorCacheFile);
                            object entryObj;
                            if (cacheMap.TryGetValue(cacheKey, out entryObj))
                            {
                                Dictionary<string, object> candidate = entryObj as Dictionary<string, object>;
                                if (candidate != null && GetStr(candidate, "url") == url && !string.IsNullOrEmpty(GetStr(candidate, "hex")))
                                {
                                    cached = candidate;
                                }
                            }
                        }
                        if (cached != null)
                        {
                            Dictionary<string, object> hitPayload = new Dictionary<string, object>();
                            hitPayload["ok"] = true;
                            hitPayload["cached"] = true;
                            hitPayload["color"] = cached;
                            SendJson(ctx, hitPayload, 200);
                            return;
                        }
                    }

                    Dictionary<string, object> color = ComputeDominantColor(url);
                    bool isFallback = false;
                    object fbObj;
                    if (color != null && color.TryGetValue("fallback", out fbObj) && fbObj != null)
                    {
                        try { isFallback = Convert.ToBoolean(fbObj); } catch { }
                    }
                    if (color != null && !isFallback && !string.IsNullOrEmpty(cacheKey) && !string.IsNullOrEmpty(GetStr(color, "hex")))
                    {
                        lock (_sync)
                        {
                            Dictionary<string, object> cacheMap = ReadJsonFileStore(_colorCacheFile);
                            cacheMap[cacheKey] = color;
                            SaveJsonFileStore(_colorCacheFile, cacheMap);
                        }
                    }

                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["cached"] = false;
                    payload["color"] = color;
                    SendJson(ctx, payload, 200);
                    return;
                }

                if (path == "/api/about" && method == "GET")
                {
                    Dictionary<string, string> qs = ParseQuery(req.Url != null ? req.Url.Query : "");
                    string key = GetMapStr(qs, "key").Trim();
                    string title = GetMapStr(qs, "title").Trim();
                    string cat = GetMapStr(qs, "cat").Trim();
                    string steamId = DigitsOnly(GetMapStr(qs, "steamId"));
                    string igdbId = DigitsOnly(GetMapStr(qs, "igdbId"));
                    string igdbClientId = (req.Headers["X-IGDB-Id"] ?? "").Trim();
                    string igdbToken = (req.Headers["X-IGDB-Tok"] ?? "").Trim();
                    bool refresh = GetMapStr(qs, "refresh") == "1";

                    if (!refresh && !string.IsNullOrEmpty(key))
                    {
                        Dictionary<string, object> cached = null;
                        lock (_sync)
                        {
                            Dictionary<string, object> cacheMap = ReadJsonFileStore(_aboutCacheFile);
                            object entryObj;
                            if (cacheMap.TryGetValue(key, out entryObj))
                            {
                                Dictionary<string, object> cand = entryObj as Dictionary<string, object>;
                                int ver = 0;
                                object vObj;
                                if (cand != null && cand.TryGetValue("v", out vObj) && vObj != null)
                                {
                                    try { ver = Convert.ToInt32(vObj); } catch { }
                                }
                                if (cand != null && ver >= 2)
                                {
                                    cached = cand;
                                }
                            }
                        }
                        if (cached != null)
                        {
                            Dictionary<string, object> hitPayload = new Dictionary<string, object>();
                            hitPayload["ok"] = true;
                            hitPayload["cached"] = true;
                            hitPayload["about"] = cached;
                            SendJson(ctx, hitPayload, 200);
                            return;
                        }
                    }

                    Dictionary<string, object> about = FetchAboutMetadata(title, cat, steamId, igdbId, igdbClientId, igdbToken);
                    if (about != null && !string.IsNullOrEmpty(key))
                    {
                        about["v"] = 2;
                        if (!string.IsNullOrEmpty(GetStr(about, "description")) || ReadStringArray(about, "developers").Count > 0)
                        {
                            lock (_sync)
                            {
                                Dictionary<string, object> cacheMap = ReadJsonFileStore(_aboutCacheFile);
                                cacheMap[key] = about;
                                SaveJsonFileStore(_aboutCacheFile, cacheMap);
                            }
                        }
                    }

                    Dictionary<string, object> payload = new Dictionary<string, object>();
                    payload["ok"] = true;
                    payload["cached"] = false;
                    payload["about"] = about;
                    SendJson(ctx, payload, 200);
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
            return ReadJsonFileStore(_execsFile);
        }

        private void SaveExecsStore(Dictionary<string, object> map)
        {
            SaveJsonFileStore(_execsFile, map);
        }

        private static Dictionary<string, object> ReadJsonFileStore(string filePath)
        {
            if (!File.Exists(filePath)) return new Dictionary<string, object>();
            try
            {
                string raw = File.ReadAllText(filePath, Utf8NoBom);
                if (string.IsNullOrWhiteSpace(raw)) return new Dictionary<string, object>();
                JavaScriptSerializer js = new JavaScriptSerializer();
                js.MaxJsonLength = 16 * 1024 * 1024;
                Dictionary<string, object> parsed = js.Deserialize<Dictionary<string, object>>(raw);
                return parsed ?? new Dictionary<string, object>();
            }
            catch
            {
                return new Dictionary<string, object>();
            }
        }

        private static void SaveJsonFileStore(string filePath, Dictionary<string, object> map)
        {
            string dir = Path.GetDirectoryName(filePath);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
            JavaScriptSerializer js = new JavaScriptSerializer();
            js.MaxJsonLength = 16 * 1024 * 1024;
            string raw = js.Serialize(map ?? new Dictionary<string, object>());
            File.WriteAllText(filePath, raw, Utf8NoBom);
        }

        private static Dictionary<string, string> ParseQuery(string rawQuery)
        {
            Dictionary<string, string> res = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(rawQuery)) return res;
            string q = rawQuery.StartsWith("?") ? rawQuery.Substring(1) : rawQuery;
            string[] parts = q.Split('&');
            for (int i = 0; i < parts.Length; i++)
            {
                string part = parts[i];
                if (string.IsNullOrEmpty(part)) continue;
                int eq = part.IndexOf('=');
                if (eq < 0)
                {
                    res[Uri.UnescapeDataString(part.Replace('+', ' '))] = "";
                }
                else
                {
                    string k = Uri.UnescapeDataString(part.Substring(0, eq).Replace('+', ' '));
                    string v = Uri.UnescapeDataString(part.Substring(eq + 1).Replace('+', ' '));
                    res[k] = v;
                }
            }
            return res;
        }

        private static string GetMapStr(Dictionary<string, string> map, string key)
        {
            string val;
            return (map != null && map.TryGetValue(key, out val) && val != null) ? val : "";
        }

        private static string NormTitle(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            string norm = s.Normalize(NormalizationForm.FormD);
            StringBuilder sb = new StringBuilder(norm.Length);
            for (int i = 0; i < norm.Length; i++)
            {
                UnicodeCategory uc = CharUnicodeInfo.GetUnicodeCategory(norm[i]);
                if (uc == UnicodeCategory.NonSpacingMark) continue;
                char c = char.ToLowerInvariant(norm[i]);
                if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) sb.Append(c);
                else sb.Append(' ');
            }
            return Regex.Replace(sb.ToString(), @"\s+", " ").Trim();
        }

        private static string StripHtml(string html)
        {
            if (string.IsNullOrWhiteSpace(html)) return "";
            string s = Regex.Replace(html, @"<\s*br\s*/?\s*>", "\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"</\s*(p|div|h[1-6]|tr)\s*>", "\n\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<\s*li\b[^>]*>", "\n• ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"</\s*li\s*>", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<[^>]+>", " ");
            s = WebUtility.HtmlDecode(s);
            s = Regex.Replace(s, @"[ \t\r]+", " ");
            s = Regex.Replace(s, @" *\n *", "\n");
            s = Regex.Replace(s, @"\n{3,}", "\n\n");
            return s.Trim();
        }

        private static Dictionary<string, object> FetchJsonGet(string url)
        {
            if (string.IsNullOrEmpty(url)) return null;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "GET";
                req.Timeout = 8000;
                req.ReadWriteTimeout = 8000;
                req.UserAgent = "HubMidiasDesktop/1.0 (https://github.com/Dr0wll/hub-midias)";
                req.Accept = "application/json";
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream st = resp.GetResponseStream())
                {
                    if (st == null) return null;
                    using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
                    {
                        string raw = sr.ReadToEnd();
                        if (string.IsNullOrWhiteSpace(raw)) return null;
                        JavaScriptSerializer js = new JavaScriptSerializer();
                        js.MaxJsonLength = 16 * 1024 * 1024;
                        return js.Deserialize<Dictionary<string, object>>(raw);
                    }
                }
            }
            catch
            {
                return null;
            }
        }

        private static Dictionary<string, object> ComputeDominantColor(string imageUrl)
        {
            Dictionary<string, object> fb = new Dictionary<string, object>();
            fb["url"] = imageUrl ?? "";
            fb["hex"] = "#e5e7eb";
            fb["textColor"] = "#07090e";
            fb["r"] = 229;
            fb["g"] = 231;
            fb["b"] = 235;
            fb["fallback"] = true;

            if (string.IsNullOrEmpty(imageUrl)) return fb;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(imageUrl);
                req.Method = "GET";
                req.Timeout = 8000;
                req.ReadWriteTimeout = 8000;
                req.UserAgent = "HubMidiasDesktop/1.0";
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream st = resp.GetResponseStream())
                {
                    if (st == null) return fb;
                    using (MemoryStream ms = new MemoryStream())
                    {
                        st.CopyTo(ms);
                        ms.Position = 0;
                        using (Image src = Image.FromStream(ms))
                        using (Bitmap bmp = new Bitmap(24, 24))
                        {
                            using (Graphics g = Graphics.FromImage(bmp))
                            {
                                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                                g.DrawImage(src, 0, 0, 24, 24);
                            }

                            int bins = 8 * 8 * 8;
                            double[] weightSum = new double[bins];
                            double[] rSum = new double[bins];
                            double[] gSum = new double[bins];
                            double[] bSum = new double[bins];
                            double fallbackR = 0, fallbackG = 0, fallbackB = 0, fallbackCount = 0;

                            for (int y = 0; y < 24; y++)
                            {
                                for (int x = 0; x < 24; x++)
                                {
                                    Color c = bmp.GetPixel(x, y);
                                    if (c.A < 128) continue;
                                    int max = Math.Max(c.R, Math.Max(c.G, c.B));
                                    int min = Math.Min(c.R, Math.Min(c.G, c.B));
                                    double lum = (max + min) / 510.0;
                                    double sat = max == 0 ? 0.0 : (double)(max - min) / max;

                                    fallbackR += c.R;
                                    fallbackG += c.G;
                                    fallbackB += c.B;
                                    fallbackCount += 1.0;

                                    if (max < 26 || (min > 234 && sat < 0.14)) continue;

                                    double lumWeight = 1.0 - Math.Abs(lum - 0.50) * 0.85;
                                    if (lumWeight < 0.15) lumWeight = 0.15;
                                    double w = (sat * 2.6 + 0.25) * lumWeight;

                                    int bi = ((c.R >> 5) << 6) | ((c.G >> 5) << 3) | (c.B >> 5);
                                    weightSum[bi] += w;
                                    rSum[bi] += c.R * w;
                                    gSum[bi] += c.G * w;
                                    bSum[bi] += c.B * w;
                                }
                            }

                            int bestIdx = -1;
                            double bestWeight = 0;
                            for (int i = 0; i < bins; i++)
                            {
                                if (weightSum[i] > bestWeight)
                                {
                                    bestWeight = weightSum[i];
                                    bestIdx = i;
                                }
                            }

                            int rr = 229, gg = 231, bb = 235;
                            if (bestIdx >= 0 && bestWeight > 0)
                            {
                                rr = Math.Max(0, Math.Min(255, (int)Math.Round(rSum[bestIdx] / bestWeight)));
                                gg = Math.Max(0, Math.Min(255, (int)Math.Round(gSum[bestIdx] / bestWeight)));
                                bb = Math.Max(0, Math.Min(255, (int)Math.Round(bSum[bestIdx] / bestWeight)));
                            }
                            else if (fallbackCount > 0)
                            {
                                rr = Math.Max(0, Math.Min(255, (int)Math.Round(fallbackR / fallbackCount)));
                                gg = Math.Max(0, Math.Min(255, (int)Math.Round(fallbackG / fallbackCount)));
                                bb = Math.Max(0, Math.Min(255, (int)Math.Round(fallbackB / fallbackCount)));
                            }

                            double relLum = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
                            string textColor = relLum > 148.0 ? "#07090e" : "#ffffff";
                            string hex = "#" + rr.ToString("x2") + gg.ToString("x2") + bb.ToString("x2");

                            Dictionary<string, object> res = new Dictionary<string, object>();
                            res["url"] = imageUrl;
                            res["hex"] = hex;
                            res["textColor"] = textColor;
                            res["r"] = rr;
                            res["g"] = gg;
                            res["b"] = bb;
                            res["fallback"] = false;
                            return res;
                        }
                    }
                }
            }
            catch
            {
                return fb;
            }
        }

        private static string FetchIgdbJsonPost(string queryBody, string clientId, string token)
        {
            if (string.IsNullOrEmpty(queryBody) || string.IsNullOrEmpty(clientId) || string.IsNullOrEmpty(token)) return null;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("https://api.igdb.com/v4/games");
                req.Method = "POST";
                req.Timeout = 8000;
                req.ReadWriteTimeout = 8000;
                req.UserAgent = "HubMidiasDesktop/1.0 (https://github.com/Dr0wll/hub-midias)";
                req.Accept = "application/json";
                req.ContentType = "text/plain";
                req.Headers["Client-ID"] = clientId;
                req.Headers["Authorization"] = "Bearer " + token;
                byte[] bytes = Encoding.UTF8.GetBytes(queryBody);
                req.ContentLength = bytes.Length;
                using (Stream reqStream = req.GetRequestStream())
                {
                    reqStream.Write(bytes, 0, bytes.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (Stream st = resp.GetResponseStream())
                {
                    if (st == null) return null;
                    using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
                    {
                        return sr.ReadToEnd();
                    }
                }
            }
            catch
            {
                return null;
            }
        }

        private static List<string> ReadNestedNames(Dictionary<string, object> d, string fieldKey)
        {
            List<string> list = new List<string>();
            object obj;
            if (d == null || !d.TryGetValue(fieldKey, out obj) || !(obj is System.Collections.ArrayList)) return list;
            System.Collections.ArrayList arr = (System.Collections.ArrayList)obj;
            for (int i = 0; i < arr.Count; i++)
            {
                Dictionary<string, object> item = arr[i] as Dictionary<string, object>;
                if (item == null) continue;
                string nm = GetStr(item, "name").Trim();
                if (!string.IsNullOrEmpty(nm) && !list.Contains(nm)) list.Add(nm);
            }
            return list;
        }

        private static Dictionary<string, object> TryFetchIgdbAbout(string igdbId, string title, string clientId, string token)
        {
            if (string.IsNullOrEmpty(clientId) || string.IsNullOrEmpty(token)) return null;
            string fields = "name,summary,storyline,first_release_date,url,genres.name,themes.name,game_modes.name,platforms.name,franchises.name,collection.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,screenshots.image_id,artworks.image_id,external_games.category,external_games.uid";
            string q = "";
            if (!string.IsNullOrEmpty(igdbId))
            {
                q = "where id = " + igdbId + "; fields " + fields + "; limit 1;";
            }
            else if (!string.IsNullOrWhiteSpace(title))
            {
                string safeTitle = title.Replace("\"", " ").Trim();
                q = "search \"" + safeTitle + "\"; fields " + fields + "; limit 5;";
            }
            else
            {
                return null;
            }

            string raw = FetchIgdbJsonPost(q, clientId, token);
            if (string.IsNullOrWhiteSpace(raw)) return null;

            Dictionary<string, object> best = null;
            try
            {
                JavaScriptSerializer js = new JavaScriptSerializer();
                js.MaxJsonLength = 16 * 1024 * 1024;
                System.Collections.ArrayList arr = js.Deserialize<System.Collections.ArrayList>(raw);
                if (arr == null || arr.Count == 0) return null;
                string qNorm = NormTitle(title);
                for (int i = 0; i < arr.Count; i++)
                {
                    Dictionary<string, object> g = arr[i] as Dictionary<string, object>;
                    if (g == null) continue;
                    if (best == null) best = g;
                    if (!string.IsNullOrEmpty(qNorm) && NormTitle(GetStr(g, "name")) == qNorm)
                    {
                        best = g;
                        break;
                    }
                }
            }
            catch
            {
                return null;
            }

            if (best == null) return null;

            List<string> devs = new List<string>();
            List<string> pubs = new List<string>();
            object invObj;
            if (best.TryGetValue("involved_companies", out invObj) && invObj is System.Collections.ArrayList)
            {
                System.Collections.ArrayList inv = (System.Collections.ArrayList)invObj;
                for (int i = 0; i < inv.Count; i++)
                {
                    Dictionary<string, object> ic = inv[i] as Dictionary<string, object>;
                    if (ic == null) continue;
                    object compObj;
                    if (!ic.TryGetValue("company", out compObj)) continue;
                    Dictionary<string, object> comp = compObj as Dictionary<string, object>;
                    string cname = comp != null ? GetStr(comp, "name").Trim() : "";
                    if (string.IsNullOrEmpty(cname)) continue;

                    bool isDev = false, isPub = false;
                    object devFlag, pubFlag;
                    if (ic.TryGetValue("developer", out devFlag) && devFlag != null) try { isDev = Convert.ToBoolean(devFlag); } catch { }
                    if (ic.TryGetValue("publisher", out pubFlag) && pubFlag != null) try { isPub = Convert.ToBoolean(pubFlag); } catch { }
                    if (isDev && !devs.Contains(cname)) devs.Add(cname);
                    if (isPub && !pubs.Contains(cname)) pubs.Add(cname);
                }
            }

            List<string> genres = ReadNestedNames(best, "genres");
            List<string> themes = ReadNestedNames(best, "themes");
            List<string> gameModes = ReadNestedNames(best, "game_modes");
            List<string> platforms = ReadNestedNames(best, "platforms");
            List<string> franchises = ReadNestedNames(best, "franchises");
            object colObj;
            if (franchises.Count == 0 && best.TryGetValue("collection", out colObj))
            {
                Dictionary<string, object> col = colObj as Dictionary<string, object>;
                string colName = col != null ? GetStr(col, "name").Trim() : "";
                if (!string.IsNullOrEmpty(colName)) franchises.Add(colName);
            }

            List<Dictionary<string, object>> screens = new List<Dictionary<string, object>>();
            string[] imgFields = new string[] { "artworks", "screenshots" };
            for (int f = 0; f < imgFields.Length; f++)
            {
                object imgObj;
                if (!best.TryGetValue(imgFields[f], out imgObj) || !(imgObj is System.Collections.ArrayList)) continue;
                System.Collections.ArrayList imgs = (System.Collections.ArrayList)imgObj;
                for (int i = 0; i < imgs.Count && screens.Count < 6; i++)
                {
                    Dictionary<string, object> im = imgs[i] as Dictionary<string, object>;
                    string imgId = im != null ? GetStr(im, "image_id").Trim() : "";
                    if (string.IsNullOrEmpty(imgId)) continue;
                    Dictionary<string, object> sd = new Dictionary<string, object>();
                    sd["url"] = "https://images.igdb.com/igdb/image/upload/t_1080p/" + imgId + ".jpg";
                    sd["thumb"] = "https://images.igdb.com/igdb/image/upload/t_screenshot_med/" + imgId + ".jpg";
                    screens.Add(sd);
                }
            }

            string foundSteamId = "";
            object extObj;
            if (best.TryGetValue("external_games", out extObj) && extObj is System.Collections.ArrayList)
            {
                System.Collections.ArrayList exts = (System.Collections.ArrayList)extObj;
                for (int i = 0; i < exts.Count; i++)
                {
                    Dictionary<string, object> ex = exts[i] as Dictionary<string, object>;
                    if (ex == null) continue;
                    object catObj;
                    int catVal = 0;
                    if (ex.TryGetValue("category", out catObj) && catObj != null) try { catVal = Convert.ToInt32(catObj); } catch { }
                    if (catVal == 1)
                    {
                        string uid = DigitsOnly(GetStr(ex, "uid"));
                        if (!string.IsNullOrEmpty(uid))
                        {
                            foundSteamId = uid;
                            break;
                        }
                    }
                }
            }

            string relDate = "";
            object relObj;
            if (best.TryGetValue("first_release_date", out relObj) && relObj != null)
            {
                try
                {
                    long ts = Convert.ToInt64(relObj);
                    if (ts > 0)
                    {
                        DateTime dt = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(ts).ToLocalTime();
                        relDate = dt.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);
                    }
                }
                catch { }
            }

            string summary = GetStr(best, "summary").Trim();
            string storyline = GetStr(best, "storyline").Trim();
            string desc = summary;
            if (!string.IsNullOrEmpty(storyline) && !string.Equals(summary, storyline, StringComparison.OrdinalIgnoreCase))
            {
                desc = string.IsNullOrEmpty(summary) ? storyline : (summary + "\n\n" + storyline);
            }

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["source"] = "IGDB";
            res["sourceUrl"] = GetStr(best, "url");
            res["igdbId"] = GetStr(best, "id");
            res["foundSteamId"] = foundSteamId;
            res["description"] = desc;
            res["shortDescription"] = summary;
            res["developers"] = devs;
            res["publishers"] = pubs;
            res["genres"] = genres;
            res["themes"] = themes;
            res["gameModes"] = gameModes;
            res["platforms"] = platforms;
            res["franchises"] = franchises;
            res["screenshots"] = screens;
            res["releaseDate"] = relDate;
            return res;
        }

        private static Dictionary<string, object> FetchAboutMetadata(string title, string cat, string steamId, string igdbId, string igdbClientId, string igdbToken)
        {
            if (string.Equals(cat, "jogo", StringComparison.OrdinalIgnoreCase))
            {
                Dictionary<string, object> igdb = TryFetchIgdbAbout(igdbId, title, igdbClientId, igdbToken);
                string effectiveSteamId = steamId;
                if (string.IsNullOrEmpty(effectiveSteamId) && igdb != null)
                {
                    effectiveSteamId = DigitsOnly(GetStr(igdb, "foundSteamId"));
                }

                Dictionary<string, object> steam = TryFetchSteamAbout(effectiveSteamId, title);
                if (steam != null && !string.IsNullOrEmpty(GetStr(steam, "description")))
                {
                    if (igdb != null)
                    {
                        MergeMetadataLists(steam, igdb);
                        steam["source"] = "Steam + IGDB";
                    }
                    return steam;
                }

                Dictionary<string, object> wikiPt = TryFetchWikipediaAbout("pt", title, "jogo");
                if (wikiPt != null && GetStr(wikiPt, "description").Length >= 180)
                {
                    if (steam != null) MergeMetadataLists(wikiPt, steam);
                    if (igdb != null)
                    {
                        MergeMetadataLists(wikiPt, igdb);
                        wikiPt["source"] = "IGDB + Wikipedia (PT)";
                    }
                    return wikiPt;
                }

                Dictionary<string, object> wikiEn = TryFetchWikipediaAbout("en", title, "video game");
                if (wikiEn != null && GetStr(wikiEn, "description").Length >= 180)
                {
                    if (steam != null) MergeMetadataLists(wikiEn, steam);
                    if (igdb != null)
                    {
                        MergeMetadataLists(wikiEn, igdb);
                        wikiEn["source"] = "IGDB + Wikipedia (EN)";
                    }
                    return wikiEn;
                }

                if (igdb != null && !string.IsNullOrEmpty(GetStr(igdb, "description")))
                {
                    if (steam != null) MergeMetadataLists(igdb, steam);
                    return igdb;
                }

                if (wikiPt != null)
                {
                    if (steam != null) MergeMetadataLists(wikiPt, steam);
                    if (igdb != null) MergeMetadataLists(wikiPt, igdb);
                    return wikiPt;
                }
                if (wikiEn != null)
                {
                    if (steam != null) MergeMetadataLists(wikiEn, steam);
                    if (igdb != null) MergeMetadataLists(wikiEn, igdb);
                    return wikiEn;
                }
                return igdb ?? steam;
            }

            string suffixPt = "";
            string suffixEn = "";
            if (string.Equals(cat, "audiovisual", StringComparison.OrdinalIgnoreCase))
            {
                suffixPt = "filme";
                suffixEn = "film";
            }
            else if (string.Equals(cat, "livro", StringComparison.OrdinalIgnoreCase))
            {
                suffixPt = "livro";
                suffixEn = "book";
            }

            Dictionary<string, object> wPt = TryFetchWikipediaAbout("pt", title, suffixPt);
            if (wPt != null) return wPt;
            return TryFetchWikipediaAbout("en", title, suffixEn);
        }

        private static void MergeMetadataLists(Dictionary<string, object> dest, Dictionary<string, object> src)
        {
            string[] keys = new string[] { "developers", "publishers", "genres", "themes", "gameModes", "platforms", "franchises", "screenshots", "releaseDate" };
            for (int i = 0; i < keys.Length; i++)
            {
                string k = keys[i];
                object v;
                if (!src.TryGetValue(k, out v) || v == null) continue;
                bool emptyDest = !dest.ContainsKey(k) || dest[k] == null;
                if (!emptyDest && dest[k] is System.Collections.ICollection)
                {
                    emptyDest = ((System.Collections.ICollection)dest[k]).Count == 0;
                }
                else if (!emptyDest && dest[k] is string)
                {
                    emptyDest = string.IsNullOrWhiteSpace((string)dest[k]);
                }
                if (emptyDest)
                {
                    dest[k] = v;
                }
            }
        }

        private static Dictionary<string, object> TryFetchSteamAbout(string steamId, string title)
        {
            string appId = DigitsOnly(steamId);
            if (string.IsNullOrEmpty(appId) && !string.IsNullOrEmpty(title))
            {
                Dictionary<string, object> sr = FetchJsonGet(
                    "https://store.steampowered.com/api/storesearch/?term=" + Uri.EscapeDataString(title) + "&l=brazilian&cc=BR"
                );
                object itemsObj;
                if (sr != null && sr.TryGetValue("items", out itemsObj) && itemsObj is System.Collections.ArrayList)
                {
                    System.Collections.ArrayList items = (System.Collections.ArrayList)itemsObj;
                    string qNorm = NormTitle(title);
                    Dictionary<string, object> best = null;
                    for (int i = 0; i < items.Count; i++)
                    {
                        Dictionary<string, object> it = items[i] as Dictionary<string, object>;
                        if (it == null) continue;
                        if (best == null) best = it;
                        if (!string.IsNullOrEmpty(qNorm) && NormTitle(GetStr(it, "name")) == qNorm)
                        {
                            best = it;
                            break;
                        }
                    }
                    if (best != null) appId = DigitsOnly(GetStr(best, "id"));
                }
            }
            if (string.IsNullOrEmpty(appId)) return null;

            Dictionary<string, object> det = FetchJsonGet(
                "https://store.steampowered.com/api/appdetails?appids=" + Uri.EscapeDataString(appId) + "&l=brazilian&cc=BR"
            );
            object entryObj;
            if (det == null || !det.TryGetValue(appId, out entryObj)) return null;
            Dictionary<string, object> entry = entryObj as Dictionary<string, object>;
            object succObj, dataObj;
            if (entry == null || !entry.TryGetValue("success", out succObj) || !Convert.ToBoolean(succObj)) return null;
            if (!entry.TryGetValue("data", out dataObj)) return null;
            Dictionary<string, object> d = dataObj as Dictionary<string, object>;
            if (d == null) return null;

            string aboutHtml = GetStr(d, "about_the_game");
            if (string.IsNullOrWhiteSpace(aboutHtml)) aboutHtml = GetStr(d, "detailed_description");
            string shortHtml = GetStr(d, "short_description");

            string desc = StripHtml(aboutHtml);
            string shortDesc = StripHtml(shortHtml);
            if (string.IsNullOrWhiteSpace(desc)) desc = shortDesc;
            if (desc.Length > 1500)
            {
                int cut = desc.LastIndexOf('\n', 1400);
                if (cut < 500) cut = desc.LastIndexOf('.', 1450);
                if (cut < 500) cut = 1400;
                desc = desc.Substring(0, cut).Trim();
            }

            List<string> devs = ReadStringArray(d, "developers");
            List<string> pubs = ReadStringArray(d, "publishers");
            List<string> genres = new List<string>();
            object genresObj;
            if (d.TryGetValue("genres", out genresObj) && genresObj is System.Collections.ArrayList)
            {
                System.Collections.ArrayList gList = (System.Collections.ArrayList)genresObj;
                for (int i = 0; i < gList.Count; i++)
                {
                    Dictionary<string, object> gItem = gList[i] as Dictionary<string, object>;
                    string gDesc = gItem != null ? GetStr(gItem, "description") : "";
                    if (!string.IsNullOrEmpty(gDesc)) genres.Add(gDesc);
                }
            }

            List<Dictionary<string, object>> screens = new List<Dictionary<string, object>>();
            object scrObj;
            if (d.TryGetValue("screenshots", out scrObj) && scrObj is System.Collections.ArrayList)
            {
                System.Collections.ArrayList sList = (System.Collections.ArrayList)scrObj;
                int lim = Math.Min(6, sList.Count);
                for (int i = 0; i < lim; i++)
                {
                    Dictionary<string, object> sItem = sList[i] as Dictionary<string, object>;
                    if (sItem == null) continue;
                    string uFull = GetStr(sItem, "path_full");
                    string uThumb = GetStr(sItem, "path_thumbnail");
                    if (!string.IsNullOrEmpty(uFull))
                    {
                        Dictionary<string, object> sd = new Dictionary<string, object>();
                        sd["url"] = uFull;
                        sd["thumb"] = string.IsNullOrEmpty(uThumb) ? uFull : uThumb;
                        screens.Add(sd);
                    }
                }
            }

            string relStr = "";
            object relObj;
            if (d.TryGetValue("release_date", out relObj))
            {
                Dictionary<string, object> rd = relObj as Dictionary<string, object>;
                if (rd != null) relStr = GetStr(rd, "date");
            }

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["source"] = "Steam";
            res["sourceUrl"] = "https://store.steampowered.com/app/" + appId + "/";
            res["appId"] = appId;
            res["description"] = desc;
            res["shortDescription"] = shortDesc;
            res["developers"] = devs;
            res["publishers"] = pubs;
            res["genres"] = genres;
            res["screenshots"] = screens;
            res["releaseDate"] = relStr;
            return res;
        }

        private static List<string> ReadStringArray(Dictionary<string, object> d, string key)
        {
            List<string> list = new List<string>();
            object obj;
            if (d != null && d.TryGetValue(key, out obj) && obj is System.Collections.ArrayList)
            {
                System.Collections.ArrayList arr = (System.Collections.ArrayList)obj;
                for (int i = 0; i < arr.Count; i++)
                {
                    if (arr[i] != null)
                    {
                        string val = arr[i].ToString().Trim();
                        if (!string.IsNullOrEmpty(val)) list.Add(val);
                    }
                }
            }
            return list;
        }

        private static Dictionary<string, object> TryFetchWikipediaAbout(string lang, string title, string hintSuffix)
        {
            if (string.IsNullOrWhiteSpace(title)) return null;
            string[] queries = string.IsNullOrWhiteSpace(hintSuffix)
                ? new string[] { title }
                : new string[] { title, title + " " + hintSuffix };

            string pageTitle = "";
            for (int qIdx = 0; qIdx < queries.Length && string.IsNullOrEmpty(pageTitle); qIdx++)
            {
                Dictionary<string, object> sr = FetchJsonGet(
                    "https://" + lang + ".wikipedia.org/w/api.php?action=query&list=search&srsearch=" +
                    Uri.EscapeDataString(queries[qIdx]) + "&srlimit=4&format=json"
                );
                object qObj;
                if (sr == null || !sr.TryGetValue("query", out qObj)) continue;
                Dictionary<string, object> qDict = qObj as Dictionary<string, object>;
                object sObj;
                if (qDict == null || !qDict.TryGetValue("search", out sObj) || !(sObj is System.Collections.ArrayList)) continue;
                System.Collections.ArrayList hits = (System.Collections.ArrayList)sObj;
                string targetNorm = NormTitle(title);
                for (int i = 0; i < hits.Count; i++)
                {
                    Dictionary<string, object> h = hits[i] as Dictionary<string, object>;
                    if (h == null) continue;
                    string ht = GetStr(h, "title");
                    string hn = NormTitle(ht);
                    if (hn == targetNorm || (!string.IsNullOrEmpty(targetNorm) && hn.StartsWith(targetNorm)))
                    {
                        pageTitle = ht;
                        break;
                    }
                }
                if (string.IsNullOrEmpty(pageTitle) && qIdx == 0 && hits.Count > 0)
                {
                    Dictionary<string, object> first = hits[0] as Dictionary<string, object>;
                    if (first != null) pageTitle = GetStr(first, "title");
                }
            }
            if (string.IsNullOrEmpty(pageTitle)) return null;

            Dictionary<string, object> fullQ = FetchJsonGet(
                "https://" + lang + ".wikipedia.org/w/api.php?action=query&prop=extracts|pageimages|info&inprop=url&pithumbsize=1280&explaintext=1&exchars=1600&titles=" +
                Uri.EscapeDataString(pageTitle) + "&redirects=1&format=json"
            );
            string extract = "";
            string pageUrl = "";
            string thumbImg = "";
            if (fullQ != null)
            {
                object qObj2;
                if (fullQ.TryGetValue("query", out qObj2))
                {
                    Dictionary<string, object> qd2 = qObj2 as Dictionary<string, object>;
                    object pagesObj;
                    if (qd2 != null && qd2.TryGetValue("pages", out pagesObj))
                    {
                        Dictionary<string, object> pagesDict = pagesObj as Dictionary<string, object>;
                        if (pagesDict != null)
                        {
                            foreach (KeyValuePair<string, object> kv in pagesDict)
                            {
                                Dictionary<string, object> pDict = kv.Value as Dictionary<string, object>;
                                if (pDict == null) continue;
                                extract = GetStr(pDict, "extract").Trim();
                                pageUrl = GetStr(pDict, "fullurl");
                                object thObj;
                                if (pDict.TryGetValue("thumbnail", out thObj))
                                {
                                    Dictionary<string, object> thDict = thObj as Dictionary<string, object>;
                                    if (thDict != null) thumbImg = GetStr(thDict, "source");
                                }
                                break;
                            }
                        }
                    }
                }
            }

            if (!string.IsNullOrEmpty(extract))
            {
                extract = Regex.Replace(extract, @"(?m)^=+\s*(Ver tamb[eé]m|Refer[eê]ncias|Liga[cç][oõ]es externas|Bibliografia|Notas|See also|References|External links|Further reading)\s*=+[\s\S]*$", "", RegexOptions.IgnoreCase);
                extract = Regex.Replace(extract, @"(?m)^={2,}\s*([^=\r\n]+?)\s*={2,}\s*$", "\n$1:", RegexOptions.Multiline);
                extract = Regex.Replace(extract, @"\n{3,}", "\n\n").Trim();
            }

            Dictionary<string, object> sum = FetchJsonGet(
                "https://" + lang + ".wikipedia.org/api/rest_v1/page/summary/" + Uri.EscapeDataString(pageTitle.Replace(' ', '_'))
            );
            if (sum != null)
            {
                string typeStr = GetStr(sum, "type");
                if (string.Equals(typeStr, "disambiguation", StringComparison.OrdinalIgnoreCase))
                {
                    return null;
                }
                if (string.IsNullOrEmpty(extract))
                {
                    extract = GetStr(sum, "extract").Trim();
                }
                if (string.IsNullOrEmpty(pageUrl))
                {
                    object cuObj;
                    if (sum.TryGetValue("content_urls", out cuObj))
                    {
                        Dictionary<string, object> cu = cuObj as Dictionary<string, object>;
                        object deskObj;
                        if (cu != null && cu.TryGetValue("desktop", out deskObj))
                        {
                            Dictionary<string, object> dd = deskObj as Dictionary<string, object>;
                            if (dd != null) pageUrl = GetStr(dd, "page");
                        }
                    }
                }
                if (string.IsNullOrEmpty(thumbImg))
                {
                    object origObj;
                    if (sum.TryGetValue("originalimage", out origObj))
                    {
                        Dictionary<string, object> orig = origObj as Dictionary<string, object>;
                        if (orig != null) thumbImg = GetStr(orig, "source");
                    }
                }
            }

            if (string.IsNullOrEmpty(extract)) return null;

            List<Dictionary<string, object>> screens = new List<Dictionary<string, object>>();
            if (!string.IsNullOrEmpty(thumbImg))
            {
                Dictionary<string, object> sd = new Dictionary<string, object>();
                sd["url"] = thumbImg;
                sd["thumb"] = thumbImg;
                screens.Add(sd);
            }

            Dictionary<string, object> res = new Dictionary<string, object>();
            res["source"] = lang == "pt" ? "Wikipedia (PT)" : "Wikipedia (EN)";
            res["sourceUrl"] = pageUrl;
            res["description"] = extract;
            res["shortDescription"] = extract;
            res["developers"] = new List<string>();
            res["publishers"] = new List<string>();
            res["genres"] = new List<string>();
            res["screenshots"] = screens;
            return res;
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

        private static List<string> GetInstalledSteamAppIds()
        {
            List<string> list = new List<string>();
            try
            {
                using (RegistryKey appsKey = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam\Apps"))
                {
                    if (appsKey != null)
                    {
                        string[] subNames = appsKey.GetSubKeyNames();
                        for (int i = 0; i < subNames.Length; i++)
                        {
                            string sid = DigitsOnly(subNames[i]);
                            if (string.IsNullOrEmpty(sid)) continue;
                            try
                            {
                                using (RegistryKey appKey = appsKey.OpenSubKey(subNames[i]))
                                {
                                    if (appKey == null) continue;
                                    object inst = appKey.GetValue("Installed");
                                    if (inst != null && Convert.ToInt32(inst) == 1)
                                    {
                                        list.Add(sid);
                                    }
                                }
                            }
                            catch { }
                        }
                    }
                }
            }
            catch { }
            return list;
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
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)3072;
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
