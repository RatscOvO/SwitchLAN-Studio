"""Offline UI contract, mocked bridge only. No Windows writes. Screenshots are labelled MOCK."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
BASE=Path(__file__).resolve().parents[1]
SNAP={
 'schemaVersion':1,'kind':'switchlan-readonly-snapshot','capturedAt':'2026-10-28 19:00:00 (MOCK)','computerName':'DESKTOP-TEST',
 'activeUserSid':'S-1-5-21-111-222-333-1001','interfaces':[],'firewallProfiles':[],'sessions':[], 'warnings':[],
 'users':[{'name':'Administrator','sid':'S-1-5-21-111-222-333-500','enabled':False,'groups':['Administrators'],'isAdministrator':True},
          {'name':'Sky_Horse','sid':'S-1-5-21-111-222-333-1001','fullName':'主要登录账户','enabled':True,'groups':['Users','Administrators'],'isAdministrator':True},
          {'name':'lan_guest01','sid':'S-1-5-21-111-222-333-1010','enabled':True,'groups':['Users'],'isAdministrator':False},
          {'name':'project_reader','sid':'S-1-5-21-111-222-333-1011','enabled':False,'groups':['Users'],'isAdministrator':False}],
 'shares':[{'name':'ADMIN$','path':'C:\\Windows','special':True,'permissions':[]},
           {'name':'Study','path':'D:\\SwitchLAN\\Study','special':False,'description':'课程资料','permissionsReadable':True,
            'permissions':[{'account':r'DESKTOP-TEST\lan_guest01','accessRight':'Read','accessControlType':'Allow'}],
            'ntfsReadable':True,'ntfs':{'owner':r'DESKTOP-TEST\Sky_Horse','access':[{'identity':r'DESKTOP-TEST\Sky_Horse','rights':'FullControl','type':'Allow','inherited':False}]}},
           {'name':'Projects','path':'D:\\SwitchLAN\\Projects','special':False,'description':'项目协作','permissionsReadable':True,
            'permissions':[{'account':r'DESKTOP-TEST\project_reader','accessRight':'Change','accessControlType':'Allow'}],
            'ntfsReadable':True,'ntfs':{'owner':r'DESKTOP-TEST\Sky_Horse','access':[]}}],
 'summary':{'shareCount':3,'userCount':4}}
FILES=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':930},device_scale_factor=1)
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 html=(BASE/'index.html').read_text('utf-8')
 for file in FILES:html=html.replace(f'<script src="{file}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 page.evaluate('''window.__msgs=[];window.chrome={webview:{postMessage:x=>window.__msgs.push(x),addEventListener:(kind,fn)=>{if(kind==='message')window.__bridge=fn}}};''')
 for file in FILES:page.add_script_tag(content=(BASE/file).read_text('utf-8'))
 assert page.locator('.nav-link').count()==4
 assert page.get_by_text('尚未连接 Windows').count()==0
 assert page.locator('.wb-entry').count()==0, 'No fake records before snapshot'
 assert page.locator('.core-action-card').count()==0
 assert page.evaluate('window.__msgs.some(m=>m.type==="admin-refresh")')
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]}}})',SNAP)
 assert page.locator('.wb-entry').count()==2, page.locator('.wb-list').inner_text()
 assert page.locator('.core-action-card').count()==3
 assert page.locator('.game-inspector').count()==1
 assert 'Study' in page.locator('.game-inspector').inner_text()
 assert r'\\DESKTOP-TEST\Study' in page.locator('.game-inspector').inner_text()
 assert 'Sky_Horse' in page.locator('.game-inspector').inner_text()
 page.screenshot(path=str(BASE/'docs/preview-core-liquid-desktop-MOCK.png'),full_page=True)
 page.locator('[data-action="admin-edit-share-access"]').first.click()
 assert page.locator('dialog').is_visible()
 assert 'SMB' in page.locator('dialog').inner_text()
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('.core-action-card[data-action="go-users"]').click()
 assert page.locator('.wb-entry').count()==3
 assert page.locator('[data-action="admin-new-user"]').count()>=1
 page.locator('.wb-entry').filter(has_text='lan_guest01').click()
 assert 'lan_guest01' in page.locator('.game-inspector h2').inner_text()
 assert page.locator('[data-action="admin-delete-existing-user"]').count()==1
 page.locator('.core-action-card[data-action="admin-new-user"]').click()
 assert page.locator('dialog').is_visible()
 assert '创建' in page.locator('dialog').inner_text()
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('[data-page="settings"]').click()
 assert page.locator('.core-glass-choice [data-action="glass-mode"]').count()==3
 page.locator('.core-glass-choice [data-mode="full"]').click()
 assert page.evaluate('document.body.dataset.glass')=='full'
 page.locator('[data-page="shares"]').click()
 page.mouse.move(100,340)
 page.screenshot(path=str(BASE/'docs/preview-core-liquid-full-MOCK.png'),full_page=True)
 page.set_viewport_size({'width':390,'height':844})
 page.wait_for_timeout(650)
 page.screenshot(path=str(BASE/'docs/preview-core-liquid-mobile-MOCK.png'),full_page=True)
 assert page.evaluate('document.documentElement.scrollWidth')<=390, f"horizontal overflow {page.evaluate('document.documentElement.scrollWidth')}"
 assert not errors, errors
 # Verify browser-only mode never shows fake users and never gives write actions.
 offline=browser.new_page(viewport={'width':1024,'height':720})
 offline.set_content(html)
 offline.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 for file in FILES:offline.add_script_tag(content=(BASE/file).read_text('utf-8'))
 assert offline.locator('.wb-entry').count()==0
 assert '尚未连接 Windows' in offline.locator('main').inner_text()
 assert offline.locator('[data-page="shares"]').count()==1
 offline.close()
 browser.close()
 print('PASS: Core UI, actual snapshot mock, account/share navigation, permission editor, user creation, glass settings, mobile, offline no fake objects.')
