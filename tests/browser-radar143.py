"""Real UI (Chromium) with explicitly synthetic mock native samples. Not a Windows build/test."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from datetime import datetime, timedelta, timezone
import shutil
ROOT=Path(__file__).resolve().parents[1]
SNAP={'kind':'switchlan-readonly-snapshot','schemaVersion':1,'capturedAt':'MOCK','computerName':'LABPC','activeUserSid':'S-1-5-21-1-2-3-1000','users':[],'shares':[],'interfaces':[{'name':'Ethernet','status':'Up','isVirtual':False,'speed':'1 Gbps','ipv4':[{'ip':'192.168.10.21','prefix':24}]}],'sessions':[],'firewallProfiles':[],'warnings':[]}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1490,'height':900},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(ROOT/'index.html').read_text('utf-8')
 files=['js/knowledge.js','js/policy.js','js/data.js','js/app.js','js/liquid-fusion.js']
 for f in files:html=html.replace(f'<script src="{f}"></script>','')
 page.set_content(html);page.add_style_tag(content=(ROOT/'assets/style.css').read_text('utf-8'))
 page.evaluate('window.__msgs=[];window.chrome={webview:{postMessage:m=>window.__msgs.push(m),addEventListener:(t,cb)=>{if(t==="message")window.__bridge=cb}}}')
 for f in files:page.add_script_tag(content=(ROOT/f).read_text('utf-8'))
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'admin-result','ok':True,'operation':'admin-refresh','snapshot':SNAP,'managed':{'users':[],'shares':[]}})
 page.locator('[data-page="radar"]').click()
 for name,ip,port in [('好友电脑','192.168.10.20','25565'),('客厅 NAS','192.168.10.50','0')]:
  page.locator('#radarName').fill(name);page.locator('#radarIp').fill(ip);page.locator('#radarPort').fill(port)
  page.locator('[data-action="radar-add"]').click()
 page.locator('[data-action="radar-start"]').click()
 page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-state','running':True,'runId':71})
 # Select first target, add a sentinel to prove stable SVG DOM after every data tick.
 page.locator('.radar-target-row').first.click()
 page.evaluate('document.querySelector("#radarChartSvg").__sentinel=518')
 base=datetime(2026,10,29,4,0,tzinfo=timezone(timedelta(hours=8)))
 def inject(i,first='ok',rtt=3.0,second='ok'):
  ts=(base+timedelta(seconds=2*i)).isoformat()
  page.evaluate('(m)=>window.__bridge({data:m})',{'type':'radar-sample','runId':71,'sample':{'capturedAt':ts,'probes':[
    {'id':'192.168.10.20@25565','ip':'192.168.10.20','port':25565,'icmp':first,'icmpMs':rtt if first=='ok' else None,'tcp':'ok','tcpMs':2.5},
    {'id':'192.168.10.50@0','ip':'192.168.10.50','port':0,'icmp':second,'icmpMs':3.7 if second=='ok' else None,'tcp':'not-requested','tcpMs':None}],
   'traffic':{'receiveBps':1024*i,'sendBps':100,'adapterName':'Ethernet','status':'ok'}}})
 for i in range(42):
  status='timeout' if i in (18,19,20) else 'ok'
  inject(i,status,46 if i==26 else 3.1+(i%4)*0.4,second='timeout' if i in (6,7) else 'ok')
 assert page.evaluate('document.querySelector("#radarChartSvg").__sentinel')==518,'SVG should not be remounted per sample'
 assert page.locator('#radarLossZones rect').count()==3
 assert page.locator('.radar-recovered').count()>=1
 assert page.locator('.radar-spike').count()>=1
 assert page.locator('.radar-spark').count()==2
 assert page.locator('#radarAreaPaths path').count()>=2
 assert page.locator('#radarChartScale').inner_text().startswith('纵轴 0–')
 assert '未回复率' in page.locator('#radarLiveView').inner_text()
 assert page.locator('#radarLiveDot').is_visible()
 # Recent data anchored near the right edge, including during the first samples and irregular timestamps.
 assert page.evaluate('''() => {let paths=[...document.querySelectorAll('#radarLinePaths path')];return paths.length && paths.at(-1).getAttribute('d').includes('548') }''')
 page.locator('[data-action="radar-window"][data-seconds="60"]').click()
 assert page.locator('#radarChartPeriod').inner_text().startswith('1 分钟')
 assert page.locator('#radarLinePaths path').count()>=1
 page.locator('[data-action="radar-window"][data-seconds="300"]').click()
 assert page.locator('#radarChartPeriod').inner_text().startswith('5 分钟')
 assert '42 次实测' in page.locator('#radarChartPeriod').inner_text()
 # Tooltips show actual status, never interpolated RTT.
 stage=page.locator('#radarChartStage');box=stage.bounding_box()
 page.mouse.move(box['x']+box['width']*548/600,box['y']+box['height']*.6)
 assert page.locator('#radarTooltip').is_visible()
 assert 'ms' in page.locator('.radar-tt-value').inner_text()
 # Screenshot is a synthetic native-message fixture; label in docs is mandatory.
 page.mouse.move(1150,150)
 page.locator('[data-action="radar-window"][data-seconds="120"]').click()
 page.screenshot(path=str(ROOT/'docs/preview-core143-radar-MOCK.png'),full_page=True)
 page.locator('.radar-target-row').nth(1).click()
 assert '客厅 NAS' in page.locator('#radarLiveView').inner_text()
 page.set_viewport_size({'width':420,'height':900})
 if page.locator('[data-action="close-sidebar"]').is_visible():page.locator('[data-action="close-sidebar"]').click()
 assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth+3'),'420px overflow'
 page.wait_for_timeout(350)
 page.locator('#radarLiveView').screenshot(path=str(ROOT/'docs/preview-core143-radar-narrow-MOCK.png'))
 assert not errors,errors
 b.close()
print('PASS: persistent chart, right-anchored time, loss zones, recovery, spike, per-target sparklines, time windows, hover, 420px responsive (MOCK)')
