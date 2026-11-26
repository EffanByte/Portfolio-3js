const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'portfolio-arcade-'));
  const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-pipe',
    '--no-sandbox', '--disable-extensions', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--no-first-run', '--no-default-browser-check', 'about:blank'
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  try {
    const pending = new Map(), errors = [], requests = [];
    let id = 0, sessionId, buffer = '', expectedFallback = false;
    const serve = async request => {
      try {
        const url = new URL(request.request.url);
        requests.push(url.pathname);
        if (url.pathname === '/favicon.ico') {
          await send('Fetch.fulfillRequest', { requestId: request.requestId, responseCode: 204 });
          return;
        }
        assert.equal(url.hostname, 'portfolio.test', 'No external runtime dependencies');
        const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
        assert(!relative.split('/').includes('..'));
        let file = path.resolve(relative);
        try { await fs.access(file); } catch { file = path.resolve('public', relative); }
        let body = await fs.readFile(file);
        if (file.endsWith('.js')) {
          body = Buffer.from(body.toString().replace(/(['"])three\1/g, "'/node_modules/three/build/three.module.js'")
            .replace(/(['"])three\/addons\//g, '$1/node_modules/three/examples/jsm/'));
        }
        if (file === path.resolve('main.js')) {
          body = Buffer.from(body.toString() + '\nwindow.__arcadeVerification = { scene, camera, renderer, spotlight, spotlightFlicker, syncSpotlightFlicker, updateSpotlightBeam, lightSound, get neonMarquee() { return neonMarquee; }, get atmosphere() { return atmosphere; }, get atmosphereTimer() { return atmosphereTimer; }, get spotlightBeam() { return spotlightBeam; }, get floor() { return floor; }, get cabinetBounds() { return cabinetBounds; } };');
        }
        const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' }[path.extname(file)] ?? 'application/octet-stream';
        await send('Fetch.fulfillRequest', { requestId: request.requestId, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: mime }], body: body.toString('base64') });
      } catch (error) {
        if (error.message.includes('Invalid InterceptionId')) return;
        await send('Fetch.fulfillRequest', { requestId: request.requestId, responseCode: 404, body: '' }).catch(() => {});
        errors.push(`Asset: ${request.request.url}: ${error.message}`);
      }
    };
    const receive = message => {
      if (message.id) {
        const request = pending.get(message.id); pending.delete(message.id);
        message.error ? request.reject(Error(JSON.stringify(message.error))) : request.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error' && !expectedFallback) errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
      else if (message.method === 'Fetch.requestPaused') serve(message.params);
    };
    browser.stdio[4].on('data', data => {
      buffer += data.toString();
      let end;
      while ((end = buffer.indexOf('\0')) >= 0) {
        const message = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        if (message) receive(JSON.parse(message));
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const requestId = ++id; pending.set(requestId, { resolve, reject });
      browser.stdio[3].write(JSON.stringify({ id: requestId, method, params, ...(sessionId && method !== 'Browser.close' ? { sessionId } : {}) }) + '\0');
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async expression => {
      for (let attempt = 0; attempt < 250; attempt++) {
        if (await evaluate(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error(`Timed out: ${expression}`);
    };
    const clickPoint = async point => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
    };
    const click = async selector => clickPoint(await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`));
    const clickScreen = async selector => clickPoint(await evaluate(`(() => {
      const f = document.querySelector('.arcade-screen-frame'), box = f.getBoundingClientRect();
      const r = f.contentDocument.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: box.x + (r.x + r.width / 2) * box.width / f.clientWidth,
        y: box.y + (r.y + r.height / 2) * box.height / f.clientHeight };
    })()`));
    const capture = async name => {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await fs.writeFile(path.resolve('design', name), Buffer.from(shot.data, 'base64'));
    };
    const drawRate = () => evaluate(`new Promise(resolve => {
      const before = window.__drawCalls, start = performance.now();
      setTimeout(() => resolve((window.__drawCalls - before) * 1000 / (performance.now() - start)), 1500);
    })`);
    const target = await send('Target.createTarget', { url: 'about:blank' });
    sessionId = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__drawCalls = 0;
      window.__audioStarts = [];
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const original = WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name] = function(...args) {
          window.__drawCalls++;
          const level = window.__arcadeVerification?.spotlight.intensity;
          if (level !== undefined && level !== window.__lastDrawLight) {
            window.__drawLightChange = Math.abs(level - (window.__lastDrawLight ?? level));
            window.__lastDrawLight = level;
          }
          const result = original.apply(this, args);
          window.__lastDrawAt = performance.now();
          return result;
        };
      }
      const startAudio = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(when = 0, ...args) {
        window.__audioStarts.push({ loop: this.loop, duration: this.buffer?.duration,
          leadMs: (when ? when - this.context.currentTime : 0) * 1000,
          sinceDrawMs: performance.now() - (window.__lastDrawAt ?? 0),
          lightChange: window.__drawLightChange ?? 0 });
        return startAudio.call(this, when, ...args);
      };
    ` });
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1.5, mobile: false });
    await send('Page.navigate', { url: 'http://portfolio.test/' });
    await waitFor("!!document.getElementById('enter-arcade') && !document.getElementById('enter-arcade').hidden");
    assert.equal(await evaluate("document.querySelectorAll('iframe').length"), 0, 'Portfolio is not loaded before clicking');
    const models = requests.filter(url => /\.(glb|gltf|fbx)$/i.test(url));
    assert.deepEqual(models, ['/arcade-machine/Arcade_Machine.glb'], 'Only the cabinet loads');
    assert(!requests.some(url => /ammo|pool|counter|vending|Rain|Room/.test(url)), 'No room models or physics load');
    await waitFor('!!window.__arcadeVerification.floor?.material.map.image?.width && !!window.__arcadeVerification.floor?.material.normalMap.image?.width');
    await waitFor('!!window.__arcadeVerification.neonMarquee');
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert(requests.includes('/fonts/tilt-neon/portfolio-neon.typeface.json'), 'Neon font is loaded locally');
    const neon = await evaluate(`(() => {
      const a = window.__arcadeVerification, sign = a.neonMarquee;
      const letters = sign.children.filter(mesh => mesh.userData.text);
      const gl = a.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const read = () => { const bytes = new Uint8Array(width * height * 4); a.renderer.render(a.scene, a.camera); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes); return bytes; };
      const meshes = sign.children.filter(object => object.isMesh);
      meshes.forEach(mesh => mesh.visible = false); const without = read();
      meshes.forEach(mesh => mesh.visible = true); const withSign = read();
      let brightPixels = 0, changedPixels = 0;
      for (let i = 0; i < without.length; i += 4) {
        if (Math.abs(withSign[i] - without[i]) > 12) changedPixels++;
        if (withSign[i] - without[i] > 40 && withSign[i] > 180 && withSign[i + 1] > 100) brightPixels++;
      }
      return { text: sign.userData.text, sourceFont: sign.userData.sourceFont,
        lines: letters.map(mesh => mesh.userData.text),
        depths: letters.map(mesh => mesh.geometry.boundingBox.max.z - mesh.geometry.boundingBox.min.z),
        aboveScreen: sign.position.y > 1.7, brightPixels, changedPixels,
        hasHalo: !!sign.getObjectByName('Marquee amber halo'),
        hasLightSpill: !!sign.getObjectByName('Neon marquee light spill'), glError: gl.getError() };
    })()`);
    assert.equal(neon.text, "EFFAN'S PORTFOLIO");
    assert.deepEqual(neon.lines, ["EFFAN'S", 'PORTFOLIO']);
    assert(neon.depths.every(depth => depth > 0.002), 'Marquee lettering is real extruded geometry');
    assert(neon.aboveScreen && neon.hasHalo && neon.hasLightSpill);
    assert(neon.brightPixels > 300, 'Neon lettering is visibly luminous: ' + JSON.stringify(neon));
    assert.equal(neon.glError, 0);
    assert(requests.includes('/Floor.webp') && requests.includes('/floor-normal-small.webp'), 'Wood floor uses its local color and compact normal maps');
    const initialFogTime = await evaluate('window.__arcadeVerification.atmosphere.uniforms.time.value');
    assert.notEqual(await evaluate('window.__arcadeVerification.atmosphereTimer'), null, 'Entry mist has a drift timer');
    assert(!requests.some(url => url.startsWith('/audio/')), 'Audio is deferred until the visitor enables it');
    assert.equal(await evaluate('window.__arcadeVerification.lightSound.context'), null, 'No audio context starts on load');
    assert.equal(await evaluate("document.querySelector('#toggle-sound').getAttribute('aria-pressed')"), 'true', 'Sound defaults to on');
    // Sound is on by default and starts with the first interaction anywhere.
    await clickPoint({ x: 6, y: 6 });
    await waitFor('window.__arcadeVerification.lightSound.playing && window.__arcadeVerification.lightSound.humGain.gain.value > 0.054');
    const audioPlayback = await evaluate(`(() => {
      const audio = window.__arcadeVerification.lightSound;
      return { duration: audio.humBuffer.duration, loop: audio.humSource.loop, humGain: audio.humGain.gain.value,
        tinkBuffers: audio.tinkBuffers.length, played: audio.context.currentTime > 0,
        pressed: document.querySelector('#toggle-sound').getAttribute('aria-pressed') };
    })()`);
    assert(audioPlayback.duration > 1.8 && audioPlayback.duration < 2 && audioPlayback.loop && audioPlayback.played);
    assert(Math.abs(audioPlayback.humGain - 0.055) < 0.001, 'Hum stays at a slight background level');
    assert.equal(audioPlayback.tinkBuffers, 3);
    assert(!requests.includes('/audio/fluorescent-flicker.mp3'), 'The original unsynchronized recording does not play');
    assert.equal(audioPlayback.pressed, 'true');
    await click('#toggle-sound');
    await waitFor("window.__arcadeVerification.lightSound.context.state === 'suspended'");
    assert.equal(await evaluate('window.__arcadeVerification.lightSound.voices.size'), 0, 'Muting cancels tink tails');
    await click('#toggle-sound');
    await waitFor('window.__arcadeVerification.lightSound.playing');
    const flickerLevels = await evaluate(`new Promise(resolve => {
      const audit = window.__arcadeVerification;
      audit.syncSpotlightFlicker();
      const levels = new Set([audit.spotlight.intensity]);
      const sample = setInterval(() => levels.add(audit.spotlight.intensity), 16);
      setTimeout(() => { clearInterval(sample); resolve([...levels]); }, 3100);
    })`);
    assert(flickerLevels.length > 1, 'Overhead spotlight visibly changes intensity during a burst');
    assert(await evaluate('window.__arcadeVerification.atmosphere.uniforms.time.value') > initialFogTime, 'Scene mist actually drifts');
    const tinkSync = await evaluate(`(() => {
      const starts = window.__audioStarts.filter(event => !event.loop);
      return { count: starts.length, maxSinceDrawMs: Math.max(0, ...starts.map(event => event.sinceDrawMs)),
        maxLeadMs: Math.max(0, ...starts.map(event => event.leadMs)),
        minLightChange: Math.min(...starts.map(event => event.lightChange)),
        sampleDurations: starts.map(event => event.duration) };
    })()`);
    assert(tinkSync.count > 0, 'Actual buffer playback accompanies the flicker');
    assert(tinkSync.maxSinceDrawMs < 32 && tinkSync.maxLeadMs <= 12, 'Tinks are scheduled on the frame that renders the light change: ' + JSON.stringify(tinkSync));
    assert(tinkSync.minLightChange >= 5.5, 'Every tink corresponds to a visible light-intensity change');
    assert(tinkSync.sampleDurations.every(duration => duration > 0.3 && duration < 0.34), 'Only separated tink clips play');
    // Stable lighting gives repeatable screenshots and idle draw measurements.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await waitFor('window.__arcadeVerification.spotlightFlicker.timer === null');
    await waitFor('window.__arcadeVerification.atmosphereTimer === null');
    const atmosphere = await evaluate(`(() => {
      const a = window.__arcadeVerification, group = a.atmosphere.group;
      const gl = a.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const read = () => { const bytes = new Uint8Array(width * height * 4); a.renderer.render(a.scene, a.camera); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes); return bytes; };
      group.visible = false; const without = read();
      group.visible = true; const withFog = read();
      let changedPixels = 0, readableFogPixels = 0, peakBrightness = 0, brightness = 0;
      for (let i = 0; i < without.length; i += 4) {
        const delta = Math.max(withFog[i] - without[i], withFog[i + 1] - without[i + 1], withFog[i + 2] - without[i + 2]);
        if (delta > 0) { changedPixels++; brightness += delta; peakBrightness = Math.max(peakBrightness, delta); }
        if (delta >= 12) readableFogPixels++;
      }
      const display = a.scene.getObjectByName('Arcade display');
      const center = display.getWorldPosition(a.camera.position.clone()).project(a.camera);
      const x = Math.floor((center.x * 0.5 + 0.5) * width), y = Math.floor((center.y * 0.5 + 0.5) * height);
      const p = (y * width + x) * 4;
      return { changedPixels, readableFogPixels, peakBrightness, averageBrightness: brightness / Math.max(1, changedPixels),
        screenUnchanged: withFog[p] === without[p] && withFog[p + 1] === without[p + 1] && withFog[p + 2] === without[p + 2],
        depthWritesDisabled: group.children.every(mesh => !mesh.material.depthWrite),
        motionPaused: a.atmosphereTimer === null, globalFogDensity: a.scene.fog.density };
    })()`);
    await capture('arcade-fog-desktop.png');
    assert(atmosphere.readableFogPixels > 15000 && atmosphere.peakBrightness >= 40, 'Scene fog has clearly visible contrast: ' + JSON.stringify(atmosphere));
    assert(atmosphere.peakBrightness < 85 && atmosphere.averageBrightness < 22, 'Fog preserves the dark mood: ' + JSON.stringify(atmosphere));
    assert(atmosphere.screenUnchanged && atmosphere.depthWritesDisabled, 'Fog respects the cabinet and display');
    const haze = await evaluate(`(() => {
      const a = window.__arcadeVerification, beam = a.spotlightBeam;
      const gl = a.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const read = () => { const bytes = new Uint8Array(width * height * 4); a.updateSpotlightBeam(); a.renderer.render(a.scene, a.camera); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes); return bytes; };
      const opacity = beam.material.uniforms.opacity, originalOpacity = opacity.value;
      opacity.value = 0; const without = read();
      opacity.value = originalOpacity; const withHaze = read();
      let changedPixels = 0, peakBrightness = 0;
      for (let i = 0; i < without.length; i += 4) {
        const delta = Math.max(withHaze[i] - without[i], withHaze[i + 1] - without[i + 1], withHaze[i + 2] - without[i + 2]);
        if (delta > 0) { changedPixels++; peakBrightness = Math.max(peakBrightness, delta); }
      }
      const display = a.scene.getObjectByName('Arcade display');
      const center = display.getWorldPosition(a.camera.position.clone()).project(a.camera);
      const x = Math.floor((center.x * 0.5 + 0.5) * width);
      const y = Math.floor((center.y * 0.5 + 0.5) * height);
      const p = (y * width + x) * 4;
      const screenUnchanged = withHaze[p] === without[p] && withHaze[p + 1] === without[p + 1] && withHaze[p + 2] === without[p + 2];
      const originalLight = a.spotlight.intensity;
      a.spotlight.intensity = 0; const lightOff = read();
      const disappearsWithLight = !beam.visible && beam.material.uniforms.lightLevel.value === 0;
      opacity.value = 0; const lightOffWithoutHaze = read();
      let offDifference = 0;
      for (let i = 0; i < lightOff.length; i++) if (lightOff[i] !== lightOffWithoutHaze[i]) offDifference++;
      opacity.value = originalOpacity; a.spotlight.intensity = originalLight; read();
      return { changedPixels, peakBrightness, screenUnchanged, disappearsWithLight, offDifference, depthWrite: beam.material.depthWrite };
    })()`);
    await capture('arcade-soft-cone-desktop.png');
    assert(haze.changedPixels > 10000 && haze.peakBrightness >= 3, 'Soft haze is perceptible in rendered pixels: ' + JSON.stringify(haze));
    assert(haze.peakBrightness <= 12, 'Haze remains extremely faint: ' + JSON.stringify(haze));
    assert(haze.screenUnchanged, 'Haze does not wash over the display');
    assert(haze.disappearsWithLight && haze.offDifference === 0, 'No haze remains when the spotlight goes out');
    assert.equal(haze.depthWrite, false, 'Transparent haze does not obscure opaque objects');
    const lighting = await evaluate(`(() => {
      const a = window.__arcadeVerification, light = a.spotlight;
      const gl = a.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const read = () => { const bytes = new Uint8Array(width * height * 4); a.renderer.render(a.scene, a.camera); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes); return bytes; };
      a.floor.visible = false; const dark = read();
      a.floor.visible = true; const lit = read();
      let floorPixels = 0, readableFloorPixels = 0, brightness = 0, peakBrightness = 0;
      for (let i = 0; i < lit.length; i += 4) {
        const delta = (lit[i] - dark[i]) * 0.2126 + (lit[i + 1] - dark[i + 1]) * 0.7152 + (lit[i + 2] - dark[i + 2]) * 0.0722;
        if (delta > 0.1) { floorPixels++; brightness += delta; peakBrightness = Math.max(peakBrightness, delta); }
        if (delta >= 8) readableFloorPixels++;
      }
      let ambientLightIntensity = 0, hemisphereLightIntensity = 0, lightProbeIntensity = 0;
      a.scene.traverse(object => {
        if (object.isAmbientLight) ambientLightIntensity += object.intensity;
        if (object.isHemisphereLight) hemisphereLightIntensity += object.intensity;
        if (object.isLightProbe) lightProbeIntensity += object.intensity;
      });
      return { ambientLightIntensity, hemisphereLightIntensity, lightProbeIntensity,
        hasEnvironmentLight: a.scene.environment !== null,
        spotlightAboveCabinet: light.position.y > a.cabinetBounds.max.y,
        targetInsideCabinet: a.cabinetBounds.containsPoint(light.target.position),
        floorBelowCabinet: a.floor.position.y < a.cabinetBounds.min.y,
        castsShadow: light.castShadow, floorReceivesShadow: a.floor.receiveShadow,
        floorPixels, readableFloorPixels, averageFloorBrightness: brightness / Math.max(1, floorPixels), peakFloorBrightness: peakBrightness,
        glError: gl.getError() };
    })()`);
    assert(lighting.spotlightAboveCabinet && lighting.targetInsideCabinet && lighting.floorBelowCabinet);
    assert(lighting.castsShadow && lighting.floorReceivesShadow);
    assert.equal(lighting.ambientLightIntensity, 0, 'Ambient lighting is completely zero');
    assert.equal(lighting.hemisphereLightIntensity + lighting.lightProbeIntensity, 0, 'No indirect fill lights');
    assert.equal(lighting.hasEnvironmentLight, false, 'No environment lighting');
    assert(lighting.floorPixels > 1000, 'Floor is visible around the cabinet');
    // The feathered perimeter adds many almost-black pixels; check the lit patch itself.
    assert(lighting.readableFloorPixels > 1000 && lighting.peakFloorBrightness > 12, 'Wood floor is perceptible under direct light: ' + JSON.stringify(lighting));
    assert(lighting.averageFloorBrightness < 12 && lighting.peakFloorBrightness < 35, 'Floor remains dim: ' + JSON.stringify(lighting));
    assert.equal(lighting.glError, 0);
    const entry = await evaluate("(() => { const r = document.getElementById('enter-arcade').getBoundingClientRect(); return { centerX: r.x + r.width / 2, centerY: r.y + r.height / 2, width: r.width, height: r.height }; })()");
    assert(Math.abs(entry.centerX - 683) < 30, 'Cabinet is horizontally centered');
    assert(entry.height > 350 && entry.height < 700, 'Cabinet is comfortably framed');
    const idleDrawRate = await drawRate();
    assert.equal(idleDrawRate, 0, 'Idle cabinet does not render continuously');
    const steadyTinks = await evaluate('window.__audioStarts.filter(event => !event.loop).length');
    await drawRate();
    assert.equal(await evaluate('window.__audioStarts.filter(event => !event.loop).length'), steadyTinks, 'No independent tinks play while the light is steady');
    await capture('arcade-entry-desktop.png');
    await capture('arcade-neon-desktop.png');
    await click('#enter-arcade');
    await waitFor("!!document.querySelector('.arcade-screen-frame')?.contentDocument?.querySelector('[data-section=projects]') && !document.getElementById('exit-arcade').hidden");
    await waitFor("document.querySelector('.arcade-screen-frame').contentDocument.readyState === 'complete'");
    const readingDrawRate = await drawRate();
    assert.equal(readingDrawRate, 0, 'Reading does not render continuously');
    assert(Math.abs(await evaluate('window.__arcadeVerification.lightSound.humGain.gain.value') - 0.018) < 0.001, 'Hum is quieter in the portfolio view');
    assert.equal(await evaluate('window.__arcadeVerification.lightSound.voices.size'), 0, 'Portfolio entry cancels tink tails');
    assert.equal(await evaluate('window.__arcadeVerification.spotlightBeam.visible'), false, 'Haze fades out in the portfolio view');
    assert.equal(await evaluate('window.__arcadeVerification.spotlightFlicker.timer'), null, 'Reading pauses the spotlight flicker');
    assert.equal(await evaluate('window.__arcadeVerification.atmosphereTimer'), null, 'Reading stops mist animation');
    assert.equal(await evaluate('window.__arcadeVerification.atmosphere.group.visible'), false, 'Mist fades out during the portfolio zoom');
    await capture('arcade-open-desktop.png');
    await clickScreen('[data-section=projects]');
    await waitFor("document.querySelector('.arcade-screen-frame').contentDocument.querySelectorAll('.project-card').length === 7");
    await clickScreen('.project-card');
    assert.equal(await evaluate("document.querySelector('.arcade-screen-frame').contentDocument.getElementById('project-detail-view').hidden"), false, 'Real pointer input opens project detail');
    await click('#exit-arcade');
    await waitFor("!document.getElementById('enter-arcade').hidden");
    assert.equal(await evaluate('window.__arcadeVerification.spotlightBeam.visible'), true, 'Haze returns with the cabinet');
    await waitFor('window.__arcadeVerification.lightSound.humGain.gain.value > 0.054');
    assert.equal(await evaluate("document.querySelectorAll('iframe').length"), 0, 'Closing removes the media frame');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await waitFor("document.getElementById('enter-arcade').getBoundingClientRect().right < 390");
    await capture('arcade-entry-mobile.png');
    await capture('arcade-neon-mobile.png');
    await capture('arcade-fog-mobile.png');
    await capture('arcade-soft-cone-mobile.png');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await evaluate("document.getElementById('enter-arcade').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor("!document.getElementById('exit-arcade').hidden && !!document.querySelector('.arcade-screen-frame')?.contentDocument?.querySelector('[data-section=projects]')");
    await capture('arcade-open-mobile.png');
    await click('#exit-arcade');
    await waitFor("!document.getElementById('enter-arcade').hidden");
    await send('Emulation.setDeviceMetricsOverride', { width: 3840, height: 2160, deviceScaleFactor: 2, mobile: false });
    await waitFor("document.getElementById('c').width * document.getElementById('c').height <= 1440000");
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await waitFor('window.__arcadeVerification.spotlightFlicker.timer !== null');
    await evaluate("Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'))");
    assert.equal(await evaluate('window.__arcadeVerification.spotlightFlicker.timer'), null, 'Hidden pages cancel the flicker timer');
    assert.equal(await evaluate('window.__arcadeVerification.atmosphereTimer'), null, 'Hidden pages stop mist animation');
    await waitFor("window.__arcadeVerification.lightSound.context.state === 'suspended'");
    assert.equal(await evaluate('window.__arcadeVerification.lightSound.voices.size'), 0, 'Hidden pages cancel tink tails');
    assert.equal(await drawRate(), 0, 'Hidden page does not render');
    await evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))");
    await waitFor('window.__arcadeVerification.lightSound.playing');
    await click('#toggle-sound');
    await waitFor("window.__arcadeVerification.lightSound.context.state === 'suspended'");
    await send('Page.navigate', { url: 'http://portfolio.test/arcadescreen.html' });
    await waitFor("document.readyState === 'complete' && typeof showProjects === 'function'");
    // The portfolio's only canvas is its 2D horror background; it needs no WebGL.
    assert.equal(await evaluate("[...document.querySelectorAll('canvas')].filter(c => c.id !== 'horror-canvas').length"), 0, 'Direct portfolio works without WebGL');
    await evaluate("document.querySelector('[data-section=experience]').click()");
    assert.equal(await evaluate("document.getElementById('experience-view').hidden"), false);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "HTMLCanvasElement.prototype.getContext = () => null" });
    expectedFallback = true;
    await send('Page.navigate', { url: 'http://portfolio.test/' });
    await waitFor("!!document.getElementById('scene-status') && !document.getElementById('scene-status').hidden");
    assert.equal(await evaluate("document.querySelector('#scene-status a').getAttribute('href')"), '/arcadescreen.html', 'The fallback message links to the portfolio');
    assert.deepEqual(errors, [], 'No browser errors');
    const result = { passed: true, models, neon, lighting, haze, atmosphere, flickerLevels, audioPlayback, tinkSync, audioMuteAndHiddenPause: true, idleDrawCallsPerSecond: idleDrawRate, readingDrawCallsPerSecond: readingDrawRate, entry, desktopPointerNavigation: true, mobileKeyboardEntry: true, webglFallback: true, errors };
    await fs.writeFile('design/arcade-entry-verification.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    // Chrome can exit without replying to Browser.close; do not leave the check hanging.
    await Promise.race([send('Browser.close'), new Promise(resolve => setTimeout(resolve, 1000))]);
  } finally {
    if (browser.exitCode === null) browser.kill();
    browser.stdio[3].destroy();
    browser.stdio[4].destroy();
    browser.unref();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
