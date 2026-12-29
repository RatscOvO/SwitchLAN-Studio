(function (root) {
  'use strict';
  const labels = Object.freeze({
    'startup':'Windows 已就绪','disconnect':'连接中断','hud-enter':'大屏与桌面岛','checkup-pass':'局域网体检通过',
    'scan-start':'开始扫描','scan-done':'发现响应设备','device-join':'邻居新出现','device-leave':'邻居移出缓存',
    'stranger-alert':'陌生设备提醒','wol-sent':'唤醒包已发送','game-found':'发现联机房间','radar-start':'网络雷达启动',
    'radar-spike':'延迟或丢包告警','smb-session-in':'SMB 来客','admin-write-ok':'Windows 写入已核验',
    'action-error':'操作未完成','copy-qr':'复制 / 二维码','ui-tap':'轻触','ui-toggle':'开关'
  });
  const bilingual = Object.freeze({
    startup:['您好，欢迎使用 SwitchLAN。Windows 系统已连接就绪。','Welcome to SwitchLAN. Your Windows host is now ready.'],
    'scan-done':['局域网扫描已完成，已收到在线设备响应。','Local network scan complete. Active devices have responded.'],
    'device-join':['请注意，局域网内发现新接入的设备。','Attention please. A new device has joined the local network.'],
    'stranger-alert':['安全提示，检测到尚未标记的陌生设备。','Security notice. An unrecognized device has been detected.'],
    'wol-sent':['网络唤醒指令已发送，请稍候设备启动。','Wake on LAN signal transmitted. Please wait for the host to start.'],
    'game-found':['好消息，已发现可加入的局域网联机房间。','Notice. A local multiplayer lobby has been found.'],
    'radar-spike':['请注意，监测到局域网延迟出现波动。','Attention please. Network latency fluctuation has been detected.']
  });
  const poolBilingual = Object.freeze({
    'pool-ready':['局域网文件缓存池已开启，正在等待同网段同伴加入。','The local file cache pool is now open, awaiting nearby peers.'],
    'pool-peer-join':['有新设备加入文件池，多机负载均衡已自动开启。','A new peer has joined the file pool. Load balancing is now active.'],
    'pool-file-in':['新文件已存入共享缓存池，全网设备可立即下载。','A new file is available in the shared pool for immediate download.'],
    'pool-wiped':['所有成员均已离开，局域网文件缓存池已自动清空。','All members have left. The shared cache pool has been cleared.']
  });
  const allBilingual = Object.freeze({...bilingual, ...poolBilingual});
  const packs = {'airport':'国际机场','hsr':'高铁站 / 新干线','minimal':'深夜极简'};
  const packNotes = Object.freeze({
    airport:'真实颤音琴录音 · 2.45s 国际航站楼大穹顶声场',
    hsr:'钢片琴 × 管钟复合建模 · 1.95s 高铁候车大厅声场',
    minimal:'真实马林巴纱槌录音 · 0.72s 温暖木质室内声场'
  });
  const demoSequence = Object.freeze([
    {id:'scan-start', title:'情景演示 · 开始扫描', text:'192.168.10.0/24'},
    {id:'scan-done', title:'情景演示 · 发现响应设备', text:'已收到 12 台设备响应'},
    {id:'game-found', title:'情景演示 · 发现联机房间', text:'Minecraft · 局域网大厅就绪'}
  ]);
  const micro = new Set(['copy-qr','ui-tap','ui-toggle']);
  const alerts = new Set(['disconnect','stranger-alert','radar-spike','action-error']);
  const key = 'switchlan-pa-v1';
  const voiceMigrationKey = 'switchlan-pa-voice-v2';
  const config = {pack:'airport', voice:true, quality:'hifi', volume:.64, muted:false, main:true, alerts:true, micro:true};
  function loadConfig(migrate=false) {
    try {
      const saved=JSON.parse(root.localStorage.getItem(key)||'{}');
      if (Object.hasOwn(packs,saved.pack)) config.pack=saved.pack;
      if (['hifi','pa'].includes(saved.quality)) config.quality=saved.quality;
      if (Number.isFinite(saved.volume)) config.volume=Math.min(1,Math.max(0,saved.volume));
      for (const id of ['voice','muted','main','alerts','micro']) if (typeof saved[id]==='boolean') config[id]=saved[id];
      if (migrate && !root.localStorage.getItem(voiceMigrationKey)) {
        root.localStorage.setItem(voiceMigrationKey, '1');
        if (config.voice===false) {
          config.voice=true;
          root.localStorage.setItem(key, JSON.stringify(config));
        }
      }
    } catch (_) {}
  }
  loadConfig(true);

  let ctx, master, compressor, pre, band, presence, post, paDrive, analyzer, roomDry, bus, bins;
  let slapGain, slapDelayL, slapDelayR;
  let busy=false, microPlaying=null, unlocked=false, announcing=null, timer, startup=null, voiceUtterance=null;
  let activePlaybacks=new Set(), playingSlotId=null, demoToken=0, previewGeneration=0;
  let speakingLang='', speakingCaption='', captionTimer=0;
  let voiceManifestPromise, noiseBuffer=null, visualFrame=0, activity=0, controlHandler, currentMenu=false, hoverTimer=0;
  let lastPointerPan=0, warmTimer=0;
  const meterLevels=[0,0,0,0,0];
  const queue=[], seen=new Map(), cueSeen=new Map(), buffers=new Map(), loadStates=new Map(), convolvers=new Map(), roomCache=new Map(), assetRequests=[];
  let activeRequests=0;
  let view={count:null, rtt:null, scan:null, pool:null, mini:false, hud:false, desktop:false};

  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const motionAllowed=()=>document.body.dataset.glass!=='off'&&!root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function makePaCurve(amount) {
    const samples=512, curve=new Float32Array(samples);
    for (let i=0;i<samples;i++) {
      const x=(i*2)/(samples-1)-1;
      curve[i]=amount<=0?x:Math.tanh(x*(1+amount))/Math.tanh(1+amount);
    }
    return curve;
  }
  const curveClean=makePaCurve(0);
  const curvePa=makePaCurve(.44);

  function quietHours(date=new Date()) {
    const minute=date.getHours()*60+date.getMinutes();
    return minute>=23*60+30||minute<8*60;
  }
  let lastQuiet=quietHours();
  function outputLevel() {
    return config.muted?0:config.volume*(quietHours() ? .30 : 1);
  }
  function setOutput() {
    if (!ctx) return;
    const t=ctx.currentTime;
    const isPa=config.quality==='pa';
    const isNight=quietHours();
    master.gain.setTargetAtTime(outputLevel(),t,.019);
    pre.frequency.setTargetAtTime(isPa?300:19,t,.045);
    band.frequency.setTargetAtTime(isPa?1900:3300,t,.045);
    band.Q.setTargetAtTime(isPa?1.1:.82,t,.045);
    band.gain.setTargetAtTime(isPa?4.4:0,t,.045);
    if (presence) {
      presence.frequency.setTargetAtTime(isPa?3350:5000,t,.045);
      presence.gain.setTargetAtTime(isPa?1.9:0,t,.045);
    }
    // Gentle nocturnal air-absorption roll-off in Hi-Fi mode so late-night feedback feels warm and never harsh.
    const hifiCeiling=isNight?Math.min(7200,ctx.sampleRate/2-20):ctx.sampleRate/2-20;
    post.frequency.setTargetAtTime(isPa?(isNight?4300:5050):hifiCeiling,t,.045);
    if (paDrive) paDrive.curve=isPa?curvePa:curveClean;
    if (roomDry) roomDry.gain.setTargetAtTime(isPa?.64:.82,t,.05);
    if (slapGain&&slapDelayL&&slapDelayR) {
      const slapLevel=isPa?(config.pack==='airport'?.20:config.pack==='hsr'?.16:.05):0;
      slapGain.gain.setTargetAtTime(slapLevel,t,.05);
      slapDelayL.delayTime.setTargetAtTime(config.pack==='airport'?.078:config.pack==='hsr'?.056:.028,t,.06);
      slapDelayR.delayTime.setTargetAtTime(config.pack==='airport'?.134:config.pack==='hsr'?.098:.046,t,.06);
    }
  }

  setInterval(()=>{
    const night=quietHours();
    if(night!==lastQuiet){lastQuiet=night;setOutput();syncSettings();}
  },15000);

  function unbindUnlock() {
    for (const event of ['pointerdown','keydown','click']) document.removeEventListener(event,unlock,true);
  }

  function unlock() {
    if (!ctx) {
      const Context = root.AudioContext||root.webkitAudioContext;
      if (!Context) return;
      try {
        ctx=new Context({latencyHint:'interactive'});
        bus=ctx.createGain();
        master=ctx.createGain();
        pre=ctx.createBiquadFilter(); pre.type='highpass';pre.Q.value=.62;
        band=ctx.createBiquadFilter(); band.type='peaking';band.Q.value=.82;
        presence=ctx.createBiquadFilter(); presence.type='peaking';presence.Q.value=1.2;presence.gain.value=0;
        post=ctx.createBiquadFilter(); post.type='lowpass';post.Q.value=.58;
        paDrive=typeof ctx.createWaveShaper==='function'?ctx.createWaveShaper():null;
        if (paDrive) { paDrive.curve=curveClean; paDrive.oversample='2x'; }
        compressor=ctx.createDynamicsCompressor();
        compressor.threshold.value=-10;compressor.knee.value=10;compressor.ratio.value=5.2;
        compressor.attack.value=.004;compressor.release.value=.135;
        analyzer=ctx.createAnalyser();analyzer.fftSize=256;analyzer.smoothingTimeConstant=.66;
        bins=new Uint8Array(analyzer.frequencyBinCount);
        roomDry=ctx.createGain();roomDry.gain.value=.82;roomDry.connect(bus);
        // Architectural multi-tap concourse early reflections (active in PA horn mode for distance realism)
        if (typeof ctx.createDelay==='function') {
          slapGain=ctx.createGain(); slapGain.gain.value=0;
          slapDelayL=ctx.createDelay(.25); slapDelayL.delayTime.value=.078;
          slapDelayR=ctx.createDelay(.25); slapDelayR.delayTime.value=.134;
          const slapFilter=ctx.createBiquadFilter(); slapFilter.type='lowpass'; slapFilter.frequency.value=3400;
          const fbL=ctx.createGain(); fbL.gain.value=.14;
          const fbR=ctx.createGain(); fbR.gain.value=.12;
          bus.connect(slapFilter);
          slapFilter.connect(slapDelayL); slapFilter.connect(slapDelayR);
          slapDelayL.connect(fbL).connect(slapDelayR);
          slapDelayR.connect(fbR).connect(slapDelayL);
          if (typeof ctx.createStereoPanner==='function') {
            const pL=ctx.createStereoPanner(); pL.pan.value=-.56;
            const pR=ctx.createStereoPanner(); pR.pan.value=.56;
            slapDelayL.connect(pL).connect(slapGain);
            slapDelayR.connect(pR).connect(slapGain);
          } else {
            slapDelayL.connect(slapGain);
            slapDelayR.connect(slapGain);
          }
          slapGain.connect(pre);
        }
        const chain=bus.connect(pre).connect(band).connect(presence).connect(post);
        (paDrive?chain.connect(paDrive):chain).connect(master).connect(compressor).connect(analyzer).connect(ctx.destination);
        master.gain.value=outputLevel();
        setOutput();
      } catch (_) { ctx=null;return; }
    }
    if (ctx.state==='running'&&unlocked) { unbindUnlock(); return; }
    ctx.resume().then(()=>{
      unlocked=true;
      unbindUnlock();
      if (startup&&Date.now()-startup.at<45000&&enabled('startup')) {
        enqueue(startup);
      }
      startup=null;
      scheduleWarmup();
      syncSettings();
    }).catch(()=>{});
  }
  for (const event of ['pointerdown','keydown','click']) document.addEventListener(event,unlock,true);
  // Track pointer horizontal ratio passively so micro tactile cues subtly follow cursor space.
  document.addEventListener('pointerdown',e=>{
    const w=root.innerWidth||0;
    if (w>0&&Number.isFinite(e.clientX)) {
      lastPointerPan=Math.max(-.22,Math.min(.22,((e.clientX/w)-.5)*.44));
    }
  },{capture:true,passive:true});

  function scheduleWarmup() {
    clearTimeout(warmTimer);
    warmTimer=setTimeout(()=>{
      if (!ctx||!unlocked) return;
      const pack=config.pack;
      for (const id of ['ui-tap','ui-toggle','copy-qr','scan-start']) asset('assets/audio/'+pack+'/'+id+'.wav');
      getRoom(pack).catch(()=>{});
    },650);
  }

  function asset(path) {
    if (buffers.has(path)) return buffers.get(path);
    if (!ctx) return Promise.resolve(null);
    loadStates.set(path,'载入中');
    const request=new Promise(resolve=>assetRequests.push({path,resolve}));
    buffers.set(path,request);
    pumpAssets();
    return request;
  }
  function pumpAssets() {
    while(activeRequests<4&&assetRequests.length){
      const {path,resolve}=assetRequests.shift();
      activeRequests++;
      fetch(path).then(response=>{
        if(!response.ok) throw new Error('Audio asset missing');
        return response.arrayBuffer();
      }).then(data=>ctx.decodeAudioData(data)).then(value=>{
        loadStates.set(path,'已就绪');resolve(value);
      }).catch(()=>{
        loadStates.set(path,'不可用');resolve(null);
      }).finally(()=>{
        activeRequests--;syncSettings();pumpAssets();
      });
    }
  }
  function voicesManifest() {
    if (!voiceManifestPromise) voiceManifestPromise=fetch('assets/audio/voices/index.json').then(r=>r.ok?r.json():{}).then(data=>({
      files:new Set(Array.isArray(data.files)?data.files.filter(name=>Object.hasOwn(bilingual,name)):[]),
      poolFiles:new Set(Array.isArray(data.poolFiles)?data.poolFiles.filter(name=>Object.hasOwn(poolBilingual,name)):[]),
      timings:data&&typeof data.timings==='object'&&data.timings?data.timings:{},
      voices:Array.isArray(data.voices)?data.voices:[]
    })).catch(()=>({files:new Set(),poolFiles:new Set(),timings:{},voices:[]}));
    return voiceManifestPromise;
  }
  async function getRoom(pack) {
    if (!convolvers.has(pack)) convolvers.set(pack,asset('assets/audio/'+pack+'/room-ir.wav').then(ir=>{
      if (!ir) return null;
      const convolution=ctx.createConvolver();
      const wet=ctx.createGain();
      convolution.normalize=false;
      convolution.buffer=ir;
      wet.gain.value=pack==='minimal'?.15:pack==='hsr'?.34:.42;
      convolution.connect(wet).connect(bus);
      roomCache.set(pack,convolution);
      return convolution;
    }));
    return convolvers.get(pack);
  }
  function getPaNoiseBuffer() {
    if (noiseBuffer||!ctx||typeof ctx.createBuffer!=='function') return noiseBuffer;
    const len=Math.floor(ctx.sampleRate*2.0);
    const buf=ctx.createBuffer(1,len,ctx.sampleRate);
    const data=buf.getChannelData(0);
    let b0=0,b1=0,b2=0;
    for (let i=0;i<len;i++) {
      const white=Math.random()*2-1;
      b0=.99765*b0+white*.0990460;
      b1=.96300*b1+white*.2965164;
      b2=.57000*b2+white*1.0526913;
      data[i]=(b0+b1+b2+white*.1848)*.045;
    }
    noiseBuffer=buf;
    return noiseBuffer;
  }
  function startPaMicOpen() {
    if (config.quality!=='pa'||!ctx||ctx.state!=='running') return null;
    const buf=getPaNoiseBuffer();
    if (!buf) return null;
    try {
      const src=ctx.createBufferSource();
      src.buffer=buf;src.loop=true;
      const filt=ctx.createBiquadFilter();
      filt.type='bandpass';filt.frequency.value=1450;filt.Q.value=.75;
      const g=ctx.createGain();
      const now=ctx.currentTime;
      g.gain.setValueAtTime(0.0001,now);
      g.gain.linearRampToValueAtTime(.009,now+.075);
      src.connect(filt).connect(g).connect(bus);
      src.start(now);
      // Subtle authentic PA amplifier relay thump on mic open (24 ms soft low-mid breath)
      try {
        const thump=ctx.createOscillator();
        const tg=ctx.createGain();
        thump.type='sine';
        thump.frequency.setValueAtTime(118,now);
        thump.frequency.exponentialRampToValueAtTime(52,now+.026);
        tg.gain.setValueAtTime(0.0001,now);
        tg.gain.linearRampToValueAtTime(.034,now+.004);
        tg.gain.exponentialRampToValueAtTime(0.0001,now+.032);
        thump.connect(tg).connect(bus);
        thump.start(now); thump.stop(now+.04);
      } catch (_) {}
      const handle={
        stop(){
          try {
            const t=ctx.currentTime;
            g.gain.cancelScheduledValues(t);
            g.gain.setValueAtTime(Math.max(0.0001,g.gain.value),t);
            g.gain.linearRampToValueAtTime(0.0001,t+.14);
            src.stop(t+.16);
            // Subtle PA mic-close relay release breath matching the open transient.
            const rel=ctx.createOscillator();
            const rg=ctx.createGain();
            rel.type='sine';
            rel.frequency.setValueAtTime(86,t+.02);
            rel.frequency.exponentialRampToValueAtTime(46,t+.044);
            rg.gain.setValueAtTime(0.0001,t+.02);
            rg.gain.linearRampToValueAtTime(.021,t+.024);
            rg.gain.exponentialRampToValueAtTime(0.0001,t+.048);
            rel.connect(rg).connect(bus);
            rel.start(t+.02); rel.stop(t+.055);
            rel.onended=()=>{ try { rel.disconnect(); rg.disconnect(); } catch (_) {} };
          } catch (_) {}
        }
      };
      return handle;
    } catch (_) { return null; }
  }

  function enabled(id) {
    return outputLevel()>0&&(micro.has(id)?config.micro:alerts.has(id)?config.alerts:config.main);
  }

  function fadeOutHandle(handle, fadeSec=.020) {
    if (!handle||!ctx) return;
    try {
      const now=ctx.currentTime;
      handle.level.gain.cancelScheduledValues(now);
      handle.level.gain.setValueAtTime(Math.max(0.0001,handle.level.gain.value),now);
      handle.level.gain.linearRampToValueAtTime(0,now+fadeSec);
      handle.source.stop(now+fadeSec+.005);
    } catch (_) {
      try { handle.source.stop(); } catch (__) {}
    }
  }

  function clearCaptionState() {
    clearTimeout(captionTimer);
    captionTimer=0;
    if (speakingLang||speakingCaption) {
      speakingLang='';
      speakingCaption='';
      paint();
    }
  }

  function interruptActivePreview() {
    previewGeneration++;
    clearCaptionState();
    for (const h of Array.from(activePlaybacks)) fadeOutHandle(h,.022);
    activePlaybacks.clear();
    if (voiceUtterance) {
      try { root.speechSynthesis?.cancel(); } catch (_) {}
      voiceUtterance=null;
    }
  }

  function setPlayingSlot(id) {
    if (playingSlotId===id) return;
    playingSlotId=id;
    const studio=document.querySelector('.pa-studio');
    if (!studio) return;
    for (const btn of studio.querySelectorAll('[data-pa-preview]')) {
      const active=id!==null&&btn.dataset.paPreview===id;
      btn.dataset.playing=active?'true':'false';
      const slot=btn.closest('.pa-slot');
      if (slot) slot.dataset.playing=slot.querySelector('[data-pa-preview][data-playing="true"]')?'true':'false';
    }
  }

  function duckHandle(handle, ratio=.54, fadeSec=.18) {
    if (!handle||!ctx) return;
    try {
      const now=ctx.currentTime;
      const cur=Math.max(0.0001,handle.level.gain.value);
      handle.level.gain.cancelScheduledValues(now);
      handle.level.gain.setValueAtTime(cur,now);
      handle.level.gain.linearRampToValueAtTime(Math.min(cur,cur*ratio),now+fadeSec);
    } catch (_) {}
  }

  function playback(buffer,{gain=1, pan=0, rate=1, room=null, roomSend=1, tiny=false, onHandle=null}={}) {
    if(!buffer||!ctx||ctx.state!=='running') return Promise.resolve();
    const source=ctx.createBufferSource();source.buffer=buffer;
    if (Number.isFinite(rate)&&rate>0&&rate!==1) source.playbackRate.value=rate;
    const level=ctx.createGain();level.gain.value=gain;
    let panner, sendGain;
    if (typeof ctx.createStereoPanner==='function'&&pan) {
      panner=ctx.createStereoPanner();panner.pan.value=Math.max(-.38,Math.min(.38,pan));
      source.connect(panner).connect(level);
    } else source.connect(level);
    level.connect(room&&roomSend>=.99?roomDry:bus);
    if(room) {
      if (roomSend<1) {
        sendGain=ctx.createGain();
        sendGain.gain.value=roomSend;
        level.connect(sendGain).connect(room);
      } else {
        level.connect(room);
      }
    }
    const handle={source, level};
    if (typeof onHandle==='function') onHandle(handle);
    if(tiny) microPlaying=handle;
    else { activePlaybacks.add(handle); activity++; animateMeters(); }
    return new Promise(resolve=>{
      source.onended=()=>{
        if(tiny&&microPlaying===handle) microPlaying=null;
        if(!tiny) {
          activePlaybacks.delete(handle);
          activity=Math.max(0,activity-1);
        }
        try { source.disconnect(); panner?.disconnect(); sendGain?.disconnect(); level.disconnect(); } catch (_) {}
        resolve();
      };
      source.start();
    });
  }

  function systemVoices(){
    const voices=root.speechSynthesis?.getVoices()||[];
    const quality=voice=>voice.localService===true&&/(\bnatural\b|neural)/i.test(voice.name);
    const local=voices.filter(quality);
    const zh=local.find(v=>/^zh(?:-|$)/i.test(v.lang)), en=local.find(v=>/^en(?:-|$)/i.test(v.lang));
    return zh&&en?[zh,en]:null;
  }
  function speak(text,voice){
    if (!root.SpeechSynthesisUtterance||outputLevel()===0) return Promise.resolve();
    return new Promise(resolve=>{
      const item=new SpeechSynthesisUtterance(text);
      item.voice=voice;item.lang=voice.lang;item.rate=.93;item.volume=Math.min(1,outputLevel()*.86);
      voiceUtterance=item;
      let alarm;
      const finish=()=>{
        clearTimeout(alarm);
        if(voiceUtterance===item)voiceUtterance=null;
        resolve();
      };
      item.onend=finish;item.onerror=finish;
      alarm=setTimeout(()=>{if(voiceUtterance===item)root.speechSynthesis.cancel();finish();},9000);
      root.speechSynthesis.speak(item);
    });
  }

  async function planVoice(item,pack) {
    const vid=item.voiceId||item.id;
    if(!config.voice||item.voice===false||!Object.hasOwn(allBilingual,vid))return null;
    const manifest=await voicesManifest();
    const available=manifest.files.has(vid)||manifest.poolFiles.has(vid);
    const voice=available?await asset('assets/audio/voices/'+vid+'.wav'):null;
    if(voice)return {vid, voice, room:await getRoom(pack), timing:manifest.timings[vid]||null};
    const natural=systemVoices();
    return natural?{vid, natural}:null;
  }

  function enqueue(item) {
    if (item.preview) {
      for (let i=queue.length-1;i>=0;i--) if (queue[i].preview) queue.splice(i,1);
      if (busy&&announcing?.preview) interruptActivePreview();
      queue.unshift(item);
      paint();
      drain();
      return;
    }
    if (queue.length>=7) {
      const remove=queue.findIndex(entry=>!alerts.has(entry.id));
      queue.splice(Math.max(0,remove),1);
    }
    const priority=alerts.has(item.id)?queue.findIndex(entry=>!alerts.has(entry.id)):-1;
    if (priority>=0) queue.splice(priority,0,item);
    else queue.push(item);
    paint();
    drain();
  }
  async function drain() {
    if(busy) return;
    busy=true;
    try {
      while(queue.length) {
        const item=queue.shift();
        if(!unlocked||!enabled(item.id)||Date.now()-item.at>45000) { paint(); continue; }
        const gen=previewGeneration;
        const pack=config.pack, path='assets/audio/'+pack+'/'+item.id+'.wav';
        setOutput();
        const speechPromise=planVoice(item,pack).catch(()=>null);
        const paRoomPromise=config.quality==='pa'?getRoom(pack).catch(()=>null):Promise.resolve(null);
        const [bell, paRoom]=await Promise.all([asset(path), paRoomPromise]);
        if (!enabled(item.id)||(item.preview&&gen!==previewGeneration)) continue;
        if(microPlaying) { fadeOutHandle(microPlaying,.014); microPlaying=null; }
        clearCaptionState();
        showAnnouncement(item);
        triggerRipple();
        if (item.preview) setPlayingSlot(item.id);
        const paMic=startPaMicOpen();
        const bellRoom=config.quality==='pa'?paRoom:null;
        const bellSend=pack==='minimal'?.18:pack==='hsr'?.32:.38;
        let bellHandle=null;
        const bellDone=bell?playback(bell,{pan:item.pan||0, room:bellRoom, roomSend:bellSend, onHandle:h=>{bellHandle=h;}}):Promise.resolve();

        const voiceKey=item.voiceId||item.id;
        const wantsVoice=config.voice&&item.voice!==false&&Object.hasOwn(allBilingual,voiceKey)&&enabled(item.id);
        const plan=wantsVoice?await speechPromise:null;
        if (plan&&config.voice&&enabled(item.id)&&(!item.preview||gen===previewGeneration)) {
          // Real terminal acoustics: enter speech gracefully while the chime tail blooms in the hall.
          const bellDur=bell?.duration||1.4;
          const overlapLead=Math.min(Math.max(bellDur*.64, 1.05), 1.72);
          await Promise.race([bellDone, delay(Math.round(overlapLead*1000))]);
          if (config.voice&&enabled(item.id)&&(!item.preview||gen===previewGeneration)) {
            // Smooth sidechain ducking on the lingering chime tail so bilingual speech sits crystal clear.
            if (bellHandle) duckHandle(bellHandle, .52, .18);
            const lines=allBilingual[plan.vid]||allBilingual[voiceKey];
            if (plan.voice) {
              speakingLang='zh';
              speakingCaption=lines[0];
              paint();
              const enAtMs=Math.round(((plan.timing?.enStart)||((plan.voice.duration||4)*.52))*1000);
              captionTimer=setTimeout(()=>{
                if (!item.preview||gen===previewGeneration) {
                  speakingLang='en';
                  speakingCaption=lines[1];
                  paint();
                }
              }, enAtMs);
              const voiceRoomSend=config.quality==='pa'?1:(pack==='minimal'?.55:.78);
              await playback(plan.voice,{gain:.94, room:plan.room, roomSend:voiceRoomSend});
              clearCaptionState();
              if (plan.room&&(!item.preview||gen===previewGeneration)) {
                await delay(Math.min(720, Math.ceil((plan.room.buffer?.duration||.6)*320)));
              }
            } else {
              speakingLang='zh';speakingCaption=lines[0];paint();
              await speak(lines[0],plan.natural[0]);
              if(config.voice&&enabled(item.id)&&(!item.preview||gen===previewGeneration)) {
                speakingLang='en';speakingCaption=lines[1];paint();
                await speak(lines[1],plan.natural[1]);
              }
              clearCaptionState();
            }
          }
          await bellDone;
        } else {
          await bellDone;
        }
        paMic?.stop();
        if (playingSlotId===item.id) setPlayingSlot(null);
        holdAnnouncement();
      }
    } catch (_) { clearCaptionState(); setPlayingSlot(null); holdAnnouncement(); }
    finally { busy=false; if (playingSlotId&&!activePlaybacks.size) setPlayingSlot(null); paint(); if(queue.length)drain(); }
  }
  function emit(id,detail={},preview=false) {
    if(!Object.hasOwn(labels,id))return;
    const now=Date.now();
    const tiny=micro.has(id);
    if(!preview&&now-(seen.get(id)||0)<(tiny?110:2000))return;
    if(!preview)seen.set(id,now);
    const item={id,at:now,title:String(detail.title||labels[id]).slice(0,80),text:String(detail.text||'').slice(0,120),pan:detail.pan,action:detail.action,ip:detail.ip,voice:detail.voice,voiceId:detail.voiceId,preview};
    if(tiny){
      if(!preview&&document.hidden)return;
      if(!unlocked||!enabled(id)||(busy&&!preview)) {
        if (preview) showAnnouncement({...item, text:config.muted?'当前已静音':config.volume===0?'总音量为 0%':!config.micro?'微交互已关闭':item.text}, true);
        return;
      }
      if(microPlaying) { fadeOutHandle(microPlaying,.012); microPlaying=null; }
      const pack=config.pack;
      asset('assets/audio/'+pack+'/'+id+'.wav').then(buffer=>{
        if(enabled(id)&&(!busy||preview)){
          setOutput();
          if (preview) { setPlayingSlot(id); showAnnouncement(item,true); triggerRipple(); }
          const pan=typeof item.pan==='number'?item.pan:(preview?0:lastPointerPan);
          const rate=preview?1:(1+(Math.random()*2-1)*.014);
          playback(buffer,{gain:1+(Math.random()*2-1)*.018,pan,rate,tiny:true}).then(()=>{
            if (preview&&playingSlotId===id) setPlayingSlot(null);
          });
        }
      });
      return;
    }
    if(!unlocked||!enabled(id)){
      const reason=preview?(config.muted?'当前已静音 · 可在试听台取消静音':config.volume===0?'总音量为 0%':
        (alerts.has(id)&&!config.alerts)?'告警提示已关闭':(!alerts.has(id)&&!config.main)?'主广播已关闭':item.text):item.text;
      showAnnouncement({...item,text:reason},true);
      if(id==='startup'&&!unlocked)startup=item;
      return;
    }
    enqueue(item);
  }

  // Pack-coherent harmonic tuning for real-time procedural acoustic cues
  // (Airport: F major vibraphone shimmer, HSR: G major celesta/bell, Minimal: D minor pentatonic warm marimba)
  const packVoiceProfile={
    airport:{base:349.23, overtones:[[2.002,.18,.52],[3.98,.07,.28]], roomSend:.24, attack:.007, decayScale:1.08},
    hsr:    {base:392.00, overtones:[[2.001,.26,.60],[2.756,.11,.36]], roomSend:.22, attack:.004, decayScale:.96},
    minimal:{base:293.66, overtones:[[3.84,.10,.26]],                 roomSend:.10, attack:.009, decayScale:.74}
  };
  const semi=n=>Math.pow(2,n/12);

  function playSynthNote({freq, freqEnd=null, offset=0, dur=.22, gain=.14, pan=0, roomSend=null, attack=null, bright=1, wave='sine', meter=false}) {
    if (!ctx||ctx.state!=='running') return;
    const prof=packVoiceProfile[config.pack]||packVoiceProfile.airport;
    const t=ctx.currentTime+Math.max(0,offset);
    const atk=attack??prof.attack;
    const d=Math.max(.045,dur*prof.decayScale);
    const osc=ctx.createOscillator();
    const env=ctx.createGain();
    osc.type=wave;
    osc.frequency.setValueAtTime(Math.max(60,freq),t);
    if (freqEnd&&freqEnd!==freq) osc.frequency.exponentialRampToValueAtTime(Math.max(60,freqEnd),t+d*.78);
    env.gain.setValueAtTime(0.0001,t);
    env.gain.linearRampToValueAtTime(gain,t+atk);
    env.gain.exponentialRampToValueAtTime(0.0001,t+d);
    osc.connect(env);

    const extraNodes=[];
    for (const [ratio, amp, decScale] of prof.overtones) {
      const f2=freq*ratio;
      if (f2>ctx.sampleRate*.42) continue;
      const ov=ctx.createOscillator();
      const og=ctx.createGain();
      ov.type='sine';
      ov.frequency.setValueAtTime(f2,t);
      if (freqEnd&&freqEnd!==freq) ov.frequency.exponentialRampToValueAtTime(Math.max(80,freqEnd*ratio),t+d*.78);
      og.gain.setValueAtTime(Math.max(0.0001,amp*bright),t);
      og.gain.exponentialRampToValueAtTime(0.0001,t+Math.max(.03,d*decScale));
      ov.connect(og).connect(env);
      ov.start(t); ov.stop(t+d+.025);
      extraNodes.push(ov,og);
    }

    let out=env;
    let panner=null, rSend=null;
    if (typeof ctx.createStereoPanner==='function'&&pan) {
      panner=ctx.createStereoPanner();
      panner.pan.value=Math.max(-.42,Math.min(.42,pan));
      env.connect(panner);
      out=panner;
    }
    out.connect(bus);
    const sendAmt=roomSend===null?prof.roomSend:roomSend;
    const room=sendAmt>0?roomCache.get(config.pack):null;
    if (room) {
      rSend=ctx.createGain();
      rSend.gain.value=sendAmt;
      out.connect(rSend).connect(room);
    }
    if (meter) { activity++; animateMeters(); }
    osc.start(t);
    osc.stop(t+d+.025);
    osc.onended=()=>{
      if (meter) activity=Math.max(0,activity-1);
      try {
        osc.disconnect(); env.disconnect();
        panner?.disconnect(); rSend?.disconnect();
        for (const n of extraNodes) n.disconnect();
      } catch (_) {}
    };
  }

  let lastScanTickAt=0, lastScanFoundAt=0, scanPingIndex=0;
  function pingScan(foundDelta=0, ratio=0) {
    if (document.hidden||!unlocked||!ctx||ctx.state!=='running'||outputLevel()<=0||!config.main) return;
    const now=Date.now();
    const isHit=foundDelta>0;
    if (isHit) {
      if (now-lastScanFoundAt<340) return;
      lastScanFoundAt=now;
      lastScanTickAt=now;
    } else {
      if (now-lastScanTickAt<1450) return;
      lastScanTickAt=now;
    }
    try {
      setOutput();
      const prof=packVoiceProfile[config.pack]||packVoiceProfile.airport;
      const baseHz=prof.base*2;
      const steps=[0, 2, 4, 7, 9];
      const f1=isHit?baseHz*semi(steps[scanPingIndex++%steps.length]):baseHz*(.75+.16*Math.min(1,Math.max(0,ratio)));
      const pan=isHit?((scanPingIndex%2===0?-1:1)*.26):((ratio-.5)*.4);
      playSynthNote({
        freq:f1, dur:isHit?.34:.17, gain:isHit?.21:.095, pan,
        roomSend:isHit?prof.roomSend:.06, bright:isHit?1.1:.65
      });
    } catch (_) {}
  }

  const cueMinGap={
    'palette-tick':48, 'diag-step':90, 'trace-hop':85, 'transfer-tick':240,
    'select-on':60, 'select-off':60, 'preset-snap':75, 'drop-hover':260
  };
  const cueMainKinds=new Set(['diag-step','trace-hop','transfer-tick','radar-recover','radar-stop','hud-leave','export-done','portal-open','lock-rotate']);

  function cue(kind, opts={}) {
    if (!unlocked||!ctx||ctx.state!=='running'||outputLevel()<=0) return;
    const isMain=cueMainKinds.has(kind);
    if (isMain?!config.main:!config.micro) return;
    if (document.hidden&&kind!=='radar-recover') return;
    if (busy&&!isMain&&kind!=='palette-tick') return;
    const now=Date.now();
    const gap=cueMinGap[kind]??120;
    if (now-(cueSeen.get(kind)||0)<gap) return;
    cueSeen.set(kind,now);

    try {
      setOutput();
      const prof=packVoiceProfile[config.pack]||packVoiceProfile.airport;
      const rootHz=prof.base;
      const pan=typeof opts.pan==='number'?opts.pan:lastPointerPan;

      if (kind==='palette-open') {
        playSynthNote({freq:rootHz*semi(7), dur:.16, gain:.085, pan:0, roomSend:.14});
        playSynthNote({freq:rootHz*semi(12), offset:.042, dur:.22, gain:.10, pan:0, roomSend:.18});
      } else if (kind==='palette-close') {
        playSynthNote({freq:rootHz*semi(9), dur:.11, gain:.065, pan:0, roomSend:.08});
        playSynthNote({freq:rootHz*semi(4), offset:.032, dur:.15, gain:.07, pan:0, roomSend:.08});
      } else if (kind==='palette-tick') {
        const idx=Math.max(0,Number(opts.index)||0);
        const step=[0,2,4,7,9,12][idx%6];
        playSynthNote({freq:rootHz*2*semi(step*.35), dur:.055, gain:.052, pan:0, roomSend:0, attack:.002, bright:.6});
      } else if (kind==='palette-exec') {
        playSynthNote({freq:rootHz*semi(12), dur:.14, gain:.095, pan:0, roomSend:.14});
        playSynthNote({freq:rootHz*semi(16), offset:.038, dur:.20, gain:.11, pan:0, roomSend:.20});
      } else if (kind==='diag-step') {
        const idx=Math.max(0,Math.min(4,Number(opts.index)||0));
        const status=opts.status||'ok';
        const penta=[0,2,4,7,9][idx];
        const stepPan=(idx-2)*.14;
        if (status==='fail') {
          playSynthNote({freq:rootHz*semi(3), dur:.24, gain:.13, pan:stepPan, roomSend:.16, bright:.7, meter:true});
          playSynthNote({freq:rootHz*semi(-2), offset:.085, dur:.30, gain:.14, pan:stepPan, roomSend:.18, bright:.55});
        } else if (status==='warn') {
          playSynthNote({freq:rootHz*semi(penta+7), dur:.19, gain:.11, pan:stepPan, roomSend:.16, meter:true});
          playSynthNote({freq:rootHz*semi(penta+5), offset:.07, dur:.22, gain:.095, pan:stepPan, roomSend:.16});
        } else {
          playSynthNote({freq:rootHz*semi(penta+12), dur:.25, gain:.115, pan:stepPan, roomSend:.22, bright:1.05, meter:true});
        }
      } else if (kind==='trace-hop') {
        const hop=Math.max(1,Number(opts.hop)||1);
        const ms=opts.ms;
        const hopPan=Math.max(-.32,Math.min(.32,((hop-1)/10-.45)*.65));
        if (ms===null||ms===undefined||!Number.isFinite(Number(ms))) {
          playSynthNote({freq:rootHz*semi(2), freqEnd:rootHz*semi(0), dur:.14, gain:.062, pan:hopPan, roomSend:.12, bright:.35});
        } else {
          const n=Math.max(1,Number(ms));
          // Faster hops chime brighter and higher; slower distant hops sound deeper and warmer.
          const offsetSemis=n<=15?16:n<=40?14:n<=85?12:n<=160?9:7;
          const bright=n<=25?1.15:n<=80?.9:.58;
          playSynthNote({freq:rootHz*semi(offsetSemis), dur:.17, gain:.095, pan:hopPan, roomSend:.15, bright});
        }
      } else if (kind==='transfer-tick') {
        const pct=Math.max(0,Math.min(100,Number(opts.percent)||0));
        const semiStep=pct>=75?14:pct>=50?12:9;
        playSynthNote({freq:rootHz*semi(semiStep), dur:.20, gain:.085, pan:(pct/100-.5)*.28, roomSend:.18});
      } else if (kind==='drop-hover') {
        // Liquid magnetic suction glide matching Jelly UI pool drop zone glow.
        playSynthNote({freq:rootHz*semi(4), freqEnd:rootHz*semi(9), dur:.19, gain:.095, pan, roomSend:.16, attack:.012, bright:.7});
      } else if (kind==='drop-splash') {
        // Water droplet chord synchronized with the 540ms liquid ripple.
        playSynthNote({freq:rootHz*semi(7), freqEnd:rootHz*semi(12), dur:.20, gain:.115, pan, roomSend:.22, attack:.006});
        playSynthNote({freq:rootHz*semi(16), offset:.055, dur:.32, gain:.11, pan:pan*.5, roomSend:.28, bright:1.1, meter:true});
      } else if (kind==='lock-rotate') {
        // Crisp 128-bit token re-key / room cipher ratchet click + lock chime.
        playSynthNote({freq:rootHz*semi(14), dur:.07, gain:.095, pan:0, roomSend:.06, attack:.002});
        playSynthNote({freq:rootHz*semi(19), offset:.055, dur:.18, gain:.115, pan:0, roomSend:.18, attack:.003});
      } else if (kind==='trust-on') {
        playSynthNote({freq:rootHz*semi(7), dur:.15, gain:.095, pan, roomSend:.15});
        playSynthNote({freq:rootHz*semi(12), offset:.055, dur:.24, gain:.11, pan, roomSend:.22});
      } else if (kind==='trust-off') {
        playSynthNote({freq:rootHz*semi(9), dur:.14, gain:.085, pan, roomSend:.10});
        playSynthNote({freq:rootHz*semi(4), offset:.05, dur:.19, gain:.085, pan, roomSend:.10});
      } else if (kind==='portal-open') {
        // Launching SSH terminal / RDP / Web service portal.
        playSynthNote({freq:rootHz*semi(9), dur:.13, gain:.095, pan, roomSend:.14});
        playSynthNote({freq:rootHz*semi(16), offset:.046, dur:.24, gain:.115, pan, roomSend:.24, meter:true});
      } else if (kind==='radar-recover') {
        // Reassuring warm ascending interval when a timed-out target responds again.
        playSynthNote({freq:rootHz*semi(7), dur:.22, gain:.125, pan:0, roomSend:.22, meter:true});
        playSynthNote({freq:rootHz*semi(14), offset:.09, dur:.34, gain:.135, pan:0, roomSend:.28});
      } else if (kind==='radar-stop') {
        playSynthNote({freq:rootHz*semi(12), dur:.16, gain:.095, pan:0, roomSend:.16});
        playSynthNote({freq:rootHz*semi(7), offset:.075, dur:.26, gain:.09, pan:0, roomSend:.18});
      } else if (kind==='hud-leave') {
        // Symmetrical descending cadence mirroring hud-enter.
        playSynthNote({freq:rootHz*semi(16), dur:.18, gain:.10, pan:.12, roomSend:.20, meter:true});
        playSynthNote({freq:rootHz*semi(12), offset:.07, dur:.22, gain:.105, pan:0, roomSend:.22});
        playSynthNote({freq:rootHz*semi(7), offset:.15, dur:.32, gain:.10, pan:-.12, roomSend:.24});
      } else if (kind==='tray-hide') {
        playSynthNote({freq:rootHz*semi(12), freqEnd:rootHz*semi(5), dur:.22, gain:.09, pan:.18, roomSend:.12, attack:.008});
      } else if (kind==='theme-shift') {
        const toLight=opts.theme==='light';
        playSynthNote({freq:rootHz*semi(toLight?9:11), dur:.14, gain:.085, pan, roomSend:.14, bright:toLight?1.15:.65});
        playSynthNote({freq:rootHz*semi(toLight?16:7), offset:.052, dur:.22, gain:.095, pan, roomSend:.18, bright:toLight?1.15:.6});
      } else if (kind==='dialog-open') {
        playSynthNote({freq:rootHz*semi(7), freqEnd:rootHz*semi(11), dur:.13, gain:.065, pan:0, roomSend:.12, attack:.008, bright:.7});
      } else if (kind==='dialog-close') {
        playSynthNote({freq:rootHz*semi(9), freqEnd:rootHz*semi(5), dur:.11, gain:.055, pan:0, roomSend:.08, attack:.006, bright:.55});
      } else if (kind==='select-on') {
        playSynthNote({freq:rootHz*semi(14), dur:.085, gain:.072, pan, roomSend:.08, attack:.003});
      } else if (kind==='select-off') {
        playSynthNote({freq:rootHz*semi(9), dur:.085, gain:.062, pan, roomSend:.06, attack:.003});
      } else if (kind==='preset-snap') {
        playSynthNote({freq:rootHz*semi(12), dur:.07, gain:.075, pan, roomSend:.08, attack:.002});
        playSynthNote({freq:rootHz*semi(19), offset:.032, dur:.12, gain:.082, pan, roomSend:.12, attack:.002});
      } else if (kind==='export-done') {
        playSynthNote({freq:rootHz*semi(7), dur:.15, gain:.10, pan:0, roomSend:.18, meter:true});
        playSynthNote({freq:rootHz*semi(12), offset:.06, dur:.18, gain:.11, pan:0, roomSend:.20});
        playSynthNote({freq:rootHz*semi(19), offset:.125, dur:.30, gain:.115, pan:0, roomSend:.26});
      }
    } catch (_) {}
  }

  function reloadConfig() {
    const prevPack=config.pack;
    loadConfig(false);
    setOutput();
    paint();
    syncSettings();
    if (prevPack!==config.pack&&unlocked) preload();
  }

  async function runDemo() {
    unlock();
    if (!ctx) return;
    try { await ctx.resume(); unlocked=true; unbindUnlock(); } catch (_) { return; }
    const token=++demoToken;
    for (const step of demoSequence) {
      if (token!==demoToken) return;
      emit(step.id,{title:step.title,text:step.text+' · '+packs[config.pack]},false);
      await delay(config.voice?1800:2200);
    }
  }

  const island=document.createElement('div');
  island.className='pa-island';
  island.innerHTML=`<div class="pa-pill"><span class="pa-pill-aurora" aria-hidden="true"></span><span class="pa-pill-skin" aria-hidden="true"></span><span class="pa-pill-glint" aria-hidden="true"></span><span class="pa-ripple" aria-hidden="true"></span>
   <button type="button" class="pa-face" data-pa-control="menu" aria-label="广播控制台" aria-expanded="false">
    <span class="pa-indicator" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    <span class="pa-progress" aria-hidden="true"><svg viewBox="0 0 26 26"><defs><linearGradient id="paRingGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="var(--pa-aurora-a)"/><stop offset="52%" stop-color="var(--pa-aurora-b)"/><stop offset="100%" stop-color="var(--pa-aurora-c)"/></linearGradient></defs><circle class="pa-ring-track" cx="13" cy="13" r="9.5"/><circle class="pa-ring-fill" cx="13" cy="13" r="9.5" pathLength="100"/><circle class="pa-ring-core" cx="13" cy="13" r="2.6"/></svg></span>
    <span class="pa-message"><b></b><small></small></span>
   </button><span class="pa-lang-tag" aria-hidden="true" hidden></span><span class="pa-queue" aria-hidden="true" hidden></span><button type="button" class="pa-direct" data-pa-control="direct" hidden></button>
  </div><span class="pa-announcer" role="status"></span><div class="pa-pop" aria-label="广播控制台">
   <button type="button" data-pa-control="scan">开始扫描</button>
   <button type="button" data-pa-control="mute"></button>
   <button type="button" data-pa-control="voice"></button>
   <button type="button" data-pa-control="hud">极客大屏</button>
   <button type="button" data-pa-control="mini">桌面迷你岛</button>
  </div>`;
  const pill=island.querySelector('.pa-pill');
  const face=island.querySelector('.pa-face'), msgBox=island.querySelector('.pa-message');
  const title=island.querySelector('.pa-message b'), sub=island.querySelector('.pa-message small');
  const langTag=island.querySelector('.pa-lang-tag');
  const queueBadge=island.querySelector('.pa-queue');
  const direct=island.querySelector('.pa-direct');
  const pillSkin=island.querySelector('.pa-pill-skin');
  const rippleEl=island.querySelector('.pa-ripple');
  let pillMotion, msgMotion, rippleMotion, lastTextKey='';
  const bars=Array.from(island.querySelectorAll('.pa-indicator i'));
  const controls=Object.fromEntries(Array.from(island.querySelectorAll('[data-pa-control]'),b=>[b.dataset.paControl,b]));
  let directAction='';

  function triggerRipple() {
    if (!motionAllowed()||!rippleEl||typeof rippleEl.animate!=='function') return;
    rippleMotion?.cancel();
    rippleMotion=rippleEl.animate([
      {opacity:.68, transform:'scale(.97)'},
      {opacity:0, transform:'scale(1.09, 1.38)'}
    ],{duration:680, easing:'cubic-bezier(.16,1,.3,1)'});
  }

  function update(next) {
    view={...view,...next};
    paint();
  }
  function mount() {
    const host=document.querySelector('[data-pa-anchor]');
    if(host&&island.parentElement!==host){host.parentElement.classList.add('pa-host');host.appendChild(island);}
    paint();
    syncSettings();
  }
  function showAnnouncement(item,hold=false) {
    clearTimeout(timer);
    announcing=item;
    island.querySelector('.pa-announcer').textContent=[item.title,item.text].filter(Boolean).join(' · ');
    paint();
    if(hold)holdAnnouncement();
  }
  function holdAnnouncement() {
    clearTimeout(timer);
    timer=setTimeout(()=>{announcing=null;clearCaptionState();paint();},3200);
  }
  function paint(){
    const alert=announcing&&alerts.has(announcing.id);
    const scan=view.scan;
    const poolTransfer=view.pool?.transfer||null;
    const prevState=island.dataset.state;
    const nextState=alert?'alert':(scan||poolTransfer)?'scan':announcing?'broadcast':'idle';
    const allowMotion=motionAllowed();
    const morph=island.isConnected&&prevState&&prevState!==nextState&&allowMotion;
    const before=morph?pillSkin.getBoundingClientRect():null;
    if(prevState!==nextState||!allowMotion)pillMotion?.cancel();
    island.dataset.state=nextState;
    island.dataset.speaking=speakingLang||'none';
    island.dataset.open=String(currentMenu&&!view.mini);
    island.dataset.mini=String(view.mini);
    island.dataset.connected=String(!!view.connected);
    const activated=alert||(!scan&&!poolTransfer)?announcing:null;
    const idleSummary=view.pool?.running
      ? `文件池 · ${view.pool.peers} 节点 · ${view.pool.files} 文件`
      : (view.count===null?'设备未采集':view.count+' 台近期响应')+' · 延迟 '+(view.rtt===null?'—':view.rtt.toFixed(1)+' ms');
    const nextTitle=activated?.title||(scan?'已探测 '+scan.done+'/'+scan.total:
      poolTransfer?`${poolTransfer.direction==='upload'?'入池':'下载'} ${Math.round(poolTransfer.percent||0)}% · ${poolTransfer.fileName||''}`:idleSummary);
    const scanSub=scan?(Number(scan.found)>0?`已发现 ${scan.found} 台设备 · ${Math.round(100*scan.done/Math.max(1,scan.total))}%`:'局域网扫描中 · '+Math.round(100*scan.done/Math.max(1,scan.total))+'%'):'';
    const nextSub=speakingCaption||activated?.text||(scan?scanSub:
      poolTransfer?`分片 ${poolTransfer.chunk}/${poolTransfer.totalChunks} · 局域网协作缓存池`:'');
    const nextTextKey=nextState+'|'+speakingLang+'|'+nextTitle+'|'+nextSub;
    const textChanged=island.isConnected&&lastTextKey&&lastTextKey!==nextTextKey&&!(prevState==='scan'&&nextState==='scan');
    lastTextKey=nextTextKey;
    title.textContent=nextTitle;
    sub.textContent=nextSub;
    sub.hidden=!sub.textContent;
    if (textChanged&&allowMotion&&typeof msgBox.animate==='function') {
      msgMotion?.cancel();
      msgMotion=msgBox.animate([
        {opacity:.20, transform:'translateY(4px)', filter:'blur(1.8px)'},
        {opacity:1, transform:'none', filter:'blur(0)'}
      ],{duration:240, easing:'cubic-bezier(.22,1,.36,1)'});
    }
    langTag.hidden=!speakingLang;
    if (speakingLang) langTag.textContent=speakingLang==='zh'?'中':'EN';
    const pendingCount=queue.length;
    queueBadge.hidden=!pendingCount||view.mini;
    if (pendingCount) queueBadge.textContent='+'+pendingCount;
    directAction=scan&&!alert?'cancel':activated?.action||(view.mini?'restore':'');
    direct.hidden=!directAction;
    direct.textContent={cancel:'停止',device:'查看设备',radar:'查看雷达',pool:'查看文件池',restore:'还原'}[directAction]||'';
    face.setAttribute('aria-expanded',String(currentMenu&&!view.mini));
    face.setAttribute('aria-label',view.mini?'还原主窗口':'广播控制台');
    const percent=scan?Math.min(100,Math.max(0,100*scan.done/Math.max(1,scan.total))):
      poolTransfer?Math.min(100,Math.max(0,Number(poolTransfer.percent)||0)):0;
    island.style.setProperty('--pa-progress',percent.toFixed(1));
    controls.scan.hidden=!!scan||!view.connected;
    controls.hud.hidden=view.hud||view.mini;
    controls.mini.hidden=!view.desktop||view.hud||view.mini;
    controls.mute.textContent=config.muted?'取消静音':'静音';
    controls.voice.textContent=config.voice?'关闭双语':'开启双语';
    controls.mute.setAttribute('aria-pressed',String(config.muted));
    controls.voice.setAttribute('aria-pressed',String(config.voice));
    if(!before?.width||!before.height)return;
    const after=pillSkin.getBoundingClientRect();
    if(!after.width||!after.height||before.width===after.width&&before.height===after.height)return;
    const spring=getComputedStyle(pillSkin).getPropertyValue('--spring-soft').trim()||'cubic-bezier(.22,1.32,.36,1)';
    // Scale the decorative shell while leaving text, controls and hit targets unscaled.
    pillMotion=pillSkin.animate([
      {transform:`scale(${before.width/after.width},${before.height/after.height})`},
      {transform:'none'}
    ],{duration:380,easing:spring});
  }
  function animateMeters(){
    if(visualFrame||!motionAllowed())return;
    const bandSlices=[[14,22],[6,14],[2,9],[8,16],[16,25]];
    const tick=()=>{
      if(!motionAllowed()){
        visualFrame=0;
        meterLevels.fill(0);
        for(const bar of bars)bar.style.removeProperty('--pa-level');
        return;
      }
      let remaining=0;
      if (activity&&analyzer&&bins) analyzer.getByteFrequencyData(bins);
      for(let i=0;i<bars.length;i++){
        let target=0;
        if (activity&&bins) {
          const [start,end]=bandSlices[i];
          let sum=0, peak=0;
          for (let j=start;j<end&&j<bins.length;j++){ const v=bins[j]; sum+=v; if(v>peak)peak=v; }
          const avg=sum/Math.max(1,end-start);
          target=Math.min(1,((peak*.64+avg*.36)/205));
        }
        const smooth=target>meterLevels[i]?.58:.15;
        meterLevels[i]+=(target-meterLevels[i])*smooth;
        if (meterLevels[i]<.015&&!activity) meterLevels[i]=0;
        remaining+=meterLevels[i];
        bars[i].style.setProperty('--pa-level',(.18+.82*meterLevels[i]).toFixed(3));
      }
      if(!activity&&remaining<.02){
        visualFrame=0;
        for(const bar of bars)bar.style.removeProperty('--pa-level');
        return;
      }
      visualFrame=requestAnimationFrame(tick);
    };
    visualFrame=requestAnimationFrame(tick);
  }
  function assign(field,value) {
    const previous=config.pack;
    config[field]=value;
    try{root.localStorage.setItem(key,JSON.stringify(config));}catch(_){}
    if((outputLevel()===0||field==='voice'&&!value)&&voiceUtterance)root.speechSynthesis?.cancel();
    setOutput();paint();syncSettings();
    if (field==='pack'&&previous!==value&&unlocked)preload();
  }
  island.addEventListener('click',e=>{
    const button=e.target.closest('[data-pa-control]');if(!button)return;
    const command=button.dataset.paControl;
    if(command==='menu'&&!view.mini){currentMenu=!currentMenu;paint();return;}
    if(command==='mute'||command==='voice'){const field=command==='mute'?'muted':'voice';assign(field,!config[field]);return;}
    currentMenu=false;paint();
    controlHandler?.(command==='direct'?directAction:command==='menu'?'restore':command,announcing?.ip);
  });
  document.addEventListener('pointerdown',e=>{if(currentMenu&&!island.contains(e.target)){currentMenu=false;paint();}},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&currentMenu){currentMenu=false;paint();}},true);
  island.addEventListener('pointerenter',()=>{
    clearTimeout(hoverTimer);
    if(!view.mini&&root.matchMedia('(hover: hover) and (pointer: fine)').matches)island.dataset.hover='true';
  });
  island.addEventListener('pointerleave',()=>{
    clearTimeout(hoverTimer);
    hoverTimer=setTimeout(()=>{delete island.dataset.hover;},180);
  });
  // Cursor-tracking specular glass glint on the Dynamic Island surface.
  pill.addEventListener('pointermove',e=>{
    if (!motionAllowed()) return;
    const r=pill.getBoundingClientRect();
    if (!r.width||!r.height) return;
    pill.style.setProperty('--pa-mx',(((e.clientX-r.left)/r.width)*100).toFixed(1)+'%');
    pill.style.setProperty('--pa-my',(((e.clientY-r.top)/r.height)*100).toFixed(1)+'%');
  },{passive:true});

  function settings(){
    const checks=[['voice','中英双语'],['muted','静音'],['main','主广播'],['alerts','告警'],['micro','微交互']];
    const groups=[
      ['全局广播',['startup','disconnect','hud-enter','checkup-pass']],
      ['局域网与拓扑',['scan-start','scan-done','device-join','device-leave','stranger-alert','wol-sent','game-found']],
      ['运维与微交互',['radar-start','radar-spike','smb-session-in','admin-write-ok','action-error','copy-qr','ui-tap']]
    ];
    const sections=groups.map(([title,ids],index)=>`<section class="pa-slot-group" aria-labelledby="paGroup${index}">
     <h3 id="paGroup${index}">${title}</h3><ul>${ids.map(id=>{
       const paired=id==='ui-tap', sounds=paired?[id,'ui-toggle']:[id];
       const hasVoice=Object.hasOwn(bilingual,id);
       return `<li class="pa-slot"><strong>${paired?'轻触与开关':labels[id]}${hasVoice?'<em class="pa-bi-badge" title="含中英双语神经播报">中英</em>':''}</strong><div class="pa-slot-player">
        ${sounds.map(sound=>`<div class="pa-slot-action">
         <span class="pa-load-dot" data-pa-load="${sound}" role="img" aria-label="${labels[sound]}：未载入" title="未载入"></span>
         <button class="pa-play" type="button" data-pa-preview="${sound}" aria-label="试听 ${labels[sound]}" title="试听 ${labels[sound]}"><svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 1.4 10.1 6 3 10.6Z"/></svg>${paired?`<small>${labels[sound]}</small>`:''}</button>
        </div>`).join('')}</div></li>`;
     }).join('')}</ul></section>`).join('');
    return `<section class="panel pa-studio"><div class="panel-title"><div><h2>广播音效与试听台</h2><p class="muted small" id="paVoiceStatus">检查本地语音包</p></div><span class="pa-night" id="paNight"></span></div>
    <div class="pa-options">
     <label>音效包 <select data-pa-setting="pack">${Object.entries(packs).map(([id,label])=>`<option value="${id}" ${config.pack===id?'selected':''}>${label}</option>`).join('')}</select><small class="pa-pack-note" id="paPackNote">${packNotes[config.pack]||''}</small></label>
     <label>播放质感 <select data-pa-setting="quality"><option value="hifi"${config.quality==='hifi'?' selected':''}>Hi-Fi 水晶原声</option><option value="pa"${config.quality==='pa'?' selected':''}>候车厅 PA 喇叭</option></select><small class="pa-pack-note" id="paQualityNote"></small></label>
     <div class="pa-volume"><div><label for="paVolumeControl">总音量</label><output id="paVolume" for="paVolumeControl" aria-live="off"></output></div>
      <input id="paVolumeControl" data-pa-setting="volume" type="range" min="0" max="100" step="1" value="${Math.round(config.volume*100)}"></div>
    </div>
    <div class="pa-studio-controls">
     <div class="pa-switches" role="group" aria-label="广播开关">${checks.map(([id,label])=>`<label class="pa-chip"><input type="checkbox" role="switch" data-pa-setting="${id}" ${config[id]?'checked':''}><span><i aria-hidden="true"></i>${label}</span></label>`).join('')}</div>
     <div class="pa-studio-actions"><button type="button" class="btn primary tiny" data-pa-load-all>载入当前音效包</button><button type="button" class="btn ghost tiny" data-pa-demo>情景连播</button>${view.desktop?'<button type="button" class="btn ghost tiny" data-pa-host-mini>桌面置顶迷你岛</button>':''}</div>
    </div>
    <div class="pa-slots">${sections}</div></section>`;
  }
  function syncSettings() {
    const studio=document.querySelector('.pa-studio');
    if (!studio) return;
    for (const el of studio.querySelectorAll('[data-pa-setting]')){
      const id=el.dataset.paSetting;
      if(el.type==='checkbox')el.checked=!!config[id];
      if(el.tagName==='SELECT')el.value=config[id];
    }
    const packNote=studio.querySelector('#paPackNote');
    if (packNote) packNote.textContent=packNotes[config.pack]||'';
    const qualityNote=studio.querySelector('#paQualityNote');
    if (qualityNote) qualityNote.textContent=config.quality==='pa'?'号角滤波 + 暖饱和 + 开闭麦瞬态 + 大厅反射':'24-bit 无染色直通 · 语音自动闪避 + 空间微声效';
    const volume=Math.round(config.volume*100);
    studio.querySelector('#paVolume').textContent=volume+'%';
    const slider=studio.querySelector('#paVolumeControl');
    if(slider.value!==String(volume))slider.value=volume;
    slider.style.setProperty('--pa-volume',volume+'%');
    studio.querySelector('#paNight').textContent=quietHours()?'夜间柔音 · 30%':'夜间降音 23:30–08:00';
    for(const span of studio.querySelectorAll('[data-pa-load]')){
      const status=loadStates.get('assets/audio/'+config.pack+'/'+span.dataset.paLoad+'.wav')||'未载入';
      if(span.dataset.state===status)continue;
      span.dataset.state=status;
      span.title=status;
      span.setAttribute('aria-label',labels[span.dataset.paLoad]+'：'+status);
    }
    for(const btn of studio.querySelectorAll('[data-pa-preview]')) {
      const active=playingSlotId!==null&&btn.dataset.paPreview===playingSlotId;
      btn.dataset.playing=active?'true':'false';
      const slot=btn.closest('.pa-slot');
      if (slot) slot.dataset.playing=slot.querySelector('[data-pa-preview][data-playing="true"]')?'true':'false';
    }
    voicesManifest().then(({files,poolFiles})=>{
      const status=studio.querySelector('#paVoiceStatus');
      const extra=poolFiles.size?` + 文件池专属双语 ${poolFiles.size}/4`:'';
      if(status)status.textContent=files.size?`离线中英神经双语已就绪 ${files.size}/7${extra} · 钟声余韵自动衔接`:systemVoices()?'使用本机 Natural / Neural 双语语音':'本地双语人声尚未安装 · 播放钟声与文字';
    });
  }
  function preload(){
    unlock();
    if(!ctx)return;
    for(const id of Object.keys(labels))asset('assets/audio/'+config.pack+'/'+id+'.wav');
    getRoom(config.pack).catch(()=>{});
    voicesManifest().then(({files,poolFiles})=>{
      for (const id of files) asset('assets/audio/voices/'+id+'.wav');
      for (const id of poolFiles) asset('assets/audio/voices/'+id+'.wav');
    });
    syncSettings();
  }
  document.addEventListener('change',e=>{
    const input=e.target,field=input.dataset.paSetting;
    if(!field)return;
    if(field==='volume'){ if(outputLevel()>0)emit('ui-tap'); return; }
    if(field==='pack'&&Object.hasOwn(packs,input.value)){
      assign(field,input.value);
      if (outputLevel()>0&&config.main) emit('device-join',{title:'音效包 · '+packs[config.pack],text:packNotes[config.pack]||'',voice:false},true);
      else emit('ui-toggle');
      return;
    }
    if(field==='quality'&&['hifi','pa'].includes(input.value)){
      assign(field,input.value);
      if (outputLevel()>0&&config.main) emit('device-join',{title:'质感试音 · '+(config.quality==='pa'?'候车厅 PA 喇叭':'Hi-Fi 水晶原声'),text:packs[config.pack],voice:false},true);
      else emit('ui-toggle');
      return;
    }
    if(typeof config[field]==='boolean')assign(field,input.checked);
    else return;
    emit('ui-toggle');
  });
  document.addEventListener('input',e=>{
    if(e.target.dataset.paSetting==='volume')assign('volume',Number(e.target.value)/100);
  });
  document.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-pa-preview],[data-pa-load-all],[data-pa-host-mini],[data-pa-demo]');
    if(!button)return;
    if(button.hasAttribute('data-pa-host-mini')){controlHandler?.('mini');return;}
    if(button.hasAttribute('data-pa-demo')){runDemo();return;}
    if(!button.dataset.paPreview){preload();return;}
    demoToken++;
    unlock();
    const id=button.dataset.paPreview;
    if(ctx)ctx.resume().then(()=>{unlocked=true;unbindUnlock();emit(id,{title:'试听 · '+labels[id],text:packs[config.pack]},true);}).catch(()=>{});
  });
  root.speechSynthesis?.addEventListener('voiceschanged',syncSettings);
  root.SL_AUDIO=Object.freeze({emit, update, mount, settings, connect:fn=>{controlHandler=fn;}, quietHours, pingScan, cue, reloadConfig});
})(window);
