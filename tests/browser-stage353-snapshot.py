"""Regression: real PowerShell 5.1 zero/one/many group cardinalities.
Strict identity protection remains in place. No Windows writes occur.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
base=Path(__file__).resolve().parents[1]
script_files=['js/knowledge.js','js/policy.js','js/data.js','js/app.js']
snap={
    'schemaVersion':1,'kind':'switchlan-readonly-snapshot',
    'capturedAt':'2026-10-27 18:00:00','computerName':'TESTBOX',
    'activeUserSid':'S-1-5-21-111-222-333-1000',
    'interfaces':[],'sessions':[],'firewallProfiles':[],'warnings':[],
    'shares':[],
    'users':[
        {'name':'empty_group','sid':'S-1-5-21-111-222-333-1001','enabled':True,'groups':None,'isAdministrator':False},
        {'name':'one_group','sid':'S-1-5-21-111-222-333-1002','enabled':True,'groups':'Users','isAdministrator':False},
        {'name':'two_groups','sid':'S-1-5-21-111-222-333-1003','enabled':True,'groups':['Users','Remote Desktop Users'],'isAdministrator':False},
        {'name':'unknown_admin','sid':'S-1-5-21-111-222-333-1004','enabled':True,'groups':None,'isAdministrator':None},
    ]
}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium') or '/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1280,'height':800})
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    html=(base/'index.html').read_text()
    for f in script_files: html=html.replace(f'<script src="{f}"></script>','')
    page.set_content(html)
    page.add_style_tag(content=(base/'assets/style.css').read_text())
    page.evaluate('''window.__msgs=[];window.chrome={webview:{postMessage:m=>__msgs.push(m),addEventListener:(type,cb)=>{if(type==='message')window.__cb=cb}}};''')
    for f in script_files:page.add_script_tag(content=(base/f).read_text())
    page.evaluate('(snapshot)=>window.__cb({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot,managed:{users:[],shares:[]}}})',snap)
    assert 'Windows 本机连接失败' not in page.locator('main').inner_text()
    assert 'Windows' in page.locator('main').inner_text()
    page.locator('[data-page="users"]').click()
    assert page.locator('.wb-entry').count()==4
    page.locator('.wb-entry').filter(has_text='empty_group').click()
    assert page.locator('[data-action="admin-edit-user"]').count()==1
    page.locator('.wb-entry').filter(has_text='one_group').click()
    assert 'Users' in page.locator('.wb-inspector').inner_text()
    page.locator('.wb-entry').filter(has_text='two_groups').click()
    assert 'Remote Desktop Users' in page.locator('.wb-inspector').inner_text()
    page.locator('.wb-entry').filter(has_text='unknown_admin').click()
    assert page.locator('[data-action="admin-edit-user"]').count()==0
    assert '无法确认该用户不属于管理员组' in page.locator('main').inner_text()
    malformed=dict(snap,users=[dict(snap['users'][0],groups={'bad':'shape'})])
    page.evaluate('(snapshot)=>window.__cb({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot,managed:{users:[],shares:[]}}})',malformed)
    assert 'users[0].groups 格式错误' in page.locator('main').inner_text()
    assert not errors,errors
    browser.close()
print('Stage 3.5.3 snapshot regression: null/string/array groups work; unknown administrator stays protected; malformed groups rejected.')
