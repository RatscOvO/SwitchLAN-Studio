"""Core 1.3 focused management regression. Browser mock only, no Windows operations."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
BASE=Path(__file__).resolve().parents[1]
SNAP={
 'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'2026-10-28 22:27 MOCK',
 'computerName':'DESKTOP-MOCK','activeUserSid':'S-1-5-21-1-2-3-1001',
 'interfaces':[{'name':'以太网','status':'Up','interfaceIndex':3,'isVirtual':False,'speed':'1 Gbps','ipv4':[{'ip':'192.168.10.21','prefix':24}],'profile':'Private'}],
 'users':[{'name':'Sky_Horse','sid':'S-1-5-21-1-2-3-1001','enabled':True,'groups':['Administrators'],'isAdministrator':True,'fullName':'Sky Horse'},
          {'name':'pclshare','sid':'S-1-5-21-1-2-3-1008','enabled':True,'groups':['Users'],'isAdministrator':False,'fullName':'共享账户'}],
 'shares':[{'name':'熊猫之猫咪共享文件夹','path':'E:\\熊猫之猫咪共享文件夹','special':False,'permissionsReadable':True,
             'permissions':[{'account':'Everyone','accessRight':'Full','accessControlType':'Allow'},
                            {'account':'BUILTIN\\Administrators','accessRight':'Full','accessControlType':'Allow'}],
             'ntfsReadable':True,'ntfs':{'owner':'DESKTOP-MOCK\\Sky_Horse','access':[
                  {'identity':'DESKTOP-MOCK\\pclshare','rights':'ReadAndExecute','type':'Allow','inherited':False}]}}],
 'firewallProfiles':[],'sessions':[],'warnings':[],'summary':{'shareCount':1,'userCount':2}
}
FILES=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1500,'height':940},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(BASE/'index.html').read_text('utf-8')
 for f in FILES:html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 page.evaluate('window.__msgs=[]; window.chrome={webview:{postMessage:x=>window.__msgs.push(x),addEventListener:(k,f)=>{if(k==="message")window.__bridge=f}}}')
 for f in FILES:page.add_script_tag(content=(BASE/f).read_text('utf-8'))
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]}}})',SNAP)
 assert page.locator('.core-management-page').count()==1
 assert page.locator('.lan-mini-hero').count()==0
 assert page.locator('.core-action-deck').count()==0
 assert page.locator('.core-primary-actions').count()==1
 assert 'Everyone' in page.locator('.wb-inspector').inner_text()
 assert 'pclshare' in page.locator('.wb-inspector').inner_text()
 assert 'Windows 高级 SMB' in page.locator('.wb-inspector').inner_text()
 assert 'NTFS 文件系统权限' in page.locator('.wb-inspector').inner_text()
 (BASE/'docs').mkdir(exist_ok=True)
 page.screenshot(path=str(BASE/'docs/preview-core13-shares-MOCK.png'),full_page=True,animations='disabled')
 page.locator('[data-action="admin-edit-share-access"]').first.click()
 dlg=page.locator('dialog');assert dlg.is_visible()
 assert 'SMB 高级共享授权' in dlg.inner_text()
 assert 'Everyone' in dlg.inner_text()
 assert 'ReadAndExecute' in dlg.inner_text()
 page.screenshot(path=str(BASE/'docs/preview-core13-permission-MOCK.png'),animations='disabled')
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('[data-page="users"]').click()
 assert page.locator('.core-management-page').count()==1
 assert page.locator('.core-action-deck').count()==0
 page.locator('[data-action="focus-user"]').filter(has_text='pclshare').click()
 assert '设置新密码' in page.locator('.wb-inspector').inner_text()
 page.screenshot(path=str(BASE/'docs/preview-core13-users-MOCK.png'),animations='disabled')
 page.locator('[data-action="admin-reset-existing-user-password"]').first.click()
 assert '正在修改账户：pclshare' in page.locator('dialog').inner_text()
 assert page.locator('dialog input[name="newPassword"]').count()==1
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('[data-page="settings"]').click()
 assert page.locator('.core-settings-advanced').count()==1
 assert not page.locator('.core-settings-advanced').get_attribute('open')
 page.locator('.core-settings-advanced summary').click()
 assert '活动网卡' in page.locator('.core-settings-advanced').inner_text()
 page.screenshot(path=str(BASE/'docs/preview-core13-settings-MOCK.png'),animations='disabled')
 page.locator('[data-page="lan"]').click()
 lan={'localIp':'192.168.10.21','subnet':'192.168.10.0/24','devices':[{'ip':'192.168.10.22','hostname':'MOCK-PEER','ping':True,'pingMs':1,'port445':True,'shares':['Public'],'status':'共享名称已枚举'}]}
 page.evaluate('x=>window.__bridge({data:{type:"lan-scan-result",ok:true,result:x}})',lan)
 assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
 page.locator('[data-action="lan-toggle-device"]').click()
 page.locator('[data-action="lan-share-check"]').first.click()
 page.evaluate('window.__bridge({data:{type:"lan-share-check-result",ok:true,result:{ip:"192.168.10.22",share:"Public",readable:true,status:"只读列举成功"}}})')
 assert '已验证可读 (1)' in page.locator('.lan-filters').inner_text()
 page.locator('[data-action="lan-filter-readable"]').click()
 assert page.locator('.lan-device-card').count()==1
 # A new scan must invalidate earlier read checks.
 page.evaluate('x=>window.__bridge({data:{type:"lan-scan-result",ok:true,result:x}})',lan)
 assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
 page.set_viewport_size({'width':420,'height':880})
 page.locator('[data-action="toggle-sidebar"]').click()
 page.locator('[data-page="shares"]').click()
 page.screenshot(path=str(BASE/'docs/preview-core13-mobile-MOCK.png'),full_page=True,animations='disabled')
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 3'), 'Mobile horizontal overflow'
 assert not errors, errors
 b.close()
 print('PASS: shares/users/settings focused layout, permissions provenance and target editing dialogs')
