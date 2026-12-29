(function(){
'use strict';
const initial=window.SL_DATA.initial;
const P=window.SL_POLICY;
const K=window.SL_KNOWLEDGE;
const state=structuredClone(initial);
// Core edition: the Windows system is the only source of editable objects.
state.page="lan";
state.navClosed=new Set();
state.navSlim=(()=>{try{return localStorage.getItem('switchlan-nav-slim')==='1';}catch(_){return false;}})();
state.permissionShare="";
state.permissionUser="";
state.connections=null;
state.connectionsError="";
state.lanView="map";
state.coreActivity=[];
state.gameTab='minecraft';
state.gameResults=null;
state.gameBusy=false;
state.gameError='';
state.gameNotice='';
state.gameManual=null;
state.gameStartHost=1;
state.gameEndHost=254;
state.gameCustomPort=0;
state.gameTargetIp='';
state.gameTargetPort=25565;
state.gameProtocol='java';
// Core 1.4.2: live network radar; readings are native measurements only.
state.radarTargets=[];
state.radarSelected='';
state.radarRunning=false;
state.radarInterval=2000;
state.radarWindowSec=120; // display span only; does not truncate native sample history
state.radarScales={};
state.radarRunId=null;
state.radarSamples={};
state.radarLast=null;
state.radarEvents=[];
state.radarError='';
state.radarPorts=null;
state.radarPortsError='';

const glassOptions=['off','subtle','full'];
state.glassMode=(()=>{try{
 const saved=localStorage.getItem('switchlan-glass-mode');
 // Once for existing installations: move prior default 'subtle' to visibly richer full.
 if(!localStorage.getItem('switchlan-glass-v2')){localStorage.setItem('switchlan-glass-v2','1');if(saved==='subtle')return 'full';}
 return glassOptions.includes(saved)?saved:'full';
 }catch(_){return 'full';}})();
state.desktopReportAvailable=false;
state.desktopPrefs={minimizeToTray:true};
state.portableExport={busy:false,percent:0,stage:'',detail:'',result:null,error:''};
state.pool={busy:false,scanning:false,autoLeaveOnExit:true,selectedIp:'',roomCode:'',selectedIds:new Set(),data:null,transfer:null,lastDownload:null,notice:'',search:'',typeFilter:'all',noteDraft:''};
state.toolbox=window.SL_TOOLBOX?window.SL_TOOLBOX.createInitialState():{tab:'diag',adapters:[],busyKind:''};
state.managedUsers=[];
state.managedShares=[];
state.liveMode=false;
// A desktop launch must never silently fall back to simulated Windows objects.
state.desktopConnection='connecting';
state.lanResults=null;
state.lanScanning=false;
state.lanProgress={done:0,total:254};
state.lanSelectedIp='';
state.lanStartHost=1;
state.lanEndHost=254;
state.lanSearch='';
state.lanFilter='all';
state.lanExpanded={};
state.lanLastFinished='';
state.lanDurationMs=null;
state.lanScanStartedAt=0;
state.lanSingleBusy='';
state.lanReadChecks={};
state.securityReport=null;
state.lastError="";
state.userScope="people";
state.shareScope="ordinary";
state.adminUserScope="people";
state.adminShareScope="ordinary";
state.focus={user:'',share:''};
state.filter={users:'',shares:''};
state.lastReceipt=null;
state.lastCleanupInfo='';
const root=document.getElementById('app'),dlg=document.getElementById('editorDialog'),toastEl=document.getElementById('toast');
let pending=null,toastTimer=null,query='',term='',desktopBusy=false,awaitedShareChange=null;
const NAV=[['shares','folder-open','文件共享'],['users','users','用户管理'],['permissions','shield-check','权限分析'],['connections','activity','SMB 连接'],['lan','wifi','局域网发现'],['pool','layers','局域网文件池'],['games','gamepad','游戏联机'],['radar','activity','网络雷达'],['toolbox','wrench','网络工具箱'],['settings','settings','设置与诊断']];
const symbols={
'layout-dashboard':'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
'folder-open':'<path d="M6 14l2-3h13l-3 9H3l3-6Z"/><path d="M3 14V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v3"/>',
'users':'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
'key-round':'<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
'phone':'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
'nas':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16M6 16h.01m6 0h.01m6 0h.01"/>',
'expand':'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
'minimize':'<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>',
'panel-left':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-11-3 3 3 3"/>',
'qr':'<path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h2v2h-2zm4 4h2v2h-2zm-4 0v2h2m2-6h2v2M12 9v3H9m6 0h3m-6 3v6m-9-9h3"/>',
'router':'<rect x="2" y="10" width="20" height="9" rx="2"/><path d="M5 10V5m14 5V5M6 15h.01m4 0h.01m4 0h4"/>',
'monitor':'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
'shield-check':'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
'gamepad':'<path d="M6 12h4m-2-2v4m7-2h.01M18 10h.01"/><path d="M6.5 6h11a4 4 0 0 1 3.84 2.85l1.25 6a3 3 0 0 1-4.8 3l-2.03-1.65H8.24L6.2 17.85a3 3 0 0 1-4.78-3l1.24-6A4 4 0 0 1 6.5 6Z"/>',
'activity':'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
'book-open':'<path d="M12 7v14m0-14C9 5 6 4 2 4v16c4 0 7 1 10 3m0-16c3-2 6-3 10-3v16c-4 0-7 1-10 3"/>',
'chevron-right':'<path d="m9 18 6-6-6-6"/>','chevron-down':'<path d="m6 9 6 6 6-6"/>',
'plus':'<path d="M12 5v14M5 12h14"/>','x':'<path d="M18 6 6 18M6 6l12 12"/>',
'check':'<path d="m5 12 4 4L19 6"/>','info':'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4m0-4h.01"/>',
'alert':'<path d="M10.3 3.86 2.82 17a2 2 0 0 0 1.71 3h14.94a2 2 0 0 0 1.71-3L13.7 3.86a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/>',
'power':'<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/>',
'wifi':'<path d="M2 8.82a15 15 0 0 1 20 0M5 12.86a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M12 20h.01"/>',
'search':'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
'copy':'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
'lock':'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
'unlock':'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0m0-4a4 4 0 0 0-8 0"/>',
'settings':'<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.9l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.59V21h-4v-.01A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.9.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.59-1H3v-4h.01A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.9l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3.01V3h4v.01A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.9-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.59 1H21v4h-.01A1.7 1.7 0 0 0 19.4 15Z"/>',
'arrow-right':'<path d="M5 12h14m-6-6 6 6-6 6"/>','external':'<path d="M13 5h6v6m0-6-9 9"/><path d="M19 13v6H5V5h6"/>',
'sun':'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
'moon':'<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>',
'download':'<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
'upload':'<path d="M12 15V3m-5 5 5-5 5 5M4 17v4h16v-4"/>',
'layers':'<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
'trash':'<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>',
'zap':'<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
'clipboard':'<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
'image':'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
'film':'<rect x="2" y="2" width="20" height="20" rx="2.18"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
'archive':'<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
'scale':'<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
'menu':'<path d="M4 6h16M4 12h16M4 18h16"/>',
'rotate':'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 20v-5h5"/>',
'file':'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z"/><path d="M14 2v6h6"/>',
'eye':'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
'circle-help':'<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4m.1 3h.01"/>',
'wrench':'<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
'globe':'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"/>',
'map-pin':'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
'compass':'<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
'sparkles':'<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>',
'route':'<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
};
function icon(name,size=18){return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]||symbols.info}</svg>`;}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function attr(v){return esc(v);}
function elButton(label,action,cls='btn ghost',extra=''){return `<button type="button" class="${cls}" data-action="${attr(action)}" ${extra}>${label}</button>`;}
function badge(t,type='neutral'){return `<span class="badge ${type}">${esc(t)}</span>`;}
function head(title,sub,action=''){return `<div class="pageheading core-pageheading"><div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`;}
function real(){return state.mode==='snapshot' && state.snapshot;}
function ro(){return !!real();}
function live(){return !!(desktopAvailable()&&real()&&state.liveMode);}
function isManagedUser(name){return (state.managedUsers||[]).some(u=>String(u.name).toLowerCase()===String(name).toLowerCase());}
function isManagedShare(name){return (state.managedShares||[]).some(u=>String(u.name).toLowerCase()===String(name).toLowerCase());}
// Local users come from Get-LocalUser. The well-known RID, not a translated name,
// identifies built-in accounts on localized Windows installations.
function systemAccount(u){return /-(500|501|503|504)$/.test(String(u.sid||''));}
function editableLocalUser(u){return !!(u&&!systemAccount(u)&&u.isAdministrator===false&&String(state.snapshot?.activeUserSid||'')!==String(u.sid||'')&&/^S-1-5-21-/.test(String(u.sid||'')));}
function editableShare(s){return !!(s&&!s.special&&!String(s.name||'').endsWith('$')&&s.path);}
function editableShareAccess(s){return editableShare(s)&&s.permissionsReadable!==false&&Array.isArray(s.permissions);}
// Only a direct LOCAL account ACE is editable here. Group grants, Deny and NTFS
// are not converted to a false 'effective permission' claim.
function directLocalAce(share,user){
 const host=String(state.snapshot?.computerName||'').toLowerCase();
 const account=host+'\\'+String(user?.name||'').toLowerCase();
 const shorthand='.\\'+String(user?.name||'').toLowerCase();
 return (share?.permissions||[]).filter(a=>[account,shorthand,String(user?.sid||'').toLowerCase()].includes(String(a.account||'').toLowerCase()));
}
function currentDirectRight(share,user){
 const aces=directLocalAce(share,user);
 if(aces.some(a=>String(a.accessControlType).toLowerCase()==='deny'))return 'Deny';
 const allows=aces.filter(a=>String(a.accessControlType).toLowerCase()==='allow');
 return allows.length===0?'None':allows.length===1?String(allows[0].accessRight||'Unknown'):'Multiple';
}
function rightName(value){return ({None:'无直接允许',Read:'只读',Change:'可修改',Full:'完全控制',Remove:'撤销直接允许',Deny:'存在拒绝规则',Multiple:'多条授权',Unknown:'未知'})[value]||value;}

function scopedUsers(users,scope){
  if(!real())return users;
  if(scope==='managed')return users.filter(u=>isManagedUser(u.name)&&live());
  if(scope==='people')return users.filter(u=>!systemAccount(u));
  return users;
}
function scopedShares(shares,scope){
  if(!real())return shares;
  if(scope==='managed')return shares.filter(s=>isManagedShare(s.name)&&live());
  if(scope==='ordinary')return shares.filter(s=>!s.special&&!String(s.name||'').endsWith('$'));
  return shares;
}
function scopePicker(id,value,opts){return `<label class="scope-picker">显示：<select id="${id}" aria-label="筛选列表">${opts.map(([key,label])=>`<option value="${key}" ${key===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>`;}
function userPicker(id,value){return scopePicker(id,value,[['people','本机实际账户（不含内置）'],['managed','SwitchLAN 托管'],['all','所有账户（含内置）']]);}
function sharePicker(id,value){return scopePicker(id,value,[['ordinary','实际普通共享'],['managed','SwitchLAN 托管'],['all','所有共享（含系统）']]);}
function scopeInfo(kind,selected,total){return `<div class="footnote">${icon('info',15)} 当前显示 ${selected} / ${total} 个${kind}。这些项目来自 Windows 的真实状态快照；筛选只改变显示，不会删除或修改系统对象。</div>`;}
function userOrigin(u){return isManagedUser(u.name)&&live()?'SwitchLAN 托管':systemAccount(u)?'Windows 内置':'Windows 现有';}
function toLocalTime(v){return v?String(v):'未知 / 从未登录';}
function accountSummary(u){return `${esc(u.fullName||u.name||'')} ${u.description?`<small>${esc(u.description)}</small>`:''}`;}
function userDetails(index){
 const u=state.snapshot?.users?.[index];if(!u)return;
 const managed=isManagedUser(u.name)&&live();
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('users',20)}</div><h2>Windows 本地账户详情</h2>${elButton(icon('x'),'dialog-close','iconbtn')}</div><div class="dialog-body"><div class="settings-list"><div><span>用户名</span><strong>${esc(u.name)}</strong></div><div><span>显示名称</span><strong>${esc(u.fullName||'未设置')}</strong></div><div><span>账户状态</span>${badge(u.enabled===false?'已禁用':'已启用',u.enabled===false?'neutral':'green')}</div><div><span>类型</span>${badge(managed?'SwitchLAN 托管':userOrigin(u))}</div><div><span>说明</span><strong>${esc(u.description||'无')}</strong></div><div><span>上次登录</span><strong>${esc(toLocalTime(u.lastLogon))}</strong></div><div><span>SID</span><strong class="mono detail-value">${esc(u.sid||'未知')}</strong></div></div><div class="callout">${icon('shield-check',17)}Windows 不保存可供软件查看的账户明文密码，因此无法显示旧密码。可为普通本地账户生成新密码（会立即替换旧密码）。后端会再次验证 SID 和受保护身份。</div></div><div class="dialog-actions">${live()&&editableLocalUser(u)?elButton('重置密码','admin-reset-existing-user-password','btn tiny',`data-index="${index}"`):''}${live()&&editableLocalUser(u)?elButton('删除账户','admin-delete-existing-user','btn tiny danger-text',`data-index="${index}"`):''}${elButton('关闭','dialog-close','btn primary')}</div>`;
 dlg.showModal();
}
function copyText(value){
 if(navigator.clipboard?.writeText){navigator.clipboard.writeText(value).then(()=>{toast('已复制');paSay('copy-qr');}).catch(()=>toast('复制失败，请手动复制'));return;}
 toast('当前环境无法自动复制，请手动选取内容');
}
function shareConnectionInstructions(name,unc){
 return 'SwitchLAN 局域网共享连接说明\n共享：'+name+'\n地址：'+unc+
  '\n如提示凭据，请输入共享主机上的授权账户及密码。\n如果主机名无法解析，可尝试 IPv4 地址。';
}
function shareAccessHelp(name){
 const computer=String(state.snapshot?.computerName||'你的电脑名');
 const unc=String.fromCharCode(92,92)+computer+String.fromCharCode(92)+name;
 const ip=String((state.snapshot?.interfaces||[]).flatMap(i=>i.ipv4||[]).find(v=>/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(v.ip||''))?.ip||'');
 const alt=ip?String.fromCharCode(92,92)+ip+String.fromCharCode(92)+name:null;
 dlg.dataset.unc=unc;
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('monitor',20)}</div><h2>从另一台电脑访问共享</h2>${elButton(icon('x'),'dialog-close','iconbtn')}</div><div class="dialog-body"><p class="muted">在另一台 Windows 电脑的文件资源管理器地址栏输入：</p><div class="connect-path mono">${esc(unc)}</div>${alt?`<p class="muted small">也可以试试局域网 IPv4：<code>${esc(alt)}</code></p>`:''}<div class="callout">${icon('info',16)}访问时用 <strong>${esc(computer)}&#92;账户名</strong> 和相应密码登录。两台设备需网络互通；Windows 防火墙需在可信网络上允许 SMB 入站（TCP 445）。程序不会自动开放防火墙或公网端口。</div><div class="callout amber">${icon('alert',16)}这里展示的是访问步骤，不表示连接已测试成功。不要在互联网开放 445 端口。</div></div><div class="dialog-actions">${elButton('复制共享地址','copy-share-address','btn primary')}${elButton('关闭','dialog-close','btn ghost')}</div>`;
 dlg.showModal();
}
// Snapshot data is untrusted; never blend it with the demo state.
function validateSnapshot(v){
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const str=(x,max=1024)=>typeof x==='string'&&x.length<=max;
  const arr=(x,max)=>Array.isArray(x)&&x.length<=max;
  if(!obj(v)||v.schemaVersion!==1||v.kind!=='switchlan-readonly-snapshot')throw new Error('不是支持的 SwitchLAN 快照');
  if(!arr(v.shares,2000)||!arr(v.users,5000))throw new Error('shares/users 不是有效数组');
  for(const key of ['interfaces','sessions','firewallProfiles','warnings']){
    if(v[key]!==undefined&&!arr(v[key],5000))throw new Error(key+' 应是数组');
  }
  if(v.computerName!==undefined&&!str(v.computerName,255))throw new Error('computerName 格式错误');
  if(v.capturedAt!==undefined&&!str(v.capturedAt,128))throw new Error('capturedAt 格式错误');
  if(v.activeUserSid!==undefined&&!str(v.activeUserSid,256))throw new Error('activeUserSid 格式错误');
  if(v.summary!==undefined&&!obj(v.summary))throw new Error('summary 格式错误');
  for(let index=0;index<v.users.length;index++){
    const u=v.users[index];
    if(!obj(u))throw new Error(`users[${index}] 不是账户对象`);
    if(!str(u.name,256)||!u.name.trim())throw new Error(`users[${index}].name 格式错误`);
    if(!str(u.sid??'',256)||!str(u.fullName??'',512)||!str(u.description??'',4096)||!str(u.lastLogon??'',128))throw new Error(`users[${index}] 账户文字字段格式错误`);
    if(u.enabled!==undefined&&typeof u.enabled!=='boolean')throw new Error(`users[${index}].enabled 格式错误`);
    if(u.isAdministrator!==undefined&&u.isAdministrator!==null&&typeof u.isAdministrator!=='boolean')throw new Error(`users[${index}].isAdministrator 格式错误`);
    // Legacy PowerShell 5.1 exporters could unwrap 0/1 group items into
    // null or a single string. Normalize these display-only fields, while
    // never inferring administrator privileges from group names or emptiness.
    if(u.groups==null){u.groups=[];u.groupsReadable=false;}
    else if(typeof u.groups==='string'){u.groups=[u.groups];u.groupsReadable=true;}
    else if(Array.isArray(u.groups)){u.groupsReadable=true;}
    if(!arr(u.groups,128)||!u.groups.every(g=>str(g,256)))throw new Error(`users[${index}].groups 格式错误`);
  }
  for(const s of v.shares){
    if(!obj(s)||!str(s.name,256)||!str(s.path??'',4096)||!str(s.description??'',4096)||(s.special!==undefined&&typeof s.special!=='boolean')||
       (s.permissionsReadable!==undefined&&typeof s.permissionsReadable!=='boolean')||
       (s.permissions!==undefined&&!arr(s.permissions,2000))||(s.ntfsReadable!==undefined&&typeof s.ntfsReadable!=='boolean')||(s.ntfs!==undefined&&s.ntfs!==null&&!obj(s.ntfs)))throw new Error('shares 中有无效共享');
    if(s.ntfs){
      const n=s.ntfs;
      if(!str(n.owner??'',512)||(n.inheritanceProtected!==undefined&&typeof n.inheritanceProtected!=='boolean')||
         (n.truncated!==undefined&&typeof n.truncated!=='boolean')||!arr(n.access??[],40))throw new Error('NTFS 概览格式错误');
      for(const a of n.access||[]){
        if(!obj(a)||!str(a.identity??'',512)||!str(a.rights??'',256)||!str(a.type??'',64)||
          (a.inherited!==undefined&&typeof a.inherited!=='boolean'))throw new Error('NTFS 权限项格式错误');
      }
    }
    for(const p of s.permissions||[]){
      if(!obj(p)||!str(p.account??'',256)||!str(p.accessRight??'',128)||!str(p.accessControlType??'',128))throw new Error('共享权限项格式错误');
    }
  }
  for(const i of v.interfaces||[]){
    if(!obj(i)||!str(i.name??'',255)||!arr(i.ipv4??[],64)||!str(i.profile??'',128)||!str(i.speed??'',128))throw new Error('interfaces 中有无效网卡');
    for(const ip of i.ipv4||[]){
      if(!obj(ip)||!str(ip.ip,64)||(ip.prefix!==undefined&&(!Number.isInteger(ip.prefix)||ip.prefix<0||ip.prefix>32)))throw new Error('IPv4 字段格式错误');
    }
  }
  for(const s of v.sessions||[]){
    if(!obj(s)||!['client','name','ip','account','username','sessionId','connected'].every(k=>s[k]===undefined||str(s[k],512)))throw new Error('sessions 中有无效会话');
  }
  for(const f of v.firewallProfiles||[]){
    if(!obj(f)||!str(f.name??'',128)||(f.enabled!==undefined&&typeof f.enabled!=='boolean'))throw new Error('firewallProfiles 格式错误');
  }
  if(!(v.warnings||[]).every(w=>str(w,2000)))throw new Error('warnings 格式错误');
  return v;
}
function sessionUncertain(){return !!(real()&&(!Array.isArray(state.snapshot.sessions)||state.snapshot.warnings?.some(w=>/SMB.*会话|会话.*SMB/i.test(w))));}
function desktopAvailable(){return !!(window.chrome&&window.chrome.webview&&typeof window.chrome.webview.postMessage==='function');}
function desktopDisconnected(){return desktopAvailable()&&!live()&&!real();}
function desktopPost(type,payload={}){if(!desktopAvailable())return false;if(desktopBusy){toast('上一次本机操作仍在进行');return false;}desktopBusy=true;try{window.chrome.webview.postMessage(Object.assign({type},payload));return true;}catch(err){desktopBusy=false;toast('无法调用本机后端：'+String(err.message||err).slice(0,60));return false;}}
function applySnapshot(value,targetPage='lan'){const previous={snapshot:state.snapshot,mode:state.mode,page:state.page};try{state.snapshot=value;state.mode='snapshot';state.page=targetPage;render();toast((live()?'已载入 Windows 当前状态':'已载入只读快照'));}catch(renderError){state.snapshot=previous.snapshot;state.mode=previous.mode;state.page=previous.page;render();throw renderError;}}
function showPasswordDialog(password){dlg.dataset.password=password;dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('key-round',20)}</div><h2>账户密码（创建或重置）</h2>${elButton(icon('x'),'dialog-close','iconbtn')}</div><div class="dialog-body"><div class="callout amber">${icon('alert',16)}请立即复制并妥善保存密码；关闭后不会再次显示。</div><p class="muted">这是新建或重置操作生成的新密码：</p><div class="preview-list"><div>${icon('check',15)}<code>${esc(password)}</code></div></div></div><div class="dialog-actions">${elButton(icon('copy',16)+' 复制密码','admin-copy-password','btn primary')}${elButton('已保存，继续创建共享','create-share-next','btn ghost')}${elButton('关闭','dialog-close','btn ghost')}</div>`;dlg.showModal();paCue('dialog-open');}
let paMiniMode=false, paLostInterface=false, paSessions=null;
let paTransferKey='', paTransferMilestone=0;
const paDiagLayerOrder=['adapter','gateway','dns','internet','env'];
const pa=window.SL_AUDIO;
function paSay(id,text='',extra={}){pa?.emit(id,{text,...extra});}
function paCue(kind,opts={}){pa?.cue?.(kind,opts);}
function paPoolSummary(){
 const d=state.pool?.data;
 if(!d?.running)return null;
 return {running:true,peers:(d.peers||[]).length,files:(d.files||[]).length,transfer:state.pool.transfer||null};
}
function paRender(){
 if(!pa)return;
 const nic=selectedLanInterface();
 const observed=topology.source===nic?.ip&&!!topology.cache||!!sameLanAsScan();
 const target=radarCurrentTarget(), last=target?state.radarSamples[target.id]?.at(-1):null;
 const elapsed=Date.now()-radarTimeMs(last);
 const eligible=state.radarRunning&&last&&elapsed>=-1000&&elapsed<=Math.max(6000,state.radarInterval*2.5);
 const poolSummary=paPoolSummary();
 if(!observed&&!eligible){
  pa.update({count:null,rtt:null,scan:state.lanScanning?state.lanProgress:null,pool:poolSummary,mini:paMiniMode,hud:hud.active,desktop:desktopAvailable(),connected:live()&&!paLostInterface});
 }else{
  const count=mapDevices(true).filter(n=>mapEvidence(n).active).length;
  pa.update({count,rtt:eligible?radarSampleRtt(last):null,scan:state.lanScanning?state.lanProgress:null,pool:poolSummary,mini:paMiniMode,hud:hud.active,desktop:desktopAvailable(),connected:live()&&!paLostInterface});
 }
 pa.mount();
}
function paNeighbor(event){
 if(!event)return;
 const row=topology.byIp.get(event.ip);
 const identity=identifyDevice(event.ip,row);
 const hostname=lanScanDevices().find(device=>device.ip===event.ip)?.hostname;
 const name=identity.note||hostname||identity.brand?.brand;
 const rendered=Array.from(root.querySelectorAll('.tm-node')).find(node=>node.dataset.peerIp===event.ip);
 const box=rendered?.getBoundingClientRect(), stage=rendered?.closest('.tm-stage')?.getBoundingClientRect();
 const pan=box&&stage?(box.left+box.width/2<stage.left+stage.width/2?-.35:.35):0;
 const label=name?name+' · '+event.ip:event.ip;
 const id=event.unfamiliar?'stranger-alert':event.label==='移出缓存'?'device-leave':'device-join';
 paSay(id,label,{title:neighborEventLabel(event),pan,ip:event.ip,action:event.unfamiliar?'device':undefined});
}
function paVerifiedWrite(msg,fresh){
 const operation=msg.operation,data=msg.data;
 if(!fresh||!operation||operation==='admin-refresh')return false;
 if(msg.verified===true)return true;
 if(operation==='admin-update-share-description')return state.lastReceipt?.verified===true;
 const share=fresh.shares.find(s=>s.name.toLowerCase()===String(data?.name||'').toLowerCase());
 const user=fresh.users.find(u=>u.name.toLowerCase()===String(data?.name||'').toLowerCase());
 if(operation==='admin-create-share')return !!share&&!!data.path&&String(share.path||'').toLowerCase()===String(data.path).toLowerCase();
 if(operation==='admin-create-user')return !!user;
 if(operation==='admin-set-existing-user-enabled'||operation==='admin-set-user-enabled')
  return !!user&&typeof data.enabled==='boolean'&&data.enabled===user.enabled;
 if(operation==='admin-edit-user')return !!user&&typeof data.fullName==='string'&&typeof data.description==='string'&&
  (user.fullName||'')===data.fullName&&(user.description||'')===data.description;
 return false;
}
function paControl(command,ip){
 if(command==='mini'||command==='restore'){
  if(command==='mini'&&(dlg.open||desktopBusy&&!state.lanScanning&&!state.gameBusy))return toast('请先完成当前操作');
  if(desktopAvailable()&&!hud.active)window.chrome.webview.postMessage({type:command==='mini'?'pa-mini-enter':'pa-mini-exit'});
  return;
 }
 if(command==='cancel')return action('lan-cancel');
 if(command==='hud')return enterHud();
 if(command==='scan'){
  if(!hud.active&&!paMiniMode&&state.page!=='lan'){state.page='lan';render();}
  return action('lan-scan');
 }
 if(command==='device'||command==='radar'||command==='pool'){
  if(hud.active)leaveHud();
  if(paMiniMode)paControl('restore');
  state.page=command==='device'?'lan':command==='pool'?'pool':'radar';
  if(command==='device'){
   state.lanView='map';state.lanSearch='';state.lanFilter='all';topology.focus=ip||'';
  }else if(command==='radar'){
   const target=state.radarTargets.find(t=>t.ip===ip);
   if(target)state.radarSelected=target.id;
  }
  render();
 }
}
pa?.connect(paControl);
function initDesktopBridge(){
 if(!desktopAvailable())return;
 window.chrome.webview.addEventListener('message',event=>{
  const msg=event.data||{};
  if(msg.type==='pa-mini-state'){
   if(msg.error){paSay('action-error','请先退出极客大屏');toast(String(msg.error));return;}
   const wasMini=paMiniMode;
   paMiniMode=msg.active===true;
   render();
   if(wasMini&&!paMiniMode)paSay('hud-enter','已还原主窗口',{title:'返回 SwitchLAN'});
   return;
  }
  if(msg.type==='diagnostic-result'){
   desktopBusy=false;
   if(msg.ok){state.desktopReportAvailable=true;render();toast('诊断完成：'+(Number(msg.checks)||0)+' 项检查');paSay('checkup-pass',(Number(msg.checks)||0)+' 项只读检查完成',{title:'本机诊断完成',voice:false});}
   else{state.lastError=String(msg.message||'诊断未完成');render();toast(state.lastError);paSay('action-error','本机诊断未完成');}
   return;
  }
  if(msg.type==='portable-export-progress'){
   const pct=Math.max(0,Math.min(100,Number(msg.percent)||0));
   const wasBusy=!!state.portableExport.busy;
   state.portableExport={...state.portableExport,busy:true,percent:pct,stage:String(msg.stage||'正在导出极简便携压缩包…'),detail:String(msg.detail||''),error:''};
   if(wasBusy&&state.page==='settings'&&patchExportProgress())return;
   render();
   return;
  }
  if(msg.type==='portable-export-result'){
   if(msg.cancelled){
    state.portableExport={...state.portableExport,busy:false,percent:0,stage:'',detail:''};
    render();
    return;
   }
   if(msg.ok){
    state.portableExport={busy:false,percent:100,stage:'导出完成',detail:'',error:'',result:{fileName:String(msg.fileName||'SwitchLAN-Studio-Portable.zip'),path:String(msg.path||''),sizeBytes:Number(msg.sizeBytes)||0,fileCount:Number(msg.fileCount)||0,standalone:msg.standalone!==false,sha256:String(msg.sha256||'')}};
    render();
    toast('便携压缩包已导出：'+state.portableExport.result.fileName);
    paSay('admin-write-ok',state.portableExport.result.fileName,{title:'便携版导出完成'});
   }else{
    const errText=String(msg.message||'便携压缩包导出未完成');
    state.portableExport={...state.portableExport,busy:false,percent:0,stage:'',detail:'',error:errText};
    render();
    toast(errText);
    paSay('action-error','便携压缩包导出未完成');
   }
   return;
  }
  if(msg.type==='desktop-prefs'){
   state.desktopPrefs={minimizeToTray:msg.minimizeToTray!==false};
   if(state.page==='settings')render();
   return;
  }
  if(msg.type==='tray-command'){
   if(msg.command==='nav'&&msg.page&&NAV.some(n=>n[0]===msg.page)){
    state.page=msg.page;paSay('ui-tap');render();
    if(state.page==='pool'&&desktopAvailable())window.chrome.webview.postMessage({type:'pool-state-get'});
    if(state.page==='toolbox'&&desktopAvailable())window.chrome.webview.postMessage({type:'toolbox-overview'});
   }else if(msg.command==='quick-scan'){
    state.page='lan';render();
    action('lan-quick-scan');
   }
   return;
  }
  if(msg.type==='pool-preview-result'){
   state.pool.busy=false;
   render();
   if(!msg.ok){toast(String(msg.message||'无法预览文件'));paSay('action-error','无法预览文件');return;}
   showPoolPreviewDialog(msg.preview);
   return;
  }
  if(msg.type==='pool-state'){
   const prevIds=new Set((state.pool.data?.files||[]).map(f=>f.fileId));
   const prevNoteIds=new Set((state.pool.data?.notes||[]).map(n=>n.noteId));
   const prevPeers=new Set((state.pool.data?.peers||[]).map(p=>p.nodeId));
   state.pool.data=msg.state||null;
   if(msg.state?.running){
    const addedFiles=(msg.state.files||[]).filter(f=>!prevIds.has(f.fileId));
    const addedNotes=(msg.state.notes||[]).filter(n=>!prevNoteIds.has(n.noteId));
    if(addedFiles.length&&prevPeers.size>0&&addedFiles.some(f=>f.uploadedByIp!==msg.state.localIp)){
     paSay('smb-session-in',addedFiles[0].name+' · 来自 '+addedFiles[0].uploadedBy,{title:'同伴共享了新文件',voiceId:'pool-file-in',action:'pool'});
    }else if(addedNotes.length&&prevPeers.size>0&&addedNotes.some(n=>n.authorIp!==msg.state.localIp)){
     paSay('smb-session-in',addedNotes[0].author+' · '+String(addedNotes[0].text||'').slice(0,32),{title:'收到新的共享剪贴板',voice:false,action:'pool'});
    }
   }
   paRender();
   if(state.page==='pool'||root.querySelector('[data-page="pool"]'))render();
   return;
  }
  if(msg.type==='pool-transfer-progress'){
   state.pool.transfer=msg.progress||null;
   const p=state.pool.transfer;
   if(p){
    const key=`${p.direction||''}|${p.fileName||''}`;
    const pct=Math.max(0,Math.min(100,Number(p.percent)||0));
    if(key!==paTransferKey){paTransferKey=key;paTransferMilestone=0;}
    const nextMile=pct>=75?3:pct>=50?2:pct>=25?1:0;
    if(nextMile>paTransferMilestone&&pct<100){
     paTransferMilestone=nextMile;
     paCue('transfer-tick',{percent:pct});
    }
   }else{paTransferKey='';paTransferMilestone=0;}
   paRender();
   if(state.page==='pool'&&patchPoolTransfer())return;
   if(state.page==='pool')render();
   return;
  }
  if(msg.type==='pool-activity'){
   const peerCount=state.pool.data?.peers?.length||1;
   const pan=(peerCount%2===0?-.28:.28);
   if(msg.kind==='pool-peer-joined')paSay('device-join',String(msg.text||'新节点加入文件池'),{title:'同伴加入协作文件池',voiceId:'pool-peer-join',action:'pool',pan});
   else if(msg.kind==='pool-file-added')paSay('smb-session-in',String(msg.text||'新文件进入缓存池'),{title:'新文件已入池',voiceId:'pool-file-in',action:'pool'});
   return;
  }
  if(msg.type==='pool-action-result'){
   state.pool.busy=false;
   state.pool.scanning=false;
   if(['pool-pick-files','pool-pick-folder','pool-drop-files','pool-download-file','pool-download-batch'].includes(msg.action))state.pool.transfer=null;
   if(msg.state)state.pool.data=msg.state;
   if(msg.action==='pool-rotate-token'&&msg.ok){
    toast('已刷新手机直连令牌，旧二维码已立即失效');
    paCue('lock-rotate');
    render();
    if(dlg.open&&pending?.kind==='quick-qr')showPoolMobileQr();
    return;
   }
   if(msg.action==='pool-download-batch'&&msg.ok&&msg.download){
    state.pool.lastDownload=msg.download;
    state.pool.selectedIds.clear();
    toast(`批量打包下载完成（${msg.download.count||0} 个文件 · SHA-256 校验通过）`);
    paSay('admin-write-ok',msg.download.fileName||'批量打包完成',{title:'批量下载完成'});
    render();
    return;
   }
   if(msg.action==='pool-pick-folder'&&msg.ok){
    toast('文件夹已自动打包并均衡存入局域网缓存池');
    paSay('admin-write-ok','文件夹已打包入池',{title:'文件夹已入池'});
    render();
    return;
   }
   paRender();
   if(msg.cancelled){render();return;}
   if(!msg.ok){
    const err=String(msg.message||'文件池操作未完成');
    toast(err);
    paSay('action-error',err.slice(0,60));
    render();
    return;
   }
   if(msg.action==='pool-start'){
    state.pool.notice='';
    toast('局域网文件池已启动，正在自动发现同网段 SwitchLAN 节点…');
    paSay('hud-enter',state.pool.data?.subnet||'局域网文件池',{title:'协作文件池已启动',voiceId:'pool-ready'});
   }else if(msg.action==='pool-scan'){
    const n=state.pool.data?.peers?.length||1;
    toast(`网段扫描完成：共发现 ${n} 台在线 SwitchLAN 节点`);
    paSay('scan-done',`${n} 台 SwitchLAN 节点在线`,{title:'文件池扫描完成',voice:false});
   }else if(msg.action==='pool-leave'){
    const info=msg.leaveInfo||{};
    if(info.poolDestroyed){
     state.pool.notice='你是停留在共享池中的最后一位用户，缓存池已自动彻底清空销毁；下次使用需重新拖入文件。';
     toast('最后一人已退出，局域网缓存池已清空销毁');
     paSay('disconnect','所有成员已离开 · 缓存池已自动清空',{title:'缓存池已清空销毁',voiceId:'pool-wiped'});
    }else{
     state.pool.notice=`已安全退出文件池${info.handedOffChunks?`（已将 ${info.handedOffChunks} 个孤本分片移交同伴）`:''}，池中文件由其他在线机器继续保留。`;
     toast('已退出文件池，文件继续保留在同伴节点上');
     paSay('device-leave','池中文件继续由在线同伴保留',{title:'已安全退出文件池'});
    }
    state.pool.lastDownload=null;
   }else if(msg.action==='pool-pick-files'||msg.action==='pool-drop-files'){
    const cnt=msg.result?.added||1;
    toast(`已将 ${cnt} 个文件负载均衡存入缓存池`);
    if(cnt>1)paSay('admin-write-ok',`${cnt} 个文件已负载均衡入池`,{title:'共享池同步完成',voiceId:'pool-file-in'});
    else paCue('export-done');
   }else if(msg.action==='pool-download-file'){
    state.pool.lastDownload=msg.download||null;
    toast('下载完成并已通过 SHA-256 校验：'+(msg.download?.fileName||''));
    paSay('checkup-pass',msg.download?.fileName||'文件下载校验通过',{title:'下载校验完成'});
   }else if(msg.action==='pool-remove-file'){
    toast('已从缓存池移除该文件');
    paCue('trust-off');
   }else if(msg.action==='pool-add-note'){
    state.pool.noteDraft='';
    toast('已同步至全网段共享剪贴板');
    paSay('copy-qr');
   }else if(msg.action==='pool-remove-note'){
    toast('已删除共享便签');
    paCue('trust-off');
   }else if(msg.action==='pool-rebalance'){
    toast('已完成全池负载均衡与副本自愈整理');
    paSay('checkup-pass','多机分片与热备副本已整理完成',{title:'负载均衡整理完成',voice:false});
   }
   render();
   return;
  }
  if(msg.type==='toolbox-overview-result'){
   const tb=state.toolbox;
   if(msg.ok&&Array.isArray(msg.adapters)){
    tb.adapters=msg.adapters;
    if(!tb.selectedAdapter&&msg.adapters[0])tb.selectedAdapter=msg.adapters[0].Name||msg.adapters[0].name||'';
   }else if(msg.message){
    tb.lastError=String(msg.message).slice(0,260);
   }
   if(state.page==='toolbox')render();
   return;
  }
  if(msg.type==='toolbox-diag-progress'){
   const tb=state.toolbox;
   tb.progress={percent:Number(msg.percent)||0,label:String(msg.label||'')};
   if(msg.step){
    const sid=msg.step.Id||msg.step.id;
    const existed=(tb.diagLiveSteps||[]).some(x=>(x.Id||x.id)===sid);
    tb.diagLiveSteps=[...(tb.diagLiveSteps||[]).filter(x=>(x.Id||x.id)!==sid),msg.step];
    if(!existed){
     const idx=paDiagLayerOrder.indexOf(sid);
     const st=msg.step.Status||msg.step.status||'ok';
     paCue('diag-step',{index:idx>=0?idx:tb.diagLiveSteps.length-1,status:st});
    }
   }
   if(state.page==='toolbox')render();
   return;
  }
  if(msg.type==='toolbox-diag-result'){
   const tb=state.toolbox;
   tb.busyKind='';
   tb.progress={percent:0,label:''};
   if(Array.isArray(msg.adapters))tb.adapters=msg.adapters;
   if(msg.ok&&msg.report){
    tb.diag=msg.report;
    tb.diagLiveSteps=msg.report.Steps||msg.report.steps||[];
    tb.lastError='';
    const score=msg.report.Score??msg.report.score??0;
    const grade=msg.report.Grade??msg.report.grade??'good';
    toast(`一键诊断完成 · 网络健康评分 ${score}/100`);
    paSay(grade==='broken'?'action-error':'checkup-pass',`网络评分 ${score}/100 · ${msg.report.Headline||msg.report.headline||''}`,{title:'一键网络诊断完成',voice:false});
   }else{
    if(!msg.cancelled)tb.lastError=String(msg.message||'网络诊断未完成').slice(0,300);
    toast(msg.cancelled?'已取消网络诊断':String(msg.message||'网络诊断未完成'));
   }
   render();
   return;
  }
  if(msg.type==='toolbox-dns-progress'){
   const tb=state.toolbox;
   tb.progress={percent:Number(msg.percent)||0,label:String(msg.label||'')};
   if(state.page==='toolbox')render();
   return;
  }
  if(msg.type==='toolbox-dns-result'){
   const tb=state.toolbox;
   tb.busyKind='';
   tb.progress={percent:0,label:''};
   if(Array.isArray(msg.adapters))tb.adapters=msg.adapters;
   if(msg.ok&&msg.report){
    tb.dnsReport=msg.report;
    const recP=msg.report.RecommendedPrimary||msg.report.recommendedPrimary;
    const recS=msg.report.RecommendedSecondary||msg.report.recommendedSecondary;
    tb.dnsPickPrimary=recP?(recP.Ip||recP.ip||''):'';
    tb.dnsPickSecondary=recS?(recS.Ip||recS.ip||''):'';
    tb.lastError='';
    const bestName=recP?(recP.Name||recP.name||recP.Ip||recP.ip):'';
    const bestMs=recP?(recP.AvgMs??recP.avgMs):null;
    toast(bestName?`附近 DNS 测速完成 · 最快：${bestName} (${bestMs} ms)`:'附近 DNS 测速完成');
    paSay('checkup-pass',bestName?`最快 DNS ${bestName} · ${bestMs} ms`:'附近 DNS 扫描完成',{title:'极速 DNS 优选完成',voice:false});
   }else{
    if(!msg.cancelled)tb.lastError=String(msg.message||'附近 DNS 扫描未完成').slice(0,300);
    toast(msg.cancelled?'已取消 DNS 测速':String(msg.message||'附近 DNS 扫描未完成'));
   }
   render();
   return;
  }
  if(msg.type==='toolbox-dns-apply-result'){
   const tb=state.toolbox;
   tb.busyKind='';
   if(Array.isArray(msg.adapters))tb.adapters=msg.adapters;
   if(msg.ok){
    tb.lastError='';
    const applied=(msg.data?.appliedDns||[]).join(' / ');
    tb.lastNotice=String(msg.message||'DNS 已更新')+(applied?`（当前生效：${applied}）`:'');
    toast(tb.lastNotice);
    paSay('admin-write-ok',applied?`DNS 已应用 · ${applied}`:'DNS 已恢复自动获取');
   }else{
    if(!msg.cancelled)tb.lastError=String(msg.message||'未能修改网卡 DNS').slice(0,320);
    toast(msg.cancelled?'已取消 UAC 授权':String(msg.message||'未能修改网卡 DNS'));
    if(!msg.cancelled)paSay('action-error','DNS 应用未完成');
   }
   render();
   return;
  }
  if(msg.type==='toolbox-trace-hop'){
   const tb=state.toolbox;
   if(msg.hop){
    tb.traceHops=[...(tb.traceHops||[]),msg.hop];
    const hopNum=Number(msg.hop.Hop??msg.hop.hop??tb.traceHops.length)||tb.traceHops.length;
    const hopMs=msg.hop.LatencyMs??msg.hop.latencyMs??msg.hop.AvgMs??msg.hop.avgMs??null;
    const timedOut=(msg.hop.TimedOut??msg.hop.timedOut)===true||(msg.hop.Status??msg.hop.status)==='timeout';
    paCue('trace-hop',{hop:hopNum,ms:timedOut?null:hopMs});
   }
   if(state.page==='toolbox')render();
   return;
  }
  if(msg.type==='toolbox-trace-result'){
   const tb=state.toolbox;
   tb.busyKind='';
   if(msg.ok&&msg.report){
    tb.traceReport=msg.report;
    tb.traceHops=msg.report.Hops||msg.report.hops||[];
    toast(`路由追踪完成 · 共 ${tb.traceHops.length} 跳`);
    paCue('export-done');
   }else{
    if(!msg.cancelled){tb.lastError=String(msg.message||'路由追踪失败').slice(0,260);paSay('action-error','路由追踪失败');}
    toast(msg.cancelled?'已停止路由追踪':String(msg.message||'路由追踪失败'));
   }
   render();
   return;
  }
  if(msg.type==='toolbox-probe-result'){
   const tb=state.toolbox;
   tb.busyKind='';
   if(msg.ok&&msg.report){
    tb.probeReport=msg.report;
    const tcpOk=msg.report.TcpOpen??msg.report.tcpOpen;
    const pingOk=(msg.report.PingSuccessCount??msg.report.pingSuccessCount??0)>0;
    toast('主机综合探测完成');
    if(tcpOk===true||pingOk)paCue('trust-on');
    else paCue('trust-off');
   }else{
    tb.lastError=String(msg.message||'探测失败').slice(0,260);
    toast(String(msg.message||'探测失败'));
    paSay('action-error','主机综合探测失败');
   }
   render();
   return;
  }
  if(msg.type==='toolbox-action-result'){
   const tb=state.toolbox;
   if(msg.ok){
    tb.lastError='';
    tb.lastNotice=String(msg.message||'操作已完成');
    toast(tb.lastNotice);
    paSay('checkup-pass',tb.lastNotice,{title:'工具箱操作完成',voice:false});
   }else{
    tb.lastError=String(msg.message||'操作未完成').slice(0,260);
    toast(tb.lastError);
    paSay('action-error','工具箱操作未完成');
   }
   render();
   return;
  }
  if(msg.type==='snapshot-result'){
   const wasLive=live();
   desktopBusy=false;
   if(msg.ok){
    try{const fresh=validateSnapshot(msg.snapshot);state.managedUsers=msg.managed?.users||[];state.managedShares=msg.managed?.shares||[];state.liveMode=true;state.desktopConnection='ready';state.lastError='';state.connections=null;applySnapshot(fresh,state.page);if(!wasLive)paSay('startup','Windows 桌面已连接');}
    catch(err){state.liveMode=false;state.desktopConnection='failed';state.lastError='本机快照格式异常：'+String(err.message||err).slice(0,200);render();toast('本机状态加载失败');}
   }else{state.desktopConnection='failed';state.liveMode=false;state.lastError=String(msg.message||'快照导出未完成');render();toast(state.lastError);paSay(wasLive?'disconnect':'action-error','Windows 状态读取失败');}
   return;
  }
  if(msg.type==='folder-picked'){
   desktopBusy=false;
   const input=document.getElementById('adminSharePath');
   if(input&&msg.path)input.value=msg.path;
   return;
  }
  if(msg.type==='admin-result'){
   const wasLive=live();
   desktopBusy=false;
   if(!msg.ok){recordCoreActivity('操作未完成',false);awaitedShareChange=null;state.shareFeedback=null;state.lastError=String(msg.message||'管理操作失败').slice(0,600);if(!live())state.desktopConnection='failed';render();toast('操作失败，请查看页面上的错误详情');paSay('action-error','请查看操作回执');return;}
   try{
    state.managedUsers=msg.managed?.users||[];
    state.managedShares=msg.managed?.shares||[];
    state.liveMode=true;
    state.desktopConnection='ready';
    state.lastError='';
    state.connections=null;
    recordCoreActivity(coreActionLabel(msg.operation),true);
    if(msg.operation==='admin-delete-existing-user'&&msg.data){
     state.lastCleanupInfo=msg.data.ntfsUnchanged===true
      ? '账户已删除；文件、用户目录、NTFS ACL 均未更改。原 SID 的访问控制记录可能仍存在，需要另行审核。'
      : '账户删除操作已返回结果；请检查 Windows 状态及权限记录。';
    }
    const change=awaitedShareChange;awaitedShareChange=null;
    if(msg.operation==='admin-update-share-description'){
     const sh=msg.snapshot?.shares?.find(s=>s.name===msg.data?.name);
     const verified=!!(sh&&sh.path===msg.data?.path&&sh.description===msg.data?.description);
     state.lastReceipt={kind:'share-description',name:msg.data?.name,verified,at:msg.snapshot?.capturedAt||''};
     if(!verified)state.lastError='Windows 已报告写入成功，但共享备注未能通过二次核验。';
    }
    const fresh=msg.snapshot?validateSnapshot(msg.snapshot):null;
    if(change){
     const afterShare=fresh?.shares?.find(s=>s.name===change.name&&s.path===change.path);
     const afterUser=fresh?.users?.find(u=>u.sid===change.sid);
     const actual=afterShare&&afterShare.permissionsReadable!==false&&Array.isArray(afterShare.permissions)&&afterUser?currentDirectRight(afterShare,afterUser):'Unknown';
     const wanted=change.right==='Remove'?'None':change.right;
     const verified=actual===wanted;
     state.shareFeedback={...change,actual,verified,capturedAt:fresh?.capturedAt||''};
     if(!verified)state.lastError='Windows 已报告操作完成，但重新采集的共享权限未能匹配目标；请刷新并核实。';
     if(fresh)applySnapshot(fresh,'shares');else{state.page='shares';render();}
     const newIndex=fresh?.shares?.findIndex(s=>s.name===change.name);
     if(newIndex>=0)showInspectShare('real-'+newIndex,change.sid);
     toast(verified?'授权已修改，并已复查 Windows 结果':'权限修改未获二次验证，请人工核对');
     if(verified)paSay('admin-write-ok','共享授权 · '+change.name);
    }else{
     if(fresh)applySnapshot(fresh,state.page);else{render();state.lastError='系统已报告操作完成，但无法刷新 Windows 状态，请手动核验。';}
     const destructive=['admin-delete-existing-user','admin-unshare-existing','admin-delete-user','admin-delete-share'].includes(msg.operation);
     if(destructive&&msg.verified!==true){state.lastError=msg.verified===false?'Windows 报告执行成功，但刷新后对象仍然存在；请检查后端日志与系统状态。':'Windows 报告执行成功，但暂时无法再次读取并核验结果。请刷新后在 Windows 中确认。';render();}
     if(paVerifiedWrite(msg,fresh))paSay('admin-write-ok',coreActionLabel(msg.operation)+(msg.data?.name?' · '+msg.data.name:''));
     else if(!wasLive&&fresh)paSay('startup','Windows 桌面已连接');
     if(msg.password)showPasswordDialog(String(msg.password));
     else if(msg.data?.path&&msg.data?.name&&msg.operation==='admin-create-share')shareAccessHelp(String(msg.data.name));
     toast(destructive?(msg.verified===true?'Windows 已复查：目标不再存在':'已执行，但尚未验证操作结果'):String(msg.message||'管理操作完成'));
    }
   }catch(err){if(!real())state.desktopConnection='failed';state.lastError='Windows 返回的数据验证失败：'+String(err.message||err).slice(0,200);render();toast('管理结果无法读取');}
   return;
  }
  if(['lan-wol-result','lan-probe-services-result','lan-open-service-result'].includes(msg.type)){peerToolReply(msg);return;}
  if(msg.type==='lan-health-ping-result'){healthReply(msg);return;}
  if(msg.type==='lan-neighbors-result'){mapReply(msg);return;}
  if(msg.type==='connections-result'){
   desktopBusy=false;
   if(msg.ok&&msg.data&&msg.data.kind==='switchlan-local-smb-connections'&&
      Array.isArray(msg.data.sessions)&&Array.isArray(msg.data.files)&&
      typeof msg.data.sessionsReadable==='boolean'&&typeof msg.data.filesReadable==='boolean'&&
      msg.data.sessions.length<=200&&msg.data.files.length<=200){
    if(msg.data.sessionsReadable&&!msg.data.sessionsTruncated){
     const pairs=msg.data.sessions.filter(session=>session&&(session.sessionId||session.client));
     const next=new Set(pairs.map(session=>session.sessionId||session.client));
     const added=paSessions&&pairs.find(session=>!paSessions.has(session.sessionId||session.client));
     if(added)paSay('smb-session-in',added.client||'新入站 SMB 会话');
     paSessions=next;
    }else paSessions=null;
    state.connections=msg.data;state.connectionsError='';
    toast(msg.data.sessionsReadable?'已读取 Windows 当前 SMB 会话':'没有权限确认 SMB 会话');
   }else{state.connections=null;state.connectionsError=String(msg.message||'Windows 会话数据无效').slice(0,280);toast('SMB 会话刷新未成功');}
   render();return;
  }
  if(msg.type==='security-scan-result'){
   desktopBusy=false;
   if(msg.ok&&msg.report?.kind==='switchlan-security-scan'&&Array.isArray(msg.report.findings)&&Array.isArray(msg.report.unknown)){
    state.securityReport=msg.report;state.lastError='';state.page='security';render();toast('只读风险检查完成');
    const highCount=msg.report.findings.filter(f=>f.level==='high'||f.severity==='high').length;
    if(highCount>0)paCue('diag-step',{index:3,status:'warn'});
    else paSay('checkup-pass',msg.report.findings.length?`发现 ${msg.report.findings.length} 项建议复核`:'未发现高危配置',{title:'只读安全自查完成',voice:false});
   }else{state.securityReport=null;state.lastError=String(msg.message||'安全扫描返回格式错误');state.page='security';render();toast('安全扫描未完成');paSay('action-error','安全扫描未完成');}
   return;
  }
  if(msg.type==='radar-state'){
   if(Number.isInteger(msg.runId))state.radarRunId=msg.runId;
   if(radarStartPending&&!msg.running&&!msg.error)return; // Native start posts its intermediate stop first.
   radarStartPending=false;
   const previouslyRunning=state.radarRunning;
   state.radarRunning=msg.running===true;
   if(state.radarRunning&&!previouslyRunning&&!hud.ownsRadar)paSay('radar-start','目标采样已启动');
   else if(!state.radarRunning&&previouslyRunning&&!hud.stopping&&!msg.error)paCue('radar-stop');
   if(msg.error)paSay('action-error','雷达采样未完成');
   if(msg.error)state.radarError=String(msg.error).slice(0,240);
   if(hud.stopping&&!state.radarRunning){
    hud.stopping=false;
    if(hud.active)hud.ownsRadar=startRadar(true);
   }
   if(hud.active)hudPatchTelemetry();
   else if(state.page==='radar')render();
   return;
  }
  if(msg.type==='radar-sample'){
   if(!state.radarRunning||msg.runId!==state.radarRunId||!msg.sample||!Array.isArray(msg.sample.probes))return;
   const item=msg.sample;
   const activeIds=new Set(state.radarTargets.map(t=>t.id));
   for(const probe of item.probes.slice(0,8)){
    if(!activeIds.has(probe.id))continue;
    const prev=state.radarSamples[probe.id]||[];
    const previous=prev[prev.length-1];
    const next={time:item.capturedAt,icmp:probe.icmp,icmpMs:probe.icmpMs,tcp:probe.tcp,tcpMs:probe.tcpMs};
    if(previous){
     const prevMs=previous.icmp==='ok'&&Number.isFinite(previous.icmpMs)?previous.icmpMs:null;
     const nextMs=next.icmp==='ok'&&Number.isFinite(next.icmpMs)?next.icmpMs:null;
     // A probe spike is evidence of RTT change, not proof of Wi-Fi or game server failure.
     if(prevMs!==null&&nextMs!==null&&nextMs>=Math.max(100,prevMs*2.5)&&nextMs-prevMs>=50){
      const recent=state.radarEvents.find(e=>e.id===probe.id&&e.kind==='spike'&&Date.parse(item.capturedAt)-Date.parse(e.time)<15000);
      if(!recent){
       state.radarEvents.unshift({time:item.capturedAt,id:probe.id,kind:'spike',message:'ICMP RTT 尖峰 '+nextMs.toFixed(1)+' ms（前次 '+prevMs.toFixed(1)+' ms）'});
       const target=state.radarTargets.find(t=>t.id===probe.id);
       paSay('radar-spike',(target?.name||probe.ip||'雷达目标')+' · '+nextMs.toFixed(1)+' ms',{ip:target?.ip,action:'radar'});
      }
     }
     const oldState=(previous.icmp==='ok'||previous.tcp==='ok')?'reachable':'unconfirmed';
     const newState=(next.icmp==='ok'||next.tcp==='ok')?'reachable':'unconfirmed';
     if(oldState!==newState){
      state.radarEvents.unshift({time:item.capturedAt,id:probe.id,message:newState==='reachable'?'重新收到网络响应':'未收到响应（不等于设备离线）'});
      if(newState==='reachable')paCue('radar-recover');
     }
     if(next.icmp==='timeout'&&previous.icmp==='timeout'&&prev.at(-2)?.icmp==='ok'){
      const target=state.radarTargets.find(t=>t.id===probe.id);
      paSay('radar-spike',(target?.name||probe.ip||'雷达目标')+' · 连续两次 ICMP 超时',{ip:target?.ip,action:'radar'});
     }
     state.radarEvents=state.radarEvents.slice(0,50);
    }
    state.radarSamples[probe.id]=[...prev,next].slice(-720); // last ~12 min at 1 s; window selection never destroys history
    // Keep target-list status current without resetting in-progress form fields.
    for(const row of root.querySelectorAll('.radar-target-row')){
     if(row.dataset.id!==probe.id)continue;
     const target=state.radarTargets.find(t=>t.id===probe.id);
     const chip=row.querySelector('.badge');
     if(target&&chip)chip.outerHTML=radarStatus(target,state.radarSamples[probe.id]);
     const spark=row.querySelector('.radar-mini-slot');
     if(spark)spark.innerHTML=radarSparkline(state.radarSamples[probe.id]);
    }
   }
   state.radarLast=item;
   recordHudTraffic(item);
   paRender();
   if(hud.active){hudPatchTelemetry();patchMap();}
   else if(state.page==='lan'&&state.lanView==='map')patchMap();
   patchHealth();
   if(state.page==='radar'){
    const panel=root.querySelector('#radarLiveView');
    if(panel)radarPatchLiveView(panel);
   }
   return;
  }
  if(msg.type==='radar-listeners-result'){
   desktopBusy=false;
   if(msg.ok&&msg.data?.kind==='switchlan-local-tcp-listeners'&&
       typeof msg.data.readable==='boolean'&&Array.isArray(msg.data.listeners)&&msg.data.listeners.length<=250){
    state.radarPorts=msg.data;state.radarPortsError='';
   }else{state.radarPorts=null;state.radarPortsError=String(msg.message||'本机监听数据格式错误').slice(0,240);}
   if(state.page==='radar')render();
   return;
  }
  if(msg.type==='game-result'){
   desktopBusy=false;state.gameBusy=false;
   if(msg.ok&&msg.mode==='scan'&&msg.result&&Array.isArray(msg.result.games)){
    const games=msg.result.games;
    state.gameResults={...msg.result,games:games.slice(0,600)};
    state.gameError='';state.gameNotice=`本次扫描 ${Number(msg.result.scannedHosts)||0} 台地址，发现 ${games.length} 个候选联机端点。`;
    const room=games.find(g=>['verified','advertised'].includes(g.verification));
    const clue=!room&&games[0];
    if(room)paSay('game-found',(room.game||'联机房间')+' · '+room.ip+':'+room.port);
    else if(clue)paSay('game-found',(clue.game||'联机线索')+' · '+clue.ip+':'+clue.port,{title:'发现候选联机端点',voice:false});
    else paCue('select-off');
    toast('游戏发现完成：'+games.length+' 个结果');
   }else if(msg.ok&&msg.mode==='check'&&msg.result){
    state.gameManual=msg.result;state.gameError='';
    const room=msg.result.endpoint;
    if(room&&['verified','advertised'].includes(room.verification))
     paSay('game-found',(room.game||'联机房间')+' · '+room.ip+':'+room.port);
    else if(room)paCue('trust-on');
    else paCue('select-off');
    state.gameNotice=String(msg.result.note||'探测已完成');toast(state.gameNotice);
   }else if(msg.cancelled){state.gameNotice='扫描已取消，上次结果保留。';toast(state.gameNotice);}
   else{state.gameError=String(msg.message||'游戏发现失败').slice(0,240);toast('游戏发现失败');paSay('action-error','联机发现失败');}
   render();return;
  }
  if(msg.type==='lan-scan-progress'){
   const prevFound=Number(state.lanProgress?.found)||0;
   const nextFound=Number(msg.found)||0;
   state.lanProgress={done:Number(msg.done)||0,total:Number(msg.total)||254,found:nextFound};
   const ratio=state.lanProgress.done/Math.max(1,state.lanProgress.total);
   if(state.lanScanning&&state.lanProgress.done<state.lanProgress.total){
    pa?.pingScan?.(Math.max(0,nextFound-prevFound),ratio);
   }
   paRender();
   if(state.page==='lan'){
    const progress=root.querySelector('.lan-progress-bar');if(progress)progress.style.width=Math.min(100,100*ratio)+'%';
    const text=root.querySelector('.lan-run-area small');if(text)text.textContent=`已探测 ${state.lanProgress.done}/${state.lanProgress.total}${nextFound>0?' · 发现 '+nextFound+' 台':''}`;
   }
   return;
  }
  if(msg.type==='lan-scan-result'){
   desktopBusy=false;state.lanScanning=false;
   if(msg.ok&&msg.result&&Array.isArray(msg.result.devices)){
    state.lanResults=msg.result;state.lanReadChecks={};state.lanExpanded={};state.lastError='';
    state.lanLastFinished=new Date().toISOString();state.lanDurationMs=Date.now()-state.lanScanStartedAt;
    toast('局域网探测完成：'+msg.result.devices.length+' 台响应设备');
    if(msg.result.devices.length)paSay('scan-done',msg.result.devices.length+' 台设备响应');
   }else if(msg.cancelled){toast('已取消扫描，上次结果已保留');}
   else{state.lastError=String(msg.message||'扫描失败');toast('扫描失败：'+state.lastError.slice(0,75));paSay('action-error','局域网扫描失败');}
   render();return;
  }
  if(msg.type==='lan-rescan-one-result'){
   desktopBusy=false;state.lanSingleBusy='';
   if(msg.ok&&msg.result&&state.lanResults){
    msg.result.observedAt=new Date().toISOString();
    const devices=state.lanResults.devices||[];const i=devices.findIndex(d=>d.ip===msg.result.ip);
    if(i>=0)devices[i]=msg.result;else devices.push(msg.result);
    for(const key of Object.keys(state.lanReadChecks)){if(key.startsWith(msg.result.ip+'|'))delete state.lanReadChecks[key];}
    state.lanExpanded[msg.result.ip]=true;toast('设备探测已更新');paCue('select-on');
   }else{state.lastError=String(msg.message||'单台重测失败');toast(state.lastError);paSay('action-error','单台重测失败');}
   render();return;
  }
  if(msg.type==='lan-open-share-result'){
   if(!msg.ok){toast('资源管理器启动失败：'+String(msg.message||'系统错误').slice(0,80));paSay('action-error','共享入口未打开');}
   else{toast('已交给 Windows 资源管理器尝试连接；是否能打开取决于远端凭据与权限');paCue('portal-open');}
   return;
  }
  if(msg.type==='lan-share-check-result'){
   desktopBusy=false;
   if(msg.ok&&msg.result){
    const r=msg.result;
    const outcome=r.readable===true?'readable':r.outcome==='denied'?'denied':'unknown';
    state.lanReadChecks[r.ip+'|'+r.share]={status:String(r.status||''),readable:outcome==='readable',outcome,errorCode:r.errorCode??null,checkedAt:r.checkedAt||new Date().toISOString()};
    state.lanExpanded[r.ip]=true;
    if(outcome==='denied')paSay('action-error','Windows 拒绝目录读取');
    else if(outcome==='readable')paCue('trust-on');
    else paCue('select-off');
    toast(outcome==='readable'?'当前身份可以列出该目录':outcome==='denied'?'Windows 拒绝列目录':'尚无法确认目录读取权限');
   }
   else{state.lastError=String(msg.message||'读取测试失败');toast('读取测试失败');}
   render();return;
  }
  if(msg.type==='desktop-error'){paSay('action-error','Windows 操作未完成');recordCoreActivity('后端通信错误',false);desktopBusy=false;state.lastError=String(msg.message||'本机操作失败').slice(0,600);if(!live())state.desktopConnection='failed';render();toast('本机操作失败，详见页面错误信息');}
 });
}
function coreActionLabel(operation){
 return ({'admin-create-user':'创建账户','admin-update-existing-user':'修改账户资料','admin-set-existing-user-enabled':'切换账户状态','admin-set-existing-user-password':'设置新密码','admin-reset-existing-user-password':'重置密码','admin-delete-existing-user':'删除普通账户','admin-create-share':'创建文件共享','admin-modify-share-access':'修改 SMB 授权','admin-unshare-existing':'停止文件共享','admin-update-share-description':'编辑共享备注','admin-refresh':'刷新系统状态'})[operation]||'Windows 管理操作';
}
function recordCoreActivity(label,ok){
 state.coreActivity.unshift({label,ok,at:new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})});
 state.coreActivity=state.coreActivity.slice(0,15);
}
function notice(){
 if(desktopDisconnected())return `<div class="modebar ${state.desktopConnection==='failed'?'demo':'real'}">${icon('activity',17)}<span><strong>${state.desktopConnection==='failed'?'Windows 连接失败':'正在读取真实 Windows 状态'}</strong> · 连接失败时不显示模拟用户，也不允许写入系统。</span></div>`;
 return `${state.lastCleanupInfo?`<div class="callout callout-dismissible">${icon('info',17)}<span class="callout-text">${esc(state.lastCleanupInfo)}</span>${elButton(icon('x',14),'dismiss-cleanup','iconbtn callout-close','title="关闭提示" aria-label="关闭提示"')}</div>`:''}${state.lastError?`<div class="callout danger callout-dismissible">${icon('alert',16)}<span class="callout-text"><strong>最近一次错误：</strong>${esc(state.lastError)}</span><span class="callout-actions">${elButton('复制错误','copy-last-error','btn tiny')}${elButton(icon('x',14),'dismiss-error','iconbtn callout-close','title="关闭错误提示" aria-label="关闭错误提示"')}</span></div>`:''}<div class="modebar ${real()?'real':'demo'}">${icon(real()?'shield-check':'info',16)}<span>${real()?`<strong>${live()?'Windows 本机管理':'导入快照 · 只读'}</strong> · ${esc(state.snapshot.capturedAt||'采集时间未知')} · 账户与共享来自 Windows 实际状态。`:'<strong>未连接 Windows</strong> · 请启动桌面程序，网页版不会伪造账户或共享。'}</span></div>`;
}

function modal(kind,html,actionLabel='下一步'){pending={kind};dlg.innerHTML=`<form id="dialogForm" method="dialog"><div class="dialog-head"><div class="mark">${icon('settings',20)}</div><h2>${kind}</h2>${elButton(icon('x'),'dialog-close','iconbtn')}</div><div class="dialog-body">${html}</div><div class="dialog-actions"><button type="button" class="btn ghost" data-action="dialog-close">取消</button><button type="submit" class="btn primary">${esc(actionLabel)} ${icon('arrow-right',16)}</button></div></form>`;dlg.showModal();paCue('dialog-open');}
function preview(title,lines,commit,danger=false){pending={kind:'preview',commit};dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon(danger?'alert':'shield-check',20)}</div><h2>${esc(title)}</h2>${elButton(icon('x'),'dialog-close','iconbtn')}</div><div class="dialog-body"><p class="muted">请确认本次操作的范围。这里是模拟执行预览，暂不改变 Windows。</p><div class="preview-list">${lines.map(l=>`<div>${icon('check',15)}<span>${esc(l)}</span></div>`).join('')}</div>${danger?`<div class="callout danger">${icon('alert',18)}这是敏感操作。未来真实后端需要额外验证权限、会话与回滚条件。</div>`:''}</div><div class="dialog-actions">${elButton('返回','dialog-close','btn ghost')}${elButton('确认模拟执行','apply-preview',`btn ${danger?'danger-btn':'primary'}`)}</div>`;dlg.showModal();paCue('dialog-open');}
function closeDialog(){const wasOpen=dlg.open;dlg.close();pending=null;delete dlg.dataset.password;if(wasOpen)paCue('dialog-close');}
function toast(msg){toastEl.textContent=msg;toastEl.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastEl.classList.remove('show'),2800);}
function log(event,detail){state.logs.unshift({id:'l'+Date.now(),time:new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}),event,detail,status:'demo'});}
function getUser(sid){return state.users.find(u=>u.sid===sid);}
function permission(p){return P.permissionSummary(p.smb,p.ntfs);}
function statCards(){
 const snap=real();
 const d=snap?.summary||null;
 const stats=snap?[
  [icon('folder-open',20),'普通共享',(snap.shares||[]).filter(x=>!x.special&&!String(x.name||'').endsWith('$')).length,`其中 SwitchLAN 托管 ${state.managedShares.length} 个 · 系统共享独立隐藏`],
  [icon('users',20),'本地普通账户',(snap.users||[]).filter(x=>!systemAccount(x)).length,`其中 SwitchLAN 托管 ${state.managedUsers.length} 个`],
  [icon('shield-check',20),'防火墙',d?.firewallEnabled===true?'已启用':d?.firewallEnabled===false?'存在关闭':'待核实','系统当前检测结果'],
  [icon('activity',20),'SMB 会话',sessionUncertain()?'未获取':d?.sessionCount??snap.sessions?.length??'—','权限不足时显示未获取']
 ]:[
  [icon('folder-open',20),'共享文件夹',state.shares.filter(s=>s.managed).length,'托管对象 · 示例'],
  [icon('users',20),'共享账户',state.users.filter(u=>u.managed).length,'模拟本地账户'],
  [icon('monitor',20),'白名单设备',state.peers.filter(p=>p.enabled).length,'已启用的来源'],
  [icon('activity',20),'活动会话',state.sessions.length,'会话仅供演示']
 ];
 return `<div class="stat-grid">${stats.map(([ic,n,v,h])=>`<div class="statcard"><div class="stat-top">${ic}<span>${n}</span></div><strong>${esc(v)}</strong><small>${h}</small></div>`).join('')}</div>`;
}
function availableLanInterfaces(){
 if(!real())return [];
 return (state.snapshot.interfaces||[]).flatMap(n=>(n.ipv4||[])
   .filter(v=>/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(v.ip||'') && (!n.status||/^(up|connected|已连接)$/i.test(n.status)))
   .map(v=>({ip:v.ip,prefix:v.prefix,name:n.name||'未命名网卡',speed:n.speed||'',
     virtual:!!n.isVirtual,profile:n.profile||'',index:n.interfaceIndex})));
}
function selectedLanInterface(){
 const available=availableLanInterfaces();
 return available.find(n=>n.ip===state.lanSelectedIp)||available.find(n=>/以太网|ethernet|wi-?fi|wlan|无线/i.test(n.name)&&!n.virtual)||available[0]||null;
}
function lanSubnet(ip){const v=String(ip||'').split('.');return v.length===4?v.slice(0,3).join('.')+'.0/24':'—';}
function sameLanAsScan(){return state.lanResults&&state.lanResults.localIp===selectedLanInterface()?.ip;}
function lanScanAllowed(){return live()&&!desktopBusy&&!state.lanScanning&&!!selectedLanInterface();}
function localLanIPv4(){
 if(!real())return null;
 const all=(state.snapshot.interfaces||[]).flatMap(iface=>(iface.ipv4||[]).map(a=>({ip:a.ip,prefix:a.prefix,name:iface.name||'',profile:iface.profile||''})));
 const privateAddr=a=>/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.ip||'');
 const active=all.filter(privateAddr);
 const score=a=>(/ethernet|以太网|wi-?fi|wlan|无线/i.test(a.name)?6:0)-(/vmware|virtual|hyper-v|vbox|loopback|vethernet|vpn|tap|wsl/i.test(a.name)?10:0);
 return active.sort((a,b)=>score(b)-score(a))[0]||null;
}
function lanHero(){
 if(!real())return '';
 const ni=localLanIPv4();if(!ni)return `<div class="lan-mini-hero unavailable">${icon('wifi',20)} <strong>没有获取到局域网私有 IPv4</strong><span>请检查当前网卡</span></div>`;
 return `<div class="lan-mini-hero liquid-banner"><div class="lan-mini-orb">${icon('wifi',22)}</div><div class="lan-mini-label"><small>本机局域网地址 · ${esc(ni.name)}</small><strong class="mono">${esc(ni.ip)}<em> /${esc(ni.prefix??'?')}</em></strong></div><div class="lan-mini-actions">${elButton(icon('copy',15)+' 复制 IP','copy-local-ip','btn tiny liquid-button')} ${elButton(icon('search',15)+' 发现设备','go-lan','btn tiny liquid-button')}</div></div>`;
}
function networkPanel(){const ni=real()?.interfaces?.find(x=>x.ipv4&&x.ipv4.length)||null, i=real()?(ni?{name:ni.name,ip:ni.ipv4[0]?.ip,prefix:ni.ipv4[0]?.prefix,category:ni.profile||'未知',speed:ni.speed||'—',gateway:'按实际路由表查看'}:{name:'未获取网卡',ip:'未获取',prefix:'—',category:'未获取',speed:'—',gateway:'未获取'}):state.interface;return `<section class="panel"><div class="panel-title"><h2>${icon('wifi',18)} 当前网络</h2>${badge(real()?(live()?'本机状态':'只读'):'以太网优先','blue')}</div><div class="networkhero"><div class="network-icon">${icon('monitor',28)}</div><div><strong>${esc(i.name||'未发现网卡')}</strong><div class="muted small">${esc(i.speed||'未知速度')} · ${esc(i.category||'未知配置文件')}</div></div></div><div class="detail-grid"><div><small>IPv4 地址</small><strong class="mono">${esc(i.ip||'未获取')}</strong></div><div><small>前缀长度</small><strong class="mono">/${esc(i.prefix??'—')}</strong></div><div><small>默认网关</small><strong>${esc(i.gateway||'—')}</strong></div><div><small>模式</small><strong>${real()?'Windows 快照':'模拟局域网'}</strong></div></div></section>`;}
function dashboard(){let d=real()?.summary;return `${head('控制总览','网络、文件共享和安全状态，一屏掌握。')}${statCards()}<div class="twocol"><div>${networkPanel()}<section class="panel"><div class="panel-title"><h2>${icon('power',18)} 共享访问控制</h2>${badge(real()?'只读':state.managedEnabled?'模拟开启':'模拟关闭',state.managedEnabled&&!real()?'green':'neutral')}</div><div class="control-strip"><div class="control-status ${state.managedEnabled&&!real()?'active':''}">${icon('shield-check',25)}</div><div><strong>${real()?'共享防火墙控制仍未接入（请手动检查 Windows 防火墙）':state.managedEnabled?'演示：托管规则已开启':'演示：托管规则已关闭'}</strong><p>${real()?'账户和共享请在各自页面管理；防火墙修改尚未接入。':'只模拟本工具规则，不会修改 Windows 内置防火墙或已有会话。'}</p></div></div><div class="inline-actions">${elButton(icon('power',16)+' '+(state.managedEnabled?'模拟关闭访问':'模拟开放访问'),'toggle-rule','btn primary',ro()?'disabled':'')}${elButton('查看安全检查','go-security','btn ghost')}</div></section></div><div><section class="panel"><div class="panel-title"><h2>${icon('shield-check',18)} 安全提示</h2>${badge('需要关注','amber')}</div><div class="alerts">${real()?
 `<div class="alert amber">${icon('alert',17)}快照是采集时刻的信息，不能证明当前外部设备绝对无法访问。</div><div class="alert muted">${icon('info',17)}当前只读阶段不计算复杂 ACL 的最终有效权限。</div>`:
 `<div class="alert amber">${icon('alert',17)}检测到可能存在的系统级宽泛允许规则（模拟）。</div><div class="alert muted">${icon('info',17)}IP 白名单仅限制来源，不能代替共享账户认证。</div><div class="alert muted">${icon('info',17)}开启新规则不会覆盖已有的其他宽泛规则。</div>`}</div>${elButton('进入安全中心 '+icon('arrow-right',15),'go-security','btn link')}</section><section class="panel"><div class="panel-title"><h2>${icon('book-open',18)} 今天学一个概念</h2></div><div class="tip-card"><span class="eyebrow">共享权限 × NTFS</span><h3>为什么两道门都要开？</h3><p>共享层允许修改、NTFS 只读时，通过这个共享访问仍受到只读约束；还要考虑组和继承。</p>${elButton('打开百科 '+icon('arrow-right',14),'go-knowledge','btn link')}</div></section></div></div>`;}
// Stage 3.5: selectable objects keep the action context visible. Writes still use
// the same reviewed Windows bridge and require an elevated, explicit confirmation.
function detailLine(label,value){return `<div class="inspector-field"><span>${esc(label)}</span><strong>${esc(value??'—')}</strong></div>`;}
function inspectorHeader(iconName,title,subtitle){return `<div class="inspector-heading"><div class="inspector-mark">${icon(iconName,23)}</div><div><span class="eyebrow">对象工作区 · Windows 当前状态</span><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div></div>`;}
function selectionIndex(items,kind){const chosen=state.focus[kind];const n=items.findIndex(o=>(kind==='user'?o.sid:o.name)===chosen);return n>=0?n:0;}
function userInspector(u,index){
 if(!u)return '<div class="empty inspector-empty">选择左侧账户，查看资料与可用操作。</div>';
 const writable=live()&&editableLocalUser(u),managed=live()&&isManagedUser(u.name);
 const groups=Array.isArray(u.groups)?u.groups:[];
 const reason=systemAccount(u)?'Windows 内置账户受保护':u.isAdministrator===true?'管理员组账户受保护':String(state.snapshot?.activeUserSid||'')===String(u.sid||'')?'当前登录账户受保护':!live()?'离线快照不可写入':'此账户暂不支持直接编辑';
 return `${inspectorHeader('users',u.name,'本地 Windows 账户')}
 <div class="inspector-tabs">${badge(u.enabled===false?'已禁用':'已启用',u.enabled===false?'neutral':'green')}${badge(userOrigin(u),managed?'blue':'neutral')}</div>
 <section class="core-primary-actions" aria-label="账户主要操作"><div>${icon('settings',18)}<strong>常用管理</strong><small>所有按钮只针对上方选中的账户</small></div><div class="core-action-toolbar">${writable?`${elButton(icon('settings',15)+' 编辑资料','admin-edit-user','btn ghost',`data-index="${index}"`)}${elButton(icon('key-round',15)+' 设置新密码','admin-reset-existing-user-password','btn ghost',`data-index="${index}"`)}${elButton(u.enabled===false?'启用账户':'禁用账户','admin-set-existing-user-enabled','btn ghost',`data-index="${index}" data-enabled="${u.enabled===false?'true':'false'}"`)}`:badge(reason,'neutral')}</div></section>
 <section class="inspector-section compact account-facts"><h3>账户资料</h3><div class="account-facts-grid"><div><small>显示名称</small><strong>${esc(u.fullName||'未设置')}</strong></div><div><small>上次登录</small><strong>${esc(toLocalTime(u.lastLogon))}</strong></div><div class="account-facts-note"><small>备注</small><strong>${esc(u.description||'未设置')}</strong></div></div></section>
 <details class="core-fold" open><summary>${icon('users',16)} 所属用户组 <span>${groups.length} 项</span></summary><div class="core-fold-body">${groups.length?`<div class="chips">${groups.map(g=>badge(g)).join('')}</div>`:'<p class="muted small">未获取组信息；不能认定没有组成员身份。</p>'}</div></details>
 <details class="core-fold"><summary>${icon('info',16)} 身份与限制</summary><div class="core-fold-body">${detailLine('SID',u.sid||'未知')}<p class="muted small">Windows 不允许查看已有明文密码。修改密码将替换旧密码，可能影响已有 SMB 凭据。</p></div></details>
 <details class="core-fold core-danger-fold"><summary>${icon('alert',16)} 危险操作 · 删除账户</summary><div class="core-fold-body"><p class="muted small">删除不可恢复账户身份；其他文件或权限可能保留 SID。请先确认不是常用账户。</p>${writable?elButton('删除选中账户','admin-delete-existing-user','btn danger-btn',`data-index="${index}"`):badge(reason)}</div></details>`;
}
function shareInspector(sh,index){
 if(!sh)return '<div class="empty inspector-empty">选择左侧共享，查看 Windows 实际权限。</div>';
 const ordinary=editableShare(sh),writable=live()&&ordinary,canAccess=writable&&editableShareAccess(sh);
 const managed=live()&&isManagedShare(sh.name);
 const unc=String.fromCharCode(92,92)+(state.snapshot?.computerName||'本机')+String.fromCharCode(92)+sh.name;
 const localIp=selectedLanInterface()?.ip||'';
 const ipUnc=localIp?String.fromCharCode(92,92)+localIp+String.fromCharCode(92)+sh.name:'';
 const ntfs=sh.ntfs||null,aces=Array.isArray(sh.permissions)?sh.permissions:[];
 const sourceUnreadable=sh.permissionsReadable===false;
 const aceRows=sourceUnreadable?'<p class="muted small">Windows 未能读取 SMB 授权。禁止在未知状态下覆盖权限。</p>':aces.map(a=>{
  const owner=(state.snapshot?.users||[]).find(u=>editableLocalUser(u)&&directLocalAce({permissions:[a]},u).length);
  return `<div class="inspector-access"><div><strong>${esc(a.account||'未知主体')}</strong><small>${esc(a.accessControlType||'未知')} · Windows SMB 共享层</small></div><div class="core-access-actions">${badge(rightName(a.accessRight||'Unknown'),a.accessControlType==='Deny'?'amber':'blue')}${canAccess&&owner?elButton('修改','admin-edit-share-access','btn tiny',`data-index="${index}" data-sid="${attr(owner.sid)}"`):''}</div></div>`;
 }).join('')||'<p class="muted small">没有返回直接 SMB 授权，不能据此判定无人有权访问。</p>';
 const ntfsRows=sh.ntfsReadable===false?'<p class="muted small">NTFS ACL 读取失败。</p>':ntfs?(ntfs.access||[]).map(a=>`<div class="inspector-access"><div><strong>${esc(a.identity||'未知主体')}</strong><small>${esc(a.inherited?'继承':'显式')} · ${esc(a.type||'')}</small></div><span class="tiny-text">${esc(a.rights||'未知')}</span></div>`).join()||'<p class="muted small">未列出规则，不能认定没有授权。</p>':'<p class="muted small">暂无 NTFS 文件系统 ACL 数据。</p>';
 const everyone=aces.some(a=>String(a.account||'').toLowerCase()==='everyone');
 return `${inspectorHeader('folder-open',sh.name,sh.path||'Windows SMB 共享')}
 <div class="inspector-tabs">${badge(sh.special?'系统管理共享':managed?'SwitchLAN 托管':'Windows 现有共享',managed?'blue':'neutral')}${badge('SMB 入口存在','green')}</div>
 <div class="core-object-summary"><span class="eyebrow">网络共享地址</span><strong class="mono">${esc(unc)}</strong><div class="core-action-toolbar">${elButton(icon('copy',14)+' 复制主机名路径','copy-unc','btn tiny ghost',`data-value="${attr(unc)}"`)}${ipUnc?elButton(icon('copy',14)+' 复制 IPv4 路径','copy-unc','btn tiny ghost',`data-value="${attr(ipUnc)}" title="当前网卡 IPv4；对方仍需与本机网络互通"`):''}${elButton(icon('copy',14)+' 复制连接说明','share-copy-guide','btn tiny ghost',`data-index="${index}"`)}${qrButton(ipUnc||shareConnectionInstructions(sh.name,unc),'共享连接二维码')}${writable?elButton('修改备注','edit-share-description','btn tiny ghost',`data-index="${index}"`):''}</div></div>
 <section class="core-primary-actions" aria-label="共享主要操作"><div>${icon('key-round',18)}<strong>共享访问授权</strong><small>选择账户，编辑 SMB 直接权限</small></div><div class="core-action-toolbar">${canAccess?elButton(icon('key-round',15)+' 编辑授权','admin-edit-share-access','btn ghost',`data-index="${index}"`):badge(writable?'授权读取失败':'只读共享')}</div></section>
 <div class="core-action-toolbar" style="margin:0 0 12px">${elButton(icon('shield-check',15)+' 打开权限分析','open-permission-analysis','btn ghost',`data-share="${attr(sh.name)}"`)}</div>
 <section class="inspector-section compact"><div class="core-section-title"><h3>SMB 高级共享授权</h3>${helpBubble('共享权限与 NTFS','这里列出 SMB 共享层规则。实际文件访问还受 NTFS、组成员身份及拒绝规则影响。')}${badge(aces.length+' 条','blue')}</div>${everyone?`<div class="core-inline-note">${icon('info',15)} Windows 返回了 Everyone 的 SMB 授权；这是共享层的真实记录，并不代表任何人都能读写文件。</div>`:''}${aceRows}</section>
 <details class="core-fold" open><summary>${icon('folder-open',16)} NTFS 文件系统权限 <span>${ntfs?.access?.length??'未知'} 条</span></summary><div class="core-fold-body">${detailLine('文件夹所有者',ntfs?.owner||'未获取')}${detailLine('继承',ntfs?ntfs.inheritanceProtected?'已禁用':'允许继承':'未知')}${ntfsRows}${ntfs?.truncated?'<p class="muted small">部分 ACL 未展示，不应据此推断最终权限。</p>':''}<p class="muted small">本版 NTFS 规则仅供核对，不会在修改 SMB 时自动重置。</p></div></details>
 <details class="core-fold"><summary>${icon('info',16)} 共享详情</summary><div class="core-fold-body">${detailLine('本机目录',sh.path||'系统虚拟路径')}${detailLine('备注',sh.description||'未设置')}${detailLine('权限判断','未做最终有效权限推算')}</div></details>
 <details class="core-fold core-danger-fold"><summary>${icon('alert',16)} 危险操作 · 停止共享</summary><div class="core-fold-body"><p class="muted small">只移除网络共享入口，保留磁盘文件；可能断开正在传输的客户端。</p>${writable?elButton('停止此共享（保留文件）','admin-unshare-existing','btn danger-btn',`data-index="${index}"`):badge('系统共享或只读状态')}</div></details>`;
}
function objectWorkbench(kind,items,selected,filter){
 const isUser=kind==='user',label=isUser?'账户':'共享';
 const searchKey=isUser?'users':'shares';
 const filtered=items.filter(o=>String(isUser?(o.name+' '+(o.fullName||'')+' '+(o.description||'')):(o.name+' '+(o.path||'')+' '+(o.description||''))).toLowerCase().includes(filter.toLowerCase()));
 const chosen=filtered.find(o=>(isUser?o.sid:o.name)===state.focus[kind])||filtered[0];
 const index=chosen?selected.indexOf(chosen):-1;
 return `<div class="workbench core-game-workbench"><section class="wb-list"><div class="wb-list-top"><div class="core-list-label"><span class="core-list-led"></span><strong>Windows 实际${label}</strong></div>${badge(filtered.length+' 项','blue')}</div><div class="wb-search">${icon('search',17)}<input id="${searchKey}WorkFilter" placeholder="搜索${label}名称与说明" value="${attr(filter)}" aria-label="搜索${label}" /></div><div class="wb-list-scroll">${filtered.map((o,i)=>{const key=isUser?o.sid:o.name;const active=chosen===o;return `<button type="button" class="wb-entry game-card ${active?'active':''}" style="--card-index:${Math.min(i,12)}" data-action="focus-${kind}" data-key="${attr(key)}" aria-pressed="${active}"><span class="wb-entry-icon">${isUser?icon('users',18):icon('folder-open',18)}</span><span class="wb-entry-copy" title="${attr(o.name)}"><strong>${esc(o.name)}</strong><small>${esc(isUser?(o.fullName||o.description||'本地账户'):(o.path||'系统虚拟共享'))}</small></span>${isUser?`<span class="account-status-dot ${o.enabled===false?'disabled':'enabled'}" title="${o.enabled===false?'已禁用':'已启用'}" aria-label="${o.enabled===false?'已禁用':'已启用'}"></span>`:o.special?badge('系统'):icon('chevron-right',16)}</button>`;}).join('')||`<div class="empty">没有匹配的${label}。调整搜索或筛选。</div>`}</div></section><section class="wb-inspector game-inspector" aria-label="${label}详情">${chosen?(isUser?userInspector(chosen,index):shareInspector(chosen,index)):`<div class="empty">暂无可显示的${label}详情</div>`}</section></div>`;
}
function coreActionCard(iconName,title,description,action,kind='default',disabled=false){
 return `<button type="button" class="core-action-card game-card ${kind==='primary'?'primary':''}" data-action="${action}" ${disabled?'disabled':''}>
 <span class="core-action-symbol">${icon(iconName,22)}</span><span class="core-action-copy"><strong>${title}</strong><small>${description}</small></span>${icon('arrow-right',19)}</button>`;
}
function coreActionDeck(kind){
 if(!live())return '';
 return `<section class="core-action-deck" aria-label="快捷操作">
 <div class="core-deck-title"><span class="core-deck-spark">✦</span><strong>快捷行动</strong><small>直接执行真实 Windows 管理操作</small></div>
 <div class="core-deck-grid">${kind==='share'?
  `${coreActionCard('plus','新建共享','选择文件夹和授权账户','admin-new-share','primary')}${coreActionCard('users','用户账户','查看或维护 Windows 本地用户','go-users')}${coreActionCard('wifi','扫描设备','发现局域网设备与 SMB 共享','go-lan')}`:
  `${coreActionCard('plus','创建账户','为共享建立独立身份','admin-new-user','primary')}${coreActionCard('folder-open','共享文件夹','继续配置 SMB 访问权限','go-shares')}${coreActionCard('wifi','扫描设备','发现局域网设备与 SMB 共享','go-lan')}`
 }</div></section>`;
}
function sharesPage(){
 const snap=real(),all=snap?.shares||[],items=scopedShares(all,state.shareScope);
 return `<div class="core-management-page">${head('文件共享',snap?'查看 Windows 现有共享，管理网络入口与访问授权。':'请连接 Windows 桌面程序。',elButton(icon('plus',16)+' 创建共享','admin-new-share','btn primary',!live()?'disabled':''))}${snap?`<div class="wb-toolbar">${sharePicker('shareScope',state.shareScope)}<span class="muted small">默认隐藏系统共享，仍可选择“所有共享”检查。</span></div>${objectWorkbench('share',items,all,state.filter.shares)}`:`<section class="panel"><div class="table-wrap"><table><tbody>${all.map(s=>`<tr><td>${esc(s.name)} · ${esc(s.path)}</td><td>${elButton('查看模拟详情','inspect-share-'+(s.id||s.name),'btn tiny')}</td></tr>`).join('')}</tbody></table></div></section>`}</div>`;
}
function usersPage(){
 const snap=real(),all=snap?.users||[],items=scopedUsers(all,state.userScope);
 return `<div class="core-management-page">${head('本地用户',snap?'管理本机账户资料、密码和启用状态。':'请连接 Windows 桌面程序。',elButton(icon('plus',16)+' 创建账户','admin-new-user','btn primary',!live()?'disabled':''))}${snap?`<div class="wb-toolbar">${userPicker('userScope',state.userScope)}<span class="muted small">内置账户默认隐藏；管理员 / 当前用户的操作仍由后端保护。</span></div>${objectWorkbench('user',items,all,state.filter.users)}`:`<section class="panel"><div class="table-wrap"><table><tbody>${all.map(u=>`<tr><td>${esc(u.name)}</td><td>${badge(u.enabled?'启用':'禁用')}</td></tr>`).join('')}</tbody></table></div></section>`}</div>`;
}
function permissionsPage(){if(real()){
 const shares=(state.snapshot?.shares||[]).filter(s=>!s.special&&!String(s.name||'').endsWith('$'));
 return `${head('权限中心','查看和修改电脑当前的普通 SMB 共享授权，而非仅 SwitchLAN 创建的共享。')}<div class="callout">${icon('info',16)}下表是 <strong>SMB 共享层的直接权限</strong>；NTFS ACL、组、拒绝规则和继承共同决定实际有效权限。修改后请验证实际访问。</div><section class="panel"><div class="table-wrap"><table><thead><tr><th>共享</th><th>直接授权</th><th>操作</th></tr></thead><tbody>${shares.map((s,i)=>`<tr><td><strong>${esc(s.name)}</strong><small class="path">${esc(s.path||'')}</small></td><td>${(s.permissions||[]).map(p=>`<div>${esc(p.account)} · ${badge(p.accessRight||'未知','blue')} · ${esc(p.accessControlType||'未知')}</div>`).join('')||'无可见授权'}</td><td>${elButton('打开共享工作区','focus-share-from-permissions','btn tiny',`data-key="${attr(s.name)}"`)}</td></tr>`).join('')||'<tr><td colspan="3">暂无普通共享。</td></tr>'}</tbody></table></div></section>`;
}
const users=state.users.filter(u=>u.managed),shares=state.shares.filter(s=>s.managed);return `${head('权限中心','账户 × 共享的授权矩阵；点击单元格可编辑 SMB 与 NTFS 两道权限。')}<section class="panel"><div class="table-wrap"><table class="matrix"><thead><tr><th>共享 / 账户</th>${users.map(u=>`<th>${esc(u.name)}</th>`).join('')}</tr></thead><tbody>${shares.map(s=>`<tr><td><div class="share-name">${icon('folder-open',16)} <strong>${esc(s.name)}</strong></div></td>${users.map(u=>{const p=s.permissions.find(x=>x.sid===u.sid);return `<td><button class="matrix-button" data-action="permission-${s.id}-${u.sid}">${badge(p?P.roleText[p.smb]:'无授权',p?.smb==='change'?'blue':p?.smb==='read'?'green':'neutral')}<small>SMB</small><span class="sep">/</span>${badge(p?P.roleText[p.ntfs]:'无授权',p?.ntfs==='change'?'blue':p?.ntfs==='read'?'green':'neutral')}<small>NTFS</small></button></td>`}).join('')}</tr>`).join('')}</tbody></table></div></section><div class="callout">${icon('info',17)}矩阵展示模拟的直接授权，不代表考虑组成员、继承、Deny 和其他入口后的实际有效权限。</div>`;}

function peersPage(){if(real())return `${head('局域网发现','主动扫描当前物理网卡所在的私有 IPv4 /24 网段。仅探测 TCP 445，不向外网扫描。',live()?elButton(icon('search',16)+' 扫描附近 SMB 设备','lan-scan','btn primary'):'')}<div class="callout">${icon('info',16)}这是手动触发的轻量扫描。445 连通≠登录成功，更≠有权打开共享文件；远端拒绝枚举时会如实显示。不会自动访问文件或尝试密码。</div>${state.lanResults?`<section class="panel"><div class="panel-title"><h2>扫描结果 · ${esc(state.lanResults.subnet||'')}</h2>${badge((state.lanResults.devices||[]).length+' 台 445 可连接','blue')}</div><p class="muted">${esc(state.lanResults.message||'')}</p><div class="table-wrap"><table><thead><tr><th>设备 IP</th><th>状态</th><th>枚举到的普通共享</th></tr></thead><tbody>${(state.lanResults.devices||[]).map(d=>`<tr><td class="mono">${esc(d.ip)}</td><td>${esc(d.status)}</td><td>${(d.shares||[]).length?d.shares.map(sh=>`<div class="mono">${esc(String.fromCharCode(92,92)+d.ip+String.fromCharCode(92)+sh)}</div>`).join(''):badge('未知或未列出')}</td></tr>`).join('')||'<tr><td colspan="3">未检测到可连接 TCP 445 的其他设备。</td></tr>'}</tbody></table></div></section>`:'<div class="empty">尚未发起扫描。点击上方按钮查看同一局域网内的 SMB 服务。</div>'}`;return `${head('可信设备','允许一个或多个 IPv4 地址 / 网段访问托管 SMB 服务。',elButton(icon('plus',16)+' 添加设备','new-peer','btn primary',ro()?'disabled':''))}<div class="twocol"><section class="panel"><div class="panel-title"><h2>${icon('monitor',18)} IP 白名单</h2>${badge(`${state.peers.filter(p=>p.enabled).length} 个已启用`,'blue')}</div><div class="peer-list">${state.peers.map(p=>`<div class="peer"><div class="peer-icon">${icon('monitor',19)}</div><div class="peer-details"><strong>${esc(p.name)}</strong><small class="mono">${esc(p.ip)}</small></div>${badge(p.enabled?'允许':'禁用',p.enabled?'green':'neutral')}${elButton(p.enabled?'暂停':'启用','toggle-peer-'+p.id,'btn tiny',ro()?'disabled':'')}${elButton(icon('x',15),'delete-peer-'+p.id,'iconbtn',ro()?'disabled':'')}</div>`).join('')}</div></section><section class="panel"><div class="panel-title"><h2>${icon('shield-check',18)} 白名单策略</h2></div><label class="fieldlabel" for="peerMode">访问范围</label><select id="peerMode" ${ro()?'disabled':''}><option value="allowlist" ${state.peerMode==='allowlist'?'selected':''}>指定 IP 白名单（推荐）</option><option value="subnet" ${state.peerMode==='subnet'?'selected':''}>允许整段子网（高风险）</option></select><p class="muted">IP 是连接来源，不是账户身份。即使加入白名单，依然需要通过 Windows SMB 凭据验证和权限检查。</p><div class="callout amber">${icon('alert',17)}真实版本必须在修改防火墙前扫描已有宽泛允许规则，否则白名单不能保证排除其他设备。</div></section></div>`;}
function securityPage(){
 const snap=real(), report=state.securityReport, profiles=snap?.firewallProfiles||[];
 const high=(report?.findings||[]).filter(x=>x.severity==='high').length;
 const medium=(report?.findings||[]).filter(x=>x.severity==='medium').length;
 const unknown=(report?.unknown||[]).length;
 const cards=report?`<div class="stat-grid"><div class="statcard"><div class="stat-top">${icon('alert',18)}<span>高风险线索</span></div><strong>${high}</strong><small>需优先人工确认</small></div><div class="statcard"><div class="stat-top">${icon('shield-check',18)}<span>中风险线索</span></div><strong>${medium}</strong><small>建议核对配置</small></div><div class="statcard"><div class="stat-top">${icon('info',18)}<span>未能核验</span></div><strong>${unknown}</strong><small>未检测不代表安全</small></div><div class="statcard"><div class="stat-top">${icon('activity',18)}<span>已执行检查组</span></div><strong>${esc(report.checks??'—')}</strong><small>${esc(report.capturedAt||'未知时间')}</small></div></div>`:'';
 const findings=(report?.findings||[]).map(x=>`<div class="alert ${x.severity==='high'?'red':x.severity==='medium'?'amber':'muted'}"><div><strong>${esc(x.title)}</strong><p>${esc(x.detail)}</p><small>建议：${esc(x.advice)}</small></div></div>`).join('');
 const unverified=(report?.unknown||[]).map(x=>`<div class="alert muted">${icon('info',16)} ${esc(x)}</div>`).join('');
 return `${head('安全中心','读取真实 Windows 本机 SMB、账户与防火墙配置，给出可复核的风险线索。',live()?elButton(icon('search',16)+' 开始风险扫描','security-scan','btn primary'):'')}
 <div class="callout">${icon('shield-check',17)}扫描只读，不会更改防火墙、用户或共享。它是有限范围的配置检查，不是杀毒或漏洞扫描，也不能证明某个账户的 NTFS 最终有效权限。</div>
 ${cards}
 <div class="twocol"><section class="panel"><div class="panel-title"><h2>${icon('shield-check',18)} 当前防火墙配置</h2>${badge(snap?'来自系统快照':'演示模式','blue')}</div>
 ${snap?`<div class="settings-list">${profiles.map(p=>`<div><span>${esc(p.name)}</span>${badge(p.enabled?'已启用':'关闭',p.enabled?'green':'amber')}</div>`).join('')||'<div>未获取防火墙配置；请查看快照警告。</div>'}</div>`:'<p class="muted">在 Windows 桌面程序中启动扫描后显示真实结果。</p>'}
 <p class="muted small">具体规则可能受网络配置、程序和组策略影响。不要向公网开放 TCP 445。</p></section>
 <section class="panel"><div class="panel-title"><h2>${icon('search',18)} 风险扫描结果</h2>${report?badge('已检查','green'):badge('尚未扫描','neutral')}</div>
 ${report?`${findings||'<div class="callout">本次检查范围内未发现明确的高/中风险线索，但不代表整机安全。</div>'}${unverified?`<h3>无法核验的项目</h3>${unverified}`:''}<p class="muted small">${esc(report.scope||'仅限已收集的本机配置。')}</p>`:`<div class="empty">尚未获取风险扫描结果。${live()?'点击“开始风险扫描”检查当前电脑。':'浏览器演示与导入快照无法触发实时检查。'}</div>`}
 </section></div>`;
}

function sessionsPage(){const s=real()?(Array.isArray(state.snapshot.sessions)?state.snapshot.sessions:[]):state.sessions;const logs=real()?[]:state.logs;return `${head('连接与日志','检查谁连接过共享以及哪些设置发生了变化。')}<section class="panel"><div class="panel-title"><h2>${icon('activity',18)} SMB 会话</h2>${badge(sessionUncertain()?'未获取':`${s.length} 个`,'blue')}</div><div class="table-wrap"><table><thead><tr><th>客户端</th><th>使用账户</th><th>连接信息</th><th></th></tr></thead><tbody>${s.map(x=>`<tr><td><strong>${esc(x.name||x.client||x.ip||'未知客户端')}</strong><div class="mono tiny-text">${esc(x.ip||'')}</div></td><td>${esc(x.account||x.username||'未知')}</td><td>${esc(x.connected||x.sessionId||'—')}</td><td>${real()?badge('只读'):elButton('模拟断开','drop-session-'+x.id,'btn tiny')}</td></tr>`).join('')||`<tr><td colspan="4">${sessionUncertain()?'会话数据未获取（可能权限不足），不能判断当前没有连接':'没有可显示的会话'}</td></tr>`}</tbody></table></div></section><section class="panel"><div class="panel-title"><h2>${icon('file',18)} 配置操作记录</h2></div><div class="timeline">${logs.map(l=>`<div class="log-row"><div class="logdot"></div><div><strong>${esc(l.event)}</strong><p>${esc(l.detail)}</p></div><time>${esc(l.time)}</time></div>`).join('')||'<div class="empty">只读快照不包含历史配置日志</div>'}</div></section>`;}
function knowledgePage(){const list=K.filter(x=>(x.term+x.desc+x.example+x.tag).toLowerCase().includes(state.knowledgeSearch.toLowerCase()));return `${head('知识百科','专业但不难懂。每个词条都是一句解释、一个真实例子。')}<div class="searchbox">${icon('search',19)}<input id="knowledgeSearch" placeholder="搜索 SMB、NTFS、ARP、路由表……" value="${attr(state.knowledgeSearch)}" autocomplete="off"/><span>${list.length} 个词条</span></div><div class="glossary-grid">${list.map(x=>`<article class="glossary-card"><span class="eyebrow">${esc(x.tag)}</span><h3>${esc(x.term)}</h3><p>${esc(x.desc)}</p><div class="glossary-example"><strong>例如</strong> ${esc(x.example)}</div></article>`).join('')||'<p>没有找到相关术语。</p>'}</div>`;}
function adminPage(){return `${head('管理工具','统一入口：实际账户和共享请直接在各自页面选择对象修改。')}
 <div class="hub-grid"><button type="button" class="hub-card" data-page="users">${icon('users',24)}<strong>账户管理</strong><small>资料、状态、密码与安全删除</small>${icon('arrow-right',17)}</button><button type="button" class="hub-card" data-page="shares">${icon('folder-open',24)}<strong>共享管理</strong><small>网络地址、授权、备注、停止共享</small>${icon('arrow-right',17)}</button><button type="button" class="hub-card" data-page="security">${icon('shield-check',24)}<strong>安全检查</strong><small>主动扫描 Windows 配置风险</small>${icon('arrow-right',17)}</button><button type="button" class="hub-card" data-page="peers">${icon('monitor',24)}<strong>局域网发现</strong><small>扫描可连通的 SMB 设备</small>${icon('arrow-right',17)}</button></div>
 <section class="panel"><div class="panel-title"><h2>${icon('settings',18)} 本机诊断</h2></div><p class="muted">检查读取权限与运行环境。管理操作需要 Windows UAC，后端会重新核验对象身份和受保护属性。</p><div class="inline-actions">${desktopAvailable()?elButton('重新读取 Windows','admin-refresh','btn primary'):badge('浏览器只读演示')}${desktopAvailable()?elButton('运行启动诊断','desktop-diagnostic','btn ghost'):''}</div></section>`;}
function desktopConnectionPage(){
 const fail=state.desktopConnection==='failed';
 return `<div class="pageheading"><div><h1>${fail?'Windows 本机连接失败':'正在加载 Windows 状态'}</h1><p>这是桌面管理程序，不会在连接失败时展示假的用户或共享。</p></div></div><section class="panel" style="max-width:850px"><div class="panel-title"><h2>${icon(fail?'alert':'activity',20)} ${fail?'连接诊断':'读取中'}</h2>${badge(fail?'真实操作已停用':'Windows 后端连接中',fail?'amber':'blue')}</div>${fail?`<div class="callout danger"><strong>Windows 返回的错误：</strong> ${esc(state.lastError||'后端尚未返回有效 Windows 状态。')}</div>`:'<div class="callout">正在从 Windows 获取本地用户、SMB 共享、网络和安全信息。操作按钮仅在状态读取成功后启用。</div>'}<p class="muted">请确认你运行的是 <code>Start-SwitchLAN.cmd</code>，而不是双击 <code>index.html</code>。若反复失败，可运行只读检查脚本 <code>Check-SwitchLAN.cmd</code>，并查看 <code>%TEMP%\SwitchLAN.Desktop.log</code>。</p><div class="inline-actions">${elButton(icon('rotate',16)+' 重新连接 Windows','admin-refresh','btn primary',desktopBusy?'disabled':'')}${elButton('运行本机诊断','desktop-diagnostic','btn ghost',desktopBusy?'disabled':'')}${state.lastError?elButton('复制错误信息','copy-last-error','btn ghost'):''}</div></section>`;
}
function coreBrowserGuide(){
 return `${head('请通过桌面程序打开','此网页不展示虚构的 Windows 用户和共享，也不支持管理操作。')}
 <section class="panel core-empty-panel"><div class="core-empty-icon">${icon('monitor',28)}</div><h2>尚未连接 Windows</h2><p class="muted">请在 Windows 电脑上双击 <code>Start-SwitchLAN.cmd</code>，再从桌面窗口读取真实本地账户和 SMB 共享。</p><p class="muted">你也可以在「设置与诊断」导入一份已脱敏的只读快照用于检查，但无法通过浏览器修改系统。</p>${elButton('查看设置与诊断','go-settings','btn primary')}</section>`;
}
const DEVICE_NOTES_KEY='switchlan-device-notes-v1';
const deviceNotes=new Map();
try{
 const saved=JSON.parse(localStorage.getItem(DEVICE_NOTES_KEY)||'{}');
 for(const [key,value] of Object.entries(saved)){
  if(value&&typeof value.note==='string')deviceNotes.set(key,{note:value.note.slice(0,60),known:value.known===true});
 }
}catch(_){}
const serviceLabels=new Map([[80,'HTTP'],[443,'HTTPS'],[5000,'Web'],[5001,'Web TLS'],[3389,'RDP'],[22,'SSH']]);
const serviceResults=new Map();
let peerToolPending=null;
let peerToolSerial=0;

function neighborFor(ip){
 if(topology.source!==selectedLanInterface()?.ip)return null;
 return topology.byIp.get(ip)||null;
}
function identifyDevice(ip,neighbor=neighborFor(ip)){
 const mac=window.SL_OUI?.normalize(neighbor?.mac)||'';
 const localIp=selectedLanInterface()?.ip||'';
 const key=mac?'mac:'+mac:'ip:'+localIp+'|'+ip;
 const saved=deviceNotes.get(key);
 return {ip,localIp,mac,key,brand:window.SL_OUI?.lookup(mac),note:saved?.note||'',known:saved?.known===true};
}
function deviceIcon(identity,scan,isGateway){
 if(isGateway)return 'router';
 const hostname=scan?.hostname||'';
 if(/^(iphone|ipad|android)/i.test(hostname))return 'phone';
 if(/^(playstation|nintendo|steamdeck)/i.test(hostname))return 'gamepad';
 if(scan?.port445&&/(^|[-_.])nas($|[-_.])/i.test(hostname))return 'nas';
 return identity.brand?.icon||'monitor';
}
function saveDeviceNote(key,record){
 if(record.note||record.known)deviceNotes.set(key,record);
 else deviceNotes.delete(key);
 let persistent=true;
 try{localStorage.setItem(DEVICE_NOTES_KEY,JSON.stringify(Object.fromEntries(deviceNotes)));}
 catch(_){persistent=false;}
 return persistent;
}
function serviceKey(identity){return identity.localIp+'|'+identity.ip;}
function serviceResult(identity){
 const result=serviceResults.get(serviceKey(identity));
 return result?.key===identity.key?result:null;
}
function deviceToolbar(identity){
 const {ip,mac,known}=identity;
 const data=`data-ip="${attr(ip)}"`;
 const usable=live()&&!!identity.localIp&&ip!==identity.localIp;
 const busy=desktopBusy||!usable;
 const pending=peerToolPending?.ip===ip&&peerToolPending.localIp===identity.localIp;
 const result=serviceResult(identity);
 return `<div class="lan-peer-tools"><div class="lan-peer-actions">
  ${elButton('编辑备注','lan-device-note','btn tiny ghost',data)}
  ${elButton(known?'取消已知':'标为已知设备','lan-device-known','btn tiny ghost',`${data} aria-pressed="${known}"`)}
  ${elButton(icon('power',13)+' 唤醒 (WOL)','lan-device-wol','btn tiny ghost',`${data} ${busy?'disabled':''} title="${mac?'需目标的有线网卡及 BIOS/UEFI 支持 WOL':'可手动填写目标有线网卡的 MAC'}"`)}
  ${elButton(icon('search',13)+(pending&&peerToolPending.type==='lan-probe-services'?' 正在探测…':' 探测常用服务'),'lan-device-services','btn tiny ghost',`${data} ${busy?'disabled':''}`)}
 </div>${result?`<div class="lan-peer-services" aria-label="最近一次常用端口探测结果">${result.ports.length?result.ports.map(port=>{
  const label=serviceLabels.get(port)+' '+port;
  return elButton(label,'lan-device-open','lan-peer-service',`${data} data-port="${port}" ${busy?'disabled':''} title="${port===22?'调用系统终端打开 SSH 连接':'快捷打开该服务'}"`);
 }).join(''):'<small>这 6 个端口均未建立 TCP 连接</small>'}</div>`:''}</div>`;
}
function runPeerTool(type,identity,payload={}){
 if(!live()||!identity.localIp||identity.ip===identity.localIp)return;
 const request=String(++peerToolSerial);
 const {ip,localIp}=identity;
 if(desktopPost(type,{request,ip,localIp,...payload})){
  peerToolPending={type,request,ip,localIp,key:identity.key};
  patchMap();patchLanList();
 }
}
function peerToolReply(msg){
 const job=peerToolPending;
 if(!job||msg.type!==job.type+'-result'||msg.request!==job.request)return;
 peerToolPending=null;
 desktopBusy=false;
 if(!msg.ok){toast(String(msg.message||'设备操作失败').slice(0,200));paSay('action-error','设备操作失败');}
 else if(job.type==='lan-probe-services'&&Array.isArray(msg.ports)){
  const ports=[...new Set(msg.ports)].filter(port=>serviceLabels.has(port));
  if(serviceResults.size>=64)serviceResults.delete(serviceResults.keys().next().value);
  serviceResults.set(serviceKey(job),{key:job.key,ports});
  toast('常用端口探测完成');
  paCue(ports.length?'trust-on':'select-off');
 }else if(job.type==='lan-wol'){
  toast(String(msg.result?.message||'广播请求已处理').slice(0,200));
  if(Number(msg.result?.sent)>0)paSay('wol-sent',job.ip);
  else paSay('action-error','唤醒广播未发送');
 }
 else if(job.type==='lan-open-service'){toast('已交给系统打开');paCue('portal-open');}
 patchMap();patchLanList();
}
function patchLanList(){
 const list=root.querySelector('.lan-result-list');
 if(!list)return;
 const html=lanListContents();
 if(list.peerMarkup===html)return;
 const active=list.contains(document.activeElement)?document.activeElement.dataset:null;
 const previous=jellyMotion()?jellyItems(list,'data-lan-card'):null;
 list.innerHTML=html;
 if(previous)jellyArrivals(list,'data-lan-card',previous);
 list.peerMarkup=html;
 if(active?.action)Array.from(list.querySelectorAll('button')).find(b=>
  b.dataset.action===active.action&&b.dataset.ip===active.ip&&b.dataset.port===active.port&&b.dataset.share===active.share
 )?.focus({preventScroll:true});
}
function lanDeviceCard(device){
 const expanded=!!state.lanExpanded[device.ip];
 const identity=identifyDevice(device.ip);
 const title=identity.note||device.hostname||device.ip;
 const haveSmb=!!device.port445;
 const shareNames=Array.isArray(device.shares)?device.shares:[];
 const pingLabel=device.ping?('Ping '+(Number.isFinite(Number(device.pingMs))?Number(device.pingMs)+'ms':'响应')):'Ping 无响应';
 const kind=deviceIcon(identity,device,topology.source===identity.localIp&&topology.cache?.gateways.includes(device.ip));
 const uncs=shareNames.map(name=>({name,path:'\\\\'+device.ip+'\\'+name}));
 return `<article class="lan-device-card game-card ${expanded?'expanded':''}" aria-label="设备 ${attr(device.ip)}" data-lan-card="${attr(device.ip)}">
   <div class="lan-device-top"><div class="lan-device-icon jelly-device" data-device-icon="${attr(kind)}">${icon(kind,20)}</div>
   <div class="lan-device-info"><strong>${esc(title)}</strong><small class="mono">${esc([device.ip,identity.brand?.brand,identity.known?'已知设备':''].filter(Boolean).join(' · '))}</small>${Array.isArray(device.services)&&device.services.length?`<div class="lan-mdns-tags">${device.services.slice(0,5).map(s=>`<span class="lan-mdns-chip">${esc(s)}</span>`).join('')}</div>`:''}</div>
   <div class="lan-device-tags">${badge(pingLabel,device.ping?'green':'neutral')}${badge(haveSmb?'TCP 445 可连接':'445 未就绪',haveSmb?'blue':'neutral')}</div>
   <div class="lan-device-actions">${elButton(icon('activity',15)+' 加入雷达','lan-to-radar','btn tiny ghost',`data-ip="${attr(device.ip)}" data-name="${attr(title)}"`)}${elButton(icon('gamepad',15)+' 检测游戏','lan-to-games','btn tiny ghost',`data-ip="${attr(device.ip)}"`)}${elButton(icon('rotate',16),'lan-rescan-one','iconbtn',`data-ip="${attr(device.ip)}" title="仅重测本设备" ${desktopBusy?'disabled':''}`)}
   ${elButton(icon('copy',15),'copy-ip','iconbtn',`data-value="${attr(device.ip)}" title="复制 IP"`)}
   ${elButton((haveSmb&&shareNames.length?`查看共享 (${shareNames.length})`:'诊断详情')+' '+icon(expanded?'chevron-down':'chevron-right',15),'lan-toggle-device','btn ghost',`data-ip="${attr(device.ip)}" aria-expanded="${expanded}"`)}</div></div>
   ${deviceToolbar(identity)}
   ${expanded?`<div class="lan-device-details">${haveSmb&&uncs.length?`<div class="lan-share-heading">${icon('info',14)} Windows 公布的共享名称（不是已经授权给你的文件夹）。请先测试读取，再决定是否连接。</div>${uncs.map(u=>{
    const key=device.ip+'|'+u.name,check=state.lanReadChecks[key];
    const checked=!!check,allowed=check?.readable===true,denied=check?.outcome==='denied';
    const permissionLabel=!checked?'读取权限未知':allowed?'当前身份可列目录':denied?'Windows 拒绝列目录':'读取结果未确认';
    const evidenceTime=checked&&check.checkedAt&&!Number.isNaN(Date.parse(check.checkedAt))?new Date(check.checkedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';
    return `<div class="lan-share-row"><span>${icon('folder-open',17)}<span><strong>${esc(u.name)}</strong><small class="mono">${esc(u.path)}</small>
    <span class="lan-access-state ${checked?(allowed?'lan-access-ok':denied?'lan-access-denied':'lan-access-unknown'):'lan-access-unknown'}">${icon(!checked||(!allowed&&!denied)?'circle-help':allowed?'check':'alert',13)} ${permissionLabel}</span>
    ${check?`<small class="lan-verified ${allowed?'':denied?'read-failed':'read-unknown'}">${esc(check.status)}${check.errorCode!=null?' · Windows 错误码 '+esc(check.errorCode):''}${evidenceTime?' · 本次验证 '+esc(evidenceTime):''}</small>`:''}</span></span>
    <div class="lan-share-actions">${elButton(checked?'重新验证':'验证读取','lan-share-check','btn tiny',`data-ip="${attr(device.ip)}" data-share="${attr(u.name)}" ${desktopBusy?'disabled':''}`)}
    ${elButton(allowed?'资源管理器打开':'尝试打开','lan-open-share','btn tiny ghost',`data-ip="${attr(device.ip)}" data-share="${attr(u.name)}" title="调用 Windows 资源管理器尝试连接；可能提示凭据，不能保证访问成功"`)}
    ${elButton(icon('copy',15),'copy-unc','iconbtn',`data-value="${attr(u.path)}" title="复制共享路径"`)}</div></div>`;}).join('')}`:
   `<div class="lan-diagnostic">${icon('info',18)}<div><strong>${haveSmb?'TCP 445 可达，但普通共享未列出':'设备响应不等于开启文件共享'}</strong><p>${esc(device.status||'共享名称未列出。可能没有共享，或远端不允许枚举。')}</p><p class="muted small">可点击“单独重测”重新检查，或联系设备所有者确认 SMB、网络配置及授权。</p></div></div>`}
   </div>`:''}</article>`;
}
function lanScanDevices(){
 return sameLanAsScan()&&Array.isArray(state.lanResults?.devices)?state.lanResults.devices:[];
}
function lanMatches(node){
 const identity=identifyDevice(node.ip,node.neighbor);
 const d=node.scan;
 if(state.lanFilter==='smb'&&!d?.port445)return false;
 if(state.lanFilter==='readable'&&!(d?.shares||[]).some(s=>state.lanReadChecks[node.ip+'|'+s]?.readable))return false;
 if(state.lanFilter==='known'&&!identity.known)return false;
 if(state.lanFilter==='unknown'&&identity.known)return false;
 const search=state.lanSearch.trim().toLowerCase();
 return [node.ip,d?.hostname,node.neighbor?.mac,identity.mac,identity.brand?.brand,identity.note,
  node.gateway?'默认网关':'',...(d?.shares||[])].join(' ').toLowerCase().includes(search);
}
function lanListContents(){
 const devices=lanScanDevices();
 const visible=devices.filter(d=>lanMatches({ip:d.ip,scan:d,neighbor:neighborFor(d.ip)}));
 if(visible.length)return visible.map(lanDeviceCard).join('');
 const fresh=sameLanAsScan();
 return `<div class="lan-empty">${icon('search',29)}<strong>${!fresh?'还没有当前网卡的扫描结果':devices.length?'没有匹配的设备':'未发现响应设备'}</strong><span>${!fresh?'选择网卡，然后点击开始扫描。':'可调整筛选条件，或检查对方设备和防火墙设置。'}</span>${lanScanAllowed()?elButton(icon('search',16)+' 开始扫描','lan-scan-empty','btn ghost'):''}</div>`;
}
const HEALTH_RECENT_MS=5*60*1000;
const health={nextRequest:0, pending:null, measurement:null, error:''};

function recentHealthTime(time){
 const age=Date.now()-Date.parse(time);
 return age>=-30000&&age<=HEALTH_RECENT_MS;
}
function healthSnapshot(){
 const nic=selectedLanInterface(), snap=real();
 const cache=nic&&topology.source===nic.ip?topology.cache:null;
 const gateway=cache?.gateways[0]||'';
 const scan=sameLanAsScan()?state.lanResults:null;
 const scanned=scan?new Set(scan.devices.filter(d=>d.ping===true||d.port445===true).map(d=>d.ip)).size:null;

 const rates=/^(\d+(?:[.,]\d+)?)\s*([kmg])?(?:bit[s]?\/s|b\/s|bps)$/i.exec(nic?.speed?.trim()||'');
 const units={k:0.001,m:1,g:1000};
 const rate=rates?Number(rates[1].replace(',','.'))*(units[rates[2]?.toLowerCase()]??0.000001):null;
 const link=rate&&Number.isFinite(rate)?rate:null;

 const neighborIds=new Map();
 for(const row of cache?.neighbors||[]){
  const device=identifyDevice(row.ip,row);
  neighborIds.set(device.key,device.known);
 }
 const neighbors=cache?neighborIds.size:null;
 const unknown=cache?Array.from(neighborIds.values()).filter(known=>!known).length:null;

 const readable=!!snap&&!snap.warnings?.some(w=>String(w).startsWith('SMB 共享 无法读取'));
 const shares=readable?snap.shares.filter(s=>!s.special&&!s.name.endsWith('$')):null;
 const aliases=new Set(['everyone','s-1-1-0','所有人']);
 if(typeof snap?.summary?.everyoneAccount==='string'&&snap.summary.everyoneAccount){
  const account=snap.summary.everyoneAccount;
  aliases.add(account.toLowerCase());
  aliases.add(account.split('\\').at(-1).toLowerCase());
 }
 const granted=shares?.filter(sh=>sh.permissionsReadable!==false&&sh.permissions?.some(ace=>
  String(ace.accessControlType).toLowerCase()==='allow'&&aliases.has(String(ace.account).trim().toLowerCase())
 )).length;
 const missing=shares?.filter(sh=>sh.permissionsReadable===false||!Array.isArray(sh.permissions)).length;
 const everyone=shares?granted>0?'发现 '+granted+' 个共享有直接允许'+(missing?'（另有 '+missing+' 项未采集）':''):
  missing?'未采集完整授权（'+missing+' 项）':'已读授权未发现直接允许':'未采集';

 const available=[];
 const manual=health.measurement;
 if(gateway&&manual?.gateway===gateway&&manual.localIp===nic.ip&&recentHealthTime(manual.capturedAt)){
  available.push({source:'手动 Ping',time:manual.capturedAt,samples:manual.samples.map(icmpMs=>({icmp:icmpMs===null?'unconfirmed':'ok',icmpMs}))});
 }
 if(gateway&&state.radarProbeSourceIp===nic.ip){
  const ids=state.radarTargets.filter(t=>t.ip===gateway).map(t=>t.id);
  for(const id of ids){
   const samples=(state.radarSamples[id]||[]).filter(s=>recentHealthTime(s.time)).slice(-5);
   if(samples.length)available.push({source:'网络雷达',time:samples.at(-1).time,samples});
  }
 }
 const observed=scan?.devices.find(device=>device.ip===gateway);
 const scanTime=observed?.observedAt||state.lanLastFinished;
 const canUseScan=gateway&&observed&&typeof observed.ping==='boolean'&&recentHealthTime(scanTime);
 available.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
 const evidence=available[0]||(canUseScan?{source:'最近扫描',time:scanTime,
  samples:[{icmp:observed.ping?'ok':'unconfirmed',icmpMs:observed.pingMs}]}:null);
 const {average,jitter}=radarMetrics(evidence?.samples||[]);
 const replies=evidence?.samples.filter(s=>s.icmp==='ok').length;
 const attempts=evidence?.samples.length;
 const risks=[];
 if(link!==null&&link<1000)risks.push('低于千兆');
 if(jitter!==null&&jitter>5)risks.push('高抖动');
 if(average!==null&&average>30)risks.push('网关时延偏高');
 if(evidence&&replies<attempts)risks.push('部分或全部 Ping 未确认');
 const ready=link>=1000&&attempts>=3&&replies===attempts&&jitter!==null&&average!==null&&!risks.length;
 const status=risks.length?'存在'+risks.join('、')+'风险':ready?'千兆就绪 · 网关观测平稳':link>=1000?'千兆链路 · 待补采样':'待采集';
 return {nic,cache,gateway,scan,scanned,neighbors,unknown,link,shares,granted,everyone,evidence,average,jitter,replies,attempts,risks,status,ready};
}

function healthCards(report){
 const {nic,cache,gateway,scanned,neighbors,unknown,link,shares,granted,everyone,evidence,average,jitter,replies,attempts}=report;
 const ms=value=>value===null?'未采集':value.toFixed(1)+' ms';
 const sampleText=evidence?evidence.source+' · '+mapClock(evidence.time)+' · '+replies+'/'+attempts+' 次响应':cache&&!gateway?'当前网卡未配置 IPv4 默认网关':'未采集 Ping';
 const card=(symbol,label,value,extra='',warn=false)=>`<section class="lan-health-card${warn?' health-warn':''}"><h3>${icon(symbol,18)} ${label}</h3><strong>${esc(value)}</strong><small>${esc(extra)}</small></section>`;
 return `<div class="lan-health-hero"><div><span>联机与内网串流</span><strong>${esc(nic?.name||'未采集网卡')}</strong></div>${badge(report.status,report.risks.length?'amber':report.ready?'green':'neutral')}</div>
 <div class="lan-health-grid">
  ${card('activity','网卡链路速率',link===null?'未采集':nic.speed,link!==null&&link<1000?(link<=100?'百兆瓶颈预警':'低于千兆链路预警'):'本机网卡报告的链路速率',link!==null&&link<1000)}
  ${card('router','默认网关 Ping',evidence?(replies?'收到响应':'未收到响应'):'未采集',sampleText,!!evidence&&replies<attempts)}
  ${card('activity','往返延迟 / 抖动',ms(average)+' / '+ms(jitter),'抖动取相邻成功 RTT 差值的平均',jitter>5||average>30)}
  ${card('monitor','扫描响应 / 邻居',`${scanned??'未采集'} / ${neighbors??'未采集'}`,`未标记为已知：${unknown??'未采集'}${cache?.capturedAt?' · 缓存 '+mapClock(cache.capturedAt):''}`)}
  ${card('folder-open','本机普通 SMB 共享',shares?shares.length+' 个':'未采集','来自最近 Windows 快照')}
  ${card('shield-check','Everyone 直接允许',everyone,'依据共享层已读取的授权记录',granted>0)}
 </div>
 <p class="muted small lan-health-note">链路标签基于本机速率与网关 Ping。ICMP 无响应可能由过滤造成，邻居数来自缓存。</p>`;
}
function patchHealth(){
 if(!dlg.open||pending?.kind!=='lan-health')return;
 const report=healthSnapshot();
 const body=dlg.querySelector('#lanHealthCards'), html=healthCards(report);
 if(body.healthMarkup!==html){body.innerHTML=html;body.healthMarkup=html;}
 dlg.querySelector('#lanHealthError').textContent=health.error;
 const button=dlg.querySelector('[data-action="lan-health-ping"]');
 button.disabled=!report.gateway||!live()||desktopBusy||!!health.pending;
 button.textContent=health.pending?'正在采样…':'Ping 网关 5 次';
}
function showHealth(){
 health.error='';
 pending={kind:'lan-health'};
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('activity',20)}</div><h2>局域网体检单</h2>${elButton(icon('x'),'dialog-close','iconbtn','aria-label="关闭"')}</div>
 <div class="dialog-body"><div id="lanHealthCards"></div><p class="lan-health-error" id="lanHealthError" role="status"></p></div>
 <div class="dialog-actions">${elButton('Ping 网关 5 次','lan-health-ping','btn ghost')}${elButton('复制脱敏摘要','lan-health-copy','btn primary')}</div>`;
 dlg.showModal();
 patchHealth();
 if(healthSnapshot().ready)paSay('checkup-pass','千兆链路 · 网关观测平稳');
}
function healthPing(){
 if(pending?.kind!=='lan-health'||health.pending||!live())return;
 const {nic,gateway}=healthSnapshot();
 if(!nic||!gateway)return;
 const request=String(++health.nextRequest);
 if(desktopPost('lan-health-ping',{localIp:nic.ip,gateway,request})){
  health.pending={request,localIp:nic.ip,gateway};
  health.error='';
  patchHealth();
 }
}
function healthReply(msg){
 const job=health.pending;
 if(!job||job.request!==msg.request)return;
 health.pending=null;
 desktopBusy=false;
 const r=msg.result;
 if(msg.ok&&r?.localIp===job.localIp&&r.gateway===job.gateway&&Array.isArray(r.samples)&&r.samples.length===5&&
    r.samples.every(ms=>ms===null||Number.isFinite(ms)&&ms>=0)){
  health.measurement=r;
  health.error='';
  if(healthSnapshot().ready)paSay('checkup-pass','千兆链路 · 网关观测平稳');
 }else{
  health.error=String(msg.message||'未采集到网关数据').slice(0,160);
 }
 patchHealth();
}
function healthSummary(){
 const r=healthSnapshot();
 const metric=n=>n===null?'未采集':n.toFixed(1)+' ms';
 return [
  'SwitchLAN 局域网体检单',
  '状态 '+r.status,
  '网卡链路 '+(r.link===null?'未采集':r.link+' Mbps'),
  '网关 '+(r.evidence?r.replies+'/'+r.attempts+' 次 Ping 响应':'未采集'),
  '平均 RTT '+metric(r.average)+'，抖动 '+metric(r.jitter),
  '最近扫描响应 '+(r.scanned??'未采集')+'，缓存邻居 '+(r.neighbors??'未采集')+'，未标记为已知 '+(r.unknown??'未采集'),
  '普通 SMB 共享 '+(r.shares?.length??'未采集')+'，Everyone '+r.everyone
 ].join('\n');
}

function qrButton(value,title){
 return elButton(icon('qr',15)+' 二维码','quick-qr','btn tiny ghost',`data-value="${attr(value)}" data-title="${attr(title)}"`);
}
function showTextQr(){
 modal('文本转二维码',`<label class="fieldlabel" for="qrText">要传给手机的文本</label><textarea class="qr-text" id="qrText" name="qrText" required rows="4" maxlength="${window.SL_QR.limit}" placeholder="输入文字、IPv4 地址或链接"></textarea><p class="muted small">最多 ${window.SL_QR.limit} 个 UTF-8 字节。内容仅在本机编码。</p>`,'生成二维码');
}
function showQr(value,title){
 let image;
 try{image=window.SL_QR.svg(value);}
 catch(error){return toast(error instanceof RangeError?error.message:'无法生成二维码');}
 pending={kind:'quick-qr',value};
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('qr',20)}</div><h2>${esc(title)}</h2>${elButton(icon('x'),'dialog-close','iconbtn','aria-label="关闭"')}</div>
 <div class="dialog-body qr-body"><div class="qr-frame">${image}</div><pre class="qr-payload">${esc(value)}</pre></div>
 <div class="dialog-actions">${elButton('复制内容','quick-qr-copy','btn primary')}${elButton('关闭','dialog-close','btn ghost')}</div>`;
 if(!dlg.open)dlg.showModal();
 dlg.querySelector('[data-action="quick-qr-copy"]').focus();
 paSay('copy-qr');
}
function showPoolMobileQr(){
 const p=state.pool.data;
 if(!p?.running||!p.mobileUrl)return toast('请先开启局域网文件池');
 if(!window.SL_QR)return copyText(p.mobileUrl);
 let image;
 try{image=window.SL_QR.svg(p.mobileUrl);}
 catch(err){return toast('无法生成直连二维码');}
 pending={kind:'quick-qr',value:p.mobileUrl};
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('phone',20)}</div><h2>手机 / 平板扫码直连文件池</h2>${elButton(icon('x'),'dialog-close','iconbtn','aria-label="关闭"')}</div>
 <div class="dialog-body qr-body pool-mobile-qr-body">
  <div class="qr-frame">${image}</div>
  <div class="pool-mobile-qr-tips">
   <strong>同一 Wi-Fi / 局域网免安装直连</strong>
   <p>用手机相机或浏览器扫码，即可直接下载文件池文件、从手机流式上传（单文件最高 512 MB），或互发跨设备剪贴板。</p>
   <small>仅限当前私有网段 (${esc(p.subnet||'LAN')}) 访问，采用 128 位高熵一次性令牌；退出或点击刷新令牌后旧链接立即失效。</small>
  </div>
  <pre class="qr-payload">${esc(p.mobileUrl)}</pre>
 </div>
 <div class="dialog-actions">${elButton(icon('rotate',15)+' 刷新令牌','pool-rotate-token','btn ghost')}${elButton(icon('copy',15)+' 复制直连地址','quick-qr-copy','btn primary')}${elButton('关闭','dialog-close','btn ghost')}</div>`;
 if(!dlg.open)dlg.showModal();
 dlg.querySelector('[data-action="quick-qr-copy"]')?.focus();
 paSay('copy-qr');
}
function showPoolPreviewDialog(preview){
 if(!preview)return;
 pending={kind:'pool-preview',preview};
 let bodyHtml='';
 if(preview.kind==='image'&&preview.dataUrl){
  bodyHtml=`<div class="pool-preview-img-wrap"><img src="${attr(preview.dataUrl)}" alt="${attr(preview.name||'图片预览')}" /></div>`;
 }else if(preview.kind==='text'){
  bodyHtml=`<pre class="pool-preview-text">${esc(preview.text||'')}</pre>${preview.truncated?'<p class="muted small">文件较大，仅在线展示前 64 KB；点击下方「保存到本地」可获取完整内容。</p>':''}`;
 }else{
  bodyHtml=`<div class="callout">${icon('info',16)}<span>${esc(preview.reason||'该文件类型暂不支持在线预览，请保存到本地打开。')}</span></div>`;
 }
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('eye',20)}</div><div class="dialog-heading"><h2>${esc(preview.name||'文件预览')}</h2><p>${formatExportBytes(preview.size||0)} · 局域网协作池免下载在线预览</p></div>${elButton(icon('x'),'dialog-close','iconbtn','aria-label="关闭"')}</div>
 <div class="dialog-body">${bodyHtml}</div>
 <div class="dialog-actions">${preview.kind==='text'?elButton(icon('copy',15)+' 复制全文','pool-preview-copy','btn ghost'):''}${elButton(icon('download',15)+' 保存到本地','pool-download','btn primary',`data-file-id="${attr(preview.fileId||'')}" data-file-name="${attr(preview.name||'')}"`)}${elButton('关闭','dialog-close','btn ghost')}</div>`;
 if(!dlg.open)dlg.showModal();
 paCue('dialog-open');
}
function lanPage(){
 const selected=selectedLanInterface(), d=state.lanResults, stale=!!d&&!sameLanAsScan();
 const devices=lanScanDevices();
 const smbDevices=devices.filter(x=>x.port445);
 const readableDevices=devices.filter(x=>(x.shares||[]).some(name=>state.lanReadChecks[x.ip+'|'+name]?.readable===true));
 const allMapNodes=mapDevices(true);
 const knownCount=allMapNodes.filter(n=>identifyDevice(n.ip,n.neighbor).known).length;
 const unknownCount=Math.max(0,allMapNodes.length-knownCount);
 const poolLive=!!state.pool.data?.running;
 const scanning=state.lanScanning;
 const elapsed=state.lanLastFinished?new Date(state.lanLastFinished).toLocaleString('zh-CN'):'尚未扫描';
 return `<div class="lan-workbench">
   <div class="lan-workbench-heading"><h1>局域网发现</h1>${elButton(icon('activity',16)+' 局域网体检','lan-health','btn tiny ghost')}${elButton(icon('layers',15)+(poolLive?` 文件池 · ${state.pool.data.peers?.length||1} 节点`:' 打开文件池'),'go-pool',`btn tiny ${poolLive?'lan-pool-live-btn':'ghost'}`)}${helpBubble('扫描规则','仅在你有权管理的网络上使用。支持全网段 /24 扫描与 1–2 秒「秒扫邻居」（仅探测当前 ARP 活跃邻居与网关）。共享权限以 Windows 的实际读取为准。')}</div>
   <div class="lan-console"><label class="lan-interface-control"><span>扫描网络 / 网卡</span><select id="lanInterface" ${scanning?'disabled':''} aria-label="选择扫描网卡">${availableLanInterfaces().map(n=>`<option value="${attr(n.ip)}" ${n.ip===selected?.ip?'selected':''}>${esc(n.name)} · ${esc(n.ip)}/${esc(n.prefix)} ${n.virtual?'(虚拟/VPN)':'(物理)'}</option>`).join('')||'<option>暂无活动私有 IPv4 网卡</option>'}</select><small>${selected?`${esc(selected.speed||'速度未知')} · ${selected.virtual?'虚拟网卡/VPN':'物理网卡'}`:'请连接网络并刷新本机状态'}</small></label>
   <div class="lan-compact-stat" role="button" tabindex="0" data-action="lan-filter-all" title="显示全部响应设备"><small>响应设备</small><strong>${devices.length}</strong></div>
   <div class="lan-compact-stat ${smbDevices.length?'available':''}" role="button" tabindex="0" data-action="lan-filter-smb" title="只显示 TCP 445 可连接设备"><small>SMB 设备</small><strong>${smbDevices.length}</strong></div>
   <div class="lan-run-area">${scanning?elButton(icon('x',16)+' 停止扫描','lan-cancel','btn lan-scan-stop'):
     `<div class="lan-run-buttons">${elButton(icon('zap',15)+' 秒扫邻居','lan-quick-scan','btn ghost lan-quick-btn',`${lanScanAllowed()?'':'disabled'} title="仅探测活跃 ARP 邻居与网关，约 1–2 秒完成"`)}${elButton(icon('search',17)+' '+(d?'全段重扫':'全段扫描'),'lan-scan','btn primary lan-scan-main',lanScanAllowed()?'':'disabled')}</div>`}
   <small title="${esc(elapsed)}">${scanning?`已探测 ${state.lanProgress.done}/${state.lanProgress.total}`:d&&!stale?`上次扫描 ${esc(elapsed)}`:stale?'已切换网卡，尚未扫描':'尚未扫描'}</small></div></div>
   <div class="lan-secondary-controls"><div><span class="mono">${esc(selected?.ip||'未获得 IP')}</span>${selected?elButton(icon('copy',14),'copy-local-ip','iconbtn',`title="复制扫描源 IP"`):''}<span class="lan-muted-prefix">${esc(lanSubnet(selected?.ip))}</span></div>
   <details class="lan-range-settings"><summary>${icon('settings',15)} 限定范围</summary><div class="lan-range-fields"><span>扫描主机号</span><input id="lanStartHost" type="number" min="1" max="254" value="${state.lanStartHost}" ${scanning?'disabled':''}/><span>至</span><input id="lanEndHost" type="number" min="1" max="254" value="${state.lanEndHost}" ${scanning?'disabled':''}/><small>限定当前网段最后一段，1–254</small></div></details></div>
   ${scanning?`<div class="lan-progress" role="status"><div class="lan-progress-bar" style="width:${Math.min(100,Math.round(state.lanProgress.done/state.lanProgress.total*100))}%"></div></div>`:''}
   ${stale?'<div class="lan-inline-note">已切换扫描网卡。旧结果属于另一网段，点击“全段扫描”或“秒扫邻居”获取当前网段设备。</div>':''}
   <div class="lan-results-heading"><div class="lan-filters"><button type="button" class="lan-filter ${state.lanFilter==='all'?'active':''}" data-action="lan-filter-all" aria-pressed="${state.lanFilter==='all'}">${state.lanView==='map'?'全部节点':'全部 ('+devices.length+')'}</button><button type="button" class="lan-filter ${state.lanFilter==='smb'?'active':''}" data-action="lan-filter-smb" aria-pressed="${state.lanFilter==='smb'}">TCP 445 (${smbDevices.length})</button><button type="button" class="lan-filter ${state.lanFilter==='readable'?'active':''}" data-action="lan-filter-readable" aria-pressed="${state.lanFilter==='readable'}">已验证可读 (${readableDevices.length})</button><button type="button" class="lan-filter ${state.lanFilter==='known'?'active':''}" data-action="lan-filter-known" aria-pressed="${state.lanFilter==='known'}">已知 (${knownCount})</button><button type="button" class="lan-filter ${state.lanFilter==='unknown'?'active':''}" data-action="lan-filter-unknown" aria-pressed="${state.lanFilter==='unknown'}">未标记 (${unknownCount})</button></div><input id="lanSearch" type="search" placeholder="搜索 IP、MAC、备注或共享" value="${attr(state.lanSearch)}" aria-label="搜索设备"/></div>
   <div class="lan-view-switch" role="group" aria-label="扫描结果布局">${elButton(icon('monitor',15)+' 实时拓扑','lan-view-map',`btn tiny ${state.lanView==='map'?'is-selected':''}`,`aria-pressed="${state.lanView==='map'}"`)}${elButton(icon('file',15)+' 设备列表','lan-view-list',`btn tiny ${state.lanView==='list'?'is-selected':''}`,`aria-pressed="${state.lanView==='list'}"`)}</div>
   ${state.lanView==='map'?lanMap():''}
   <div class="lan-result-list" ${state.lanView==='map'?'id="lan-list-details"':''}>${lanListContents()}</div>
   ${!live()?'<div class="lan-inline-note">请运行 Windows 桌面版连接本机后扫描。</div>':''}
   </div>`;
}
// Core 1.4: evidence-based analyzer. A name match is only a clue, never a token/EffectiveAccess calculation.
function permissionIdentityMatches(identity,name,computer){
 const raw=String(identity||'').trim().toLowerCase(),n=String(name||'').trim().toLowerCase(),pc=String(computer||'').trim().toLowerCase();
 return !!raw&&!!n&&(raw===n||raw===pc+'\\'+n||raw==='.\\'+n);
}
function analysisRuleList(entries,kind,subject,computer){
 if(entries===null)return `<div class="analysis-uncertain">${icon('alert',15)} Windows 未能读取${kind}授权。不能据此判断权限。</div>`;
 const rows=entries.map(a=>{
  const identity=kind==='SMB'?a.account:a.identity;
  const exact=permissionIdentityMatches(identity,subject.name,computer)||(!!subject.sid&&String(identity||'').toLowerCase()===String(subject.sid).toLowerCase());
  const group=(subject.groups||[]).some(g=>permissionIdentityMatches(identity,g,computer)||permissionIdentityMatches(identity,g,'BUILTIN'));
  const universal=/^(everyone|everyone\s*\(.*\)|s-1-1-0|authenticated users|nt authority\\authenticated users)$/i.test(String(identity||'').trim());
  return `<div class="analysis-rule ${exact?'analysis-exact':group||universal?'analysis-candidate':''}"><div><strong>${esc(identity||'未知主体')}</strong><small>${exact?'名称/SID 匹配所选账户':group?'名称匹配已读取的本地组':universal?'广泛身份组，需按认证上下文判断':'其他授权主体'} · ${kind==='SMB'?'共享层':a.inherited?'NTFS 继承规则':'NTFS 显式规则'}</small></div><div class="analysis-rule-right">${badge(a.accessControlType||a.type||'未知',/deny/i.test(a.accessControlType||a.type||'')?'amber':'neutral')}<span>${esc(a.accessRight||a.rights||'未知')}</span></div></div>`;
 }).join('');
 return rows||'<div class="analysis-uncertain">Windows 未返回可展示的授权项；不代表没有授权。</div>';
}
// Diagnostic clue only: absence of a visible name/group match is NOT an AccessCheck result.
function analysisMissingVisibleNtfsIdentity(entries,subject,computer){
 if(!Array.isArray(entries)||!subject)return false;
 const ids=[subject.name,subject.sid,...(Array.isArray(subject.groups)?subject.groups:[])];
 const broad=/^(everyone|s-1-1-0|authenticated users|nt authority\\authenticated users)$/i;
 return !entries.some(a=>{
  const raw=String(a.identity||'').trim();
  return broad.test(raw)||ids.some(id=>permissionIdentityMatches(raw,id,computer)||permissionIdentityMatches(raw,id,'BUILTIN')||raw.toLowerCase()===String(id||'').toLowerCase());
 });
}
function permissionsAnalysisPage(){
 const snap=real();
 const shares=(snap?.shares||[]).filter(s=>!s.special&&!String(s.name||'').endsWith('$'));
 const users=snap?.users||[];
 const share=shares.find(s=>s.name===state.permissionShare)||shares[0];
 const user=users.find(u=>u.sid===state.permissionUser)||users.find(u=>!systemAccount(u))||users[0];
 if(!snap)return `${head('权限分析','需要先读取 Windows 共享、NTFS 和账户信息。')}<div class="panel">请先连接 Windows 桌面程序，或导入只读快照。</div>`;
 const smb=share?.permissionsReadable===false?null:(share?.permissions||[]),ntfs=share?.ntfsReadable===true&&share.ntfs?share.ntfs.access:null;
 const ntfsPartial=!!share?.ntfs?.truncated;
 const groupStatusIncomplete=(snap.warnings||[]).some(w=>/组成员|本地组|所属组/.test(w));
 const accountKnown=!!(user&&user.groupsReadable!==false&&!groupStatusIncomplete);
 const ntfsClue=!!(share&&user&&accountKnown&&ntfs!==null&&!ntfsPartial&&analysisMissingVisibleNtfsIdentity(ntfs,user,snap.computerName));
 return `<div class="core-management-page">${head('权限分析 '+helpBubble('权限证据','高亮规则来自账户名、SID 或已知本地组匹配。Windows 对实际令牌、域与嵌套组、拒绝规则和继承进行访问检查。请以目标账户测试文件访问。'),'核对 SMB 共享授权与 NTFS 规则。')}
 <section class="panel analysis-picker"><div class="analysis-pick-grid"><label>选择 Windows 共享<select id="analysisShare">${shares.map(s=>`<option value="${attr(s.name)}" ${s===share?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label><label>选择本地账户<select id="analysisUser">${users.map(u=>`<option value="${attr(u.sid)}" ${u===user?'selected':''}>${esc(u.name)}${systemAccount(u)?' (内置)':''}</option>`).join('')}</select></label></div>
 ${share&&user?`<div class="analysis-context"><div><small>正在分析</small><strong>${icon('users',16)} ${esc(user.name)} ${icon('arrow-right',15)} ${icon('folder-open',16)} ${esc(share.name)}</strong><span class="mono">${esc(share.path||'路径未知')}</span></div>${badge('证据对照 · 非有效访问判定','blue')}</div>`:''}
 </section>
 ${!share||!user?'<section class="panel">没有足够的共享或账户信息可供分析。</section>':`
 <div class="analysis-summary"><div class="panel"><small>SMB 直接授权</small><strong>${smb===null?'读取失败':smb.length+' 条'}</strong><span>来自 Get-SmbShareAccess</span></div><div class="panel"><small>NTFS ACL</small><strong>${ntfs===null?'读取失败':ntfsPartial?'前 '+ntfs.length+' 条':ntfs.length+' 条'}</strong><span>${ntfsPartial?'ACL 已截断，不可视为完整':'来自 Get-Acl，最多采集 40 条'}</span></div><div class="panel"><small>本地组成员线索</small><strong>${accountKnown?user.groups.length+' 个':'未知'}</strong><span>不包含完整嵌套/域组 token</span></div></div>
 ${ntfsClue?`<div class="analysis-clue">${icon('info',18)}<div><strong>NTFS 排查线索：未发现与当前账户及已知组直接匹配的可见 ACE</strong></div></div>`:''}
 <div class="analysis-columns"><section class="panel"><div class="panel-title"><h2>${icon('shield-check',17)} SMB 共享层</h2>${badge(smb===null?'未知':'Windows 数据','blue')}</div>${analysisRuleList(smb,'SMB',user,snap.computerName)}</section>
 <section class="panel"><div class="panel-title"><h2>${icon('folder-open',17)} NTFS 文件系统</h2>${badge(ntfs===null?'不完整':'Windows 数据','blue')}</div>${share.ntfs?`<div class="analysis-owner">所有者：${esc(share.ntfs.owner||'未知')} · ${share.ntfs.inheritanceProtected?'已禁止继承':'允许继承'}</div>`:''}${ntfsPartial?'<div class="analysis-uncertain">规则已截断；下面仅展示已采集部分，不能作为完整的 NTFS 授权清单。</div>':''}${analysisRuleList(ntfs,'NTFS',user,snap.computerName)}</section></div>
 <section class="panel analysis-explanation"><div class="core-action-toolbar">${elButton('进入共享详情','analysis-go-share','btn primary',`data-share="${attr(share.name)}"`)}${live()?elButton(icon('rotate',15)+' 刷新 Windows 数据','admin-refresh','btn ghost'):''}</div></section>`}</div>`;
}
function connectionsPage(){
 const data=state.connections,ready=!!data&&data.sessionsReadable===true,canFiles=!!data&&data.filesReadable===true;
 const sessions=ready?data.sessions:[],files=canFiles?data.files:[];
 return `<div class="core-management-page">${head('SMB 当前连接 '+helpBubble('会话采集','当前页面展示其他设备访问本机 SMB 的会话。按需读取会话及已打开文件，权限不足时标记为未知。'),'本机入站 SMB 会话与打开文件。',live()?elButton(icon('rotate',16)+' 立即刷新','connections-refresh','btn primary',desktopBusy?'disabled':''):badge('请连接 Windows','neutral'))}

 ${state.connectionsError?`<div class="callout amber">${icon('alert',16)} ${esc(state.connectionsError)}</div>`:''}
 ${!data?`<section class="panel"><div class="connections-empty">${icon('activity',28)}<strong>尚未取得实时会话清单</strong><p>点击“立即刷新”读取本机 Get-SmbSession / Get-SmbOpenFile。</p>${live()?elButton('读取 SMB 会话','connections-refresh','btn ghost',desktopBusy?'disabled':''):''}</div></section>`:
 `<div class="analysis-summary"><div class="panel"><small>SMB 会话</small><strong>${ready?String(sessions.length):'未知'}</strong><span>${ready?'本次读取':'未获读取权限'}</span></div><div class="panel"><small>打开文件</small><strong>${canFiles?String(files.length):'未知'}</strong><span>${canFiles?'本次读取':'未获读取权限'}</span></div><div class="panel"><small>采集时间</small><strong class="connections-time">${esc(data.capturedAt||'未知')}</strong><span>手动快照，不自动更新</span></div></div>
 ${(data.warnings||[]).map(w=>`<p class="analysis-uncertain">${icon('alert',14)} ${esc(w)}</p>`).join('')}
 ${(data.sessionsTruncated||data.filesTruncated)?'<div class="callout amber">结果超过 200 条，清单仅显示前 200 项；以上数量不是完整总数。</div>':''}
 <section class="panel"><div class="panel-title"><h2>${icon('monitor',18)} 当前入站 SMB 会话</h2>${badge(ready?'已读取':'状态未知',ready?'green':'amber')}</div>
 ${ready?(sessions.length?`<div class="connection-list">${sessions.map(s=>`<article class="connection-row"><span class="connection-avatar">${icon('monitor',18)}</span><div><strong>${esc(s.client||'未知客户端')}</strong><small>${esc(s.username||'身份未知')} · 协议 ${esc(s.dialect||'未知')} · Session ID ${esc(s.sessionId||'未知')}</small></div><div class="connection-metrics"><b>${Number(s.numOpens)||0}</b><small>报告打开项</small></div></article>`).join('')}</div>`:'<div class="connections-empty"><strong>Windows 本次未报告活动 SMB 会话</strong><p>这不等于过去没有连接，也不证明没有正在进行的其他网络访问。</p></div>'):'<div class="analysis-uncertain">无法读取 SMB 会话；不能将“未知”显示为“0 台”。</div>'}</section>
 <section class="panel"><div class="panel-title"><h2>${icon('file',18)} 远端客户端打开的文件</h2>${badge(canFiles?'已读取':'状态未知',canFiles?'green':'amber')}</div>
 ${canFiles?(files.length?`<div class="connection-list">${files.map(f=>`<article class="connection-row"><span class="connection-avatar">${icon('file',17)}</span><div><strong>${esc(f.shareRelativePath||f.path||'路径未知')}</strong><small>${esc(f.client||'未知客户端')} · ${esc(f.username||'身份未知')}</small><small>本机路径：${esc(f.path||'未知')} · Session ${esc(f.sessionId||'未知')}</small></div></article>`).join('')}</div>`:'<div class="connections-empty">当前无 SMB 打开文件记录。</div>'):'<div class="analysis-uncertain">无法读取远程打开文件列表。</div>'}</section>`}</div>`;
}
// The cache and the last active scan have independent lifetimes and timestamps.
const topology = {
 source:'', request:'', serial:0, pendingAt:0, timer:0, paused:false,
 cache:null, byIp:new Map(), arrivals:new Set(), appeared:new Map(), error:'', events:[], focus:'', page:0, observer:null, stage:null
};
function mapSource(){
 return live() ? selectedLanInterface()?.ip||'' : '';
}
function mapClock(value){
 const d=new Date(value);
 return value&&Number.isFinite(d.getTime())?d.toLocaleTimeString('zh-CN',{hour12:false}):'—';
}
function mapRequest(){
 if(!topology.source||document.hidden||topology.paused)return;
 if(topology.request && Date.now()-topology.pendingAt<12000)return;
 if(topology.request){topology.error='读取超时，正在重试';patchMap();}
 topology.request=String(++topology.serial);
 topology.pendingAt=Date.now();
 window.chrome.webview.postMessage({type:'lan-neighbors',request:topology.request,localIp:topology.source});
}
function syncMap(){
 const ip=mapSource();
 if(ip!==topology.source){
  clearInterval(topology.timer);topology.timer=0;
  paLostInterface=false;
  serviceResults.clear();
  let savedEvents=[];
  try{
   const raw=JSON.parse(localStorage.getItem('switchlan-neighbor-history-v1')||'{}');
   if(ip&&Array.isArray(raw[lanSubnet(ip)]))savedEvents=raw[lanSubnet(ip)].slice(0,40);
  }catch(_){}
  Object.assign(topology,{source:ip,request:'',cache:null,byIp:new Map(),arrivals:new Set(),appeared:new Map(),error:'',events:savedEvents,focus:'',page:0});
 }
 const active=!!ip&&(state.page==='lan'||hud.active||paMiniMode)&&!document.hidden&&!topology.paused;
 if(!active){
  clearInterval(topology.timer);topology.timer=0;topology.request='';
 }else if(!topology.timer){
  mapRequest();topology.timer=setInterval(mapRequest,5000);
 }
}
function mapReply(msg){
 if(!topology.request||msg.request!==topology.request||mapSource()!==topology.source)return;
 topology.request='';
 const next=msg.snapshot;
 if(!msg.ok||next?.localIp!==topology.source||!Array.isArray(next.neighbors)||!Array.isArray(next.gateways)){
  topology.error=String(msg.message||'未能读取网卡邻居表').slice(0,180);
  if(topology.cache&&!paLostInterface&&/网卡已断开|地址已变更/.test(topology.error)){
   paLostInterface=true;paSay('disconnect','所选网卡断开或地址变更');
  }
  patchMap();patchHealth();paRender();return;
 }
 paLostInterface=false;
 let latestEvents=[];
 const previous=topology.cache;
 const oldRows=topology.byIp;
 const newRows=new Map(next.neighbors.map(n=>[n.ip,n]));
 const oldMacs=new Set(Array.from(oldRows.values(),row=>window.SL_OUI?.normalize(row.mac)||''));
 const newMacs=new Set(Array.from(newRows.values(),row=>window.SL_OUI?.normalize(row.mac)||''));
 for(const mac of topology.arrivals)if(!newMacs.has(mac))topology.arrivals.delete(mac);
 if(previous){
  const batch=[];
  for(const [ip,row] of newRows){
   const oldMac=oldRows.get(ip)?.mac;
   if(oldMac===row.mac)continue;
   const identity=identifyDevice(ip,row), mac=identity.mac;
   const unfamiliar=!!mac&&!oldMacs.has(mac)&&!identity.known;
   const label=oldMac?'MAC 变化':unfamiliar?'':'新邻居';
   if(unfamiliar)topology.arrivals.add(mac);
   topology.appeared.set(ip,Date.now());
   batch.push({ip,label,unfamiliar,time:next.capturedAt});
   serviceResults.delete(serviceKey(identity));
  }
  for(const ip of oldRows.keys())if(!newRows.has(ip)){
   topology.appeared.delete(ip);
   batch.push({ip,label:'移出缓存',time:next.capturedAt});
   serviceResults.delete(serviceKey(identifyDevice(ip)));
  }
  latestEvents=batch;
  topology.events=batch.concat(topology.events).slice(0,60);
  if(batch.length&&topology.source){
   try{
    const key='switchlan-neighbor-history-v1';
    const store=JSON.parse(localStorage.getItem(key)||'{}');
    store[lanSubnet(topology.source)]=topology.events.slice(0,60);
    localStorage.setItem(key,JSON.stringify(store));
   }catch(_){}
  }
  // A lost or reassigned IP must not retain a service badge on a newly seen device.
  topology.cache=next;topology.byIp=newRows;
  const changed=batch.length||previous.gateways.join('|')!==next.gateways.join('|');
  if(changed)patchLanList();
 }else{
  topology.cache=next;topology.byIp=newRows;patchLanList();
 }
 topology.error='';patchMap();patchHealth();hudPatchEvents();
 if(latestEvents.length){
  const event=latestEvents.find(e=>e.unfamiliar)||latestEvents.find(e=>e.label!=='移出缓存')||latestEvents[0];
  paNeighbor(event);
 }
 paRender();
}
function mapDevices(all=false){
 const nic=selectedLanInterface();
 const cache=nic && topology.source===nic.ip ? topology.cache : null;
 const rows=new Map();
 function row(ip){
  if(!rows.has(ip))rows.set(ip,{ip});
  return rows.get(ip);
 }
 for(const n of cache?.neighbors||[])row(n.ip).neighbor=n;
 for(const ip of cache?.gateways||[])row(ip).gateway=true;
 for(const d of sameLanAsScan()?state.lanResults.devices:[])row(d.ip).scan=d;
 return [...rows.values()].filter(node=>all||lanMatches(node)).sort((a,b)=>Number(!!b.gateway)-Number(!!a.gateway)||a.ip.localeCompare(b.ip,'en',{numeric:true}));
}
function mapType(n){return n.gateway?'gateway':n.scan?.port445?'smb':n.scan?.ping?'ping':n.neighbor?'neighbor':'unconfirmed';}
const mapTypes={gateway:'默认网关',smb:'SMB 服务',ping:'Ping 响应',neighbor:'ARP 邻居',unconfirmed:'未确认'};
function mapEvidence(n){
 const scanTime=Date.parse(n.scan?.observedAt||state.lanLastFinished);
 const now=Date.now(), age=now-scanTime;
 const scanResponded=!!(n.scan?.ping||n.scan?.port445);
 const targets=state.radarProbeSourceIp===topology.source?state.radarTargets.filter(t=>t.ip===n.ip):[];
 const recent=targets.map(t=>state.radarSamples[t.id]?.at(-1)).filter(sample=>{
  const elapsed=now-radarTimeMs(sample);
  return elapsed>=-1000&&elapsed<=Math.max(6000,state.radarInterval*2.5);
 }).sort((a,b)=>radarTimeMs(b)-radarTimeMs(a))[0];
 const active=recent&&(!Number.isFinite(scanTime)||radarTimeMs(recent)>=scanTime)?
  recent.icmp==='ok'||recent.tcp==='ok':scanResponded&&age>=0&&age<=30000;
 return {fresh:scanResponded&&age>=0&&age<4200||now-(topology.appeared.get(n.ip)||0)<4200,active};
}
function neighborEventLabel(e){
 return e.unfamiliar?'新设备接入'+(e.label?' · '+e.label:''):e.label;
}
function mapNode(n,readOnly=false){
 const kind=mapType(n),label=mapTypes[kind],chosen=!readOnly&&n.ip===topology.focus;
 const identity=identifyDevice(n.ip,n.neighbor), evidence=mapEvidence(n);
 const unfamiliar=topology.arrivals.has(identity.mac)&&!identity.known;
 const name=identity.note||(n.gateway?label:n.scan?.hostname||label);
 const rttTag=n.scan?.ping&&Number.isFinite(Number(n.scan.pingMs))?Math.round(Number(n.scan.pingMs))+'ms':'';
 const smbTag=n.scan?.port445?'SMB':'';
 const metaTag=[rttTag,smbTag].filter(Boolean).join(' · ');
 const tip=[name,n.ip,identity.brand?.brand,metaTag,unfamiliar?'新设备接入':evidence.active?'近期响应':'缓存 / 未确认'].filter(Boolean).join(' · ');
 const tag=readOnly?'div':'button',symbol=deviceIcon(identity,n.scan,n.gateway);
 return `<${tag} class="lan-map-node tm-node tm-${kind}${unfamiliar?' tm-unfamiliar':''}${evidence.fresh?' tm-fresh':''}" data-peer-ip="${attr(n.ip)}" data-evidence="${evidence.active?'active':'quiet'}" ${readOnly?'':`type="button" data-action="lan-map-focus" data-ip="${attr(n.ip)}" aria-pressed="${chosen}" aria-label="${attr(tip)}"`} title="${attr(tip)}">
 <i class="jelly-device" data-device-icon="${attr(symbol)}">${icon(symbol,readOnly?15:18)}</i><span><small class="tm-node-head"><em class="tm-dot"></em>${esc(name)}${metaTag?`<b class="tm-pill">${esc(metaTag)}</b>`:''}</small><strong>${esc(n.ip)}</strong>${identity.brand?`<small class="tm-vendor">${esc(identity.brand.brand)}</small>`:''}</span></${tag}>`;
}
function mapFacts(n,nic){
 const local=!n;
 const identity=n?identifyDevice(n.ip,n.neighbor):null;
 const facts=local?[
  ['IPv4',nic?.ip],['网卡',nic?.name],['前缀长度',nic?.prefix!=null?'/'+nic.prefix:null],['链路速率',nic?.speed]
 ]:[
  ['IPv4',n.ip],['MAC',n.neighbor?.mac],['厂商',identity.brand?.brand],['标记',identity.known?'已知设备':topology.arrivals.has(identity.mac)?'新设备接入':''],['邻居缓存',n.neighbor?(n.neighbor.kind==='static'?'静态记录':'动态记录'):'当前无记录'],
  ['上次扫描',n.scan?mapClock(n.scan.observedAt||state.lanLastFinished):'无记录'],
  ['ICMP',n.scan?(n.scan.ping?(Number.isFinite(n.scan.pingMs)?n.scan.pingMs+' ms':'收到响应'):'未收到响应'):'未探测'],
  ['TCP 445',n.scan?(n.scan.port445?'可连接':'未连接'):'未探测'],
  ['发现服务',Array.isArray(n.scan?.services)&&n.scan.services.length?n.scan.services.join(' / '):'']
 ];
 return `<aside class="tm-inspector"><div class="tm-kicker">${local?'本机源节点':'选中设备详情'}</div><h3>${esc(local?(state.snapshot?.computerName||'本机'):identity.note||n.scan?.hostname||mapTypes[mapType(n)])}</h3>
 <dl>${facts.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'—')}</dd></div>`).join('')}</dl>
 ${!local?`<div class="tm-actions">${elButton('复制 IP','copy-ip','btn tiny ghost',`data-value="${attr(n.ip)}"`)}
 ${n.scan?elButton('设备与共享','map-open-device','btn tiny ghost',`data-ip="${attr(n.ip)}"`):''}
 ${elButton('加入雷达','lan-to-radar','btn tiny ghost',`data-ip="${attr(n.ip)}" data-name="${attr(n.scan?.hostname||n.ip)}" ${state.radarRunning?'disabled':''}`)}
 ${elButton(icon('layers',13)+' 文件池协同','go-pool','btn tiny ghost')}</div>${deviceToolbar(identity)}`:`<div class="tm-actions">${elButton(icon('layers',13)+' 进入协作文件池','go-pool','btn tiny ghost')}</div>`}</aside>`;
}
function mapContents(){
 const nic=selectedLanInterface(),nodes=mapDevices(),limit=6;
 const pages=Math.max(1,Math.ceil(nodes.length/limit));
 topology.page=Math.min(topology.page,pages-1);
 const selectedIndex=nodes.findIndex(n=>n.ip===topology.focus);
 if(selectedIndex>=0)topology.page=Math.floor(selectedIndex/limit);
 const shown=nodes.slice(topology.page*limit,(topology.page+1)*limit);
 const selected=nodes[selectedIndex];
 const cache=topology.source===nic?.ip?topology.cache:null;
 const status=!live()?'只读快照':!nic?'无活动网卡':topology.paused?'已暂停':topology.error?'更新失败':cache?'实时 · 5 秒':'等待读取';
 const left=shown.filter((_,i)=>i%2===0),right=shown.filter((_,i)=>i%2===1);
 return {
 head:`<div class="tm-title"><div><h2>局域网拓扑</h2><small>${esc(nic?.name||'未选择网卡')} · IPv4</small></div></div><div class="tm-tools"><span class="tm-status" data-live="${!!cache&&!topology.paused&&!topology.error}"><i></i>${status}</span>${live()&&nic?elButton(topology.paused?'继续':'暂停','map-pause','tm-control',`aria-label="${topology.paused?'继续':'暂停'}读取邻居缓存"`):''}${hudWindowButton()}</div>`,
 graph:`<div class="tm-stage"><svg class="tm-wires" aria-hidden="true"></svg>
 <div class="tm-bank tm-left">${left.map(n=>mapNode(n)).join('')}</div>
 <button class="tm-origin" type="button" data-action="map-local" aria-pressed="${!selected}"><i>${icon('monitor',25)}</i><b>本机</b><code>${esc(nic?.ip||'—')}</code></button>
 <div class="tm-bank tm-right">${right.map(n=>mapNode(n)).join('')}</div></div>
 ${!shown.length?`<div class="tm-empty">${state.lanSearch||state.lanFilter!=='all'?'没有匹配的节点':cache?'当前无邻居记录，可运行主动扫描':'等待设备记录，可运行主动扫描'}</div>`:''}
 <div class="tm-chart-foot"><span>${nodes.length} 个匹配节点</span>${pages>1?`<div>${elButton('‹','map-prev','tm-control',`aria-label="上一页" ${topology.page===0?'disabled':''}`)} <span>${topology.page+1} / ${pages}</span> ${elButton('›','map-next','tm-control',`aria-label="下一页" ${topology.page===pages-1?'disabled':''}`)}</div>`:'<span>本机观察关系</span>'}</div>`,
 detail:mapFacts(selected,nic),
 foot:`<div class="tm-legend">${Object.entries(mapTypes).map(([k,l])=>`<span class="tm-${k}"><i></i>${l}</span>`).join('')}</div>
 <div class="tm-meta">连线表示本机观察关系 · 邻居缓存可保留历史地址</div>
 ${topology.error?`<p class="tm-error" role="status">${esc(topology.error)}${cache?' · 保留上次记录':''}</p>`:''}`,
 events:`<div class="tm-event-title"><b>邻居变化</b><small>最近 24 条</small></div>${topology.events.length?`<ul>${topology.events.map(e=>`<li><time>${esc(mapClock(e.time))}</time><strong class="${e.unfamiliar?'tm-new-event':''}">${esc(neighborEventLabel(e))}</strong><code>${esc(e.ip)}</code></li>`).join('')}</ul>`:`<span class="tm-noevents">${cache?'已建立基线，暂无变化':'等待读取网卡邻居表'}</span>`}`
 };
}
function lanMap(){
 return '<section class="lan-map-panel tm" aria-label="局域网拓扑"><header data-map="head"></header><div class="tm-body"><div class="tm-plot" data-map="graph"></div><div data-map="detail"></div></div><div data-map="foot"></div><footer><div class="tm-events" data-map="events"></div><small class="tm-time"></small></footer></section>';
}
function mapWires(){
 const stage=root.querySelector('.tm-stage');
 if(!stage)return;
 const panel=stage.closest('.tm');
 const inHud=panel.classList.contains('hud-map');
 const narrow=panel.clientWidth<=460;
 const layout=narrow?'narrow':panel.clientWidth<=700?'compact':'wide';
 if(panel.dataset.layout!==layout)panel.dataset.layout=layout;
 const box=stage.getBoundingClientRect(),origin=stage.querySelector('.tm-origin i').getBoundingClientRect();
 if(!box.width)return;
 const x=origin.left+origin.width/2-box.left,y=origin.top+origin.height/2-box.top;
 let animated=0;
 stage.querySelector('svg.tm-wires').innerHTML=[...stage.querySelectorAll('.tm-node')].slice(0,96).map(node=>{
  const b=node.getBoundingClientRect(),left=b.left+b.width/2-box.left<x;
  const tx=(inHud?b.left:left?b.right:b.left)-box.left;
  const ty=b.top+b.height/2-box.top;
  const path=inHud?`M${x} ${y} V${y+28} H${tx-6} V${ty} H${tx}`:narrow?`M${x} ${y} V${ty} H${tx}`:`M${x} ${y} H${(x+tx)/2} V${ty} H${tx}`;
  const active=node.dataset.evidence==='active';
  const spark=active&&animated++<24;
  return `<path class="tm-wire ${active?'tm-wire-active':'tm-wire-quiet'} ${node.getAttribute('aria-pressed')==='true'?'chosen':''}" d="${path}"/>${spark?`<path class="tm-wire-flow" d="${path}"/>`:''}`;

 }).join('');
}
function patchMap(){
 const panel=root.querySelector('.tm');
 if(!panel)return;
 const active=document.activeElement;
 const key=panel.contains(active)?active.dataset:null;
 const parts=hud.active?hudMapContents():mapContents();
 for(const [name,html] of Object.entries(parts)){
  const slot=panel.querySelector('[data-map="'+name+'"]');
  if(slot.mapMarkup!==html){
   const previous=name==='graph'&&jellyMotion()?jellyItems(slot,'data-peer-ip'):null;
   slot.innerHTML=html;slot.mapMarkup=html;
   if(previous)jellyArrivals(slot,'data-peer-ip',previous);
  }
 }
 const time=topology.cache?.capturedAt;
 const timeSlot=panel.querySelector('.tm-time');
 if(timeSlot)timeSlot.textContent=time?'缓存采集 '+mapClock(time):'';
 if(key?.action&&!active.isConnected){
  [...panel.querySelectorAll('button')].find(b=>b.dataset.action===key.action&&b.dataset.ip===key.ip&&b.dataset.port===key.port)?.focus({preventScroll:true});
 }
 const stage=panel.querySelector('.tm-stage');
 if(topology.stage!==stage){
  topology.observer?.disconnect();topology.stage=stage;
  topology.observer=new ResizeObserver(()=>setTimeout(mapWires,0));
  topology.observer.observe(panel);topology.observer.observe(stage);
  mapWires();
 }
}
document.addEventListener('visibilitychange',()=>{syncMap();if(!document.hidden)patchMap();});
const hud={active:false,ownsRadar:false,fullscreen:false,opening:0,scroll:0,stopping:false};
const trafficHistory=[];
let radarStartPending=false;

function startRadar(trafficOnly=false){
 const nic=selectedLanInterface();
 if(!live()||!nic||state.radarRunning||radarStartPending)return false;
 state.radarSourceIp=nic.ip;
 state.radarError='';
 state.radarLast=null;
 trafficHistory.length=0;
 if(!trafficOnly){
  state.radarProbeSourceIp=nic.ip;
  state.radarSamples={};
  state.radarEvents=[];
  state.radarScales={};
 }
 radarStartPending=true;
 window.chrome.webview.postMessage({type:'radar-start',localIp:nic.ip,intervalMs:state.radarInterval,
  targets:trafficOnly?[]:state.radarTargets});
 return true;
}
function enterHud(){
 if(hud.active||paMiniMode)return;
 hud.active=true;
 hud.scroll=root.querySelector('.content')?.scrollTop||0;
 // The dashboard may read local adapter counters while a user-selected radar
 // run continues independently. Entering never starts remote target probes.
 hud.ownsRadar=!hud.stopping&&startRadar(true);
 const opening=++hud.opening;
 render();
 root.querySelector('[data-action="hud-exit"]')?.focus();
 paSay('hud-enter','实时拓扑与网络雷达');
 document.documentElement.requestFullscreen?.().then(()=>{
  if(opening!==hud.opening&&!hud.active&&document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});
 }).catch(()=>{}); // If the host denies fullscreen, the window HUD stays usable.
}
function leaveHud(){
 if(!hud.active)return;
 hud.active=false;
 hud.opening++;
 if(hud.ownsRadar&&desktopAvailable()){
  hud.stopping=true;
  window.chrome.webview.postMessage({type:'radar-stop'});
 }
 hud.ownsRadar=false;hud.fullscreen=false;
 if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});
 render();
 const content=root.querySelector('.content');
 if(content)content.scrollTop=hud.scroll;
 root.querySelector('[data-action="hud-open"]')?.focus({preventScroll:true});
 paCue('hud-leave');
}
document.addEventListener('fullscreenchange',()=>{
 if(!hud.active)return;
 if(document.fullscreenElement)hud.fullscreen=true;
 else if(hud.fullscreen)leaveHud();
});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 if(paMiniMode){e.preventDefault();paControl('restore');return;}
 if(hud.active){e.preventDefault();leaveHud();return;}
 const help=root.querySelector('.ui-help[open]');
 if(help){help.open=false;help.querySelector('summary').focus();e.preventDefault();}
 else if(state.sidebarOpen){state.sidebarOpen=false;render();}
});

function hudWindowButton(){
 return elButton(icon('expand',16)+' 极客大屏','hud-open','btn ghost',`title="全屏看板 · Esc 退出"`);
}
function hudPanel(title,id,symbol,series){
 return `<section class="hud-card"><header><h2>${icon(symbol,17)} ${title}</h2><small id="${id}State"></small></header>
 <div class="hud-metrics" id="${id}Metrics"></div>
 <div class="hud-chart">
  <svg viewBox="0 0 420 118" preserveAspectRatio="none" role="img" aria-label="${title}曲线">
   <g class="hud-grid" aria-hidden="true"><path d="M0 10H420M0 42H420M0 74H420M0 106H420M0 10V106M105 10V106M210 10V106M315 10V106M420 10V106"/></g>
   <defs>${series.map(name=>`<linearGradient id="${id}-${name}-paint" class="hud-wave-${name}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="420" y2="0"><stop offset="0"/><stop offset="1"/></linearGradient>`).join('')}</defs>
   ${series.map(name=>`<path id="${id}-${name}" class="hud-wave" stroke="url(#${id}-${name}-paint)"/><circle id="${id}-${name}-point" class="hud-point hud-wave-${name}" r="2.6" visibility="hidden"/>`).join('')}
  </svg><p id="${id}Empty"></p>
 </div><footer id="${id}Scale"></footer></section>`;
}
function hudPage(){
 return `<div class="live-hud" aria-label="极客大屏">
  <header class="hud-header"><div class="hud-brand"><span>${icon('activity',24)}</span><h1>极客大屏</h1></div>
  <div data-pa-anchor class="pa-anchor"></div><div class="hud-controls">${glassButton()}${elButton(icon('minimize',16)+' 退出全屏 <kbd>Esc</kbd>','hud-exit','btn ghost')}</div></header>
  <main class="hud-layout"><section class="tm hud-map" aria-label="实时拓扑">
   <header data-map="head"></header><div class="hud-topo-scroll" data-map="graph"></div><footer data-map="foot"></footer>
  </section><div class="hud-streams">
   ${hudPanel('本机网卡吞吐','hudTraffic','activity',['rx','tx'])}
   ${hudPanel('雷达目标延迟','hudRtt','monitor',['rtt'])}
   <section class="hud-card hud-feed"><header><h2>${icon('wifi',17)} 邻居动态</h2><small>缓存观察</small></header><div class="hud-feed-scroll" data-hud="events"></div></section>
  </div></main></div>`;
}
function hudMapContents(){
 const nic=selectedLanInterface(), cache=topology.cache;
 const allNodes=mapDevices(true), nodes=allNodes.slice(0,256);
 const status=!live()?'等待 Windows 连接':topology.paused?'邻居读取已暂停':topology.error?'读取失败 · 保留已有记录':cache?'每 5 秒读取缓存':'等待邻居缓存';
 return {
  head:`<div class="tm-title"><h2>实时拓扑</h2><small>${esc(nic?.name||'未选择网卡')}</small></div><span class="hud-map-count">${nodes.length===allNodes.length?nodes.length:nodes.length+' / '+allNodes.length} 个观察节点</span>`,
  graph:`<div class="tm-stage hud-stage"><svg class="tm-wires" aria-hidden="true"></svg>
   <div class="tm-origin"><i>${icon('monitor',20)}</i><b>本机</b><code>${esc(nic?.ip||'—')}</code></div>
   <div class="hud-nodes">${nodes.map(n=>mapNode(n,true)).join('')}</div>
   ${!nodes.length?'<div class="tm-empty">暂无设备记录</div>':''}</div>`,
  foot:`<span>${esc(status)}</span><span><i class="hud-line-sample"></i> 近期响应</span><span><i class="hud-line-sample quiet"></i> 缓存 / 未确认</span>`
 };
}
function hudPatchEvents(){
 const list=root.querySelector('[data-hud="events"]');
 if(!list)return;
 const html=topology.events.length?`<ol>${topology.events.map(event=>`<li><time>${esc(mapClock(event.time))}</time><b class="${event.unfamiliar?'tm-new-event':''}">${esc(neighborEventLabel(event))}</b><code>${esc(event.ip)}</code></li>`).join('')}</ol>`:
  `<p class="hud-empty-copy">${topology.cache?'暂无邻居变化':'等待邻居缓存'}</p>`;
 if(list.hudMarkup===html)return;
 const scroll=list.scrollTop, height=list.scrollHeight;
 list.innerHTML=html; list.hudMarkup=html;
 if(scroll>4)list.scrollTop=Math.max(0,scroll+list.scrollHeight-height);
}
function recordHudTraffic(item){
 const time=Date.parse(item.capturedAt),traffic=item.traffic;
 if(!Number.isFinite(time))return;
 const rate=n=>Number.isFinite(n)&&n>=0?n:null;
 trafficHistory.push({time,rx:rate(traffic?.receiveBps),tx:rate(traffic?.sendBps)});
 if(trafficHistory.length>180)trafficHistory.shift();
}
function hudPaintChart(id,rows,keys,limit,seconds){
 const end=rows.at(-1)?.time, start=end-seconds*1000;
 for(const key of keys){
  let path='',last=null;
  for(const row of rows){
   if(!(row.time>=start))continue;
   const value=row[key];
   if(value===null){last=null;continue;}
   const x=Math.min(420,Math.max(0,420*(row.time-start)/(seconds*1000)));
   const y=106-96*value/limit;
   path+=(last&&row.time-last.time<=state.radarInterval*2.5?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);
   last={time:row.time,x,y};
  }
  root.querySelector('#'+id+'-'+key).setAttribute('d',path);
  const point=root.querySelector('#'+id+'-'+key+'-point');
  if(last){point.setAttribute('cx',Math.min(last.x,417));point.setAttribute('cy',last.y);}
  point.setAttribute('visibility',last?'visible':'hidden');
 }
}
function hudPatchTelemetry(){
 if(!hud.active)return;
 const label=(id,text)=>{root.querySelector('#'+id).textContent=text;};
 const latest=trafficHistory.at(-1), traffic=state.radarLast?.traffic;
 const rx=latest?.rx??null,tx=latest?.tx??null;
 const trafficSeconds=120;
 const wave=trafficHistory.filter(p=>p.time>=(latest?.time||0)-trafficSeconds*1000);
 const max=Math.max(1024,...wave.map(p=>Math.max(p.rx||0,p.tx||0)));
 label('hudTrafficState',traffic?.adapterName||(state.radarRunning?'采样中':'等待采样'));
 root.querySelector('#hudTrafficMetrics').innerHTML=`<span><i class="hud-key-rx"></i>接收 <strong>${radarFormatRate(rx)}</strong></span><span><i class="hud-key-tx"></i>发送 <strong>${radarFormatRate(tx)}</strong></span>`;
 label('hudTrafficEmpty',wave.some(p=>p.rx!==null||p.tx!==null)?'':state.radarError||'等待两次计数器读数');
 label('hudTrafficScale',`近 2 分钟 · 纵轴 0–${radarFormatRate(max)}`);
 hudPaintChart('hudTraffic',wave,['rx','tx'],max,trafficSeconds);

 const target=radarCurrentTarget(), history=target?(state.radarSamples[target.id]||[]):[];
 const rtt=radarVisible(history).map(s=>({time:radarTimeMs(s),rtt:radarSampleRtt(s)}));
 const last=rtt.at(-1);
 const rttMax=Math.max(10,...rtt.map(p=>p.rtt||0));
 label('hudRttState',target?.name||'未选择目标');
 root.querySelector('#hudRttMetrics').innerHTML=`<span><i class="hud-key-rtt"></i>ICMP RTT <strong>${last?.rtt!=null?last.rtt.toFixed(1)+' ms':'—'}</strong></span>${target?`<code>${esc(target.ip)}${target.port?':'+target.port:''}</code>`:''}`;
 label('hudRttEmpty',rtt.length?(rtt.some(row=>row.rtt!==null)?'':'此时间窗未收到 ICMP 响应'):'在雷达开始目标监控后显示');
 label('hudRttScale',rtt.length?`${hud.ownsRadar||!state.radarRunning?'上次监控 · ':''}近 ${state.radarWindowSec/60} 分钟 · 纵轴 0–${Math.ceil(rttMax)} ms`:'尚无目标采样');
 hudPaintChart('hudRtt',rtt,['rtt'],rttMax,state.radarWindowSec);
}
function formatExportBytes(bytes){
 if(!Number.isFinite(bytes)||bytes<=0)return '—';
 if(bytes>=1024*1024*1024)return (bytes/(1024*1024*1024)).toFixed(2)+' GB';
 if(bytes>=1024*1024)return (bytes/(1024*1024)).toFixed(1)+' MB';
 return Math.max(1,Math.round(bytes/1024))+' KB';
}
function patchExportProgress(){
 const wrap=document.getElementById('paExportProgressWrap');
 if(!wrap)return false;
 const exp=state.portableExport||{};
 const pct=Math.max(0,Math.min(100,Number(exp.percent)||0));
 const fill=wrap.querySelector('.jelly-progress-fill');
 const num=wrap.querySelector('.jelly-progress-pct');
 const stage=wrap.querySelector('.jelly-progress-stage');
 const detail=wrap.querySelector('.jelly-progress-detail');
 if(fill)fill.style.width=pct+'%';
 if(num)num.textContent=pct+'%';
 if(stage)stage.textContent=exp.stage||'正在打包…';
 if(detail)detail.textContent=exp.detail||'';
 wrap.setAttribute('aria-valuenow',String(pct));
 return true;
}
function settingsPage(){
 const snap=real(),history=state.coreActivity||[],warnings=snap?.warnings||[],exp=state.portableExport||{};
 const pct=Math.max(0,Math.min(100,Number(exp.percent)||0));
 const expProgress=exp.busy?`<div class="jelly-progress-card" id="paExportProgressWrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
  <div class="jelly-progress-head"><span class="jelly-progress-stage">${esc(exp.stage||'正在打包独立便携版…')}</span><strong class="jelly-progress-pct">${pct}%</strong></div>
  <div class="jelly-progress-track"><div class="jelly-progress-fill" style="width:${pct}%"><span class="jelly-progress-glow"></span></div></div>
  <div class="jelly-progress-foot"><small class="jelly-progress-detail">${esc(exp.detail||'准备打包运行文件')}</small><small>自动剔除源码与文档</small></div>
 </div>`:'';
 const expSummary=!exp.busy&&exp.result?`<div class="pa-export-receipt"><div><strong>${esc(exp.result.fileName)}</strong><small>${formatExportBytes(exp.result.sizeBytes)} · ${exp.result.fileCount} 个纯净运行文件 · 解压后双击 SwitchLAN Studio.exe 即可使用</small>${exp.result.sha256?`<div class="pa-export-sha"><span>SHA-256</span><code>${esc(exp.result.sha256)}</code>${elButton(icon('copy',13)+' 复制校验码','copy-export-sha','btn ghost tiny')}</div>`:''}</div>${elButton('打开所在文件夹','desktop-open-portable','btn ghost tiny')}</div>`:'';
 const expError=!exp.busy&&exp.error?`<p class="pa-export-error small">${esc(exp.error)}</p>`:'';
 return `<div class="core-management-page">${head('设置与诊断','主题偏好、便携分享与 Windows 连接检查。',desktopAvailable()?elButton(icon('rotate',16)+' 重载本机状态','admin-refresh','btn ghost',desktopBusy?'disabled':''):'')}${pa?.settings()||''}
 <section class="panel pa-export-panel"><div class="panel-title"><div><h2>${icon('download',18)} 导出极简便携包</h2><p class="muted small">打包给朋友开箱即用：仅含独立程序、界面音效与运行脚本，不含源码、文档、测试和任何个人数据。</p></div>${badge('免装 .NET · 解压即用','blue')}</div>
 <div class="core-action-toolbar">${desktopAvailable()?elButton(icon('download',16)+(exp.busy?` 正在导出 (${pct}%)…`:' 导出便携压缩包'),'desktop-export-portable','btn primary',exp.busy?'disabled':''):'<span class="muted small">请在 Windows 桌面程序中导出便携压缩包</span>'}${exp.result&&!exp.busy?elButton('定位压缩包','desktop-open-portable','btn ghost'):''}</div>${expProgress}${expError}${expSummary}</section>
 <div class="core-settings-grid core-settings-focused"><section class="panel"><div class="panel-title"><h2>${icon('settings',18)} 外观与体验</h2></div>
 <div class="core-setting-row"><div><strong>外观主题</strong><small>仅调整 SwitchLAN 界面</small></div>${elButton(state.theme==='light'?'切换到深色':'切换到浅色','theme','btn ghost')}</div>
 <div class="core-setting-row"><div><strong>液态玻璃效果</strong><small>高性能电脑可选择完整；低配可关闭</small></div><div class="core-glass-choice" role="group" aria-label="玻璃效果">${[['off','关闭'],['subtle','轻盈'],['full','完整']].map(([mode,title])=>elButton(title,'glass-mode',`btn tiny ${state.glassMode===mode?'is-selected':''}`,`data-mode="${mode}" aria-pressed="${state.glassMode===mode}"`)).join('')}</div></div>
 ${desktopAvailable()?`<div class="core-setting-row"><div><strong>关闭窗口时最小化到系统托盘</strong><small>文件池、拓扑观察与网络雷达可在后台静默驻留</small></div><div class="core-action-toolbar">${elButton(state.desktopPrefs?.minimizeToTray?'已开启托盘驻留':'直接退出程序','desktop-toggle-tray',`btn tiny ${state.desktopPrefs?.minimizeToTray?'primary':'ghost'}`)}${elButton('立即收进托盘','desktop-hide-tray','btn tiny ghost')}${elButton('彻底退出','desktop-exit','btn tiny danger-soft')}</div></div>`:''}
 <div class="core-setting-row"><div><strong>个性化配置备份与恢复</strong><small>导出或导入设备备注、已知信任名单、雷达目标与外观偏好（不含系统密码）</small></div><div class="core-action-toolbar">${elButton(icon('download',14)+' 导出配置 JSON','config-export','btn tiny ghost')}${elButton(icon('upload',14)+' 导入配置','config-import','btn tiny ghost')}</div></div></section>
 <section class="panel"><div class="panel-title"><h2>${icon('monitor',18)} Windows 连接状态</h2>${badge(live()?'已连接':snap?'只读快照':'未连接',live()?'green':'amber')}</div>
 ${detailLine('状态采集',snap?.capturedAt||'未获取')}${detailLine('本地账户',snap?String((snap.users||[]).filter(u=>!systemAccount(u)).length):'—')}${detailLine('普通共享',snap?String((snap.shares||[]).filter(s=>editableShare(s)).length):'—')}
 <div class="core-action-toolbar">${desktopAvailable()?elButton('运行环境自检','desktop-diagnostic','btn ghost',desktopBusy?'disabled':''):''}${desktopAvailable()&&state.desktopReportAvailable?elButton('打开诊断报告','desktop-open-report','btn ghost'):''}</div></section></div>
 <details class="core-settings-advanced"><summary>${icon('settings',17)} 高级工具与诊断信息 <span>展开</span></summary><div class="core-settings-advanced-body"><section class="panel"><h3>状态快照</h3><p class="muted small">含账户名称、SID 与共享路径；请勿公开原始文件。</p><div class="core-action-toolbar">${desktopAvailable()?elButton('导出本机快照','desktop-export','btn ghost'):''}${elButton('导入只读快照','import-snapshot','btn ghost')}</div></section>
 <section class="panel"><h3>活动网卡</h3><div class="diagnostic-nics">${availableLanInterfaces().map(n=>`<div><div><strong>${esc(n.name)}</strong><small>${n.virtual?'虚拟 / VPN':'物理网卡'} · ${esc(n.speed)}</small></div><code>${esc(n.ip)}/${esc(n.prefix)}</code></div>`).join('')||'<p>没有可用的私有 IPv4 网卡。</p>'}</div></section>
 <section class="panel"><h3>本次操作记录</h3><p class="muted small">仅本次会话内存记录，并非 Windows 审计日志。</p><div class="core-activity">${history.map(h=>`<div class="core-activity-row"><span>${icon(h.ok?'check':'alert',16)} ${esc(h.label)}</span><span>${badge(h.ok?'后端已返回':'失败',h.ok?'green':'amber')} <time>${esc(h.at)}</time></span></div>`).join('')||'<p class="muted">尚未进行管理操作。</p>'}</div></section>
 ${warnings.length?`<section class="panel"><h3>状态读取警告</h3>${warnings.slice(0,12).map(w=>`<p class="muted small">${icon('info',14)} ${esc(w)}</p>`).join('')}</section>`:''}</div></details></div>`;
}

// Game discovery never uses fake Windows devices. Protocol verification is distinct
// from successful TCP connection. Scan history is memory-only in this release.
function validGameAddress(value){
 const match=String(value).match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/);
 if(!match)return false;
 const [a,b,c,d,port]=match.slice(1).map(Number);
 return [a,b,c,d].every(n=>n>=0&&n<=255)&&port>=1&&port<=65535&&
  (a===10||a===172&&b>=16&&b<=31||a===192&&b===168);
}
function gameCard(item){
 const verified=item.verification==='verified',broadcast=item.verification==='advertised';
 const label=verified?'游戏协议已验证':broadcast?'收到 LAN 广播':'仅 TCP 可连接';
 const badgeType=verified?'green':broadcast?'blue':'neutral';
 const addr=String(item.ip||'')+':'+String(item.port||'');
 return `<article class="game-server-card">
  <div class="game-server-top"><div class="game-server-mark">${icon(item.game==='Minecraft'?'gamepad':'monitor',22)}</div>
   <div class="game-server-identity"><strong>${esc(item.title|| (verified?'已发现游戏服务器':item.game==='Minecraft'?'Minecraft 候选端点':item.game==='Terraria'?'Terraria 常用端口（待确认）':'自定义 TCP 端点'))}</strong><small>${esc(item.game||'游戏')} · ${esc(item.edition||'')} · ${esc(item.discovery||'')}</small></div>${badge(label,badgeType)}</div>
  ${item.version||item.online!==null&&item.online!==undefined?`<div class="game-server-stats">${item.version?`<div><span>游戏版本</span><strong>${esc(item.version)}</strong></div>`:''}${item.online!==null&&item.online!==undefined?`<div><span>在线玩家</span><strong>${esc(item.online)} / ${esc(item.maxPlayers??'?')}</strong></div>`:''}</div>`:''}
  <div class="game-server-address"><code title="${attr(addr)}">${esc(addr)}</code>${elButton(icon('copy',16)+' 复制地址','game-copy','btn ghost',`data-address="${attr(addr)}"`)}${validGameAddress(addr)?qrButton(addr,'游戏房间二维码'):''}${elButton(icon('activity',16)+' 监控','radar-import-game','btn ghost',`data-ip="${attr(item.ip)}" data-port="${attr(item.port)}" data-name="${attr(item.game||'游戏服务器')}"`)}</div>
 </article>`;
}
// Only genuine native samples may populate this dashboard; no synthetic time series.
function radarFormatRate(value){
 if(!Number.isFinite(value))return '—';
 const u=['B/s','KB/s','MB/s','GB/s'];let n=value,i=0;
 while(n>=1024&&i<3){n/=1024;i++;}
 return `${n.toFixed(n>=100?0:n>=10?1:2)} ${u[i]}`;
}
function radarMetrics(history){
 const valid=history.filter(x=>x.icmp==='ok'&&Number.isFinite(x.icmpMs));
 const ms=valid.map(x=>x.icmpMs);
 const loss=history.length?100*history.filter(x=>x.icmp!=='ok').length/history.length:null;
 const average=ms.length?ms.reduce((a,b)=>a+b,0)/ms.length:null;
 // Jitter-like RTT variation only across adjacent successful probes; never span timeouts.
 const changes=history.slice(1).flatMap((x,i)=>{const prior=history[i];return radarSampleRtt(x)!==null&&radarSampleRtt(prior)!==null?[Math.abs(x.icmpMs-prior.icmpMs)]:[];});
 const jitter=changes.length?changes.reduce((a,b)=>a+b,0)/changes.length:null;
 return {average,loss,jitter};
}
// Core 1.4.3: stable, right-anchored, timestamp-driven chart. Chart nodes survive each radar tick.
const RADAR_STEPS=[12,20,50,100,250,500,1000,2000,5000];
const RADAR_W=600,RADAR_H=170,RADAR_L=15,RADAR_R=548,RADAR_T=16,RADAR_B=143;
let radarHoverPoints=[];
let radarChartIdentity='';
let radarLastPaintedTime=NaN;
function radarTimeMs(s){const n=Date.parse(String(s?.time||''));return Number.isFinite(n)?n:NaN;}
function radarCurrentTarget(){return state.radarTargets.find(t=>t.id===state.radarSelected)||state.radarTargets[0]||null;}
function radarVisible(history){
 const latest=history[history.length-1];const end=radarTimeMs(latest);
 if(!Number.isFinite(end))return [];
 const from=end-state.radarWindowSec*1000;
 return history.filter(s=>{const t=radarTimeMs(s);return Number.isFinite(t)&&t>=from&&t<=end;});
}
function radarSampleRtt(s){return s.icmp==='ok'&&Number.isFinite(s.icmpMs)&&s.icmpMs>=0?s.icmpMs:null;}
function radarScaleFor(targetId,points){
 const peak=Math.max(0,...points.map(p=>radarSampleRtt(p)||0));
 let scale=state.radarScales[targetId];
 const target=RADAR_STEPS.find(v=>v>=peak*1.16)||Math.ceil(peak*1.16/1000)*1000||12;
 const sampleTime=radarTimeMs(points.at(-1));
 if(!scale){scale={max:target,hold:0,last:sampleTime};state.radarScales[targetId]=scale;}
 else if(target>scale.max){scale.max=target;scale.hold=0;}
 else if(target<scale.max&&sampleTime!==scale.last){
   const nextLower=RADAR_STEPS.filter(v=>v<scale.max).at(-1)||12;
   if(peak<=nextLower*.7)scale.hold++;else scale.hold=0;
   if(scale.hold>=5){scale.max=Math.max(target,nextLower);scale.hold=0;}
 }else if(target>=scale.max)scale.hold=0;
 scale.last=sampleTime;
 return scale.max;
}
function radarSparkline(history){
 const hist=history.slice(-28);const valid=hist.map(radarSampleRtt);
 if(!valid.some(v=>v!==null))return '<span class="radar-mini-empty" aria-label="暂无有效 RTT">—</span>';
 const top=Math.max(12,...valid.filter(v=>v!==null))*1.2;
 const coords=valid.map((v,i)=>v===null?null:[2+i*66/Math.max(1,hist.length-1),16-v/top*13]);
 const chunks=[];let run=[];
 for(const p of [...coords,null]){if(p)run.push(p);else if(run.length){chunks.push(run);run=[];}}
 const paths=chunks.map(parts=>`<path d="${parts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ')}"/>`).join('');
 const losses=coords.map((p,i)=>p===null?`<line x1="${(2+i*66/Math.max(1,hist.length-1)).toFixed(1)}" y1="14" x2="${(2+i*66/Math.max(1,hist.length-1)).toFixed(1)}" y2="18" class="mini-loss"/>`:'').join('');
 return `<svg class="radar-spark" viewBox="0 0 70 20" preserveAspectRatio="none" role="img" aria-label="最近 ${hist.length} 次监测的迷你 RTT 曲线">${paths}${losses}</svg>`;
}
function radarCurve(){
 return `<div class="radar-chart-wrap" id="radarChartWrap">
   <div class="radar-chart-toolbar"><div class="radar-legend"><span><i class="radar-key-live"></i> ICMP RTT</span><span><i class="radar-key-loss"></i> 未回复 / 未确认</span><small id="radarExtrema">等待采样</small></div>
    <div class="radar-chart-actions"><button class="radar-optics-switch liquid-button" type="button" data-action="radar-glass" title="切换液态折射级别（使用全局玻璃设置）" aria-label="液态玻璃效果：${state.glassMode==='full'?'完整':state.glassMode==='subtle'?'轻盈':'关闭'}，点击切换"><span class="radar-optics-gem" aria-hidden="true"></span><span>光学 ${state.glassMode==='full'?'完整':state.glassMode==='subtle'?'轻盈':'关闭'}</span></button>
    <div class="radar-window-tabs" role="group" aria-label="显示时间范围">${[60,120,300].map(s=>`<button type="button" class="radar-window-btn ${state.radarWindowSec===s?'active':''}" data-action="radar-window" data-seconds="${s}" aria-pressed="${state.radarWindowSec===s}">${s<60?s+'秒':s/60+'分钟'}</button>`).join('')}</div></div></div>
   <div class="radar-chart-stage" id="radarChartStage" aria-label="ICMP 实测延迟曲线图，可悬停查看每次探测">
    <!-- Optical layers sit BEHIND all numeric marks and chart paths. Never distort actual observations. -->
    <div class="radar-liquid-atmosphere" aria-hidden="true"></div>
    <div class="radar-liquid-refraction" aria-hidden="true"></div>
    <div class="radar-liquid-signal" id="radarGlassSignal" aria-hidden="true"></div>
    <svg class="radar-chart" id="radarChartSvg" viewBox="0 0 ${RADAR_W} ${RADAR_H}" preserveAspectRatio="none" role="img" aria-label="最近一段时间的真实 ICMP 往返时延；未收到响应以中断及竖带表示">
     <defs><linearGradient id="radarLineGradient" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4f6bed"/><stop offset="1" stop-color="#7863e7"/></linearGradient>
      <linearGradient id="radarAreaGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f6bed" stop-opacity=".24"/><stop offset=".55" stop-color="#7863e7" stop-opacity=".085"/><stop offset="1" stop-color="#7863e7" stop-opacity="0"/></linearGradient>
      <pattern id="radarLossPattern" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#ef4444" fill-opacity=".065"/><line x1="0" y1="0" x2="0" y2="7" stroke="#ed786e" stroke-opacity=".24" stroke-width="1.5"/></pattern>
      <clipPath id="radarPlotClip"><rect x="${RADAR_L}" y="${RADAR_T}" width="${RADAR_R-RADAR_L}" height="${RADAR_B-RADAR_T}"/></clipPath></defs>
     <g class="radar-grid" id="radarGrid"></g>
     <g class="radar-time-grid" id="radarTimeGrid"></g>
     <g clip-path="url(#radarPlotClip)"><g id="radarChartTrack"><g id="radarLossZones"></g><g id="radarAreaPaths"></g><g id="radarLinePaths"></g><g id="radarMarkers"></g></g></g>
     <g id="radarPointer" visibility="hidden"><line id="radarHoverRule" x1="0" x2="0" y1="${RADAR_T}" y2="${RADAR_B}"/><circle id="radarHoverCircle" r="4" cx="0" cy="0"/></g>
    </svg>
    <div class="radar-liquid-rim" aria-hidden="true"></div>
    <div class="radar-live-dot" id="radarLiveDot" hidden><span class="radar-live-pulse"></span><span class="radar-live-core"></span></div>
    <div class="radar-chart-tooltip" id="radarTooltip" hidden><div class="radar-tt-time"></div><strong class="radar-tt-value"></strong><small class="radar-tt-tcp"></small></div>
    <div class="radar-chart-empty-state" id="radarChartEmpty"><span class="radar-empty-symbol">${icon('activity',23)}</span><strong>等待真实采样</strong><span>添加目标并点击「开始实时监控」后显示 RTT 曲线</span></div>
   </div>
   <div class="radar-chart-caption"><span id="radarChartPeriod">尚无采样</span><span id="radarChartScale">纵轴 —</span></div>
  </div>`;
}
function radarDrawChart(animate=false){
 if(state.page!=='radar')return;
 const svg=root.querySelector('#radarChartSvg');if(!svg)return;
 const target=radarCurrentTarget();const id=target?.id||'';
 const history=target?(state.radarSamples[id]||[]):[];
 const points=radarVisible(history);
 const identity=id+'|'+state.radarWindowSec;
 if(identity!==radarChartIdentity){radarChartIdentity=identity;radarLastPaintedTime=NaN;radarHoverPoints=[];}
 const plotW=RADAR_R-RADAR_L,plotH=RADAR_B-RADAR_T;
 const yMax=radarScaleFor(id||'_none',points);
 const end=radarTimeMs(history[history.length-1]);
 const toX=t=>RADAR_R-(end-t)/(state.radarWindowSec*1000)*plotW;
 const toY=v=>RADAR_B-(Math.min(yMax,Math.max(0,v))/yMax)*plotH;
 const grid=root.querySelector('#radarGrid');
 grid.innerHTML=points.length?[0,.25,.5,.75,1].map(fr=>{const y=RADAR_T+fr*plotH;return `<line x1="${RADAR_L}" y1="${y}" x2="${RADAR_R}" y2="${y}"/><text x="${RADAR_W-6}" y="${y+4}" text-anchor="end">${(yMax*(1-fr)).toLocaleString('en-US',{maximumFractionDigits:1})} ms</text>`;}).join(''):[0,.25,.5,.75,1].map(fr=>{const y=RADAR_T+fr*plotH;return `<line x1="${RADAR_L}" y1="${y}" x2="${RADAR_R}" y2="${y}"/>`;}).join('');
 const timeGrid=root.querySelector('#radarTimeGrid');
 timeGrid.innerHTML=Number.isFinite(end)?[0,.5,1].map(f=>{
   const x=RADAR_L+(RADAR_R-RADAR_L)*f;
   const tickTime=new Date(end-(1-f)*state.radarWindowSec*1000).toLocaleTimeString('zh-CN',{hour12:false});
   return `<line x1="${x}" y1="${RADAR_T}" x2="${x}" y2="${RADAR_B}"/><text x="${x}" y="${RADAR_H-7}" text-anchor="${f===0?'start':f===1?'end':'middle'}">${tickTime}</text>`;
 }).join(''):'';
 const coords=points.map(s=>({...s,x:toX(radarTimeMs(s)),y:radarSampleRtt(s)===null?null:toY(s.icmpMs)}));
 radarHoverPoints=coords;
 const seg=[];let pending=[];
 for(const p of [...coords,null]){
   if(p&&p.y!==null){
     // Missed sampling intervals are 'not observed', not a line through unknown time.
     if(pending.length&&radarTimeMs(p)-radarTimeMs(pending.at(-1))>Math.max(1200,state.radarInterval*1.85)){seg.push(pending);pending=[];}
     pending.push(p);
   }else if(pending.length){seg.push(pending);pending=[];}
 }
 const paths=seg.map(run=>run.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' '));
 root.querySelector('#radarLinePaths').innerHTML=paths.map(d=>`<path d="${d}" class="radar-main-stroke"/>`).join('');
 root.querySelector('#radarAreaPaths').innerHTML=seg.filter(run=>run.length>1).map(run=>{const d=`M${run[0].x.toFixed(2)} ${RADAR_B} `+run.map(p=>`L${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')+` L${run.at(-1).x.toFixed(2)} ${RADAR_B} Z`;return `<path class="radar-main-area" d="${d}"/>`;}).join('');
 // A failed echo is an unconfirmed probe, not proof of packet loss or an offline host.
 const sampleBand=Math.max(3,Math.min(15,plotW*state.radarInterval/(state.radarWindowSec*1000)*.65));
 root.querySelector('#radarLossZones').innerHTML=coords.filter(p=>p.y===null).map(p=>`<rect x="${(p.x-sampleBand/2).toFixed(2)}" y="${RADAR_T}" width="${sampleBand.toFixed(2)}" height="${plotH}" class="radar-loss-band"/><line x1="${p.x}" x2="${p.x}" y1="${RADAR_B-5}" y2="${RADAR_B}" class="radar-loss-base"/>`).join('');
 const successful=coords.filter(p=>p.y!==null), rtts=successful.map(p=>p.icmpMs);
 const mean=rtts.length?rtts.reduce((a,b)=>a+b,0)/rtts.length:0;
 let markers='';
 coords.forEach((p,i)=>{
   if(p.y===null)return;
   if(i&&coords[i-1].y===null)markers+=`<circle cx="${p.x}" cy="${p.y}" r="4.2" class="radar-recovered"/>`;
   if(p.icmpMs>Math.max(15,mean*2.2))markers+=`<circle cx="${p.x}" cy="${p.y}" r="3.5" class="radar-spike"/>`;
 });
 root.querySelector('#radarMarkers').innerHTML=markers;
 root.querySelector('#radarExtrema').textContent=rtts.length?`最低 ${Math.min(...rtts).toFixed(1)} ms · 最高 ${Math.max(...rtts).toFixed(1)} ms`:'暂无有效 RTT';
 root.querySelector('#radarChartPeriod').textContent=points.length?`${state.radarWindowSec/60} 分钟窗口 · ${points.length} 次实测 · 右侧为最新`:'等待第一批 Windows 采样';
 root.querySelector('#radarChartScale').textContent=`纵轴 0–${yMax} ms`;
 root.querySelector('#radarChartEmpty').hidden=points.length>0;
 const live=root.querySelector('#radarLiveDot'), last=coords.at(-1);
 live.hidden=!(last&&last.y!==null);
 if(!live.hidden){live.style.left=(last.x/RADAR_W*100)+'%';live.style.top=(last.y/RADAR_H*100)+'%';}
 // Slide by actual elapsed timestamp interval; never simulate a new sample or smooth RTT magnitudes.
 const previous=radarLastPaintedTime;
 const current=Number.isFinite(end)?end:NaN;
 const track=root.querySelector('#radarChartTrack');
 if(track){
   track.getAnimations().forEach(a=>a.cancel());
   const dx=Number.isFinite(previous)&&Number.isFinite(current)?(current-previous)/(state.radarWindowSec*1000)*plotW:0;
   if(animate&&dx>0&&dx<plotW*.22&&typeof track.animate==='function'&&
      !document.hidden&&window.matchMedia('(prefers-reduced-motion: reduce)').matches===false&&
      !document.body.classList.contains('radar-low-power')){
     track.animate([{transform:`translateX(${dx}px)`},{transform:'translateX(0)'}],{duration:320,easing:'cubic-bezier(.22,1,.36,1)'});
   }
 }
 // Glass feedback is triggered only by a NEW native probe. The optics never create sample values.
 const stage=root.querySelector('#radarChartStage');
 if(stage){
  const currentProbe=history.at(-1);
  stage.dataset.probe=currentProbe?.icmp==='ok'?'reply':currentProbe?'unconfirmed':'waiting';
  stage.dataset.streaming=state.radarRunning?'true':'false';
  if(animate&&Number.isFinite(current)&&current>previous&&state.glassMode==='full'&&
      !document.hidden&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
   const signal=stage.querySelector('#radarGlassSignal');
   if(signal&&typeof signal.animate==='function'){
    signal.getAnimations().forEach(a=>a.cancel());
    signal.animate([{opacity:currentProbe?.icmp==='ok'?.5:.24,transform:'translateX(-3%) scale(.985)'},
                    {opacity:0,transform:'translateX(5%) scale(1.02)'}],{duration:850,easing:'ease-out'});
   }
  }
 }
 radarLastPaintedTime=current;
 // Pulse only upon a fresh successful native sample. No idle animation that implies fresh results.
 if(animate&&!live.hidden&&!document.hidden&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
   const pulse=live.querySelector('.radar-live-pulse');pulse.classList.remove('radar-pulse-on');void pulse.offsetWidth;pulse.classList.add('radar-pulse-on');
 }
 const tooltip=root.querySelector('#radarTooltip');if(tooltip)tooltip.hidden=true;
 const pointer=root.querySelector('#radarPointer');if(pointer)pointer.setAttribute('visibility','hidden');
}
function radarPatchLiveView(panel){
 const replacement=document.createElement('template');replacement.innerHTML=radarLiveView();
 const stale=panel.querySelector('#radarChartSvg');
 // If a target change or navigation replaced the view, create it once. Otherwise preserve the SVG DOM.
 if(!stale){panel.innerHTML=replacement.innerHTML;radarChartIdentity='';radarDrawChart(false);return;}
 for(const selector of ['.radar-panel-title','.radar-stat-grid','.radar-protocol-row','.radar-side-panel']){
   const old=panel.querySelector(selector), fresh=replacement.content.querySelector(selector);
   if(old&&fresh)old.replaceWith(fresh);
 }
 radarDrawChart(true);
}
function radarShowTooltip(e){
 const stage=e.target.closest('#radarChartStage');if(!stage||!radarHoverPoints.length)return;
 const bounds=stage.getBoundingClientRect(),x=(e.clientX-bounds.left)/bounds.width*RADAR_W;
 if(state.glassMode==='full'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
  stage.style.setProperty('--radar-light-x',((e.clientX-bounds.left)/bounds.width*100).toFixed(1)+'%');
  stage.style.setProperty('--radar-light-y',((e.clientY-bounds.top)/bounds.height*100).toFixed(1)+'%');
 }
 const closest=radarHoverPoints.reduce((prev,curr)=>Math.abs(curr.x-x)<Math.abs(prev.x-x)?curr:prev);
 if(Math.abs(x-closest.x)>Math.max(12,(RADAR_R-RADAR_L)*state.radarInterval/(state.radarWindowSec*1000)*.65)){
   radarHideTooltip();return;
 }
 const rule=root.querySelector('#radarHoverRule'),circle=root.querySelector('#radarHoverCircle');
 const group=root.querySelector('#radarPointer'),tip=root.querySelector('#radarTooltip');if(!rule||!group||!tip)return;
 rule.setAttribute('x1',closest.x);rule.setAttribute('x2',closest.x);group.setAttribute('visibility','visible');
 circle.setAttribute('visibility',closest.y===null?'hidden':'visible');
 if(closest.y!==null){circle.setAttribute('cx',closest.x);circle.setAttribute('cy',closest.y);}
 tip.querySelector('.radar-tt-time').textContent=new Date(radarTimeMs(closest)).toLocaleTimeString('zh-CN',{hour12:false});
 tip.querySelector('.radar-tt-value').textContent=closest.y===null?(closest.icmp==='timeout'?'ICMP 超时':'ICMP 未确认'):closest.icmpMs.toFixed(1)+' ms';
 const target=radarCurrentTarget();tip.querySelector('.radar-tt-tcp').textContent=target?.port?(closest.tcp==='ok'?`TCP ${target.port} 可连接`:closest.tcp==='timeout'?`TCP ${target.port} 超时`:closest.tcp==='refused'?`TCP ${target.port} 被拒绝`:`TCP ${target.port} 未确认`):'仅 ICMP 探测';
 tip.hidden=false;
 tip.style.left=Math.min(bounds.width-158,Math.max(8,closest.x/RADAR_W*bounds.width-70))+'px';
}
function radarHideTooltip(){const tip=root.querySelector('#radarTooltip'),g=root.querySelector('#radarPointer');if(tip)tip.hidden=true;if(g)g.setAttribute('visibility','hidden');}
function radarStatus(target,history){
 const last=history[history.length-1];
 if(!last)return badge('等待采样');
 if(last.icmp==='ok'&&target.port>0&&last.tcp!=='ok')return badge('主机响应 / 端口未确认','amber');
 if(last.icmp==='ok'||last.tcp==='ok')return badge('收到响应','green');
 return badge('连通性未确认','amber');
}
function radarLiveView(){
 const t=state.radarTargets.find(x=>x.id===state.radarSelected)||state.radarTargets[0];
 const hist=t?(state.radarSamples[t.id]||[]):[];
 const latest=hist[hist.length-1];const metrics=radarMetrics(hist);
 const traffic=state.radarLast?.traffic;
 return `<div class="radar-monitor-grid">
  <section class="radar-detail-panel">
   <div class="radar-panel-title"><div><strong>${t?esc(t.name):'选择一个监测目标'}</strong><small>${t?esc(t.ip)+(t.port?':'+t.port:'')+' · '+(t.port?'ICMP + TCP':'仅 ICMP'):'最多添加 8 台电脑，也可以只监测当前网卡流量'}</small></div>${t?radarStatus(t,hist):badge('未选择')}</div>
   <div class="radar-stat-grid">
    <div><strong>${metrics.average===null?'—':metrics.average.toFixed(1)+' ms'}</strong><small>ICMP 平均时延</small></div>
    <div><strong>${metrics.loss===null?'—':metrics.loss.toFixed(0)+'%'}</strong><small>ICMP 未回复率</small></div>
    <div><strong>${metrics.jitter===null?'—':metrics.jitter.toFixed(1)+' ms'}</strong><small>RTT 波动（差值均值）</small></div>
   </div>
   ${radarCurve()}
   <div class="radar-protocol-row"><span>ICMP：${latest?esc(latest.icmp==='ok'?'收到响应':latest.icmp==='timeout'?'超时 / 可能被过滤':'未能确认'):'尚未检测'}</span><span>${t?.port?`TCP ${t.port}：${latest?esc(latest.tcp==='ok'?'可连接（'+latest.tcpMs+'ms）':latest.tcp==='refused'?'连接被拒绝':latest.tcp==='timeout'?'连接超时':'未能确认'):'尚未检测'}`:'未设置 TCP 端口'}</span></div>
   
  </section>
  <section class="radar-side-panel">
   <h3>${icon('activity',17)} 本机网卡实时流量</h3><small>${esc(traffic?.adapterName||selectedLanInterface()?.name||'等待网卡采集')}</small>
   <div class="radar-traffic-row"><div><span>下载 / 接收</span><strong>${radarFormatRate(traffic?.receiveBps)}</strong></div><div><span>上传 / 发送</span><strong>${radarFormatRate(traffic?.sendBps)}</strong></div></div>
   <div class="radar-traffic-visual"><div class="radar-traffic-down" style="width:${Math.min(100,Math.max(0,(traffic?.receiveBps||0)/1250000*100)).toFixed(1)}%"></div></div>
   <div class="radar-traffic-visual"><div class="radar-traffic-up" style="width:${Math.min(100,Math.max(0,(traffic?.sendBps||0)/1250000*100)).toFixed(1)}%"></div></div>
   
   <h3>最近状态变化</h3>
   <div class="radar-events">${state.radarEvents.slice(0,5).map(e=>`<div><span>${esc(e.id.split('@')[0])} · ${esc(new Date(e.time).toLocaleTimeString('zh-CN'))}</span><small>${esc(e.message)}</small></div>`).join('')||'<div class="radar-event-empty">暂无可记录的状态变化</div>'}</div>
  </section>
 </div>`;
}
function radarPage(){
 const nic=selectedLanInterface();const running=state.radarRunning;
 return `<div class="radar-workbench">
  <div class="game-heading"><div><div class="ui-title"><h1>${icon('activity',28)} 网络雷达</h1>${helpBubble('采样与状态','仅采样你添加的目标及本机网卡。ICMP 无回复可能是过滤，TCP 可连接无法验证游戏登录。流量来自网卡累计字节差分，首个样本只提供基线。监听端口按本机 PID 和进程名展示，监控数据保存在当前会话。')}</div></div>${hudWindowButton()}</div>
  <div class="radar-topbar"><div><small>选定网卡</small><strong>${esc(nic?.name||'未获取活动网卡')} · ${esc(nic?.ip||'—')}</strong></div><label>采样间隔 <select id="radarInterval" ${running?'disabled':''}><option value="1000" ${state.radarInterval===1000?'selected':''}>1 秒</option><option value="2000" ${state.radarInterval===2000?'selected':''}>2 秒</option><option value="5000" ${state.radarInterval===5000?'selected':''}>5 秒</option></select></label><div class="radar-export-group">${elButton(icon('download',14)+' CSV','radar-export-csv','btn tiny ghost','title="导出当前采样延迟 CSV 报表"')}${elButton(icon('download',14)+' JSON','radar-export-json','btn tiny ghost','title="导出雷达完整监测报告 JSON"')}${running?elButton(icon('x',16)+' 停止监控','radar-stop','btn ghost'):elButton(icon('activity',16)+' 开始实时监控','radar-start','btn primary',live()&&nic?'':'disabled')}</div></div>
  ${!live()?`<div class="callout amber">${icon('info',16)} 需要 Windows 实机连接后才能采样；此页面不生成模拟延迟或流量。</div>`:''}
  ${state.radarError?`<div class="callout amber">${esc(state.radarError)}</div>`:''}
  <div class="radar-layout"><section class="radar-targets panel"><div class="panel-title"><h2>监测目标</h2>${badge(`${state.radarTargets.length}/8`)}</div>
  <div class="radar-add-controls"><input id="radarName" placeholder="备注，如 好友电脑" maxlength="60" aria-label="目标备注"><input id="radarIp" placeholder="IPv4，如 192.168.10.20" inputmode="decimal" aria-label="目标 IP"><input id="radarPort" type="number" min="0" max="65535" placeholder="端口 (可选)" aria-label="可选 TCP 端口"><div class="radar-presets" aria-label="探测端口预设">${[ ['ICMP',0],['MC 25565',25565],['SMB 445',445]].map(([name,port])=>elButton(name,'radar-port-preset','btn tiny ghost',`data-port="${port}"`)).join('')}</div><span class="radar-port-hint">留空 = 仅 Ping；TCP 端口检测与 ICMP 独立展示</span>${elButton(icon('plus',16)+' 添加目标','radar-add','btn ghost',running?'disabled':'')}</div>
  ${state.radarTargets.map(t=>`<div class="radar-target-row ${state.radarSelected===t.id?'selected':''}" data-action="radar-select" data-id="${attr(t.id)}"><div class="radar-target-symbol">${icon(t.port?'gamepad':'monitor',20)}</div><div class="radar-target-info"><strong>${esc(t.name)}</strong><small>${esc(t.ip)}${t.port?':'+t.port+' · TCP':' · ICMP'}</small><span class="radar-mini-slot">${radarSparkline(state.radarSamples[t.id]||[])}</span></div>${radarStatus(t,state.radarSamples[t.id]||[])}${elButton(icon('x',15),'radar-remove','iconbtn',`data-id="${attr(t.id)}" ${running?'disabled':''}`)}</div>`).join('')||'<div class="radar-empty-target">暂无目标。添加一个 IP，或从下方扫描结果选取。</div>'}
  ${state.lanResults?.devices?.length?`<details class="radar-import"><summary>从已发现设备添加</summary>${state.lanResults.devices.slice(0,30).map(d=>`<div><code>${esc(d.ip)}</code>${elButton('监控','radar-import-lan','btn tiny',`data-ip="${attr(d.ip)}" ${running?'disabled':''}`)}</div>`).join('')}</details>`:''}
  </section><div id="radarLiveView">${radarLiveView()}</div></div>
  <section class="radar-listeners panel"><div class="panel-title"><div><h2>${icon('monitor',18)} 本机开服与监听端口</h2></div>${elButton(icon('rotate',15)+' 读取监听端口','radar-listeners','btn ghost',live()&&!desktopBusy?'':'disabled')}</div>
  ${state.radarPortsError?`<div class="callout amber">${esc(state.radarPortsError)}</div>`:''}
  ${state.radarPorts?(!state.radarPorts.readable?'<div class="callout amber">Windows 未能读取监听进程；无法判断是否有开服进程。</div>':`<div class="radar-listener-list"><div class="radar-listener-head"><span>监听地址 / 端口</span><span>进程（PID）</span><span>类别</span></div>${state.radarPorts.listeners.map(x=>`<div class="radar-listener-row"><code>${esc(x.ip)}:${esc(x.port)}</code><span>${esc(x.process||'进程名未知')} (${esc(x.pid)})</span><span>${esc(x.category==='windows-system'?'Windows 系统':x.category==='game-candidate'?'疑似游戏专用进程':'应用 / 未确认')}</span></div>`).join('')||'<div class="radar-event-empty">Windows 未报告 TCP 监听套接字</div>'}</div>${state.radarPorts.truncated?'<p class="radar-footnote">结果超过 250 条，仅显示前 250 条。</p>':''}`):'<div class="radar-empty-target">按需读取当前本机正在监听的 TCP 端口和所属进程。不会修改防火墙，也不会开放新端口。</div>'}
  </section>

 </div>`;
}
function gamePage(){
 const nic=selectedLanInterface(),isWin=live();
 const results=state.gameResults?.games||[];
 const list=results.filter(g=>state.gameTab==='all'||state.gameTab==='minecraft'&&g.game==='Minecraft'||state.gameTab==='steam'&&g.edition==='A2S_INFO'||state.gameTab==='other'&&g.game!=='Minecraft'&&g.edition!=='A2S_INFO');
 const stale=state.gameResults&&state.gameResults.localIp!==nic?.ip;
 const gameEnabled=isWin&&!desktopBusy&&!state.gameBusy&&!!nic;
 return `<div class="game-workbench">
  <div class="game-heading"><div><div class="ui-title"><h1>${icon('gamepad',28)} 游戏联机</h1>${helpBubble('发现规则','自动发现范围为所选网卡的私有 /24，手动验证支持其他可路由的私有 IPv4。支持 Minecraft Java/基岩、Valve Steam A2S_INFO (CS2/L4D2/方舟等)、Terraria 与 Switch lan-play。')}</div></div>${badge('本地网络 · 只读发现','neutral')}</div>
  <div class="game-feature-grid game-feature-grid-4">
   <button class="game-feature ${state.gameTab==='all'?'selected':''}" data-action="game-tab-all">${icon('search',24)}<strong>全部发现</strong><span>全协议并发探测</span></button>
   <button class="game-feature ${state.gameTab==='minecraft'?'selected':''}" data-action="game-tab-minecraft">${icon('gamepad',24)}<strong>Minecraft</strong><span>Java / 基岩版</span></button>
   <button class="game-feature ${state.gameTab==='steam'?'selected':''}" data-action="game-tab-steam">${icon('globe',24)}<strong>Steam / Source</strong><span>A2S_INFO (CS2 / L4D2)</span></button>
   <button class="game-feature ${state.gameTab==='other'?'selected':''}" data-action="game-tab-other">${icon('settings',24)}<strong>其他联机</strong><span>Terraria / Switch / 自定义</span></button>
  </div>
  <div class="game-scan-console"><div class="game-scan-source"><small>扫描网卡</small><strong>${esc(nic?.name||'尚未读取 Windows 网卡')} · ${esc(nic?.ip||'—')}</strong><span>自动发现块：${esc(lanSubnet(nic?.ip||''))}（网卡前缀 /${esc(nic?.prefix??'?')}；其他网段请手动验证）</span></div>
  <details class="game-range-advanced"><summary>扫描范围：当前 /24 网段（默认 .1–.254） · 自定义</summary><div class="game-range-inline"><label>主机号从 <input id="gameStartHost" type="number" min="1" max="254" value="${state.gameStartHost}" ${state.gameBusy?'disabled':''}></label><label>到 <input id="gameEndHost" type="number" min="1" max="254" value="${state.gameEndHost}" ${state.gameBusy?'disabled':''}></label></div></details>
  ${state.gameTab==='other'||state.gameTab==='all'?`<label class="game-extra-port">可选 TCP 端口 <input id="gameCustomPort" type="number" min="0" max="65535" value="${state.gameCustomPort||''}" placeholder="例如 7777 / 11451"></label>`:''}
  <div>${state.gameBusy?elButton(icon('x',16)+' 取消扫描','game-cancel','btn ghost'):elButton(icon('search',17)+' 开始发现','game-scan','btn primary',gameEnabled?'':'disabled')}</div></div>
  ${!isWin?`<div class="callout amber">${icon('info',16)} 当前没有可用的 Windows 实机连接；不会显示虚构的局域网游戏服务器。请在 Windows 桌面程序中重新连接。</div>`:''}
  ${state.gameError?`<div class="callout amber">${icon('alert',16)} ${esc(state.gameError)}</div>`:''}
  ${state.gameNotice?`<div class="game-notice" role="status">${icon('info',16)} ${esc(state.gameNotice)}</div>`:''}
  ${state.gameTab==='minecraft'?`<section class="game-explainer"><div class="game-explainer-heading">${icon('gamepad',22)} Minecraft 专区 ${badge('Java + 基岩版','blue')}</div><p>自动尝试 Java TCP 25565 状态查询，监听 Java 局域网广播以发现随机端口，并通过 RakNet UDP 19132 探测基岩版。组播或防火墙受限时，可能需要输入对方显示的 IP 和端口进行手动探测。</p></section>`:''}
  ${state.gameTab==='steam'?`<section class="game-explainer"><div class="game-explainer-heading">${icon('globe',22)} Steam / Valve Source 联机专区 ${badge('A2S_INFO · UDP 27015/27016','blue')}</div><p>使用标准 Valve A2S_INFO 查询协议（自动处理防放大 Challenge 握手），可真实识别局域网中的 CS2、求生之路 2、TF2、方舟、Garry's Mod 等开服房间的名称、地图与实时人数。</p></section>`:''}
  <section class="game-results"><div class="game-section-heading"><h2>${state.gameTab==='minecraft'?'Minecraft · 局域网房间':state.gameTab==='steam'?'Steam / Source · A2S 房间':state.gameTab==='other'?'其他游戏 · 可连接端点':'附近的游戏与联机端点'}</h2><span>${stale?'切换网卡后结果已过期':state.gameResults?`上次扫描 ${esc(state.gameResults.scannedAt||'')}`:'暂无扫描结果'}</span></div>
   ${stale?'<div class="game-empty">扫描网卡已变更，请重新发现游戏。</div>':list.length?`<div class="game-results-grid">${list.map(gameCard).join('')}</div>`:`<div class="game-empty">${icon('search',28)}<strong>暂未发现联机房间</strong><p>${state.gameResults?'当前扫描范围没有对应的响应端点；也可能是组播受限、端口被修改或防火墙阻止。':'点击「开始发现」，或在下面输入已知的朋友 IP 和端口。'}</p>${gameEnabled?elButton(icon('search',16)+' 开始发现','game-scan-empty','btn ghost'):''}</div>`}
   ${(state.gameResults?.warnings||[]).map(w=>`<p class="game-warning">${icon('alert',15)} ${esc(w)}</p>`).join('')}
  </section>
  <section class="game-manual"><div class="game-section-heading"><h2>${icon('settings',18)} 指定地址验证</h2><span>可指定其他私有网段的服务器，点击下方预设快速填端口</span></div>
   <div class="game-presets-bar">${[['Minecraft Java',25565,'java'],['MC 基岩版',19132,'bedrock'],['Steam / CS2',27015,'a2s'],['Terraria',7777,'tcp'],['Switch lan-play',11451,'tcp'],['幻兽帕鲁',8211,'tcp'],['星露谷物语',24642,'tcp'],['Factorio',34197,'tcp']].map(([n,pt,proto])=>elButton(`${n} · ${pt}`,'game-preset','btn tiny ghost',`data-port="${pt}" data-proto="${proto}"`)).join('')}</div>
   <div class="game-manual-controls">
   <label>目标 IPv4 <input id="gameTargetIp" type="text" inputmode="decimal" placeholder="例如 192.168.10.20" value="${attr(state.gameTargetIp)}"></label>
   <label>端口 <input id="gameTargetPort" type="number" min="1" max="65535" value="${state.gameTargetPort}"></label>
   <label>验证类型 <select id="gameProtocol"><option value="java" ${state.gameProtocol==='java'?'selected':''}>Minecraft Java</option><option value="bedrock" ${state.gameProtocol==='bedrock'?'selected':''}>Minecraft 基岩版</option><option value="a2s" ${state.gameProtocol==='a2s'?'selected':''}>Steam / Source (A2S_INFO)</option><option value="tcp" ${state.gameProtocol==='tcp'?'selected':''}>其他游戏 TCP</option></select></label>
   ${elButton('验证地址','game-check','btn ghost',gameEnabled?'':'disabled')}
   </div>${state.gameManual?.endpoint?`<div class="game-manual-result">${gameCard(state.gameManual.endpoint)}</div>`:state.gameManual?`<div class="game-warning">${esc(state.gameManual.note||'未收到服务响应')}</div>`:''}
  </section>

 </div>`;
}
function selectedPoolInterface(){
 const nics=availableLanInterfaces();
 if(!nics.length)return null;
 return nics.find(n=>n.ip===state.pool.selectedIp)||selectedLanInterface()||nics[0];
}
function poolTransferSpeedText(tr){
 if(!tr)return '';
 const parts=[`分片 ${tr.chunk}/${tr.totalChunks}`,`${formatExportBytes(tr.doneBytes)} / ${formatExportBytes(tr.totalBytes)}`];
 if(Number.isFinite(Number(tr.bytesPerSec))&&Number(tr.bytesPerSec)>0){
  parts.push(radarFormatRate(Number(tr.bytesPerSec)));
 }
 if(Number.isFinite(Number(tr.etaSeconds))&&Number(tr.etaSeconds)>=1){
  const s=Math.ceil(Number(tr.etaSeconds));
  parts.push(s>=60?`约剩 ${Math.floor(s/60)}分${s%60}秒`:`约剩 ${s} 秒`);
 }
 return parts.join(' · ');
}
function patchPoolTransfer(){
 const wrap=document.getElementById('poolTransferWrap');
 const tr=state.pool.transfer;
 if(!wrap||!tr)return false;
 const pct=Math.max(0,Math.min(100,Number(tr.percent)||0));
 const fill=wrap.querySelector('.jelly-progress-fill');
 const num=wrap.querySelector('.jelly-progress-pct');
 const stage=wrap.querySelector('.jelly-progress-stage');
 const detail=wrap.querySelector('.jelly-progress-detail');
 if(fill)fill.style.width=pct+'%';
 if(num)num.textContent=pct+'%';
 if(stage)stage.textContent=(tr.direction==='upload'?'正在分片并均衡存入缓存池：':'正在从最优节点拉取并校验：')+tr.fileName;
 if(detail)detail.textContent=poolTransferSpeedText(tr);
 wrap.setAttribute('aria-valuenow',String(pct));
 return true;
}
function poolFileKind(name){
 const ext=(String(name||'').split('.').pop()||'').toLowerCase();
 if(['png','jpg','jpeg','webp','gif','bmp','svg','heic','ico','avif'].includes(ext))return {kind:'image',sym:'image',label:'图片'};
 if(['mp4','mkv','mov','avi','webm','mp3','wav','flac','aac','ogg','m4a'].includes(ext))return {kind:'media',sym:'film',label:'音视频'};
 if(['zip','7z','rar','tar','gz','xz','bz2','iso'].includes(ext))return {kind:'archive',sym:'archive',label:'压缩包'};
 if(['pdf','doc','docx','xls','xlsx','ppt','pptx','txt','md','csv','json','xml','log'].includes(ext))return {kind:'doc',sym:'book-open',label:'文档'};
 return {kind:'other',sym:'file',label:'文件'};
}
function poolRelativeTime(ms){
 if(!ms)return '';
 const diff=Math.max(0,Math.floor((Date.now()-ms)/1000));
 if(diff<10)return '刚刚';
 if(diff<60)return diff+' 秒前';
 if(diff<3600)return Math.floor(diff/60)+' 分钟前';
 return new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
}
function poolMeshConstellation(peers,totalUsed,tr,palette,hasMobile){
 if(!peers.length)return '';
 const shown=peers.slice(0,6);
 const left=[],right=[];
 shown.forEach((p,i)=>((i%2===0?left:right).push({p,color:palette[i%palette.length]})));
 const cx=320,cy=94;
 const makePos=(list,isLeft)=>list.map((item,idx)=>{
  const span=list.length===1?[cy]:list.length===2?[50,138]:[34,94,154];
  return {...item,x:isLeft?112:528,y:span[idx]};
 });
 const nodes=[...makePos(left,true),...makePos(right,false)];
 const dirClass=tr?(tr.direction==='upload'?' is-uploading':' is-downloading'):'';
 const beams=nodes.map((n,idx)=>{
  const mx=(cx+n.x)/2;
  const d=`M ${cx} ${cy} C ${mx} ${cy}, ${mx} ${n.y}, ${n.x} ${n.y}`;
  return `<path class="pool-mesh-wire" d="${d}"/><path class="pool-mesh-beam" d="${d}" style="stroke:${n.color};animation-delay:${(idx*-.28).toFixed(2)}s"/>`;
 }).join('');
 const ghostWire=right.length===0?`<path class="pool-mesh-wire pool-mesh-wire-ghost" d="M ${cx} ${cy} C 424 ${cy}, 424 ${cy}, 528 ${cy}"/>`:'';
 const nodeEls=nodes.map(n=>`<div class="pool-const-node${n.p.isSelf?' is-self':''}" style="left:${(n.x/640*100).toFixed(2)}%;top:${(n.y/188*100).toFixed(2)}%" title="${attr(n.p.hostName+' · '+n.p.ip)}">
  <span class="pool-const-dot" style="background:${n.color};color:${n.color}"></span>
  <div><b>${esc(n.p.hostName)}${n.p.isSelf?' · 本机':''}</b><small>${n.p.chunkCount} 块 · ${formatExportBytes(n.p.usedBytes)}</small></div>
 </div>`).join('');
 const ghostNode=right.length===0?`<button type="button" class="pool-const-node pool-const-ghost" data-action="${hasMobile?'pool-mobile-qr':'pool-scan'}" style="left:82.5%;top:50%" title="同网段另一台电脑打开文件池，或点击生成手机扫码直连">
  <span class="pool-const-ghost-ico">${icon(hasMobile?'qr':'plus',14)}</span>
  <div><b>${hasMobile?'手机扫码直连 / 等同伴':'等待同网段同伴加入'}</b><small>${hasMobile?'点击弹出局域网二维码':'开启即自动双机热备'}</small></div>
 </button>`:'';
 return `<div class="pool-constellation${dirClass}" aria-label="局域网协作网格实时拓扑">
  <svg class="pool-const-svg" viewBox="0 0 640 188" preserveAspectRatio="none" aria-hidden="true">${beams}${ghostWire}</svg>
  <div class="pool-const-core">
   <span class="pool-const-aurora" aria-hidden="true"></span>
   <div class="pool-const-core-inner">
    <span class="pool-const-core-ico">${icon('layers',19)}</span>
    <strong>${tr?(tr.direction==='upload'?'均衡分发中':'最优拉取中'):peers.length>=2?'双机热备网格':'单机就绪'}</strong>
    <small>${totalUsed>0?formatExportBytes(totalUsed):'等待拖入文件'}</small>
   </div>
  </div>
  ${nodeEls}${ghostNode}
 </div>`;
}
function poolPage(){
 const nics=availableLanInterfaces();
 const nic=selectedPoolInterface();
 if(nic&&!state.pool.selectedIp)state.pool.selectedIp=nic.ip;
 const p=state.pool.data||{};
 const running=!!p.running;
 const peers=p.peers||[];
 const files=p.files||[];
 const notes=p.notes||[];
 const tr=state.pool.transfer;
 const totalUsed=Number(p.totalUsedBytes)||0;
 const totalCap=Number(p.totalCapacityBytes)||0;
 const repText=peers.length>=2?`双机热备 (${p.replicationTarget||2} 副本) · 单方退出文件仍保留`:'单机缓存 · 第二台 SwitchLAN 加入后自动均衡双备份';
 const palette=['#3fa9f5','#2ac9a6','#9a82ee','#f0a655','#e5729c','#5ec4e8'];

 const q=state.pool.search.trim().toLowerCase();
 const typeFilter=state.pool.typeFilter||'all';
 const filteredFiles=files.filter(f=>{
  const info=poolFileKind(f.name);
  if(typeFilter!=='all'&&info.kind!==typeFilter)return false;
  if(q&&!(String(f.name||'')+' '+String(f.uploadedBy||'')+' '+String(f.uploadedByIp||'')).toLowerCase().includes(q))return false;
  return true;
 });

 const balanceBar=running&&peers.length?`<div class="pool-balance-section">
  <div class="pool-balance-head"><strong>多机负载均衡分布</strong><small>${totalUsed>0?`全池已用 ${formatExportBytes(totalUsed)} / 总配额 ${formatExportBytes(totalCap)}`:'缓存池当前为空，拖入文件后将按实时负载均匀分片至各机器'}</small></div>
  <div class="pool-balance-bar" role="img" aria-label="各节点存储占比">${peers.map((node,i)=>{
   const w=Math.max(6,Number(node.sharePercent)||Math.round(100/peers.length));
   return `<span style="width:${w}%;background:${palette[i%palette.length]}" title="${attr(node.hostName)} · ${formatExportBytes(node.usedBytes)} (${w}%)"></span>`;
  }).join('')}</div>
  <div class="pool-balance-legend">${peers.map((node,i)=>`<span><i style="background:${palette[i%palette.length]}"></i>${esc(node.hostName)}${node.isSelf?' (本机)':''} · <b>${node.chunkCount} 块</b> (${formatExportBytes(node.usedBytes)})</span>`).join('')}</div>
 </div>`:'';

 const peerCards=peers.length?`<div class="pool-peer-grid">${peers.map((node,i)=>`<article class="pool-peer-card${node.isSelf?' is-self':''}${tr?' is-active-io':''}" data-pool-peer="${attr(node.nodeId)}">
  <div class="pool-peer-top">
   <span class="pool-peer-dot" style="background:${palette[i%palette.length]}"></span>
   <div class="pool-peer-meta"><strong>${esc(node.hostName)} ${node.isSelf?badge('本机节点','blue'):badge('在线同伴','green')}</strong><small><code>${esc(node.ip)}:${node.port}</code>${node.rttMs!=null?` · ${node.rttMs} ms`:''}</small></div>
   <span class="pool-peer-chunks">${node.chunkCount} 分片</span>
  </div>
  <div class="pool-peer-meter"><div class="pool-peer-meter-fill" style="width:${Math.min(100,Math.max(node.usedBytes>0?4:0,Number(node.loadPercent)||0))}%;background:${palette[i%palette.length]}"></div></div>
  <div class="pool-peer-foot"><small>承载 ${formatExportBytes(node.usedBytes)}</small><small>配额 ${formatExportBytes(node.capacityBytes)}</small></div>
 </article>`).join('')}</div>`:`<p class="muted small">开启共享池后，将自动发现同一网段内同样启动了 SwitchLAN 文件池的电脑并共同组网。</p>`;

 const transferBar=tr?`<div class="jelly-progress-card" id="poolTransferWrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(tr.percent||0)}">
  <div class="jelly-progress-head"><span class="jelly-progress-stage">${esc((tr.direction==='upload'?'正在分片并均衡存入缓存池：':'正在从最优节点拉取并校验：')+tr.fileName)}</span><strong class="jelly-progress-pct">${Math.round(tr.percent||0)}%</strong></div>
  <div class="jelly-progress-track"><div class="jelly-progress-fill" style="width:${Math.round(tr.percent||0)}%"><span class="jelly-progress-glow"></span></div></div>
  <div class="jelly-progress-foot"><small class="jelly-progress-detail">${esc(poolTransferSpeedText(tr))}</small><small>SHA-256 逐块完整性校验</small></div>
 </div>`:'';

 const fileTypes=[['all','全部'],['image','图片'],['media','音视频'],['archive','压缩包'],['doc','文档']];
 const existingIds=new Set(files.map(f=>f.fileId));
 for(const id of [...(state.pool.selectedIds||[])])if(!existingIds.has(id))state.pool.selectedIds.delete(id);
 const selCount=state.pool.selectedIds.size;
 const fileToolbar=files.length?`<div class="pool-file-toolbar"><div class="pool-type-tabs" role="group" aria-label="按文件类型筛选">${fileTypes.map(([k,lbl])=>`<button type="button" class="lan-filter ${typeFilter===k?'active':''}" data-action="pool-type-${k}" aria-pressed="${typeFilter===k}">${lbl}</button>`).join('')}</div><div class="pool-batch-bar">${elButton(selCount===filteredFiles.length&&filteredFiles.length?'取消全选':'全选当前','pool-select-all','btn tiny ghost')}${selCount?elButton(icon('archive',14)+` 打包下载 (${selCount})`,'pool-download-batch','btn primary tiny',state.pool.busy?'disabled':''):''}</div><input id="poolSearch" type="search" placeholder="筛选文件名或来源主机…" value="${attr(state.pool.search)}" aria-label="筛选共享池文件"/></div>`:'';

 const fileRows=filteredFiles.length?`<div class="pool-file-list">${filteredFiles.map(f=>{
  const info=poolFileKind(f.name);
  const checked=state.pool.selectedIds.has(f.fileId);
  const canPreview=info.kind==='image'||info.kind==='doc'||/\.(txt|md|json|js|ts|css|html|xml|csv|log|ps1|cs|py|yml|yaml|ini|conf|sh|bat|cmd|sql)$/i.test(String(f.name||''));
  return `<article class="pool-file-row${checked?' is-checked':''}" data-pool-file="${attr(f.fileId)}">
  <div class="pool-file-main">
   <label class="pool-file-check" title="勾选用于批量打包下载"><input type="checkbox" data-pool-check="${attr(f.fileId)}" ${checked?'checked':''}/></label>
   <span class="pool-file-ico" data-kind="${info.kind}">${icon(info.sym,18)}</span>
   <div class="pool-file-info">
    <strong>${esc(f.name)}</strong>
    <small>${info.label} · ${formatExportBytes(f.size)} · ${f.chunkCount} 分片 · 来自 ${esc(f.uploadedBy)} (${esc(f.uploadedByIp)}) · SHA <code>${esc(f.sha256)}</code></small>
    <div class="pool-file-tags">${f.replicated?badge('双机热备 · 退出保留','green'):f.available?badge('单机缓存','amber'):badge('分片缺失','amber')}${(f.holderNodes||[]).map(h=>`<span class="pool-holder-chip">${esc(h)}</span>`).join('')}</div>
   </div>
  </div>
  <div class="pool-file-actions">
   ${canPreview?elButton(icon('eye',14)+' 预览','pool-preview','btn ghost tiny',`data-file-id="${attr(f.fileId)}" ${state.pool.busy||!f.available?'disabled':''}`):''}
   ${elButton(icon('download',15)+' 下载','pool-download','btn primary tiny',`data-file-id="${attr(f.fileId)}" data-file-name="${attr(f.name)}" ${state.pool.busy||!f.available?'disabled':''}`)}
   ${elButton(icon('trash',15),'pool-remove','btn ghost tiny',`data-file-id="${attr(f.fileId)}" title="从共享池移除" aria-label="从共享池移除" ${state.pool.busy?'disabled':''}`)}
  </div>
 </article>`;}).join('')}</div>`:`<div class="pool-empty-files"><p class="muted">${files.length?'当前搜索或类型筛选下没有匹配的文件。':'缓存池中暂无文件。将任意文件或文件夹拖入上方投放区，同网段所有打开此界面的 SwitchLAN 用户与扫码手机将立刻看到并可高速下载。'}</p></div>`;

 const notesPanel=`<section class="panel pool-notes-panel">
  <div class="panel-title"><h2>${icon('clipboard',18)} 跨设备共享剪贴板 / 文本便签 (${notes.length})</h2><span class="muted small">同网段电脑与扫码手机实时互通 · 随缓存池退出销毁</span></div>
  <div class="pool-note-composer">
   <textarea id="poolNoteInput" rows="2" maxlength="4000" placeholder="粘贴网址、局域网命令、游戏房号或任意文本… (Ctrl+Enter 快捷发送)">${esc(state.pool.noteDraft||'')}</textarea>
   <div class="pool-note-composer-actions">
    ${elButton(icon('clipboard',14)+' 粘贴并发送','pool-paste-note','btn ghost tiny',state.pool.busy?'disabled':'')}
    ${elButton(icon('arrow-right',14)+' 发送到共享池','pool-add-note','btn primary tiny',state.pool.busy?'disabled':'')}
   </div>
  </div>
  ${notes.length?`<div class="pool-note-list">${notes.map(n=>`<article class="pool-note-card" data-pool-note="${attr(n.noteId)}">
   <div class="pool-note-body">
    <pre class="pool-note-text">${esc(n.text)}</pre>
    <small class="pool-note-meta">来自 <b>${esc(n.author)}</b> (${esc(n.authorIp)}) · ${esc(poolRelativeTime(n.createdAtMs))}</small>
   </div>
   <div class="pool-note-actions">
    ${elButton(icon('copy',14)+' 复制','pool-copy-note','btn tiny ghost',`data-note-id="${attr(n.noteId)}"`)}
    ${window.SL_QR?elButton(icon('qr',14),'pool-qr-note','iconbtn',`data-note-id="${attr(n.noteId)}" title="生成二维码" aria-label="生成二维码"`):''}
    ${elButton(icon('trash',14),'pool-remove-note','iconbtn',`data-note-id="${attr(n.noteId)}" title="删除便签" aria-label="删除便签" ${state.pool.busy?'disabled':''}`)}
   </div>
  </article>`).join('')}</div>`:`<p class="muted small pool-note-empty">暂无共享便签。把链接或文本发到这里，同一网段的电脑和手机扫个码就能直接复制。</p>`}
 </section>`;

 return `<div class="core-management-page pool-page">
  ${head('局域网文件池','同网段 SwitchLAN 多机自动组网、负载均衡协作搭建临时文件缓存池；单方退出文件保留，最后一人退出自动销毁。',
   running?`${p.roomProtected?badge('暗号隔离 #'+p.roomTag,'blue'):''}${badge(`在线 · ${peers.length} 台机器协同`,'green')}`:badge('未加入文件池','neutral'))}

  <section class="panel pool-console">
   <div class="pool-console-top">
    <div class="pool-nic-select">
     <label for="poolInterface">选择协作网段 / 网卡</label>
     <select id="poolInterface" ${running||!nics.length?'disabled':''}>${nics.map(n=>`<option value="${attr(n.ip)}" ${nic&&nic.ip===n.ip?'selected':''}>${esc(n.name)} · ${esc(n.ip)}/${n.prefix} (${n.virtual?'虚拟':'物理'})</option>`).join('')||'<option value="">未检测到私有 IPv4 网卡</option>'}</select>
     <small class="muted">${nic?`${lanSubnet(nic.ip)} · 仅限此私有网段通信，不访问公网`:'请先连接局域网并刷新 Windows 状态'}</small>
    </div>
    ${!running?`<div class="pool-room-input"><label for="poolRoomCode">${icon('lock',13)} 可选房间暗号（留空默认互通）</label><input id="poolRoomCode" type="text" maxlength="24" placeholder="如 302室 或留空" value="${attr(state.pool.roomCode||'')}" autocomplete="off"/><small class="muted">设置后仅相同暗号的电脑互联（哈希校验，不明文广播）</small></div>`:''}
    <div class="pool-console-actions">
     ${!running
      ? elButton(icon('layers',16)+' 开启并加入文件池','pool-start','btn primary',!desktopAvailable()||!nic||state.pool.busy?'disabled':'')
      : `${p.mobileUrl?elButton(icon('qr',15)+' 手机扫码直连','pool-mobile-qr','btn ghost pool-qr-btn'):''}${elButton(icon('search',15)+(state.pool.scanning?' 扫描中…':' 扫描网段节点'),'pool-scan','btn ghost',state.pool.scanning||state.pool.busy?'disabled':'')}${elButton(icon('power',15)+' 退出文件池','pool-leave','btn danger-soft',state.pool.busy?'disabled':'')}`}
    </div>
   </div>
   <div class="pool-console-meta">
    <label class="pool-auto-leave"><input type="checkbox" id="poolAutoLeave" ${state.pool.autoLeaveOnExit?'checked':''}/><span>离开此界面时自动退出文件池（最后一人离开即销毁缓存池）</span></label>
    ${running?`<span class="muted small">${esc(repText)}</span>`:''}
   </div>
   ${state.pool.notice?`<div class="callout pool-notice">${icon('info',16)}<span>${esc(state.pool.notice)}</span></div>`:''}
   ${running?`<div class="pool-stats-row">
    <div class="pool-stat"><span>网段响应设备</span><strong>${p.lanDeviceCount||peers.length}</strong></div>
    <div class="pool-stat"><span>SwitchLAN 协同节点</span><strong>${peers.length}</strong></div>
    <div class="pool-stat"><span>共享文件 / 便签</span><strong>${files.length} <small>· ${notes.length} 便签</small></strong></div>
    <div class="pool-stat"><span>全池已用 / 容量</span><strong>${formatExportBytes(totalUsed)} <small>/ ${formatExportBytes(totalCap)}</small></strong></div>
   </div>${poolMeshConstellation(peers,totalUsed,tr,palette,!!p.mobileUrl)}${balanceBar}`:''}
  </section>

  ${running?`<section class="panel pool-drop-panel">
   <div id="poolDropZone" class="pool-drop-zone" role="region" aria-label="拖入文件到局域网缓存池">
    <span class="pool-drop-aurora" aria-hidden="true"></span>
    <span class="pool-drop-glint" aria-hidden="true"></span>
    <span class="pool-drop-ripple" aria-hidden="true"></span>
    <div class="pool-drop-ico">${icon('upload',28)}</div>
    <div class="pool-drop-text">
     <strong>将文件或文件夹直接拖入此处，加入全网段协作缓存池</strong>
     <small>支持文件夹自动 ZIP 打包 + 1 MB 分片 SHA-256 校验，按各机器实时负载均匀分发并双机热备；任意一方退出文件仍继续保留。</small>
    </div>
    <div class="pool-drop-btns">${elButton(icon('plus',16)+' 选择文件','pool-pick','btn primary',state.pool.busy?'disabled':'')}${elButton(icon('folder-open',15)+' 打包文件夹','pool-pick-folder','btn ghost',state.pool.busy?'disabled':'')}</div>
   </div>
   ${transferBar}
   ${state.pool.lastDownload?`<div class="pa-export-receipt"><div><strong>已下载：${esc(state.pool.lastDownload.fileName)}</strong><small>${formatExportBytes(state.pool.lastDownload.size)} · SHA-256 校验通过</small></div>${elButton('打开所在文件夹','pool-open-downloaded','btn ghost tiny')}</div>`:''}
  </section>

  <section class="panel">
   <div class="panel-title"><h2>${icon('folder-open',18)} 缓存池共享文件 (${files.length})</h2><span class="muted small">网段内所有打开此页面的 SwitchLAN 用户与扫码手机实时可见</span></div>
   ${fileToolbar}
   ${fileRows}
  </section>

  ${notesPanel}

  <section class="panel">
   <div class="panel-title"><h2>${icon('monitor',18)} 同网段 SwitchLAN 协同节点 (${peers.length})</h2><div class="pool-node-head-tools"><span class="muted small">${esc(p.subnet||'')} · 端口 ${p.tcpPort}</span>${elButton(icon('scale',14)+' 均衡整理','pool-rebalance','btn tiny ghost',peers.length<2||state.pool.busy?'disabled':'')}</div></div>
   ${peerCards}
  </section>`
  :`<section class="panel pool-guide-panel">
   <div class="pool-guide-grid">
    <div class="pool-guide-item"><strong>1. 多机自动组网 + 手机扫码直连</strong><p class="muted small">扫描所选私有 /24 网段设备，电脑端自动建立高速协作网格；手机/平板扫一扫免安装直接上传下载。</p></div>
    <div class="pool-guide-item"><strong>2. 负载均衡缓存池 + 跨机剪贴板</strong><p class="muted small">拖入的文件切分为 1 MB 校验分片并按负载均匀存储、双机热备；附带全网段实时共享剪贴板。</p></div>
    <div class="pool-guide-item"><strong>3. 阅后即焚式零残留生命周期</strong><p class="muted small">任何一人退出前自动移交孤本分片，同伴仍可访问全部文件；最后一人退出后，整个临时缓存池彻底消失。</p></div>
   </div>
  </section>`}
 </div>`;
}
function toolboxPage(){
 if(!window.SL_TOOLBOX)return '<div class="panel">网络工具箱模块未加载。</div>';
 return window.SL_TOOLBOX.renderPage(state.toolbox,{
  icon,elButton,badge,snapshot:state.snapshot,desktop:desktopAvailable()
 });
}
function showToolboxDnsConfirm(mode){
 const tb=state.toolbox;
 const adapter=window.SL_TOOLBOX?.normAdapter(window.SL_TOOLBOX.currentAdapter(tb,state.snapshot));
 if(!adapter)return toast('未检测到可用活动网卡');
 if(mode==='reset'){
  dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('rotate',20)}</div><div class="dialog-heading"><h2>恢复自动获取 DNS（DHCP）</h2><p>通过 Windows UAC 提权还原目标网卡 DNS</p></div>${elButton(icon('x'),'dialog-close','iconbtn')}</div>
  <div class="dialog-body">
   <div class="share-overview"><div><small>目标网卡</small><strong>${esc(adapter.name)}</strong></div><div><small>当前 DNS</small><strong class="mono">${esc((adapter.dnsServers||[]).join(' / ')||'自动获取')}</strong></div><div><small>变更为</small><strong>由路由器 DHCP 自动分配</strong></div></div>
   <div class="callout">${icon('shield-check',16)}此操作将弹出 Windows UAC 确认框，仅清除该网卡的静态 IPv4 DNS 设置并自动执行 <code>Clear-DnsClientCache</code> 刷新缓存，不改动 IP 地址或防火墙。</div>
  </div>
  <div class="dialog-actions">${elButton('取消','dialog-close','btn ghost')}${elButton(icon('check',15)+' 确认并恢复自动获取','toolbox-dns-reset-confirm','btn primary')}</div>`;
  dlg.showModal();
  return;
 }
 const p=tb.dnsPickPrimary, s=tb.dnsPickSecondary;
 if(!p)return toast('请先扫描并选择一个主选 DNS');
 dlg.innerHTML=`<div class="dialog-head"><div class="mark">${icon('globe',20)}</div><div class="dialog-heading"><h2>确认应用极速 DNS 到网卡</h2><p>通过 Windows UAC 提权写入并自动二次核验</p></div>${elButton(icon('x'),'dialog-close','iconbtn')}</div>
 <div class="dialog-body">
  <div class="share-overview">
   <div><small>目标网卡</small><strong>${esc(adapter.name)} (${esc(adapter.ipv4||'—')})</strong></div>
   <div><small>将写入的 IPv4 DNS</small><strong class="mono">${esc(p)}${s&&s!==p?'  /  '+esc(s):''}</strong></div>
   <div><small>原有 DNS</small><strong class="mono">${esc((adapter.dnsServers||[]).join(' / ')||'自动获取 (DHCP)')}</strong></div>
  </div>
  <div class="callout">${icon('shield-check',16)}接下来会弹出 Windows 管理员（UAC）授权窗口，使用系统原生 <code>Set-DnsClientServerAddress</code> 应用新 DNS，随后立即刷新 DNS 缓存并回读验证。如不满意，随时可一键「恢复自动获取 (DHCP)」。</div>
 </div>
 <div class="dialog-actions">${elButton('取消','dialog-close','btn ghost')}${elButton(icon('check',15)+' 确认应用此 DNS','toolbox-dns-apply-confirm','btn primary')}</div>`;
 dlg.showModal();
}
function content(){
 if(desktopDisconnected()&&!['settings','games','radar','pool','toolbox'].includes(state.page))return desktopConnectionPage();
 if(!desktopAvailable()&&!real()&&!['settings','games','radar','pool','toolbox'].includes(state.page))return coreBrowserGuide();
 switch(state.page){case'shares':return sharesPage();case'users':return usersPage();case'lan':return lanPage();case'pool':return poolPage();case'games':return gamePage();case'radar':return radarPage();case'toolbox':return toolboxPage();case'permissions':return permissionsAnalysisPage();case'connections':return connectionsPage();case'settings':return settingsPage();default:return sharesPage();}
}
function statusPopover(){
 const connected=live();
 const text=desktopDisconnected()?state.desktopConnection==='failed'?'连接失败':'连接中':connected?'Windows · 已连接':real()?'只读快照':'未连接';
 return `<details class="system-status"><summary>${badge(text,connected?'green':'neutral')}</summary><div class="system-status-detail"><strong>${esc(text)}</strong><span>计算机：${esc(state.snapshot?.computerName||'未读取')}</span><span>采集时间：${esc(state.snapshot?.capturedAt||'尚未读取')}</span><span>实际账户与共享数据来自 Windows 快照</span></div></details>`;
}
const navGroups=[
 ['observe','局域网观测',['lan','pool','radar','toolbox','games']],
 ['manage','本机共享管理',['shares','users','permissions','connections']]
];
function navItem(id){
 const [,symbol,label]=NAV.find(item=>item[0]===id);
 const current=state.page===id;
 const poolRunning=id==='pool'&&state.pool?.data?.running;
 const poolBadge=poolRunning?`<span class="lan-nav-count pool-nav-live">${state.pool.data.peers?.length||1}</span>`:'';
 const tbScore=id==='toolbox'&&state.toolbox?.diag?(state.toolbox.diag.Score??state.toolbox.diag.score):null;
 const tbBadge=id==='toolbox'&&state.toolbox?.busyKind?'<span class="lan-nav-spinner" aria-label="检测中"></span>':tbScore!==null?`<span class="lan-nav-count${tbScore>=85?' pool-nav-live':''}">${tbScore}</span>`:'';
 return `<button type="button" class="nav-link liquid-button${current?' selected':''}" data-page="${id}" aria-label="${label}" ${current?'aria-current="page"':''} title="${label}">${icon(symbol,19)}<span>${label}</span>
 ${id==='lan'&&state.lanScanning?'<span class="lan-nav-spinner" aria-label="扫描中"></span>':id==='lan'&&state.lanResults?`<span class="lan-nav-count">${state.lanResults.devices?.length||0}</span>`:poolBadge||tbBadge}</button>`;
}
function slimNavButton(){
 const label=state.navSlim?'展开侧边栏':'折叠侧边栏';
 return elButton(icon('panel-left',19),'nav-slim','iconbtn nav-slim-button',`aria-label="${label}" title="${label}" aria-expanded="${!state.navSlim}"`);
}
function glassButton(){
 return elButton('<span class="glass-dot"></span> GLASS','glass-toggle','glass-toggle',`title="切换液态玻璃效果" aria-pressed="${state.glassMode!=='off'}"`);
}
function sidebar(){
 return `<aside class="sidebar liquid-surface${state.sidebarOpen?' open':''}">
  <div class="brand"><div class="brandlogo liquid-prism">${icon('folder-open',25)}</div><div class="brand-meta"><b>SwitchLAN</b><small>CORE 1.9.2</small></div>${slimNavButton()}${elButton(icon('x'),'close-sidebar','mobile-only iconbtn','aria-label="关闭侧边栏"')}</div>
  <nav class="nav" aria-label="主导航">${navGroups.map(([group,title,ids])=>{
   const open=!state.navClosed.has(group);
   return `<section class="nav-section">
    ${elButton(`${title}${icon(open?'chevron-down':'chevron-right',13)}`,'nav-group','nav-group-toggle',`data-group="${group}" aria-expanded="${open}" aria-controls="nav-${group}"`)}
    <div class="nav-group-items" id="nav-${group}" ${open?'':'hidden'}>${ids.map(navItem).join('')}</div></section>`;
  }).join('')}</nav>
  <div class="sidebar-bottom">${navItem('settings')}</div>
 </aside>`;
}
function helpBubble(label,body){
 return `<details class="ui-help"><summary aria-label="${attr(label)}" title="${attr(label)}">?</summary><div class="ui-help-body"><strong>${esc(label)}</strong><p>${esc(body)}</p></div></details>`;
}
const jellySelections=['.nav-link.selected','.lan-filters .lan-filter.active','.lan-view-switch .is-selected','.tb-tabs .tb-tab.is-selected','.tb-dns-filters .tb-pill.active'];
function jellyMotion(){
 return document.body.dataset.glass!=='off'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function jellyItems(parent,key){
 return new Set(Array.from(parent?.querySelectorAll('['+key+']')||[],el=>el.getAttribute(key)));
}
function jellyArrivals(parent,key,previous){
 if(!parent||!jellyMotion())return;
 const candidates=Array.from(parent.querySelectorAll('['+key+']')).filter(el=>!previous.has(el.getAttribute(key)));
 const easing=getComputedStyle(document.body).getPropertyValue('--spring-soft').trim();
 candidates.slice(0,10).forEach((el,i)=>el.animate(
  [{opacity:.5,transform:'translateY(5px) scale(.985)'},{opacity:1,transform:'none'}],
  {duration:205,delay:i*20,easing,fill:'backwards'}
 ));
}
function jellyKey(el){return el?(el.dataset.page||el.dataset.tab||el.dataset.filter||el.dataset.action||''):'';}
function jellySelectionSnapshot(){
 if(!jellyMotion())return [];
 return jellySelections.map(selector=>{
  const button=root.querySelector(selector);
  return button?{key:jellyKey(button),box:button.getBoundingClientRect()}:null;
 });
}
function jellySlide(previous){
 if(!jellyMotion())return;
 previous.forEach((entry,index)=>{
  if(!entry?.box.width||!entry.box.height)return;
  const button=root.querySelector(jellySelections[index]);
  if(!button||entry.key===jellyKey(button))return;
  const next=button.getBoundingClientRect(),from=entry.box;
  if(!next.width||!next.height)return;
  const pill=document.createElement('span');
  pill.className='jelly-sliding-pill';pill.setAttribute('aria-hidden','true');
  button.dataset.jellySliding='true';
  button.append(pill);
  const easing=getComputedStyle(pill).getPropertyValue('--spring-soft').trim();
  const animation=pill.animate([
   {transform:`translate(${from.left-next.left}px,${from.top-next.top}px) scale(${from.width/next.width},${from.height/next.height})`,opacity:.78},
   {transform:'none',opacity:1}
  ],{duration:260,easing,fill:'both'});
  animation.onfinish=()=>{pill.remove();delete button.dataset.jellySliding;};
 });
}
function render(){
 document.body.classList.toggle('light',state.theme==='light');
 document.body.dataset.glass=state.glassMode;
 document.body.dataset.theme=state.theme;
 if(paMiniMode){
  if(!root.querySelector('.pa-mini-shell'))root.innerHTML='<main class="pa-mini-shell"><div data-pa-anchor class="pa-anchor"></div></main>';
  syncMap();paRender();return;
 }
 if(hud.active){
  if(!root.querySelector('.live-hud'))root.innerHTML=hudPage();
  root.querySelector('[data-action="glass-toggle"]')?.setAttribute('aria-pressed',String(state.glassMode!=='off'));
  syncMap();patchMap();hudPatchTelemetry();hudPatchEvents();paRender();return;
 }
 const current=NAV.find(x=>x[0]===state.page)?.[2]||'文件共享';
 const previousSelection=jellySelectionSnapshot();
 const previousDevices=jellyMotion()?jellyItems(root.querySelector('.lan-result-list'),'data-lan-card'):null;
 const previousPoolFiles=jellyMotion()?jellyItems(root.querySelector('.pool-file-list'),'data-pool-file'):null;
 const previousPoolPeers=jellyMotion()?jellyItems(root.querySelector('.pool-peer-grid'),'data-pool-peer'):null;
 document.title=`SwitchLAN Studio Core 1.9.2 · ${current}`;
 root.innerHTML=`<div class="core-ambient" aria-hidden="true"><div class="ambient-orb orb-a"></div><div class="ambient-orb orb-b"></div><div class="ambient-orb orb-c"></div></div>
 <div class="shell core-shell${state.navSlim?' is-slim':''}">${sidebar()}${state.sidebarOpen?elButton('','close-sidebar','drawer-scrim','aria-label="关闭导航抽屉" tabindex="-1"'):''}<div class="main">
 <header class="topbar liquid-surface">${elButton(icon('menu'),'toggle-sidebar','mobile-only iconbtn','aria-label="打开侧边栏"')}
 <div class="breadcrumbs"><span class="breadcrumb-brand">SwitchLAN / </span><b>${esc(current)}</b></div>
 <div data-pa-anchor class="pa-anchor"></div><div class="top-actions">${window.SL_CMD?elButton(icon('search',15)+' <span class="hide-small">快捷搜索</span> <kbd class="cmdp-kbd">Ctrl+K</kbd>','open-cmd-palette','btn tiny ghost cmdp-trigger','title="打开全局命令面板 (Ctrl+K)" aria-label="打开全局命令面板"'):''}${window.SL_QR?elButton(icon('qr',18),'text-qr','iconbtn','title="文本转二维码" aria-label="文本转二维码"'):''}
 ${glassButton()}${statusPopover()}${live()?elButton(icon('rotate',16)+' <span class="hide-small">刷新</span>','admin-refresh','btn tiny ghost',`aria-label="刷新 Windows 状态" ${desktopBusy?'disabled':''}`):''}
 ${elButton(icon(state.theme==='dark'?'sun':'moon',18),'theme','iconbtn','aria-label="切换明暗主题"')}</div></header>
 <main class="content">${state.page==='settings'||desktopDisconnected()||state.lastError||state.lastCleanupInfo?notice():''}${content()}<footer class="bottom-info"><span>SwitchLAN Studio Core 1.9.2</span></footer></main></div></div>`;
 syncMap();
 if(state.page==='lan'&&state.lanView==='map')patchMap();
 else if(topology.stage){topology.observer?.disconnect();topology.stage=null;}
 patchHealth();
 if(state.page==='radar')radarDrawChart(false);
 paRender();
 jellySlide(previousSelection);
 if(previousDevices)jellyArrivals(root.querySelector('.lan-result-list'),'data-lan-card',previousDevices);
 if(previousPoolFiles)jellyArrivals(root.querySelector('.pool-file-list'),'data-pool-file',previousPoolFiles);
 if(previousPoolPeers)jellyArrivals(root.querySelector('.pool-peer-grid'),'data-pool-peer',previousPoolPeers);
}

function showForm(which,data={}){
 if(ro()){toast('只读快照模式无法修改数据，请返回演示');return;}
 if(which==='user')modal('新建普通共享账户',`<label class="fieldlabel">账户名称</label><input name="name" required minlength="3" maxlength="20" placeholder="例如 lan_zhangsan"/><div class="fieldhint">3–20 位字母、数字、下划线、点或连字符；以字母开头。</div><label class="fieldlabel">模拟密码（仅检验强度，不保留）</label><input name="password" type="password" minlength="12" required autocomplete="new-password" placeholder="至少 12 位"/><div class="callout">${icon('info',15)}本界面不创建真实 Windows 账户，密码不会写入数据和日志。</div>`,'预览创建');
 if(which==='share')modal('新建共享文件夹',`<label class="fieldlabel">共享名称</label><input name="name" required placeholder="例如 Courses"/><label class="fieldlabel">Windows 文件夹路径</label><input name="path" required placeholder="E:\\LANShare\\Courses"/><div class="fieldhint">正式版会提供系统原生文件夹选择器；当前阶段用路径演示。</div><label class="fieldlabel">授予哪个专用账户？</label><select name="sid">${state.users.filter(u=>u.managed).map(u=>`<option value="${attr(u.sid)}">${esc(u.name)}</option>`).join('')}</select><label class="fieldlabel">权限模板</label><select name="role"><option value="read">只读（推荐）</option><option value="change">修改（可删除文件）</option></select>`,'预览共享');
 if(which==='peer')modal('添加可信设备',`<label class="fieldlabel">设备备注</label><input name="name" required maxlength="40" placeholder="例如 同学 C"/><label class="fieldlabel">IPv4 地址或 CIDR 网段</label><input name="ip" required placeholder="192.0.2.23"/><div class="callout amber">${icon('alert',15)}允许整个网段比只允许单台设备的暴露面更大。IP 地址也不能代替 SMB 身份验证。</div>`,'预览添加');
 if(which==='permission'){
  const s=state.shares.find(x=>x.id===data.share),u=getUser(data.sid);if(!s||!u)return;
  const p=s.permissions.find(x=>x.sid===u.sid)||{smb:'none',ntfs:'none'};
  modal(`授权：${u.name} → ${s.name}`,`<div class="callout">${icon('info',16)}共享权限与 NTFS 权限共同约束通过此共享的访问。权限矩阵并未计算组与继承。</div><label class="fieldlabel">SMB 共享权限</label><select name="smb">${P.ROLES.filter(x=>x!=='full').map(x=>`<option value="${x}" ${p.smb===x?'selected':''}>${P.roleText[x]}</option>`).join('')}</select><label class="fieldlabel">NTFS 权限</label><select name="ntfs">${P.ROLES.filter(x=>x!=='full').map(x=>`<option value="${x}" ${p.ntfs===x?'selected':''}>${P.roleText[x]}</option>`).join('')}</select><input type="hidden" name="share" value="${attr(s.id)}"/><input type="hidden" name="sid" value="${attr(u.sid)}"/>`,'预览授权');
 }
}
function showAdminUserForm(){
 modal('创建本机用户',`<div class="form-target-banner">${icon('users',22)}<div><strong>新建 Windows 普通账户</strong><small>目标：当前计算机 · 本机账户</small></div></div><div class="form-step-title">① 账户身份</div><label class="fieldlabel">账户名称</label><input name="adminName" required minlength="3" maxlength="20" placeholder="例如 lan_zhangsan"/><div class="fieldhint">3–20 位字母、数字、下划线、点或连字符；以字母开头。</div>
 <div class="form-step-title">② 登录密码</div><label class="fieldlabel">密码设置方式</label><select name="passwordMode" id="createPasswordMode"><option value="custom">自行输入密码</option><option value="generate">生成随机高强度密码（推荐）</option></select>
 <div id="createPasswordCustomBox"><label class="fieldlabel">输入新密码</label><input type="password" name="password" id="createPasswordInput" autocomplete="new-password" minlength="1" maxlength="128" required/><label class="fieldlabel">再次输入确认</label><input type="password" name="confirmPassword" id="createPasswordConfirm" autocomplete="new-password" minlength="1" maxlength="128" required/><p class="fieldhint">允许输入如 Abc12345；最终是否成功，由 Windows 的本地密码策略决定。不会修改 Windows 密码策略。</p></div>
 <div class="callout">${icon('info',15)}将真实创建普通本地用户，不加入管理员组。密码不会保存到 SwitchLAN 托管记录中，建议使用独立且足够强的密码。</div>`,'创建账户');
}
function showAdminResetPassword(name){
 modal('重置本机用户密码',`<input type="hidden" name="adminName" value="${attr(name)}"/><div class="callout amber">${icon('alert',18)}将为 <strong>${esc(name)}</strong> 生成新密码；原密码将立即失效，已连接会话可能仍保持。</div><label class="fieldlabel">输入账户名确认</label><input name="confirmName" required autocomplete="off"/>`,'重置密码');
}
function showAdminSetUserEnabled(name,enabled){
 modal(enabled?'启用本机用户':'禁用本机用户',`<input type="hidden" name="adminName" value="${attr(name)}"/><input type="hidden" name="enabled" value="${enabled?'true':'false'}"/><div class="callout amber">${icon('alert',18)}${enabled?'启用':'禁用'} Windows 本地账户 <strong>${esc(name)}</strong>。禁用后已有 SMB 会话不一定立刻断开。</div><label class="fieldlabel">输入账户名确认</label><input name="confirmName" required autocomplete="off"/>`,enabled?'确认启用':'确认禁用');
}
function showAdminDeleteUser(name){
 modal('删除本机用户',`<input type="hidden" name="adminName" value="${attr(name)}"/><div class="callout danger">${icon('alert',18)}将删除 Windows 本地账户 <strong>${esc(name)}</strong>。不会删除用户目录/文件；已连接的会话需要另行检查。</div><label class="fieldlabel">输入账户名确认</label><input name="confirmName" required autocomplete="off" placeholder="${attr(name)}"/>`,'删除账户');
}
function showAdminShareForm(){
 const users=(state.snapshot?.users||[]).filter(u=>u.enabled!==false && editableLocalUser(u));
 if(!users.length)return showAdminUserForm();
 const options=users.map(u=>`<option value="${attr(u.sid)}">${esc(u.name)}${isManagedUser(u.name)?' · 托管':''}</option>`).join('');
 modal('共享向导 · 创建真实 SMB 共享',`<div class="wizard-steps"><span>① 准备本地账户</span><span>② 选择文件夹</span><span>③ 授权并建立共享</span></div><label class="fieldlabel">共享名称</label><input name="adminShareName" required maxlength="60" placeholder="例如 Courses"/><label class="fieldlabel">要共享的文件夹</label><div class="inline-actions"><input id="adminSharePath" name="adminPath" required placeholder="选择或输入现有文件夹" style="flex:1"/><button type="button" class="btn ghost" data-action="admin-pick-folder">浏览…</button></div><label class="fieldlabel">授权账户</label><select name="account">${options}</select><label class="fieldlabel">共享权限</label><select name="right"><option value="Read">只读（推荐）</option><option value="Change">修改（可写入/删除共享内文件）</option></select><div class="callout">${icon('info',15)}可选择电脑已有的非内置本地账户或 SwitchLAN 专用账户。后端会再次验证该账户不是管理员组成员。新共享会为目标账户添加对应 NTFS 允许项，请使用干净的测试目录。</div>`,'创建共享');
}
function showEditUser(index){
 const u=state.snapshot?.users?.[index];if(!live()||!editableLocalUser(u))return toast('此账户不能修改');
 modal('修改已有本地用户',`<input type="hidden" name="name" value="${attr(u.name)}"/><input type="hidden" name="sid" value="${attr(u.sid)}"/><label class="fieldlabel">用户名（不可在此重命名）</label><div class="connect-path">${esc(u.name)}</div><label class="fieldlabel">显示名称</label><input name="fullName" maxlength="100" value="${attr(u.fullName||'')}"/><label class="fieldlabel">账户备注</label><input name="description" maxlength="240" value="${attr(isManagedUser(u.name)?'（SwitchLAN 托管标记不可修改）':u.description||'')}" ${isManagedUser(u.name)?'disabled':''}/><div class="callout amber">${icon('alert',16)}直接修改 Windows 本地账户。系统内置、当前操作账户和管理员组成员会由后端拒绝。</div><label class="fieldlabel">输入用户名确认</label><input name="confirm" required autocomplete="off"/>`,'确认修改');
}
function showExistingUserStatus(index,enabled){
 const u=state.snapshot?.users?.[index];if(!live()||!editableLocalUser(u))return;
 modal('修改已有账户状态',`<input type="hidden" name="name" value="${attr(u.name)}"/><input type="hidden" name="sid" value="${attr(u.sid)}"/><input type="hidden" name="enabled" value="${enabled?'true':'false'}"/><div class="callout amber">将${enabled?'启用':'禁用'}真实账户 <strong>${esc(u.name)}</strong>，可能影响该账户登录或现有共享连接。</div><label class="fieldlabel">输入用户名确认</label><input name="confirm" required/>`,'确认操作');
}
function showExistingUserPassword(index){
 const u=state.snapshot?.users?.[index];if(!live()||!editableLocalUser(u))return;
 if(dlg.open)closeDialog();
 modal('重置已有账户密码',`<div class="form-target-banner">${icon('key-round',22)}<div><strong>正在修改账户：${esc(u.name)}</strong><small>目标账户 SID：${esc(u.sid)}</small></div></div><input type="hidden" name="name" value="${attr(u.name)}"/><input type="hidden" name="sid" value="${attr(u.sid)}"/>
 <div class="callout amber">Windows 不允许查看原密码。重置后旧密码失效，可能影响对方保存的 SMB 凭据。当前账户、内置账户及管理员由后端保护。</div>
 <div class="form-step-title">① 设置新密码</div><label class="fieldlabel">密码更新方式</label><select id="passwordMode" name="mode"><option value="custom">自行设置新密码</option><option value="generate">生成随机强密码</option></select>
 <div id="passwordCustomBox"><label class="fieldlabel">新密码</label><input type="password" name="newPassword" id="passwordCustomInput" minlength="1" maxlength="128" required autocomplete="new-password"/><label class="fieldlabel">确认新密码</label><input type="password" name="confirmPassword" id="passwordCustomConfirm" minlength="1" maxlength="128" required autocomplete="new-password"/><p class="fieldhint">不强制特殊字符或 12 位长度。Windows 系统密码策略仍可能要求复杂密码。</p></div>
 <div class="form-step-title">② 核对修改目标</div><label class="fieldlabel">输入用户名 <strong>${esc(u.name)}</strong> 确认</label><input name="confirm" required autocomplete="off"/>`,'确认更新密码');
}
function showDeleteExistingUser(index){
 const u=state.snapshot?.users?.[index];if(!live()||!editableLocalUser(u))return;
 if(dlg.open)closeDialog();
 modal('删除 Windows 普通账户',`<input type="hidden" name="name" value="${attr(u.name)}"/><input type="hidden" name="sid" value="${attr(u.sid)}"/><div class="callout danger">${icon('alert',18)}将永久删除 Windows 本地账户 <strong>${esc(u.name)}</strong>（SID: ${esc(u.sid)}），无法恢复原身份。<strong>不会删除个人文件、用户目录，也不会修改任何 NTFS ACL。</strong> 旧 SID 的权限记录可能留存，需要之后单独审核，不能把删除账户当作权限清理。<p>若该账户仍持有 SMB 直接授权或被托管共享引用，后端将拒绝删除。请勿选择日常登录账户。</p></div><label class="delete-ack"><input type="checkbox" name="preserveNtfs" value="yes" required/> 我确认仅删除账户身份，保留所有 NTFS 权限记录和文件。</label><label class="fieldlabel">输入用户名确认删除</label><input name="confirm" required autocomplete="off" placeholder="${attr(u.name)}"/>`,'确认永久删除账户');
}
function showUnshareExisting(index){
 const sh=state.snapshot?.shares?.[index];if(!live()||!editableShare(sh))return;
 if(dlg.open)closeDialog();
 modal('停止共享（保留本地文件）',`<input type="hidden" name="name" value="${attr(sh.name)}"/><input type="hidden" name="expectedPath" value="${attr(sh.path)}"/><div class="callout danger">${icon('alert',18)}将从 Windows 中撤销 SMB 共享入口 <strong>${esc(sh.name)}</strong>，网络地址将失效。<strong>磁盘文件夹及内部文件不会删除。</strong></div><div class="share-overview"><div><small>共享文件夹</small><strong class="mono">${esc(sh.path)}</strong></div><div><small>来源</small>${badge(isManagedShare(sh.name)?'SwitchLAN 创建':'Windows 原有普通共享')}</div></div><div class="callout amber">会强制断开当前连接；如果其他设备正写入文件，可能导致未保存数据丢失。请先停止文件传输。Windows 原有共享的 NTFS 权限保持不变；SwitchLAN 托管共享则尝试清理当初添加的 NTFS 授权。</div><label class="fieldlabel">输入共享名称确认</label><input name="confirm" required autocomplete="off" placeholder="${attr(sh.name)}"/>`,'确认停止共享');
}
// The permissions editor is embedded directly in the share details dialog.
function showEditShareAccess(index,initialSid=''){
 return showInspectShare('real-'+index,initialSid);
}
function permissionEditor(share,index,initialSid=''){
 if(!live()||!editableShare(share))return '';
 const users=(state.snapshot?.users||[]).filter(u=>u.enabled!==false&&editableLocalUser(u));
 if(!users.length)return '<div class="callout">当前没有可编辑的已启用本地普通账户。</div>';
 const chosen=users.find(u=>u.sid===initialSid)||users[0];
 const before=currentDirectRight(share,chosen);
 const blocked=['Deny','Multiple','Unknown'].includes(before);
 return `<section class="access-editor" aria-label="编辑 SMB 直接授权">
   <div class="form-target-banner"><span class="editor-icon">${icon('folder-open',19)}</span><div><strong>目标共享：${esc(share.name)}</strong><small>${esc(share.path||'')}</small></div></div><div class="editor-title"><span class="editor-icon">${icon('key-round',17)}</span><div><strong>只修改所选账户的 SMB 直接授权</strong><small>不会更改 NTFS 权限或其他账户的授权</small></div></div>
   <div class="form-step-title">① 选择授权账户</div><label class="fieldlabel" for="shareAccessUser">本机账户</label>
   <select id="shareAccessUser" name="sid">${users.map(u=>`<option value="${attr(u.sid)}" ${u.sid===chosen.sid?'selected':''}>${esc(u.name)}</option>`).join('')}</select>
   <div class="form-step-title">② 指定共享权限</div><label class="fieldlabel" for="shareAccessRight">改成</label>
   <select id="shareAccessRight" name="right"><option value="Read">允许读取</option><option value="Change">允许修改（含删除文件）</option><option value="Remove">撤销此用户的直接允许权限</option></select>
   <div class="permission-diff" id="permissionDiff" role="status" aria-live="polite"></div>
   <div class="callout amber">${icon('alert',16)}“撤销直接允许”不等于拒绝访问。Everyone、用户组及 NTFS ACL 仍可能使这个账户获得访问；本次不会修改那些规则。</div>
   <div class="form-step-title">③ 核对并保存</div><label class="fieldlabel" for="shareAccessConfirm">输入共享名称 <strong>${esc(share.name)}</strong> 确认</label><input id="shareAccessConfirm" name="confirm" required autocomplete="off" placeholder="${attr(share.name)}"/>
 </section>`;
}
function refreshPermissionDiff(){
 const out=dlg.querySelector('#permissionDiff');if(!out||!pending?.shareIndex&&pending?.shareIndex!==0)return;
 const share=state.snapshot?.shares?.[pending.shareIndex];
 const u=state.snapshot?.users?.find(x=>x.sid===dlg.querySelector('#shareAccessUser')?.value);
 if(!share||!u)return;
 const before=currentDirectRight(share,u),right=dlg.querySelector('#shareAccessRight')?.value||'Read';
 const blocked=['Deny','Multiple','Unknown'].includes(before);
 const unchanged=before===(right==='Remove'?'None':right);
 out.innerHTML=`<div class="diff-side"><small>当前（来自 Windows 快照）</small><strong>${esc(rightName(before))}</strong></div>${icon('arrow-right',19)}<div class="diff-side"><small>计划修改为</small><strong>${esc(rightName(right))}</strong></div>${blocked?'<p class="diff-note">该账户已有拒绝、重复或未知条目，为避免覆盖，不能直接修改。</p>':unchanged?'<p class="diff-note">没有变化，请选择不同的权限。</p>':'<p class="diff-note">保存前后台会重新检查路径与现有授权。完成后还会重新读取 Windows。</p>'}`;
 const footer=dlg.querySelector('#permissionFooterDiff');if(footer)footer.textContent=rightName(before)+' → '+rightName(right);
 const submit=dlg.querySelector('button[type="submit"]');if(submit)submit.disabled=blocked||unchanged||!live();
}

function showAdminDeleteShare(name){
 modal('删除本机共享',`<input type="hidden" name="adminShareName" value="${attr(name)}"/><div class="callout danger">${icon('alert',18)}将删除 SMB 共享入口 <strong>${esc(name)}</strong> 并尝试撤销本软件添加的 NTFS 授权；不会删除磁盘文件或文件夹。</div><label class="fieldlabel">输入共享名确认</label><input name="confirmShareName" required autocomplete="off" placeholder="${attr(name)}"/>`,'删除共享');
}
function showEditShareDescription(index){
 const sh=state.snapshot?.shares?.[index];
 if(!live()||!editableShare(sh))return toast('该共享当前不能修改');
 if(isManagedShare(sh.name))return toast('托管共享的描述用于验证归属，不能在此修改');
 modal('编辑共享备注',`<input type="hidden" name="name" value="${attr(sh.name)}"/><input type="hidden" name="expectedPath" value="${attr(sh.path)}"/><input type="hidden" name="expectedDescription" value="${attr(sh.description||'')}"/><label class="fieldlabel">当前共享</label><div class="connect-path">${esc(sh.name)} · ${esc(sh.path)}</div><label class="fieldlabel">新备注（0–256 字符）</label><input name="description" maxlength="256" value="${attr(sh.description||'')}"/><div class="callout">${icon('info',16)}仅更改 Windows SMB 共享描述，不改共享名、文件夹路径、文件内容或访问权限。后台会先核对路径与旧备注。</div><label class="fieldlabel">输入共享名称确认</label><input name="confirm" required autocomplete="off"/>`,'保存备注');
}
function submitForm(e){e.preventDefault();if(!pending)return;const kind=pending.kind;const f=new FormData(e.target);const val=k=>String(f.get(k)||'').trim();
 if(kind==='文本转二维码'){showQr(String(f.get('qrText')||''),'文本二维码');return;}
 if(kind==='唤醒设备'){
  const mac=window.SL_OUI?.normalize(val('mac'));
  if(!mac)return toast('请输入有效的单播 MAC 地址');
  const device=pending.wakeDevice;
  if(device.localIp!==selectedLanInterface()?.ip){closeDialog();return toast('网卡已变更，请重新选择设备');}
  closeDialog();runPeerTool('lan-wol',device,{mac});
  return;
 }
 if(kind==='编辑设备备注'){
  const key=pending.deviceKey;
  const note=val('note').slice(0,60),known=deviceNotes.get(key)?.known===true;
  const persistent=saveDeviceNote(key,{note,known});
  closeDialog();patchMap();patchLanList();
  toast(persistent?'设备备注已保存':'设备备注仅保留在本次会话');
  return;
 }
 if(kind==='编辑共享备注'){
  const name=val('name'),description=val('description'),expectedPath=val('expectedPath'),expectedDescription=val('expectedDescription');
  if(val('confirm')!==name)return toast('共享名称不一致');
  if(description.length>256||/[\x00-\x1f]/.test(description))return toast('备注格式不正确');
  const current=state.snapshot?.shares?.find(sh=>sh.name===name&&sh.path===expectedPath&&sh.description===expectedDescription);
  if(!current||!editableShare(current)||isManagedShare(name))return toast('共享已变化或受到保护，请刷新');
  if(description===expectedDescription)return toast('备注没有变化');
  closeDialog();if(desktopPost('admin-update-share-description',{name,description,expectedPath,expectedDescription}))toast('正在请求 Windows 修改共享备注…');return;
 }
 if(kind==='删除 Windows 普通账户'){
  const name=val('name'),sid=val('sid');if(val('confirm')!==name)return toast('请输入完全一致的用户名');
  if(f.get('preserveNtfs')!=='yes')return toast('请确认保留 NTFS 权限与文件');
  if(!state.snapshot?.users?.some(u=>u.name===name&&u.sid===sid&&editableLocalUser(u)))return toast('账户快照已变化，请刷新');
  closeDialog();if(desktopPost('admin-delete-existing-user',{name,sid,preserveNtfs:true}))toast('已提交删除账户请求；NTFS 权限保持原样…');return;
 }
 if(kind==='停止共享（保留本地文件）'){
  const name=val('name'),expectedPath=val('expectedPath');if(val('confirm')!==name)return toast('请输入完全一致的共享名');
  if(!state.snapshot?.shares?.some(sh=>sh.name===name&&sh.path===expectedPath&&editableShare(sh)))return toast('共享信息已变化，请刷新');
  closeDialog();if(desktopPost('admin-unshare-existing',{name,expectedPath}))toast('正在请求 Windows 停止 SMB 共享…');return;
 }
 if(['修改已有本地用户','修改已有账户状态','重置已有账户密码','共享授权编辑'].includes(kind)){
  const name=val('name');if(val('confirm')!==name)return toast('确认名称不一致');
  const sid=val('sid');
  if(kind==='修改已有本地用户'){
   const fullName=val('fullName'),description=val('description');closeDialog();
   if(desktopPost('admin-update-existing-user',{name,sid,fullName,description}))toast('已提交修改，请确认 UAC…');return;
  }
  if(kind==='修改已有账户状态'){
   const enabled=val('enabled')==='true';closeDialog();
   if(desktopPost('admin-set-existing-user-enabled',{name,sid,enabled}))toast('已提交状态修改，请确认 UAC…');return;
  }
  if(kind==='重置已有账户密码'){
   if(val('mode')==='custom'){
    const password=String(f.get('newPassword')||'');
    if(password.length<1||password.length>128||/[\x00-\x1f\x7f]/.test(password))return toast('请输入 1–128 位的有效密码');
    if(password!==String(f.get('confirmPassword')||''))return toast('两次输入的密码不一致');
    closeDialog();if(desktopPost('admin-set-existing-user-password',{name,sid,password}))toast('已提交密码更新；不会在界面里回显自定义密码');return;
   }
   closeDialog();if(desktopPost('admin-reset-existing-user-password',{name,sid}))toast('已提交随机密码重置，请确认 UAC…');return;
  }
  const accountSid=val('sid');const account=(state.snapshot?.users||[]).find(u=>u.sid===accountSid);
  const share=state.snapshot?.shares?.find(sh=>sh.name===name);
  const right=val('right');if(!account||!editableLocalUser(account)||account.enabled===false||!share||!editableShare(share))return toast('账户或共享已变化，请刷新');
  if(!Array.isArray(share.permissions))return toast('共享权限数据未获取，请刷新后再编辑');
  if(!['Read','Change','Remove'].includes(right))return toast('权限选项无效');
  const before=currentDirectRight(share,account),expected=right==='Remove'?'None':right;
  if(!['None','Read','Change','Full'].includes(before)||before===expected)return toast('该授权无法直接调整或没有变化');
  const change={name,account:account.name,sid:accountSid,right,before,path:share.path};
  closeDialog();state.shareFeedback=null;
  if(desktopPost('admin-modify-share-access',{name,account:account.name,sid:accountSid,right,expectedRight:before,expectedPath:share.path})){
   awaitedShareChange=change;toast('正在请求 Windows 修改；完成后会重新读取实际权限…');
  }return;
 }
 if(kind==='重置本机用户密码'||kind==='启用本机用户'||kind==='禁用本机用户'){
  const name=val('adminName');if(val('confirmName')!==name)return toast('账户名确认不一致');
  const enabled=val('enabled')==='true';closeDialog();
  const requestType=kind==='重置本机用户密码'?'admin-reset-user-password':'admin-set-user-enabled';
  if(desktopPost(requestType,kind==='重置本机用户密码'?{name}:{name,enabled}))toast('已提交，请在 UAC 中确认…');
  return;
 }
 if(kind==='创建本机用户'){
  const name=val('adminName');
  if(!P.validAccount(name))return toast('用户名不符合命名要求');
  const passwordMode=val('passwordMode');if(!['custom','generate'].includes(passwordMode))return toast('请选择密码设置方式');
  const password=String(f.get('password')||'');
  if(passwordMode==='custom'){
   if(password.length<1||password.length>128||/[\x00-\x1f\x7f]/.test(password))return toast('请输入 1–128 位有效密码');
   if(password!==String(f.get('confirmPassword')||''))return toast('两次密码不一致');
  }
  closeDialog();
  if(desktopPost('admin-create-user',passwordMode==='custom'?{name,passwordMode,password}:{name,passwordMode}))toast('已提交，请在 UAC 中确认创建账户…');
  return;
 }
 if(kind==='删除本机用户'){
  const name=val('adminName'),confirm=val('confirmName');
  if(confirm!==name)return toast('输入的账户名不一致');
  closeDialog();
  if(desktopPost('admin-delete-user',{name}))toast('已提交，请在 UAC 中确认删除账户…');
  return;
 }
 if(kind==='共享向导 · 创建真实 SMB 共享'){
  const name=val('adminShareName'),path=val('adminPath'),accountSid=val('account'),right=val('right');
  const selectedAccount=(state.snapshot?.users||[]).find(u=>u.sid===accountSid);
  if(!name||name.length<2||name.length>60)return toast('共享名长度应为 2–60 位');
  if(!path)return toast('请选择要共享的文件夹');
  if(!selectedAccount||selectedAccount.enabled===false||!editableLocalUser(selectedAccount))return toast('请选择有效的普通本地账户');
  if(!['Read','Change'].includes(right))return toast('请选择共享权限');
  closeDialog();
  if(desktopPost('admin-create-share',{name,path,account:selectedAccount.name,accountSid,right}))toast('已提交，请在 UAC 中确认创建共享…');
  return;
 }
 if(kind==='删除本机共享'){
  const name=val('adminShareName'),confirm=val('confirmShareName');
  if(confirm!==name)return toast('输入的共享名不一致');
  closeDialog();
  if(desktopPost('admin-delete-share',{name}))toast('已提交，请在 UAC 中确认删除共享…');
  return;
 }
 if(kind==='新建普通共享账户'){
  const name=val('name'),password=String(f.get('password')||'');
  if(!P.validAccount(name))return toast('用户名不符合命名要求');
  if(state.users.some(u=>u.name.toLowerCase()===name.toLowerCase()))return toast('该用户名已存在');
  if(password.length<12||!/[a-zA-Z]/.test(password)||!/[0-9]/.test(password))return toast('请使用至少 12 位且包含字母和数字的密码');
  preview('确认创建模拟账户',[`创建 Windows 本地普通账户：${name}`,'不加入 Administrators 组','尚不授予任何共享文件夹权限','不会保存你刚输入的密码'],()=>{state.users.push({sid:'DEMO-S-'+Date.now(),name,enabled:true,managed:true});log('创建模拟账户',`新增专用账户 ${name}`);render();toast('已在演示数据中创建账户');});
 } else if(kind==='新建共享文件夹'){
  const name=val('name'),path=val('path'),sid=val('sid'),role=val('role');
  if(!P.validShare(name))return toast('共享名不合法（2–60 位，无空格或特殊保留字符）');
  if(!P.safePath(path))return toast('目录不安全或路径无效，请避免系统目录、C:\\Users 和根目录');
  if(state.shares.some(s=>s.name.toLowerCase()===name.toLowerCase()))return toast('共享名已经存在');
  if(!getUser(sid)||!['read','change'].includes(role))return toast('请选择正确的账户与权限');
  const u=getUser(sid);
  preview('确认创建模拟共享',[`共享名称：${name}`,`本机路径：${path}`,`账户：${u.name}`,`SMB / NTFS：${P.roleText[role]} / ${P.roleText[role]}`,'正式版执行前会验证目录是否存在、ACL 与继承'],()=>{state.shares.push({id:'sh'+Date.now(),name,path,managed:true,permissions:[{sid,smb:role,ntfs:role}]});log('新建模拟共享',`${name} → ${path}`);render();toast('模拟共享已创建');});
 } else if(kind==='添加可信设备'){
  const name=val('name'),ip=val('ip');if(!name)return toast('请输入设备备注');if(!P.validPeer(ip))return toast('IPv4 或 CIDR 格式无效');if(state.peers.some(p=>p.ip===ip))return toast('白名单中已经存在该地址');
  preview('确认加入模拟白名单',[`设备：${name}`,`来源：${ip}`,'仅影响本工具模拟的 TCP 445 白名单','不会绕过 Windows 用户及 SMB / NTFS 权限'],()=>{state.peers.push({id:'p'+Date.now(),name,ip,enabled:true});log('模拟白名单变更',`新增 ${name} (${ip})`);render();toast('已添加到模拟白名单');},ip.includes('/'));
 } else if(kind.startsWith('授权：')){
  const share=val('share'),sid=val('sid'),smb=val('smb'),ntfs=val('ntfs');const s=state.shares.find(x=>x.id===share),u=getUser(sid);
  if(!s||!u||!P.ROLES.includes(smb)||!P.ROLES.includes(ntfs))return toast('参数无效');
  preview('确认修改模拟权限',[`共享：${s.name}，账户：${u.name}`,`SMB：${P.roleText[smb]}`,`NTFS：${P.roleText[ntfs]}`,`理论结果：${P.permissionSummary(smb,ntfs)}`],()=>{s.permissions=s.permissions.filter(x=>x.sid!==sid);if(smb!=='none'||ntfs!=='none')s.permissions.push({sid,smb,ntfs});log('模拟权限修改',`${u.name} → ${s.name}：SMB ${P.roleText[smb]}，NTFS ${P.roleText[ntfs]}`);render();toast('模拟权限已修改');},smb==='change'||ntfs==='change');
 }
}
function ntfsSummaryPanel(s){
 if(!real())return '';
 const ntfs=s.ntfsReadable&&s.ntfs&&Array.isArray(s.ntfs.access)?s.ntfs:null;
 if(!ntfs)return `<section class="permissions-ntfs"><div class="ntfs-heading"><h3>NTFS 文件权限</h3>${badge('读取失败','amber')}</div><p class="muted small">无法读取本地文件夹 ACL；不能据此判断实际访问权限。</p></section>`;
 const entries=ntfs.access.slice(0,40);
 const rows=entries.map(a=>`<div class="ntfs-row"><div><b>${esc(a.identity||'未知主体')}</b><small>${a.inherited?'继承规则':'显式规则'} · ${esc(a.type||'')}</small></div><strong>${esc(a.rights||'未知')}</strong></div>`).join('');
 return `<section class="permissions-ntfs"><div class="ntfs-heading"><h3>NTFS 文件权限</h3>${badge('Windows 文件系统 ACL')}</div><div class="ntfs-owner">文件夹所有者 <strong>${esc(ntfs.owner||'未知')}</strong></div>
 <div class="ntfs-access-guide">${icon('info',15)} 你在 Windows“共享给特定用户”窗口看到的账户与读写级别，可能来自这层文件系统授权，而不是上面的 SMB 高级共享列表。这里只展示底层 ACL，不保证与该向导逐项相同。</div>
 <details open><summary>文件系统 ACL 明细（${entries.length} 条，含继承）</summary><div class="ntfs-list">${rows||'<p class="muted">未返回 ACL 规则</p>'}</div></details>
 ${ntfs.truncated?'<div class="callout amber">NTFS 规则过多，列表仅展示前 40 条，不能据此断言最终权限。</div>':''}
 <p class="muted tiny-text">SMB 直接授权、NTFS 文件权限、所属组和拒绝规则都会影响有效访问；此处不推算最终的可读/可写身份。</p></section>`;
}
function showInspectShare(id,initialSid=''){
 const index=id.startsWith('real-')?Number(id.slice(5)):-1;
 const s=real()?state.snapshot?.shares?.[index]:state.shares.find(x=>(x.id||x.name)===id);
 if(!s)return;
 if(!real()){toast('请在 Windows 桌面管理模式查看真实共享');return;}
 const managed=isManagedShare(s.name)&&live();
 const aces=Array.isArray(s.permissions)?s.permissions:[];
 const editable=live()&&editableShareAccess(s);
 const feedback=state.shareFeedback?.name===s.name?state.shareFeedback:null;
 const notice=feedback?`<div class="permission-receipt ${feedback.verified?'verified':'unverified'}">${icon(feedback.verified?'check':'alert',18)}<div><strong>${feedback.verified?'Windows 已重新读取并核验 SMB 授权':'尚未核验新授权'}</strong><p>${esc(feedback.account)}：${esc(rightName(feedback.before))} → ${esc(rightName(feedback.right))} · 实际：${esc(rightName(feedback.actual))}</p></div></div>`:'';
 const aceRows=aces.map(a=>`<div class="access-row"><div class="access-person"><span class="access-avatar">${icon('users',16)}</span><div><strong>${esc(a.account||'未知主体')}</strong><small>${esc(a.accessControlType||'未知')} · 直接 SMB 授权</small></div></div><div class="access-controls">${badge(rightName(a.accessRight||'Unknown'),a.accessControlType==='Deny'?'amber':'blue')}</div></div>`).join('')||'<div class="empty">未读取到直接授权条目</div>';
 const unc=String.fromCharCode(92,92)+(state.snapshot?.computerName||'本机')+String.fromCharCode(92)+s.name;
 const content=`<input type="hidden" name="name" value="${attr(s.name)}"/>
 <div class="dialog-head"><div class="mark">${icon('key-round',20)}</div><div class="dialog-heading"><h2>编辑共享授权</h2><p>仅修改所选账户在 SMB 共享层的直接授权</p></div>${elButton(icon('x'),'dialog-close','iconbtn')}</div>
 <div class="dialog-body core-permission-dialog">${notice}
 <div class="core-dialog-target"><span class="eyebrow">正在修改的 Windows 共享</span><strong>${esc(s.name)}</strong><small class="mono">${esc(unc)}</small></div>
 ${editable?permissionEditor(s,index,initialSid):'<div class="callout amber">当前共享处于受保护或授权读取失败状态，不能提交修改。</div>'}
 <details class="core-fold core-permission-reference" open><summary>${icon('eye',16)} 参考：Windows 当前 SMB 与 NTFS 授权</summary><div class="core-fold-body"><h3>SMB 高级共享授权</h3><p class="muted small">来自 Get-SmbShareAccess。不能单凭这一层判断某人实际能访问什么。</p>${aces.some(a=>String(a.account||'').toLowerCase()==='everyone')?`<div class="core-inline-note">${icon('info',15)} Windows 返回了 Everyone 共享权限，不能简单隐藏；文件系统 NTFS 仍会进一步限制。</div>`:''}<div class="access-list">${aceRows}</div>${ntfsSummaryPanel(s)}</div></details>
 </div><div class="dialog-actions">${editable?'<span class="permission-footer-diff" id="permissionFooterDiff"></span>':''}${elButton('关闭','dialog-close','btn ghost')}${editable?'<button type="submit" class="btn primary">保存 SMB 授权变更 '+icon('arrow-right',15)+'</button>':''}</div>`;
 pending=editable?{kind:'共享授权编辑',shareIndex:index}:null;
 dlg.innerHTML=editable?`<form id="dialogForm" method="dialog">${content}</form>`:content;
 if(!dlg.open)dlg.showModal();
 if(editable)refreshPermissionDiff();
}

function action(act,data={}){
 if(act==='game-scan-empty')return action('game-scan');
 if(act==='lan-scan-empty')return action('lan-scan');
 if(act==='text-qr'&&window.SL_QR)return showTextQr();
 if(act==='quick-qr')return showQr(data.value||'',data.title||'二维码');
 if(act==='quick-qr-copy'&&pending?.kind==='quick-qr')return copyText(pending.value);
 if(act==='nav-slim'){
  state.navSlim=!state.navSlim;
  try{localStorage.setItem('switchlan-nav-slim',state.navSlim?'1':'0');}catch(_){}
  root.querySelector('.core-shell')?.classList.toggle('is-slim',state.navSlim);
  const button=root.querySelector('.nav-slim-button');
  const label=state.navSlim?'展开侧边栏':'折叠侧边栏';
  button?.setAttribute('aria-expanded',String(!state.navSlim));
  button?.setAttribute('aria-label',label);
  if(button)button.title=label;
  return;
 }
 if(act==='nav-group'){
  const section=root.querySelector('#nav-'+data.group);
  if(!section)return;
  section.hidden=!section.hidden;
  if(section.hidden)state.navClosed.add(data.group);else state.navClosed.delete(data.group);
  const button=section.previousElementSibling;
  button.setAttribute('aria-expanded',String(!section.hidden));
  button.querySelector('svg').outerHTML=icon(section.hidden?'chevron-right':'chevron-down',13);
  return;
 }
 if(act==='hud-open')return enterHud();
 if(act==='hud-exit')return leaveHud();
 if(act==='lan-health')return showHealth();
 if(act==='lan-health-ping')return healthPing();
 if(act==='lan-health-copy'&&pending?.kind==='lan-health')return copyText(healthSummary());
 // No simulated mutations from the desktop program while Windows is disconnected.
 if(desktopDisconnected()&&!act.startsWith('radar-')&&!act.startsWith('pool-')&&!act.startsWith('config-')&&!act.startsWith('desktop-')&&!['admin-refresh','copy-last-error','copy-export-sha','dismiss-cleanup','dismiss-error','go-pool','open-cmd-palette','theme','glass-mode','toggle-sidebar','close-sidebar','game-tab-minecraft','game-tab-steam','game-tab-all','game-tab-other','game-preset','game-copy','game-cancel'].includes(act)){toast('尚未连接 Windows：请先重新连接或查看诊断，不允许模拟管理');return;}
 if(act==='open-cmd-palette'){window.SL_CMD?.open();return;}
 if(act==='copy-export-sha'){const sha=state.portableExport?.result?.sha256;if(sha)copyText(sha);return;}
 if(act==='desktop-toggle-tray'){
  if(!desktopAvailable())return;
  const next=!state.desktopPrefs?.minimizeToTray;
  state.desktopPrefs.minimizeToTray=next;
  window.chrome.webview.postMessage({type:'desktop-prefs-set',minimizeToTray:next});
  paSay('ui-toggle');
  render();toast(next?'已开启关闭窗口时最小化到系统托盘':'关闭窗口将直接退出程序');return;
 }
 if(act==='desktop-hide-tray'){if(desktopAvailable()){paCue('tray-hide');window.chrome.webview.postMessage({type:'desktop-hide-tray'});}return;}
 if(act==='desktop-exit'){if(desktopAvailable())window.chrome.webview.postMessage({type:'desktop-exit'});return;}
 if(act==='config-export'){return exportUserConfig();}
 if(act==='config-import'){document.getElementById('configImportFile')?.click();return;}
 if(act==='radar-export-csv'){return exportRadarReport('csv');}
 if(act==='radar-export-json'){return exportRadarReport('json');}
 if(act==='dismiss-cleanup'){state.lastCleanupInfo='';render();return;}
 if(act==='dismiss-error'){state.lastError='';render();return;}
 if(act==='go-pool'){state.page='pool';paSay('ui-tap');render();if(desktopAvailable())window.chrome.webview.postMessage({type:'pool-state-get'});return;}
 if(act==='copy-last-error'){if(navigator.clipboard?.writeText)navigator.clipboard.writeText(state.lastError).then(()=>{toast('错误内容已复制');paSay('copy-qr');}).catch(()=>toast('无法复制，请手动选择文字'));return;}
 if(act==='admin-copy-password'){
  const password=dlg.dataset.password||'';
  if(password&&navigator.clipboard){navigator.clipboard.writeText(password).then(()=>{toast('密码已复制');paSay('copy-qr');}).catch(()=>toast('复制失败，请手动选择密码'));}
  return;
 }
 if(act==='focus-share-from-permissions'){state.focus.share=data.key||'';state.page='shares';render();return;}
 if(act==='focus-user'){state.focus.user=data.key||'';render();return;}
 if(act==='focus-share'){state.focus.share=data.key||'';render();return;}
 if(act==='copy-unc'){copyText(data.value||'');return;}
 if(act==='share-copy-guide'){
  const sh=state.snapshot?.shares?.[Number(data.index)];if(!sh)return toast('共享已变化，请刷新');
  const host=state.snapshot?.computerName||'';const ip=selectedLanInterface()?.ip||'';
  const unc=String.fromCharCode(92,92)+(ip||host)+String.fromCharCode(92)+sh.name;
  // Plain-text instructions only; never embed passwords, store credentials or disconnect existing mappings.
  copyText(shareConnectionInstructions(sh.name,unc)+'\nEveryone 共享授权不等于免密码访问。');return;
 }
 if(act==='edit-share-description')return showEditShareDescription(Number(data.index));
 if(act==='inspect-user'){const u=state.snapshot?.users?.[Number(data.index)];if(u){state.focus.user=u.sid;state.page='users';render();}else userDetails(Number(data.index));return;}
 if(act==='share-help')return shareAccessHelp(data.name||'');
 if(act==='copy-share-address'){copyText(dlg.dataset.unc||'');return;}
 if(act==='create-share-next'){closeDialog();showAdminShareForm();return;}
 if(act==='go-shares'){state.page='shares';render();return;}
 if(act==='open-permission-analysis'){state.permissionShare=data.share||'';state.page='permissions';render();return;}
 if(act==='analysis-go-share'){state.focus.share=data.share||'';state.page='shares';render();return;}
 if(act==='radar-add'||act==='radar-import-lan'||act==='radar-import-game'){
  if(state.radarRunning)return toast('请先停止监控再修改目标');
  const ip=(act==='radar-add'?root.querySelector('#radarIp')?.value:data.ip||'').trim();
  const port=act==='radar-add'?Number(root.querySelector('#radarPort')?.value||0):act==='radar-import-game'?Number(data.port||0):0;
  const name=(act==='radar-add'?root.querySelector('#radarName')?.value:data.name||'局域网设备').trim()||ip;
  const values=ip.split('.').map(Number);
  if(!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)||values.some(v=>v<0||v>255)||values[0]===0||values[0]>=224||values[0]===127||values[3]===255)return toast('请输入有效的单播 IPv4 地址');
  if(!Number.isInteger(port)||port<0||port>65535)return toast('TCP 端口应为 0–65535');
  if(state.radarTargets.length>=8)return toast('最多同时监控 8 台设备');
  if(state.radarTargets.some(t=>t.ip===ip&&t.port===port))return toast('这个监测地址和端口已经添加');
  const id=ip+'@'+port;
  state.radarTargets.push({id,ip,port,name:name.slice(0,60)});state.radarSelected=id;
  paCue('trust-on');
  state.page='radar';render();radarDrawChart(false);return;
 }
 if(act==='radar-port-preset'){const input=root.querySelector('#radarPort');if(input){input.value=String(Number(data.port)||0);input.focus();}paCue('preset-snap');return;}
 if(act==='lan-to-radar'){
  if(state.radarRunning)return toast('监控运行中，请先停止后添加目标');
  action('radar-import-lan',{ip:data.ip,name:data.name||'局域网设备'});return;
 }
 if(act==='lan-to-games'){
  if(!data.ip)return;state.gameTargetIp=data.ip;state.gameTargetPort=25565;state.gameProtocol='java';state.gameTab='minecraft';state.page='games';paSay('ui-tap');render();return;
 }
 if(act==='radar-select'){state.radarSelected=data.id;paSay('ui-tap');render();radarDrawChart(false);return;}
 if(act==='radar-glass'){
  const next=state.glassMode==='full'?'subtle':state.glassMode==='subtle'?'off':'full';
  state.glassMode=next;
  try{localStorage.setItem('switchlan-glass-mode',next);}catch(_){}
  paSay('ui-toggle');
  render();toast(next==='full'?'液态雷达：完整折射':next==='subtle'?'液态雷达：轻盈玻璃':'液态雷达：关闭光学特效');return;
 }
 if(act==='radar-window'){const sec=Number(data.seconds);if([60,120,300].includes(sec)){state.radarWindowSec=sec;paSay('ui-tap');root.querySelectorAll('.radar-window-btn').forEach(b=>{b.classList.toggle('active',Number(b.dataset.seconds)===sec);b.setAttribute('aria-pressed',String(Number(b.dataset.seconds)===sec));});radarDrawChart(false);}return;}
 if(act==='radar-remove'){
  if(state.radarRunning)return toast('请先停止监控再移除目标');
  state.radarTargets=state.radarTargets.filter(t=>t.id!==data.id);
  delete state.radarSamples[data.id];
  if(state.radarSelected===data.id)state.radarSelected=state.radarTargets[0]?.id||'';
  paCue('trust-off');
  render();radarDrawChart(false);return;
 }
 if(act==='radar-start'){
  if(!live())return toast('需要 Windows 桌面连接才能监控');
  if(!selectedLanInterface())return toast('请选择有效网卡');
  startRadar();return;
 }
 if(act==='radar-stop'){
  if(desktopAvailable())window.chrome.webview.postMessage({type:'radar-stop'});
  return;
 }
 if(act==='radar-listeners'){
  if(!live())return toast('需要连接 Windows');
  if(desktopPost('radar-listeners'))toast('正在读取 Windows TCP 监听端口…');
  return;
 }
 if(act.startsWith('game-tab-')){const tab=act.slice(9);if(['minecraft','steam','all','other'].includes(tab)){state.gameTab=tab;paSay('ui-tap');render();}return;}
 if(act==='game-preset'){
  const p=Number(data.port);const proto=data.proto||'tcp';
  if(Number.isInteger(p)&&p>=1&&p<=65535)state.gameTargetPort=p;
  if(['java','bedrock','a2s','tcp'].includes(proto))state.gameProtocol=proto;
  paCue('preset-snap');
  render();toast(`已填入预设端口 ${state.gameTargetPort} (${proto.toUpperCase()})`);return;
 }
 if(act==='game-copy'){const value=data.address||'';if(validGameAddress(value))copyText(value);return;}
 if(act==='game-cancel'){
  if(state.gameBusy&&desktopAvailable()){window.chrome.webview.postMessage({type:'game-cancel'});paCue('select-off');toast('正在取消游戏扫描…');}
  return;
 }
 if(act==='game-scan'){
  const selected=selectedLanInterface();
  if(!live()||!selected)return toast('请先连接 Windows 并选择局域网网卡');
  if(state.gameBusy||desktopBusy)return toast('当前还有扫描任务');
  if(state.gameStartHost>state.gameEndHost)return toast('扫描范围不正确');
  if(desktopPost('game-scan',{localIp:selected.ip,startHost:state.gameStartHost,endHost:state.gameEndHost,mode:state.gameTab,customPort:state.gameCustomPort})){
   state.gameBusy=true;state.gameError='';state.gameNotice='正在扫描所选局域网；不会修改其他电脑…';paSay('scan-start','扫描局域网联机房间',{title:'开始联机发现',voice:false});render();
  }return;
 }
 if(act==='game-check'){
  const selected=selectedLanInterface();
  if(!live()||!selected)return toast('请先连接 Windows 并选择局域网网卡');
  if(state.gameBusy||desktopBusy)return toast('当前还有扫描任务');
  if(desktopPost('game-check',{localIp:selected.ip,targetIp:state.gameTargetIp.trim(),port:state.gameTargetPort,protocol:state.gameProtocol})){
   state.gameBusy=true;state.gameManual=null;state.gameError='';state.gameNotice='正在验证指定地址…';paCue('select-on');render();
  }return;
 }
 if(act==='connections-refresh'){if(!live())return toast('需要先连接 Windows');if(desktopPost('connections-refresh'))toast('正在读取 SMB 当前会话…');return;}
 if(['lan-device-note','lan-device-known','lan-device-wol','lan-device-services','lan-device-open'].includes(act)){
  const device=identifyDevice(data.ip);
  if(act==='lan-device-note'){
   modal('编辑设备备注',`<label class="fieldlabel" for="lanDeviceNote">设备备注 · ${esc(device.ip)}</label><input id="lanDeviceNote" name="note" maxlength="60" value="${attr(device.note)}" placeholder="如 客厅 NAS"><p class="muted small">${device.mac?'按 MAC 保存在本机':'当前无 MAC，按所选网卡和设备 IP 保存在本机'}</p>`,'保存备注');
   pending.deviceKey=device.key;
  }else if(act==='lan-device-known'){
   const nextKnown=!device.known;
   const persistent=saveDeviceNote(device.key,{note:device.note,known:nextKnown});
   patchMap();patchLanList();
   paCue(nextKnown?'trust-on':'trust-off');
   toast(persistent?(device.known?'已取消已知标记':'已标为已知设备'):'已知标记仅保留在本次会话');
  }else if(act==='lan-device-wol'){
   if(!live()||desktopBusy)return;
   if(device.mac)runPeerTool('lan-wol',device,{mac:device.mac});
   else{
    modal('唤醒设备',`<label class="fieldlabel" for="lanWakeMac">目标有线网卡的 MAC · ${esc(device.ip)}</label><input id="lanWakeMac" name="mac" required maxlength="17" placeholder="00:11:22:33:44:55"><p class="muted small">目标的有线网卡及 BIOS/UEFI 需支持并启用 WOL。</p>`,'发送唤醒包');
    pending.wakeDevice=device;
   }
  }else if(act==='lan-device-services'){
   runPeerTool('lan-probe-services',device);
  }else if(act==='lan-device-open'){
   const port=Number(data.port);
   if(serviceResult(device)?.ports.includes(port))runPeerTool('lan-open-service',device,{port});
  }
  return;
 }
 if(act==='lan-view-map'||act==='lan-view-list'){state.lanView=act.slice('lan-view-'.length);paSay('ui-tap');render();return;}
 if(act==='map-pause'){topology.paused=!topology.paused;syncMap();patchMap();return;}
 if(act==='map-prev'||act==='map-next'){topology.page=Math.max(0,topology.page+(act==='map-next'?1:-1));topology.focus='';paSay('ui-tap');patchMap();return;}
 if(act==='map-local'){topology.focus='';paCue('select-off',{pan:0});patchMap();return;}
 if(act==='lan-map-focus'||act==='map-open-device'){
  topology.focus=data.ip;patchMap();
  const renderedNode=Array.from(root.querySelectorAll('.tm-node')).find(node=>node.dataset.peerIp===data.ip);
  const nBox=renderedNode?.getBoundingClientRect(), sBox=renderedNode?.closest('.tm-stage')?.getBoundingClientRect();
  const focusPan=nBox&&sBox?Math.max(-.36,Math.min(.36,((nBox.left+nBox.width/2-sBox.left)/Math.max(1,sBox.width)-.5)*.72)):0;
  paCue('select-on',{pan:focusPan});
  const device=sameLanAsScan()&&state.lanResults.devices.find(d=>d.ip===data.ip);
  if(!device)return;
  const findCard=()=>[...root.querySelectorAll('.lan-device-card')].find(el=>el.getAttribute('aria-label')==='设备 '+data.ip);
  const card=findCard();
  if(!state.lanExpanded[data.ip]){
   state.lanExpanded[data.ip]=true;
   if(card)card.outerHTML=lanDeviceCard(device);
  }
  if(act==='map-open-device'){
   if(!card){state.lanSearch=data.ip;render();}
   findCard()?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  }
  return;
 }
 if(act==='go-settings'){state.page='settings';paSay('ui-tap');render();return;}
 if(act==='go-lan'){state.page='lan';paSay('ui-tap');render();return;}
 if(act==='copy-local-ip'){const addr=state.page==='lan'?selectedLanInterface():localLanIPv4();if(addr)copyText(addr.ip);return;}
 if(act==='glass-toggle'){
  state.glassMode=state.glassMode==='off'?'full':'off';
  try{localStorage.setItem('switchlan-glass-mode',state.glassMode);}catch(_){}
  render();return;
 }
 if(act==='copy-ip'){copyText(data.value||'');return;}
 if(['lan-filter-all','lan-filter-smb','lan-filter-readable','lan-filter-known','lan-filter-unknown'].includes(act)){state.lanFilter=act.slice('lan-filter-'.length);topology.page=0;topology.focus='';paSay('ui-tap');render();return;}
 if(act==='lan-toggle-device'){state.lanExpanded[data.ip]=!state.lanExpanded[data.ip];paCue(state.lanExpanded[data.ip]?'select-on':'select-off');render();return;}
 if(act==='lan-cancel'){
  if(state.lanScanning&&desktopAvailable()){
   window.chrome.webview.postMessage({type:'lan-cancel'});toast('正在停止扫描…');
  }
  return;
 }
 if(act==='lan-rescan-one'){
  if(desktopPost('lan-rescan-one',{ip:data.ip,localIp:selectedLanInterface()?.ip||''})){
   // Access status is invalidated after probing the target again.
   state.lanSingleBusy=data.ip;toast('正在重新探测 '+data.ip);
  }
  return;
 }
 if(act==='lan-open-share'){
  if(desktopAvailable())window.chrome.webview.postMessage({type:'lan-open-share',ip:data.ip,share:data.share});return;
 }
 if(act==='lan-share-check'){if(desktopPost('lan-share-check',{ip:data.ip,share:data.share}))toast('正在尝试只读列举远端目录…');return;}
 if(act==='go-users'){state.page='users';render();return;}
 if(act==='admin-refresh'){if(desktopAvailable()&&!live()){state.desktopConnection='connecting';state.lastError='';}if(desktopPost('admin-refresh')){render();toast('正在读取本机状态…');}return;}
 if(act==='admin-delete-existing-user')return showDeleteExistingUser(Number(data.index));
 if(act==='admin-unshare-existing')return showUnshareExisting(Number(data.index));
 if(act==='security-scan'){if(desktopPost('security-scan'))toast('正在读取 Windows 的安全配置…');return;}
 if(act==='admin-edit-user')return showEditUser(Number(data.index));
 if(act==='admin-set-existing-user-enabled')return showExistingUserStatus(Number(data.index),data.enabled==='true');
 if(act==='admin-reset-existing-user-password')return showExistingUserPassword(Number(data.index));
 if(act==='admin-edit-share-access')return showEditShareAccess(Number(data.index),data.sid||'');
 if(act==='access-pick-user'){const input=dlg.querySelector('#shareAccessUser');if(input){input.value=data.sid||'';refreshPermissionDiff();input.focus();}return;}
 if(act==='share-refresh'){closeDialog();if(desktopPost('admin-refresh'))toast('正在重新读取 Windows 权限…');return;}
 if(act==='lan-scan'){
  const selected=selectedLanInterface();
  if(!selected)return toast('未找到可用的私有 IPv4 网卡');
  if(!lanScanAllowed())return toast('当前无法开始扫描，请先完成其他操作');
  if(desktopPost('lan-scan',{localIp:selected.ip,startHost:state.lanStartHost,endHost:state.lanEndHost})){
   state.lanScanStartedAt=Date.now();state.lanProgress={done:0,total:state.lanEndHost-state.lanStartHost+1};
   state.lanScanning=true;state.lanFilter='all';render();paSay('scan-start',lanSubnet(selected.ip));toast('已开始探测 '+lanSubnet(selected.ip));
  }
  return;
 }
 if(act==='lan-quick-scan'){
  const selected=selectedLanInterface();
  if(!selected)return toast('未找到可用的私有 IPv4 网卡');
  if(!lanScanAllowed())return toast('当前无法开始扫描，请先完成其他操作');
  const hints=[...new Set([...(topology.cache?.neighbors||[]).map(n=>n.ip),...(topology.cache?.gateways||[]),...lanScanDevices().map(d=>d.ip)])].filter(Boolean);
  if(desktopPost('lan-quick-scan',{localIp:selected.ip,hintIps:hints})){
   state.lanScanStartedAt=Date.now();state.lanProgress={done:0,total:Math.max(1,hints.length||8)};
   state.lanScanning=true;state.lanFilter='all';render();paSay('scan-start','快速探测活跃邻居');toast('正在秒扫当前网段活跃邻居…');
  }
  return;
 }
 if(act==='admin-new-user')return showAdminUserForm();
 if(act==='admin-new-share')return showAdminShareForm();
 if(act==='admin-delete-user')return showAdminDeleteUser(data.name||'');
 if(act==='admin-reset-user-password')return showAdminResetPassword(data.name||'');
 if(act==='admin-set-user-enabled')return showAdminSetUserEnabled(data.name||'',data.enabled==='true');
 if(act==='admin-delete-share')return showAdminDeleteShare(data.name||'');
 if(act==='admin-pick-folder'){if(desktopPost('admin-pick-folder'))toast('请选择文件夹…');return;}
 if(act==='admin-open-folder'){
  if(desktopAvailable()&&data.path)window.chrome.webview.postMessage({type:'admin-open-folder',path:data.path});
  return;
 }
 if(act==='toggle-sidebar'){
  state.sidebarOpen=!state.sidebarOpen;render();
  if(state.sidebarOpen)root.querySelector('.sidebar [data-action="close-sidebar"]')?.focus();
  return;
 }
 if(act==='close-sidebar'){
  state.sidebarOpen=false;render();root.querySelector('[data-action="toggle-sidebar"]')?.focus();return;
 }
 if(act==='glass-mode'){
  const mode=data.mode||'';
  if(!glassOptions.includes(mode))return;
  state.glassMode=mode;
  try{localStorage.setItem('switchlan-glass-mode',mode);}catch(_){/* preference is optional */}
  render();toast(mode==='off'?'已关闭液态玻璃效果':mode==='full'?'已开启完整液态玻璃效果':'已切换为轻盈玻璃效果');return;
 }
 if(act==='theme'){state.theme=state.theme==='dark'?'light':'dark';paCue('theme-shift',{theme:state.theme});render();return;}
 if(act==='import-snapshot'){document.getElementById('snapshotFile').click();return;}
 if(act==='desktop-diagnostic'){if(desktopPost('run-diagnostic'))toast('正在以普通用户运行只读诊断…');return;}
 if(act==='desktop-export'){if(desktopPost('export-snapshot'))toast('正在读取本机只读快照…');return;}
 if(act==='desktop-open-report'){if(desktopAvailable())window.chrome.webview.postMessage({type:'open-diagnostics'});return;}
 if(act==='desktop-export-portable'){
  if(!desktopAvailable()){toast('请运行 Windows 桌面程序后再导出便携包');return;}
  if(state.portableExport?.busy){toast('正在导出便携压缩包，请稍候');return;}
  window.chrome.webview.postMessage({type:'export-portable-zip'});
  return;
 }
 if(act==='desktop-open-portable'){if(desktopAvailable())window.chrome.webview.postMessage({type:'open-exported-zip'});return;}
 if(act==='pool-start'){
  if(!desktopAvailable()){toast('请在 Windows 桌面程序中开启局域网文件池');return;}
  const nic=selectedPoolInterface();
  if(!nic){toast('请先选择有效的私有 IPv4 网卡');return;}
  const roomInput=root.querySelector('#poolRoomCode');
  const roomCode=String(roomInput?roomInput.value:state.pool.roomCode||'').trim().slice(0,24);
  state.pool.roomCode=roomCode;
  state.pool.busy=true;state.pool.notice='';render();
  const hintIps=lanScanDevices().map(d=>d.ip).filter(Boolean);
  window.chrome.webview.postMessage({type:'pool-start',localIp:nic.ip,hostName:state.snapshot?.computerName||'',roomCode,hintIps});
  return;
 }
 if(act==='pool-scan'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.scanning=true;render();
  const hintIps=lanScanDevices().map(d=>d.ip).filter(Boolean);
  window.chrome.webview.postMessage({type:'pool-scan',hintIps});
  return;
 }
 if(act==='pool-leave'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-leave'});
  return;
 }
 if(act==='pool-pick'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-pick-files'});
  return;
 }
 if(act==='pool-pick-folder'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-pick-folder'});
  return;
 }
 if(act==='pool-rotate-token'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  window.chrome.webview.postMessage({type:'pool-rotate-token'});
  return;
 }
 if(act==='pool-preview'){
  if(!desktopAvailable()||!state.pool.data?.running||!data.fileId)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-preview-file',fileId:data.fileId});
  return;
 }
 if(act==='pool-preview-copy'){
  if(pending?.kind==='pool-preview'&&pending.preview?.text)copyText(pending.preview.text);
  return;
 }
 if(act==='pool-select-all'){
  const files=state.pool.data?.files||[];
  const q=state.pool.search.trim().toLowerCase();
  const typeFilter=state.pool.typeFilter||'all';
  const filtered=files.filter(f=>{
   if(typeFilter!=='all'&&poolFileKind(f.name).kind!==typeFilter)return false;
   if(q&&!(String(f.name||'')+' '+String(f.uploadedBy||'')+' '+String(f.uploadedByIp||'')).toLowerCase().includes(q))return false;
   return true;
  });
  const allSelected=filtered.length>0&&filtered.every(f=>state.pool.selectedIds.has(f.fileId));
  if(allSelected)filtered.forEach(f=>state.pool.selectedIds.delete(f.fileId));
  else filtered.forEach(f=>state.pool.selectedIds.add(f.fileId));
  paCue(allSelected?'select-off':'select-on');
  render();return;
 }
 if(act==='pool-download-batch'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  const ids=[...state.pool.selectedIds];
  if(!ids.length)return toast('请先勾选要打包下载的文件');
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-download-batch',fileIds:ids});
  return;
 }
 if(act==='pool-download'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-download-file',fileId:data.fileId||'',fileName:data.fileName||''});
  return;
 }
 if(act==='pool-remove'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-remove-file',fileId:data.fileId||''});
  return;
 }
 if(act==='pool-open-downloaded'){
  if(desktopAvailable())window.chrome.webview.postMessage({type:'pool-open-downloaded'});
  return;
 }
 if(act==='pool-mobile-qr'){return showPoolMobileQr();}
 if(act==='pool-rebalance'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-rebalance'});
  return;
 }
 if(act.startsWith('pool-type-')){
  const k=act.slice('pool-type-'.length);
  if(['all','image','media','archive','doc'].includes(k)){state.pool.typeFilter=k;paSay('ui-tap');render();}
  return;
 }
 if(act==='pool-add-note'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  const input=root.querySelector('#poolNoteInput');
  const txt=String(input?input.value:state.pool.noteDraft||'').trim();
  if(!txt)return toast('请先输入要共享的文本内容');
  state.pool.busy=true;state.pool.noteDraft=txt;render();
  window.chrome.webview.postMessage({type:'pool-add-note',text:txt});
  return;
 }
 if(act==='pool-paste-note'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  if(!navigator.clipboard?.readText)return toast('请直接按 Ctrl+V 粘贴到上方文本框后发送');
  navigator.clipboard.readText().then(clip=>{
   const txt=String(clip||'').trim();
   if(!txt)return toast('系统剪贴板当前为空');
   state.pool.busy=true;state.pool.noteDraft='';render();
   window.chrome.webview.postMessage({type:'pool-add-note',text:txt.slice(0,4000)});
  }).catch(()=>toast('无法自动读取剪贴板，请手动粘贴到输入框'));
  return;
 }
 if(act==='pool-copy-note'){
  const note=(state.pool.data?.notes||[]).find(n=>n.noteId===data.noteId);
  if(note)copyText(note.text);
  return;
 }
 if(act==='pool-qr-note'){
  const note=(state.pool.data?.notes||[]).find(n=>n.noteId===data.noteId);
  if(note)showQr(note.text,'共享剪贴板二维码');
  return;
 }
 if(act==='pool-remove-note'){
  if(!desktopAvailable()||!state.pool.data?.running)return;
  state.pool.busy=true;render();
  window.chrome.webview.postMessage({type:'pool-remove-note',noteId:data.noteId||''});
  return;
 }
 if(act==='toolbox-tab'){
  const next=data.tab||'diag';
  if(['diag','dns','tools'].includes(next)){state.toolbox.tab=next;paSay('ui-tap');render();}
  return;
 }
 if(act==='toolbox-dismiss-msg'){state.toolbox.lastError='';state.toolbox.lastNotice='';render();return;}
 if(act==='toolbox-refresh'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中读取活动网卡');
  window.chrome.webview.postMessage({type:'toolbox-overview'});
  toast('正在刷新本机网卡与 DNS 状态…');
  return;
 }
 if(act==='toolbox-cancel'){
  if(desktopAvailable())window.chrome.webview.postMessage({type:'toolbox-cancel'});
  return;
 }
 if(act==='toolbox-diag-run'){
  if(!desktopAvailable())return toast('请运行 Windows 桌面程序后执行真实一键诊断');
  const tb=state.toolbox;
  tb.tab='diag';tb.busyKind='diag';tb.diagLiveSteps=[];tb.lastError='';tb.lastNotice='';
  tb.progress={percent:8,label:'正在启动五层网络链路体检…'};
  paSay('scan-start','五层网络链路体检',{title:'开始网络诊断',voice:false});render();
  window.chrome.webview.postMessage({type:'toolbox-diag-run',interfaceName:tb.selectedAdapter||''});
  return;
 }
 if(act==='toolbox-copy-diag'){
  const text=window.SL_TOOLBOX?.formatDiagnosticReportText(state.toolbox.diag)||'';
  if(text)copyText(text);
  return;
 }
 if(act==='toolbox-goto-dns'||act==='toolbox-quick-dns'){
  const tb=state.toolbox;
  tb.tab='dns';
  if(act==='toolbox-quick-dns'&&desktopAvailable()&&!tb.busyKind){
   action('toolbox-dns-scan');return;
  }
  paSay('ui-tap');render();
  return;
 }
 if(act==='toolbox-dns-scope'){
  const sc=data.scope||'auto';
  if(['auto','domestic','all'].includes(sc)){state.toolbox.dnsScope=sc;paSay('ui-tap');render();}
  return;
 }
 if(act==='toolbox-dns-filter'){
  const f=data.filter||'all';
  if(['all','nearby','domestic','global','current'].includes(f)){state.toolbox.dnsFilter=f;paSay('ui-tap');render();}
  return;
 }
 if(act==='toolbox-toggle-pubip'){state.toolbox.showPublicIp=!state.toolbox.showPublicIp;render();return;}
 if(act==='toolbox-dns-scan'){
  if(!desktopAvailable())return toast('请运行 Windows 桌面程序后执行定位与 DNS 实测');
  const tb=state.toolbox;
  const custom=(tb.dnsCustomInput||'').split(/[,;\s，；]+/).map(s=>s.trim()).filter(Boolean);
  tb.tab='dns';tb.busyKind='dns';tb.lastError='';tb.lastNotice='';
  tb.progress={percent:6,label:'正在定位当前城市与宽带运营商…'};
  paSay('scan-start','并发探测附近极速 DNS',{title:'定位极速 DNS',voice:false});render();
  window.chrome.webview.postMessage({type:'toolbox-dns-scan',interfaceName:tb.selectedAdapter||'',scope:tb.dnsScope||'auto',customIps:custom});
  return;
 }
 if(act==='toolbox-dns-select'){
  const tb=state.toolbox, ip=data.ip||'', role=data.role||'primary';
  if(!ip)return;
  if(role==='primary'){
   tb.dnsPickPrimary=ip;
   if(tb.dnsPickSecondary===ip)tb.dnsPickSecondary='';
  }else{
   tb.dnsPickSecondary=tb.dnsPickSecondary===ip?'':ip;
   if(tb.dnsPickSecondary&&tb.dnsPickPrimary===tb.dnsPickSecondary)tb.dnsPickSecondary='';
  }
  paCue(role==='primary'?'select-on':'select-off');render();
  return;
 }
 if(act==='toolbox-dns-pick-best'){
  const tb=state.toolbox, r=tb.dnsReport;
  if(!r)return;
  const p=r.RecommendedPrimary||r.recommendedPrimary, s=r.RecommendedSecondary||r.recommendedSecondary;
  tb.dnsPickPrimary=p?(p.Ip||p.ip||''):'';
  tb.dnsPickSecondary=s?(s.Ip||s.ip||''):'';
  paSay('ui-tap');render();
  return;
 }
 if(act==='toolbox-dns-apply'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中应用网卡 DNS');
  showToolboxDnsConfirm('apply');
  return;
 }
 if(act==='toolbox-dns-reset'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中恢复网卡 DNS');
  showToolboxDnsConfirm('reset');
  return;
 }
 if(act==='toolbox-dns-apply-confirm'||act==='toolbox-dns-reset-confirm'){
  closeDialog();
  if(!desktopAvailable())return;
  const tb=state.toolbox;
  const adapter=window.SL_TOOLBOX?.normAdapter(window.SL_TOOLBOX.currentAdapter(tb,state.snapshot));
  if(!adapter)return toast('未检测到可用活动网卡');
  tb.busyKind='apply';tb.lastError='';tb.lastNotice='';render();
  if(act==='toolbox-dns-reset-confirm'){
   window.chrome.webview.postMessage({type:'toolbox-dns-reset',interfaceAlias:adapter.name,interfaceIndex:adapter.interfaceIndex||0});
  }else{
   window.chrome.webview.postMessage({type:'toolbox-dns-apply',interfaceAlias:adapter.name,interfaceIndex:adapter.interfaceIndex||0,primaryDns:tb.dnsPickPrimary||'',secondaryDns:tb.dnsPickSecondary||''});
  }
  return;
 }
 if(act==='toolbox-flush-dns'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中刷新 DNS 缓存');
  window.chrome.webview.postMessage({type:'toolbox-flush-dns'});
  return;
 }
 if(act==='toolbox-open-proxy'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中打开系统代理设置');
  window.chrome.webview.postMessage({type:'toolbox-open-proxy'});
  return;
 }
 if(act==='toolbox-jump-lan'){state.page='lan';paSay('ui-tap');render();return;}
 if(act==='toolbox-jump-radar'){state.page='radar';paSay('ui-tap');render();return;}
 if(act==='toolbox-probe-preset'){
  state.toolbox.probeHost=data.host||'';state.toolbox.probePort=data.port||'';
  paCue('preset-snap');render();return;
 }
 if(act==='toolbox-probe-run'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中运行综合探测');
  const tb=state.toolbox;
  const host=(tb.probeHost||'').trim();
  if(!host)return toast('请先输入域名或 IPv4 地址');
  const portNum=tb.probePort?Number(tb.probePort):0;
  tb.busyKind='probe';tb.lastError='';paCue('select-on');render();
  window.chrome.webview.postMessage({type:'toolbox-probe-run',host,port:Number.isInteger(portNum)&&portNum>0?portNum:null});
  return;
 }
 if(act==='toolbox-trace-preset'){
  state.toolbox.traceTarget=data.target||'';paCue('preset-snap');render();return;
 }
 if(act==='toolbox-trace-run'){
  if(!desktopAvailable())return toast('请在 Windows 桌面程序中运行路由追踪');
  const tb=state.toolbox;
  const target=(tb.traceTarget||'').trim();
  if(!target)return toast('请先输入追踪目标 IP 或域名');
  tb.busyKind='trace';tb.traceHops=[];tb.traceReport=null;tb.lastError='';paCue('portal-open');render();
  window.chrome.webview.postMessage({type:'toolbox-trace-run',target,maxHops:Number(tb.traceMaxHops)||16});
  return;
 }
 if(act==='back-demo'){state.mode='demo';state.snapshot=null;state.liveMode=false;render();toast('已返回演示模式');return;}
 if(act==='dialog-close'){closeDialog();return;}if(act==='share-permissions'){closeDialog();state.page='permissions';render();return;}
 if(act==='apply-preview'){if(!pending||pending.kind!=='preview')return;const fn=pending.commit;closeDialog();fn();return;}
 if(act==='go-security'){state.page='security';render();return;}if(act==='go-knowledge'){state.page='knowledge';render();return;}
 if(act==='new-user')return showForm('user');if(act==='new-share')return showForm('share');if(act==='new-peer')return showForm('peer');
 if(act.startsWith('permission-')){const rest=act.substring('permission-'.length);const share=rest.split('-')[0],sid=rest.substring(share.length+1);return showForm('permission',{share,sid});}
 if(act.startsWith('inspect-share-')){const id=act.substring('inspect-share-'.length);if(id.startsWith('real-')&&real()){const sh=state.snapshot?.shares?.[Number(id.slice(5))];if(sh){state.focus.share=sh.name;state.page='shares';render();return;}}return showInspectShare(id);}
 if(ro()){toast('只读快照禁止修改 Windows');return;}
 // Core edition never exposes the old simulated write actions.
 if(!desktopAvailable()){toast('请运行 Windows 桌面程序后再进行管理操作');return;}
 if(act==='toggle-rule'){
  if(!state.managedEnabled){preview('模拟开放局域网访问',[`允许 ${state.peers.filter(p=>p.enabled).length} 个设备或网段`, '仅计划托管 TCP 445 入站规则','系统防火墙仍保持开启','实际开放前需先核查其他宽泛允许规则'],()=>{state.managedEnabled=true;log('模拟启用规则','托管规则设为开放');render();toast('演示：托管规则已开启');},true);}else{preview('模拟关闭局域网访问',['禁用本工具管理的规则','不会关闭整个 Windows 防火墙','已有 SMB 会话不保证立即断开','需另行检查系统中其他允许规则'],()=>{state.managedEnabled=false;log('模拟关闭规则','托管规则设为关闭');render();toast('演示：托管规则已关闭');});}return;
 }
 if(act.startsWith('toggle-user-')){const u=getUser(act.substring(12));if(!u?.managed)return;preview(`${u.enabled?'禁用':'启用'}模拟账户`,[`账户：${u.name}`,u.enabled?'禁止此账户以后发起新的身份认证':'允许此账户再次进行身份认证','不代表立即断开已建立的 SMB 会话'],()=>{u.enabled=!u.enabled;log('模拟账户状态',`${u.name} → ${u.enabled?'启用':'禁用'}`);render();toast('演示账户状态已更新');},u.enabled);return;}
 if(act.startsWith('delete-user-')){const u=getUser(act.substring(12));if(!u?.managed)return;const ref=state.shares.filter(s=>s.permissions.some(p=>p.sid===u.sid)).map(s=>s.name);preview('删除模拟账户',[`将删除 ${u.name}`,`涉及授权共享：${ref.join('、')||'无'}`,'先撤销各共享中的该用户授权','不会删除任何真实 Windows 用户或磁盘文件'],()=>{state.users=state.users.filter(x=>x.sid!==u.sid);for(const s of state.shares)s.permissions=s.permissions.filter(p=>p.sid!==u.sid);log('模拟删除账户',u.name);render();toast('模拟账户已删除');},true);return;}
 if(act.startsWith('edit-share-')){const s=state.shares.find(x=>x.id===act.substring(11));if(!s)return;showInspectShare(s.id);return;}
 if(act.startsWith('delete-share-')){const s=state.shares.find(x=>x.id===act.substring(13));if(!s||!s.managed)return;closeDialog();preview('确认删除模拟共享',[`将移除共享入口：${s.name}`,`本地文件夹：${s.path}`,'不会删除磁盘中的任何文件','原有真实 NTFS ACL 需要在正式版中单独审查和处理'],()=>{state.shares=state.shares.filter(x=>x.id!==s.id);log('模拟删除共享',s.name);render();toast('演示共享入口已删除');},true);return;}
 if(act.startsWith('toggle-peer-')){const p=state.peers.find(x=>x.id===act.substring(12));if(!p)return;preview('调整模拟设备状态',[`${p.name} (${p.ip})`,p.enabled?'从白名单中暂停此设备':'启用此设备的白名单条目'],()=>{p.enabled=!p.enabled;log('模拟设备状态',`${p.name} → ${p.enabled?'允许':'暂停'}`);render();toast('设备状态已更新');});return;}
 if(act.startsWith('delete-peer-')){const p=state.peers.find(x=>x.id===act.substring(12));if(!p)return;preview('删除模拟白名单条目',[`删除 ${p.name} (${p.ip})`,'不会删除 Windows 用户或共享文件'],()=>{state.peers=state.peers.filter(x=>x.id!==p.id);log('模拟删除设备',p.name);render();toast('白名单条目已删除');},true);return;}
 if(act.startsWith('drop-session-')){const s=state.sessions.find(x=>x.id===act.substring(13));if(!s)return;preview('模拟断开 SMB 会话',[`客户端 ${s.name}`,`账户 ${s.account}`,'真实操作可能影响正在传输的文件','断开连接不等于自动清除对方保存的登录凭据'],()=>{state.sessions=state.sessions.filter(x=>x.id!==s.id);log('模拟断开会话',s.name);render();toast('已在演示数据中断开会话');},true);return;}
}
root.addEventListener('keydown',e=>{
 if(e.target?.id==='poolNoteInput'&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){
  e.preventDefault();action('pool-add-note');return;
 }
 const el=e.target.closest('[role="button"][data-action]');
 if(el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();action(el.dataset.action,el.dataset);}
});
root.addEventListener('click',e=>{const nav=e.target.closest('[data-page]');if(nav){if(!NAV.some(n=>n[0]===nav.dataset.page))return;const prevPage=state.page,nextPage=nav.dataset.page;paSay('ui-tap');if(prevPage==='pool'&&nextPage!=='pool'&&state.pool.data?.running&&state.pool.autoLeaveOnExit&&desktopAvailable()){state.pool.busy=true;window.chrome.webview.postMessage({type:'pool-leave'});}state.page=nextPage;state.sidebarOpen=false;render();if(state.page==='connections'&&live()&&!state.connections&&!desktopBusy){action('connections-refresh');}if(state.page==='pool'&&desktopAvailable()){window.chrome.webview.postMessage({type:'pool-state-get'});}if(state.page==='toolbox'&&desktopAvailable()){window.chrome.webview.postMessage({type:'toolbox-overview'});}return;}const button=e.target.closest('[data-action]');if(button){e.preventDefault();if(['glass-toggle','glass-mode','nav-slim','map-pause'].includes(button.dataset.action))paSay('ui-toggle');action(button.dataset.action,button.dataset);}});
dlg.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b){e.preventDefault();action(b.dataset.action,b.dataset);}});
dlg.addEventListener('submit',submitForm);
dlg.addEventListener('change',e=>{
 if(e.target.id==='shareAccessUser'||e.target.id==='shareAccessRight')refreshPermissionDiff();
 if(e.target.id==='createPasswordMode'){
  const custom=e.target.value==='custom',box=dlg.querySelector('#createPasswordCustomBox');if(box)box.hidden=!custom;
  for(const id of ['createPasswordInput','createPasswordConfirm']){const el=dlg.querySelector('#'+id);if(el){el.required=custom;el.disabled=!custom;}}
 }
 if(e.target.id==='passwordMode'){
  const custom=e.target.value==='custom',box=dlg.querySelector('#passwordCustomBox'),input=dlg.querySelector('#passwordCustomInput');
  if(box)box.hidden=!custom;
  if(input){input.disabled=!custom;input.required=custom;}
  const verify=dlg.querySelector('#passwordCustomConfirm');if(verify){verify.disabled=!custom;verify.required=custom;}
 }
});
root.addEventListener('pointermove',e=>{if(e.target.closest('#radarChartStage'))radarShowTooltip(e);});
root.addEventListener('pointerout',e=>{if(e.target.closest('#radarChartStage')&&!e.relatedTarget?.closest?.('#radarChartStage'))radarHideTooltip();});
root.addEventListener('change',e=>{
 if(e.target.id==='radarInterval'){state.radarInterval=Number(e.target.value);return;}
 if(['userScope','shareScope','adminUserScope','adminShareScope'].includes(e.target.id)){state[e.target.id]=e.target.value;render();return;}
 if(['gameStartHost','gameEndHost','gameTargetPort','gameCustomPort'].includes(e.target.id)){
  const id=e.target.id,num=e.target.value===''&&id==='gameCustomPort'?0:Number(e.target.value);
  const min=id==='gameCustomPort'?0:1,max=id.startsWith('gameTarget')||id==='gameCustomPort'?65535:254;
  if(!Number.isInteger(num)||num<min||num>max){toast('端口或主机号超出允许范围');render();return;}
  state[id]=num;return;
 }
 if(e.target.id==='gameProtocol'){
  state.gameProtocol=e.target.value;
  if(e.target.value==='java')state.gameTargetPort=25565;
  if(e.target.value==='bedrock')state.gameTargetPort=19132;
  if(e.target.value==='tcp')state.gameTargetPort=7777;
  render();return;
 }
 if(e.target.id==='analysisShare'){state.permissionShare=e.target.value;render();return;}
 if(e.target.id==='analysisUser'){state.permissionUser=e.target.value;render();return;}
 if(e.target.id==='lanInterface'){
  const valid=availableLanInterfaces().find(n=>n.ip===e.target.value);
  if(valid){state.lanSelectedIp=valid.ip;state.lanFilter='all';render();}return;
 }
 if(e.target.id==='poolInterface'){
  const valid=availableLanInterfaces().find(n=>n.ip===e.target.value);
  if(valid){state.pool.selectedIp=valid.ip;render();}return;
 }
 if(e.target.id==='poolAutoLeave'){
  state.pool.autoLeaveOnExit=!!e.target.checked;
  paSay('ui-toggle');
  return;
 }
 if(e.target.id==='tbAdapterSelect'){
  state.toolbox.selectedAdapter=e.target.value;render();return;
 }
 if(e.target.id==='tbTraceHops'){
  state.toolbox.traceMaxHops=Number(e.target.value)||16;return;
 }
 if(e.target.id==='lanStartHost'||e.target.id==='lanEndHost'){
  const value=Number(e.target.value);
  if(!Number.isInteger(value)||value<1||value>254){toast('主机号只能是 1–254');e.target.value=e.target.id==='lanStartHost'?state.lanStartHost:state.lanEndHost;return;}
  if(e.target.id==='lanStartHost')state.lanStartHost=value;else state.lanEndHost=value;
  if(state.lanStartHost>state.lanEndHost){toast('起始地址不能大于结束地址');
   if(e.target.id==='lanStartHost'){state.lanEndHost=value;root.querySelector('#lanEndHost').value=value;}
   else{state.lanStartHost=value;root.querySelector('#lanStartHost').value=value;}}
  return;
 }
 if(e.target.id==='peerMode'){
  const next=e.target.value;if(next==='subnet'){preview('确认模拟切换宽范围模式',['整段网段可能包括未知设备','白名单中每台 IP 不再是唯一可放行的来源','即使设备被允许，仍须账户和文件夹授权'],()=>{state.peerMode='subnet';log('模拟策略切换','整段网段');render();toast('演示：已切换模式');},true);}else{state.peerMode='allowlist';log('模拟策略切换','白名单');render();}return;
 }
 if(e.target.id==='icmp-toggle'){state.icmpEnabled=e.target.checked;log('模拟 ICMP 切换',state.icmpEnabled?'启用':'禁用');render();toast('仅更改演示设置');}
 if(e.target.dataset?.poolCheck){
  const fid=e.target.dataset.poolCheck;
  if(e.target.checked)state.pool.selectedIds.add(fid);else state.pool.selectedIds.delete(fid);
  paCue(e.target.checked?'select-on':'select-off');
  render();return;
 }
});
root.addEventListener('input',e=>{
 if(e.target.id==='usersWorkFilter'||e.target.id==='sharesWorkFilter'){
  const id=e.target.id,kind=id==='usersWorkFilter'?'users':'shares',value=e.target.value,cursor=e.target.selectionStart;
  state.filter[kind]=value;render();const field=document.getElementById(id);
  if(field){field.focus();field.setSelectionRange(cursor,cursor);}return;
 }
 if(e.target.id==='gameTargetIp'){state.gameTargetIp=e.target.value;return;}
 if(e.target.id==='lanSearch'){
  state.lanSearch=e.target.value;topology.page=0;topology.focus='';
  const location=e.target.selectionStart;render();
  const field=root.querySelector('#lanSearch');if(field){field.focus();field.setSelectionRange(location,location);}
  return;
 }
 if(e.target.id==='poolSearch'){
  state.pool.search=e.target.value;
  const pos=e.target.selectionStart;render();
  const field=root.querySelector('#poolSearch');if(field){field.focus();field.setSelectionRange(pos,pos);}
  return;
 }
 if(e.target.id==='poolNoteInput'){
  state.pool.noteDraft=e.target.value;return;
 }
 if(e.target.id==='poolRoomCode'){
  state.pool.roomCode=e.target.value;return;
 }
 if(e.target.id==='tbDnsCustom'){state.toolbox.dnsCustomInput=e.target.value;return;}
 if(e.target.id==='tbProbeHost'){state.toolbox.probeHost=e.target.value;return;}
 if(e.target.id==='tbProbePort'){state.toolbox.probePort=e.target.value;return;}
 if(e.target.id==='tbTraceTarget'){state.toolbox.traceTarget=e.target.value;return;}
 if(e.target.id==='knowledgeSearch'){
  const pos=e.target.selectionStart;state.knowledgeSearch=e.target.value;
  const grid=root.querySelector('.glossary-grid'),count=root.querySelector('.searchbox span');
  const list=K.filter(x=>(x.term+x.desc+x.example+x.tag).toLowerCase().includes(state.knowledgeSearch.toLowerCase()));
  count.textContent=list.length+' 个词条';
  grid.innerHTML=list.map(x=>`<article class="glossary-card"><span class="eyebrow">${esc(x.tag)}</span><h3>${esc(x.term)}</h3><p>${esc(x.desc)}</p><div class="glossary-example"><strong>例如</strong> ${esc(x.example)}</div></article>`).join('')||'<p>没有找到相关术语。</p>';
 }
});
dlg.addEventListener('click',e=>{if(e.target===dlg)closeDialog();});
// Native WebView2 drag-and-drop into the LAN mesh file cache pool (zero base64 overhead)
// fused with magnetic hover sound, specular glint and liquid drop shockwave.
let poolDragHot=false, poolDragSoundAt=0;
document.addEventListener('pointermove',e=>{
 if(!jellyMotion())return;
 const zone=e.target?.closest?.('#poolDropZone');
 if(!zone)return;
 const r=zone.getBoundingClientRect();
 if(!r.width||!r.height)return;
 zone.style.setProperty('--drop-mx',(((e.clientX-r.left)/r.width)*100).toFixed(1)+'%');
 zone.style.setProperty('--drop-my',(((e.clientY-r.top)/r.height)*100).toFixed(1)+'%');
},{passive:true});
document.addEventListener('dragover',e=>{
 e.preventDefault();
 const zone=e.target?.closest?.('#poolDropZone');
 const hot=!!zone&&!!state.pool.data?.running;
 if(e.dataTransfer)e.dataTransfer.dropEffect=hot?'copy':'none';
 const activeZone=document.getElementById('poolDropZone');
 if(activeZone)activeZone.classList.toggle('is-dragover',hot);
 if(hot&&!poolDragHot&&Date.now()-poolDragSoundAt>280){
  poolDragSoundAt=Date.now();
  paCue('drop-hover');
 }
 poolDragHot=hot;
});
document.addEventListener('dragleave',e=>{
 const activeZone=document.getElementById('poolDropZone');
 if(activeZone&&(!e.relatedTarget||!activeZone.contains(e.relatedTarget))){
  activeZone.classList.remove('is-dragover');
  poolDragHot=false;
 }
});
document.addEventListener('drop',e=>{
 e.preventDefault();
 poolDragHot=false;
 const activeZone=document.getElementById('poolDropZone');
 if(activeZone)activeZone.classList.remove('is-dragover');
 const zone=e.target?.closest?.('#poolDropZone');
 if(!zone)return;
 if(!desktopAvailable()){toast('请在 Windows 桌面程序中拖入文件');return;}
 if(!state.pool.data?.running){toast('请先开启并加入局域网文件池');return;}
 const files=Array.from(e.dataTransfer?.files||[]);
 if(!files.length){toast('未检测到有效文件');return;}
 const ripple=zone.querySelector('.pool-drop-ripple');
 if(ripple&&jellyMotion()&&typeof ripple.animate==='function'){
  ripple.animate([{opacity:.75,transform:'scale(.86)'},{opacity:0,transform:'scale(1.12)'}],{duration:540,easing:'cubic-bezier(.16,1,.3,1)'});
 }
 paCue('drop-splash');
 if(typeof window.chrome?.webview?.postMessageWithAdditionalObjects==='function'){
  state.pool.busy=true;render();
  window.chrome.webview.postMessageWithAdditionalObjects({type:'pool-drop-files'},files);
 }else{
  toast('当前 WebView2 版本不支持原生拖拽路径，请点击「选择文件加入池」');
 }
});
document.getElementById('snapshotFile').addEventListener('change',async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 if(file.size>2_000_000){toast('快照文件超过 2MB，请确认文件来源');return;}
 try{state.liveMode=false;state.managedUsers=[];state.managedShares=[];applySnapshot(validateSnapshot(JSON.parse(await file.text())));}
 catch(err){toast('快照无法读取：'+String(err.message||err).slice(0,60));}
});
function triggerBlobDownload(filename,content,mime){
 const blob=new Blob([content],{type:mime});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function exportRadarReport(fmt){
 const stamp=new Date().toISOString().replace(/[:T]/g,'-').slice(0,19);
 const targets=state.radarTargets||[];
 const totalSamples=targets.reduce((n,t)=>n+(state.radarSamples[t.id]?.length||0),0);
 if(!totalSamples&&!trafficHistory.length){toast('暂无可导出的雷达采样数据，请先开启实时监控');return;}
 if(fmt==='json'){
  const payload={
   kind:'switchlan-radar-report',
   exportedAt:new Date().toISOString(),
   intervalMs:state.radarInterval,
   targets:targets.map(t=>({...t,metrics:radarMetrics(state.radarSamples[t.id]||[]),samples:state.radarSamples[t.id]||[]})),
   traffic:trafficHistory.slice(-180)
  };
  triggerBlobDownload(`SwitchLAN-Radar-${stamp}.json`,JSON.stringify(payload,null,2),'application/json;charset=utf-8');
  paCue('export-done');
  toast('已导出网络雷达 JSON 报告');return;
 }
 const rows=[['TargetName','TargetIP','TargetPort','Timestamp','ICMP','ICMP_ms','TCP','TCP_ms']];
 for(const t of targets){
  for(const s of (state.radarSamples[t.id]||[])){
   rows.push([`"${String(t.name||'').replace(/"/g,'""')}"`,t.ip,t.port||0,s.time||'',s.icmp||'',s.icmpMs??'',s.tcp||'',s.tcpMs??'']);
  }
 }
 triggerBlobDownload(`SwitchLAN-Radar-${stamp}.csv`,'\uFEFF'+rows.map(r=>r.join(',')).join('\r\n'),'text/csv;charset=utf-8');
 paCue('export-done');
 toast('已导出网络雷达 CSV 报表');
}
function exportUserConfig(){
 const keys=['switchlan-glass-mode','switchlan-nav-slim','switchlan-pa-v1','switchlan-pa-voice-v2','switchlan-devices-v1','switchlan-neighbor-history-v1'];
 const prefs={};
 try{
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(k&&k.startsWith('switchlan-'))prefs[k]=localStorage.getItem(k);
  }
 }catch(_){}
 for(const k of keys){try{if(!(k in prefs)&&localStorage.getItem(k)!==null)prefs[k]=localStorage.getItem(k);}catch(_){}}
 const bundle={
  kind:'switchlan-user-config',
  schemaVersion:1,
  exportedAt:new Date().toISOString(),
  theme:state.theme,
  radarTargets:state.radarTargets,
  minimizeToTray:state.desktopPrefs?.minimizeToTray!==false,
  localStorage:prefs
 };
 const stamp=new Date().toISOString().replace(/[:T]/g,'-').slice(0,10);
 triggerBlobDownload(`SwitchLAN-Config-${stamp}.json`,JSON.stringify(bundle,null,2),'application/json;charset=utf-8');
 paCue('export-done');
 toast('已导出个性化配置文件（不含系统密码）');
}
document.getElementById('configImportFile')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 if(file.size>1_500_000){toast('配置文件过大，请确认文件来源');return;}
 try{
  const parsed=JSON.parse(await file.text());
  if(parsed?.kind!=='switchlan-user-config'||typeof parsed.localStorage!=='object')throw new Error('不是有效的 SwitchLAN 配置文件');
  let applied=0;
  for(const [k,v] of Object.entries(parsed.localStorage||{})){
   if(typeof k==='string'&&k.startsWith('switchlan-')&&typeof v==='string'){
    try{localStorage.setItem(k,v);applied++;}catch(_){}
   }
  }
  if(parsed.theme==='light'||parsed.theme==='dark')state.theme=parsed.theme;
  if(Array.isArray(parsed.radarTargets)&&!state.radarRunning){
   state.radarTargets=parsed.radarTargets.slice(0,8).filter(t=>t&&typeof t.ip==='string'&&typeof t.id==='string');
  }
  if(typeof parsed.minimizeToTray==='boolean'&&desktopAvailable()){
   state.desktopPrefs.minimizeToTray=parsed.minimizeToTray;
   window.chrome.webview.postMessage({type:'desktop-prefs-set',minimizeToTray:parsed.minimizeToTray});
  }
  pa?.reloadConfig?.();
  render();
  paCue('export-done');
  toast(`已导入 ${applied} 项个性化配置（音效、设备备注与偏好已即时更新）`);
 }catch(err){toast('配置导入失败：'+String(err.message||err).slice(0,60));paSay('action-error','配置导入失败');}
});
function buildCommandItems(){
 const items=[];
 const navKeywords={
  lan:'局域网 拓扑 扫描 邻居 设备 ip mac wol ssh',
  pool:'文件池 传文件 剪贴板 扫码 手机 协作 文件夹',
  radar:'雷达 延迟 ping 丢包 监控 流量 端口',
  toolbox:'工具箱 dns 诊断 测速 路由追踪 traceroute 代理 缓存',
  games:'游戏 联机 minecraft steam cs2 terraria switch',
  shares:'文件共享 smb 文件夹',
  users:'用户管理 账户 密码',
  permissions:'权限分析 acl ntfs',
  connections:'smb 连接 会话 打开文件',
  settings:'设置 诊断 主题 便携 托盘 备份 音效'
 };
 for(const [id,,label] of NAV){
  items.push({
   group:'页面直达',title:label,sub:'切换到 '+label,badge:'页面',keywords:id+' '+(navKeywords[id]||''),
   run:()=>{state.page=id;render();if(id==='pool'&&desktopAvailable())window.chrome.webview.postMessage({type:'pool-state-get'});if(id==='toolbox'&&desktopAvailable())window.chrome.webview.postMessage({type:'toolbox-overview'});}
  });
 }
 items.push(
  {group:'快捷工具',title:'⚡ 局域网秒扫邻居',sub:'1–2 秒并发探测活跃 ARP 邻居与网关',badge:'局域网',keywords:'quick scan 秒扫 邻居 扫描',run:()=>{state.page='lan';render();action('lan-quick-scan');}},
  {group:'快捷工具',title:'🩺 一键五层网络诊断',sub:'检测网卡、网关、DNS、外网连通与系统代理',badge:'工具箱',keywords:'diag 诊断 网络问题 体检',run:()=>{state.page='toolbox';render();action('toolbox-diag-run');}},
  {group:'快捷工具',title:'🌐 定位扫描附近极速 DNS',sub:'真实 UDP/53 并发测速并推荐最快主/备 DNS',badge:'工具箱',keywords:'dns 测速 优选 定位',run:()=>{state.page='toolbox';state.toolbox.tab='dns';render();action('toolbox-dns-scan');}},
  {group:'快捷工具',title:'刷新 Windows DNS 缓存',sub:'免管理员一键执行 ipconfig /flushdns',badge:'工具箱',keywords:'flushdns 缓存 刷新',run:()=>{action('toolbox-flush-dns');}},
  {group:'快捷工具',title:'📱 手机扫码直连文件池',sub:'打开局域网文件池并弹出一次性令牌二维码',badge:'文件池',keywords:'qr 扫码 手机 互传',run:()=>{state.page='pool';render();if(state.pool.data?.running)showPoolMobileQr();else toast('请先点击「开启并加入文件池」');}},
  {group:'快捷工具',title:'切换极客大屏（全屏监控）',sub:'进入/退出实时拓扑与网络雷达全屏看板',badge:'视图',keywords:'hud 极客大屏 全屏',run:()=>{hud.active?leaveHud():enterHud();}},
  {group:'快捷工具',title:'切换明暗外观主题',sub:`当前：${state.theme==='light'?'冰蓝奶白（浅色）':'柔雾蓝紫（深色）'}`,badge:'外观',keywords:'theme 主题 深色 浅色',run:()=>action('theme')},
  {group:'快捷工具',title:'导出个性化配置备份 JSON',sub:'备份设备备注、已知设备、雷达目标与外观偏好',badge:'设置',keywords:'backup export 备份 配置',run:()=>exportUserConfig()}
 );
 if(desktopAvailable()){
  items.push({group:'快捷工具',title:'收进系统托盘后台运行',sub:'隐藏主窗口并保持后台监测与文件池运行',badge:'托盘',keywords:'tray 托盘 后台 隐藏',run:()=>action('desktop-hide-tray')});
 }
 for(const n of mapDevices(true).slice(0,20)){
  const id=identifyDevice(n.ip,n.neighbor);
  const label=id.note||n.scan?.hostname||n.ip;
  items.push({
   group:'局域网设备',title:`${label} (${n.ip})`,
   sub:[id.brand?.brand,n.scan?.port445?'SMB 可连':'',...(n.scan?.services||[]).slice(0,3)].filter(Boolean).join(' · ')||'局域网邻居',
   badge:n.gateway?'网关':'设备',keywords:`${n.ip} ${label} ${id.brand?.brand||''} ${n.neighbor?.mac||''}`,
   run:()=>{state.page='lan';state.lanView='map';topology.focus=n.ip;render();patchMap();}
  });
 }
 for(const sh of (state.snapshot?.shares||[]).filter(editableShare).slice(0,12)){
  items.push({
   group:'本机 SMB 共享',title:sh.name,sub:sh.path||'',badge:'共享',keywords:`smb share ${sh.name} ${sh.path||''}`,
   run:()=>{state.focus.share=sh.name;state.page='shares';render();}
  });
 }
 return items;
}
window.SL_CMD?.init(buildCommandItems);
initDesktopBridge();
render();
if(desktopAvailable()){
 state.desktopConnection='connecting';
 try{window.chrome.webview.postMessage({type:'ui-ready'});}catch(_){/* dashboard shows connection failure if bridge fails */}
 desktopPost('admin-refresh');
 // Windows snapshot collection has a 90-second host limit. Never spin forever.
 setTimeout(()=>{
  if(state.desktopConnection==='connecting'&&!live()){
   desktopBusy=false;
   state.desktopConnection='failed';
   state.lastError='已等待超过 110 秒，仍未收到 Windows 后端响应。请运行 Check-SwitchLAN.cmd 查看消息和导航日志。';
   render();
  }
 },110000);
}
})();
