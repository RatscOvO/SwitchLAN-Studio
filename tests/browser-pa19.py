"""Local browser smoke test. All Windows bridge responses are synthetic."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT))) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=shutil.which("chromium"), headless=True, args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1600, "height": 1050})
            page.add_init_script("""localStorage.removeItem('switchlan-pa-v1');
                window.sent=[]; window.chrome={webview:{
                  postMessage:m=>sent.push(m),
                  addEventListener:(type,callback)=>{if(type==='message')window.emit=m=>callback({data:m})}
                }};""")
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("emit", {"type": "admin-result", "ok": True, "operation": "admin-refresh", "snapshot": {
                "kind": "switchlan-readonly-snapshot", "schemaVersion": 1, "users": [], "shares": [],
                "interfaces": [{"name": "MOCK Ethernet", "speed": "1 Gbps", "status": "Up",
                                "ipv4": [{"ip": "192.168.10.21", "prefix": 24}]}]
            }})
            assert "Windows 已就绪" in page.locator(".pa-face").inner_text()
            page.locator("[data-page=settings]").click()
            page.locator("[data-pa-load-all]").click()
            page.wait_for_function("document.querySelectorAll('[data-pa-load][data-state=已就绪]').length===19")
            for pack in ["hsr", "minimal"]:
                page.locator("[data-pa-setting=pack]").select_option(pack)
                page.wait_for_function("document.querySelectorAll('[data-pa-load][data-state=已就绪]').length===19")
            assert page.locator(".pa-slot").count() == 18
            page.locator("[data-pa-host-mini]").click()
            assert page.evaluate("sent.at(-1).type") == "pa-mini-enter"
            page.evaluate("emit({type:'pa-mini-state',active:true})")
            page.locator(".pa-face").click()
            assert page.evaluate("sent.at(-1).type") == "pa-mini-exit"
            page.evaluate("emit({type:'pa-mini-state',active:false})")
            page.set_viewport_size({"width": 420, "height": 850})
            assert page.evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+2")
            browser.close()
    finally:
        server.shutdown()
print("PASS: local audio assets, pack switching, 18 slots, mini-window bridge, narrow layout")
