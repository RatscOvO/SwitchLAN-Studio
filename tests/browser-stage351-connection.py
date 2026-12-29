"""Stage 3.5.1: desktop cannot silently fall back to mock inventory. No Windows writes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
base=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    pg=b.new_page()
    errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    html=(base/'index.html').read_text()
    for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
        html=html.replace(f'<script src="{f}"></script>','')
    pg.set_content(html)
    pg.add_style_tag(content=(base/'assets/style.css').read_text())
    pg.evaluate('''window.sent=[];window.chrome={webview:{postMessage:m=>sent.push(m),addEventListener:(t,cb)=>{if(t==='message')window.cb=cb;}}};''')
    for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
        pg.add_script_tag(content=(base/f).read_text())
    assert pg.evaluate('sent.at(-1).type')=='admin-refresh'
    assert '正在加载 Windows 状态' in pg.locator('main').inner_text()
    assert 'demo_reader' not in pg.locator('main').inner_text()
    pg.evaluate('cb({data:{type:"desktop-error",message:"Windows PowerShell 读取失败（模拟测试错误）"}})')
    assert 'Windows 本机连接失败' in pg.locator('main').inner_text()
    assert 'Windows PowerShell 读取失败' in pg.locator('main').inner_text()
    assert pg.locator('main [data-action="new-user"]').count()==0
    pg.locator('[data-action="admin-refresh"]').first.click()
    assert pg.evaluate('sent.at(-1).type')=='admin-refresh'
    assert '正在加载 Windows 状态' in pg.locator('main').inner_text()
    assert not errs,errs
    b.close()
print('Stage 3.5.1 desktop startup/error/retry: passed; no mock inventory or JS exceptions.')
