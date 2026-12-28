import Cocoa
import Foundation
import Darwin
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private static let runtimeApiVersion = 1
    private static let restartExitCode: Int32 = 42
    private static let activateNotification = Notification.Name("com.byakko.eva.telemetry.studio.activateWindow")

    private var statusItem: NSStatusItem?
    private var mainWindow: NSWindow?
    private var webView: WKWebView?
    private var activeDownloads: [ObjectIdentifier: WKDownload] = [:]
    private var serverReady = false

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
    private var lockFile: URL!
    private var lockFd: Int32 = -1

    private var isPrimaryInstance = false
    private var ownsInstanceFile = false
    private var isQuitting = false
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
        lockFile = cacheDir.appendingPathComponent("instance.lock")

        try? fm.createDirectory(at: dataDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: cacheDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: exportsDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: updatesDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Atomic single-instance lock prevents duplicate servers and duplicate windows
        if !acquireInstanceLock() {
            // Bring the already-running native .app window to front (never spawns a duplicate tab!)
            if activateRunningAppInstance() {
                NSApp.terminate(nil)
                return
            }
            // Fallback: wait briefly for primary instance to publish instance.json if mid-boot
            for _ in 0..<24 {
                if activateRunningAppInstance() {
                    NSApp.terminate(nil)
                    return
                }
                if let existingUrl = findRunningInstance() {
                    openBrowser(existingUrl)
                    NSApp.terminate(nil)
                    return
                }
                Thread.sleep(forTimeInterval: 0.25)
            }
            NSApp.terminate(nil)
            return
        }

        // Even after acquiring lock, check if another bundled instance somehow survived without lock
        if let existingUrl = findRunningInstance() {
            releaseInstanceLock()
            if !activateRunningAppInstance() {
                openBrowser(existingUrl)
            }
            NSApp.terminate(nil)
            return
        }

        isPrimaryInstance = true
        setupStatusBar()
        setupMainMenu()
        setupMainWindow()

        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(onActivateWindowNotification),
            name: AppDelegate.activateNotification,
            object: nil
        )

        serverToken = makeRandomToken()
        serverPort = pickFreePort(start: 4000, end: 4020)

        lifecycleQueue.async { [weak self] in
            self?.bootServerLocked(openBrowserWhenReady: true, allowHotPatch: true)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if isPrimaryInstance {
            showMainWindow()
        }
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        DistributedNotificationCenter.default().removeObserver(self)
        shutdownServer()
    }

    private func activateRunningAppInstance() -> Bool {
        guard let bundleId = Bundle.main.bundleIdentifier, !bundleId.isEmpty else { return false }
        let myPid = ProcessInfo.processInfo.processIdentifier
        let others = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId)
            .filter { $0.processIdentifier != myPid && !$0.isTerminated }
        guard let target = others.first else { return false }
        DistributedNotificationCenter.default().post(name: AppDelegate.activateNotification, object: nil)
        target.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
        return true
    }

    @objc private func onActivateWindowNotification() {
        DispatchQueue.main.async { [weak self] in
            self?.showMainWindow()
        }
    }

    private func acquireInstanceLock() -> Bool {
        let fd = open(lockFile.path, O_CREAT | O_RDWR, 0o600)
        if fd < 0 { return false }
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            close(fd)
            return false
        }
        lockFd = fd
        return true
    }

    private func releaseInstanceLock() {
        if lockFd >= 0 {
            _ = flock(lockFd, LOCK_UN)
            close(lockFd)
            lockFd = -1
        }
    }

    private func makeNervMenuBarIcon() -> NSImage {
        // Retina-crisp 18x18pt vector template icon (Option 2: NERV half-leaf + clipped NE/RV).
        // `isTemplate = true` lets macOS auto-tint pure white on dark/colorful menu bars and black on light bars.
        let size = NSSize(width: 18, height: 18)
        let img = NSImage(size: size, flipped: true) { rect in
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            let leafPts: [(CGFloat, CGFloat)] = [
                (-14.5, -19.6), (-13.0, -21.3), (-12.4, -19.3), (-9.6, -15.6), (-7.6, -13.8),
                (-6.0, -13.7), (-5.0, -14.1), (-3.4, -15.9), (-2.4, -22.6), (-1.1, -24.6),
                (1.1, -25.5), (3.4, -25.6), (4.0, -26.4), (5.5, -25.9), (6.8, -26.6),
                (8.7, -26.1), (9.6, -26.7), (13.8, -25.8), (13.8, -24.1), (12.6, -22.5),
                (14.1, -21.6), (16.2, -21.6), (16.6, -20.8), (19.5, -20.1), (24.4, -14.1),
                (23.6, -12.8), (22.6, -12.6), (21.4, -11.2), (20.4, -11.1), (19.3, -10.2),
                (16.3, -10.2), (15.3, -9.6), (12.8, -10.7), (11.8, -10.0), (13.2, -9.4),
                (13.8, -8.5), (14.8, -8.5), (16.1, -7.5), (17.4, -7.3), (18.8, -5.4),
                (18.4, -4.2), (19.6, -2.2), (20.4, 1.9), (21.6, 3.6), (21.8, 18.4),
            ]
            let scale = (rect.height * 0.90) / 52.0
            let ox = rect.midX + 0.4 * scale
            let oy = rect.midY + 2.5 * scale

            // 1. Serrated NERV half-fig-leaf silhouette
            ctx.saveGState()
            ctx.setFillColor(NSColor.black.cgColor)
            ctx.beginPath()
            for (idx, pt) in leafPts.enumerated() {
                let x = ox + pt.0 * scale
                let y = oy + pt.1 * scale
                if idx == 0 { ctx.move(to: CGPoint(x: x, y: y)) }
                else { ctx.addLine(to: CGPoint(x: x, y: y)) }
            }
            ctx.closePath()
            ctx.fillPath()
            ctx.restoreGState()

            // 2. Bold serif NE / RV strictly clipped along the 45-deg leaf stem diagonal
            ctx.saveGState()
            ctx.beginPath()
            ctx.move(to: CGPoint(x: ox - 16.2 * scale, y: oy - 21.8 * scale))
            ctx.addLine(to: CGPoint(x: ox + 22.2 * scale, y: oy + 18.4 * scale))
            ctx.addLine(to: CGPoint(x: ox + 22.2 * scale, y: oy + 32.0 * scale))
            ctx.addLine(to: CGPoint(x: ox - 32.0 * scale, y: oy + 32.0 * scale))
            ctx.addLine(to: CGPoint(x: ox - 32.0 * scale, y: oy - 21.8 * scale))
            ctx.closePath()
            ctx.clip()

            let font = NSFont(name: "Georgia-Bold", size: 18.4 * scale)
                ?? NSFont.boldSystemFont(ofSize: 18.0 * scale)
            let attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: NSColor.black,
            ]
            let asc = font.ascender
            ("NE" as NSString).draw(at: NSPoint(x: ox - 24.6 * scale, y: oy + 4.6 * scale - asc), withAttributes: attrs)
            ("RV" as NSString).draw(at: NSPoint(x: ox - 8.0 * scale, y: oy + 19.3 * scale - asc), withAttributes: attrs)
            ctx.restoreGState()
            return true
        }
        img.isTemplate = true
        return img
    }

    private func setupStatusBar() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = item.button {
            btn.image = makeNervMenuBarIcon()
            btn.imagePosition = .imageOnly
            btn.toolTip = "EVA Telemetry Studio"
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "Show EVA Telemetry Studio", action: #selector(onOpenStudio), keyEquivalent: "o")
        menu.addItem(withTitle: "Open in Default Browser…", action: #selector(onOpenInBrowser), keyEquivalent: "")
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Open Exports Folder", action: #selector(onOpenExports), keyEquivalent: "e")
        menu.addItem(withTitle: "View Server Log", action: #selector(onOpenLog), keyEquivalent: "l")
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Quit EVA Telemetry Studio", action: #selector(onQuit), keyEquivalent: "q")
        item.menu = menu
        statusItem = item
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // 1. App Menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About EVA Telemetry Studio", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Show EVA Telemetry Studio", action: #selector(onOpenStudio), keyEquivalent: "o")
        let browserItem = NSMenuItem(title: "Open in Default Browser…", action: #selector(onOpenInBrowser), keyEquivalent: "O")
        browserItem.keyEquivalentModifierMask = [.command, .shift]
        appMenu.addItem(browserItem)
        appMenu.addItem(withTitle: "Open Exports Folder", action: #selector(onOpenExports), keyEquivalent: "e")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide EVA Telemetry Studio", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = NSMenuItem(title: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(hideOthers)
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit EVA Telemetry Studio", action: #selector(onQuit), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // 2. Edit Menu (required so Cmd+C / Cmd+V / Cmd+X / Cmd+A / Cmd+Z work inside WKWebView inputs)
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redoItem = NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redoItem)
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        // 3. View Menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload Studio", action: #selector(onReloadStudio), keyEquivalent: "r")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(onZoomReset), keyEquivalent: "0")
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(onZoomIn), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(onZoomOut), keyEquivalent: "-")
        viewMenu.addItem(NSMenuItem.separator())
        let fullScreenItem = NSMenuItem(title: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreenItem.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(fullScreenItem)
        viewMenuItem.submenu = viewMenu

        // 4. Window Menu
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowMenuItem.submenu = windowMenu

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = windowMenu
    }

    private func setupMainWindow() {
        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let initW = min(max(1280, visible.width * 0.90), visible.width)
        let initH = min(max(820, visible.height * 0.90), visible.height)
        let rect = NSRect(
            x: visible.midX - initW / 2.0,
            y: visible.midY - initH / 2.0,
            width: initW,
            height: initH
        )

        let bgColor = NSColor(srgbRed: 0.043, green: 0.059, blue: 0.098, alpha: 1.0)
        let win = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        win.title = "EVA Telemetry Studio"
        win.appearance = NSAppearance(named: .darkAqua)
        win.titlebarAppearsTransparent = true
        win.backgroundColor = bgColor
        win.minSize = NSSize(width: 1024, height: 660)
        win.collectionBehavior = [.fullScreenPrimary]
        win.isReleasedWhenClosed = false
        win.delegate = self
        win.setFrameAutosaveName("EVAStudioMainWindow")

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(macOS 12.3, *) {
            cfg.preferences.isElementFullscreenEnabled = true
        }

        let wv = WKWebView(frame: win.contentView?.bounds ?? rect, configuration: cfg)
        wv.autoresizingMask = [.width, .height]
        wv.uiDelegate = self
        wv.navigationDelegate = self
        wv.setValue(false, forKey: "drawsBackground")
        if #available(macOS 13.3, *) {
            wv.isInspectable = true
        }

        win.contentView?.wantsLayer = true
        win.contentView?.layer?.backgroundColor = bgColor.cgColor
        win.contentView?.addSubview(wv)

        mainWindow = win
        webView = wv

        showBootSplash(message: "INITIALIZING NERV TELEMETRY ENGINE...")
        showMainWindow()
    }

    private func showBootSplash(message: String) {
        let safeMsg = message
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let html = """
        <!doctype html>
        <html>
        <head>
        <meta charset="utf-8">
        <style>
          html, body {
            margin: 0; padding: 0; width: 100%; height: 100%;
            background: #0b0f19; color: #e2e8f0;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
            display: flex; align-items: center; justify-content: center;
            user-select: none; -webkit-user-select: none;
          }
          .box { text-align: center; letter-spacing: 0.14em; }
          .badge {
            display: inline-block; padding: 4px 10px; border: 1px solid #ff7a18;
            color: #ff9c3b; font-size: 11px; font-weight: 700; margin-bottom: 14px;
            border-radius: 3px;
          }
          .title { font-size: 20px; font-weight: 700; color: #f8fafc; margin-bottom: 10px; }
          .sub { font-size: 12px; color: #94a3b8; letter-spacing: 0.18em; }
          .bar {
            width: 220px; height: 2px; background: rgba(255,255,255,0.1);
            margin: 18px auto 0; overflow: hidden; border-radius: 2px;
          }
          .bar::after {
            content: ""; display: block; width: 42%; height: 100%;
            background: #ff7a18; animation: slide 1.1s ease-in-out infinite;
          }
          @keyframes slide {
            0% { transform: translateX(-100%); }
            100% { transform: translateX(260%); }
          }
        </style>
        </head>
        <body>
          <div class="box">
            <div class="badge">NERV // MAGI SYSTEM</div>
            <div class="title">EVA TELEMETRY STUDIO</div>
            <div class="sub">\(safeMsg)</div>
            <div class="bar"></div>
          </div>
        </body>
        </html>
        """
        webView?.loadHTMLString(html, baseURL: nil)
    }

    private func showMainWindow() {
        guard let win = mainWindow else { return }
        if win.isMiniaturized {
            win.deminiaturize(nil)
        }
        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func loadStudioURL(_ urlStr: String, focusWindow: Bool, ignoreCache: Bool = false) {
        serverReady = true
        if let url = URL(string: urlStr) {
            let req = ignoreCache
                ? URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
                : URLRequest(url: url)
            webView?.load(req)
        }
        if focusWindow {
            showMainWindow()
        }
    }

    // Keep background renders running when user clicks the red close button; Dock / Menu Bar brings it back
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if !isQuitting {
            sender.orderOut(nil)
            return false
        }
        return true
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() {
            if scheme == "http" || scheme == "https" {
                let host = (url.host ?? "").lowercased()
                if host != "127.0.0.1" && host != "localhost" {
                    NSWorkspace.shared.open(url)
                    decisionHandler(.cancel)
                    return
                }
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
        activeDownloads[ObjectIdentifier(download)] = download
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
        activeDownloads[ObjectIdentifier(download)] = download
    }

    // MARK: - WKDownloadDelegate

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            let panel = NSSavePanel()
            panel.nameFieldStringValue = suggestedFilename.isEmpty ? "download" : suggestedFilename
            panel.canCreateDirectories = true
            if let downloadsDir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first {
                panel.directoryURL = downloadsDir
            }
            if let win = self?.mainWindow, win.isVisible {
                panel.beginSheetModal(for: win) { resp in
                    completionHandler(resp == .OK ? panel.url : nil)
                }
            } else {
                let resp = panel.runModal()
                completionHandler(resp == .OK ? panel.url : nil)
            }
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        activeDownloads.removeValue(forKey: ObjectIdentifier(download))
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        activeDownloads.removeValue(forKey: ObjectIdentifier(download))
        appendLauncherLog("[Launcher] Download failed: \(error.localizedDescription)")
    }

    // MARK: - WKUIDelegate

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        if let win = mainWindow, win.isVisible {
            panel.beginSheetModal(for: win) { resp in
                completionHandler(resp == .OK ? panel.urls : nil)
            }
        } else {
            let resp = panel.runModal()
            completionHandler(resp == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "EVA Telemetry Studio"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        if let win = mainWindow, win.isVisible {
            alert.beginSheetModal(for: win) { _ in completionHandler() }
        } else {
            alert.runModal()
            completionHandler()
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "EVA Telemetry Studio"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        if let win = mainWindow, win.isVisible {
            alert.beginSheetModal(for: win) { resp in completionHandler(resp == .alertFirstButtonReturn) }
        } else {
            let resp = alert.runModal()
            completionHandler(resp == .alertFirstButtonReturn)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = "EVA Telemetry Studio"
        alert.informativeText = prompt
        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        if let win = mainWindow, win.isVisible {
            alert.beginSheetModal(for: win) { resp in
                completionHandler(resp == .alertFirstButtonReturn ? input.stringValue : nil)
            }
        } else {
            let resp = alert.runModal()
            completionHandler(resp == .alertFirstButtonReturn ? input.stringValue : nil)
        }
    }

    @objc private func onOpenStudio() {
        showMainWindow()
        if serverReady, webView?.url == nil {
            loadStudioURL(serverURL, focusWindow: true)
        }
    }

    @objc private func onOpenInBrowser() {
        openBrowser(serverURL)
    }

    @objc private func onReloadStudio() {
        if serverReady {
            if webView?.url != nil {
                webView?.reload()
            } else {
                loadStudioURL(serverURL, focusWindow: false)
            }
        }
    }

    @objc private func onZoomIn() {
        guard let wv = webView else { return }
        wv.pageZoom = min(2.0, wv.pageZoom + 0.1)
    }

    @objc private func onZoomOut() {
        guard let wv = webView else { return }
        wv.pageZoom = max(0.6, wv.pageZoom - 0.1)
    }

    @objc private func onZoomReset() {
        webView?.pageZoom = 1.0
    }

    @objc private func onOpenExports() {
        var targetDir = exportsDir!
        let stateFile = dataDir.appendingPathComponent(".studio-state.json")
        if let data = try? Data(contentsOf: stateFile),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let rawCustom = json["customExportsDir"] as? String {
            let custom = rawCustom.trimmingCharacters(in: .whitespacesAndNewlines)
            if !custom.isEmpty {
                var isDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: custom, isDirectory: &isDir), isDir.boolValue {
                    targetDir = URL(fileURLWithPath: custom, isDirectory: true)
                }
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
        // Fallback: ask kernel for a free ephemeral port via bind(0) + getsockname
        let sock = socket(AF_INET, SOCK_STREAM, 0)
        if sock < 0 { return 4000 }
        defer { close(sock) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        if bindRes != 0 { return 4000 }
        var boundAddr = sockaddr_in()
        var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameRes = withUnsafeMutablePointer(to: &boundAddr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(sock, $0, &addrLen)
            }
        }
        if nameRes == 0 {
            let chosen = Int(UInt16(bigEndian: boundAddr.sin_port))
            if chosen > 0 { return chosen }
        }
        return 4000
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

    private struct SemverParts {
        let major: Int
        let minor: Int
        let patch: Int
        let pre: String
    }

    private func parseSemver(_ ver: String) -> SemverParts? {
        var s = ver.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("v") || s.hasPrefix("V") {
            s.removeFirst()
        }
        let split = s.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        let coreParts = split[0].split(separator: ".")
        guard coreParts.count >= 2,
              let maj = Int(coreParts[0]), maj >= 0,
              let min = Int(coreParts[1]), min >= 0 else {
            return nil
        }
        let pat = coreParts.count > 2 ? (Int(coreParts[2]) ?? -1) : 0
        guard pat >= 0 else { return nil }
        let pre = split.count > 1 ? String(split[1]) : ""
        return SemverParts(major: maj, minor: min, patch: pat, pre: pre)
    }

    private func compareSemver(_ a: String, _ b: String) -> Int {
        guard let pa = parseSemver(a), let pb = parseSemver(b) else { return 0 }
        if pa.major != pb.major { return pa.major > pb.major ? 1 : -1 }
        if pa.minor != pb.minor { return pa.minor > pb.minor ? 1 : -1 }
        if pa.patch != pb.patch { return pa.patch > pb.patch ? 1 : -1 }
        if pa.pre.isEmpty && !pb.pre.isEmpty { return 1 }
        if !pa.pre.isEmpty && pb.pre.isEmpty { return -1 }
        if pa.pre != pb.pre { return pa.pre > pb.pre ? 1 : -1 }
        return 0
    }

    private func readBundledVersion(appDir: URL) -> String {
        let pkgUrl = appDir.appendingPathComponent("package.json")
        if let data = try? Data(contentsOf: pkgUrl),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let ver = json["version"] as? String, !ver.isEmpty {
            return ver
        }
        return (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.3.2"
    }

    private func hasFreshPendingHotPatch() -> Bool {
        guard let data = try? Data(contentsOf: activeUpdateFile),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (json["pendingVerify"] as? Bool) == true else {
            return false
        }
        let attempts = (json["attempts"] as? NSNumber)?.intValue ?? 0
        return attempts == 0
    }

    private func recordRollback(failedVersion: String, reason: String) {
        try? FileManager.default.removeItem(at: activeUpdateFile)
        let payload: [String: Any] = [
            "failedVersion": failedVersion,
            "reason": reason,
            "rolledBackAt": ISO8601DateFormatter().string(from: Date()),
        ]
        if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted]) {
            try? data.write(to: rollbackFile, options: [.atomic])
        }
        appendLauncherLog("[Launcher] Rolled back hot-patch v\(failedVersion): \(reason)")
    }

    private func appendLauncherLog(_ message: String) {
        let line = message + "\n"
        guard let data = line.data(using: .utf8) else { return }
        let fd = open(logFile.path, O_WRONLY | O_CREAT | O_APPEND, 0o644)
        if fd < 0 { return }
        defer { close(fd) }
        data.withUnsafeBytes { rawBuf in
            if let base = rawBuf.baseAddress {
                _ = write(fd, base, rawBuf.count)
            }
        }
    }

    private func repairHotPatchLink(linkUrl: URL, targetUrl: URL) {
        let fm = FileManager.default
        guard fm.fileExists(atPath: targetUrl.path) else { return }
        if let attrs = try? fm.attributesOfItem(atPath: linkUrl.path),
           (attrs[.type] as? FileAttributeType) == .typeSymbolicLink {
            let dest = (try? fm.destinationOfSymbolicLink(atPath: linkUrl.path)) ?? ""
            if dest != targetUrl.path {
                try? fm.removeItem(at: linkUrl)
                try? fm.createSymbolicLink(at: linkUrl, withDestinationURL: targetUrl)
            }
        } else if !fm.fileExists(atPath: linkUrl.path) {
            try? fm.createSymbolicLink(at: linkUrl, withDestinationURL: targetUrl)
        }
    }

    private func resolveAppDirectory(bundledAppDir: URL, bundledVersion: String, allowHotPatch: Bool) -> (dir: URL, isHot: Bool, hotVersion: String?) {
        guard allowHotPatch,
              let data = try? Data(contentsOf: activeUpdateFile),
              var json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let version = json["version"] as? String, !version.isEmpty,
              let dirPath = json["dir"] as? String, !dirPath.isEmpty else {
            return (bundledAppDir, false, nil)
        }

        // Fail closed if runtimeApi is missing or incompatible
        guard let runtimeApiNum = json["runtimeApi"] as? NSNumber else {
            appendLauncherLog("[Launcher] Ignoring hot-patch v\(version): missing/invalid runtimeApi")
            return (bundledAppDir, false, nil)
        }
        let runtimeApi = runtimeApiNum.intValue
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

        // If the user moved the .app (e.g. Downloads -> /Applications), repair symlinks cleanly
        repairHotPatchLink(
            linkUrl: hotDir.appendingPathComponent("node_modules"),
            targetUrl: bundledAppDir.appendingPathComponent("node_modules")
        )
        repairHotPatchLink(
            linkUrl: hotDir.appendingPathComponent("demo"),
            targetUrl: bundledAppDir.appendingPathComponent("demo")
        )

        let pendingVerify = (json["pendingVerify"] as? Bool) ?? false
        let attempts: Int
        if let attNum = json["attempts"] as? NSNumber {
            attempts = attNum.intValue
        } else if pendingVerify {
            // Fail closed if attempts is corrupt while pendingVerify is true
            attempts = 1
        } else {
            attempts = 0
        }

        if pendingVerify && attempts >= 1 {
            recordRollback(failedVersion: version, reason: "Previous boot failed before health confirmation")
            return (bundledAppDir, false, nil)
        }

        if pendingVerify {
            json["attempts"] = attempts + 1
            if let updated = try? JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted]) {
                try? updated.write(to: activeUpdateFile, options: [.atomic])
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
            guard let http = resp as? HTTPURLResponse, http.statusCode == 200,
                  let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  (json["ok"] as? Bool) == true,
                  (json["app"] as? String) == "eva-telemetry-studio" else { return }
            if let tok = expectedToken, !tok.isEmpty {
                guard (json["token"] as? String) == tok else { return }
            }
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
              let port = (json["port"] as? NSNumber)?.intValue, port > 0 else {
            return nil
        }
        let url = "http://127.0.0.1:\(port)"
        let tok = json["token"] as? String
        return checkHealth(baseUrl: url, expectedToken: tok) ? url : nil
    }

    private func killActiveNodeProcessLocked() {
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

    // Must be called on `lifecycleQueue`
    private func bootServerLocked(openBrowserWhenReady: Bool, allowHotPatch: Bool) {
        guard !isQuitting else { return }
        guard let resUrl = Bundle.main.resourceURL else { return }

        let binDir = resUrl.appendingPathComponent("bin", isDirectory: true)
        let bundledAppDir = resUrl.appendingPathComponent("app", isDirectory: true)
        let bundledVersion = readBundledVersion(appDir: bundledAppDir)
        let resolved = resolveAppDirectory(bundledAppDir: bundledAppDir, bundledVersion: bundledVersion, allowHotPatch: allowHotPatch)

        let nodeBin = binDir.appendingPathComponent("node")
        let ffmpegBin = binDir.appendingPathComponent("ffmpeg")
        let ffprobeBin = binDir.appendingPathComponent("ffprobe")
        let serverJs = resolved.dir.appendingPathComponent("server.js")

        let fm = FileManager.default
        guard fm.isExecutableFile(atPath: nodeBin.path), fm.fileExists(atPath: serverJs.path) else {
            if resolved.isHot {
                recordRollback(failedVersion: resolved.hotVersion ?? "unknown", reason: "Hot-patch server.js missing")
                bootServerLocked(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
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

        let logFd = open(logFile.path, O_WRONLY | O_CREAT | O_APPEND, 0o644)
        guard logFd >= 0 else {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.showAlert(
                    title: "EVA Telemetry Studio",
                    message: "Cannot open server log file:\n\(self.logFile.path)"
                )
                NSApp.terminate(nil)
            }
            return
        }
        let logHandle = FileHandle(fileDescriptor: logFd, closeOnDealloc: true)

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
                guard myGen == self.launchGeneration else { return }
                self.nodeProcess = nil
                self.nodePgid = 0
                guard !self.isQuitting else { return }
                let status = exitedProc.terminationStatus
                if status == AppDelegate.restartExitCode || (status == 0 && self.hasFreshPendingHotPatch()) {
                    let reason = status == AppDelegate.restartExitCode ? "exit code 42" : "pending hot-patch staged"
                    self.appendLauncherLog("[Launcher] In-place restart requested (\(reason)). Relaunching...")
                    self.lifecycleQueue.asyncAfter(deadline: .now() + 0.25) {
                        guard !self.isQuitting, myGen == self.launchGeneration else { return }
                        self.bootServerLocked(openBrowserWhenReady: false, allowHotPatch: true)
                    }
                } else {
                    self.appendLauncherLog("[Launcher] Server process exited with status \(status)")
                }
            }
        }

        do {
            try proc.run()
            // Close parent copy of log FD immediately (child has its own dup'd stdout/stderr FDs)
            try? logHandle.close()
            nodePgid = proc.processIdentifier
            nodeProcess = proc
        } catch {
            try? logHandle.close()
            if resolved.isHot {
                recordRollback(failedVersion: resolved.hotVersion ?? "unknown", reason: "Failed to spawn hot-patch node process")
                bootServerLocked(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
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

        let maxChecks = resolved.isHot ? 52 : 80
        let expectedUrl = serverURL
        let expectedTok = serverToken
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            var ready = false
            for _ in 0..<maxChecks {
                let stop = self.lifecycleQueue.sync { self.isQuitting || myGen != self.launchGeneration }
                if stop { return }
                if !proc.isRunning { break }
                if self.checkHealth(baseUrl: expectedUrl, expectedToken: expectedTok) {
                    ready = true
                    break
                }
                Thread.sleep(forTimeInterval: 0.25)
            }

            if ready {
                let payload: [String: Any] = ["port": self.serverPort, "token": expectedTok]
                if let data = try? JSONSerialization.data(withJSONObject: payload) {
                    try? data.write(to: self.instanceFile, options: [.atomic])
                }
                self.lifecycleQueue.async {
                    self.ownsInstanceFile = true
                }
                if openBrowserWhenReady {
                    DispatchQueue.main.async {
                        self.loadStudioURL(expectedUrl, focusWindow: true)
                    }
                } else {
                    // Hot-update in-place restart completed: reload native WebView bypassing cache
                    DispatchQueue.main.async {
                        self.loadStudioURL(expectedUrl, focusWindow: false, ignoreCache: true)
                    }
                }
            } else {
                self.lifecycleQueue.async {
                    guard !self.isQuitting, myGen == self.launchGeneration else { return }
                    // Do not treat an intentional exit-42 restart as a boot failure
                    if !proc.isRunning && proc.terminationStatus == AppDelegate.restartExitCode { return }
                    if resolved.isHot {
                        self.killActiveNodeProcessLocked()
                        self.recordRollback(
                            failedVersion: resolved.hotVersion ?? "unknown",
                            reason: "Hot-patched server failed health check within timeout"
                        )
                        self.lifecycleQueue.asyncAfter(deadline: .now() + 0.25) {
                            guard !self.isQuitting, myGen == self.launchGeneration else { return }
                            self.bootServerLocked(openBrowserWhenReady: openBrowserWhenReady, allowHotPatch: false)
                        }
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
        // Secondary instances must NEVER delete primary instance.json or call /api/shutdown!
        guard isPrimaryInstance else { return }

        var procToStop: Process? = nil
        var pgidToKill: pid_t = 0
        var shouldDeleteInstanceFile = false
        var urlToShut = ""
        var tokenToShut = ""

        lifecycleQueue.sync {
            if isQuitting { return }
            isQuitting = true
            launchGeneration += 1
            procToStop = nodeProcess
            pgidToKill = nodePgid
            nodeProcess = nil
            nodePgid = 0
            shouldDeleteInstanceFile = ownsInstanceFile
            ownsInstanceFile = false
            urlToShut = serverURL
            tokenToShut = serverToken
        }

        if shouldDeleteInstanceFile {
            try? FileManager.default.removeItem(at: instanceFile)
        }

        // 1. Polite HTTP shutdown request
        if !tokenToShut.isEmpty, let url = URL(string: "\(urlToShut)/api/shutdown") {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue(tokenToShut, forHTTPHeaderField: "x-eva-token")
            let sem = DispatchSemaphore(value: 0)
            let session = makeDirectSession()
            session.dataTask(with: req) { _, _, _ in sem.signal() }.resume()
            _ = sem.wait(timeout: .now() + 0.8)
            session.invalidateAndCancel()
        }

        // 2. SIGTERM & wait up to 3.0s for FFmpeg teardown
        if let proc = procToStop, proc.isRunning {
            proc.terminate()
            let deadline = Date().addingTimeInterval(3.0)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.1)
            }
        }

        // 3. Process-group SIGKILL safety net (only if PID/PGID was actually active)
        if pgidToKill > 0 {
            _ = kill(-pgidToKill, SIGKILL)
        }

        releaseInstanceLock()
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
