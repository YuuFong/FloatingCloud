from pathlib import Path
import re
p=Path(__file__).resolve().parents[1]/'plugin'
source=(p/'main.js').read_text(encoding='utf8')
core=(p/'core.js').read_text(encoding='utf8')
presentation=(p/'vendor'/'tbl-presentation.js').read_text(encoding='utf8')
start=source.index('  const styleText = `')
end=source.index('  // End shared renderer',start)
renderer=source[start:end]
# Keep exactly the RollingView from plugin config, avoiding competing animation implementations.
assert 'class RollingView' in renderer and 'function el(' in renderer
assert not '</script' in renderer.lower()
html='''<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;overflow:hidden;font-family:"Microsoft YaHei",sans-serif;color:white;user-select:none}
#root{width:100%;height:100%;padding:0 10px;box-sizing:border-box;display:block;position:relative}
#toolbar{position:absolute;left:50%;top:var(--bar-top);transform:translate(-50%,9px);display:flex;align-items:center;gap:4px;width:max-content;max-width:100%;border:0;border-radius:0;padding:0;background:transparent;box-shadow:none;opacity:0;pointer-events:none;transition:opacity .15s,transform .15s;z-index:100;white-space:nowrap}
#root.controls-open #toolbar{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
#root.is-locked #toolbar{visibility:hidden!important;pointer-events:none!important}
#toolbar button{position:relative;overflow:hidden;filter:drop-shadow(0 0 1px #000b) drop-shadow(0 1px 2px #0008)}
#gear svg{transition:transform .28s cubic-bezier(.2,.8,.3,1)}
.settings-open #gear svg{transform:rotate(90deg)}
#toolbar button[data-quick] svg{transition:transform .22s ease,opacity .18s ease}
#toolbar button[data-quick] .quick-icon{position:absolute;transform:translateY(160%);opacity:0;width:var(--icon-size)}
#root.settings-open #toolbar button[data-quick] .normal-icon{transform:translateY(-160%);opacity:0}
#root.settings-open #toolbar button[data-quick] .quick-icon{transform:translateY(0);opacity:1}
#root.spectrum-forced #toolbar .quick-icon[data-icon="toggleSpectrum"]{color:#80bcff}
@media(prefers-reduced-motion:reduce){#toolbar button[data-quick] svg,#gear svg{transition:none}}
#toolbar .fc-tools-left,#toolbar .fc-tools-right{display:flex;align-items:center}
#toolbar button{display:grid;place-items:center;color:white;background:none;border:none;padding:0;cursor:pointer;height:var(--bar-size);width:var(--cell)}
#toolbar button[data-action^="seek"]{width:calc(1.5 * var(--cell) + var(--icon-gap) * .5)}
#toolbar svg{display:block;width:var(--icon-size);height:var(--icon-size);pointer-events:none}
#toolbar button[data-action^="seek"] .normal-icon{width:calc(2 * var(--icon-size))}
#toolbar [data-action="seekForward"] .normal-icon{position:relative;left:calc(-.125 * (var(--cell) + var(--icon-gap)))}
#toolbar .fc-tools-left{width:calc(4 * var(--cell) + 3 * var(--icon-gap));justify-content:flex-end}
/* Space the five quick actions across the original first and last centers. */
#root.settings-open #toolbar .fc-tools-left,#root.settings-open #toolbar .fc-tools-right{display:contents}
#root.settings-open #toolbar{width:var(--bar-span)}
#root.settings-open #toolbar button{position:absolute;top:0;transform:translateX(-50%)}
#root.settings-open #toolbar{height:var(--bar-size)}
#root.settings-open #toolbar button[data-quick]{width:var(--cell);left:calc(var(--quick-first) + var(--slot) * var(--quick-step))}
#root.settings-open #toolbar #gear{left:calc(50% + 2 * var(--step))}
#root.settings-open #toolbar button[data-action="lock"]{left:calc(50% + 3 * var(--step))}
#root.settings-open #toolbar button[data-action="close"]{left:calc(50% + 4 * var(--step))}
#toolbar button[data-action="close"] svg{width:var(--close-size);height:var(--close-size)}
#root.below #toolbar{transform:translate(-50%,-9px)}
#root.below.controls-open #toolbar,#root.below.forceBar #toolbar{transform:translate(-50%,0)}
#toolbar button:hover,#toolbar button:focus-visible{background:transparent;color:#aaccff;filter:drop-shadow(0 1px 3px #000b)}
#resize-guide{position:absolute;top:var(--rows-top);left:0;right:0;bottom:8px;background:rgba(16,20,30,.58);border:1px solid rgba(190,203,226,.38);border-radius:7px;box-sizing:border-box;opacity:0;pointer-events:none;transition:opacity 130ms ease;z-index:1}
#root.width-adjusting #resize-guide{opacity:1}
#stage{z-index:2;width:100%;position:absolute;top:calc(var(--rows-top) - 32px);left:0;right:0;min-height:0;overflow:hidden;box-sizing:border-box;background:transparent!important;border:0;margin:0 auto;opacity:1;transform:translateY(0)}
#stage .fc-track{top:32px}
#stage.fc-skip-stale .fc-track{visibility:hidden}
/* TBL's single text-shadow belongs to all rows; do not override its
   alpha-based primary/translation/secondary palette with FC's old filter. */
#stage{cursor:grab}#stage:active{cursor:grabbing}
/* Center the spectrum between the two lyric rows. */
#spectrum{width:100%;position:absolute;top:calc(var(--rows-top) + var(--fc-line-pitch,53px));
 left:0;right:0;height:100px;transform:translateY(calc(-50% + var(--fc-line-pitch,53px)));display:flex;visibility:hidden;
 align-items:center;justify-content:center;gap:var(--fc-spectrum-gap,3px);
 pointer-events:none;opacity:0}
#root.pure-music #spectrum{visibility:visible;opacity:.95;transform:translateY(-50%)}
#root.pure-music #stage{visibility:hidden}
#root.spectrum-entering #spectrum,#root.spectrum-exiting #spectrum{visibility:visible}
#root.spectrum-entering #stage,#root.spectrum-exiting #stage,#root.spectrum-entering #spectrum,#root.spectrum-exiting #spectrum{transition:none}
#root.spectrum-entering.spectrum-entry-active #stage{opacity:0;transform:translateY(calc(-1 * var(--fc-line-pitch,53px)));transition:opacity 300ms cubic-bezier(.22,.72,.24,1),transform 300ms cubic-bezier(.22,.72,.24,1)}
#root.spectrum-entering.spectrum-entry-active #spectrum{opacity:.95;transform:translateY(-50%);transition:opacity 300ms cubic-bezier(.22,.72,.24,1),transform 300ms cubic-bezier(.22,.72,.24,1)}
#root.spectrum-exiting #stage{opacity:0;transform:translateY(var(--fc-line-pitch,53px))}
#root.spectrum-exiting #spectrum{opacity:.95;transform:translateY(-50%)}
#root.spectrum-exiting.spectrum-exit-active #stage{opacity:1;transform:translateY(0);transition:opacity 300ms cubic-bezier(.2,.9,.1,1),transform 300ms cubic-bezier(.2,.9,.1,1)}
#root.spectrum-exiting.spectrum-exit-active #spectrum{opacity:0;transform:translateY(calc(-50% - var(--fc-line-pitch,53px)));transition:opacity 300ms cubic-bezier(.2,.9,.1,1),transform 300ms cubic-bezier(.2,.9,.1,1)}
#spectrum span{width:var(--fc-spectrum-bar-width,3px);min-width:var(--fc-spectrum-bar-width,3px);
 flex:0 0 var(--fc-spectrum-bar-width,3px);height:5px;background:var(--fc-spectrum-color,#d4d9e5);
 border-radius:99px;transform-origin:center bottom;box-shadow:0 1px 3px rgba(0,0,0,.6);
 transition:background 280ms ease,opacity 260ms ease;opacity:.78}
@media(prefers-reduced-motion:reduce){#spectrum span,#root.spectrum-entering.spectrum-entry-active #stage,#root.spectrum-entering.spectrum-entry-active #spectrum,#root.spectrum-exiting.spectrum-exit-active #stage,#root.spectrum-exiting.spectrum-exit-active #spectrum{transition:none}}
#root #toolbar{left:var(--bar-center)}
#root #toolbar,#root #toolbar .fc-tools-left,#root #toolbar .fc-tools-right{gap:var(--icon-gap)}
#root.forceBar #toolbar{opacity:1;transform:translate(-50%,0);pointer-events:auto}
#root.simulate #stage{visibility:visible;opacity:1;transform:none}
#root.simulate #spectrum{display:none}
.bounds{outline:1px solid orange;outline-offset:-1px}
.webBounds{box-shadow:inset 0 0 0 3px #00ccffaa}
.boxes .fc-line,.barBounds #toolbar{outline:1px dashed cyan}
.boxes .fc-text-base{outline:1px solid pink}
.hits #stage{background:linear-gradient(transparent 32px,#00ff8022 32px)!important}
</style></head><body>
<div id="root"><div id="toolbar"><div class="fc-tools-left"><button data-action="seekBack" title="后退0.5秒"></button><button data-action="seekForward" title="前进0.5秒"></button><button data-action="previous" title="上一曲"></button></div><button data-action="toggle" id="play-pause" title="播放/暂停"></button><div class="fc-tools-right"><button data-action="next" title="下一曲"></button><button id="gear" title="快速设置"></button><button data-action="lock" title="锁定，鼠标穿透"></button><button data-action="close" title="关闭浮窗"></button></div></div><div id="resize-guide" aria-hidden="true"></div><div id="stage" class="fc-stage"></div><div id="spectrum" aria-label="系统音频频谱"></div></div>
<script>
'''+core+'''
</script><script>
'''+presentation+'''
</script><script>
(() => {'use strict';
const Core = window.FloatingCloudCore;
'''+renderer+'''
let settings=Core.normalizeSettings({}),lines=[],chorusIntervals=[],lastTrackKey='',clock=Core.createClock();
let ready=false,view=null,lastUpdate=0,playStatus=false,controlsTimer=null,locked=false,pureMusic=false,searching=false,swapTimer=null;
let spectrumPhase='lyrics',spectrumTimer=null,spectrumTicket=0,displayedSearching=false;
const stage=document.getElementById('stage');
const root=document.getElementById('root'),toolbar=document.getElementById('toolbar');
function postAction(action){ try{window.chrome?.webview?.postMessage(action)}catch(e){console.warn(e)} }
const sample=Core.parseYrc('[0,3000](0,1300,0)穿过 (1300,1700,0)清晨的风\\n[3000,3000](0,1400,0)听见 (1400,1600,0)远方的海\\n[6000,3000](0,1500,0)等一束 (1500,1500,0)微光');
const icons={
 fontSmaller:'<path d="M2 19L8 5l6 14M4 14h8M15 11h7"/>',
 fontLarger:'<path d="M2 19L8 5l6 14M4 14h8M15 11h7M18.5 7.5v7"/>',
 refreshLyrics:'<path d="M20 10a8 8 0 1 0-.5 6M20 4v6h-6"/>',
 toggleSpectrum:'<path stroke-width="2.6" d="M3 10v4m4.5-9v14M12 2v20m4.5-15v10M21 9v6"/>',
 left:'<path d="M3 5h18M3 12h12M3 19h16"/>',
 center:'<path d="M3 5h18M6 12h12M4 19h16"/>',
 right:'<path d="M3 5h18M9 12h12M5 19h16"/>',
 previous:'<path d="M4 4v16M20 4L8 12l12 8Z"/>',
 next:'<path d="M20 4v16M4 4l12 8-12 8Z"/>',
 play:'<path fill="currentColor" d="M4 3l16 9-16 9Z"/>',
 pause:'<path stroke-width="4" d="M8 4v16M16 4v16"/>',
 gear:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path stroke-width="3" d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
 lock:'<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>',
 close:'<path d="M2 2l20 20M2 22L22 2"/>'
};
function drawIcon(button,key,quick=false){
 const name=quick?'quick-icon':'normal-icon';
 const old=button.querySelector('.'+name);
 if(old?.dataset.icon===key)return;
 const seek=key.startsWith('seek');
 const shape=seek?'<path d="M1 12h8'+(key==='seekForward'?'M5 8v8':'')+'M18 5a5 7 0 1 0 0 14a5 7 0 1 0 0-14M27 19h.1M39 5h-8v7q9-4 8 3t-8 2M47 9h-3q-4 2 0 5t0 5h-3"/>':icons[key];
 const svg='<svg class="'+name+'" data-icon="'+key+'" aria-hidden="true" viewBox="0 0 '+(seek?48:24)+' 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+shape+'</svg>';
 if(old)old.outerHTML=svg;else button.insertAdjacentHTML('beforeend',svg);
 button.setAttribute('aria-label',button.title);
}
for(const button of toolbar.querySelectorAll('button'))drawIcon(button,button.id==='play-pause'?'play':button.dataset.action||button.id);
const shortcuts={
 seekBack:['fontSmaller','减小字号'],seekForward:['fontLarger','增大字号'],
 previous:['refreshLyrics','重新获取当前歌词'],toggle:['toggleSpectrum','切换频谱'],next:['cycleAlign','切换对齐方式']
};
const slots=Array.from(toolbar.querySelectorAll('[data-action]')).filter(b=>shortcuts[b.dataset.action]);
for(const [i,b] of slots.entries()){
 b.style.setProperty("--slot",i);
 b.dataset.normalTitle=b.title;
 b.dataset.quick=shortcuts[b.dataset.action][0];
}
function syncShortcuts(){
 const active=root.classList.contains('settings-open');
 root.classList.toggle('spectrum-forced',settings.spectrumMode==='force-spectrum');
 for(const b of slots){
   const key=b.dataset.quick;
   drawIcon(b,key==='cycleAlign'?settings.align:key,true);
   const title=key==='toggleSpectrum'?(settings.spectrumMode==='force-spectrum'?'恢复原频谱策略':'显示频谱'):
     key==='cycleAlign'?'切换对齐方式 · 当前'+({left:'左对齐',center:'居中',right:'右对齐'})[settings.align]:shortcuts[b.dataset.action][1];
   b.title=active?title:b.dataset.normalTitle;
   b.setAttribute('aria-label',b.title);
 }
 document.getElementById('gear').setAttribute('aria-pressed',String(active));
}
const closeScale=.82;
let work={left:0,right:0,top:0,bottom:100000};
function applyLayout(){
 if(!innerWidth)return;
 const s=settings,g=Core.geometry(s);
 // Win32 may expose virtualized units even when WebView reports a high DPR.
 // Map CSS coordinates to the actual owner window in either DPI context.
 const d=work.width>0?work.width/innerWidth:(window.devicePixelRatio||1);
 const left=work.left/d,right=innerWidth-work.right/d,available=Math.max(1,right-left);
 // Measure the alignment anchors before fitting the controls to the
 // monitor. A clipped window must not move its lyrics against the drag.
 const placeBar=(origin,width)=>{
   const inset=Math.min(32,width*.12);
   const gap=Math.min(s.barGap,Math.max(0,(width-240)/9));
   const cell=Math.min(g.size,(width-2*inset-8*gap)/9);
   const icon=Math.min(s.iconSize,cell*.62+gap*.12);
   const span=9*cell+8*gap;
   const wanted=(innerWidth-span)/2+s.barX;
   const start=Math.max(origin,Math.min(origin+width-span,wanted));
   return {gap,cell,icon,span,wanted,center:start+span/2};
 };
 const anchor=placeBar(0,innerWidth);
 const {gap,cell,icon,span,wanted,center}=work.left||work.right?placeBar(left,available):anchor;
 const bottom=g.top+2*g.pitch;
 const lower=bottom+Math.max(0,g.top-g.bar-g.size);
 const below=(g.bar*d<work.top || (left>0&&wanted<left-.5) || (work.right>0&&wanted+span>right+.5)) && (lower+g.size)*d<=work.bottom;
 const y=below?lower:g.bar;
 root.classList.toggle('below',below);
 const css=(k,v)=>root.style.setProperty('--'+k,v+'px');
 const spacing=cell+gap;
 css('bar-span',span);css('step',spacing);
 css('quick-first',span/2-3.75*spacing);css('quick-step',4.75*spacing/4);
 css('rows-top',g.top);css('bar-top',y);css('bar-center',center);css('bar-size',g.size);
 css('cell',cell);css('icon-size',icon);css('icon-gap',gap);css('close-size',icon*closeScale);
 root.style.setProperty('--fc-line-pitch',g.pitch+'px');
 for(const key of Object.keys(Core.debugFlags))root.classList.toggle(key,s.debug&&s[key]);

 root.style.background=s.debug&&({light:'#eee',dark:'#161821',gray:'#808080',mixed:'linear-gradient(120deg,#111,#c45,#fff,#408)'}[s.backdrop])||'';
 syncShortcuts();
 // Ordinary seek buttons occupy 1.5 slots. Keep their edge as the
 // lyric anchor even while the quick panel is open or controls avoid an edge.
 const bounds=stage.getBoundingClientRect();
 const unlockX=center;
 const step=anchor.cell+anchor.gap;
 const seekLeft=anchor.center-3.75*step-anchor.icon;
 const closeRight=anchor.center+4*step+anchor.icon*closeScale/2;
 const edge=s.align==='left'?seekLeft-bounds.left:bounds.right-closeRight;
 const pad=Math.max(0,Math.min(bounds.width-48,edge));
 stage.style.setProperty('--fc-left',(s.align==='left'?pad:Math.min(32,bounds.width*.1))+'px');
 stage.style.setProperty('--fc-right',(s.align==='right'?pad:Math.min(32,bounds.width*.1))+'px');
 view?.fitRows();
 postAction('layout:'+[g.top,bottom,y,unlockX,g.size,below?lower+g.size+6:g.height,icon].map(n=>Math.round(n*d)).concat(+!!(s.debug&&s.forceUnlock),+!!(s.debug&&s.mockLock)).join(','));
}
window.addEventListener('resize',applyLayout);
function hideControls(){
 clearTimeout(controlsTimer);controlsTimer=null;
 root.classList.remove('controls-open','settings-open');syncShortcuts();
 if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
 postAction('settingsClosed');postAction('controlsClosed');
}
function openControls(){
 if(locked)return;
 root.classList.add('controls-open');postAction('controlsOpen');
 clearTimeout(controlsTimer);
 if(!root.classList.contains('settings-open'))controlsTimer=setTimeout(hideControls,3500);
}
document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',ev=>{
 ev.stopPropagation();postAction(root.classList.contains('settings-open')&&b.dataset.quick||b.dataset.action);
 if(b.dataset.action==='lock'||b.dataset.action==='close')hideControls();
 else openControls();
}));
document.getElementById('gear').addEventListener('click',ev=>{
 ev.stopPropagation();
 const active=root.classList.toggle('settings-open');syncShortcuts();
 postAction(active?'settingsOpen':'settingsClosed');openControls();
});
const spectrumEl=document.getElementById('spectrum');
// Two independent controls: 32 column widths and 31 gaps. Scale both
// proportionally only when their sum exceeds the available transparent HWND
// width, to avoid overflow on a 300px lyric window.
function applySpectrumGeometry(){
 const barWidth=Math.max(1,Math.min(12,Number(settings.spectrumBarWidth)||3));
 const gap=Math.max(0,Math.min(14,Number(settings.spectrumGap)||0));
 const total=32*barWidth+31*gap;
 const available=Math.max(1,window.innerWidth-40);
 const fit=Math.min(1,available/total);
 spectrumEl.style.setProperty('--fc-spectrum-bar-width',(barWidth*fit).toFixed(3)+'px');
 spectrumEl.style.setProperty('--fc-spectrum-gap',(gap*fit).toFixed(3)+'px');
}
window.addEventListener('resize',applySpectrumGeometry);
applySpectrumGeometry();
const spectrumBars=Array.from({length:32},(_,i)=>{
 const bar=document.createElement('span');bar.dataset.index=String(i);spectrumEl.append(bar);return bar;
});
let spectrumTargets=spectrumBars.map(()=>0),spectrumVisuals=spectrumBars.map(()=>0),lastSpectrumTime=0,spectrumRendered=false;
let visibleHost=true,paintFrame=0,spectrumFrame=0;
function wake(){
 if(!visibleHost || document.hidden)return;
 if(!paintFrame)paintFrame=requestAnimationFrame(raf);
 if(!spectrumFrame && (pureMusic || spectrumRendered))spectrumFrame=requestAnimationFrame(renderSpectrumFrame);
}
function renderSpectrumFrame(now){
 spectrumFrame=0;
 if(!visibleHost || document.hidden)return;
 // A native lyric window used to write 32 DOM bar heights at 60fps even
 // during ordinary songs. Only touch the spectrum DOM when it is visible.
 if(spectrumPhase==='exiting')return;
 if(!pureMusic){
   if(spectrumRendered){
     spectrumRendered=false;
     spectrumTargets.fill(0);spectrumVisuals.fill(0);
     spectrumBars.forEach(bar=>{bar.style.height='8px'});
   }
   lastSpectrumTime=0;
   return;
 }
 // 30fps cap reduces WebView2 layout/compositor pressure while keeping
 // spectrum smooth on lower-end Windows GPUs. Lyrics stay at native rAF rate.
 if(lastSpectrumTime && now-lastSpectrumTime<30){
   spectrumFrame=requestAnimationFrame(renderSpectrumFrame);
   return;
 }
 spectrumRendered=true;
 const elapsed=lastSpectrumTime?Math.max(.5,Math.min(2.4,(now-lastSpectrumTime)/16.67)):1;
 lastSpectrumTime=now;
 spectrumBars.forEach((bar,i)=>{
   const target=playStatus?(spectrumTargets[i]||0):0;
   const old=spectrumVisuals[i],rate=target>old?.70:.35;
   const value=old+(target-old)*(1-Math.pow(1-rate,elapsed));
   spectrumVisuals[i]=value;
   const height=Math.round(8+value*62)+'px';
   if(bar.style.height!==height)bar.style.height=height;
 });
 if(pureMusic && (playStatus || spectrumVisuals.some(value=>value>.005)))
   spectrumFrame=requestAnimationFrame(renderSpectrumFrame);
}
function renderPlayState(){drawIcon(document.getElementById('play-pause'),playStatus?'pause':'play');}
function applyLyricRows(fade=false){
 clearTimeout(swapTimer);swapTimer=null;
 stage.style.transition='';stage.style.opacity='';
 if(fade){
   stage.style.transition='opacity 170ms ease';stage.style.opacity='0.12';
   swapTimer=setTimeout(()=>{
     swapTimer=null;
     view.setLines(lines);
     displayedSearching=searching;stage.style.opacity='1';wake();
   },170);
 }else{
   view.setLines(lines);
   displayedSearching=searching;
 }
}
function cancelSpectrumTimer(){clearTimeout(spectrumTimer);spectrumTimer=null;return ++spectrumTicket;}
function settleSpectrum(){
 cancelSpectrumTimer();root.classList.remove('spectrum-entering','spectrum-entry-active','spectrum-exiting','spectrum-exit-active');
 root.classList.add('pure-music');spectrumPhase='spectrum';
}
function startSpectrumEntry(){
 clearTimeout(swapTimer);swapTimer=null;stage.style.transition='';stage.style.opacity='';
 if(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){settleSpectrum();return;}
 const ticket=cancelSpectrumTimer();spectrumPhase='entering';
 root.classList.remove('pure-music','spectrum-exiting','spectrum-exit-active');
 root.classList.add('spectrum-entering');
 void root.offsetHeight;
 requestAnimationFrame(()=>{if(ticket===spectrumTicket)root.classList.add('spectrum-entry-active')});
 spectrumTimer=setTimeout(()=>{if(ticket===spectrumTicket)settleSpectrum()},380);
}
function startSpectrumExit(){
 if(spectrumPhase==='entering')settleSpectrum();
 clearTimeout(swapTimer);swapTimer=null;stage.style.transition='';stage.style.opacity='';
 applyLyricRows();
 if(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
   cancelSpectrumTimer();root.classList.remove('pure-music','spectrum-entering','spectrum-entry-active','spectrum-exiting','spectrum-exit-active');
   spectrumPhase='lyrics';return;
 }
 const ticket=cancelSpectrumTimer();spectrumPhase='exiting';
 root.classList.remove('pure-music','spectrum-entering','spectrum-entry-active');
 root.classList.add('spectrum-exiting');
 void root.offsetHeight;
 requestAnimationFrame(()=>{if(ticket===spectrumTicket)root.classList.add('spectrum-exit-active')});
 spectrumTimer=setTimeout(()=>{
   if(ticket!==spectrumTicket)return;
   root.classList.remove('spectrum-exiting','spectrum-exit-active');spectrumPhase='lyrics';
   wake();if(view.lines!==lines)applyLyricRows(displayedSearching&&!searching&&lines.length>0);
 },380);
}
function receive(message){
  if (!message || typeof message !== 'object')return;
  if(message.type==='visible')visibleHost=Boolean(message.payload);
  if(message.type!=='spectrum' && message.type!=='timeline')wake();
  switch(message.type){
    case 'work':work=message.payload;applyLayout();break;
    case 'settings':settings=Core.normalizeSettings(message.payload);view.applySettings(settings);applyLayout();root.classList.toggle('width-adjusting',Boolean(message.payload?.widthGuide));root.style.setProperty('--fc-spectrum-color',Core.lyricPalette(settings.foregroundMode,Boolean(window.matchMedia?.('(prefers-color-scheme: light)')?.matches)).spectrum);applySpectrumGeometry();break;
    case 'lyrics':{
      const p=message.payload||{};
      view.setTint(settings.albumEdge?p.tint||"": "");
      if(p.trackKey===lastTrackKey&&lines.length&&p.lines===undefined)return;
      const sameTrack=p.trackKey===lastTrackKey && !searching && !p.searching && !pureMusic && !p.pureMusic && lines.length;
      const wasSearching=searching;
      const changedTrack=p.trackKey!==lastTrackKey;
      if(changedTrack){
        view.deferredLines=null;
        if(p.pureMusic && view.lines.length){view.setLines([]);view.stage?.classList.add('fc-skip-stale');}
      }
      lastTrackKey=String(p.trackKey||'');
      searching=Boolean(p.searching);
      chorusIntervals=Core.normalizeChorusIntervals(p.chorus,Number(p.durationMs)||0);
      lines=searching
        ? [
            {time:0,duration:3600000,text:[p.title,p.artist].filter(Boolean).join(' — ')||'正在识别歌曲',words:[]},
            {time:3600000,duration:3600000,text:'正在获取歌词…',words:[]}
          ]
        : Array.isArray(p.lines)?p.lines.slice(0,500):[];
      pureMusic=Boolean(p.pureMusic)&&!searching;
      if(!pureMusic)view.stage?.classList.remove('fc-skip-stale');
      if(pureMusic)wake();
      const unchanged=p.revision!==undefined&&view.revision===p.revision;
      view.revision=p.revision;
      if(sameTrack && unchanged && !(settings.debug&&settings.simulate) && !swapTimer && spectrumPhase==="lyrics"){lines=view.deferredLines||view.lines;break;}
      if(settings.debug&&settings.simulate&&sameTrack)break;
      if(sameTrack && spectrumPhase==='lyrics' && !swapTimer && lines.length){
        if(view.busy){view.deferredLines=lines;break;}
        view.setLines(lines,true);
        const pos=clock.position(),idx=Core.resolveIndex(lines,pos);
        view.update(idx,Core.lyricProgress(lines,idx,pos),pos,view.glowActive);break;
      }
      if(pureMusic){
        if(spectrumPhase==='exiting')settleSpectrum();
        else if(spectrumPhase==='lyrics')startSpectrumEntry();
      }else if(spectrumPhase==='spectrum'||spectrumPhase==='entering')startSpectrumExit();
      else if(spectrumPhase==='exiting' && changedTrack)applyLyricRows();
      else if(spectrumPhase==='lyrics')applyLyricRows(wasSearching&&!searching&&lines.length>0);
      // During spectrum exit the last visible search/message frame stays
      // stable; the latest result is applied once the layers finish moving.
      break;
    }
    case 'timeline':{
      const p=message.payload||{};
      if(Number.isFinite(p.positionMs))clock.anchor(p.positionMs, Boolean(p.playing));
      if((!pureMusic && !searching) || playStatus!==Boolean(p.playing))wake();
      if(playStatus!==Boolean(p.playing)){playStatus=Boolean(p.playing);renderPlayState();}
      break;
    }
    case 'spectrum':
      if(Array.isArray(message.payload)&&message.payload.length) {
        spectrumTargets=spectrumBars.map((_,i)=>Math.max(0,Math.min(1,Number(message.payload[i]||0))));
      } else spectrumTargets=spectrumBars.map(()=>0);
      break;
    case 'locked':locked=Boolean(message.payload);root.classList.toggle('is-locked',locked);if(locked)hideControls();break;
    case 'interaction':
      if(message.payload?.lyricClick&&!locked){
        if(root.classList.contains('controls-open'))hideControls();else openControls();
      }break;
  }
}
window.chrome?.webview?.addEventListener('message',ev=>receive(ev.data));
view=new RollingView(stage);view.applySettings(settings);applyLayout();
window.matchMedia?.('(prefers-color-scheme: light)')?.addEventListener?.('change',()=>{
 view.applySettings(settings);
 root.style.setProperty('--fc-spectrum-color',Core.lyricPalette(settings.foregroundMode,Boolean(window.matchMedia?.('(prefers-color-scheme: light)')?.matches)).spectrum);
});
// Browser-only mock: deliberate and explicit. No fake playback in production WebView2.
if(!window.chrome?.webview){
 lines=Core.parseNcmLyrics({yrc:{lyric:'[0,3000](0,800,0)窗外(800,700,0)的风(1500,1000,0)吹过\\n[3000,3000](0,900,0)平凡(900,900,0)时刻(1800,900,0)发光\\n[6000,3000](0,800,0)把日子(800,900,0)写成(1700,950,0)一首歌'}}).lines;
 view.setLines(lines);view.applySettings(settings);clock.anchor(0,true);playStatus=true;renderPlayState();
}
document.addEventListener('visibilitychange',wake);
window.addEventListener('pagehide',()=>{
 visibleHost=false;cancelAnimationFrame(paintFrame);cancelAnimationFrame(spectrumFrame);
 clearTimeout(swapTimer);clearTimeout(controlsTimer);cancelSpectrumTimer();view.destroy();
});
function raf(){
 paintFrame=0;
 if(!visibleHost || document.hidden)return;
 view.playing=playStatus || Boolean(settings.debug&&settings.simulate);
 if(settings.debug&&settings.simulate){
   const t=performance.now()%9000;
   view.setLines(sample);view.update(Math.floor(t/3000),t%3000/3000,t,t<6000);
   wake();return;
 }
 if(view.lines===sample)view.setLines(lines);
 if(view.deferredLines&&!view.busy){
   if(view.deferredLines===lines)view.setLines(lines,true);
   view.deferredLines=null;
 }
 if((spectrumPhase!=='lyrics' && spectrumPhase!=='exiting') || swapTimer)return;
 const pos=searching?0:clock.position(),index=searching?0:Core.resolveIndex(lines,pos);
 const progress=searching?0:Core.lineProgress(lines,index,pos);
 const chorusActive=playStatus&&!searching&&!pureMusic&&
   Core.isChorusActive(chorusIntervals,pos-settings.offsetMs);
 view.update(index,progress,pos,chorusActive);
 if(view.busy || view.deferredLines || (playStatus && !searching && lines.length))wake();
}
wake();
})();
</script></body></html>'''
# Inline renderer's css text onto document with a small boot script; reuse CSS verbatim from v0.3.
html=html.replace('view=new RollingView(stage);view.applySettings(settings);applyLayout();','const css=document.createElement("style");css.textContent=styleText;document.head.append(css);\nview=new RollingView(stage);view.applySettings(settings);applyLayout();')
(p/'desktop.html').write_text(html,encoding='utf8')
print('Generated desktop.html',len(html),'chars')
