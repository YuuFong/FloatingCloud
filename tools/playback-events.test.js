const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('song-change dispatch does not synchronously reenter the player', async () => {
  const listeners = new Map();
  let dispatching = false;
  let reentered = false;
  let ncmReads = 0;
  let current = { ncmId: 1, songName: 'first' };
  const api = {
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); },
    getCurrentSong() { if (dispatching) reentered = true; return current; },
    getTimeline() { if (dispatching) reentered = true; return { currentTime: 0 }; },
    getPlaybackStatus() { if (dispatching) reentered = true; return 'Playing'; },
  };
  let onLoad;
  const clock = { anchor() {}, setPlaying() {}, reset() {}, position() { return 0; }, isPlaying() { return true; } };
  const core = {
    parseNcmLyrics() { return { lines: [] }; }, normalizeSettings(x) { return { lyricsMode: 'local-only', localLyricsFolders: '', ...x }; },
    createClock() { return clock; }, isNcmInstrumental() { return false; },
  };
  const context = {
    window: { FloatingCloudCore: core, InfLinkApi: api, addEventListener() {}, betterncm: { ncm: { getPlayingSong() { ++ncmReads; if (dispatching) reentered = true; return null; } } } },
    plugin: { getConfig(_key, fallback) { return fallback; }, setConfig() {}, onLoad(fn) { onLoad = fn; }, onConfig() {}, onUnload() {} },
    AbortController, setTimeout, clearTimeout, setInterval, clearInterval, performance, navigator: { onLine: false }, console,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../plugin/main.js'), 'utf8'), context);
  onLoad();
  current = { ncmId: 2, songName: 'second' };
  dispatching = true;
  listeners.get('songChange')({ detail: current });
  listeners.get('timelineUpdate')({ detail: { currentTime: 10 } });
  listeners.get('playStateChange')({ detail: 'Playing' });
  dispatching = false;
  assert.equal(reentered, false);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(reentered, false);
  assert.equal(ncmReads, 0, 'NCM getPlayingSong must never run on the host renderer');
});

test('displayed and packaged versions match manifest', () => {
  const root = path.join(__dirname, '..');
  const version = JSON.parse(fs.readFileSync(path.join(root, 'plugin/manifest.json'))).version;
  assert.match(fs.readFileSync(path.join(root, 'plugin/main.js'), 'utf8'), new RegExp(`VERSION = '${version}'`));
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'plugin/main.js'), 'utf8'), /\.getPlayingSong/);
  // The CI upload path must be version-agnostic; the packaging script reads manifest.version.
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/windows-build.yml'), 'utf8');
  const packager = fs.readFileSync(path.join(root, 'tools/pack_plugin.py'), 'utf8');
  assert.ok(workflow.includes('path: FloatingCloud-v*.plugin'));
  assert.ok(workflow.includes('tools/validate-plugin-package.py'));
  assert.ok(packager.includes("manifest['version']"));
});

test('quick settings refresh action reaches the current lyric lookup', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'plugin/desktop.html'), 'utf8');
  const native = fs.readFileSync(path.join(root, 'native/floatingcloud.cpp'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'plugin/main.js'), 'utf8');
  assert.match(html, /previous:\['refreshLyrics','重新获取当前歌词'\]/);
  assert.match(native, /cmd==L"refreshLyrics"/);
  assert.match(native, /case 11:return "refreshLyrics"/);
  assert.match(main, /action === 'refreshLyrics'\) live\?\.refresh\(\)/);
});

test('diagnostic modes isolate event and window startup without changing saved preferences', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../plugin/main.js'), 'utf8');
  for (const mode of ['inert', 'no-window', 'events-only','timeline-read-only','lyrics-only','http-only']) {
    const listeners = new Map(), calls = [], writes = [];
    const reads = { metadata: 0, timeline: 0 };
    let load;
    const api = {
      addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); },
      getCurrentSong() { return { ncmId: 7, songName: 'test' }; },
      getTimeline() { ++reads.timeline; return { currentTime: 0 }; }, getPlaybackStatus() { return 'Playing'; },
    };
    const core = {
      parseNcmLyrics() { return { lines: [] }; }, normalizeSettings(x) { return { lyricsMode: 'local-only', localLyricsFolders: '', ...x }; },
      createClock() { return { anchor() {}, setPlaying() {}, reset() {} }; }, isNcmInstrumental() { return false; },
    };
    const context = {
      window: { FloatingCloudCore: core, InfLinkApi: api, addEventListener() {},
        betterncm: { ncm: { getPlayingSong() { ++reads.metadata; return null; } } },
        betterncm_native: { native_plugin: { call(name) { calls.push(name); return 'started'; } } } },
      plugin: {
        getConfig(key, fallback) { return key === 'diagnostic-mode-v1' ? mode : key === 'desktop-visible-v1' ? true : fallback; },
        setConfig(key) { writes.push(key); }, onLoad(fn) { load = fn; }, onConfig() {}, onUnload() {},
      },
      AbortController, setTimeout, clearTimeout, setInterval, clearInterval, performance, navigator: { onLine: false }, console,
    };
    vm.runInNewContext(source, context);
    load();
    if (mode === 'inert') assert.equal(listeners.size, 0);
    else assert.equal(listeners.size, 3);
    assert.equal(calls.includes('floatingcloud.open'), false, `${mode} must not start the native host`);
    if (!['no-window','lyrics-only'].includes(mode)) assert.equal(calls.length, 0, `${mode} must not start native lyrics`);
    assert.deepEqual(writes, []);
    if (['events-only','timeline-read-only','lyrics-only','http-only'].includes(mode)) {
      const before = { ...reads };
      listeners.get('songChange')({ detail: { ncmId: 8, songName: 'next' } });
      await new Promise(resolve => setTimeout(resolve, 20));
      assert.equal(reads.metadata - before.metadata, 0);
      assert.equal(reads.timeline - before.timeline, mode === 'timeline-read-only' ? 1 : 0);
      if (mode !== 'lyrics-only') assert.equal(calls.length, 0);
    }
  }
});

test('rapid changes discard obsolete results and only cache a final upgrade',async()=>{
  const Core=require('../plugin/core.js');
  const code=fs.readFileSync(path.join(__dirname,'../plugin/main.js'),'utf8');
  const queue=[],requests=[],events=[];
  let cancelled=0;
  const api={call(name,args){
    if(name.endsWith('Cancel')){cancelled++;return;}
    if(name.endsWith('Lookup')){requests.push(JSON.parse(args[0]));return 'started';}
    if(name.endsWith('Poll'))return queue.shift();
  }};
  const ctx={Core,window:{betterncm_native:{native_plugin:api}},NcmPath:null,
    settings:Core.normalizeSettings({}),diag:{nativeLyrics:true,lyricRequests:true},
    notify:()=>events.push(ctx.live.lines[0]?.text),AbortController,performance,setTimeout,clearTimeout};
  vm.runInNewContext(code.slice(code.indexOf('  class LiveLyrics'),code.indexOf('  class DesktopBridge'))+
    ';this.live=new LiveLyrics()',ctx);
  const track=id=>({songName:'song',ncmId:id,duration:20000});
  const reply=(id,text,provisional=false)=>JSON.stringify({trackKey:'ncm:'+id+':',lines:[{time:0,text}],
    kind:provisional?'lrc':'timed',provider:provisional?'Netease':'QQMusic',provisional});
  queue.push(reply(1,'stale'),reply(3,'initial',true),reply(3,'upgrade'));
  await Promise.all([1,2,3].map(id=>ctx.live.setTrack(track(id))));
  assert.deepEqual(events.filter(Boolean),['initial','upgrade']);
  assert.equal(cancelled,2);
  assert.equal(ctx.live.cache.size,1);
  const pending=ctx.live.setTrack(track(4));
  await ctx.live.setTrack(track(3));
  await pending;
  assert.equal(ctx.live.lines[0].text,'upgrade');
  assert.equal(requests.length,4);
  assert.equal(cancelled,3);
});


// Deterministic virtual time. No provider or client is contacted.
function recoveryHarness(options={}){
  const Core=require('../plugin/core.js'), queue=[], calls=[], timers=new Map();
  const code=fs.readFileSync(path.join(__dirname,'../plugin/main.js'),'utf8');
  let now=0,id=0;
  const ctx={Core,AbortController,NcmPath:null,notify(){},clearInterval(){},
    settings:Core.normalizeSettings({chorusGlowEnabled:false,...options}),
    navigator:{onLine:true},diag:{nativeLyrics:true,lyricRequests:true},
    window:{betterncm_native:{native_plugin:{call(name,args){
      if(name.endsWith('Lookup')){calls.push(JSON.parse(args[0]));return 'started';}
      if(name.endsWith('Poll'))return queue.shift();
    }}}},
    performance:{now:()=>now},
    setTimeout(fn,ms){timers.set(++id,{fn,at:now+ms});return id;},
    clearTimeout(key){timers.delete(key);}
  };
  vm.runInNewContext(code.slice(code.indexOf('  class LiveLyrics'),code.indexOf('  class DesktopBridge'))+
    ';this.live=new LiveLyrics()',ctx);
  const live=ctx.live;
  async function advance(ms){
    const end=now+ms;
    for(;;){
      const item=[...timers.entries()].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!item)break;
      timers.delete(item[0]);now=item[1].at;item[1].fn();await Promise.resolve();await Promise.resolve();
    }
    now=end;
  }
  const song={songName:'sample',ncmId:42,duration:120000};
  const reply=(fields={})=>queue.push(JSON.stringify({trackKey:'ncm:42:',lines:[],...fields}));
  return {live,song,advance,reply,calls,timers,ctx};
}

test('offline, fallback at 3 s, debounced recovery and same-song refresh preserve valid lyrics',async()=>{
  const {live,song,advance,reply,calls,ctx,timers}=recoveryHarness();
  ctx.navigator.onLine=false;
  reply({error:'offline-no-local-lyrics'});live.setTrack(song);await advance(100);
  assert.equal(calls[0].OfflineHint,true);
  reply({error:'network'});await advance(2899);
  assert.equal(calls[1].OfflineHint,false);
  assert.equal(live.searching,true);
  await advance(1);assert.equal(live.fallback,true);assert.equal(live.pureMusic,false);
  ctx.navigator.onLine=true;
  live.recover();live.recover();live.recover();
  reply({kind:'lrc',lines:[{time:0,text:'sample'}]});
  await advance(510);assert.equal(calls.length,3);
  assert.equal(live.lines.length,1);assert.equal(live.fallback,false);
  const saved=live.lines;
  live.refresh();reply({error:'api'});await advance(100);
  assert.equal(live.lines,saved);assert.equal(live.failure,'api');
  live.destroy();await advance(60000);assert.equal(calls.length,4);assert.equal(timers.size,0);
});

test('long-running request stays on fallback until result and explicit instrumental stops retries',async()=>{
  const {live,song,advance,reply,calls}=recoveryHarness();
  live.setTrack(song);await advance(14700);
  assert.equal(live.failure,'timeout');assert.equal(live.fallback,true);
  reply({pureMusic:true});await advance(2300);
  live.recover();await advance(90000);
  assert.equal(live.pureMusic,true);assert.equal(calls.length,2);
  live.setTrack({...song,ncmId:43,noLyric:true});
  assert.equal(live.searching,false);assert.equal(calls.length,2);
});

test('retry budget is finite, restarts on connectivity, and old timers cannot cross tracks',async()=>{
  const {live,song,advance,reply,calls}=recoveryHarness();
  for(let i=0;i<5;i++)reply({error:'api'});
  live.setTrack(song);await advance(120000);
  assert.equal(calls.length,5);assert.equal(live.fallback,true);
  live.recover();await advance(401);assert.equal(calls.length,6);
  live.setTrack({...song,ncmId:44,instrumental:true});await advance(90000);
  assert.equal(calls.length,6);assert.equal(live.lines.length,0);
});

test('local only never retries online and malformed lines do not qualify as lyrics',async()=>{
  const {live,song,advance,reply,calls}=recoveryHarness({lyricsMode:'local-only'});
  reply({lines:[{time:0,text:'  '}]});live.setTrack(song);
  await advance(5000);live.recover();await advance(20000);
  assert.equal(live.failure,'parse');assert.equal(calls.length,1);assert.equal(live.fallback,true);
});
