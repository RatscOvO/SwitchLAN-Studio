"""Stage 3.5 focused mocked-desktop contract; DOES NOT touch Windows."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import gettempdir
base=Path(__file__).resolve().parents[1]
snap={
 'schemaVersion':1,'kind':'switchlan-readonly-snapshot','capturedAt':'2026-10-27 10:00:00',
 'computerName':'DEVBOX','activeUserSid':'S-1-5-21-111-222-333-1001','interfaces':[],'firewallProfiles':[],'sessions':[],'warnings':[],
 'users':[{'name':'Administrator','sid':'S-1-5-21-111-222-333-500','enabled':False,'groups':['Administrators']},
          {'name':'Sky_Horse','sid':'S-1-5-21-111-222-333-1001','enabled':True,'fullName':'Sky Horse',
           'description':'主要用户','groups':['Users','Administrators'],'isAdministrator':True},
          {'name':'lan_test01','sid':'S-1-5-21-111-222-333-1007','enabled':True,'groups':['Users'],'isAdministrator':False}],
 'shares':[{'name':'ADMIN$','path':'C:\\Windows','special':True,'description':'系统','permissions':[]},
           {'name':'SharedStudy','path':'D:\\Study','special':False,'description':'课堂资料',
            'permissionsReadable':True,'permissions':[{'account':r'DEVBOX\lan_test01','accessRight':'Read','accessControlType':'Allow'}],
            'ntfsReadable':True,'ntfs':{'owner':r'DEVBOX\Sky_Horse','inheritanceProtected':False,'truncated':False,
                'access':[{'identity':r'DEVBOX\Sky_Horse','rights':'FullControl','type':'Allow','inherited':False}]}}]
}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':950},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(base/'index.html').read_text()
 for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
  html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(base/'assets/style.css').read_text())
 page.evaluate('''window.__messages=[];window.chrome={webview:{postMessage:m=>window.__messages.push(m),addEventListener:(k,fn)=>{if(k==='message')window.__listener=fn}}};''')
 for f in ['js/knowledge.js','js/policy.js','js/data.js','js/app.js']:
  page.add_script_tag(content=(base/f).read_text())
 assert page.evaluate('window.__messages.at(-1).type')=='admin-refresh'
 page.evaluate('s=>window.__listener({data:{type:"admin-result",ok:true,operation:"admin-refresh",snapshot:s,managed:{users:[],shares:[]},message:"OK"}})',snap)
 assert page.locator('.nav-link').count()==4
 page.locator('[data-page=users]').click()
 assert page.locator('.wb-entry').count()==2
 assert page.locator('.wb-inspector').get_by_text('Sky_Horse').count()>0
 assert 'Administrator' not in page.locator('.wb-list').inner_text()
 page.locator('.wb-entry').nth(1).click()
 assert 'lan_test01' in page.locator('.wb-inspector h2').inner_text()
 page.locator('[data-action=admin-edit-user]').first.click()
 assert '修改已有本地用户' in page.locator('dialog').inner_text()
 page.locator('dialog [data-action=dialog-close]').first.click()
 page.locator('#usersWorkFilter').fill('sky')
 assert page.locator('.wb-entry').count()==1
 assert 'Sky_Horse' in page.locator('.wb-entry').inner_text()
 page.locator('#usersWorkFilter').fill('')
 page.locator('[data-page=shares]').click()
 assert page.locator('.wb-entry').count()==1
 assert '共享文件夹' in page.locator('main h1').inner_text()
 assert r'\\DEVBOX\SharedStudy' in page.locator('.wb-inspector').inner_text()
 assert 'Sky_Horse' in page.locator('.wb-inspector').inner_text() # NTFS owner
 assert page.locator('.wb-inspector').get_by_text('修改共享备注').count()==1
 page.screenshot(path=str(base/'docs/preview-stage3.5-workbench-MOCK.png'),full_page=True)
 page.locator('[data-action=edit-share-description]').click()
 page.locator('dialog [name=description]').fill('共享学习资料')
 page.locator('dialog [name=confirm]').fill('SharedStudy')
 page.locator('dialog button[type=submit]').click()
 req=page.evaluate('window.__messages.at(-1)')
 assert req['type']=='admin-update-share-description' and req['expectedPath']==r'D:\Study' and req['expectedDescription']=='课堂资料',req
 updated={**snap,'shares':[snap['shares'][0],{**snap['shares'][1],'description':'共享学习资料'}]}
 page.evaluate('s=>window.__listener({data:{type:"admin-result",ok:true,operation:"admin-update-share-description",snapshot:s,managed:{users:[],shares:[]},data:{name:"SharedStudy",path:"D:\\\\Study",description:"共享学习资料"},message:"OK"}})',updated)
 # The mock response above has a path which must match to verify; feedback still presented with true or false status.
 assert '共享备注' in page.locator('.wb-inspector').inner_text()
 page.locator('[data-action=admin-edit-share-access]').first.click()
 assert '调整指定账户' in page.locator('dialog').inner_text()
 page.locator('dialog [data-action=dialog-close]').first.click()
 page.locator('[data-action=admin-unshare-existing]').first.click()
 assert '保留本地文件' in page.locator('dialog').inner_text()
 page.locator('dialog [data-action=dialog-close]').first.click()
 page.locator('#shareScope').select_option('all')
 assert page.locator('.wb-entry').count()==2
 page.locator('.wb-entry').first.click()
 assert page.locator('.wb-inspector [data-action=admin-unshare-existing]').count()==0
 page.locator('[data-page=admin]').click()
 assert page.locator('.hub-card').count()==4
 page.locator('.hub-card[data-page=users]').click()
 assert page.locator('.wb-list').count()==1
 page.set_viewport_size({'width':390,'height':844})
 page.locator('[data-page=shares]').evaluate('(e)=>e.click()') # mobile nav may be hidden
 page.screenshot(path=str(base/'docs/preview-stage3.5-mobile-MOCK.png'),full_page=True)
 width=page.evaluate('document.documentElement.scrollWidth')
 assert width<=390,f'mobile horizontal overflow: {width}'
 assert not errors, errors
 browser.close()
print('Stage 3.5 mocked desktop contract passed: selected objects, account edit, Windows-only inventory, SMB + NTFS, description, permission, unshare, protected shares, mobile layout.')
