"""Visual / interaction smoke test. Requires Python Playwright + an accessible Chromium binary."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os, shutil, tempfile

base=Path(__file__).resolve().parents[1]
html=(base/'index.html').read_text(encoding='utf-8')
html=html.replace('<link rel="stylesheet" href="assets/style.css" />','')
for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
    html=html.replace(f'<script src="{f}"></script>','')

with sync_playwright() as p:
    candidates=[os.environ.get('CHROME_PATH'),shutil.which('chromium'),shutil.which('chrome'),shutil.which('msedge'),shutil.which('chrome.exe'),shutil.which('msedge.exe')]
    if os.name=='nt':
        for root in [os.environ.get('PROGRAMFILES'),os.environ.get('PROGRAMFILES(X86)'),os.environ.get('LOCALAPPDATA')]:
            if root:
                candidates += [str(Path(root)/'Google/Chrome/Application/chrome.exe'),str(Path(root)/'Microsoft/Edge/Application/msedge.exe')]
    executable=next((x for x in candidates if x and Path(x).is_file()),None)
    browser=p.chromium.launch(**({'executable_path':executable} if executable else {}),headless=True,args=['--no-sandbox'] if os.name!='nt' else [])
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(5000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(html)
    page.add_style_tag(content=(base/'assets/style.css').read_text(encoding='utf-8'))
    for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
        page.add_script_tag(content=(base/f).read_text(encoding='utf-8'))
    assert page.locator('.nav-link').count()==4
    for section in ['shares','users','admin','permissions','peers','security','sessions','knowledge','dashboard']:
        page.locator(f'[data-page="{section}"]').click()
        assert page.locator('main h1').count()>=1,section
    # create account -> preview -> commit
    page.locator('[data-page="users"]').click()
    page.locator('[data-action="new-user"]').click()
    page.locator('dialog input[name="name"]').fill('newfriend')
    page.locator('dialog input[name="password"]').fill('abcd1234abcd5678')
    page.locator('dialog button[type="submit"]').click()
    assert page.get_by_text('不会保存你刚输入的密码').count()
    page.locator('[data-action="apply-preview"]').click()
    assert page.get_by_text('newfriend').count()>0
    # new peer
    page.locator('[data-page="peers"]').click()
    page.locator('[data-action="new-peer"]').click()
    page.locator('dialog input[name="name"]').fill('同学 C')
    page.locator('dialog input[name="ip"]').fill('192.0.2.23')
    page.locator('dialog button[type="submit"]').click()
    page.locator('[data-action="apply-preview"]').click()
    assert page.get_by_text('192.0.2.23').count()>0
    # create share
    page.locator('[data-page="shares"]').click()
    page.locator('[data-action="new-share"]').click()
    page.locator('dialog input[name="name"]').fill('Courses')
    page.locator('dialog input[name="path"]').fill('E:\\LANShare\\Courses')
    page.locator('dialog button[type="submit"]').click()
    page.locator('[data-action="apply-preview"]').click()
    assert page.get_by_text('Courses').count()>0
    # matrix permission change
    page.locator('[data-page="permissions"]').click()
    page.locator('[data-action="permission-sh1-DEMO-S-1001"]').click()
    page.locator('dialog select[name="smb"]').select_option('read')
    page.locator('dialog select[name="ntfs"]').select_option('change')
    page.locator('dialog button[type="submit"]').click()
    assert '只读（理论交集' in page.locator('dialog').inner_text()
    page.locator('[data-action="apply-preview"]').click()
    # toggle rule state
    page.locator('[data-page="dashboard"]').click()
    page.locator('[data-action="toggle-rule"]').click()
    page.locator('[data-action="apply-preview"]').click()
    assert '演示：托管规则已开启' in page.locator('main').inner_text()
    # inspect and delete only a managed demo share
    page.locator('[data-page="shares"]').click()
    page.locator('[data-action="inspect-share-sh1"]').click()
    assert page.locator('[data-action="delete-share-sh1"]').count()==1
    page.locator('[data-action="delete-share-sh1"]').click()
    page.locator('[data-action="apply-preview"]').click()
    assert page.locator('[data-action="inspect-share-sh1"]').count()==0
    page.locator('[data-page="dashboard"]').click()
    # mobile viewport
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_timeout(400)
    page.screenshot(path=str(Path(tempfile.gettempdir())/'switchlan-smoke-mobile.png'),full_page=True)
    width=page.evaluate('document.documentElement.scrollWidth')
    assert width<=390,f'horizontal scroll: {width}'
    page.locator('[data-action="toggle-sidebar"]').click()
    assert 'open' in page.locator('.sidebar').get_attribute('class')
    # snapshot import directly via file chooser
    page.locator('[data-action="import-snapshot"]').click()
    page.locator('#snapshotFile').set_input_files(str(base/'docs/sample-snapshot.json'))
    page.wait_for_function("document.querySelector('main')?.innerText.includes('导入的只读快照')")
    assert '导入的只读快照' in page.locator('main').inner_text()
    assert page.locator('[data-action="new-user"]').count()==0 or page.locator('[data-action="new-user"]').is_disabled()
    page.set_viewport_size({"width":1440,"height":900})
    # Regression: incomplete snapshot must never blend with demo addresses/sessions.
    missing={'schemaVersion':1,'kind':'switchlan-readonly-snapshot','computerName':'','interfaces':[], 'shares':[{'name':'EmptyShare','path':'E:\\Demo'}], 'users':[]}
    page.locator('#snapshotFile').set_input_files({'name':'missing.json','mimeType':'application/json','buffer':__import__('json').dumps(missing).encode('utf-8')})
    page.wait_for_function("document.querySelector('main')?.innerText.includes('未获取网卡')")
    assert '192.0.2.21' not in page.locator('main').inner_text()
    page.locator('[data-page="sessions"]').click()
    assert '会话数据未获取' in page.locator('main').inner_text()
    # Regression: malformed fields are rejected without destroying the previous page.
    bad=dict(missing, shares=[None])
    page.locator('#snapshotFile').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':__import__('json').dumps(bad).encode('utf-8')})
    assert '会话数据未获取' in page.locator('main').inner_text()
    # Regression: never execute scripts embedded in imported share names.
    malicious=dict(missing,shares=[{'name':'evil" onclick="document.body.dataset.xss=1','path':'E:\\Demo','permissions':[]}])
    page.locator('#snapshotFile').set_input_files({'name':'attack.json','mimeType':'application/json','buffer':__import__('json').dumps(malicious).encode('utf-8')})
    page.locator('[data-page="shares"]').click()
    # Stage 3.2: ordinary Windows shares appear by default, escaped as text.
    assert 'evil' in page.locator('main').inner_text()
    page.locator('#shareScope').select_option('all')
    assert page.locator(".wb-inspector h2").count()==1
    assert page.evaluate("document.body.dataset.xss || ''")==''
    assert not errors,errors
    print('Browser smoke tests passed: 9 pages, account, share, permission, peer, security, mobile, snapshot. 0 JS errors.')
    browser.close()
