import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright
html=Path(__file__).resolve().parents[1]/'plugin'/'desktop.html'
async def run():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('FC_BROWSER','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  page=await browser.new_page(viewport={'width':740,'height':220},device_scale_factor=1)
  errors=[]
  page.on('pageerror', lambda ex:errors.append(str(ex)))
  await page.set_content(html.read_text(encoding='utf8'))
  await page.wait_for_timeout(900)
  assert await page.locator('#state').count()==0
  assert await page.locator('#toolbar button').count()==8
  assert await page.locator('.fc-text-highlight').count()>0, 'text mask missing'
  clip=await page.locator('.fc-text-box').first.evaluate('(el)=>el.style.getPropertyValue("--fc-progress")')
  print('word progress:',clip)
  await page.evaluate("document.querySelector('#root').classList.add('controls-open')")
  await page.screenshot(omit_background=True)
  assert not errors, errors
  print('page errors:',errors)
  for scale in [1,1.25,1.5,2]:
   tab=await browser.new_page(viewport={'width':420,'height':300},device_scale_factor=scale)
   tab.on('pageerror',lambda ex:errors.append(str(ex)))
   await tab.set_content(html.read_text(encoding='utf8').replace("view=new RollingView(stage);","view=new RollingView(stage);Object.assign(window,{view,root,toolbar,receive,sample,sent:[]});postAction=msg=>window.sent.push(msg);"))
   await tab.evaluate("""()=>{
     window.sent=[];
     toolbar.style.transition='none';
     receive({type:'timeline',payload:{positionMs:3500,playing:false}});
     receive({type:'lyrics',payload:{trackKey:'test',revision:1,lines:sample}});
   }""")
   await tab.evaluate("""()=>{
      receive({type:'interaction',payload:{lyricClick:true}});
      document.querySelector('#gear').click();
   }""")
   await tab.wait_for_timeout(300)
   assert await tab.evaluate("""()=>{
      const slots=Array.from(toolbar.querySelectorAll('[data-quick]'));
      if(slots.length!==5||slots.some(b=>getComputedStyle(b.querySelector('.quick-icon')).opacity!=='1'))return false;
      const centers=slots.map(b=>{const r=b.querySelector('.quick-icon').getBoundingClientRect();return r.left+r.width/2});
      if(centers.slice(1).some((v,i)=>Math.abs(v-centers[i]-42.75)>.15))throw Error('quick slots '+centers);
      window.quickCenters=centers;
      sent.length=0;
      for(const b of slots)b.click();
      const actions=sent.filter(a=>a!=='controlsOpen');
      document.querySelector('#gear').click();
      return actions.join(',')==='fontSmaller,fontLarger,refreshLyrics,toggleSpectrum,cycleAlign';
   }""")
   await tab.wait_for_timeout(280)
   assert await tab.evaluate('''()=>{const c=[...toolbar.querySelectorAll('.normal-icon')].map(e=>{const r=e.getBoundingClientRect();return r.x+r.width/2});return Math.abs(c[0]-quickCenters[0])<.1 && Math.abs(c[4]-quickCenters[4])<.1}''')
   for align in ['left','center','right']:
    for bg in ['dark','light','gray','mixed']:
     result=await tab.evaluate("""([align,backdrop])=>{
       receive({type:'settings',payload:{debug:true,forceGlow:true,forceBar:true,align,backdrop,fontSize:26,lineGap:11}});
       const row=document.querySelector('.fc-line-primary');
       const rect=el=>el.getBoundingClientRect();
       const text=rect(row.querySelector('.fc-text-base')),bar=rect(toolbar);
       const layout=sent.at(-1).slice(7).split(',').map(Number);
       const icons=Array.from(toolbar.querySelectorAll('.normal-icon'),rect);
       if(icons.length!==8||icons.some(i=>Math.abs(i.top+i.height/2-bar.top-bar.height/2)>.1))throw Error('icon baseline');
       const center=i=>i.left+i.width/2;
       if(Math.abs(center(icons[3])-center(bar))>.1)throw Error('play axis');
       if(Math.abs(center(icons[1])-(center(icons[0])+center(icons[2]))/2)>.12)throw Error('seek midpoint');
       if(icons[7].width>=icons[6].width)throw Error('close size');
       return [layout[2],layout[3]-center(icons[3])*devicePixelRatio,bar.top,
          [icons[0].left,center(bar),icons[7].right][['left','center','right'].indexOf(align)],
          [text.left,text.left+text.width/2,text.right][['left','center','right'].indexOf(align)],
          ...['.fc-text-highlight','.fc-near','.fc-far'].map(k=>rect(row.querySelector(k)).left-text.left)];
     }""",[align,bg])
     assert abs(result[0]-71*scale)<=.5 and abs(result[1])<=.51,result
     assert abs(result[2]-71)<.1 and abs(result[3]-result[4])<.1,result
     assert abs(result[4]-dict(left=60,center=210,right=360.15)[align])<.2,result
     assert max(map(abs,result[5:]))<.2,result
   assert await tab.evaluate("""()=>{
      const glow={fontSize:26,lineGap:11,debug:true,forceGlow:true,chorusGlowEnabled:true};
      receive({type:'settings',payload:glow});
      const source=document.querySelector('.fc-line-primary .fc-halo-source');
      const clip=()=>getComputedStyle(source).clipPath;
      if(clip()==='none')return false;
      receive({type:'settings',payload:{...glow,glowMode:'line'}});
      return source.isConnected && clip()==='none';
   }""")
   assert await tab.evaluate("""()=>{
      receive({type:'work',payload:{top:0,left:0,right:0,width:innerWidth,bottom:600}});
      const virtual=sent.at(-1).slice(7).split(',').map(Number);
      if(virtual[2]!==71 || virtual[3]>innerWidth-16)throw Error('virtualized DPI');
      receive({type:'work',payload:{top:100*devicePixelRatio,left:0,right:0,bottom:600*devicePixelRatio}});
      const layout=sent.at(-1).slice(7).split(',').map(Number);
      const lower=layout[2]>=layout[1] && layout[5]>=layout[2]+layout[4] && toolbar.getBoundingClientRect().top>=200;
      receive({type:'work',payload:{top:0,left:0,right:0,bottom:600*devicePixelRatio}});
      receive({type:'settings',payload:{chorusGlowEnabled:true,lyricsPriority:'word'}});
      const fill=getComputedStyle(document.querySelector('.fc-text-highlight'));
      if(!fill.backgroundImage.includes('linear-gradient') || fill.opacity!=='0.75')return false;
      receive({type:'settings',payload:{chorusGlowEnabled:true,lyricsPriority:'netease'}});
      const shadow=()=>getComputedStyle(document.querySelector('.fc-line-primary .fc-text-highlight')).textShadow;
      for(const mode of ['progress','line']){
        receive({type:'settings',payload:{chorusGlowEnabled:true,enableWordScan:true,lyricsPriority:'netease',glowMode:mode}});
        for(const chorus of [false,true,false]){
          view.update(view.index,.5,3500,chorus);
          if((shadow()!=='none')!==chorus)throw Error('Unexpected scan shadow '+mode+' '+chorus);
        }
      }
      return lower && !root.classList.contains('below');
   }""")
   await tab.evaluate("""()=>{
      receive({type:'settings',payload:{lineGap:-8,fontSize:26}});
      receive({type:'lyrics',payload:{trackKey:'test',revision:2,lines:sample}});
      window.savedNode=view.rows[0].firstChild;
      receive({type:'settings',payload:{lineGap:-8,fontSize:26,glowNear:10}});
   }""")
   assert await tab.evaluate("view.index===1 && savedNode===view.rows[0].firstChild && view.pitch===29 && !root.classList.contains('debug')")
   await tab.evaluate("receive({type:'timeline',payload:{positionMs:6600,playing:false}})")
   await tab.wait_for_function("view.index===2 && !view.busy")
   assert await tab.evaluate("""()=>{
     const work=(left,right)=>receive({type:'work',payload:{left,right,width:420,top:0,bottom:600}});
     for(const align of ['left','right']){
       work(0,0);
       receive({type:'settings',payload:{align}});
       const edge=()=>view.rows[0].querySelector('.fc-text-base').getBoundingClientRect()[align];
       const initial=edge();
       for(const distance of [32,75,110,150,195]){
         work(align==='left'?distance:0,align==='right'?distance:0);
         const bar=toolbar.getBoundingClientRect();
         if(Math.abs(edge()-initial)>.1)throw Error('drag resisted '+align+' '+distance);
         if(bar.left<(align==='left'?distance:0)-.2||bar.right>420-(align==='right'?distance:0)+.2)throw Error('toolbar overflow');
       }
     }
     work(0,0);
     return !view.settings.rollBlur;
   }""")
   if scale==1:
    for pair in [False,True]:
     await tab.evaluate("""pair=>{
       receive({type:'settings',payload:{rollBlur:true,showTranslation:pair,animationSpeed:.5}});
       receive({type:'timeline',payload:{positionMs:1000,playing:false}});
       receive({type:'lyrics',payload:{trackKey:'focus'+pair,lines:sample.map(l=>({...l,translation:'translated'}))}});
     }""",pair)
     await tab.wait_for_function('view.index===0 && !view.busy')
     await tab.evaluate("receive({type:'timeline',payload:{positionMs:3400,playing:false}})")
     await tab.wait_for_function("view.rows[0].getAnimations().some(a=>a.animationName==='fc-focus-out')",timeout=2500)
     assert await tab.evaluate("""pair=>{
       const out=view.rows[0].getAnimations().find(a=>a.animationName==='fc-focus-out');
       const incoming=view.rows[2].getAnimations().find(a=>a.animationName==='fc-focus-in');
       const radii=f=>f.effect.getKeyframes().map(k=>parseFloat(k.filter.slice(5)));
       return (pair || getComputedStyle(view.rows[1]).filter==='none') &&
           radii(out)[0]===0 && radii(out).at(-1)>0 &&
           radii(incoming)[0]>0 && radii(incoming).at(-1)===0 &&
           (!pair || view.rows[3].getAnimations().some(a=>a.animationName==='fc-focus-in'));
     }""",pair)
     await tab.wait_for_function("view.index===1 && !view.busy")
     assert await tab.evaluate("view.rows.slice(0,2).every(r=>getComputedStyle(r).filter==='none') && getComputedStyle(view.rows[2]).filter.startsWith('blur')")
     await tab.evaluate("receive({type:'timeline',payload:{positionMs:1300,playing:false}})")
     await tab.wait_for_function("view.track.classList.contains('fc-reverse') && view.rows[0].classList.contains('fc-focusing')",timeout=2000)
     if not pair:
      assert await tab.evaluate("getComputedStyle(view.rows[1]).filter==='none'")
     await tab.wait_for_function("view.index===0 && !view.busy")
     assert await tab.evaluate("view.rows.slice(0,2).every(r=>getComputedStyle(r).filter==='none')")
   for align in ['left','right','center']:
    assert await tab.evaluate("""align=>{
      receive({type:'settings',payload:{align,fontSize:26,enableWordScan:true}});
      const make=text=>[{text,time:0,duration:10000,words:[]}];
      const row=view.rows[0],rect=()=>row.querySelector('.fc-text-base').getBoundingClientRect();
      const show=text=>{view.setLines(make(text));view.update(0,0,0)};
      show('A');
      const anchor=rect();
      // Fits the window but exceeds the fixed side-aligned viewport.
      show('A'.repeat(Math.ceil(350/anchor.width)));
      if(align==='center'){
        if(row.fcTravel)throw Error('center width changed');
      }else{
        if(!row.fcTravel)throw Error('borrowed margin '+align);
        const x=rect().left;
        if(align==='left'&&Math.abs(anchor.left-x)>1)throw Error('left anchor');
        view.update(0,.04,400);
        if(rect().left>=x)throw Error('delayed scroll');
        view.update(0,1,10000);
        if(align==='right'&&Math.abs(anchor.right-rect().right)>1)throw Error('right anchor');
      }
      show('We walk along the river until the last lights disappear behind the hills');
      const first=rect();
      if(!row.fcTravel||first.left<0||getComputedStyle(row).maskImage==='none')throw Error('overflow '+align);
      view.update(0,.5,5000);
      const middle=rect();
      view.update(0,1,9999);
      const end=rect();
      if(!(first.left>middle.left&&middle.left>end.left&&end.right<=420))throw Error('scroll '+align);
      view.update(0,.5,5000);
      if(Math.abs(rect().left-middle.left)>.1)throw Error('seek '+align);
      show('short');
      return !row.fcTravel && getComputedStyle(row).maskImage==='none';
    }""",align)
   for width in [240,300,740]:
    await tab.set_viewport_size({'width':width,'height':300})
    assert await tab.evaluate("""()=>{
      receive({type:'settings',payload:{iconSize:26,barGap:0}});
      return [...toolbar.querySelectorAll('[data-action^=seek]')].every(b=>{
       const slot=b.getBoundingClientRect(),icon=b.querySelector('.normal-icon').getBoundingClientRect();
       return icon.left>=slot.left-.1 && icon.right<=slot.right+.1;
      });
    }""")
   await tab.close()
  assert not errors,errors
  print('Alignment, layout bridge, upgrade, live glow and compact roll passed')
  await browser.close()
asyncio.run(run())
