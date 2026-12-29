"""Core 1.2.1 specific browser regression tests. No Windows permissions changed."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
BASE=Path(__file__).resolve().parents[1]
SNAP={
 'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'2026-10-28 22:27 MOCK',
 'computerName':'DESKTOP-MOCK','activeUserSid':'S-1-5-21-1-2-3-1001',
 'interfaces':[{'name':'以太网','status':'Up','interfaceIndex':3,'isVirtual':False,'speed':'1 Gbps',
                'ipv4':[{'ip':'192.168.10.21','prefix':24}],'profile':'Private'}],
 'users':[{'name':'Sky_Horse','sid':'S-1-5-21-1-2-3-1001','enabled':True,'groups':['Administrators'],'isAdministrator':True},
          {'name':'pclshare','sid':'S-1-5-21-1-2-3-1008','enabled':True,'groups':['Users'],'isAdministrator':False}],
 'shares':[{'name':'熊猫之猫咪共享文件夹','path':'E:\\熊猫之猫咪共享文件夹','special':False,'permissionsReadable':True,
             'permissions':[{'account':'Everyone','accessRight':'Full','accessControlType':'Allow'},
                            {'account':'BUILTIN\\Administrators','accessRight':'Full','accessControlType':'Allow'}],
             'ntfsReadable':True,'ntfs':{'owner':'DESKTOP-MOCK\\Sky_Horse','access':[
                  {'identity':'DESKTOP-MOCK\\pclshare','rights':'ReadAndExecute','type':'Allow','inherited':False}]}}],
 'firewallProfiles':[],'sessions':[],'warnings':[],'summary':{'shareCount':1,'userCount':2}
}
FILES=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1350,'height':920})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 html=(BASE/'index.html').read_text('utf-8')
 for f in FILES: html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(BASE/'assets/style.css').read_text('utf-8'))
 page.evaluate('window.__msgs=[];window.chrome={webview:{postMessage:x=>window.__msgs.push(x),addEventListener:(k,f)=>{if(k==="message")window.__bridge=f}}}')
 for f in FILES:page.add_script_tag(content=(BASE/f).read_text('utf-8'))
 page.evaluate('s=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]}}})',SNAP)
 page.locator('[data-action="admin-edit-share-access"]').first.click()
 dialog=page.locator('dialog')
 assert dialog.is_visible()
 assert 'SMB 高级共享授权' in dialog.inner_text()
 assert 'Everyone' in dialog.inner_text()
 assert 'pclshare' in dialog.inner_text()
 assert 'Windows“共享给特定用户”' in dialog.inner_text()
 assert dialog.locator('.permissions-ntfs details').get_attribute('open') is not None
 page.locator('dialog [data-action="dialog-close"]').first.click()
 page.locator('[data-page="lan"]').click()
 result={'subnet':'192.168.10.0/24','localIp':'192.168.10.21','interfaceName':'以太网','devices':[
   {'ip':'192.168.10.22','hostname':'','ping':True,'pingMs':1,'port445':True,
    'shares':['Wuthering Waves bilibili','共享'],'status':'已列出共享名称'}]}
 page.evaluate('x=>window.__bridge({data:{type:"lan-scan-result",ok:true,result:x}})',result)
 page.locator('[data-action="lan-toggle-device"]').click()
 rows=page.locator('.lan-share-row')
 assert rows.count()==2
 assert '读取权限未知' in rows.first.inner_text()
 assert '尝试打开' in rows.first.inner_text()
 rows.first.locator('[data-action="lan-share-check"]').click()
 assert page.evaluate('window.__msgs.at(-1).share')=='Wuthering Waves bilibili'
 page.evaluate('window.__bridge({data:{type:"lan-share-check-result",ok:true,result:{ip:"192.168.10.22",share:"Wuthering Waves bilibili",readable:false,outcome:"denied",errorCode:5,status:"访问被拒绝：当前身份无权列目录"}}})')
 assert 'Windows 拒绝列目录' in page.locator('.lan-share-row').first.inner_text()
 assert '访问被拒绝' in page.locator('.lan-share-row').first.inner_text()
 assert 'Windows 错误码 5' in page.locator('.lan-share-row').first.inner_text()
 assert '尝试打开' in page.locator('.lan-share-row').first.inner_text()
 page.locator('.lan-share-row').nth(1).locator('[data-action="lan-share-check"]').click()
 page.evaluate('window.__bridge({data:{type:"lan-share-check-result",ok:true,result:{ip:"192.168.10.22",share:"共享",readable:true,status:"当前 Windows 身份可以列出目录"}}})')
 assert '当前身份可列目录' in page.locator('.lan-share-row').nth(1).inner_text()
 assert '资源管理器打开' in page.locator('.lan-share-row').nth(1).inner_text()
 page.locator('.lan-share-row').first.locator('[data-action="lan-open-share"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='lan-open-share'
 page.evaluate('window.__bridge({data:{type:"lan-open-share-result",ok:true}})')
 assert not errors, errors
 browser.close()
 print('PASS: advanced SMB ACL vs NTFS, Everyone retained, remote share unknown/denied/allowed states and Explorer launch wording')
