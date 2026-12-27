import Cocoa
import Foundation
import Darwin

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem?
    private var nodeProcess: Process?
    private var nodePgid: pid_t = 0
    private var serverPort: Int = 4000
    private var serverToken: String = ""
    private var serverURL: String { "http://127.0.0.1:\(serverPort)" }
    private var exportsDir: URL!
    private var dataDir: URL!
    private var cacheDir: URL!
    private var logFile: URL!
    private var instanceFile: URL!
    private var isQuitting = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        dataDir = home.appendingPathComponent("Library/Application Support/EVA Telemetry Studio", isDirectory: true)
        cacheDir = home.appendingPathComponent("Library/Caches/EVA Telemetry Studio", isDirectory: true)
        exportsDir = home.appendingPathComponent("Movies/EVA Telemetry Studio", isDirectory: true)
        let logsDir = home.appendingPathComponent("Library/Logs/EVA Telemetry Studio", isDirectory: true)
        logFile = logsDir.appendingPathComponent("server.log")
        instanceFile = cacheDir.appendingPathComponent("instance.json")

        try? fm.createDirectory(at: dataDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: cacheDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: exportsDir, withIntermediateDirectories: true)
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

        guard startNodeServer() else {
            showAlert(
                title: "EVA Telemetry Studio",
                message: "Could not launch internal Node.js engine. Check log at:\n\(logFile.path)"
            )
            NSApp.terminate(nil)
            return
        }

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.waitForServerAndOpen()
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
        NSWorkspace.shared.open(exportsDir)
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

    private func startNodeServer() -> Bool {
        guard let resUrl = Bundle.main.resourceURL else { return false }
        let binDir = resUrl.appendingPathComponent("bin", isDirectory: true)
        let appDir = resUrl.appendingPathComponent("app", isDirectory: true)
        let nodeBin = binDir.appendingPathComponent("node")
        let ffmpegBin = binDir.appendingPathComponent("ffmpeg")
        let ffprobeBin = binDir.appendingPathComponent("ffprobe")
        let serverJs = appDir.appendingPathComponent("server.js")

        let fm = FileManager.default
        guard fm.isExecutableFile(atPath: nodeBin.path), fm.fileExists(atPath: serverJs.path) else {
            return false
        }

        fm.createFile(atPath: logFile.path, contents: Data())
        guard let logHandle = try? FileHandle(forWritingTo: logFile) else { return false }

        let proc = Process()
        proc.executableURL = nodeBin
        proc.arguments = [serverJs.path]
        proc.currentDirectoryURL = appDir

        var env = ProcessInfo.processInfo.environment
        let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
        env["PATH"] = "\(binDir.path):\(existingPath)"
        env["PORT"] = String(serverPort)
        env["EVA_BUNDLED_APP"] = "1"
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

        do {
            try proc.run()
            // Put node into its own process group so Quit kills node + any child ffmpeg cleanly
            let pid = proc.processIdentifier
            if setpgid(pid, pid) == 0 {
                nodePgid = pid
            } else {
                nodePgid = pid
            }
            nodeProcess = proc
            return true
        } catch {
            return false
        }
    }

    private func waitForServerAndOpen() {
        var ready = false
        for _ in 0..<80 {
            if isQuitting { return }
            if let proc = nodeProcess, !proc.isRunning { break }
            if checkHealth(baseUrl: serverURL, expectedToken: serverToken) {
                ready = true
                break
            }
            Thread.sleep(forTimeInterval: 0.25)
        }

        if ready {
            let payload: [String: Any] = ["port": serverPort, "token": serverToken]
            if let data = try? JSONSerialization.data(withJSONObject: payload) {
                try? data.write(to: instanceFile)
            }
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.openBrowser(self.serverURL)
            }
        } else if !isQuitting {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.showAlert(
                    title: "EVA Telemetry Studio",
                    message: "Server failed to start within 20 seconds.\nLog: \(self.logFile.path)"
                )
                NSApp.terminate(nil)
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
