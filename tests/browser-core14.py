"""Core 1.4 UI integration, all Windows bridge replies are mocked; no real Windows reads."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
ROOT=Path(__file__).resolve().parents[1]
SNAP={
 'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'2026-10-29 00:00 MOCK',
 'computerName':'LABPC','activeUserSid':'S-1-5-21-1-2-3-1000',
 'users':[{'name':'Admin','sid':'S-1-5-21-1-2-3-1000','enabled':True,'isAdministrator':True,'groups':['Administrators']},
          {'name':'Reader','sid':'S-1-5-21-1-2-3-1001','enabled':True,'isAdministrator':False,'groups':['Users']}],
 'shares':[{'name':'Study','path':'D:\\Study','special':False,'permissionsReadable':True,'permissions':[
    {'account':'Everyone','accessRight':'Full','accessControlType':'Allow'},
    {'account':'LABPC\\Reader','accessRight':'Read','accessControlType':'Allow'},
    {'account':'BUILTIN\\Users','accessRight':'Change','accessControlType':'Allow'}],
    'ntfsReadable':True,'ntfs':{'owner':'LABPC\\Admin','inheritanceProtected':False,'truncated':False,
        'access':[{'identity':'LABPC\\Reader','rights':'ReadAndExecute','type':'Allow','inherited':True}]}},
    {'name':'Data','path':'E:\\Data','special':False,'permissionsReadable':False,'ntfsReadable':False}],
 'interfaces':[{'name':'Ethernet','status':'Up','isVirtual':False,'speed':'1 Gbps','ipv4':[{'ip':'192.168.10.21','prefix':24}]}],
 'sessions':[],'firewallProfiles':[],'warnings':[]
}
def emit(page,msg):page.evaluate('m=>window.__bridge({data:m})',msg)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1400,'height':920})
 errors=[]
 page.on('pageerror', lambda err:errors.append(str(err)))
 html=(ROOT/'index.html').read_text('utf-8')
 scripts=['js/knowledge.js','js/policy.js','js/data.js','js/oui.js','js/qrcode.js','js/app.js','js/liquid-fusion.js']
 for f in scripts:html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html)
 page.add_style_tag(content=(ROOT/'assets/style.css').read_text('utf-8'))
 page.evaluate('window.__msgs=[];window.chrome={webview:{postMessage:m=>window.__msgs.push(m),addEventListener:(t,cb)=>{if(t==="message")window.__bridge=cb}}}')
 for f in scripts:page.add_script_tag(content=(ROOT/f).read_text('utf-8'))
 emit(page,{'type':'admin-result','ok':True,'operation':'admin-refresh','snapshot':SNAP,'managed':{'users':[],'shares':[]}})
 assert page.locator('[data-page="permissions"]').count()==1
 assert page.locator('.nav-link[aria-current="page"]').get_attribute('data-page')=='lan'
 page.locator('[data-action="nav-slim"]').click()
 assert page.locator('.sidebar').bounding_box()['width']==64
 page.locator('[data-action="nav-slim"]').click()
 page.locator('[data-page="shares"]').click()
 page.locator('[data-action="quick-qr"]').click()
 assert page.locator('.qr-frame svg').is_visible()
 assert page.locator('.qr-payload').text_content()=='\\\\192.168.10.21\\Study'
 page.locator('.dialog-actions [data-action="dialog-close"]').click()
 page.locator('[data-page="permissions"]').click()
 page.locator('#analysisUser').select_option('S-1-5-21-1-2-3-1001')
 assert '名称/SID 匹配所选账户' in page.locator('main').inner_text()
 assert '名称匹配已读取的本地组' in page.locator('main').inner_text()
 assert '非有效访问判定' in page.locator('main').inner_text()
 page.locator('#analysisShare').select_option('Data')
 assert 'Windows 未能读取SMB授权' in page.locator('main').inner_text()
 assert '不完整' in page.locator('main').inner_text()
 page.locator('[data-page="connections"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='connections-refresh'
 emit(page,{'type':'connections-result','ok':True,'data':{
  'kind':'switchlan-local-smb-connections','schemaVersion':1,'capturedAt':'2026-10-29 01:00 MOCK',
  'sessionsReadable':True,'filesReadable':True,'sessionsTruncated':False,'filesTruncated':False,'warnings':[],
  'sessions':[{'sessionId':'123','client':'192.168.10.22','username':'LABPC\\Reader','numOpens':1,'dialect':'3.1.1'}],
  'files':[{'fileId':'456','sessionId':'123','client':'192.168.10.22','username':'LABPC\\Reader','path':'D:\\Study\\notes.txt','shareRelativePath':'notes.txt'}]
 }})
 assert '192.168.10.22' in page.locator('.connection-list').first.inner_text()
 assert 'notes.txt' in page.locator('.connection-list').last.inner_text()
 # Partial failure must be UNKNOWN, not empty/zero.
 emit(page,{'type':'connections-result','ok':True,'data':{
  'kind':'switchlan-local-smb-connections','schemaVersion':1,'capturedAt':'MOCK',
  'sessionsReadable':False,'filesReadable':False,'sessions':[],'files':[],
  'warnings':['权限不足']}})
 assert '状态未知' in page.locator('main').inner_text()
 assert '不能将“未知”显示为“0 台”' in page.locator('main').inner_text()
 page.locator('[data-page="lan"]').click()
 page.locator('[data-action="lan-health"]').click()
 assert '未采集' in page.locator('#lanHealthCards').inner_text()
 assert page.locator('[data-action="lan-health-ping"]').is_disabled()
 page.locator('.dialog-head [data-action="dialog-close"]').click()
 emit(page,{'type':'lan-scan-result','ok':True,'result':{'subnet':'192.168.10.0/24','localIp':'192.168.10.21','devices':[
 {'ip':'192.168.10.22','hostname':'TESTPC','ping':True,'port445':True,'shares':['ShareA'],'status':'SMB 可连接'},
 {'ip':'192.168.10.23','hostname':'Printer','ping':True,'port445':False,'shares':[],'status':'Ping 响应'}]}})
 assert page.locator('.lan-map-node').count()==2
 assert '本机观察关系' in page.locator('.lan-map-panel').inner_text()
 # Live cache updates enrich an active scan by IP, and the baseline stays quiet.
 def request():
  return page.evaluate("window.__msgs.filter(m=>m.type==='lan-neighbors').at(-1)")
 def neighbor_reply(req, rows):
  emit(page,{'type':'lan-neighbors-result','request':req['request'],'ok':True,'snapshot':{
   'localIp':req['localIp'],'gateways':[],'neighbors':rows,'capturedAt':'2026-10-29T12:10:00+08:00'}})
 first=request()
 assert first['localIp']=='192.168.10.21'
 cached={'ip':'192.168.10.22','mac':'00-11-32-CC-DD-22','kind':'dynamic'}
 neighbor_reply(first,[cached])
 assert page.locator('.lan-map-node').count()==2
 assert 'Synology' in page.locator('.lan-map-node').first.inner_text()
 assert 'Synology' in page.locator('.lan-device-card').first.inner_text()
 assert page.locator('.tm-unfamiliar').count()==0
 page.locator('[data-action="map-pause"]').click()
 neighbor_reply(first,[])
 assert '已暂停' in page.locator('.tm-status').inner_text()
 page.locator('[data-action="map-pause"]').click()
 second=request()
 assert second['request']!=first['request']
 neighbor_reply(second,[{**cached,'mac':'02-AA-BB-CC-DD-99'}])
 assert '新设备接入 · MAC 变化' in page.locator('[data-map="events"]').inner_text()
 assert page.locator('.tm-unfamiliar').count()==1
 page.locator('.lan-map-node').first.click()
 assert page.locator('.lan-device-card.expanded').count()==1
 inspector=page.locator('.tm-inspector')
 inspector.locator('[data-action="lan-device-known"]').click()
 assert page.locator('.tm-unfamiliar').count()==0
 inspector.locator('[data-action="lan-device-services"]').click()
 probe=page.evaluate('window.__msgs.at(-1)')
 assert (probe['type'],probe['ip'],probe['localIp'])==('lan-probe-services','192.168.10.22','192.168.10.21')
 emit(page,{'type':'lan-probe-services-result','request':probe['request'],'ok':True,'ports':[22,5001,3389,23]})
 assert inspector.locator('.lan-peer-service').count()==3
 inspector.locator('[data-action="lan-device-open"][data-port="3389"]').click()
 rdp=page.evaluate('window.__msgs.at(-1)')
 assert (rdp['type'],rdp['port'])==('lan-open-service',3389)
 emit(page,{'type':'lan-open-service-result','request':rdp['request'],'ok':True})
 inspector.locator('[data-action="lan-device-wol"]').click()
 wol=page.evaluate('window.__msgs.at(-1)')
 assert (wol['type'],wol['mac'])==('lan-wol','02AABBCCDD99')
 emit(page,{'type':'lan-wol-result','request':wol['request'],'ok':True,'result':{'sent':2,'message':'唤醒包已发送'}})
 page.evaluate('document.documentElement.requestFullscreen=()=>Promise.resolve()')
 page.locator('[data-action="hud-open"]').click()
 assert page.locator('.live-hud').is_visible()
 assert page.locator('.sidebar').count()==0
 start=page.evaluate("window.__msgs.filter(m=>m.type==='radar-start').at(-1)")
 assert start['targets']==[]
 emit(page,{'type':'radar-state','running':True,'runId':18})
 page.keyboard.press('Escape')
 assert page.locator('.live-hud').count()==0
 assert page.evaluate('window.__msgs.at(-1).type')=='radar-stop'
 emit(page,{'type':'radar-state','running':False,'runId':19})
 page.locator('[data-action="lan-view-list"]').click()
 assert page.locator('.lan-map-panel').count()==0
 assert page.locator('.lan-device-card').count()==2
 # Narrow width: map and analyzer remain within content width.
 page.set_viewport_size({'width':420,'height':850})
 page.locator('[data-action="lan-view-map"]').click()
 assert page.locator('.lan-map-node').count()==2
 assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth+2'), 'horizontal overflow'
 assert not errors,errors
 b.close()
print('PASS: permission evidence, partial SMB read, live bridge request and observed LAN map + narrow screen')
