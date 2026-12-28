/* FloatingCloud Lite — BetterNCM settings + lyric preview, no native HWND takeover.
 * Animations reimplemented with TaskbarLyrics v1.7.4 timing values.
 */
(() => {
  'use strict';
  if (typeof plugin === 'undefined' || !window.FloatingCloudCore) return;
  const Core = window.FloatingCloudCore;
  const VERSION = '0.5.8';
  const DIAG_KEY = 'diagnostic-mode-v1';
  const DIAG_MODES = ['full','no-preview','no-spectrum','no-window','no-native-lyrics','events-only','inert',
    'timeline-read-only','lyrics-only','http-only'];
  const selectedMode = plugin.getConfig(DIAG_KEY, 'full');
  const diagMode = DIAG_MODES.includes(selectedMode) ? selectedMode : 'full';
  const diag = {
    preview: !['no-preview','events-only','inert','timeline-read-only','lyrics-only','http-only'].includes(diagMode),
    spectrum: diagMode !== 'no-spectrum',
    window: !['no-window','events-only','inert','timeline-read-only','lyrics-only','http-only'].includes(diagMode),
    nativeLyrics: !['no-native-lyrics','http-only'].includes(diagMode),
    trackTimeline: !['events-only','lyrics-only','http-only'].includes(diagMode),
    lyricRequests: !['events-only','timeline-read-only'].includes(diagMode),
    events: diagMode !== 'inert'
  };
  console.info('[FloatingCloud diagnostic] mode=' + diagMode);
  const NcmPath = window.FloatingCloudNcmPath;
  const KEY = 'appearance-v2' /* keep existing users’ saved settings */;
  const DEMO = Core.parseNcmLyrics({
    yrc: { lyric: [
      '[0,3200](0,600,0)窗外(600,500,0)的风(1100,750,0)缓缓(1850,950,0)吹过',
      '[3500,3200](0,500,0)把日常(500,750,0)写成(1250,850,0)一首歌',
      '[7000,3200](0,500,0)听见(500,650,0)时间(1150,850,0)轻轻(2000,850,0)流动',
      '[10500,3200](0,650,0)在微光里(650,700,0)继续(1350,850,0)向前'
    ].join('\n') },
    ytlrc: { lyric: [
      '[00:00.000]A breeze drifts past the window',
      '[00:03.500]Turning ordinary days into a song',
      '[00:07.000]Hearing time flow quietly',
      '[00:10.500]Moving forward in the gentle light'
    ].join('\n') }
  }).lines;
  let settings = Core.normalizeSettings(plugin.getConfig(KEY, {}));
  let live = null;
  let desktop = null;
  const subscribers = new Set();
  const panels=new Set();
  const notify = () => subscribers.forEach(fn => { try { fn(); } catch (e) { console.warn('[FloatingCloud] view update', e); } });
  const setSettings = (patch) => {
    const glowOnly=Object.keys(patch).length>0 && Object.keys(patch).every(key=>
      ['glowMode','chorusGlowEnabled','chorusGlowIntensity','chorusGlowStyle','glowNear','glowFar','glowAlpha','glowOuter','glowMs'].includes(key));
    const previewOnly=Object.keys(patch).length>0 && Object.keys(patch).every(key=>key==='enabled');
    const previousPriority=settings.lyricsPriority, previousMode=settings.lyricsMode, previousFolders=settings.localLyricsFolders,
      previousGlow=Boolean(settings.chorusGlowEnabled && settings.chorusGlowIntensity>0);
    settings = Core.normalizeSettings({ ...settings, ...patch });
    plugin.setConfig(KEY, settings);
    if('albumEdge' in patch || previousMode!==settings.lyricsMode)live?.sampleCover();
    notify();
    // A future native window host may subscribe to these settings explicitly.
    try { if(!previewOnly)desktop?.applySettings(settings,glowOnly); } catch (e) { console.warn(e); }
    if(previousPriority!==settings.lyricsPriority || previousMode!==settings.lyricsMode ||
       previousFolders!==settings.localLyricsFolders) live?.refresh(false);
    else if(patch.spectrumMode==='lyrics-only' && live?.trackInstrumental && !live.lines.length && !live.busy)live.refresh(false);
    else if(previousGlow!==Boolean(settings.chorusGlowEnabled && settings.chorusGlowIntensity>0) &&
            settings.chorusGlowEnabled && settings.chorusGlowIntensity>0)
      live?.requestChorus();
  };

  class LiveLyrics {
    constructor() {
      this.api = null; this.trackKey = ''; this.title = '';
      this.lines = []; this.kind = ''; this.error = ''; this.busy = false; this.pureMusic=false;
      this.trackInstrumental=false;this.instrumentalHint='';
      this.clock = Core.createClock(); this.listeners = [];
      this.cancel = null; this.retry = null; this.attempts = 0;
      this.cache = new Map();this.tints=new Map();
      this.chorusIntervals = [];
      this.chorusLoaded=false;this.chorusPending=false;this.chorusBusy=false;
      this.generation = 0; this.pendingSong = null; this.songTask = null;

    }
    get searching(){
      return Boolean(this.trackKey && !this.lines.length && !this.pureMusic &&
        !this.trackInstrumental && !this.fallback && settings.spectrumMode!=='force-spectrum');
    }
    clearRecovery(){
      clearTimeout(this.backoff);clearTimeout(this.reconnect);clearTimeout(this.deadline);
      this.backoff=this.reconnect=this.deadline=null;
    }
    recover(){
      if(!this.song || this.pureMusic || settings.lyricsMode==='local-only' || !diag.lyricRequests)return;
      clearTimeout(this.reconnect);
      const generation=this.generation;
      this.reconnect=setTimeout(()=>{
        if(generation!==this.generation || this.pureMusic)return;
        if(this.busy){if(!this.lines.length)this.retryOnFailure=true;return;}
        if(this.failure || !this.lines.length)this.setTrack(this.song,'online');
      },400);
    }
    finishAttempt(failure){
      const usable=this.lines.length>0;
      this.failure=this.pureMusic?null:failure;
      if(this.pureMusic || usable){
        clearTimeout(this.deadline);this.deadline=null;
        this.fallback=false;this.error='';
      }
      if(!this.failure || settings.lyricsMode==='local-only')return;
      const delays=[2000,5000,12000,30000];
      const delay=this.retryOnFailure && this.attempt<delays.length?0:delays[this.attempt];
      this.attempt++;
      if(delay===undefined)return;
      const generation=this.generation;
      this.backoff=setTimeout(()=>{
        if(generation===this.generation && !this.busy)this.setTrack(this.song,'retry');
      },delay);
    }
    init() {
      this.onOnline=()=>this.recover();
      window.addEventListener?.('online',this.onOnline);
      const attach = () => {
        const api = window.InfLinkApi;
        if (api && typeof api.getCurrentSong === 'function' && typeof api.addEventListener === 'function') {
          clearInterval(this.retry); this.retry = null; this.api = api;
          // InfLink dispatches on the NCM renderer. Never call back into NCM or
          // the native bridge while its song-change dispatch is on the stack.
          this.attach('songChange', e => this.queueTrack(e?.detail));
          this.attach('timelineUpdate', e => {
            const p = e?.detail;
            if (Number.isFinite(p?.currentTime)) {this.clock.anchor(p.currentTime);if(!this.clock.isPlaying())notify();}
          });
          this.attach('playStateChange', e => { if (e?.detail != null) {this.clock.setPlaying(e.detail === 'Playing');notify();} });
          this.clock.setPlaying(api.getPlaybackStatus() === 'Playing');
          const timeline = api.getTimeline();
          if (timeline && Number.isFinite(timeline.currentTime)) this.clock.anchor(timeline.currentTime);
          this.setTrack(api.getCurrentSong());
          return;
        }
        if (++this.attempts >= 24) {
          clearInterval(this.retry); this.retry = null;
          this.error = 'InfLink-rs 不可用：无法读取可靠的播放状态';
          notify();
        }
      };
      attach();
      if (!this.api && this.attempts < 24) this.retry = setInterval(attach, 500);
    }
    attach(name, fn) {
      this.api.addEventListener(name, fn);
      this.listeners.push([name, fn]);
    }
    queueTrack(song) {
      this.pendingSong = song;
      if (this.songTask) return;
      this.songTask = setTimeout(() => {
        this.songTask = null;
        const next = this.pendingSong; this.pendingSong = null;
        this.setTrack(next ?? this.api?.getCurrentSong?.());
      }, 0);
    }
    async sampleCover(){
      this.coverAbort?.abort();
      const task=this.coverAbort=new AbortController();
      this.tint='';
      const cover=this.cover;
      if(!settings.albumEdge || !cover)return;
      const urlKey=cover.url;
      if(urlKey && this.tints.has(urlKey)){this.tint=this.tints.get(urlKey);return;}
      let bitmap;
      try{
        let blob=cover.blob;
        if(!blob && cover.url && settings.lyricsMode!=='local-only' && navigator.onLine!==false){
          const url=new URL(cover.url);
          if(!/^https?:$/.test(url.protocol)||!url.hostname.endsWith('.music.126.net'))return;
          const timer=setTimeout(()=>task.abort(),3500);
          try{
            const response=await fetch('orpheus://cache/?'+url.origin+url.pathname+'?imageView&thumbnail=64y64',{signal:task.signal});
            if(!response.ok)return;
            blob=await response.blob();
          }finally{clearTimeout(timer);}
        }
        if(!blob||task.signal.aborted)return;
        bitmap=await createImageBitmap(blob,{resizeWidth:32,resizeHeight:32});
        if(task.signal.aborted)return;
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=32;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(bitmap,0,0,32,32);
        this.tint=Core.albumTint(ctx.getImageData(0,0,32,32).data);
        if(urlKey){
          this.tints.set(urlKey,this.tint);
          if(this.tints.size>32)this.tints.delete(this.tints.keys().next().value);
        }
      }catch{}finally{bitmap?.close();}
    }
    async setTrack(song, reason='change') {
      if (!song || typeof song !== 'object') return;
      const id = Number(song?.ncmId ?? song?.id);
      const key = id > 0 ? `ncm:${id}:${String(song?.trackId || '')}` : `local:${String(song?.trackId || '')}:${String(song?.songName || song?.name || '')}:${String(song?.authorName || song?.artist || '')}`;
      if(key!==this.trackKey || (song.cover?.blob && !this.cover?.blob) || (song.cover?.url && song.cover.url!==this.cover?.url)){
        this.cover=song.cover;
        this.sampleCover();
      }
      const same=key===this.trackKey;
      if(same && reason==='change'){
        if(song.cover)this.song=song;
        return;
      }
      this.song=song;
      clearTimeout(this.backoff);clearTimeout(this.reconnect);
      this.retryOnFailure=false;
      if(!same || reason!=='retry')this.attempt=0;
      if(!same){
        this.clearRecovery();this.fallback=false;this.failure=null;
      }
      // A cache hit or an offline change may not enqueue a replacement.
      if(diag.nativeLyrics && (this.busy || this.chorusBusy)){
        try{window.betterncm_native?.native_plugin?.call('floatingcloud.lyricsCancel',[]);}catch{}
      }
      const generation = ++this.generation;
      this.trackKey = key; this.title = String(song?.songName ?? song?.name ?? '');
      this.artist = String(song?.authorName ?? song?.artistName ?? song?.artist ?? '');
      this.durationMs = Number(song?.duration ?? 0);
      // The isolated NCM getPlayingSong() call hangs the host renderer on
      // playlist selection. Use the InfLink event payload and lyric result.
      this.trackInstrumental=Core.isNcmInstrumental(song);
      this.instrumentalHint=this.trackInstrumental?'网易云歌曲纯音乐标记':'';
      if(!same){
        this.lines=[];this.kind='';this.provider='';
        this.chorusIntervals=[];this.chorusLoaded=false;
      }
      this.busy=false;this.error='';this.pureMusic=false;
      this.chorusPending=false;
      this.cancel?.abort();
      const ctrl = new AbortController(); this.cancel = ctrl;
      if(!same)this.clock.reset();
      try { if (!same && diag.trackTimeline) {
        if (diagMode === 'timeline-read-only') console.info('[FloatingCloud diagnostic] before track timeline');
        const current = this.api?.getTimeline();
        if (!(this.durationMs>0) && Number.isFinite(current?.totalTime))
          this.durationMs=current.totalTime;
        if (Number.isFinite(current?.currentTime)) this.clock.anchor(current.currentTime, this.api.getPlaybackStatus() === 'Playing');
        if (diagMode === 'timeline-read-only') console.info('[FloatingCloud diagnostic] after track timeline');
      }} catch (_) { /* ignore */ }
      if (!diag.lyricRequests) { notify(); return; }
      if(this.trackInstrumental && !this.lines.length && settings.spectrumMode!=='lyrics-only'){
        this.pureMusic=true;this.finishAttempt(null);notify();return;
      }
      if (!this.title) {this.fallback=true;this.error='缺少歌曲名称，无法匹配本地或在线歌词';notify();return;}
      const cacheId=JSON.stringify(["ncm-word-v3",key,settings.lyricsPriority,settings.lyricsMode,settings.localLyricsFolders,this.durationMs]);
      this.cacheId=cacheId;
      if (reason!=='retry' && reason!=='online' && reason!=='manual' && this.cache.has(cacheId) && Date.now()-this.cache.get(cacheId).savedAt<3600000) { const saved = this.cache.get(this.cacheId); this.lines = saved.lines; this.kind = saved.kind;this.provider=saved.provider||'';this.pureMusic=Boolean(saved.pureMusic);this.chorusIntervals=saved.chorusIntervals||[];this.chorusLoaded=Boolean(saved.chorusLoaded);this.finishAttempt(null);notify();if(settings.chorusGlowEnabled&&!this.chorusLoaded)this.requestChorus();return; }
      if(!this.deadline && !this.fallback && !this.lines.length){
        this.deadline=setTimeout(()=>{
          this.deadline=null;
          if(key===this.trackKey && !this.lines.length && !this.pureMusic){this.fallback=true;notify();}
        },3000);
      }
      this.busy = true; notify();
      const timer = setTimeout(() => ctrl.abort(), 15500);
      let result=null, failure='empty', autoOffline=false, helperResponded=false, chorusIntervals=this.chorusIntervals;
      try {
        // TBL's coordinator handles Netease IDs, source routing, scoring and caches.
        // The .NET helper is self-contained and launched by native.dll in a
        // background worker. Netease song metadata is used for matching only.
        const nativeApi=window.betterncm_native?.native_plugin;
        if(diag.nativeLyrics && nativeApi?.call) {
          try {
            const offlineHint=reason==='change' && (typeof navigator !== 'undefined' && navigator.onLine===false);
            const manualFolders=settings.localLyricsFolders.split(/[;\r\n]+/).map(p=>p.trim()).filter(Boolean);
            // Client's own download directory first; manual roots are fallback.
            // No client configuration files are modified or uploaded.
            const ncmRoot=NcmPath?.getDownloadDir(window)||'';
            const localFolders=[...new Set([ncmRoot,...manualFolders].filter(Boolean))].slice(0,12);
            const request={
              TrackKey:key,Title:this.title,Artist:this.artist,Album:String(song.albumName||song.album?.name||""),DurationMs:this.durationMs,
              PreferNetease:settings.lyricsPriority==="netease",Mode:settings.lyricsMode,LocalFolders:localFolders,OfflineHint:offlineHint,
              NcmId:Number.isSafeInteger(id)&&id>0?id:0,
              ChorusEnabled:false,ForceRefresh:reason==='manual'
            };

            failure='api';
            if(nativeApi.call('floatingcloud.lyricsLookup',[JSON.stringify(request)])==='started') {
              failure='timeout';
              const limit=performance.now()+14700;
              while(!ctrl.signal.aborted && performance.now()<limit) {
                await new Promise(resolve=>setTimeout(resolve,100));
                if(this.generation!==generation || ctrl.signal.aborted)return;
                const raw=nativeApi.call('floatingcloud.lyricsPoll',[]);
                if(!raw)continue;
                let response;
                try {response=JSON.parse(raw);}catch(_){failure="parse";break;}
                if(response.trackKey!==key){
                  if(!response.trackKey && response.error){failure=response.error;break;}
                  continue;
                }
                failure=response.error||'empty';
                helperResponded=true;
                if(request.ChorusEnabled)chorusIntervals=Core.normalizeChorusIntervals(response.chorus,this.durationMs);
                if(!response.pureMusic && chorusIntervals.length) {
                  this.chorusIntervals=chorusIntervals;
                  notify(); // publish timed glow before any LRCLIB fallback finishes
                }
                if(response.error==='offline-no-local-lyrics')autoOffline=true;
                if(response.pureMusic) {this.pureMusic=!this.lines.length;failure=null;break;}
                if(response.error&&!response.lines?.length)this.error=({
                  timeout:'歌词查询超时',network:'歌词服务连接失败',uncollected:'未收录同步歌词',
                  'offline-no-local-lyrics':'未找到本地歌词'
                })[response.error]||response.error;
                if(Array.isArray(response.lines) && response.lines.length) {
                  const lines=response.lines.filter(l=>l&&Number.isFinite(l.time)&&typeof l.text==='string' && l.text.trim())
                    .map(l=>{
                      const words=Array.isArray(l.words)?l.words.filter(w=>w&&Number.isFinite(w.start)&&Number.isFinite(w.duration)&&w.duration>0&&w.text)
                        .map(w=>({text:String(w.text||''),start:w.start,duration:Number(w.duration||0)})):[];
                      return {time:l.time,duration:Number(l.duration||0),
                        text:Core.restoreLyricSpacing(l.text,words),translation:String(l.translation||''),
                        words,kind:l.kind||'lrc'};
                    }).sort((a,b)=>a.time-b.time);
                  if(!lines.length)failure='parse';
                  if(lines.length){result={lines,kind:response.kind||'lrc',provider:response.provider||'TBL',provisional:Boolean(response.provisional||response.error)};
                    if(response.provisional){
                      failure='timeout';
                      if(!this.lines.length){
                        this.lines=lines;this.provider=result.provider;this.kind=result.kind;
                        clearTimeout(this.deadline);this.deadline=null;this.fallback=false;notify();
                      }
                      continue;
                    }
                    failure=response.error||null;
                    if(this.lines.length && result.provider===this.provider && result.kind===this.kind &&
                       reason==='change' && helperResponded && this.lines.length===lines.length &&
                       lines.every((l,i)=>l.time===this.lines[i].time && l.text===this.lines[i].text && l.translation===this.lines[i].translation))
                      result.lines=this.lines;
                    if(this.lines.length && failure && this.kind==='timed' && result.kind!=='timed')result=null;
                    break;}
                }
                break;
              }
            }
          }catch(e) {failure='api';}
        }
        // LRCLIB has explicit CORS support and may supply word-timed Lyricsfile.
        // No invented word times: a strict song/artist/duration match is required.
        // The renderer's LRCLIB fallback is only legal in an ONLINE mode.
        // No HTTP request whatsoever is issued in local-only/offline state.
        const allowHttpFallback=!diag.nativeLyrics && !helperResponded && !autoOffline && settings.lyricsMode!=='local-only' &&
          (reason!=='change'||!(typeof navigator !== 'undefined' && navigator.onLine===false));
        if (allowHttpFallback && !result && !this.pureMusic &&
            this.title && this.artist && !ctrl.signal.aborted) {
          const args=new URLSearchParams({track_name:this.title,artist_name:this.artist});
          if(this.durationMs > 1000) args.set('duration',String(Math.round(this.durationMs/1000)));
          const response=await fetch('https://lrclib.net/api/get?'+args,{
            signal:ctrl.signal,headers:{'Lrclib-Client':'FloatingCloud/0.4.3 (https://github.com/YuuFong/FloatingCloud)'}});
          if(response.status===429) throw Error('LRCLIB 请求过于频繁，稍后再试');
          const meta={title:this.title,artist:this.artist,durationMs:this.durationMs};
          if(response.status===200) {
            const record=await response.json();
            if(this.generation!==generation || ctrl.signal.aborted)return;
            if(record.instrumental && !this.lines.length)this.pureMusic=true;
            result=Core.parseLrclibRecord(record,meta);
          }
          else if(response.status===404) {
            const searchUrl='https://lrclib.net/api/search?'+new URLSearchParams({
              track_name:this.title,artist_name:this.artist});
            const searchResp=await fetch(searchUrl,{signal:ctrl.signal,headers:{
              'Lrclib-Client':'FloatingCloud/0.4.3 (https://github.com/YuuFong/FloatingCloud)'}});
            if(searchResp.ok) {
              const candidates=await searchResp.json();
              if(Array.isArray(candidates)) {
                // Never accept title-only matches; prefer word-synced verified records.
                const matches=candidates.slice(0,25)
                  .map(r=>Core.parseLrclibRecord(r,meta)).filter(Boolean);
                matches.sort((a,b)=>Number(b.kind==='lyricsfile')-Number(a.kind==='lyricsfile'));
                result=matches[0]||null;
              }
            } else if(searchResp.status!==404)throw Error('LRCLIB search HTTP '+searchResp.status);
          } else throw Error('LRCLIB HTTP '+response.status);
        }
        if(this.generation!==generation || ctrl.signal.aborted) return;
        this.chorusIntervals=this.pureMusic?[]:chorusIntervals;
        if(result?.provisional && this.lines.length && this.lines!==result.lines && failure)result=null;
        if(result?.lines?.length) {
          if(!result.provisional)failure=null;
          this.lines=result.lines;this.kind=result.kind;this.provider=result.provider;this.pureMusic=false;
          if(!result.provisional)this.cache.set(cacheId,{...result,savedAt:Date.now(),policy:"ncm-word-v3",chorusIntervals:this.chorusIntervals,chorusLoaded:this.chorusLoaded});
          if(this.cache.size>30) this.cache.delete(this.cache.keys().next().value);
        } else if(!this.pureMusic && !this.error) this.error = '未找到可信的同步歌词';
      } catch(e) {
        failure=ctrl.signal.aborted?'timeout':e instanceof SyntaxError?'parse':e instanceof TypeError?'network':'api';
      } finally {
        clearTimeout(timer);
        if(this.generation===generation) {
          this.chorusIntervals=this.pureMusic?[]:chorusIntervals;
          this.busy=false;
          this.finishAttempt(ctrl.signal.aborted?'timeout':failure);
          if(this.failure && !this.lines.length)this.error=({
            timeout:'歌词请求超时',network:'网络连接异常',api:'歌词服务暂时不可用',parse:'歌词格式无法解析',
            'offline-no-local-lyrics':settings.lyricsMode==='local-only'?'未找到本地歌词':'暂时离线，未找到本地歌词'
          })[this.failure]||'暂无可用的同步歌词';
          notify();
          if(this.chorusPending || (settings.chorusGlowEnabled && this.lines.length)) {
            this.chorusPending=false;this.requestChorus();
          }
        }
      }
    }
    async requestChorus() {
      if(!settings.chorusGlowEnabled || settings.chorusGlowIntensity<=0 ||
         settings.lyricsMode==='local-only' || this.trackInstrumental || this.pureMusic ||
         this.chorusLoaded || !this.trackKey.startsWith('ncm:') ||
         !(this.durationMs>0) || !diag.nativeLyrics)return;
      if(this.busy || this.chorusBusy){this.chorusPending=true;return;}
      const nativeApi=window.betterncm_native?.native_plugin;
      if(typeof nativeApi?.call!=='function')return;
      const key=this.trackKey,generation=this.generation;
      const id=Number(key.split(':')[1]);
      if(!Number.isSafeInteger(id)||id<=0)return;
      this.chorusBusy=true;
      try {
        const request={TrackKey:key,Title:this.title,Artist:this.artist,Album:'',
          DurationMs:this.durationMs,Mode:settings.lyricsMode,LocalFolders:[],
          OfflineHint:typeof navigator!=='undefined'&&navigator.onLine===false,
          NcmId:id,ChorusEnabled:true,ChorusOnly:true};
        if(nativeApi.call('floatingcloud.lyricsLookup',[JSON.stringify(request)])!=='started')return;
        const limit=performance.now()+4500;
        while(performance.now()<limit && this.generation===generation) {
          await new Promise(resolve=>setTimeout(resolve,150));
          if(this.generation!==generation)return;
          const raw=nativeApi.call('floatingcloud.lyricsPoll',[]);
          if(!raw)continue;
          const response=JSON.parse(raw);
          if(response.trackKey!==key)continue;
          this.chorusIntervals=Core.normalizeChorusIntervals(response.chorus,this.durationMs);
          this.chorusLoaded=true;
          const cached=this.cache.get(this.cacheId);
          if(cached)this.cache.set(this.cacheId,{...cached,chorusIntervals:this.chorusIntervals,chorusLoaded:true});
          notify();return;
        }
      }catch(e){console.warn('[FloatingCloud] chorus lookup',e);}
      finally {this.chorusBusy=false;if(this.chorusPending){this.chorusPending=false;this.requestChorus();}}
    }
    refresh(manual=true) {
      const song = this.api?.getCurrentSong?.() || this.song;
      if (!song) { this.error = '没有可刷新的当前歌曲'; notify(); return; }
      if(manual)this.cache.delete(this.cacheId);
      return this.setTrack(song,manual?'manual':'policy');
    }
    destroy() {
      this.coverAbort?.abort();this.cache.clear();this.tints.clear();
      this.clearRecovery();this.song=null;
      window.removeEventListener?.('online',this.onOnline);
      if(diag.nativeLyrics && (this.busy||this.chorusBusy)){
        try{window.betterncm_native?.native_plugin?.call('floatingcloud.lyricsCancel',[]);}catch{}
      }
      ++this.generation; clearTimeout(this.songTask); this.songTask=null;
      this.chorusPending=false;
      clearInterval(this.retry); this.cancel?.abort();
      for (const [name, fn] of this.listeners) this.api?.removeEventListener(name, fn);
      this.listeners = [];
    }
  }

  // Native host boundary. Every call is optional; the v0.3 preview remains usable if
  // DLL/WebView2 fails to load. No DesktopLyrics window takeover is attempted.
  class DesktopBridge {
    constructor() {
      this.enabled = false; this.locked = Boolean(plugin.getConfig('desktop-locked-v1', false));
      this.timer = null; this.sentLines = null; this.sentTrack = null;this.sentChorus=null;this.spectrumActive=false;this.sentPureMusic=null;this.sentSearching=null;this.spectrumCapture=false;
      this.widthAdjusting=false;
      this.message = '尚未启用'; this.pingOk = false;
    }
    call(method, args = []) {
      try {
        const api = window.betterncm_native?.native_plugin;
        if (!api || typeof api.call !== 'function') return null;
        return api.call('floatingcloud.' + method, args);
      } catch (error) {
        this.message = `Native 调用失败：${String(error?.message || error)}`;
        return null;
      }
    }
    probe() { return this.pingOk = this.call('ping') === 'native-loaded'; }
    // BetterNCM persists plugin config across NCM restart; no filesystem permissions.
    // The signed coordinates also support a secondary display placed left/up.
    parsePosition(value) {
      if(typeof value !== 'string')return null;
      const parts=value.split(',');
      if(parts.length!==2)return null;
      const x=Number(parts[0]),y=Number(parts[1]);
      if(!Number.isInteger(x)||!Number.isInteger(y) ||
         Math.abs(x)>100000||Math.abs(y)>100000)return null;
      return {x,y};
    }
    // Only a completed user drag may update the persisted placement.
    // Reading GetWindowRect on unload also captures transient HWND/DPI/clamp
    // positions and can cause a downward drift on every client restart.
    rememberPosition(value) {
      const position=this.parsePosition(value);
      if(!position)return;
      const saved=plugin.getConfig('desktop-position-v1',null);
      if(saved?.x===position.x && saved?.y===position.y)return;
      plugin.setConfig('desktop-position-v1',position);
    }
    status() {
      if (!this.pingOk && !this.probe()) return 'native.dll 未加载：请安装经过 Windows 构建的 .plugin';
      const result = this.call('status');
      const translations = { idle:'窗口未启动',starting:'正在初始化 WebView2',ready:'窗口可用',error:'WebView2 初始化失败，请检查 Runtime/Windows 事件日志' };
      return translations[result] || this.message;
    }
    enable() {
      if (!this.probe()) {this.message='native.dll 未加载';return false;}
      // Set dimensions BEFORE HWND creation: the saved x coordinate belongs
      // to the saved window width, not to a temporary 740px default.
      const layout=Core.geometry(settings);
      this.call('setInitialSize',[Math.round(settings.width)+','+layout.height]);
      const saved=plugin.getConfig('desktop-position-v1',null);
      if(saved && Number.isInteger(saved.x) && Number.isInteger(saved.y) &&
        Math.abs(saved.x)<=100000 && Math.abs(saved.y)<=100000)
        this.call('setInitialPosition',[saved.x+','+saved.y]);
      if (this.call('open') !== 'started') {this.message='Native 窗口创建失败';return false;}
      this.enabled = true;
      this.applySettings(settings);
      // No second setPosition after sizing: it used to undo the current
      // centered resize by jumping to a stale startup coordinate.
      this.call('lock', [String(this.locked)]);
      this.call('show');
      this.lastPaused=null;this.sentTrack=null;this.sentLines=null;this.sentChorus=null;this.sentPureMusic=null;this.sentSearching=null;
      if (!this.timer) this.timer=setInterval(()=>this.tick(),100);
      this.tick();
      plugin.setConfig('desktop-visible-v1', true);
      this.message='窗口正在打开';return true;
    }
    disable() {
      if(this.enabled)this.rememberPosition(this.call('movedPosition'));
      this.enabled=false;
      plugin.setConfig('desktop-visible-v1', false);
      clearInterval(this.timer);this.timer=null;
      this.call('spectrumEnabled',['false']);this.spectrumActive=false;this.spectrumCapture=false;this.call('close');this.message='已关闭桌面浮窗';
    }
    unlock() {
      this.locked=false;plugin.setConfig('desktop-locked-v1',false);
      this.call('lock',['false']);this.message='已解锁：按住歌词本身即可拖动';
    }
    applySettings(s,glowOnly=false) {
      if (!this.enabled)return;
      this.call('settings',[JSON.stringify({...s,widthGuide:this.widthAdjusting})]);
      if(glowOnly)return;
      this.call('width',[String(Math.round(s.width))]);
      // WebView reports physical height with the rest of its DPI-scaled geometry.
    }
    tick() {
      if (!this.enabled)return;
      const action = this.call('poll');
      // A distinct dirty-position channel avoids overwriting playback actions.
      const moved=this.call('movedPosition');
      if(moved)this.rememberPosition(moved);
      if (action === 'close') {this.disable();return;}
      if (action === 'lock') {this.locked=true;plugin.setConfig('desktop-locked-v1',true);}
      if (action === 'unlock') {this.unlock();}
      const api=live?.api;
      if (action === 'previous') api?.previous?.();
      else if (action === 'next') api?.next?.();
      else if (action === 'seekBack' || action === 'seekForward') {
        const current=api?.getTimeline?.()?.currentTime;
        if (Number.isFinite(current) && typeof api?.seekTo === 'function') {
          const dest=Math.max(0,current+(action==='seekBack'?-500:500));
          api.seekTo(dest);live?.clock.anchor(dest,api.getPlaybackStatus()==='Playing');
        }
      } else if (action === 'fontSmaller' || action === 'fontLarger') {
        setSettings({fontSize:Math.min(64,Math.max(14,settings.fontSize+(action==='fontLarger'?1:-1)))});
      }
      else if(action==='cycleAlign'){
        setSettings({align:({left:'center',center:'right',right:'left'})[settings.align]});
      }else if(action==='toggleSpectrum'){
        if(settings.spectrumMode==='force-spectrum'){
          setSettings({spectrumMode:plugin.getConfig('spectrum-return-mode','auto')==='lyrics-only'?'lyrics-only':'auto'});
        }else{
          plugin.setConfig('spectrum-return-mode',settings.spectrumMode);
          setSettings({spectrumMode:'force-spectrum'});
        }
      }
      else if (action === 'refreshLyrics') live?.refresh();
      else if (action === 'toggle') {
        if (api?.getPlaybackStatus?.() === 'Playing') api.pause?.();
        else api?.play?.();
      }
      const song=live;
      // The first request owns the three-second loading window, including retries.
      const searching=Boolean(song?.searching);
      // TBL helpers can return explicit IsPureMusic or only a timestamped
      // "纯音乐，请欣赏" placeholder. Respect both; manual mode is an escape
      // hatch when a third-party source assigns bogus lyrics to an instrumental.
      if(this.spectrumLines!==song?.lines){
        this.spectrumLines=song?.lines;
        this.placeholder=Core.isInstrumentalRecord(song?.lines);
      }
      const shouldSpectrum=diag.spectrum && Boolean(song?.trackKey &&
        Core.shouldDisplaySpectrum(song.lines,song.pureMusic,searching,settings.spectrumMode,
          song.trackInstrumental,this.placeholder));
      const shouldCapture=diag.spectrum && shouldSpectrum && Boolean(song?.clock.isPlaying());
      if(shouldCapture!==this.spectrumCapture) {
        this.spectrumCapture=shouldCapture;
        this.call('spectrumEnabled',[String(shouldCapture)]);
      }
      this.spectrumActive=diag.spectrum && shouldSpectrum;
      const tint=settings.albumEdge?song?.tint||'':'';
      if (tint!==this.sentTint || song?.lines!==this.sentLines || song?.trackKey!==this.sentTrack ||
          song?.chorusIntervals!==this.sentChorus ||
          shouldSpectrum!==this.sentPureMusic || searching!==this.sentSearching) {
        if(this.sentLines!==song?.lines)this.lineRevision=(this.lineRevision||0)+1;
        this.sentTint=tint;this.sentLines=song?.lines;this.sentTrack=song?.trackKey;this.sentChorus=song?.chorusIntervals;
        this.sentPureMusic=shouldSpectrum;this.sentSearching=searching;
        this.call('lyrics',[JSON.stringify({
          trackKey:song?.trackKey||'',title:song?.title||'',artist:song?.artist||'',
          tint,revision:this.lineRevision,lines:song?.lines||[],pureMusic:shouldSpectrum,searching,
          chorus:song?.chorusIntervals||[],durationMs:song?.durationMs||0
        })]);
      }
      const positionMs=(song?.clock.position()||0)+settings.offsetMs;
      const playing=Boolean(song?.clock.isPlaying());
      if(playing || positionMs!==this.lastPaused){
        this.call('timeline',[JSON.stringify({positionMs,playing})]);
        this.lastPaused=playing?null:positionMs;
      }
    }
    shutdown() {
      if(this.enabled)this.rememberPosition(this.call('movedPosition'));
      clearInterval(this.timer);this.timer=null;
      this.call('spectrumEnabled',['false']);this.spectrumCapture=false;this.call('shutdown');
    }
  }

  // Only inspect host styles while the settings panel is mounted. Do not
  // sample pixels or depend on an album image or a particular skin plugin.
  function followHostTheme(panel) {
    let last='';
    const parse=value=>{
      if(!/^rgba?\(/.test(value))return null;
      const c=value.match(/[\d.]+/g)?.map(Number);
      return c?.length>=3 && (c.length===3||c[3]>.08)?c.slice(0,3):null;
    };
    const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
    const white=[255,255,255],black=[0,0,0];
    const contrast=c=>Math.max(...c)-Math.min(...c);
    const rgb=c=>'rgb('+c.join(',')+')';
    const probe=el('span','');
    probe.hidden=true;panel.append(probe);
    return ()=>{
      if(!panel.isConnected)return;
      let base,tint;
      for(let node=panel.parentElement;node;node=node.parentElement){
        const style=getComputedStyle(node);
        const stops=style.backgroundImage.match(/rgba?\([^)]+\)/g)||[];
        const colors=stops.map(parse).filter(Boolean);
        const bg=parse(style.backgroundColor);
        base??=bg||colors[colors.length-1];
        if(bg)colors.push(bg);
        tint??=colors.find(c=>contrast(c)>14);
        if(base&&tint)break;
      }
      {
        const host=getComputedStyle(panel);
        for(const name of ['--cover-color','--album-color','--theme-color','--mdc-theme-primary','--primary-color']){
          if(tint && name!=='--cover-color' && name!=='--album-color')break;
          let value=host.getPropertyValue(name).trim();
          if(!value)continue;
          if(/^[\d., ]+$/.test(value))value='rgb('+value+')';
          if(!CSS.supports('color',value))continue;
          probe.style.color=value;
          const candidate=parse(getComputedStyle(probe).color);
          if(candidate){tint=candidate;break;}
        }
      }
      base??=window.matchMedia?.('(prefers-color-scheme: light)').matches?[245,245,245]:[25,25,27];
      tint??=base;
      const key=base+'|'+tint;
      if(key===last)return;
      last=key;
      const light=base[0]*.299+base[1]*.587+base[2]*.114>150;
      const ink=light?black:white,paper=light?white:black;
      const dominant=Math.max(1,...tint),hue=tint.map(x=>255*x/dominant);
      const card=mix(mix(base,paper,.28),hue,light ? .08 : .065);
      const colors={ink:mix(card,ink,.93),card,field:mix(card,ink,.105),
        border:mix(card,ink,.22),accent:mix(hue,ink,light ? .63 : .58),
        canvas:mix(black,hue,.105),paper:mix(white,hue,.105)};
      for(const [name,c] of Object.entries(colors))panel.style.setProperty('--fc-'+name,rgb(c));
      panel.style.colorScheme=light?'light':'dark';
    };
  }

  const styleText = `
  .fc-panel{font-family:'Microsoft YaHei UI','Microsoft YaHei',system-ui,sans-serif;color:var(--fc-ink,#e4e7ef);padding:12px 8px 24px;max-width:930px}
  .fc-panel *{box-sizing:border-box}
  .fc-panel :is(button,select,option,input,textarea,a,summary,h2,h3,label,small){font-family:inherit;accent-color:var(--fc-accent)}
  .fc-panel :is(textarea,input[type=text]){border:1px solid var(--fc-border);background:var(--fc-field);color:inherit;border-radius:6px;padding:7px}
  .fc-panel :is(.fc-demo-wrap,.fc-btn,.fc-update,.fc-settings-section,.fc-preview-surface,select){transition:background-color .32s,color .32s,border-color .32s}
  .fc-panel .fc-btn:hover{border-color:var(--fc-accent)}
  .fc-intro{opacity:.78;line-height:1.65;margin:7px 0 18px;font-size:13px}
  .fc-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}
  .fc-update{margin:8px 0 16px;padding:13px 15px;border:1px solid var(--fc-border);border-radius:10px;background:var(--fc-card)}
  .fc-update-title{font-weight:700;font-size:14px;margin-bottom:5px}
  .fc-update-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:9px}
  .fc-update-link{text-decoration:none;display:inline-block}
  .fc-update-link[hidden]{display:none!important}
  .fc-btn:disabled{cursor:wait;opacity:.6}
  .fc-btn{cursor:pointer;background:var(--fc-field);border:1px solid var(--fc-border);border-radius:8px;color:inherit;padding:7px 12px;font:inherit;font-size:13px}
  .fc-btn:focus-visible,.fc-control input:focus-visible,.fc-control select:focus-visible{outline:2px solid var(--fc-accent)}
  .fc-status{font-size:12px;opacity:.8;line-height:1.6;min-height:20px}
  .fc-demo-wrap{overflow:hidden;background:var(--fc-card);border:1px solid var(--fc-border);border-radius:14px;padding:12px;margin-bottom:18px}
  .fc-stage{position:relative;overflow:hidden;margin:0 auto;width:100%;height:160px;--fc-pitch:63px;--fc-shadow:3px;--fc-color:#fff;--fc-next:#bdc3d1;--fc-highlight:#fff;--fc-stroke:1px;--fc-stroke-color:#262c35;--fc-align:center}
  .fc-stage.fc-rolling{clip-path:inset(32px 0 0 0)}
  .fc-track{position:absolute;top:32px;left:0;width:100%;transform:translate3d(0,0,0);will-change:transform}
  .fc-track.fc-no-anim,.fc-track.fc-no-anim .fc-line{transition:none!important;animation:none!important}
  /* Keep glyphs flat; a shadow on the row is inherited by every scan layer. */
  .fc-line{height:var(--fc-pitch);display:flex;align-items:center;justify-content:var(--fc-justify);text-align:var(--fc-align);overflow:visible;white-space:nowrap;font-size:var(--fc-font-size);font-weight:var(--fc-weight);line-height:1.25;-webkit-text-stroke:0 transparent;transform-origin:var(--fc-origin) center;transition:transform var(--fc-roll-ms,300ms) cubic-bezier(0.22,0.72,0.24,1),opacity var(--fc-roll-ms,300ms) cubic-bezier(0.22,0.72,0.24,1),color var(--fc-roll-ms,300ms) ease}
  /* TBL original layer hierarchy: 90% primary × .98, 70% translated ×1,
     60% next × .72. No additional row opacity for translations. */
  .fc-line-primary{color:var(--fc-color);opacity:.98;transform:scale(1)}
  .fc-line-translation{font-size:calc(var(--fc-font-size) - var(--fc-delta));color:var(--fc-translation);opacity:1;transform:none}
  .fc-line-translation.fc-translation-placeholder{opacity:.55}
  .fc-line.fc-pair-leaving{opacity:.16;transform:scale(.978)}
  .fc-line-primary.fc-leaving{opacity:.16;transform:scale(.972)}
  .fc-line-secondary{font-size:calc(var(--fc-font-size) - var(--fc-delta));color:var(--fc-next);opacity:.72;transform:none}
  .fc-line-secondary.fc-promoting{font-size:var(--fc-font-size);color:var(--fc-color);opacity:.98;transform:scale(1)}
  .fc-line-secondary.fc-incoming{opacity:0}
  @keyframes fc-focus-in{
    from{filter:blur(var(--fc-focus-radius))}
    75%,to{filter:blur(0)}
  }
  .fc-translation-placeholder{--fc-exit-opacity:.55}
  @keyframes fc-focus-out{
    from{filter:blur(0);opacity:var(--fc-exit-opacity,.98)}
    to{filter:blur(var(--fc-exit-radius));opacity:0}
  }
  @media (prefers-reduced-motion:no-preference){
    .fc-roll-blur .fc-line:nth-child(n+3){filter:blur(var(--fc-focus-radius))}
    .fc-roll-blur .fc-track.fc-reverse .fc-line:nth-child(n+3){filter:none}
    .fc-roll-blur .fc-reverse .fc-line.fc-above{filter:blur(var(--fc-focus-radius))}
    .fc-roll-blur.fc-rolling .fc-line.fc-focusing{
      animation:fc-focus-in var(--fc-roll-ms) ease-out both
    }
    .fc-roll-blur.fc-rolling .fc-line:is(.fc-leaving,.fc-pair-leaving){
      animation:fc-focus-out var(--fc-roll-ms) cubic-bezier(.12,.72,.24,1) both
    }
  }
  /* Keep the glow's blur inside the clipping box. Negative margins preserve
     the glyph position; the stage still clips the offscreen rolling rows. */
  .fc-text-box{position:relative;display:block;width:max-content;flex:none;padding:32px;margin:-32px;box-sizing:content-box;white-space:nowrap}
  /* Only the overflow row gets a stationary feather. All glyph layers
     translate together inside it, without animating a mask per frame. */
  .fc-line.fc-wide{justify-content:flex-start;mask-clip:no-clip;mask-size:100% calc(100% + 1em);mask-position:center;mask-repeat:no-repeat;
    mask-image:linear-gradient(to right,
      transparent calc(var(--fc-pad-left) - var(--fc-gutter)),#000 var(--fc-pad-left),
      #000 calc(100% - var(--fc-pad-right)),transparent calc(100% - var(--fc-pad-right) + var(--fc-gutter)))}
  .fc-line.fc-wide .fc-text-box{transform:translate3d(var(--fc-scroll,0px),0,0)}
  /* TBL uses block .line-text layers. Clip/mask is unreliable on non-replaced
     inline spans, so keep FC's base and scan layers as real block boxes. */
  /* Extend the paint area for descenders without moving the baseline or changing row pitch. */
  .fc-text-base,.fc-text-highlight,.fc-text-feather,.fc-halo-source{padding-block:.22em;margin-block:-.22em}
  .fc-text-base{display:block;white-space:pre;overflow:hidden}
  .fc-halo{position:absolute;inset:32px;white-space:pre;opacity:0;pointer-events:none;transition:opacity var(--fc-fade) ease,filter var(--fc-fade) ease}
  .fc-text-highlight,.fc-text-feather{overflow:hidden}
  .fc-text-box{isolation:isolate}
  /* The halo shares the full glyph width, including during horizontal travel. */
  .fc-halo{z-index:-1;color:rgb(var(--fc-glow-rgb));text-shadow:none}
  .fc-near{filter:blur(calc(var(--fc-glow-blur) * .5))}
  .fc-far{filter:blur(calc(var(--fc-glow-wide) * .5))}
  /* Clip only the light source to the sung prefix. Its parent supplies
     the diffusion, so the moving edge stays soft and the scan stays sharp. */
  .fc-halo{overflow:visible}
  .fc-halo-source{display:block;overflow:hidden;white-space:pre}
  .fc-follow-scan .fc-halo-source{clip-path:inset(0 calc(100% - var(--fc-progress,0%)) 0 0)}
  .fc-chorus-glow :is(.fc-line-primary,.fc-promoting) .fc-near{opacity:var(--fc-glow-alpha)}
  .fc-chorus-glow :is(.fc-line-primary,.fc-promoting) .fc-far{opacity:var(--fc-glow-far-alpha)}
  .fc-line{box-sizing:border-box;padding:0 var(--fc-pad-right,var(--fc-right,32px)) 0 var(--fc-pad-left,var(--fc-left,32px))}
  .fc-text-base{position:relative}
  @property --fc-word-fill{syntax:"<percentage>";inherits:true;initial-value:0%}
  .fc-word-smooth{transition:--fc-word-fill 90ms linear}
  @media(prefers-reduced-motion:reduce){.fc-word-smooth{transition:none}}
  /* Paint the two-sided feather on the glyphs without an animated GPU mask. */
  @supports (background-clip:text) or (-webkit-background-clip:text){
    .fc-text-box.fc-word-fill .fc-text-highlight{
      --edge:min(.12em,var(--fc-word-fill),calc(100% - var(--fc-word-fill)));
      clip-path:none;text-shadow:none;color:transparent;-webkit-text-fill-color:transparent;
      background:linear-gradient(to right,var(--fc-highlight) calc(var(--fc-word-fill) - var(--edge)),transparent calc(var(--fc-word-fill) + var(--edge)));
      background-clip:text;-webkit-background-clip:text;opacity:.75}
    .fc-stage.fc-album-edge .fc-text-box.fc-word-fill{
      --center:calc(var(--fc-word-fill) + var(--fc-shift,0em));
      --left:calc(var(--center) - .72em);
      --peak:calc(var(--center) + .288em);
      --right:calc(var(--center) + .72em)}
    .fc-stage.fc-album-edge .fc-text-box.fc-word-fill .fc-text-highlight{
      background-image:linear-gradient(to right,var(--fc-highlight) var(--left),var(--fc-album) var(--peak),transparent var(--right))}
    .fc-album-light{display:none}
    .fc-stage.fc-album-edge .fc-word-fill .fc-album-light{
      display:block;position:absolute;inset:32px;padding-block:.22em;margin-block:-.22em;
      white-space:pre;pointer-events:none;color:transparent;text-shadow:none;
      background:linear-gradient(to right,transparent var(--left),var(--light-color,var(--fc-album)) var(--peak),transparent var(--right));
      background-clip:text;-webkit-background-clip:text;opacity:calc(var(--fc-gain,0) * var(--power))}
    .fc-album-outer{--power:.95;filter:blur(3px)}
    .fc-album-inner{--power:.7;filter:blur(1.08px)}
    .fc-album-core{--power:.55;--light-color:white}
    .fc-stage .fc-text-box.fc-word-fill .fc-text-feather{display:none}
  }
  /* TBL word-scanning: unplayed text is the 60%-alpha secondary color.
     The 90%-alpha played segment is a separate clipped/masked layer.
     Without scanning enabled, retain the normal 90%-alpha primary color. */
  .fc-stage.fc-scan-enabled .fc-line-primary .fc-text-base{color:var(--fc-next)}
  /* Keep the unplayed glyphs at their next-line color throughout promotion.
     The clipped progress layer alone becomes bright; otherwise the whole row
     flashes primary before draw() changes it to the scan-enabled base color. */
  .fc-stage.fc-scan-enabled .fc-line-secondary.fc-promoting .fc-text-base{color:var(--fc-next)}
  .fc-text-highlight{display:block;position:absolute;inset:32px;color:var(--fc-highlight);pointer-events:none;clip-path:inset(0 calc(100% - var(--fc-progress,0%)) 0 0);white-space:pre}
  /* Keep the sung portion luminous even when NetEase has no chorus data.
     The static glyph shadow follows the existing scan clip, never the base. */
  .fc-scan-light .fc-text-highlight{text-shadow:0 0 var(--fc-glow-blur) rgba(var(--fc-glow-rgb),var(--fc-scan-alpha));overflow:clip;overflow-clip-margin:12px;clip-path:inset(-12px calc(100% - var(--fc-progress,0%)) -12px -12px)}
  .fc-text-feather{display:none;position:absolute;inset:32px;pointer-events:none;white-space:pre}
  /* Keep the played glyphs fully bright; paint only a narrow soft tail past
     the clip edge. The text paint path avoids animated mask-image on WebView2. */
  @supports (-webkit-background-clip:text){
    .fc-text-box.fc-feather-active .fc-text-feather{display:block;color:transparent;-webkit-text-fill-color:transparent;background:linear-gradient(to right,transparent 0,transparent var(--fc-progress,0%),var(--fc-highlight) var(--fc-progress,0%),transparent calc(var(--fc-progress,0%) + 0.12em),transparent 100%);background-clip:text;-webkit-background-clip:text}
  }
  .fc-stage:not(.fc-scan-enabled) .fc-text-highlight,.fc-stage:not(.fc-scan-enabled) .fc-text-feather{display:none}
  /* The word scan uses the same glyph overlay as the line scan. */
  .fc-word{display:inline-block;position:relative;white-space:pre;vertical-align:baseline}
  .fc-word-base{white-space:pre}
  .fc-word-highlight{position:absolute;inset:0;white-space:pre;color:var(--fc-highlight);pointer-events:none;clip-path:inset(0 calc(100% - var(--fc-word-progress,0%)) 0 0)}
  .fc-stage.fc-no-motion .fc-text-highlight,.fc-stage.fc-no-motion .fc-word-highlight{transition:none}
  /* rAF drives high-frequency YRC scanning; CSS transitions would restart every frame and lag. */
  .fc-preview-header{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
  .fc-editor-select{border:0;background:var(--fc-field);color:inherit;border-radius:8px;padding:8px 12px;font-size:15px;font-weight:600}
  .fc-preview-header .fc-control{margin-left:auto;flex-direction:row;align-items:center}
  .fc-preview-surface{background:var(--fc-canvas);border-radius:10px;padding:4px 0 18px;margin-bottom:10px}
  .fc-preview-surface.fc-paper{background:var(--fc-paper)}
  .fc-demo-wrap .fc-editor{padding:14px 4px 4px;border:0;border-top:1px solid var(--fc-border);border-radius:0;background:none;margin:10px 0 0}
  .fc-editor[hidden],.fc-editor .fc-group-heading{display:none!important}
  .fc-editor .fc-control{display:grid;grid-template-columns:1fr auto;align-content:center;gap:6px}
  .fc-editor .fc-control small{grid-column:2;grid-row:1;color:var(--fc-accent);font-size:13px;font-variant-numeric:tabular-nums}
  .fc-editor .fc-control :is(select,input[type=range]){grid-column:1/-1;grid-row:2;min-width:0;width:100%}
  .fc-editor .fc-control input[type=checkbox]{grid-column:2;grid-row:1}
  .fc-control small:empty{display:none}
  .fc-editor .fc-control select{border-color:var(--fc-border);border-radius:7px;padding:0 8px}
  .fc-group-heading{font-size:16px;font-weight:700;margin:0 0 5px;color:inherit}
  .fc-settings-section{margin:16px 0;padding:16px 18px;border:1px solid var(--fc-border);border-radius:12px;background:var(--fc-card)}
  .fc-section-desc{font-size:12px;line-height:1.55;opacity:.72;margin:0 0 15px}
  .fc-settings-section .fc-form-grid{margin-top:12px}
  .fc-advanced{margin:18px 0;padding:12px 16px;border:1px solid var(--fc-border);border-radius:10px}
  .fc-advanced summary{cursor:pointer;font-size:13px;font-weight:600}
  .fc-mini{font-size:12px;opacity:.76;line-height:1.6}
  .fc-control select{max-width:100%}
  .fc-form-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:13px 18px}
  .fc-control{display:flex;flex-direction:column;gap:7px;font-size:13px}
  .fc-control small{font-size:11px;opacity:.68}
  .fc-control input[type=range]{width:100%;accent-color:var(--fc-accent)}
  .fc-control input[type=color]{width:66px;height:28px;border:0;background:none}
  .fc-control select{height:32px;background:var(--fc-field);color:inherit;border:1px solid var(--fc-border);border-radius:5px;padding:4px}
  .fc-control input[type=checkbox]{margin-right:8px}
  .fc-hint{font-size:12px;opacity:.67;line-height:1.6;margin-top:20px}
  .fc-panel [hidden]{display:none!important}
  .fc-panel .fc-nav{display:flex;gap:6px;flex-wrap:wrap;padding:6px 0 12px;margin:12px 0;border-bottom:1px solid var(--fc-border)}
  .fc-nav button{font:inherit;font-weight:600;background:none;color:inherit;border:none;border-radius:8px;padding:8px 14px;cursor:pointer}
  .fc-nav button[aria-pressed=true]{background:var(--fc-field);color:var(--fc-accent)}
  .fc-panel .fc-settings-section,.fc-panel .fc-demo-wrap,.fc-panel .fc-advanced,.fc-panel .fc-update{background:transparent;border:0;padding:4px 0;margin:12px 0}
  .fc-panel .fc-form-grid{grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:18px 22px}
  .fc-panel .fc-control{min-width:0;display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:7px}
  .fc-panel .fc-control :is(select,input[type=text],input[type=range]){grid-column:1/-1;grid-row:2;width:100%;min-width:0;box-sizing:border-box;border-radius:8px}
  .fc-panel .fc-control small{grid-column:2;grid-row:1;opacity:1}
  .fc-panel .fc-number{width:68px;color:inherit;background:var(--fc-field);font:inherit;font-size:13px;border:1px solid var(--fc-border);border-radius:7px;padding:4px 6px}
  .fc-panel input[type=checkbox]{appearance:none;width:36px;height:21px;border-radius:15px;background:var(--fc-border);cursor:pointer;margin:0;padding:3px;box-sizing:border-box}
  .fc-panel input[type=checkbox]:before{content:"";display:block;background:var(--fc-ink);width:15px;height:15px;border-radius:50%;transition:transform .15s}
  .fc-panel input[type=checkbox]:checked{background:var(--fc-accent)}
  .fc-panel input[type=checkbox]:checked:before{transform:translateX(15px);background:var(--fc-card)}
  .fc-panel .fc-disabled,.fc-panel select:disabled{opacity:.5}
  .fc-panel .fc-preview-header .fc-control{display:flex;flex-direction:row}
  .fc-panel .fc-preview-header .fc-control input{flex-shrink:0}
  .fc-panel .fc-tools,.fc-panel .fc-preview-header{flex-wrap:wrap;gap:8px}
  .fc-panel .fc-btn,.fc-panel select{border-radius:8px;min-height:36px;max-width:100%}
  .fc-panel textarea{max-width:100%;box-sizing:border-box}
  .fc-panel .fc-hint{overflow-wrap:anywhere}
  @media(prefers-reduced-motion:reduce){.fc-track{transition:none!important}}
  `;
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // Two visually stable lyric rows with an offscreen third row for the incoming line.
  // Adapted from TaskbarLyrics' separation of roll transitions and progress patches.
  class RollingView {
    constructor(stage) {
      this.stage = stage;
      this.track = el('div', 'fc-track'); stage.append(this.track);
      this.rows = [0, 1, 2, 3].map(() => el('div', 'fc-line'));
      this.rows.forEach(node => this.track.append(node));
      this.scanRows = [null, null, null, null];
      this.lines = []; this.index = null; this.settings = null;
      this.busy = false; this.pending = null; this.pairMode=false;
      this.timer = null; this.generation = 0; this.lastPosition = 0;
      this.presentation = new window.taskbarLyricsPresentation.PresentationCoordinator();
      this.renderTrackId = 0;
      this.glowActive = false;
      if(typeof ResizeObserver!=='undefined'){
        this.resize=new ResizeObserver(()=>this.fitRows());
        this.resize.observe(stage);
        for(const row of this.rows)this.resize.observe(row,{box:'border-box'});
      }
    }
    applySettings(s) {
      const old=this.settings;
      const glowKeys=['rollBlur','glowMode','chorusGlowEnabled','chorusGlowIntensity','chorusGlowStyle','glowNear','glowFar','glowAlpha','glowOuter','glowMs'];
      const glowOnly=old && glowKeys.some(key=>old[key]!==s[key]) &&
        Object.keys(s).every(key=>glowKeys.includes(key)||old[key]===s[key]);
      this.settings = s;
      this.stage.classList.toggle("fc-roll-blur",s.rollBlur);
      this.applyGlowSettings(s);
      if(glowOnly)return; // preserve live rows and an in-flight roll while editing glow
      this.pairMode = Boolean(s.showTranslation && this.lines.some(line=>String(line?.translation||'').trim()));
      // Use fixed row boxes: font difference is only a visual scale.
      const layout=Core.geometry(s);this.pitch=layout.pitch;
      const v = this.stage.style;
      v.setProperty('--fc-pitch', this.pitch + 'px');
      v.setProperty('--fc-toolbar-gap',s.toolbarGap+'px');
      v.setProperty('--fc-delta',layout.delta+'px');
      v.setProperty('--fc-justify',({left:'flex-start',right:'flex-end',center:'center'})[s.align]);
      v.setProperty('--fc-font-size', s.fontSize + 'px');
      v.setProperty('--fc-secondary-scale',String((s.fontSize-layout.delta)/s.fontSize));
      v.setProperty('--fc-roll-ms',(300/s.animationSpeed)+'ms');
      v.setProperty('--fc-focus-radius',Math.min(4,s.fontSize*.09)+'px');
      v.setProperty('--fc-exit-radius',Math.min(6,s.fontSize*.16)+'px');
      v.setProperty('--fc-weight', String(s.fontWeight));
      // The lyric window is transparent: the WebView theme says nothing about
      // the desktop behind it. Keep the automatic foreground bright.
      const palette=Core.lyricPalette(s.debug&&s.backdrop==='light'?'dark':s.foregroundMode,false);
      v.setProperty('--fc-color', palette.primary);
      v.setProperty('--fc-translation', palette.translation);
      v.setProperty('--fc-next', palette.secondary);
      v.setProperty('--fc-highlight', palette.scan);
      // Legacy stroke/shadow settings remain in config for compatibility.
      v.setProperty('--fc-align', s.align);
      v.setProperty('--fc-origin',({left:'var(--fc-left,32px)',center:'50%',right:'calc(100% - var(--fc-right,32px))'})[s.align]);
      v.fontFamily = s.font;
      v.height = (this.pitch * 2 + 32) + 'px'; // top glow gutter; row 3 stays clipped
      v.maxWidth = s.width + 'px';
      this.stage.classList.toggle('fc-no-motion', !s.enableWordScan);
      this.stage.classList.toggle('fc-scan-enabled',Boolean(s.enableWordScan));
      this.cancelTransition();
      if (this.index !== null) {
        this.draw();
        this.renderScan(Core.lineProgress(this.lines, this.index, this.lastPosition), this.lastPosition, this.scanRows[0]);
      }
    }
    applyGlowSettings(s) {
      const v=this.stage.style;
      const factor=s.chorusGlowStyle==='standard'?1.5:1;
      const radius=s.glowNear*factor;
      v.setProperty('--fc-fade',s.glowMs+'ms');
      const alpha=Math.min(.85,Math.sqrt(s.chorusGlowIntensity/100)*.85*
        ({soft:.8,standard:1}[s.chorusGlowStyle]||.8));
      v.setProperty('--fc-glow-rgb',(s.debug&&s.backdrop==='light'||s.foregroundMode==='dark')?'17,24,39':'255,255,255');
      v.setProperty('--fc-glow-blur',radius+'px');
      v.setProperty('--fc-glow-wide',Math.min(24,s.glowFar*factor)+'px');
      this.stage.classList.toggle('fc-follow-scan',s.glowMode!=='line');
      this.stage.classList.toggle('fc-scan-light',Boolean(s.chorusGlowEnabled&&s.enableWordScan&&s.chorusGlowIntensity>0));
      v.setProperty('--fc-scan-alpha',String(Math.min(.85,alpha*s.glowAlpha/52)));
      v.setProperty('--fc-glow-alpha',String(Math.min(1,alpha*s.glowAlpha/44)));
      v.setProperty('--fc-glow-far-alpha',String(Math.min(1,alpha*s.glowOuter/36)));
      if(!(s.debug&&s.forceGlow) && (!s.chorusGlowEnabled || !s.enableWordScan || s.chorusGlowIntensity<=0))
        this.setGlow(false);
    }
    setTint(tint){
      if(this.tint===tint)return;
      this.tint=tint;
      const active=/^#[0-9a-f]{6}$/i.test(tint);
      this.stage.classList.toggle('fc-album-edge',active);
      if(active)this.stage.style.setProperty('--fc-album',tint);
    }
    setLines(lines, upgrading=false) {
      if (this.lines === lines) return;
      if(!upgrading)this.setGlow(false);
      this.lines = Array.isArray(lines) ? lines : [];
      ++this.renderTrackId;
      this.cancelTransition(); this.index = null;
      if(this.settings)this.pairMode=Boolean(this.settings.showTranslation && this.lines.some(line=>String(line?.translation||'').trim()));
    }
    cancelTransition() {
      ++this.generation;
      this.presentation.cancelTransition();
      clearTimeout(this.timer); this.timer = null;
      this.busy = false; this.pending = null;
      this.track.style.transition = 'none';
      this.track.style.transform = 'translate3d(0,0,0)';
      this.stage.classList.remove('fc-rolling');
      this.track.classList.remove('fc-reverse','fc-no-anim');
      this.rows.forEach(r=>{r.classList.remove('fc-leaving','fc-promoting','fc-pair-leaving','fc-focusing','fc-above');r.style.fontSize='';r.style.transform='';});
    }
    renderRow(rowIndex, lineIndex, translation=false) {
      const r=this.rows[rowIndex],line=this.lines[lineIndex];
      const primary=rowIndex===0 || (this.pairMode && rowIndex===2);
      const missingTranslation=translation&&!String(line?.translation||'').trim();
      r.style.fontSize='';r.style.transform='';
      r.className='fc-line '+(translation?'fc-line-translation'+(missingTranslation?' fc-translation-placeholder':''):
        primary?'fc-line-primary':'fc-line-secondary');
      if(r.firstChild)this.resize?.unobserve(r.firstChild);
      r.replaceChildren();
      const box=el('div','fc-text-box');
      const content=translation
        ? (missingTranslation?'…':String(line.translation).trim())
        : String(line?.text|| (rowIndex===0?'暂无歌词':' '));
      box.append(el('span','fc-text-base',content));
      if(!translation)box.append(el('span','fc-text-highlight',content),el('span','fc-text-feather',content));
      if(!translation)for(const layer of ['near','far']){
        const halo=el('span','fc-halo fc-'+layer);
        halo.append(el('span','fc-halo-source',content));
        halo.setAttribute?.('aria-hidden','true');box.append(halo);
      }
      const timed=!translation&&Core.wordScanProgress(line,line?.time??0)!==null;
      if(timed && this.settings.albumEdge && this.settings.lyricsPriority==='word'){
        for(const part of ['outer','inner','core']){
          const light=el('span','fc-album-light fc-album-'+part,content);
          light.setAttribute?.('aria-hidden','true');box.append(light);
        }
      }
      this.scanRows[rowIndex]=translation?null:{mode:timed?'yrc':'lrc',node:box,lineIndex};
      r.append(box);
      r.fcLineIndex=lineIndex;
      this.resize?.observe(box);
    }
    fitRows(){
      if(!this.settings||!this.stage.clientWidth)return;
      const width=this.stage.clientWidth,align=this.settings.align;
      const style=getComputedStyle(this.stage);
      const left=parseFloat(style.getPropertyValue('--fc-left')||'32');
      const right=parseFloat(style.getPropertyValue('--fc-right')||'32');
      const gutter=Math.min(24,Math.max(12,this.settings.fontSize*.6),width/6);
      // Measure against the same viewport for every line. Text length
      // changes the scroll distance, never the alignment anchors.
      const start=align==='center'?gutter:left;
      const end=align==='center'?gutter:right;
      const available=Math.max(1,width-start-end);
      const widths=this.rows.map(r=>r.firstChild?.firstChild?.offsetWidth);
      this.stage.style.setProperty('--fc-pad-left',start+'px');
      this.stage.style.setProperty('--fc-pad-right',end+'px');
      this.stage.style.setProperty('--fc-gutter',gutter+'px');
      this.rows.forEach((r,i)=>{
        const text=widths[i];
        if(!Number.isFinite(text))return;
        if(this.scanRows[i])this.scanRows[i].width=text;
        const extra=Math.max(0,text-available);
        r.classList.toggle('fc-wide',extra>0);
        r.fcTravel=extra;
        this.scrollRow(r,this.lastPosition);
      });
    }
    scrollRow(row,time){
      if(!row?.fcTravel)return;
      const i=row.fcLineIndex;
      const line=this.lines[i];
      if(!line)return;
      const p=time<=line.time?0:Core.wordScanProgress(line,time)??Core.lineProgress(this.lines,i,time);
      // Tie travel directly to playback, including pauses and seeks.
      const x=(-row.fcTravel*p).toFixed(2)+'px';
      if(row.fcX!==x){row.style.setProperty('--fc-scroll',x);row.fcX=x;}
    }
    draw() {
      const index=Math.max(0,this.index??0);
      if(this.pairMode) {
        this.renderRow(0,index);
        this.renderRow(1,index,true);
        this.renderRow(2,index+1);
        this.renderRow(3,index+1,true);
      } else {
        for(let row=0;row<4;row++)this.renderRow(row,index+row);
      }
      this.fitRows();
    }
    renderScan(progress, timeMs, scan) {
      if (!scan) return;
      const line=this.lines[scan.lineIndex];
      const value=this.settings.enableWordScan
        ? (scan.mode==='yrc' ? (Core.wordScanProgress(line,timeMs) ?? 0) : progress)
        : 0;
      const bounded=Math.max(0,Math.min(1,value));
      const word=this.settings.lyricsPriority==='word' && scan.mode==='yrc' && this.settings.enableWordScan;
      if(scan.lastValue===bounded && scan.word===word && scan.tint===this.tint &&
         scan.width===scan.lastWidth && scan.playing===this.playing)return;
      scan.lastValue=bounded;scan.word=word;scan.tint=this.tint;
      scan.lastWidth=scan.width;scan.playing=this.playing;
      scan.node.classList.toggle('fc-word-fill',word);
      if(word){
        const delta=bounded-scan.previous;
        const smooth=this.playing && bounded>0 && bounded<1 && delta>=-.02 && delta<=.35;
        scan.node.classList.toggle('fc-word-smooth',Boolean(smooth));
        scan.node.style.setProperty('--fc-word-fill',(bounded*100).toFixed(3)+'%');
        if(this.settings.albumEdge && this.tint){
          const edge=Math.min(.28,1.296*this.settings.fontSize/Math.max(1,scan.width||1));
          const smoothStep=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
          const enter=smoothStep(1-bounded/edge),exit=smoothStep(1-(1-bounded)/edge);
          scan.node.style.setProperty('--fc-shift',(.72*(exit-enter))+'em');
          scan.node.style.setProperty('--fc-gain',String(.75*(1-enter)*(1-exit)));
        }
        scan.previous=bounded;
      }else if(scan.previous!==undefined){
        scan.node.classList.remove('fc-word-smooth');
        scan.previous=undefined;
      }
      scan.node.style.setProperty('--fc-progress',(bounded*100).toFixed(3) + '%');
      scan.node.classList.toggle('fc-feather-active',bounded>0 && bounded<1);
    }
    setGlow(active) {
      if(this.glowActive===active)return;
      this.glowActive=active;
      this.stage.classList.toggle('fc-chorus-glow',active);
    }
    promote(nextIndex, ticket) {
      if (ticket !== this.generation) return;
      clearTimeout(this.timer); this.timer = null;
      this.track.classList.add('fc-no-anim');
      this.stage.classList.remove('fc-rolling');
      this.track.style.transition='none';
      this.index=nextIndex;
      this.track.style.transform='translate3d(0,0,0)';
      // Reuse the glyphs already visible during the roll. Rebuilding every
      // row here forced two layouts and briefly paused the incoming line.
      const step=this.pairMode?2:1;
      this.rows=[...this.rows.slice(step),...this.rows.slice(0,step)];
      this.scanRows=[...this.scanRows.slice(step),...this.scanRows.slice(0,step)];
      this.track.replaceChildren(...this.rows);
      if(this.pairMode){
        this.rows[0].className='fc-line fc-line-primary';
        this.rows[1].className='fc-line fc-line-translation'+
          (String(this.lines[nextIndex]?.translation||'').trim()?'':' fc-translation-placeholder');
        this.renderRow(2,nextIndex+1);
        this.renderRow(3,nextIndex+1,true);
      }else{
        this.rows[0].className='fc-line fc-line-primary';
        this.rows[0].style.fontSize='';this.rows[0].style.transform='';
        this.rows[1].className='fc-line fc-line-secondary';
        this.rows[2].className='fc-line fc-line-secondary';
        this.renderRow(3,nextIndex+3);
      }
      this.renderScan(Core.lineProgress(this.lines,nextIndex,this.lastPosition),
        this.lastPosition,this.scanRows[0]);
      void this.track.offsetHeight;
      this.track.classList.remove('fc-no-anim');
      this.fitRows();
      this.busy=false;
      const pending=this.pending;this.pending=null;
      if(pending)this.update(pending.index,pending.progress,pending.timeMs,pending.chorusActive);
    }
    frameAt(index, progress, timeMs) {
      const safe=Math.max(0,index);
      return {
        scene:'lyrics',layout:this.pairMode?'translationPair':'single',
        trackId:String(this.renderTrackId),
        currentLineIndex:safe,
        current:this.lines[safe]?.text||'',
        next:this.lines[safe+1]?.text||'',
        currentTranslation:this.pairMode?this.lines[safe]?.translation||'':'',
        nextTranslation:this.pairMode?this.lines[safe+1]?.translation||'':'',
        progress,
        wordScanProgress:Core.wordScanProgress(this.lines[safe],timeMs),
        isPlaying:true
      };
    }
    update(index, progress, timeMs, chorusActive=false) {
      this.setGlow(Boolean((this.settings?.debug && this.settings.forceGlow) || chorusActive && this.settings?.chorusGlowEnabled &&
        this.settings?.enableWordScan && this.settings?.chorusGlowIntensity>0));
      if(this.stage.style.opacity!=='1')this.stage.style.opacity='1';
      this.lastPosition=timeMs;
      for(const row of this.rows){
        if(row.fcTravel && row.fcLineIndex===index)this.scrollRow(row,timeMs);
      }
      if (index<0) {index=0;progress=0;}
      if(!this.busy && index===this.index){
        this.renderScan(progress,timeMs,this.scanRows[0]);return;
      }
      const target=this.frameAt(index,progress,timeMs);
      if (this.index === null) {
        this.index=index;this.draw();
        this.presentation.setCurrentFrame(target);
        this.renderScan(progress,timeMs,this.scanRows[0]);return;
      }
      if (this.busy) {
        this.pending={index,progress,timeMs,chorusActive};
        if(this.track.classList.contains('fc-reverse'))this.renderScan(progress,timeMs,this.scanRows[0]);
        else if(index===this.index+1) this.renderScan(progress,timeMs,this.scanRows[this.pairMode?2:1]);
        return;
      }
      const reduced=Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      const plan=this.presentation.plan(target,{reducedMotion:reduced});
      if (index===this.index || plan.kind==='progressPatch') {
        this.presentation.setCurrentFrame(target);
        this.renderScan(progress,timeMs,this.scanRows[0]);return;
      }
      const reverse=this.settings.rollBlur && index===this.index-1;
      if ((!reverse && index!==this.index+1) || reduced || !['singleRoll','translationPairRoll'].includes(plan.kind)) {
        this.cancelTransition();this.index=index;this.draw();
        this.presentation.setCurrentFrame(target);
        this.renderScan(progress,timeMs,this.scanRows[0]);return;
      }
      this.busy=true;
      const ticket=++this.generation;
      const duration=Math.min(plan.durationMs,300)/this.settings.animationSpeed;
      this.stage.style.setProperty('--fc-roll-ms',duration+'ms');
      const distance=this.pairMode?this.pitch*2:this.pitch;
      const shifted='translate3d(0,-'+distance+'px,0)';
      if(!reverse)this.renderScan(progress,timeMs,this.scanRows[this.pairMode?2:1]);
      // TBL's coordinator owns the transitionend listener, rAF and fallback.
      // A completed row becomes the current row without rebuilding its glyphs.
      this.presentation.beginTransition(plan,{
        start: ctx => {
          this.stage.classList.add('fc-rolling');
          // Commit the scaled start frame without animating into it. TBL does
          // this before enabling the promotion transition.
          this.track.classList.add('fc-no-anim');
          this.track.style.transition='none';
          this.track.style.transform=reverse?shifted:'translate3d(0,0,0)';
          if(reverse){
            // Prepend the preceding line above the clipped viewport. Keep the
            // shared middle row in focus as the track returns downwards.
            this.track.classList.add('fc-reverse');
            this.index=index;this.draw();
            this.renderScan(progress,timeMs,this.scanRows[0]);
            this.rows[0].classList.add('fc-above');
            if(this.pairMode)this.rows[1].classList.add('fc-above');
            else this.rows[1].classList.add('fc-promoting');
          }
          this.rows[0].classList.remove('fc-leaving','fc-pair-leaving');
          if(this.pairMode)this.rows[1].classList.remove('fc-pair-leaving');
          else if(!reverse){
            // TBL measures the next row at its smaller real font size, then
            // switches to primary metrics before animating only the scale.
            this.rows[1].style.fontSize='var(--fc-font-size)';
            this.rows[1].style.transform='scale(var(--fc-secondary-scale))';
          }
          // Incoming second line is visible through the moving viewport,
          // exactly as in TBL; hiding it and revealing it only at the end
          // caused the next-line flash.
          this.rows[this.pairMode?3:2].classList.remove('fc-incoming');
          // Commit the starting geometry before starting the transform.
          void this.track.offsetHeight;
          this.track.classList.remove('fc-no-anim');
          this.track.style.transition='transform '+duration+'ms cubic-bezier(0.22,0.72,0.24,1)';
          const finish=()=>{if(ctx.isCurrent())ctx.finish();};
          ctx.listenTransitionEnd(this.track,e=>{
            if(e.target===this.track && e.propertyName==='transform')finish();
          });
          ctx.scheduleFallback(finish,duration+90);
          ctx.requestFrame(()=>{
            if(ctx.isCurrent() && ticket===this.generation){
              if(reverse){
                this.rows[0].classList.add('fc-focusing');
                this.rows[2].classList.add('fc-pair-leaving');
                if(this.pairMode){
                  this.rows[1].classList.add('fc-focusing');
                  this.rows[3].classList.add('fc-pair-leaving');
                }else{
                  this.rows[1].style.transform='scale(var(--fc-secondary-scale))';
                }
                this.track.style.transform='translate3d(0,0,0)';
                return;
              }
              // Start the exit fade with the upward roll. Applying the leaving
              // class in the no-animation setup frame made the old line vanish.
              this.rows[0].classList.add(this.pairMode?'fc-pair-leaving':'fc-leaving');
              this.rows[2].classList.add('fc-focusing');
              if(this.pairMode){
                this.rows[1].classList.add('fc-pair-leaving');
                this.rows[3].classList.add('fc-focusing');
              }else{
                this.rows[1].classList.add('fc-promoting');
                this.rows[1].style.transform='';
              }
              this.track.style.transform=shifted;
            }
          });
        },
        complete:()=>{
          if(ticket!==this.generation)return;
          // Commit the completed TBL presentation frame *before* replaying the
          // latest queued update, or a fast consecutive line change can snap.
          this.presentation.setCurrentFrame(target);
          if(reverse){
            const pending=this.pending;
            this.cancelTransition();
            this.track.classList.add('fc-no-anim');
            if(!this.pairMode)this.rows[1].classList.remove('fc-promoting');
            this.fitRows();
            void this.track.offsetHeight;
            this.track.classList.remove('fc-no-anim');
            this.renderScan(progress,this.lastPosition,this.scanRows[0]);
            if(pending)this.update(pending.index,pending.progress,pending.timeMs,pending.chorusActive);
          }else this.promote(index,ticket);
        }
      });
    }
    destroy() { this.resize?.disconnect();this.cancelTransition(); this.stage.replaceChildren(); }
  }

  // BetterNCM can keep and reinsert the same settings DOM across visits.
  let unloaded=false;
  if(window.customElements && !customElements.get('floatingcloud-settings-life')){
    customElements.define('floatingcloud-settings-life',class extends HTMLElement {
      connectedCallback(){this.mount?.();}
      disconnectedCallback(){this.suspend?.();}
    });
  }
  plugin.onConfig(() => {
    const panel = el('section', 'fc-panel');
    const cleanups=[];
    let disposed=false;
    function dispose(){
      if(disposed)return;
      disposed=true;
      for(const fn of cleanups)fn();
      panels.delete(dispose);
    }
    const style = el('style');
    style.textContent = styleText + `
      .fc-panel button.fc-btn:not([hidden]),.fc-panel .fc-nav button:not([hidden]){
        display:inline-flex!important;align-items:center;justify-content:center;
        visibility:visible!important;min-height:36px;pointer-events:auto!important;
      }
      .fc-panel .fc-switch{position:relative;display:inline-block;flex:none;width:36px;height:22px;grid-column:2;grid-row:1}
      .fc-panel .fc-switch input[type=checkbox]{
        display:block!important;visibility:visible!important;opacity:0!important;
        position:absolute!important;inset:0!important;width:100%!important;height:100%!important;
        margin:0!important;pointer-events:auto!important;z-index:1;cursor:pointer;
      }
      .fc-panel .fc-switch-track{display:block;border-radius:12px;background:#737d8c;padding:3px;pointer-events:none}
      .fc-panel .fc-switch-track:after{content:"";display:block;background:white;width:16px;height:16px;border-radius:50%;transition:transform .15s}
      .fc-panel input:checked + .fc-switch-track{background:var(--fc-accent,#85bcff)}
      .fc-panel input:checked + .fc-switch-track:after{transform:translateX(14px);background:var(--fc-card,#111827)}
      .fc-panel input:focus-visible + .fc-switch-track{outline:2px solid var(--fc-accent,#85bcff);outline-offset:2px}
    `;
    panel.append(style);
    panel.append(el('h2', '', `FloatingCloud · 歌词显示 v${VERSION}`));
    const advanced=el('details','fc-advanced');
    advanced.append(el('summary','','高级设置 · 布局调试器与诊断'));
    const diagLabel=el('label','fc-control');
    diagLabel.append(el('span','','诊断模式（修改后重启网易云生效）'));
    const diagSelect=el('select');
    for(const [value,label] of [
      ['full','完整功能'],['no-preview','仅关闭设置页预览动画'],
      ['no-spectrum','仅关闭频谱采集'],['no-window','仅关闭桌面窗口通信'],
      ['no-native-lyrics','仅关闭 Native 歌词查询'],
      ['events-only','仅保留播放事件监听和基础曲目信息'],
      ['timeline-read-only','事件 + 仅读 InfLink 曲目时间轴'],
      ['lyrics-only','事件 + 仅歌词请求（不读网易云曲目状态、不启窗口）'],
      ['http-only','事件 + 仅在线歌词请求（不调用 Native、不启窗口）'],
      ['inert','仅加载插件，不启动播放监听、窗口或预览']
    ]) { const option=el('option','',label);option.value=value;diagSelect.append(option); }
    diagSelect.value=diagMode;
    diagSelect.addEventListener('change',()=>plugin.setConfig(DIAG_KEY,diagSelect.value));
    diagLabel.append(diagSelect);advanced.append(diagLabel);
    advanced.append(el('p','fc-hint','当前生效：'+diagMode+'。切换后完整退出并重启网易云。'));
    panel.append(el('div', 'fc-intro', '设置自动保存。关闭预览不会关闭桌面浮窗。'));
    // Update checks only run when settings are opened (at most once per day),
    // or when explicitly requested by the user. Never hot-replace native.dll.
    const updater = window.FloatingCloudUpdater;
    const updateArea = el('section', 'fc-update');
    updateArea.append(el('div','fc-update-title','插件版本与更新'));
    const updateStatus = el('div','fc-status','当前版本 v'+VERSION+' · 尚未检查更新');
    updateStatus.setAttribute('role','status');
    updateStatus.setAttribute('aria-live','polite');
    updateArea.append(updateStatus);
    const updateActions = el('div','fc-update-actions');
    const updateButton = el('button','fc-btn','检查更新'); updateButton.type='button';
    const releaseLink = el('a','fc-btn fc-update-link','查看新版本');
    releaseLink.href='https://github.com/YuuFong/FloatingCloud/releases';
    releaseLink.target='_blank'; releaseLink.rel='noopener noreferrer';
    releaseLink.hidden=true;
    releaseLink.addEventListener('click',event=>{
      if(typeof window.betterncm?.ncm?.openUrl !== 'function')return;
      event.preventDefault();
      try { updater.openReleaseUrl(releaseLink.href,window.betterncm); }
      catch(error) { updateStatus.textContent='无法打开浏览器：'+(error?.message||'请手动前往 GitHub Releases'); }
    });
    updateActions.append(updateButton,releaseLink);updateArea.append(updateActions);
    // Keep the preview and its controls first.
    const updateKey='update-check-v1', day=24*60*60*1000;
    const presentResult=(result)=>{
      releaseLink.hidden=true;
      if(result.updateAvailable){
        updateStatus.textContent='当前 v'+VERSION+' · 发现新版本 v'+result.latestVersion+
          (result.hasPlugin?'，可以下载安装':'，发布包暂未就绪');
        releaseLink.textContent=result.hasPlugin?'前往下载':'查看发布页';
        releaseLink.hidden=false;
      } else if(result.aheadOfRelease) {
        updateStatus.textContent='当前 v'+VERSION+' · 高于 GitHub 最新正式版 v'+result.latestVersion+'（尚未发布）';
      } else {
        updateStatus.textContent='当前 v'+VERSION+' · 已是最新正式版';
      }
    };
    let checking=false;
    const checkUpdates=async()=>{
      if(checking)return;
      if(!updater){
        updateStatus.textContent='版本检查组件未加载，请重新安装完整插件包';
        return;
      }
      checking=true;updateButton.disabled=true;
      updateStatus.textContent='正在连接 GitHub 检查更新…';
      releaseLink.hidden=true;
      const controller=new AbortController();
      cleanups.push(()=>controller.abort());
      const timeout=setTimeout(()=>controller.abort(),10000);
      try{
        const result=await updater.checkLatest(VERSION,fetch,{signal:controller.signal});
        if(!panel.isConnected)return;
        presentResult(result);
        plugin.setConfig(updateKey,{...result,checkedAt:Date.now()});
      }catch(error){
        if(!panel.isConnected)return;
        updateStatus.textContent='检查失败：'+(error?.name==='AbortError'
          ? '连接超时，请稍后再试' : (error?.message||'网络请求失败'));
      }finally{
        clearTimeout(timeout);checking=false;updateButton.disabled=false;
      }
    };
    updateButton.addEventListener('click',checkUpdates);
    const previousCheck=plugin.getConfig(updateKey,null);
    if(previousCheck?.currentVersion===VERSION && Number.isFinite(previousCheck.checkedAt) &&
       Date.now()-previousCheck.checkedAt>=0 && Date.now()-previousCheck.checkedAt<day &&
       typeof previousCheck.latestVersion==='string' && typeof previousCheck.updateAvailable==='boolean'){
      presentResult(previousCheck);
    }else {
      // Defer the optional network check; never interrupt lyrics initialization.
      setTimeout(()=>{if(panel.isConnected)void checkUpdates();},0);
    }
    const demoWrap = el('div', 'fc-demo-wrap');
    const header=el('div','fc-preview-header');
    const editor=el('select','fc-editor-select');
    editor.setAttribute('aria-label','预览调整项目');
    for(const text of ['歌词外观','副歌辉光'])editor.append(el('option','',text));
    const preview=el('div','fc-preview-surface');
    const stage = el('div', 'fc-stage');preview.append(stage);
    demoWrap.append(header,preview);
    const status = el('div', 'fc-status', '预览模式'); demoWrap.append(status);
    const tools = el('div', 'fc-tools');
    const demoButton = el('button', 'fc-btn', '当前歌曲预览'); demoButton.type = 'button';
    const resetButton = el('button', 'fc-btn', '恢复默认参数'); resetButton.type = 'button';
    const refreshButton = el('button', 'fc-btn', '重新获取当前歌词'); refreshButton.type = 'button';
    const desktopToggle=el('button','fc-btn','打开桌面浮窗');desktopToggle.type='button';
    const unlockButton=el('button','fc-btn','解除浮窗锁定');unlockButton.type='button';
    const desktopStatus=el('p','fc-status','窗口宿主状态检查中');
    desktopToggle.addEventListener('click',()=>{
      if (!desktop)return;
      if (desktop.enabled)desktop.disable();else desktop.enable();
      updateDesktopStatus();
    });
    unlockButton.addEventListener('click',()=>{desktop?.unlock();updateDesktopStatus();});
    function updateDesktopStatus(){
      const toggleText=desktop?.enabled?'关闭桌面浮窗':'打开桌面浮窗';
      if(desktopToggle.textContent!==toggleText)desktopToggle.textContent=toggleText;
      if(!advanced.open || advanced.hidden)return;
      const stored=plugin.getConfig('desktop-position-v1',null);
      const saved=Number.isInteger(stored?.x)&&Number.isInteger(stored?.y)
        ? stored.x+','+stored.y:'未存档';
      const actual=desktop?.enabled ? (desktop.call('getPosition')||'不可用') : '未显示';
      desktopStatus.textContent='桌面歌词：'+(desktop?.status()||'尚未初始化')+
        (desktop?.locked?' · 已锁定':' · 未锁定')+
        ' · 位置存档 '+saved+' · 当前窗口 '+actual+
        ' · 频谱 '+(desktop?.spectrumActive?'显示中':'未切换')+
        ' · 音频采集 '+(desktop?.spectrumCapture?'已请求':'未请求')+
        ' / '+(desktop?.spectrumCapture
          ? (desktop.call('spectrumStatus')==='available'?'设备已就绪':'音频设备尚未就绪')
          : '待命')+
        ' · 歌词 '+(live?.lines?.length||0)+'行'+
        (live?.pureMusic?'（歌词源纯音乐）':'')+
        (live?.trackInstrumental?'（网易云纯音乐标记）':'')+
        (Core.isInstrumentalRecord(live?.lines)?'（占位词+制作信息）':'');
    }
    header.append(editor,demoButton);
    const editors=[];
    const windowTools=el('section','fc-window-tools');
    tools.append(desktopToggle,unlockButton,refreshButton,resetButton);
    windowTools.append(tools);advanced.append(desktopStatus);
    panel.append(demoWrap,windowTools);
    const syncTheme=followHostTheme(panel);
    let desktopStatusTimer, mounted=false;

    const inputs = new Map(), sections=new Map();
    const configs = [
      ['__section','歌词外观','字体、颜色和桌面浮窗的基本布局'],
      ['font','字体','select',Core.FONT_OPTIONS],
      ['fontWeight','字体粗细','select',Core.WEIGHT_OPTIONS],
      ['fontSize','主行字号（px）','range',14,64,1],
      ['showTranslation','优先显示翻译','checkbox'],
      ['foregroundMode','歌词前景色','select',[
        {value:'system',label:'跟随系统'},
        {value:'light',label:'浅色歌词'},
        {value:'dark',label:'深色歌词'}
      ]],
      ['align','对齐方式','select',[{value:'left',label:'左对齐'},{value:'center',label:'居中'},{value:'right',label:'右对齐'}]],
      ['width','显示宽度','range',300,1200,10],
      ['lineGap','两行间距（px）','range',-8,40,1],
      ['enabled','启用预览','checkbox'],
      ['__section','滚动与同步','调整切换速度与歌词时间轴'],
      ['offsetMs','歌词时间偏移（ms）','range',-5000,5000,50],
      ['animationSpeed','动画速度倍率','range',.5,2,.1],
      ['enableWordScan','启用逐词或逐行高亮','checkbox'],
      ['albumEdge','专辑色高亮过渡','checkbox'],
      ['rollBlur','换行时上下边缘模糊，保留两行清晰歌词','checkbox'],
      ['__section','纯音乐频谱','自动模式下，纯音乐直接显示频谱。约 3 秒未取得歌词时暂时显示频谱，获取成功后自动恢复。'],
      ['spectrumGap','纯音乐频谱柱间距（px）','range',0,14,1],
      ['spectrumBarWidth','纯音乐频谱单柱宽度（px）','range',1,12,1],
      ['spectrumMode','频谱显示策略','select',[
        {value:'auto',label:'自动识别（默认）'},
        {value:'force-spectrum',label:'强制显示频谱（歌词误识别时）'},
        {value:'lyrics-only',label:'始终显示歌词'}
      ]]
    ];
    configs.push(
      ['__section','副歌辉光','逐词模式只让已唱部分发光。切到整行模式后，副歌期间整行发光。'],
      ['chorusGlowEnabled','启用辉光','checkbox'],
      ['glowMode','副歌发光方式','select',[{value:'progress',label:'跟随逐词'},{value:'line',label:'整行辉光'}]],
      ['chorusGlowStyle','辉光范围','select',[
        {value:'soft',label:'轻柔'},{value:'standard',label:'标准'}
      ]],
      ['chorusGlowIntensity','辉光强度','range',0,100,1],
      ...Core.layoutControls.filter(([k])=>k.startsWith('glow')).map(([k,label,,min,max])=>[k,label,'range',min,max,1])
    );
    configs.push(['__debug'],...Object.entries(Core.debugFlags).map(([k,label])=>[k,label,'checkbox']),
      ...Core.layoutControls.filter(([k])=>!k.startsWith('glow')).map(([k,label,,min,max])=>[k,label,'range',min,max,1]),
      ['backdrop','调试背景','select',['none','light','dark','gray','mixed']]);
    const debugGrid=el('div','fc-form-grid');
    advanced.append(el('h3','','布局调试器'),el('p','fc-mini','打开桌面浮窗后实时调节。字号、行距和宽度沿用上方常规设置。关闭调试模式会隐藏辅助标记并停止模拟，保留布局参数。'),debugGrid);
    const keys=[...Object.keys(Core.debugFlags),...Core.layoutControls.map(x=>x[0]),'backdrop','fontSize','lineGap','width','align','glowMode','chorusGlowStyle','chorusGlowIntensity','chorusGlowEnabled'];
    const json=el('textarea','');json.placeholder='布局 JSON';advanced.append(json);
    const report=el('span','fc-mini');
    for(const action of ['导出','复制 JSON','导入','恢复默认']){
      const btn=el('button','fc-btn',action);btn.type='button';advanced.append(btn);
      btn.onclick=async()=>{try{
        const pick=obj=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
        if(action==='导入'||action==='恢复默认'){
          setSettings(pick(action==='导入'?JSON.parse(json.value):Core.normalizeSettings({})));
          inputs.forEach(fn=>fn());
        }else{
          json.value=JSON.stringify(pick(settings),null,2);
          if(action==='复制 JSON'){json.select();await navigator.clipboard.writeText(json.value);}
        }
        report.textContent='已完成';
      }catch{report.textContent='请检查 JSON 或手动复制文本';}};
    }
    advanced.append(report);
    let grid=null;
    for (const [key, caption, type, a, b, step] of configs) {
      if(key==='__debug'){grid=debugGrid;continue;}
      if(key==='__section'){
        const section=el('section','fc-settings-section');
        sections.set(caption,section);
        section.append(el('h3','fc-group-heading',caption),el('p','fc-section-desc',type));
        grid=el('div','fc-form-grid');section.append(grid);
        if(caption==='歌词外观'||caption==='副歌辉光'){
          section.classList.add('fc-editor');
          section.hidden=editors.length>0;
          editors.push(section);demoWrap.append(section);
        }else panel.append(section);
        continue;
      }
      const label = el('label','fc-control');
      label.dataset.setting=key;
      const title = el('span', '', caption);
      const input = type === 'select' ? el('select') : el('input');
      if (type === 'select') for (const item of a) {
        const option = el('option','',typeof item === 'object' ? item.label : item);
        option.value = typeof item === 'object' ? item.value : item;
        input.append(option);
      }
      else { input.type = type; if (type === 'range') { input.min=a; input.max=b; input.step=step; } }
      const sub = el('small', '', '');
      const number=type==='range'?el('input','fc-number'):null;
      if(number){
        number.type='number';number.min=a;number.max=b;number.step=step;
        number.setAttribute('aria-label',caption+'精确值');
        number.onchange=()=>{
          if(number.value!=='' && Number.isFinite(number.valueAsNumber)){
            input.value=number.value;
            input.dispatchEvent(new Event('input'));
          }
          sync();
        };
        sub.append(number);
      }
      if(type==='checkbox')input.setAttribute('role','switch');
      const sync = () => {
        const v = settings[key];
        if (type === 'checkbox') input.checked = v;
        else input.value = v;
        if(number)number.value=v;
      };
      sync(); inputs.set(key, sync);
      input.addEventListener(type === 'range' || type === 'color' ? 'input' : 'change', () => {
        const val = type === 'checkbox' ? input.checked : (type === 'range' || key === 'fontWeight') ? Number(input.value) : input.value;
        if(key==='width' && desktop)desktop.widthAdjusting=true;
        setSettings({ [key]: val });
        // The preview/settings state is normalized synchronously, but the
        // numeric <small> label used to refresh only when the panel reopened.
        // Keep it in sync on EVERY input event, including during a drag.
        sync();
      });
      if(key==='width'){
        let guideTimeout=null;
        cleanups.push(()=>clearTimeout(guideTimeout));
        const finishWidthAdjustment=()=>{
          clearTimeout(guideTimeout);guideTimeout=null;
          if(desktop?.widthAdjusting){
            desktop.widthAdjusting=false;
            desktop.applySettings(settings);
          }
        };
        input.addEventListener('pointerdown',()=>{
          if(desktop){desktop.widthAdjusting=true;desktop.applySettings(settings);}
        });
        input.addEventListener('input',()=>{
          clearTimeout(guideTimeout);
          guideTimeout=setTimeout(finishWidthAdjustment,1100);
        });
        for(const event of ['pointerup','pointercancel','change','blur'])
          input.addEventListener(event,finishWidthAdjustment);
      }
      if(type==='checkbox'){
        const toggle=el('span','fc-switch');
        const track=el('span','fc-switch-track');
        track.setAttribute('aria-hidden','true');
        toggle.append(input,track);
        label.append(title,toggle,sub);
      }else label.append(title,input,sub);
      if(key==='enabled')header.append(label);else grid.append(label);
    }
    const sourceSection=el('section','fc-settings-section');panel.append(sourceSection);
    sourceSection.append(el('h3','fc-group-heading','歌词来源与离线使用'),
      el('p','fc-section-desc','选择检索顺序，并指定额外的本地歌词目录'));
    const ncmAutoPath=NcmPath?.getDownloadDir(window)||'';
    const offlineGrid=el('div','fc-form-grid');sourceSection.append(offlineGrid);
    const modeLabel=el('label','fc-control');
    modeLabel.append(el('span','','检索方式'));
    const modeSelect=el('select');
    const modeOptions=[
      ['online-first','在线优先 → 本地兜底（默认）'],
      ['local-first','本地优先 → 在线兜底'],
      ['local-only','仅本地歌词（不联网）']
    ];
    for(const [value,label] of modeOptions) {
      const option=el('option','',label);option.value=value;modeSelect.append(option);
    }
    modeSelect.value=settings.lyricsMode;
    modeSelect.addEventListener('change',()=>setSettings({lyricsMode:modeSelect.value}));
    modeLabel.append(modeSelect);offlineGrid.append(modeLabel);
    const priorityLabel=el('label','fc-control');
    const prioritySelect=el('select');
    for(const [value,label] of [['word','逐词歌词优先（默认）'],['netease','网易云原词优先']]){
      const option=el('option','',label);option.value=value;prioritySelect.append(option);
    }
    prioritySelect.value=settings.lyricsPriority;
    prioritySelect.addEventListener('change',()=>setSettings({lyricsPriority:prioritySelect.value}));
    priorityLabel.append(el('span','','歌词获取优先级'),prioritySelect);
    offlineGrid.append(priorityLabel);
    sourceSection.append(el('p','fc-hint','优先逐词先显示网易云歌词，找到匹配的 QQ 音乐或酷狗逐词歌词后再切换。优先网易云原词仅在网易云没有可用同步歌词时查找其他来源。仅本地模式不受影响。'));
    sourceSection.append(el('p','fc-hint',ncmAutoPath
      ? '已自动检测到网易云下载目录：'+ncmAutoPath+'（无需填写）'
      : '尚未识别网易云下载目录；仍会搜索 Windows「音乐」文件夹，可在下方补充本地目录。'));
    const rootLabel=el('label','fc-control');
    rootLabel.append(el('span','','额外音乐/歌词目录（可选，多个路径用分号分隔）'));
    const rootsInput=el('input');
    rootsInput.type='text';rootsInput.value=settings.localLyricsFolders;
    rootsInput.placeholder='D:\\Music;E:\\Downloads\\Songs';
    rootsInput.spellcheck=false;
    rootsInput.addEventListener('change',()=>setSettings({localLyricsFolders:rootsInput.value}));
    rootLabel.append(rootsInput);offlineGrid.append(rootLabel);
    sourceSection.append(el('p','fc-hint',
      '默认先检测网易云本身的下载目录，也搜索 Windows「音乐」文件夹；额外目录只在本机检索，不上传文件或路径。支持旁置 LRC/QRC/KRC 和部分音频内嵌歌词。下载目录里未必存有独立歌词文件，缺失时会继续回退。'));
    advanced.append(el('p','fc-hint','思源黑体需本机安装。YRC 可逐词高亮；普通 LRC 按整行时间平滑扫描。桌面浮窗使用 Native/WebView2，播放时间轴来自 InfLink-rs。'));
    const nav=el('nav','fc-nav');
    nav.setAttribute('aria-label','设置分类');
    const pages=[
      ['外观与动画',[demoWrap,sections.get('滚动与同步')]],
      ['歌词来源',[sourceSection]],
      ['频谱',[sections.get('纯音乐频谱')]],
      ['高级',[advanced]],['关于',[updateArea]]
    ];
    const hint=el('p','fc-mini');
    sections.get('滚动与同步').append(hint);
    const sourceHint=el('p','fc-mini');
    sourceSection.append(sourceHint);
    const dependency=()=>{
      modeSelect.value=settings.lyricsMode;
      prioritySelect.value=settings.lyricsPriority;
      if(document.activeElement!==rootsInput)rootsInput.value=settings.localLyricsFolders;
      prioritySelect.disabled=settings.lyricsMode==='local-only';
      sourceHint.textContent=prioritySelect.disabled?'仅本地模式不查询在线歌词。':'';
      const disable=(key,condition)=>{
        const label=panel.querySelector('[data-setting="'+key+'"]');
        if(!label)return;
        label.classList.toggle('fc-disabled',condition);
        label.querySelectorAll('input,select').forEach(n=>n.disabled=condition);
      };
      const noScan=!settings.enableWordScan;
      hint.textContent=noScan?'开启逐词或逐行高亮后，可使用专辑色和副歌辉光。':
        settings.lyricsPriority!=='word'?'专辑色需要在「歌词来源」选择逐词歌词优先。':'专辑色仅作用于有逐词时间的歌词。';
      disable('albumEdge',noScan||settings.lyricsPriority!=='word');
      disable('chorusGlowEnabled',noScan);
      for(const key of ['glowMode','chorusGlowStyle','chorusGlowIntensity',...Core.layoutControls.map(x=>x[0]).filter(k=>k.startsWith('glow'))])
        disable(key,noScan||!settings.chorusGlowEnabled);
    };
    const openPage=index=>{
      pages.forEach(([,nodes],i)=>{
        nodes.forEach(node=>node.hidden=i!==index);
        nav.children[i].setAttribute('aria-pressed',String(i===index));
      });
      if(index===3){advanced.open=true;updateDesktopStatus();}
      if(index===0){rolling.fitRows();wakePreview();}
    };
    pages.forEach(([title],i)=>{
      const button=el('button','',title);button.type='button';
      button.onclick=()=>openPage(i);nav.append(button);
    });
    panel.append(windowTools,nav,...pages.flatMap(([,nodes])=>nodes));
    updateArea.prepend(el('h3','fc-group-heading','FloatingCloud'));
    updateArea.append(el('p','fc-mini','Windows 桌面歌词 · BetterNCM / InfLink-rs / WebView2'));
    sections.get('副歌辉光').querySelector('.fc-section-desc').textContent='开启逐词或逐行高亮及下方辉光开关后即可调整。跟随逐词只点亮已唱部分。';
    editor.onchange=()=>editors.forEach((section,i)=>section.hidden=editor.selectedIndex!==i);
    const rolling = new RollingView(stage); rolling.applySettings(settings);
    let useDemo = true, raf = 0, lastTrackKey = null, lastLines = null;
    const sub = () => {
      if(rolling.settings!==settings){
        rolling.applySettings(settings);
        for(const sync of inputs.values())sync();
        dependency();
      }
      preview.hidden=!settings.enabled || !diag.preview;
      demoButton.disabled=preview.hidden;
      if(preview.hidden){
        cancelAnimationFrame(raf);raf=0;
        status.textContent=diag.preview?'设置页预览已关闭，桌面浮窗不受影响':'诊断模式已关闭预览，请在高级设置中恢复完整功能并重启网易云';
      }
      preview.classList.toggle('fc-paper',settings.foregroundMode==='dark');
      wakePreview();
    };
    demoButton.addEventListener('click', () => {
      useDemo = !useDemo;
      demoButton.textContent = useDemo ? '当前歌曲预览' : '切换回演示歌词';
      lastLines = null; rolling.setLines([]);wakePreview();
    });
    refreshButton.addEventListener('click', () => live?.refresh());
    resetButton.addEventListener('click', () => {
      setSettings(Core.normalizeSettings({}));
      for (const sync of inputs.values()) sync();
    });
    const demoOrigin = performance.now();
    function wakePreview(){
      if(mounted && !preview.hidden && !raf && !demoWrap.hidden)raf=requestAnimationFrame(drawFrame);
    }
    const drawFrame = (time) => {
      raf=0;
      if(!mounted || demoWrap.hidden || preview.hidden)return;
      const song = live;
      const showingReal = !useDemo;
      const lines = showingReal ? (song?.lines || []) : DEMO;
      const key = showingReal ? song?.trackKey : '__demo__';
      if (lines !== lastLines || key !== lastTrackKey) {
        rolling.setLines(lines); lastLines = lines; lastTrackKey = key;
      }
      const ms = showingReal
        ? (song?.clock.position() ?? 0) + settings.offsetMs
        : ((time - demoOrigin) % 14000) + settings.offsetMs;
      const idx = Core.resolveIndex(lines, ms);
      const progress = Core.lineProgress(lines, idx, ms);
      const glowActive=showingReal
        ? Boolean(song?.clock.isPlaying() && !song?.pureMusic && !song?.trackInstrumental &&
            Core.isChorusActive(song?.chorusIntervals,song?.clock.position()))
        : Core.isChorusActive([{startMs:3500,endMs:7000}],(time-demoOrigin)%14000);
      rolling.setTint(settings.albumEdge?(showingReal?song?.tint||'':song?.tint||'#d6bdff'):'');
      rolling.playing=!showingReal || Boolean(song?.clock.isPlaying());
      rolling.update(idx, progress, ms, editor.selectedIndex===1 || glowActive);
      let caption = showingReal
        ? (!song?.api ? '未连接 InfLink-rs：缺少可靠播放时间轴' : song.busy ? `正在获取歌词：${song.title}` : song.error || `正在播放：${song.title || '未知歌曲'} · ${song.provider || '未知来源'} · ${(song.kind === 'timed' || song.kind === 'yrc' || song.kind === 'lyricsfile') ? '逐词计时' : 'LRC 行级计时'}`)
        : '逐词演示 · 14 秒循环';
      if(editor.selectedIndex===1)caption+=!settings.enableWordScan?' · 请先在滚动与同步中启用高亮':settings.chorusGlowEnabled?' · 仅预览模拟副歌':' · 开启辉光后预览效果';
      if(status.textContent!==caption)status.textContent=caption;
      if(!showingReal || (rolling.playing && lines.length) || rolling.busy)wakePreview();
    };
    const wakeOnChange=()=>wakePreview();
    editor.addEventListener('change',wakeOnChange);
    const life=el('floatingcloud-settings-life');
    life.hidden=true;
    life.mount=()=>{
      if(disposed || unloaded || mounted)return;
      mounted=true;
      panels.add(dispose);
      subscribers.add(sub);
      syncTheme();updateDesktopStatus();sub();
      rolling.fitRows();
      desktopStatusTimer=setInterval(()=>{syncTheme();updateDesktopStatus();},1100);
    };
    life.suspend=()=>{
      mounted=false;
      panels.delete(dispose);
      subscribers.delete(sub);
      clearInterval(desktopStatusTimer);
      cancelAnimationFrame(raf);raf=0;
    };
    cleanups.push(()=>{life.suspend();rolling.destroy();});
    openPage(0);dependency();sub();
    panel.append(life);
    return panel;
  });

  const schemeQuery=window.matchMedia?.('(prefers-color-scheme: light)');
  const themeChange=()=>{
    notify(); // refresh the BetterNCM preview
    desktop?.applySettings(settings); // and the native lyrics renderer
  };
  schemeQuery?.addEventListener?.('change',themeChange);
  plugin.onLoad(() => {
    desktop?.shutdown();
    if (live) live.destroy();
    if (diag.events) { live = new LiveLyrics(); live.init(); }
    if (diag.window) desktop = new DesktopBridge();
    // Never start an unverified native window unless user explicitly opted in earlier.
    if (desktop && plugin.getConfig('desktop-visible-v1',false)) desktop.enable();
  });
  function disposePlugin(){
    unloaded=true;
    for(const dispose of panels)dispose();
    schemeQuery?.removeEventListener?.('change',themeChange);
    window.removeEventListener?.('beforeunload',disposePlugin);
    live?.destroy();desktop?.shutdown();live=desktop=null;
  }
  plugin.onUnload?.(disposePlugin);
  window.addEventListener('beforeunload',disposePlugin);

})();
