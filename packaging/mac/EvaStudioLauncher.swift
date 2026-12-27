import Cocoa
import Foundation
import Darwin

final class AppDelegate: NSObject, NSApplicationDelegate {
    private static let runtimeApiVersion = 1
    private static let restartExitCode: Int32 = 42

    private var statusItem: NSStatusItem?
    private var nodeProcess: Process?
    private var nodePgid: pid_t = 0
    private var serverPort: Int = 4000
    private var serverToken: String = ""
    private var serverURL: String { "http://127.0.0.1:\(serverPort)" }

    private var exportsDir: URL!
    private var dataDir: URL!
    private var cacheDir: URL!
    private var updatesDir: URL!
    private var activeUpdateFile: URL!
    private var rollbackFile: URL!
    private var logFile: URL!
    private var instanceFile: URL!

    private var isQuitting = false
    private var activeIsHotPatch = false
    private var activeHotVersion: String? = nil
    private var launchGeneration: Int = 0
    private let lifecycleQueue = DispatchQueue(label: "com.byakko.eva.lifecycle")

    func applicationDidFinishLaunching(_ notification: Notification) {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        dataDir = home.appendingPathComponent("Library/Application Support/EVA Telemetry Studio", isDirectory: true)
        cacheDir = home.appendingPathComponent("Library/Caches/EVA Telemetry Studio", isDirectory: true)
        exportsDir = home.appendingPathComponent("Movies/EVA Telemetry Studio", isDirectory: true)
        updatesDir = dataDir.appendingPathComponent("updates", isDirectory: true)
        activeUpdateFile = updatesDir.appendingPathComponent("active.json")
        rollbackFile = updatesDir.appendingPathComponent("last-rollback.json")
        let logsDir = home.appendingPathComponent("Library/Logs/EVA Telemetry Studio", isDirectory: true)
        logFile = logsDir.appendingPathComponent("server.log")
        instanceFile = cacheDir.appendingPathComponent("instance.json")

        try? fm.createDirectory(at: dataDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: cacheDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: exportsDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: updatesDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Single-instance check: if an instance is already alive, focus browser and exit cleanly
        if let existingUrl = findRunningInstance() {
            openBrowser(existingUrl)
            NSApp.terminate(nil)
            return
        }

        setupStatusBar()
        setupMainMenu()

        serverToken = makeRandomToken()
        serverPort = pickFreePort(start: 4000, end: 4020)

        lifecycleQueue.async { [weak self] in
            self?.bootServer(openBrowserWhenReady: true, allowHotPatch: true)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openBrowser(serverURL)
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        shutdownServer()
    }

    private func setupStatusBar() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let btn = item.button {
            btn.title = "EVA"
            btn.font = NSFont.monospacedSystemFont(ofSize: 12, weight: .bold)
            btn.toolTip = "EVA Telemetry Studio"
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "Open EVA Telemetry Studio", action: #selector(onOpenStudio), keyEquivalent: "o")
        menu.addItem(withTitle: "Open Exports Folder", action: #selector(onOpenExports), keyEquivalent: "e")
        menu.addItem(withTitle: "View Server Log", action: #selector(onOpenLog), keyEquivalent: "l")
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Quit EVA Telemetry Studio", action: #selector(onQuit), keyEquivalent: "q")
        item.menu = menu
        statusItem = item
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Open EVA Telemetry Studio", action: #selector(onOpenStudio), keyEquivalent: "o")
        appMenu.addItem(withTitle: "Open Exports Folder", action: #selector(onOpenExports), keyEquivalent: "e")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit EVA Telemetry Studio", action: #selector(onQuit), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        NSApp.mainMenu = mainMenu
    }

    @objc private func onOpenStudio() {
        openBrowser(serverURL)
    }

    @objc private func onOpenExports() {
        var targetDir = exportsDir!
        let stateFile = dataDir.appendingPathComponent(".studio-state.json")
        if let data = try? Data(contentsOf: stateFile),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let custom = json["customExportsDir"] as? String, !custom.isEmpty {
            let customUrl = URL(fileURLWithPath: custom, isDirectory: true)
            if FileManager.default.fileExists(atPath: customUrl.path) {
                targetDir = customUrl
            }
        }
        NSWorkspace.shared.open(targetDir)
    }

    @objc private func onOpenLog() {
        NSWorkspace.shared.open(logFile)
    }

    @objc private func onQuit() {
        NSApp.terminate(nil)
    }

    private func makeRandomToken() -> String {
        var bytes = [UInt8](repeating: 0, count: 16)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    private func pickFreePort(start: Int, end: Int) -> Int {
        for port in start...end {
            if isPortFree(port) { return port }
        }
        return 0
    }

    private func isPortFree(_ port: Int) -> Bool {
        let sock = socket(AF_INET, SOCK_STREAM, 0)
        if sock < 0 { return false }
        defer { close(sock) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(port).bigEndian
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let res = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return res == 0
    }

    private func parseSemver(_ ver: String) -> [Int] {
        let cleaned = ver.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "^v", with: "", options: .regularExpression)
            .split(separator: "-", maxSplits: 1).first.map(String.init) ?? ""
        let parts = cleaned.split(separator: ".").map { Int($0) ?? 0 }
        return [
            parts.count > 0 ? parts[0] : 0,
            parts.count > 1 ? parts[1] : 0,
            parts.count > 2 ? parts[2] : 0,
        ]
    }

    private func compareSemver(_ a: String, _ b: String) -> Int {
        let pa = parseSemver(a)
        let pb = parseSemver(b)
        for i in 0..<3 {
            if pa[i] != pb[i] { return pa[i] > pb[i] ? 1 : -1 }
        }
        return 0
    }

    private func readBundledVersion(appDir: URL) -> String {
        let pkgUrl = appDir.appendingPathComponent("package.json")
        if let data = try? Data(contentsOf: pkgUrl),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let ver = json["version"] as? String, !ver.isEmpty {
            return ver
        }
        return (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.2.2"
    }

    private func recordRollback(failedVersion: String, reason: String) {
        try? FileManager.default.removeItem(at: activeUpdateFile)
        let payload: [String: Any] = [
            "failedVersion": failedVersion,
            "reason": reason,
            "rolledBackAt": ISO8601DateFormatter().string(from: Date()),
        ]
        if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted]) {
            try? data.write(to: rollbackFile)
        }
        appendLauncherLog("[Launcher] Rolled back hot-patch v\(failedVersion): \(reason)")
    }

    private func appendLauncherLog(_ message: String) {
        let line = message + "\n"
        guard let data = line.data(using: .utf8) else { return }
        if !FileManager.default.fileExists(atPath: logFile.path) {
            FileManager.default.createFile(atPath: logFile.path, contents: data)
            return
        }
        if let fh = try? FileHandle(forWritingTo: logFile) {
            fh.seekToEndOfFile()
            fh.write(data)
            try? fh.close()
        }
    }

    private func resolveAppDirectory(bundledAppDir: URL, bundledVersion: String, allowHotPatch: Bool) -> (dir: URL, isHot: Bool, hotVersion: String?) {
        guard allowHotPatch,
              let data = try? Data(contentsOf: activeUpdateFile),
              var json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let version = json["version"] as? String,
              let dirPath = json["dir"] as? String else {
            return (bundledAppDir, false, nil)
        }

        let runtimeApi = (json["runtimeApi"] as? Int) ?? 1
        if runtimeApi != AppDelegate.runtimeApiVersion {
            appendLauncherLog("[Launcher] Ignoring hot-patch v\(version): runtimeApi \(runtimeApi) != \(AppDelegate.runtimeApiVersion)")
            return (bundledAppDir, false, nil)
        }

        // If user installed a newer or equal full .dmg, discard stale hot-patch automatically
        if compareSemver(version, bundledVersion) <= 0 {
            try? FileManager.default.removeItem(at: activeUpdateFile)
            appendLauncherLog("[Launcher] Bundled v\(bundledVersion) >= hot-patch v\(version); using bundled app.")
            return (bundledAppDir, false, nil)
        }

        let hotDir = URL(fileURLWithPath: dirPath, isDirectory: true)
        let hotServer = hotDir.appendingPathComponent("server.js")
        guard FileManager.default.fileExists(atPath: hotServer.path) else {
            recordRollback(failedVersion: version, reason: "Missing server.js in hot-patch directory")
            return (bundledAppDir, false, nil)
        }

        let pendingVerify = (json["pendingVerify"] as? Bool) ?? false
        let attempts = (json["attempts"] as? Int) ?? 0
        if pendingVerify && attempts >= 1 {
            recordRollback(failedVersion: version, reason: "Previous boot failed before health confirmation")
            return (bundledAppDir, false, nil)
        }

        if pendingVerify {
            json["attempts"] = attempts + 1
            if let updated = try? JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted]) {
                try? updated.write(to: activeUpdateFile)
            }
        }

        return (hotDir, true, version)
    }

    private func makeDirectSession() -> URLSession {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.connectionProxyDictionary = [:] // Bypass Clash/Surge/system proxy for 127.0.0.1!
        cfg.timeoutIntervalForRequest = 1.2
        cfg.timeoutIntervalForResource = 1.5
        return URLSession(configuration: cfg)
    }

    private func checkHealth(baseUrl: String, expectedToken: String?) -> Bool {
        guard let url = URL(string: "\(baseUrl)/api/health") else { return false }
        let sem = DispatchSemaphore(value: 0)
        var ok = false
        let session = makeDirectSession()
        let task = session.dataTask(with: url) { data, resp, _ in
            defer { sem.signal() }
            guard let http = resp as? HTTPURLResponse, http.statusCode == 200, let data = data,
                  let text = String(data: data, encoding: .utf8) else { return }
            if !text.contains("eva-telemetry-studio") { return }
            if let tok = expectedToken, !tok.isEmpty, !text.contains(tok) { return }
            ok = true
        }
        task.resume()
        _ = sem.wait(timeout: .now() + 1.5)
        session.invalidateAndCancel()
        return ok
    }

    private func findRunningInstance() -> String? {
        guard let data = try? Data(contentsOf: instanceFile),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let port = json["port"] as? Int, port > 0 else {
            return nil
        }
        let url = "http://127.0.0.1:\(port)"
        let tok = json["token"] as? String
        return checkHealth(baseUrl: url, expectedToken: tok) ? url : nil
    }

    private func killActiveNodeProcess() {
        if let proc = nodeProcess, proc.isRunning {
            proc.terminate()
            let deadline = Date().addingTimeInterval(2.0)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.05)
            }
        }
        if nodePgid > 0 {
            _ = kill(-nodePgid, SIGKILL)
            nodePgid = 0
        }
        nodeProcess = nil
    }

    private func bootServer(openBrowserWhenReady: Bool, allowHotPatch: Bool) {
        guard !isQuitting else { return }
        guard let resUrl = Bundle.main.resourceURL else { return }

        let binDir = resUrl.appendingPathComponent("bin", isDirectory: true)
        let bundledAppDir = resUrl.appendingPathComponent("app", isDirectory: true)
        let bundledVersion = readBundledVersion(appDir: bundledAppDir)
        let resolved = resolveAppDirectory(bundledAppDir: bundledAppDir, bundledVersion: bundledVersion, allowHotPatch: allowHotPatch)

        activeIsHotPatch = resolved.isHot
        activeHotVersion = resolved.hotVersion

        let nodeBin = binDir.appendingPathComponent("node")
        let ffmpegBin = binDir.appendingPathComponent("ffmpeg")
        let ffprobeBin = binDir.appendingPathComponent("ffprobe")
        let serverJs = resolved.dir.appendingPathComponent("server.js")

        let fm = FileManager.default
        guard fm.isExecutableFile(atPath: nodeBin.path), fm.fileExists(atPath: serverJs.path) else {
            if resolved.isHot {
                recordRollback(failedVersion: resolved.hotVersion ?? "unknown", reason: "Hot-patch server.js missing")
                bootServer(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
                return
            }
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.showAlert(
                    title: "EVA Telemetry Studio",
                    message: "Could not launch internal Node.js engine. Check log at:\n\(self.logFile.path)"
                )
                NSApp.terminate(nil)
            }
            return
        }

        if openBrowserWhenReady && allowHotPatch {
            fm.createFile(atPath: logFile.path, contents: Data())
        }
        appendLauncherLog("[Launcher] Booting \(resolved.isHot ? "hot-patch v\(resolved.hotVersion ?? "?")" : "bundled v\(bundledVersion)") on \(serverURL)")

        guard let logHandle = try? FileHandle(forWritingTo: logFile) else { return }
        logHandle.seekToEndOfFile()

        launchGeneration += 1
        let myGen = launchGeneration

        let proc = Process()
        proc.executableURL = nodeBin
        proc.arguments = [serverJs.path]
        proc.currentDirectoryURL = resolved.dir

        var env = ProcessInfo.processInfo.environment
        let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
        env["PATH"] = "\(binDir.path):\(existingPath)"
        env["PORT"] = String(serverPort)
        env["EVA_BUNDLED_APP"] = "1"
        env["EVA_BUNDLED_APP_DIR"] = bundledAppDir.path
        env["EVA_BUNDLED_VERSION"] = bundledVersion
        env["EVA_RUNTIME_API"] = String(AppDelegate.runtimeApiVersion)
        env["EVA_HOT_UPDATE_ACTIVE"] = resolved.isHot ? "1" : "0"
        env["EVA_SUPPORTS_RESTART"] = "1"
        env["EVA_DISABLE_PARENT_SCAN"] = "1"
        env["EVA_INSTANCE_TOKEN"] = serverToken
        env["EVA_DATA_DIR"] = dataDir.path
        env["EVA_CACHE_DIR"] = cacheDir.path
        env["EVA_EXPORTS_DIR"] = exportsDir.path
        env["EVA_FFMPEG_PATH"] = ffmpegBin.path
        env["EVA_FFPROBE_PATH"] = ffprobeBin.path
        proc.environment = env

        proc.standardOutput = logHandle
        proc.standardError = logHandle

        proc.terminationHandler = { [weak self] exitedProc in
            guard let self = self else { return }
            self.lifecycleQueue.async {
                guard !self.isQuitting, myGen == self.launchGeneration else { return }
                let status = exitedProc.terminationStatus
                if status == AppDelegate.restartExitCode {
                    self.appendLauncherLog("[Launcher] In-place restart requested (exit code 42). Relaunching...")
                    self.nodeProcess = nil
                    self.nodePgid = 0
                    Thread.sleep(forTimeInterval: 0.25)
                    self.bootServer(openBrowserWhenReady: false, allowHotPatch: true)
                }
            }
        }

        do {
            try proc.run()
            let pid = proc.processIdentifier
            _ = setpgid(pid, pid)
            nodePgid = pid
            nodeProcess = proc
        } catch {
            if resolved.isHot {
                recordRollback(failedVersion: resolved.hotVersion ?? "unknown", reason: "Failed to spawn hot-patch node process")
                bootServer(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
                return
            }
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.showAlert(
                    title: "EVA Telemetry Studio",
                    message: "Could not launch internal Node.js engine. Check log at:\n\(self.logFile.path)"
                )
                NSApp.terminate(nil)
            }
            return
        }

        // Wait for server health on background queue (never blocking terminationHandler queue)
        let maxChecks = resolved.isHot ? 52 : 80 // 13s for hot-patch, 20s for bundled
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            var ready = false
            for _ in 0..<maxChecks {
                if self.isQuitting { return }
                if !proc.isRunning { break }
                if self.checkHealth(baseUrl: self.serverURL, expectedToken: self.serverToken) {
                    ready = true
                    break
                }
                Thread.sleep(forTimeInterval: 0.25)
            }

            if ready {
                let payload: [String: Any] = ["port": self.serverPort, "token": self.serverToken]
                if let data = try? JSONSerialization.data(withJSONObject: payload) {
                    try? data.write(to: self.instanceFile)
                }
                if openBrowserWhenReady {
                    DispatchQueue.main.async {
                        self.openBrowser(self.serverURL)
                    }
                }
            } else if !self.isQuitting {
                self.lifecycleQueue.async {
                    guard !self.isQuitting, myGen == self.launchGeneration else { return }
                    if resolved.isHot {
                        self.killActiveNodeProcess()
                        self.recordRollback(
                            failedVersion: resolved.hotVersion ?? "unknown",
                            reason: "Hot-patched server failed health check within timeout"
                        )
                        Thread.sleep(forTimeInterval: 0.25)
                        self.bootServer(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
                    } else {
                        DispatchQueue.main.async {
                            self.showAlert(
                                title: "EVA Telemetry Studio",
                                message: "Server failed to start within 20 seconds.\nLog: \(self.logFile.path)"
                            )
                            NSApp.terminate(nil)
                        }
                    }
                }
            }
        }
    }

    private func openBrowser(_ urlStr: String) {
        if let url = URL(string: urlStr) {
            NSWorkspace.shared.open(url)
        }
    }

    private func showAlert(title: String, message: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = message
        alert.alertStyle = .critical
        alert.runModal()
    }

    private func shutdownServer() {
        if isQuitting { return }
        isQuitting = true
        try? FileManager.default.removeItem(at: instanceFile)

        // 1. Polite HTTP shutdown request
        if let url = URL(string: "\(serverURL)/api/shutdown") {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue(serverToken, forHTTPHeaderField: "x-eva-token")
            let sem = DispatchSemaphore(value: 0)
            let session = makeDirectSession()
            session.dataTask(with: req) { _, _, _ in sem.signal() }.resume()
            _ = sem.wait(timeout: .now() + 0.8)
            session.invalidateAndCancel()
        }

        // 2. SIGTERM & wait up to 3.0s for FFmpeg teardown
        if let proc = nodeProcess, proc.isRunning {
            proc.terminate()
            let deadline = Date().addingTimeInterval(3.0)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.1)
            }
        }

        // 3. Process-group SIGKILL safety net (zero orphan node/ffmpeg guaranteed)
        if nodePgid > 0 {
            _ = kill(-nodePgid, SIGKILL)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
