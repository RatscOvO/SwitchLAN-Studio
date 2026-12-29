"""Read-only browser/mock bridge tests. No real Windows changes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
BASE=Path(__file__).resolve().parents[1]
SNAP={'schemaVersion':1,'kind':'switchlan-readonly-snapshot','capturedAt':'2026-10-28 19:00 (MOCK)','computerName':'DESKTOP-TEST','activeUserSid':'S-1-5-21-111-222-333-1001',
 'interfaces':[{'name':'VMware Network Adapter VMnet1','ipv4':[{'ip':'192.168.56.1','prefix':24}],'profile':'Private','speed':'1 Gbps'},
               {'name':'以太网 Ethernet','ipv4':[{'ip':'192.168.10.25','prefix':24}],'profile':'Private','speed':'1 Gbps'}],
 'firewallProfiles':[],'sessions':[],'warnings':[],
 'users':[{'name':'Sky_Horse','sid':'S-1-5-21-111-222-333-1001','fullName':'主要登录账户','enabled':True,'groups':['Users','Administrators'],'isAdministrator':True},
          {'name':'lan_test01','sid':'S-1-5-21-111-222-333-1010','enabled':True,'groups':['Users'],'isAdministrator':False}],
 'shares':[{'name':'Study','path':'D:\\Study','special':False,'permissionsReadable':True,'permissions':[],
            'ntfsReadable':True,'ntfs':{'owner':'Sky_Horse','access':[]}}],
 'summary':{'shareCount':1,'userCount':2}}
FILES=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1440,'height':970})
 errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 html=(BASE/'index.html').read_text('utf-8')
 for f in FILES:html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 page.evaluate('''window.__messages=[];window.chrome={webview:{postMessage:x=>window.__messages.push(x),addEventListener:(k,f)=>{if(k==='message')window.__bridge=f}}};''')
 for f in FILES:page.add_script_tag(content=(BASE/f).read_text('utf-8'))
 assert page.evaluate('document.body.dataset.glass')=='full'
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]}}})',SNAP)
 assert '192.168.10.25' in page.locator('.lan-mini-hero').inner_text()
 assert page.locator('.nav-link').count()==4
 page.screenshot(path=str(BASE/'docs/preview-core11-desktop-MOCK.png'),full_page=True)
 # New account with simple password; do NOT send a real Windows request.
 page.locator('[data-page="users"]').click()
 page.locator('[data-action="admin-new-user"]').first.click()
 page.locator('dialog [name="adminName"]').fill('lab_test02')
 page.locator('dialog [name="password"]').fill('Abc12345')
 page.locator('dialog [name="confirmPassword"]').fill('Abc12345')
 page.locator('dialog button[type="submit"]').click()
 assert page.evaluate('window.__messages.at(-1).type')=='admin-create-user'
 assert page.evaluate('window.__messages.at(-1).password')=='Abc12345'
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-create-user",snapshot:s,data:{customPasswordSet:true},managed:{users:[],shares:[]}}})',SNAP)
 # Do not persist/print submitted password in snapshots.
 page.locator('[data-page="users"]').click()
 page.locator('.wb-entry').filter(has_text='lan_test01').click()
 page.locator('.wb-inspector [data-action="admin-reset-existing-user-password"]').click()
 page.locator('dialog [name="newPassword"]').fill('Abc12345')
 page.locator('dialog [name="confirmPassword"]').fill('Abc12345')
 page.locator('dialog [name="confirm"]').fill('lan_test01')
 page.locator('dialog button[type="submit"]').click()
 assert page.evaluate('window.__messages.at(-1).type')=='admin-set-existing-user-password'
 assert page.evaluate('window.__messages.at(-1).password')=='Abc12345'
 # LAN scan results need a real trigger; mock a response to test layout.
 page.locator('[data-page="lan"]').click()
 assert '尚未扫描设备' in page.locator('main').inner_text()
 page.evaluate('window.__bridge({data:{type:"lan-scan-result",ok:true,result:{subnet:"192.168.10.0/24",localIp:"192.168.10.25",interfaceName:"以太网",devices:[{ip:"192.168.10.3",ping:true,port445:true,status:"已枚举共享名称",shares:["Courses","Share"]},{ip:"192.168.10.8",ping:true,port445:false,status:"仅 Ping",shares:[]}],message:"MOCK"}}})')
 assert page.locator('.lan-device-card').count()==2
 assert page.locator('.lan-share-row').count()==2
 page.screenshot(path=str(BASE/'docs/preview-core11-lan-MOCK.png'),full_page=True)
 page.locator('.lan-share-row [data-action="lan-share-check"]').first.click()
 assert page.evaluate('window.__messages.at(-1).type')=='lan-share-check'
 page.evaluate('window.__bridge({data:{type:"lan-share-check-result",ok:true,result:{ip:"192.168.10.3",share:"Courses",readable:true,status:"当前凭据可列目录（MOCK）"}}})')
 assert '当前凭据可列目录' in page.locator('.lan-share-row').first.inner_text()
 page.set_viewport_size({'width':390,'height':844})
 page.screenshot(path=str(BASE/'docs/preview-core11-mobile-MOCK.png'),full_page=True)
 assert page.evaluate('document.documentElement.scrollWidth')<=390, 'Horizontal overflow'
 assert not errors, errors
 b.close()
 print('PASS: full glass, local IP priority, custom create/reset password, LAN scan/SMB listings, explicit read check, mobile width, no JS errors')
