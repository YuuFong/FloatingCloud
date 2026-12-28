import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
p=Path(__file__).resolve().parents[1]/'plugin'
core=(p/'core.js').read_text(encoding='utf8')
core+='\n'+(p/'vendor'/'tbl-presentation.js').read_text(encoding='utf8')
main=(p/'main.js').read_text(encoding='utf8')
MOCK='''window.__calls=[];window.__config={};window.plugin={getConfig:(key,def)=>window.__config[key]??def,setConfig:(key,val)=>{window.__config[key]=val;},onLoad:(cb)=>{window.__load=cb},onConfig:(cb)=>{window.__view=cb},onUnload:(cb)=>{window.__unload=cb}};
window.betterncm_native={native_plugin:{call(id,args){window.__calls.push([id,args]);if(id==='floatingcloud.ping')return 'native-loaded';if(id==='floatingcloud.open')return 'started';if(id==='floatingcloud.status')return 'ready';return 'ok';}}};
window.InfLinkApi={getCurrentSong:()=>({ncmId:123,songName:'测试歌曲',authorName:'测试歌手'}),getTimeline:()=>({currentTime:1000}),getPlaybackStatus:()=> 'Playing',addEventListener(){},removeEventListener(){}};
'''
async def run():
 async with async_playwright() as b:
  browser=await b.chromium.launch(executable_path=os.environ.get('FC_BROWSER','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  page=await browser.new_page(viewport={'width':1100,'height':800})
  errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
  escaped=lambda text: text.replace('</script','<\\/script')
  await page.set_content(f'<html><body><script>{MOCK}</script><script>{escaped(core)}</script><script>{escaped(main)}</script><script>window.__load();document.body.appendChild(window.__view());</script></body></html>')
  await page.wait_for_selector('.fc-panel')
  await page.add_style_tag(content='button,input[type=checkbox]{display:none!important}')
  toggle=page.locator('[data-setting="enabled"] input')
  surface=page.locator('.fc-preview-surface')
  await page.evaluate("window.savedPanel=document.querySelector('.fc-panel'); savedPanel.remove()")
  await page.wait_for_timeout(1550)
  await page.evaluate("document.body.append(savedPanel)")
  await toggle.uncheck()
  assert await surface.is_hidden()
  assert not await page.evaluate("window.__config['appearance-v2'].enabled")
  await toggle.check()
  assert await surface.is_visible()
  assert await page.locator('[data-setting="enabled"] .fc-switch-track').is_visible()
  await page.get_by_text('频谱',exact=True).click()
  await page.get_by_text('外观与动画',exact=True).click()
  await page.get_by_text('当前歌曲预览',exact=True).click()
  await page.get_by_text('切换回演示歌词',exact=True).click()
  await page.wait_for_function("document.querySelector('.fc-stage [style*=\"--fc-progress\"]')",timeout=4000)
  await page.evaluate("window.firstFrame=document.querySelector('.fc-stage').innerHTML")
  await page.wait_for_function("document.querySelector('.fc-stage').innerHTML!==firstFrame",timeout=4000)
  await page.get_by_text('打开桌面浮窗',exact=True).click()
  await page.wait_for_timeout(550)
  assert await page.locator('.fc-editor:visible [data-setting="lineGap"]').count()==1
  await page.locator('.fc-editor-select').select_option(label='副歌辉光')
  assert await page.locator('[data-setting="glowNear"]').count()==1
  await page.locator('[data-setting="chorusGlowEnabled"] input').check()
  await page.locator('[data-setting="glowMode"] select').select_option('line')
  assert await page.evaluate("window.__config['appearance-v2'].glowMode==='line'")
  assert await page.locator('.fc-follow-scan').count()==0
  await page.locator('[data-setting="glowMode"] select').select_option('progress')
  assert await page.locator('.fc-follow-scan').count()==1
  assert await page.evaluate("""()=>{
    const panel=document.querySelector('.fc-panel');
    const font=getComputedStyle(panel).fontFamily;
    return [...panel.querySelectorAll('button,input,select,textarea,h2,h3')].every(el=>getComputedStyle(el).fontFamily===font);
  }""")
  await page.evaluate("document.body.style.background='linear-gradient(#973927,#161616)'")
  await page.wait_for_function("getComputedStyle(document.querySelector('.fc-panel')).getPropertyValue('--fc-accent').startsWith('rgb(255,1')")
  await page.evaluate("document.body.style.background='#fafafa';document.body.style.setProperty('--album-color','#146f39')")
  await page.wait_for_function("getComputedStyle(document.querySelector('.fc-panel')).colorScheme==='light'")
  assert await page.evaluate("getComputedStyle(document.querySelector('.fc-panel')).getPropertyValue('--fc-accent').startsWith('rgb(17,94,')")
  calls=await page.evaluate('window.__calls')
  ids=[c[0] for c in calls]
  for id in ['floatingcloud.open','floatingcloud.show','floatingcloud.settings','floatingcloud.lyrics','floatingcloud.timeline']:
   assert id in ids,(id,ids)
  await page.get_by_text('解除浮窗锁定',exact=True).click()
  assert ['floatingcloud.lock',['false']] in calls or 'floatingcloud.lock' in [c[0] for c in await page.evaluate('window.__calls')]
  print('native calls observed',sorted(set(ids)))
  print('panel headers',await page.locator('.fc-panel h2').all_text_contents())
  print('errors:',errors)
  assert not errors,errors
  await browser.close()
asyncio.run(run())
