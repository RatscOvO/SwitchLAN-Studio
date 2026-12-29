(function(){
'use strict';

function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function attr(v){return esc(v);}

function maskIp(ip){
 if(!ip)return '未获取';
 const p=String(ip).split('.');
 return p.length===4?`${p[0]}.${p[1]}.*.*`:String(ip).slice(0,12)+'…';
}

function fmtMs(ms){
 if(ms===null||ms===undefined||!Number.isFinite(Number(ms)))return '—';
 const n=Number(ms);
 return (n<10?n.toFixed(1):Math.round(n*10)/10)+' ms';
}

function latencyTier(ms){
 if(ms===null||ms===undefined||!Number.isFinite(Number(ms)))return 'dead';
 const n=Number(ms);
 if(n<=22)return 'fast';
 if(n<=55)return 'good';
 if(n<=110)return 'mid';
 return 'slow';
}

function rankBadge(index,reachable){
 if(!reachable)return '<span class="tb-rank is-dead">×</span>';
 if(index===0)return '<span class="tb-rank is-gold" title="第 1 名 · 实测最快">1</span>';
 if(index===1)return '<span class="tb-rank is-silver" title="第 2 名">2</span>';
 if(index===2)return '<span class="tb-rank is-bronze" title="第 3 名">3</span>';
 return `<span class="tb-rank">${index+1}</span>`;
}

function createInitialState(){
 return {
  tab:'diag', // 'diag' | 'dns' | 'tools'
  adapters:[],
  selectedAdapter:'',
  busyKind:'', // '' | 'diag' | 'dns' | 'trace' | 'probe' | 'apply'
  progress:{percent:0,label:''},
  diag:null,
  diagLiveSteps:[],
  dnsScope:'auto', // 'auto' | 'domestic' | 'all'
  dnsFilter:'all', // 'all' | 'nearby' | 'domestic' | 'global' | 'current'
  dnsCustomInput:'',
  dnsReport:null,
  dnsPickPrimary:'',
  dnsPickSecondary:'',
  showPublicIp:false,
  traceTarget:'223.5.5.5',
  traceMaxHops:16,
  traceHops:[],
  traceReport:null,
  probeHost:'www.baidu.com',
  probePort:'443',
  probeReport:null,
  lastNotice:'',
  lastError:''
 };
}

function currentAdapter(tb,snapshot){
 const list=tb.adapters||[];
 if(list.length){
  return list.find(a=>a.Name===tb.selectedAdapter||a.name===tb.selectedAdapter)||list[0];
 }
 // Fallback to snapshot interfaces when overview hasn't loaded yet
 const sn=(snapshot?.interfaces||[]).find(i=>(i.ipv4||[]).length);
 if(!sn)return null;
 return {
  Name:sn.name||'当前网卡',
  Description:sn.description||sn.profile||'',
  InterfaceIndex:0,
  SpeedMbps:0,
  Mac:'',
  Ipv4:sn.ipv4?.[0]?.ip||'',
  SubnetMask:'',
  Gateway:'',
  DnsServers:[],
  IsDhcpEnabled:true,
  HasGateway:true
 };
}

function normAdapter(a){
 if(!a)return null;
 return {
  name:a.Name??a.name??'',
  description:a.Description??a.description??'',
  interfaceIndex:a.InterfaceIndex??a.interfaceIndex??0,
  status:a.Status??a.status??'Up',
  type:a.Type??a.type??'',
  speedMbps:a.SpeedMbps??a.speedMbps??0,
  mac:a.Mac??a.mac??'',
  ipv4:a.Ipv4??a.ipv4??'',
  subnetMask:a.SubnetMask??a.subnetMask??'',
  gateway:a.Gateway??a.gateway??'',
  dnsServers:a.DnsServers??a.dnsServers??[],
  isDhcpEnabled:a.IsDhcpEnabled??a.isDhcpEnabled??false,
  hasGateway:a.HasGateway??a.hasGateway??false
 };
}

function renderGauge(tb){
 const report=tb.diag;
 const busy=tb.busyKind==='diag';
 const score=report?Math.max(0,Math.min(100,Number(report.Score??report.score??0))):null;
 const grade=report?(report.Grade??report.grade??'good'):(busy?'scanning':'idle');
 const r=46, c=2*Math.PI*r;
 const dashOffset=score!==null?c*(1-score/100):c*0.28;
 const label=busy?'诊断中':score!==null?(grade==='excellent'?'极佳':grade==='good'?'良好':grade==='degraded'?'有瓶颈':'需修复'):'待体检';
 return `<div class="tb-gauge is-${attr(grade)}" aria-label="网络健康评分">
  <svg viewBox="0 0 116 116" class="tb-gauge-svg" aria-hidden="true">
   <defs>
    <linearGradient id="tbGaugeGradOk" x1="0%" y1="0%" x2="100%" y2="100%">
     <stop offset="0%" stop-color="#38bdf8"/><stop offset="52%" stop-color="#2dd4bf"/><stop offset="100%" stop-color="#34d399"/>
    </linearGradient>
    <linearGradient id="tbGaugeGradWarn" x1="0%" y1="0%" x2="100%" y2="100%">
     <stop offset="0%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#fb923c"/>
    </linearGradient>
    <linearGradient id="tbGaugeGradBad" x1="0%" y1="0%" x2="100%" y2="100%">
     <stop offset="0%" stop-color="#fb7185"/><stop offset="100%" stop-color="#f43f5e"/>
    </linearGradient>
    <linearGradient id="tbGaugeGradIdle" x1="0%" y1="0%" x2="100%" y2="100%">
     <stop offset="0%" stop-color="#60a5fa"/><stop offset="100%" stop-color="#a78bfa"/>
    </linearGradient>
   </defs>
   <circle class="tb-gauge-track" cx="58" cy="58" r="${r}"/>
   <circle class="tb-gauge-ring" cx="58" cy="58" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"/>
  </svg>
  <div class="tb-gauge-core">
   <strong>${busy?`${tb.progress.percent||15}%`:score!==null?score:'—'}</strong>
   <span>${esc(label)}</span>
  </div>
 </div>`;
}

function renderPipeline(tb,icon){
 const defs=[
  {id:'adapter',label:'本机网卡',ico:'monitor'},
  {id:'gateway',label:'默认网关',ico:'router'},
  {id:'dns',label:'DNS 解析',ico:'globe'},
  {id:'internet',label:'外网连通',ico:'zap'},
  {id:'env',label:'代理与环境',ico:'shield-check'}
 ];
 const sourceSteps=tb.diag?(tb.diag.Steps??tb.diag.steps??[]):(tb.diagLiveSteps||[]);
 const byId=new Map(sourceSteps.map(s=>[s.Id??s.id,s]));
 const rootStep=tb.diag?(tb.diag.RootCauseStep??tb.diag.rootCauseStep??'none'):'none';

 return `<div class="tb-pipeline" role="list" aria-label="五层网络链路体检图">
  ${defs.map((d,idx)=>{
   const st=byId.get(d.id);
   const status=st?(st.Status??st.status??'info'):(tb.busyKind==='diag'?'pending':'idle');
   const ms=st?(st.LatencyMs??st.latencyMs):null;
   const isRoot=rootStep===d.id&&(status==='fail'||status==='warn');
   const chipText=status==='ok'?(ms!==null?fmtMs(ms):'正常'):status==='warn'?(ms!==null?fmtMs(ms):'注意'):status==='fail'?'异常阻塞':status==='pending'?'检测中…':'待检测';
   return `${idx>0?`<div class="tb-pipe-link is-${attr(status)}" aria-hidden="true"><span></span></div>`:''}
    <div class="tb-pipe-node is-${attr(status)}${isRoot?' is-root':''}" role="listitem">
     ${isRoot?'<em class="tb-root-tag">定位故障点</em>':''}
     <div class="tb-pipe-ico">${icon(d.ico,19)}</div>
     <strong>${esc(d.label)}</strong>
     <small>${esc(chipText)}</small>
    </div>`;
  }).join('')}
 </div>`;
}

function renderDiagTab(tb,ctx){
 const {icon,elButton,badge,desktop}=ctx;
 const report=tb.diag;
 const steps=report?(report.Steps??report.steps??[]):(tb.diagLiveSteps||[]);
 const actions=report?(report.Actions??report.actions??[]):[];
 const busy=tb.busyKind==='diag';

 return `<section class="panel tb-panel tb-diag-stage">
  <div class="tb-section-head">
   <div>
    <h2>${icon('activity',18)} 全链路五层定位诊断</h2>
    <p class="muted small">从本机网卡、默认网关、DNS 真实解析、外网 TCP 握手到 Windows 系统代理逐层排查，秒级锁定根因。</p>
   </div>
   <div class="tb-head-tools">
    ${report?`<span class="badge blue">耗时 ${report.DurationMs??report.durationMs??0} ms · ${esc(report.CapturedAt??report.capturedAt??'')}</span>`:''}
    ${report?elButton(icon('copy',14)+' 复制诊断报告','toolbox-copy-diag','btn tiny ghost'):''}
   </div>
  </div>

  ${busy?`<div class="tb-progress-box">
   <div class="tb-progress-head"><span>${esc(tb.progress.label||'正在逐层体检网络链路…')}</span><strong>${tb.progress.percent||0}%</strong></div>
   <div class="lan-progress"><div class="lan-progress-bar" style="width:${Math.max(8,tb.progress.percent||0)}%"></div></div>
  </div>`:''}

  ${renderPipeline(tb,icon)}

  ${report?`<div class="tb-verdict is-${attr(report.Grade??report.grade??'good')}">
   <div class="tb-verdict-copy">
    <div class="tb-verdict-title">
     ${badge((report.Grade??report.grade)==='excellent'?'链路健康':(report.Grade??report.grade)==='good'?'轻度可优化':(report.Grade??report.grade)==='degraded'?'存在瓶颈':'发现故障',
       (report.Grade??report.grade)==='excellent'?'green':(report.Grade??report.grade)==='broken'?'amber':'blue')}
     <strong>${esc(report.Headline??report.headline??'')}</strong>
    </div>
    <p>${esc(report.RootCause??report.rootCause??'')}</p>
   </div>
   ${actions.length?`<div class="tb-verdict-actions">
    ${actions.map(a=>elButton(esc(a.Label??a.label??''),a.TargetAction??a.targetAction??'',(a.Severity??a.severity)==='high'?'btn primary tiny':'btn ghost tiny',`title="${attr(a.Description??a.description??'')}"`)).join('')}
   </div>`:''}
  </div>`:`<div class="tb-empty-cta">
   <div class="tb-empty-orb">${icon('compass',26)}</div>
   <div>
    <strong>准备好一键体检当前网络了吗？</strong>
    <p class="muted small">${desktop?'点击上方「一键定位网络问题」，将在 3–5 秒内完成本机到互联网的全链路无损探测（无需管理员权限）。':'当前为浏览器预览模式；在 Windows 桌面端中运行将执行真实原生网络诊断。'}</p>
   </div>
   ${elButton(icon('zap',15)+' 立即开始诊断','toolbox-diag-run','btn primary',tb.busyKind?'disabled':'')}
  </div>`}

  ${steps.length?`<div class="tb-diag-grid">
   ${steps.map(st=>{
    const status=st.Status??st.status??'info';
    const label=st.Label??st.label??'';
    const summary=st.Summary??st.summary??'';
    const detail=st.Detail??st.detail??'';
    const ms=st.LatencyMs??st.latencyMs;
    const tone=status==='ok'?'green':status==='warn'?'amber':status==='fail'?'red':'neutral';
    const stText=status==='ok'?'通过':status==='warn'?'建议优化':status==='fail'?'故障定位':'信息';
    return `<article class="tb-diag-card is-${attr(status)}">
     <div class="tb-diag-card-top">
      <strong>${esc(label)}</strong>
      <div class="tb-diag-meta">
       ${ms!==null&&ms!==undefined?`<span class="mono tb-ms-chip is-${latencyTier(ms)}">${fmtMs(ms)}</span>`:''}
       ${badge(stText,tone)}
      </div>
     </div>
     <div class="tb-diag-summary">${esc(summary)}</div>
     <p class="tb-diag-detail">${esc(detail)}</p>
    </article>`;
   }).join('')}
  </div>`:''}
 </section>`;
}

function renderDnsTab(tb,ctx,adapter){
 const {icon,elButton,badge,desktop}=ctx;
 const report=tb.dnsReport;
 const loc=report?(report.Location??report.location):null;
 const rows=report?(report.Results??report.results??[]):[];
 const recP=report?(report.RecommendedPrimary??report.recommendedPrimary):null;
 const recS=report?(report.RecommendedSecondary??report.recommendedSecondary):null;
 const curBestMs=report?(report.CurrentBestMs??report.currentBestMs):null;
 const speedupMs=report?(report.SpeedupMs??report.speedupMs):null;
 const speedupPct=report?(report.SpeedupPercent??report.speedupPercent):null;
 const busy=tb.busyKind==='dns';
 const applying=tb.busyKind==='apply';

 const filtered=rows.filter(r=>{
  const cat=r.Category??r.category??'';
  const near=!!(r.NearbyRecommended??r.nearbyRecommended);
  const isCur=!!(r.IsCurrent??r.isCurrent);
  if(tb.dnsFilter==='nearby')return near;
  if(tb.dnsFilter==='domestic')return cat==='domestic'||cat==='nearby';
  if(tb.dnsFilter==='global')return cat==='global';
  if(tb.dnsFilter==='current')return isCur||cat==='custom';
  return true;
 });

 const reachableTimes=rows.map(r=>r.AvgMs??r.avgMs).filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v)));
 const maxMs=Math.max(80,...reachableTimes);

 const pickedP=tb.dnsPickPrimary||(recP?(recP.Ip??recP.ip):'');
 const pickedS=tb.dnsPickSecondary||(recS?(recS.Ip??recS.ip):'');
 const pickedPRow=rows.find(r=>(r.Ip??r.ip)===pickedP)||recP;
 const pickedSRow=rows.find(r=>(r.Ip??r.ip)===pickedS)||recS;

 return `<section class="panel tb-panel tb-dns-controls">
  <div class="tb-section-head">
   <div>
    <h2>${icon('globe',18)} 定位扫描附近极速 DNS</h2>
    <p class="muted small">自动识别当前城市与运营商，构造真实 RFC 1035 UDP/53 域名解析报文并发测速（绕开系统缓存），精选延迟最低的 DNS 一键应用到 Windows 网卡。</p>
   </div>
   <div class="tb-head-tools">
    ${elButton(icon('rotate',14)+' 恢复自动获取 (DHCP)','toolbox-dns-reset','btn tiny ghost',(!desktop||!!tb.busyKind||!adapter)?'disabled':'')}
   </div>
  </div>

  <div class="tb-dns-bar">
   <div class="tb-dns-bar-group">
    <label class="tb-inline-label">扫描范围</label>
    <div class="tb-scope-pills">
     ${[['auto','定位附近 + 全部'],['domestic','定位附近 + 国内 BGP'],['all','国内 + 全球 Anycast']].map(([k,lbl])=>
       `<button type="button" class="btn tiny ${tb.dnsScope===k?'primary':'ghost'}" data-action="toolbox-dns-scope" data-scope="${k}" ${busy?'disabled':''}>${esc(lbl)}</button>`
     ).join('')}
    </div>
   </div>
   <div class="tb-dns-bar-custom">
    <input id="tbDnsCustom" type="text" value="${attr(tb.dnsCustomInput||'')}" placeholder="可选：追加自定义 DNS IP，逗号分隔（如 114.114.115.115）" ${busy?'disabled':''}/>
    ${elButton(icon('zap',15)+(busy?' 正在定位测速…':' 定位并扫描附近 DNS'),'toolbox-dns-scan','btn primary',tb.busyKind?'disabled':'')}
   </div>
  </div>

  ${busy?`<div class="tb-progress-box">
   <div class="tb-progress-head"><span>${esc(tb.progress.label||'正在定位并并发测速附近 DNS…')}</span><strong>${tb.progress.percent||0}%</strong></div>
   <div class="lan-progress"><div class="lan-progress-bar" style="width:${Math.max(10,tb.progress.percent||0)}%"></div></div>
  </div>`:''}
 </section>

 ${report?`<div class="tb-dns-showcase">
  <article class="panel tb-panel tb-geo-card">
   <div class="tb-card-eyebrow">${icon('map-pin',14)} 当前网络定位与现用 DNS 基准</div>
   <div class="tb-geo-main">
    <div class="tb-geo-city">${esc(loc?(loc.City||loc.Region||loc.Country):'本地网络')}</div>
    <div class="tb-geo-badges">
     ${loc?.Region?badge(loc.Region,'blue'):''}
     ${loc?.Isp?badge(loc.Isp,'green'):''}
     ${loc?.Resolved?badge('定位源: '+(loc.Source||'自动'),'neutral'):badge('离线推断模式','amber')}
    </div>
   </div>
   <div class="tb-geo-facts">
    <div><span>目标网卡</span><strong>${esc(adapter?.name||'未检测到')}</strong></div>
    <div><span>现用 DNS</span><strong class="mono">${esc((adapter?.dnsServers||[]).join(' / ')||'自动获取 (DHCP)')}</strong></div>
    <div><span>现用解析耗时</span><strong>${curBestMs!==null&&curBestMs!==undefined?fmtMs(curBestMs):'未测得'}</strong></div>
    <div><span>公网出口 IP</span><strong class="mono">${esc(loc?.PublicIp?(tb.showPublicIp?loc.PublicIp:maskIp(loc.PublicIp)):'未获取')}
     ${loc?.PublicIp?`<button type="button" class="tb-micro-link" data-action="toolbox-toggle-pubip">${tb.showPublicIp?'隐藏':'显示'}</button>`:''}
    </strong></div>
   </div>
   ${loc?.Note?`<p class="tb-geo-note">${esc(loc.Note)}</p>`:''}
  </article>

  <article class="panel tb-panel tb-winner-card">
   <div class="tb-winner-aurora" aria-hidden="true"></div>
   <div class="tb-card-eyebrow">${icon('sparkles',14)} 实测最优 DNS 方案 ${speedupPct?`<span class="tb-speedup-pill">预计提速 ${speedupPct}% · 省 ${fmtMs(speedupMs)}</span>`:''}</div>
   ${pickedP?`<div class="tb-winner-pair">
    <div class="tb-winner-slot is-primary">
     <small>首选 DNS（主解析）</small>
     <strong class="mono">${esc(pickedP)}</strong>
     <span>${esc(pickedPRow?(pickedPRow.Name??pickedPRow.name??'自定义'):'已选')} · <b>${pickedPRow?fmtMs(pickedPRow.AvgMs??pickedPRow.avgMs):'—'}</b></span>
    </div>
    <div class="tb-winner-slot is-secondary">
     <small>备选 DNS（热备容灾）</small>
     <strong class="mono">${esc(pickedS||'不设置（单 DNS）')}</strong>
     <span>${esc(pickedSRow?(pickedSRow.Name??pickedSRow.name??''):'可在下方列表点选搭配')}${pickedSRow&& (pickedSRow.AvgMs??pickedSRow.avgMs)!=null?` · <b>${fmtMs(pickedSRow.AvgMs??pickedSRow.avgMs)}</b>`:''}</span>
    </div>
   </div>
   <div class="tb-winner-actions">
    ${elButton(icon('check',16)+(applying?' 正在应用并核验…':' 一键应用此 DNS 方案'),'toolbox-dns-apply','btn primary',(!desktop||!!tb.busyKind||!adapter)?'disabled':'')}
    ${recP&&(pickedP!==(recP.Ip??recP.ip)||pickedS!==(recS?.Ip??recS?.ip??''))?elButton('还原最快推荐','toolbox-dns-pick-best','btn ghost tiny'):''}
   </div>
   <p class="tb-winner-hint">${icon('shield-check',13)} 将通过 Windows UAC 提权仅修改所选网卡的 IPv4 DNS，自动刷新系统 DNS 缓存并二次核验生效，随时可一键恢复 DHCP。</p>`
   :`<p class="muted">本次扫描未找到可达的 DNS 服务器，请检查网络连接后重试。</p>`}
  </article>
 </div>

 <section class="panel tb-panel tb-dns-board">
  <div class="tb-board-head">
   <div>
    <h3>DNS 真实解析速度排行榜 <small class="muted">（共测速 ${rows.length} 个节点 · 用时 ${report.DurationMs??report.durationMs??0} ms）</small></h3>
   </div>
   <div class="tb-dns-filters" role="tablist" aria-label="筛选 DNS 分类">
    ${[['all','全部 ('+rows.length+')'],['nearby','附近推荐'],['domestic','国内 BGP'],['global','全球 Anycast'],['current','当前 / 自定义']].map(([k,lbl])=>
      `<button type="button" class="lan-filter tb-pill${tb.dnsFilter===k?' active':''}" data-action="toolbox-dns-filter" data-filter="${k}">${esc(lbl)}</button>`
    ).join('')}
   </div>
  </div>

  <div class="tb-dns-list">
   ${filtered.length?filtered.map(r=>{
    const ip=r.Ip??r.ip??'';
    const globalIdx=rows.indexOf(r);
    const reach=!!(r.Reachable??r.reachable);
    const avg=r.AvgMs??r.avgMs;
    const min=r.MinMs??r.minMs;
    const rate=r.SuccessRate??r.successRate??0;
    const tier=reach?latencyTier(avg):'dead';
    const barPct=reach&&avg!=null?Math.max(12,Math.min(100,Math.round(100-(avg/maxMs)*76))):6;
    const isP=pickedP===ip, isS=pickedS===ip;
    return `<div class="tb-dns-row is-${tier}${isP?' is-picked-primary':isS?' is-picked-secondary':''}">
     <div class="tb-dns-rank">${rankBadge(globalIdx,reach)}</div>
     <div class="tb-dns-identity">
      <div class="tb-dns-name-line">
       <strong>${esc(r.Name??r.name??ip)}</strong>
       ${(r.NearbyRecommended??r.nearbyRecommended)?'<span class="tb-mini-tag is-near">附近推荐</span>':''}
       ${(r.IsCurrent??r.isCurrent)?'<span class="tb-mini-tag is-cur">当前使用</span>':''}
       ${(r.Tag??r.tag)&&!(r.IsCurrent??r.isCurrent)?`<span class="tb-mini-tag">${esc(r.Tag??r.tag)}</span>`:''}
      </div>
      <div class="tb-dns-sub">
       <code class="mono">${esc(ip)}</code>
       <span>· ${esc(r.Region??r.region??'')}</span>
       ${(r.SampleAnswer??r.sampleAnswer)?`<span class="mono">· 解析 ${esc(r.SampleAnswer??r.sampleAnswer)}</span>`:''}
      </div>
     </div>
     <div class="tb-dns-meter">
      <div class="tb-meter-top">
       <strong class="mono is-${tier}">${reach?fmtMs(avg):'超时'}</strong>
       <small>${reach?`最低 ${fmtMs(min)} · 成功率 ${rate}%`:'UDP/53 无响应'}</small>
      </div>
      <div class="tb-meter-track"><div class="tb-meter-fill is-${tier}" style="width:${barPct}%"></div></div>
     </div>
     <div class="tb-dns-row-actions">
      ${reach?`<button type="button" class="btn tiny ${isP?'primary':'ghost'}" data-action="toolbox-dns-select" data-role="primary" data-ip="${attr(ip)}">${isP?'已选为主':'设为主选'}</button>
       <button type="button" class="btn tiny ${isS?'primary':'ghost'}" data-action="toolbox-dns-select" data-role="secondary" data-ip="${attr(ip)}">${isS?'已选为备':'设为备选'}</button>`:`<span class="badge neutral">不可用</span>`}
     </div>
    </div>`;
   }).join(''):'<div class="empty">当前筛选分类下暂无 DNS 节点，可切换「全部」查看。</div>'}
  </div>
 </section>`
 :`<section class="panel tb-panel tb-dns-placeholder">
  <div class="tb-empty-cta">
   <div class="tb-empty-orb is-dns">${icon('globe',26)}</div>
   <div>
    <strong>一键根据定位找出附近解析最快的 DNS</strong>
    <p class="muted small">点击上方「定位并扫描附近 DNS」，程序将自动识别您所在的城市与宽带运营商（电信 / 联通 / 移动 / 教育网），并发测试本机现用 DNS、附近省级运营商 DNS、国内 BGP 公共 DNS 与全球 Anycast 节点，并以毫秒级真实 UDP/53 耗时排行。</p>
   </div>
   ${elButton(icon('zap',15)+' 立即定位并扫描 DNS','toolbox-dns-scan','btn primary',tb.busyKind?'disabled':'')}
  </div>
 </section>`}`;
}

function renderToolsTab(tb,ctx,adapter){
 const {icon,elButton,badge,desktop}=ctx;
 const adapters=(tb.adapters||[]).map(normAdapter).filter(Boolean);
 const traceHops=tb.traceReport?(tb.traceReport.Hops??tb.traceReport.hops??[]):(tb.traceHops||[]);
 const probe=tb.probeReport;
 const tracing=tb.busyKind==='trace';
 const probing=tb.busyKind==='probe';
 const gw=adapter?.gateway||'192.168.1.1';

 return `<div class="tb-quick-strip">
  <button type="button" class="tb-quick-card" data-action="toolbox-flush-dns" ${!desktop?'disabled':''}>
   <div class="tb-quick-ico is-sky">${icon('rotate',20)}</div>
   <div><strong>刷新 DNS 缓存</strong><small>免提权清理 Windows 过期解析记录</small></div>
  </button>
  <button type="button" class="tb-quick-card" data-action="toolbox-open-proxy" ${!desktop?'disabled':''}>
   <div class="tb-quick-ico is-peach">${icon('shield-check',20)}</div>
   <div><strong>检查系统代理</strong><small>直达 Windows 代理页排查代理黑洞</small></div>
  </button>
  <button type="button" class="tb-quick-card" data-action="toolbox-jump-lan">
   <div class="tb-quick-ico is-mint">${icon('wifi',20)}</div>
   <div><strong>局域网拓扑扫描</strong><small>前往发现同网段设备与共享状态</small></div>
  </button>
  <button type="button" class="tb-quick-card" data-action="toolbox-jump-radar">
   <div class="tb-quick-ico is-lav">${icon('activity',20)}</div>
   <div><strong>持续波形雷达</strong><small>长期监控网关或游戏服务器抖动</small></div>
  </button>
 </div>

 <div class="tb-tools-split">
  <section class="panel tb-panel">
   <div class="tb-section-head">
    <div>
     <h2>${icon('search',18)} 域名 / IP / 端口综合探测</h2>
     <p class="muted small">一次测定 DNS 解析耗时、4 次 ICMP 延迟与抖动、以及指定 TCP 端口握手耗时。</p>
    </div>
   </div>
   <div class="tb-tool-presets">
    ${[[gw,'80','默认网关'],['www.baidu.com','443','百度 :443'],['github.com','443','GitHub :443'],['1.1.1.1','443','Cloudflare :443'],['store.steampowered.com','443','Steam :443']].map(([h,p,lbl])=>
      `<button type="button" class="btn tiny ghost" data-action="toolbox-probe-preset" data-host="${attr(h)}" data-port="${attr(p)}">${esc(lbl)}</button>`
    ).join('')}
   </div>
   <div class="tb-tool-form">
    <input id="tbProbeHost" type="text" value="${attr(tb.probeHost||'')}" placeholder="输入域名或 IP，如 github.com" ${probing?'disabled':''}/>
    <input id="tbProbePort" type="number" min="1" max="65535" value="${attr(tb.probePort||'')}" placeholder="端口(可选)" class="tb-port-input" ${probing?'disabled':''}/>
    ${elButton(icon('zap',14)+(probing?' 探测中…':' 开始探测'),'toolbox-probe-run','btn primary',tb.busyKind?'disabled':'')}
   </div>
   ${probe?`<div class="tb-probe-result">
    <div class="tb-probe-summary">${esc(probe.Summary??probe.summary??'')}</div>
    <div class="tb-probe-metrics">
     <div class="tb-metric-box"><small>DNS 解析</small><strong>${(probe.DnsOk??probe.dnsOk)?fmtMs(probe.DnsMs??probe.dnsMs):'失败'}</strong><span class="mono">${esc((probe.ResolvedIps??probe.resolvedIps??[]).slice(0,2).join(', ')||'—')}</span></div>
     <div class="tb-metric-box"><small>ICMP 平均 / 抖动</small><strong>${fmtMs(probe.PingAvgMs??probe.pingAvgMs)}</strong><span>抖动 ${fmtMs(probe.PingJitterMs??probe.pingJitterMs)} · 成功 ${probe.PingReceived??probe.pingReceived??0}/${probe.PingSent??probe.pingSent??4}</span></div>
     <div class="tb-metric-box"><small>TCP ${(probe.TcpPort??probe.tcpPort)?':'+(probe.TcpPort??probe.tcpPort):'端口'}</small><strong>${(probe.TcpOpen??probe.tcpOpen)===true?fmtMs(probe.TcpMs??probe.tcpMs):(probe.TcpOpen??probe.tcpOpen)===false?'未连通':'未指定'}</strong><span>${(probe.TcpOpen??probe.tcpOpen)===true?'端口握手正常':(probe.TcpOpen??probe.tcpOpen)===false?'超时或被拒绝':'填写端口可测握手'}</span></div>
    </div>
   </div>`:'<p class="muted small tb-tool-tip">提示：若某网站“能解析 IP 且 Ping 不通，但 TCP 443 握手正常”，说明只是服务器禁了 Ping，服务本身完全正常。</p>'}
  </section>

  <section class="panel tb-panel">
   <div class="tb-section-head">
    <div>
     <h2>${icon('route',18)} 可视化路由追踪（Traceroute）</h2>
     <p class="muted small">逐跳探测数据包经过的路由器与运营商节点，一眼定位延迟激增或丢包的具体跳点。</p>
    </div>
   </div>
   <div class="tb-tool-presets">
    ${[['223.5.5.5','阿里 DNS'],['119.29.29.29','腾讯 DNS'],['1.1.1.1','Cloudflare'],['www.baidu.com','百度']].map(([t,lbl])=>
      `<button type="button" class="btn tiny ghost" data-action="toolbox-trace-preset" data-target="${attr(t)}">${esc(lbl)}</button>`
    ).join('')}
   </div>
   <div class="tb-tool-form">
    <input id="tbTraceTarget" type="text" value="${attr(tb.traceTarget||'')}" placeholder="目标 IP 或域名，如 223.5.5.5" ${tracing?'disabled':''}/>
    <select id="tbTraceHops" class="tb-port-input" ${tracing?'disabled':''}>
     ${[12,16,20].map(n=>`<option value="${n}" ${Number(tb.traceMaxHops)===n?'selected':''}>最多 ${n} 跳</option>`).join('')}
    </select>
    ${tracing?elButton(icon('x',14)+' 停止追踪','toolbox-cancel','btn danger-btn'):elButton(icon('arrow-right',14)+' 开始追踪','toolbox-trace-run','btn primary',tb.busyKind?'disabled':'')}
   </div>
   ${traceHops.length?`<div class="tb-trace-waterfall">
    ${traceHops.map(h=>{
     const hop=h.Hop??h.hop;
     const ip=h.Ip??h.ip??'*';
     const rtt=h.RttMs??h.rttMs;
     const st=h.Status??h.status??'timeout';
     const tag=h.Tag??h.tag??'';
     const tier=rtt!=null?latencyTier(rtt):'dead';
     const width=rtt!=null?Math.max(10,Math.min(100,Math.round((Number(rtt)/160)*100))):0;
     return `<div class="tb-hop-row is-${attr(st)}">
      <span class="tb-hop-num mono">#${hop}</span>
      <span class="tb-hop-ip mono">${esc(ip)}</span>
      <span class="tb-hop-tag">${esc(tag)}</span>
      <div class="tb-hop-bar-wrap"><div class="tb-hop-bar is-${tier}" style="width:${width}%"></div></div>
      <strong class="tb-hop-ms mono is-${tier}">${rtt!=null?fmtMs(rtt):'* 超时'}</strong>
     </div>`;
    }).join('')}
   </div>`:'<p class="muted small tb-tool-tip">点击「开始追踪」后，将实时逐跳渲染每一段路由耗时；第 1 跳通常是您的家用/办公路由器。</p>'}
  </section>
 </div>

 <section class="panel tb-panel">
  <div class="tb-section-head">
   <div>
    <h2>${icon('monitor',18)} 本机活动网卡与 DNS 全量参数</h2>
    <p class="muted small">实时读取自 Windows 网络栈，方便核对网卡速率、MAC 地址、默认网关及当前生效的 IPv4 DNS 列表。</p>
   </div>
   ${elButton(icon('rotate',14)+' 刷新网卡信息','toolbox-refresh','btn tiny ghost',!desktop?'disabled':'')}
  </div>
  ${adapters.length?`<div class="tb-adapter-grid">
   ${adapters.map(a=>`<article class="tb-adapter-card${adapter&&a.name===adapter.name?' is-active':''}">
    <div class="tb-adapter-top">
     <strong>${esc(a.name)}</strong>
     ${badge(a.isDhcpEnabled?'DHCP':'静态 IP',a.isDhcpEnabled?'blue':'neutral')}
    </div>
    <small class="muted">${esc(a.description)}</small>
    <div class="tb-adapter-kv">
     <div><span>IPv4 地址</span><code class="mono">${esc(a.ipv4||'—')}</code></div>
     <div><span>默认网关</span><code class="mono">${esc(a.gateway||'无')}</code></div>
     <div><span>当前 DNS</span><code class="mono">${esc((a.dnsServers||[]).join(', ')||'自动')}</code></div>
     <div><span>MAC / 速率</span><code class="mono">${esc(a.mac||'—')}${a.speedMbps?` · ${a.speedMbps} Mbps`:''}</code></div>
    </div>
   </article>`).join('')}
  </div>`:'<div class="empty">暂未读取到活动网卡列表，请点击右上角「刷新网卡信息」。</div>'}
 </section>`;
}

function renderPage(tb,ctx){
 const {icon,elButton,badge,snapshot,desktop}=ctx;
 const adapters=(tb.adapters||[]).map(normAdapter).filter(Boolean);
 const adapter=normAdapter(currentAdapter(tb,snapshot));
 const loc=tb.dnsReport?(tb.dnsReport.Location??tb.dnsReport.location):null;
 const busy=!!tb.busyKind;

 const adapterSelect=adapters.length?`<select id="tbAdapterSelect" class="tb-adapter-select" aria-label="选择目标网卡" ${busy?'disabled':''}>
  ${adapters.map(a=>`<option value="${attr(a.name)}" ${adapter&&a.name===adapter.name?'selected':''}>${esc(a.name)} (${esc(a.ipv4)})</option>`).join('')}
 </select>`:`<span class="badge neutral">${desktop?'正在读取活动网卡…':'桌面端自动读取网卡'}</span>`;

 return `<div class="tb-root">
  <section class="tb-hero">
   <div class="tb-hero-aurora" aria-hidden="true"></div>
   <div class="tb-hero-left">
    ${renderGauge(tb)}
    <div class="tb-hero-info">
     <div class="core-eyebrow"><span class="core-eyebrow-dot"></span>NETWORK TOOLBOX · 智能排障与极速 DNS</div>
     <h1>网络工具箱</h1>
     <p class="tb-hero-desc">一键五层定位网络卡顿与断网根因，结合地理位置自动扫描附近最快 DNS 服务器并安全应用到当前网卡。</p>
     <div class="tb-hero-meta">
      ${adapterSelect}
      ${adapter?.dnsServers?.length?`<span class="tb-meta-chip mono" title="当前生效 DNS">${icon('globe',13)} DNS: ${esc(adapter.dnsServers.join(' / '))}</span>`:''}
      ${loc?.City?`<span class="tb-meta-chip is-loc">${icon('map-pin',13)} ${esc(loc.City)}${loc.Isp?` · ${esc(loc.Isp.split(' ')[0])}`:''}</span>`:''}
     </div>
    </div>
   </div>
   <div class="tb-hero-actions">
    ${busy?elButton(icon('x',16)+' 取消当前任务','toolbox-cancel','btn danger-btn')
     :elButton(icon('zap',16)+' 一键定位网络问题','toolbox-diag-run','btn primary tb-hero-cta')}
    ${elButton(icon('globe',16)+' 扫描附近最快 DNS','toolbox-quick-dns','btn ghost tb-hero-sec',busy?'disabled':'')}
   </div>
  </section>

  ${tb.lastError?`<div class="callout danger callout-dismissible">${icon('alert',16)}<div class="callout-text">${esc(tb.lastError)}</div>${elButton(icon('x',14),'toolbox-dismiss-msg','iconbtn callout-close','aria-label="关闭提示"')}</div>`:''}
  ${tb.lastNotice?`<div class="callout tb-notice-ok callout-dismissible">${icon('check',16)}<div class="callout-text">${esc(tb.lastNotice)}</div>${elButton(icon('x',14),'toolbox-dismiss-msg','iconbtn callout-close','aria-label="关闭提示"')}</div>`:''}

  <nav class="tb-tabs" role="tablist" aria-label="网络工具箱模块">
   ${[
    ['diag','activity','一键网络诊断','五层链路定位根因'],
    ['dns','globe','定位与极速 DNS','附近测速与一键应用'],
    ['tools','wrench','深度排查与急救','路由追踪 / 端口 / 缓存']
   ].map(([id,ico,title,sub])=>`<button type="button" role="tab" class="tb-tab${tb.tab===id?' is-selected':''}" data-action="toolbox-tab" data-tab="${id}" aria-selected="${tb.tab===id}">
     <span class="tb-tab-ico">${icon(ico,17)}</span>
     <span class="tb-tab-copy"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
    </button>`).join('')}
  </nav>

  ${tb.tab==='diag'?renderDiagTab(tb,ctx):tb.tab==='dns'?renderDnsTab(tb,ctx,adapter):renderToolsTab(tb,ctx,adapter)}
 </div>`;
}

function formatDiagnosticReportText(report){
 if(!report)return '';
 const lines=[
  `SwitchLAN Studio 网络一键诊断报告 (${report.CapturedAt??report.capturedAt??''})`,
  `健康评分：${report.Score??report.score}/100 · ${report.Headline??report.headline??''}`,
  `核心结论：${report.RootCause??report.rootCause??''}`,
  '----------------------------------------'
 ];
 for(const s of (report.Steps??report.steps??[])){
  const ms=(s.LatencyMs??s.latencyMs)!=null?` (${fmtMs(s.LatencyMs??s.latencyMs)})`:'';
  lines.push(`[${String(s.Status??s.status??'').toUpperCase()}] ${s.Label??s.label}: ${s.Summary??s.summary}${ms}`);
  if(s.Detail??s.detail)lines.push(`    ${s.Detail??s.detail}`);
 }
 return lines.join('\n');
}

window.SL_TOOLBOX={
 createInitialState,
 normAdapter,
 currentAdapter,
 renderPage,
 formatDiagnosticReportText
};
})();
