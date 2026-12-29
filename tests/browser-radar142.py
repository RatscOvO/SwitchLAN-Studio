"""UI+bridge regression for radar. All displayed samples are explicitly MOCK; not Windows network evidence."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import shutil
ROOT=Path(__file__).resolve().parents[1]
SNAP={'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'2026-10-29 MOCK','computerName':'LABPC',
 'activeUserSid':'S-1-5-21-1-2-3-1000','users':[],'shares':[],
 'interfaces':[{'name':'Ethernet','status':'Up','isVirtual':False,'speed':'1 Gbps','ipv4':[{'ip':'192.168.10.21','prefix':24}]}],
 'sessions':[],'firewallProfiles':[],'warnings':[]}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1460,'height':940},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(ROOT/'index.html').read_text('utf-8')
 scripts=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
 for f in scripts: html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html);page.add_style_tag(content=(ROOT/'assets/style.css').read_text('utf-8'))
 page.evaluate('window.__msgs=[];window.chrome={webview:{postMessage:m=>window.__msgs.push(m),addEventListener:(t,cb)=>{if(t==="message")window.__bridge=cb}}}')
 for f in scripts: page.add_script_tag(content=(ROOT/f).read_text('utf-8'))
 page.locator('[data-page="radar"]').click()
 assert '需要 Windows 实机连接' in page.locator('main').inner_text()
 assert page.locator('main').get_by_text('3 ms').count()==0
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'admin-result','ok':True,'operation':'admin-refresh','snapshot':SNAP,'managed':{'users':[],'shares':[]}})
 page.locator('[data-page="radar"]').click()
 page.locator('#radarName').fill('好友电脑')
 page.locator('#radarIp').fill('192.168.10.20')
 page.locator('#radarPort').fill('25565')
 page.locator('[data-action="radar-add"]').click()
 assert page.locator('.radar-target-row').count()==1
 page.locator('[data-action="radar-start"]').click()
 outgoing=page.evaluate('window.__msgs.at(-1)')
 assert outgoing['type']=='radar-start' and outgoing['targets'][0]['ip']=='192.168.10.20' and outgoing['targets'][0]['port']==25565
 assert outgoing['localIp']=='192.168.10.21' and outgoing['intervalMs']==2000
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-state','running':True,'runId':5})
 assert page.locator('[data-action="radar-stop"]').count()==1
 def sample(rtt,icmp='ok',tcp='ok',rate=2048):
  page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-sample','runId':5,'sample':{
   'capturedAt':'2026-10-29T03:10:00+08:00',
   'probes':[{'id':'192.168.10.20@25565','ip':'192.168.10.20','port':25565,'icmp':icmp,'icmpMs':rtt,'tcp':tcp,'tcpMs':4 if tcp=='ok' else None}],
   'traffic':{'receiveBps':rate,'sendBps':800,'adapterName':'Ethernet','status':'ok'}}})
 sample(3);sample(5);sample(None,'timeout','timeout')
 assert '50%' not in page.locator('#radarLiveView').inner_text() # actually 1/3 = 33%
 assert '33%' in page.locator('#radarLiveView').inner_text()
 assert 'KB/s' in page.locator('#radarLiveView').inner_text()
 assert page.locator('#radarLinePaths path').count()>=1
 page.screenshot(path=str(ROOT/'docs/preview-core142-radar-MOCK.png'),full_page=True)
 page.locator('[data-action="radar-stop"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='radar-stop'
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-state','running':False,'runId':6})
 # stale events ignored
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-sample','runId':5,'sample':{'probes':[]}})
 page.locator('[data-action="radar-listeners"]').click()
 assert page.evaluate('window.__msgs.at(-1).type')=='radar-listeners'
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-listeners-result','ok':True,'data':{'kind':'switchlan-local-tcp-listeners','schemaVersion':1,'readable':True,'truncated':False,'listeners':[
  {'ip':'0.0.0.0','port':445,'pid':4,'process':'System','category':'windows-system'},
  {'ip':'192.168.10.21','port':25565,'pid':1234,'process':'javaw','category':'application-unknown'}
 ],'warnings':[]}})
 assert 'Windows 系统' in page.locator('.radar-listener-list').inner_text()
 assert '应用 / 未确认' in page.locator('.radar-listener-list').inner_text()
 page.set_viewport_size({'width':420,'height':860})
 assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth + 3'), 'horizontal overflow'
 page.screenshot(path=str(ROOT/'docs/preview-core142-radar-narrow-MOCK.png'),full_page=True)
 assert not errors,errors
 b.close()
print('PASS: radar offline guard, native bridge requests, sample graph, traffic, stale-event guard, PID category, 420px view')
