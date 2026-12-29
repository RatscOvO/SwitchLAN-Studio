"""Mock desktop message contract. No Windows changes or elevation are performed."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
base=Path(__file__).resolve().parents[1]
snap={
  'schemaVersion':1,'kind':'switchlan-readonly-snapshot','capturedAt':'2026-10-27 10:00:00',
  'computerName':'DEVBOX','interfaces':[{'name':'Ethernet','status':'Up','ipv4':[{'ip':'192.168.1.20','prefix':24}],'speed':'1 Gbps','isVirtual':False}],'sessions':[],'firewallProfiles':[],'warnings':[],
  'users':[{'name':'Administrator','sid':'S-1-5-21-111-222-333-500','enabled':False},
           {'name':'lan_test','sid':'S-1-5-21-111-222-333-1007','enabled':True,'fullName':'LAN Test','isAdministrator':False}],
  'shares':[{'name':'ADMIN$','path':'C:\\Windows','special':True,'permissions':[]},
            {'name':'Shared','path':'D:\\Files','special':False,'description':'test share',
             'permissionsReadable':True,'permissions':[{'account':r'DEVBOX\lan_test','accessRight':'Read','accessControlType':'Allow'}]}]
}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1280,'height':840})
    page.set_default_timeout(4000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    html=(base/'index.html').read_text()
    for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
        html=html.replace(f'<script src="{f}"></script>','')
    page.set_content(html)
    page.add_style_tag(content=(base/'assets/style.css').read_text())
    page.evaluate('''window.__msgs=[];window.chrome={webview:{postMessage:m=>window.__msgs.push(m),addEventListener:(type,cb)=>{if(type==='message')window.__cb=cb}}};''')
    for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
        page.add_script_tag(content=(base/f).read_text())
    def latest(expected):
        m=page.evaluate('window.__msgs.at(-1)')
        assert m['type']==expected,(m,expected)
        return m
    def reply(operation='admin-refresh',snapshot=snap,managed=None,data=None,ok=True, message='OK',password=None,verified=None):
        page.evaluate('([operation,snapshot,managed,data,ok,message,password,verified])=>window.__cb({data:{type:"admin-result",ok,operation,snapshot,managed:managed||{users:[],shares:[]},data,message,password,verified}})',[operation,snapshot,managed,data,ok,message,password,verified])
    latest('admin-refresh');reply()
    page.locator('[data-page="users"]').click()
    assert page.locator('.wb-entry').count()==1
    page.locator('[data-action=admin-edit-user]').click()
    page.locator('dialog [name=fullName]').fill('Test User')
    page.locator('dialog [name=confirm]').fill('lan_test')
    page.locator('dialog button[type=submit]').click()
    assert latest('admin-update-existing-user')['fullName']=='Test User'
    reply('admin-update-existing-user')
    page.locator('[data-action=admin-set-existing-user-enabled]').click()
    page.locator('dialog [name=confirm]').fill('lan_test')
    page.locator('dialog button[type=submit]').click()
    assert latest('admin-set-existing-user-enabled')['enabled'] is False
    reply('admin-set-existing-user-enabled')
    page.locator('[data-action=admin-reset-existing-user-password]').click()
    page.locator('#passwordMode').select_option('custom')
    page.locator('#passwordCustomInput').fill('TestPassword12!')
    page.locator('#passwordCustomConfirm').fill('TestPassword12!')
    page.locator('dialog [name=confirm]').fill('lan_test')
    page.locator('dialog button[type=submit]').click()
    assert latest('admin-set-existing-user-password')['password']=='TestPassword12!'
    reply('admin-set-existing-user-password')
    page.locator('.core-danger-fold summary').click()
    page.locator('[data-action=admin-delete-existing-user]').click()
    page.locator('dialog [name=confirm]').fill('lan_test')
    assert page.locator('dialog [name=preserveNtfs]').count()==1
    page.locator('dialog [name=preserveNtfs]').check()
    page.locator('dialog button[type=submit]').click()
    assert latest('admin-delete-existing-user')['sid'].endswith('1007')
    assert latest('admin-delete-existing-user')['preserveNtfs'] is True
    reply('admin-delete-existing-user',ok=False,message='账户仍有共享授权')
    assert '账户仍有共享授权' in page.locator('main').inner_text()
    page.locator('[data-page="shares"]').click()
    assert page.locator('.wb-entry').count()==1
    page.locator('[data-action=admin-edit-share-access]').first.click()
    page.locator('#shareAccessRight').select_option('Change')
    page.locator('#shareAccessConfirm').fill('Shared')
    page.locator('dialog button[type=submit]').click()
    m=latest('admin-modify-share-access')
    assert m['expectedRight']=='Read' and m['right']=='Change',m
    after=dict(snap,shares=[snap['shares'][0],{**snap['shares'][1],'permissions':[{'account':r'DEVBOX\lan_test','accessRight':'Change','accessControlType':'Allow'}]}])
    reply('admin-modify-share-access',snapshot=after)
    assert 'Windows 已重新读取并核验 SMB 授权' in page.locator('dialog').inner_text()
    page.locator('dialog [data-action=dialog-close]').first.click()
    page.locator('.wb-inspector .core-danger-fold summary').click()
    page.locator('.wb-inspector [data-action=admin-unshare-existing]').click()
    page.locator('dialog [name=confirm]').fill('Shared')
    page.locator('dialog button[type=submit]').click()
    assert latest('admin-unshare-existing')['expectedPath']==r'D:\Files'
    reply('admin-unshare-existing',snapshot=after,verified=False)
    assert '对象仍然存在' in page.locator('main').inner_text()
    page.locator('#shareScope').select_option('all')
    page.locator('.wb-entry').first.click()
    assert page.locator('.wb-inspector [data-action=admin-unshare-existing]').count()==0
    page.locator('[data-page=lan]').click()
    page.locator('[data-action=lan-scan]').click();latest('lan-scan')
    page.evaluate('window.__cb({data:{type:"lan-scan-result",ok:true,result:{subnet:"192.168.1.0/24",localIp:"192.168.1.20",devices:[{ip:"192.168.1.15",port445:true,status:"已枚举",shares:["Public"]}],message:"mock scan"}}})')
    page.locator('[data-action=lan-toggle-device]').click()
    assert r'\\192.168.1.15\Public' in page.locator('main').inner_text()
    page.locator('[data-action=lan-share-check]').click()
    latest('lan-share-check')
    assert errors==[],errors
    browser.close()
print('Desktop bridge mock passed: account edits/status/password/delete failure, share permission verification/unshare, protected share, LAN scans and read checks, 0 JS errors.')
