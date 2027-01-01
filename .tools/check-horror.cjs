const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {spawn} = require('node:child_process');
(async () => {
  const profile = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(), 'arcade-horror-'));
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-first-run','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;
  try {
    let port;
    for (let i=0;i<120&&!port;i++) {try{port=(await fs.readFile(profile+'/DevToolsActivePort','utf8')).split('\n')[0]}catch{await new Promise(r=>setTimeout(r,150))}}
    const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
    let id=0;const waits=new Map(), errors=[];
    ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const [r,j]=waits.get(m.id); waits.delete(m.id);m.error?j(Error(m.error.message)):r(m.result);}else if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);else if(m.method==='Network.responseReceived' && m.params.response.status>=400 && !m.params.response.url.endsWith('favicon.ico')) errors.push(m.params.response.url);};
    const send=(method,params={})=>new Promise((r,j)=>{waits.set(++id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
    const ev=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);return result.result.value;};
    const wait=async e=>{for(let i=0;i<180;i++){if(await ev(e))return;await new Promise(r=>setTimeout(r,150));}throw Error('Timeout '+e)};
    const size=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const shot=async name=>{const s=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile('design/arcade-menu/horror-'+name+'.png',Buffer.from(s.data,'base64'))};
    const key=async(key,vk)=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:vk,...(key==='Enter'?{text:'\r'}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:vk})};
    const click=async (x,y)=>{await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})};
    await send('Runtime.enable');await send('Network.enable');await send('Page.enable');
    await size(610,530);await send('Page.navigate',{url:'http://127.0.0.1:5173/arcadescreen.html'});
    await wait("document.readyState==='complete'&&typeof showProjects==='function'");await ev("document.fonts.ready.then(()=>true)");
    await ev("new Promise((r,j)=>{const i=new Image();i.onload=r.bind(null,true);i.onerror=j;i.src='/arcade-assets/night-wall.png'})");
    const buttons=[['projects','projects'],['experience','experience'],['contact','contact']];
    for(const [w,h] of [[610,530],[390,700],[320,568],[667,320],[1440,900]]) {
      await size(w,h); await ev("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
      assert.equal(await ev("document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight"),true);
      assert.deepEqual(await ev("[...document.querySelectorAll('button,a[href],input,[tabindex]')].filter(e=>e.tabIndex>=0&&e.getClientRects().length).map(e=>e.textContent.trim())"),['Projects','Experience','Contact']);
      assert.equal(await ev("[...document.querySelectorAll('.terminal-key')].every(e=>{const r=e.getBoundingClientRect();return r.height>=44&&r.right<=innerWidth&&r.bottom<=innerHeight&&e.scrollWidth<=e.clientWidth+1;})"),true);
      if(w===610||w===390) await shot(w+'x'+h);
      for(const [section,view] of buttons) {
        const pos=await ev("(()=>{let r=document.querySelector('[data-section="+section+"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
        if(w===390){await send('Emulation.setTouchEmulationEnabled',{enabled:true});await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pos[0],y:pos[1]}]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await send('Emulation.setTouchEmulationEnabled',{enabled:false})}else await click(...pos);
        await wait("document.body.dataset.view==='"+view+"'");await key('Escape',27);await wait("document.body.dataset.view==='menu'");assert.equal(await ev('document.activeElement.dataset.section'),section);
      }
    }
    await key('Home',36);await key('ArrowDown',40);assert.equal(await ev('document.activeElement.dataset.section'),'experience');await key('Enter',13);await wait("document.body.dataset.view==='experience'");await key('Escape',27);
    console.log('Direct menu passed: five sizes, target count, hit boxes, mouse, touch, arrow keys, Escape and restored focus.');
    await size(1100,800);await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await send('Page.navigate',{url:'http://127.0.0.1:5173/'});await wait("document.querySelector('#enter-arcade')&&!document.querySelector('#enter-arcade').hidden");
    await ev("new Promise(r=>setTimeout(r,1600))");await shot('cabinet-entry');
    await ev("document.querySelector('#enter-arcade').click()");await wait("document.querySelector('iframe')?.contentDocument?.querySelector('.terminal-key') && !document.querySelector('#exit-arcade').hidden");
    await ev("new Promise(r=>setTimeout(r,850))");await shot('in-cabinet');
    const pos=await ev("(()=>{const f=document.querySelector('iframe'),b=f.getBoundingClientRect(),r=f.contentDocument.querySelector('[data-section=projects]').getBoundingClientRect();return [b.x+(r.x+r.width/2)*b.width/f.clientWidth,b.y+(r.y+r.height/2)*b.height/f.clientHeight]})()");
    await click(...pos);await wait("document.querySelector('iframe').contentDocument.body.dataset.view==='projects'");assert.deepEqual(errors,[]);console.log('Live cabinet passed: zoom, embedded menu, real hit test and project navigation. No page errors.');
  }finally{ws?.close();chrome.kill();}
})().catch(e=>{console.error(e);process.exitCode=1});

