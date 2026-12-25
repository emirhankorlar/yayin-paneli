import AppKit
import WebKit

// Uygulama paketi proje klasörünün içinde durur (build.sh), yollar oradan bulunur.
let dir = Bundle.main.bundleURL.deletingLastPathComponent().path
let env = ProcessInfo.processInfo.environment
let node = ["/opt/homebrew/bin/node", "/usr/local/bin/node", NSHomeDirectory() + "/.local/bin/node"]
    .first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/usr/local/bin/node"
let obs = "/Applications/OBS.app"
let config = (try? Data(contentsOf: URL(fileURLWithPath: dir + "/config.json")))
    .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
let port = config["port"] as? Int ?? 4747
// Yayınlanan ekranın adı; panel o ekrana açılmaz.
let liveScreen = (config["liveScreenName"] as? String ?? "").uppercased()

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var web: WKWebView!
    let server = Process()
    let url = URL(string: "http://127.0.0.1:\(port)/")!

    func applicationDidFinishLaunching(_ n: Notification) {
        server.executableURL = URL(fileURLWithPath: node)
        server.arguments = [dir + "/server.mjs"]
        let log = dir + "/server.log"
        FileManager.default.createFile(atPath: log, contents: nil)
        server.standardOutput = FileHandle(forWritingAtPath: log)
        server.standardError = server.standardOutput
        try? server.run()

        // Panel yayında görünmeyen ekrana açılır.
        let screen = NSScreen.screens.first { liveScreen.isEmpty || !$0.localizedName.uppercased().contains(liveScreen) } ?? NSScreen.main!
        let f = screen.visibleFrame
        window = NSWindow(contentRect: NSRect(x: f.minX, y: f.minY, width: min(460, f.width), height: f.height),
                          styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Yayın Paneli"
        web = WKWebView(frame: .zero)
        web.navigationDelegate = self
        window.contentView = web
        window.setFrame(NSRect(x: f.minX, y: f.minY, width: min(460, f.width), height: f.height), display: true)
        window.makeKeyAndOrderFront(nil)

        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            self.web.load(URLRequest(url: self.url))
            let c = NSWorkspace.OpenConfiguration()
            c.arguments = ["--profile", "Yayın", "--collection", "Yayın"]
            NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: obs), configuration: c)
        }
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { w.load(URLRequest(url: self.url)) }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { if server.isRunning { server.terminate() } }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let menu = NSMenu(), item = NSMenuItem(), sub = NSMenu()
menu.addItem(item); item.submenu = sub
sub.addItem(withTitle: "Çıkış", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
let edit = NSMenuItem(), em = NSMenu(title: "Düzen"); menu.addItem(edit); edit.submenu = em
em.addItem(withTitle: "Kes", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
em.addItem(withTitle: "Kopyala", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
em.addItem(withTitle: "Yapıştır", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
em.addItem(withTitle: "Tümünü Seç", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
app.mainMenu = menu
let delegate = App()
app.delegate = delegate
app.run()
