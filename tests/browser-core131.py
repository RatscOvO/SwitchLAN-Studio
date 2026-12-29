"""Core 1.3.1: fail-closed account deletion + SMB evidence tri-state.
Mocked Chromium DOM and messages only, never calls Windows or performs UAC.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
ROOT=Path(__file__).resolve().parents[1]
SNAP={
    'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'2026-10-29 01:00 MOCK',
    'computerName':'DEVBOX','activeUserSid':'S-1-5-21-111-222-333-1001',
    'interfaces':[{'name':'Ethernet','status':'Up','isVirtual':False,'speed':'1 Gbps','ipv4':[{'ip':'192.168.10.21','prefix':24}]}],
    'users':[{'name':'admin_one','sid':'S-1-5-21-111-222-333-1001','enabled':True,'isAdministrator':True,'groups':['Administrators']},
             {'name':'lab_reader','sid':'S-1-5-21-111-222-333-1003','enabled':True,'isAdministrator':False,'groups':['Users']}],
    'shares':[{'name':'Study','path':'D:\\Study','special':False,'permissionsReadable':True,
               'permissions':[{'account':'Everyone','accessRight':'Full','accessControlType':'Allow'}],
               'ntfsReadable':True,'ntfs':{'owner':'DEVBOX\\admin_one','access':[]}}],
    'firewallProfiles':[],'sessions':[],'warnings':[]
}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1360,'height':850})
    errors=[]
    page.on('pageerror',lambda ex:errors.append(str(ex)))
    html=(ROOT/'index.html').read_text('utf-8')
    scripts=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
    for s in scripts:html=html.replace(f'<script src="{s}"></script>','')
    page.set_content(html)
    page.add_style_tag(content=(ROOT/'assets/style.css').read_text('utf-8'))
    page.evaluate('window.__msgs=[];window.chrome={webview:{postMessage:m=>window.__msgs.push(m),addEventListener:(t,cb)=>{if(t==="message")window.__bridge=cb}}}')
    for s in scripts:page.add_script_tag(content=(ROOT/s).read_text('utf-8'))
    page.evaluate('x=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:x,managed:{users:[],shares:[]}}})',SNAP)
    page.locator('[data-page="users"]').click()
    page.locator('[data-action="focus-user"]').filter(has_text='lab_reader').click()
    page.locator('.core-danger-fold summary').click()
    page.locator('.core-danger-fold [data-action="admin-delete-existing-user"]').click()
    d=page.locator('dialog')
    assert '不会修改任何 NTFS ACL' in d.inner_text()
    assert d.locator('input[name="preserveNtfs"]').count()==1
    d.locator('input[name="confirm"]').fill('lab_reader')
    previous=page.evaluate('window.__msgs.length')
    # Deliberately bypass browser native required input validation, probing JS's own guard.
    d.locator('form').dispatch_event('submit')
    assert page.evaluate('window.__msgs.length')==previous, 'Unchecked acknowledgement must NOT trigger request'
    d.locator('input[name="preserveNtfs"]').check()
    d.locator('button[type="submit"]').click()
    request=page.evaluate('window.__msgs.at(-1)')
    assert request['type']=='admin-delete-existing-user' and request['preserveNtfs'] is True
    assert request['sid']=='S-1-5-21-111-222-333-1003'
    # Simulate an operation result without claiming actual Windows deletion.
    page.evaluate('x=>window.__bridge({data:{type:"admin-result",ok:true,operation:"admin-delete-existing-user",verified:true,snapshot:x,managed:{users:[],shares:[]},data:{ntfsUnchanged:true,filesKept:true}}})',
                  {**SNAP,'users':SNAP['users'][:1]})
    assert 'NTFS ACL 均未更改' in page.locator('main').inner_text()
    page.locator('[data-page="lan"]').click()
    device={'ip':'192.168.10.22','hostname':'TEST-PC','ping':True,'port445':True,'shares':['A','B','C'],'status':'已列出共享名称'}
    def emit(kind, result):
        page.evaluate('([kind,result])=>window.__bridge({data:{type:kind,ok:true,result}})',[kind,result])
    emit('lan-scan-result',{'subnet':'192.168.10.0/24','localIp':'192.168.10.21','devices':[device]})
    page.locator('[data-action="lan-toggle-device"]').click()
    assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
    emit('lan-share-check-result',{'ip':device['ip'],'share':'A','readable':False,'outcome':'unknown','errorCode':53,'status':'网络路径不可用','checkedAt':'2026-10-29T01:01:00+08:00'})
    a=page.locator('.lan-share-row').nth(0).inner_text()
    assert '读取结果未确认' in a and 'Windows 错误码 53' in a
    assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
    emit('lan-share-check-result',{'ip':device['ip'],'share':'B','readable':False,'outcome':'denied','errorCode':5,'status':'明确拒绝'})
    assert 'Windows 拒绝列目录' in page.locator('.lan-share-row').nth(1).inner_text()
    assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
    emit('lan-share-check-result',{'ip':device['ip'],'share':'C','readable':True,'outcome':'readable','status':'列举成功'})
    assert '已验证可读 (1)' in page.locator('.lan-filters').inner_text()
    emit('lan-scan-result',{'subnet':'192.168.10.0/24','localIp':'192.168.10.21','devices':[device]})
    assert '已验证可读 (0)' in page.locator('.lan-filters').inner_text()
    assert not errors,errors
    browser.close()
print('PASS: delete guard + explicit NTFS preservation; SMB tri-state, error codes, stale evidence invalidation')
