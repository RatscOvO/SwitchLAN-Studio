"""Core 1.2 browser + mocked desktop message checks. No Windows operations."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
BASE=Path(__file__).resolve().parents[1]
SNAP={
 'schemaVersion':1,'kind':'switchlan-readonly-snapshot','capturedAt':'2026-10-28 19:00 MOCK','computerName':'DESKTOP-MOCK',
 'activeUserSid':'S-1-5-21-111-222-333-1001',
 'interfaces':[{'name':'以太网 Ethernet','status':'Up','interfaceIndex':12,'isVirtual':False,'speed':'1000 Mbps','ipv4':[{'ip':'192.168.10.25','prefix':24}],'profile':'Private'},
               {'name':'Virtual VPN','status':'Up','interfaceIndex':22,'isVirtual':True,'speed':'200 Mbps','ipv4':[{'ip':'10.217.49.238','prefix':24}],'profile':'Private'}],
 'firewallProfiles':[],'sessions':[],'warnings':[],
 'users':[{'name':'Sky_Horse','sid':'S-1-5-21-111-222-333-1001','enabled':True,'groups':['Administrators'],'isAdministrator':True},
          {'name':'pclshare','sid':'S-1-5-21-111-222-333-1010','enabled':True,'groups':['Users'],'isAdministrator':False}],
 'shares':[{'name':'Course','path':'D:\\Course','special':False,'permissionsReadable':True,
             'permissions':[{'account':'Everyone','accessRight':'Full','accessControlType':'Allow'},
                            {'account':'BUILTIN\\Administrators','accessRight':'Full','accessControlType':'Allow'}],
             'ntfsReadable':True,'ntfs':{'owner':'Sky_Horse','access':[
                {'identity':'DESKTOP-MOCK\\pclshare','rights':'ReadAndExecute','inherited':False,'type':'Allow'}]}}],
 'summary':{'shareCount':1,'userCount':2}}
FILES=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(BASE/'index.html').read_text('utf-8')
 for f in FILES:html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 page.evaluate('''window.__msgs=[];window.chrome={webview:{postMessage:x=>window.__msgs.push(x),addEventListener:(key,f)=>{if(key==='message')window.__bridge=f}}};''')
 for f in FILES:page.add_script_tag(content=(BASE/f).read_text('utf-8'))
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]}}})',SNAP)
 # SMB vs NTFS display: don't hide the Everyone ACE.
 page.locator('[data-action="admin-edit-share-access"]').first.click()
 assert 'Everyone' in page.locator('dialog').inner_text()
 assert 'NTFS 文件权限' in page.locator('dialog').inner_text()
 page.screenshot(path=str(BASE/'docs/preview-core12-permissions-MOCK.png'),full_page=True)
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('[data-page="lan"]').click()
 assert page.locator('.lan-mini-hero').count()==0
 assert page.locator('.lan-interface-control option').count()==2
 assert page.locator('.lan-console').count()==1
 page.locator('#lanInterface').select_option('10.217.49.238')
 assert '10.217.49.0/24' in page.locator('.lan-console').inner_text()
 page.locator('.lan-range-settings summary').click()
 page.locator('#lanStartHost').fill('50')
 page.locator('#lanStartHost').dispatch_event('change')
 page.locator('#lanEndHost').fill('100')
 page.locator('#lanEndHost').dispatch_event('change')
 page.locator('[data-action="lan-scan"]').click()
 payload=page.evaluate('window.__msgs.at(-1)')
 assert payload['type']=='lan-scan',payload
 assert payload['localIp']=='10.217.49.238',payload
 assert payload['startHost']==50 and payload['endHost']==100,payload
 assert page.locator('.lan-nav-spinner').count()==1
 page.evaluate('window.__bridge({data:{type:"lan-scan-progress",done:18,total:51}})')
 assert '18/51' in page.locator('.lan-run-area').inner_text()
 page.locator('[data-action="lan-cancel"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='lan-cancel'
 page.evaluate('window.__bridge({data:{type:"lan-scan-result",ok:false,cancelled:true,message:"Cancelled"}})')
 assert page.locator('.lan-nav-spinner').count()==0
 page.locator('[data-page="shares"]').click()
 page.evaluate('window.__bridge({data:{type:"lan-scan-result",ok:true,result:{subnet:"10.217.49.0/24",localIp:"10.217.49.238",interfaceName:"Virtual VPN",devices:[{ip:"10.217.49.73",ping:true,pingMs:8,port445:true,shares:["Public"],status:"已列出共享"},{ip:"10.217.49.86",ping:true,pingMs:3,port445:false,shares:[],status:"Ping only"}]}}})')
 assert page.locator('[data-page="shares"]').get_attribute('class').find('selected')>=0
 page.locator('[data-page="lan"]').click()
 assert page.locator('.lan-device-card').count()==2
 page.locator('.lan-filter[data-action="lan-filter-smb"]').click()
 assert page.locator('.lan-device-card').count()==1
 page.locator('.lan-filter[data-action="lan-filter-all"]').click()
 page.locator('#lanSearch').fill('73')
 assert page.locator('.lan-device-card').count()==1
 page.locator('#lanSearch').fill('')
 page.locator('[data-action="lan-toggle-device"]').first.click()
 assert page.locator('.lan-share-row').count()==1
 page.locator('.lan-share-row [data-action="lan-share-check"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='lan-share-check'
 page.evaluate('window.__bridge({data:{type:"lan-share-check-result",ok:true,result:{ip:"10.217.49.73",share:"Public",status:"当前账号可以列出目录"}}})')
 assert '当前账号可以列出目录' in page.locator('.lan-share-row').inner_text()
 page.locator('.lan-share-row [data-action="lan-open-share"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='lan-open-share'
 page.screenshot(path=str(BASE/'docs/preview-core12-lan-MOCK.png'),full_page=True)
 page.locator('[data-action="lan-rescan-one"]').first.click()
 assert page.evaluate('window.__msgs.at(-1).type')=='lan-rescan-one'
 page.evaluate('window.__bridge({data:{type:"lan-rescan-one-result",ok:true,result:{ip:"10.217.49.73",ping:true,pingMs:12,port445:true,shares:["Public"],status:"重测完成"}}})')
 page.set_viewport_size({'width':390,'height':844})
 page.wait_for_timeout(350)
 page.screenshot(path=str(BASE/'docs/preview-core12-mobile-MOCK.png'),full_page=True)
 assert page.evaluate('document.documentElement.scrollWidth')<=390, page.evaluate('document.documentElement.scrollWidth')
 assert not errors,errors
 browser.close()
 print('PASS: network switching, bounded scan args, progress/cancel, retained other-page navigation, search/filter, remote share actions, mobile width, no JS errors')
