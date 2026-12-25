// Yayın paneli sunucusu: OBS'yi obs-websocket ile yönetir. Yalnız 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('.', import.meta.url));
const cfg = JSON.parse(fs.readFileSync(DIR + 'config.json'));
const STATE = DIR + 'state.json';
const SCENE = 'Yayın', EKRAN = 'Yayın Ekranı', SES = 'Reels Sesi', KAM = 'Uzak Kamera', MIC = 'Mikrofon', UST = 'Grafikler';
const WIDTHS = [384, 480, 560, 720, 960];

const defaults = { mode: 'baslangic', chat: false, mic: true, reels: true, reelsLow: false, cam: true, size: 2, pos: 'br', topic: '', question: '', startedAt: 0, music: true };
let state = { ...defaults };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE)) }; } catch {}

// ---------- OBS ----------
let lastLevel = 0, air = false;
let ws, ready = false, seq = 0, obs = { streaming: false, duration: 0, dropped: 0, total: 0, congestion: 0, recording: false };
const waiting = new Map();
const sha = s => crypto.createHash('sha256').update(s).digest('base64');

function connect() {
  ws = new WebSocket(`ws://127.0.0.1:${cfg.obsPort}`);
  ws.onmessage = async e => {
    const { op, d } = JSON.parse(e.data);
    if (op === 0) {
      const auth = d.authentication && sha(sha(cfg.obsPassword + d.authentication.salt) + d.authentication.challenge);
      ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, authentication: auth, eventSubscriptions: 1023 | (1 << 16) } }));
    } else if (op === 2) {
      ready = true;
      for (let i = 0; i < 20 && ready; i++) {
        try { await setup(); await apply(); break; }
        catch (err) { console.error('kurulum:', err.message); await new Promise(ok => setTimeout(ok, 1500)); }
      }
    } else if (op === 5 && d.eventType === 'InputVolumeMeters') {
      if (Date.now() - lastLevel < 150) return;
      lastLevel = Date.now();
      // [2] = kısılmadan önceki tepe: sessize alınmışken de mikrofonun çalıştığı görülür
      const peak = n => Math.max(0, ...(d.eventData.inputs.find(i => i.inputName === n)?.inputLevelsMul || []).map(c => c[2]));
      send('level', { mic: peak(MIC), reels: peak(SES) });
    } else if (op === 7) {
      const w = waiting.get(d.requestId); if (!w) return; waiting.delete(d.requestId);
      d.requestStatus.result ? w.ok(d.responseData || {}) : w.fail(new Error(`${d.requestType}: ${d.requestStatus.comment || d.requestStatus.code}`));
    }
  };
  ws.onclose = () => { ready = false; for (const w of waiting.values()) w.fail(new Error('OBS bağlantısı koptu')); waiting.clear(); setTimeout(connect, 2000); };
  ws.onerror = () => {};
}

const call = (requestType, requestData) => new Promise((ok, fail) => {
  if (!ready) return fail(new Error('OBS kapalı'));
  const requestId = String(++seq);
  waiting.set(requestId, { ok, fail });
  ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
});

// Sahne ve kaynakları bir kez kurar; var olanlara dokunmaz.
async function setup() {
  const { currentProfileName } = await call('GetProfileList');
  const { currentSceneCollectionName } = await call('GetSceneCollectionList');
  if (currentProfileName !== SCENE || currentSceneCollectionName !== SCENE) throw new Error('OBS "Yayın" profiliyle açılmalı: OBS\'yi kapatıp Yayın Paneli\'ni aç');
  // Yayında değilsek her açılış güvenli ekranla başlar (ekran görünmez, mikrofon kapalı).
  if (!(await call('GetStreamStatus')).outputActive) Object.assign(state, { mode: 'baslangic', chat: false, mic: true, reels: true, cam: true, topic: '', question: '', startedAt: 0 });
  const { scenes } = await call('GetSceneList');
  if (!scenes.some(s => s.sceneName === SCENE)) await call('CreateScene', { sceneName: SCENE });
  await call('SetCurrentProgramScene', { sceneName: SCENE });
  if (scenes.some(s => s.sceneName === 'Sahne')) await call('RemoveScene', { sceneName: 'Sahne' });
  const { inputs } = await call('GetInputList');
  const has = n => inputs.some(i => i.inputName === n);
  const add = (inputName, inputKind, inputSettings) => has(inputName) ? null : call('CreateInput', { sceneName: SCENE, inputName, inputKind, inputSettings });

  await call('SetVideoSettings', { baseWidth: 1920, baseHeight: 1080, outputWidth: 1920, outputHeight: 1080, fpsNumerator: 30, fpsDenominator: 1 }).catch(() => {});
  if (cfg.recordDir) await call('SetProfileParameter', { parameterCategory: 'SimpleOutput', parameterName: 'FilePath', parameterValue: cfg.recordDir });
  for (const [parameterCategory, parameterName, parameterValue] of [
    ['Output', 'Mode', 'Simple'], ['SimpleOutput', 'VBitrate', String(cfg.bitrate)], ['SimpleOutput', 'ABitrate', '160'],
    ['SimpleOutput', 'StreamEncoder', 'apple_h264'], ['SimpleOutput', 'RecQuality', 'Stream'],
  ]) await call('SetProfileParameter', { parameterCategory, parameterName, parameterValue });

  // Ekran kimliği config'ten gelir: obs-websocket'in ekran listesi sorgusu OBS 33.0.3'ü çökertiyor.
  const ekran = { type: 0, show_cursor: true, ...(cfg.displayUUID && { display_uuid: cfg.displayUUID }) };   // boşsa OBS'de seçilen ekran korunur
  await add(EKRAN, 'screen_capture', ekran);
  await call('SetInputSettings', { inputName: EKRAN, inputSettings: ekran });
  await call('SetInputMute', { inputName: EKRAN, inputMuted: true });

  await add(SES, 'sck_audio_capture', { type: 1, application: 'com.google.Chrome' });
  const vdo = `https://vdo.ninja/?view=${cfg.camId}&password=${cfg.camPass}&cleanoutput&codec=h264&videobitrate=8000`;
  const css = 'body{background:transparent!important;margin:0;overflow:hidden} video{border-radius:0!important}';
  await add(KAM, 'browser_source', { url: vdo, css, width: 1280, height: 720, reroute_audio: true, shutdown: false, restart_when_active: false });
  await call('SetInputSettings', { inputName: KAM, inputSettings: { css } });
  // Uzak kameradaki düz beyaz arka plan efekti renk anahtarıyla silinir (kişi PNG gibi kalır).
  const { filters } = await call('GetSourceFilterList', { sourceName: KAM });
  const key = { key_color_type: 'custom', key_color: 0xfff7f7f7, similarity: cfg.keySimilarity || 14, smoothness: 12 };
  if (filters.some(f => f.filterName === 'Mavi arka planı sil')) await call('RemoveSourceFilter', { sourceName: KAM, filterName: 'Mavi arka planı sil' });
  if (!filters.some(f => f.filterName === 'Arka planı sil'))
    await call('CreateSourceFilter', { sourceName: KAM, filterName: 'Arka planı sil', filterKind: 'color_key_filter_v2', filterSettings: key });
  else await call('SetSourceFilterSettings', { sourceName: KAM, filterName: 'Arka planı sil', filterSettings: key });
  // Ses bu bilgisayardaki mikrofondan; uzak kameranın mikrofonu kullanılmaz. Gecikme, görüntüyle dudak eşitlemek için.
  await add(MIC, 'coreaudio_input_capture', cfg.micUID ? { device_id: cfg.micUID } : {});
  const mf = await call('GetSourceFilterList', { sourceName: MIC });
  if (!mf.filters.some(f => f.filterName === 'Gürültü')) await call('CreateSourceFilter', { sourceName: MIC, filterName: 'Gürültü', filterKind: 'noise_suppress_filter_v2', filterSettings: {} });
  await call('SetInputAudioSyncOffset', { inputName: MIC, inputAudioSyncOffset: cfg.micDelayMs });
  await add(UST, 'browser_source', { url: `http://127.0.0.1:${cfg.port}/overlay`, width: 1920, height: 1080, reroute_audio: true, shutdown: false, restart_when_active: false });
  await call('SetInputAudioMonitorType', { inputName: UST, monitorType: 'OBS_MONITORING_TYPE_NONE' });

  await call('PressInputPropertiesButton', { inputName: UST, propertyName: 'refreshnocache' }).catch(() => {});

  // Katman sırası: ekran altta, kamera, grafikler en üstte.
  let index = 0;
  for (const sourceName of [EKRAN, SES, MIC, KAM, UST]) {
    const { sceneItemId } = await call('GetSceneItemId', { sceneName: SCENE, sourceName });
    await call('SetSceneItemIndex', { sceneName: SCENE, sceneItemId, sceneItemIndex: index++ });
  }
  await call('SetSceneItemTransform', { sceneName: SCENE, sceneItemId: await itemId(EKRAN), sceneItemTransform: { positionX: 0, positionY: 0, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1920, boundsHeight: 1080 } });
}

const itemId = async sourceName => (await call('GetSceneItemId', { sceneName: SCENE, sourceName })).sceneItemId;
const show = async (name, on) => call('SetSceneItemEnabled', { sceneName: SCENE, sceneItemId: await itemId(name), sceneItemEnabled: on });

export function camRect(s) {
  if (s.chat) return { x: 0, y: 0, w: 1920, h: 1080 };
  const w = WIDTHS[s.size], h = w * 9 / 16, m = 0; // kesilmiş görüntü kenara sıfır oturur
  // Kişi karenin solunda durduğu için sağ köşelerde kutu dışarı taşırılır.
  return { x: s.pos.endsWith('l') ? m : 1920 - w - m + Math.round(w * (cfg.camShift || 0)), y: s.pos.startsWith('t') ? m : 1080 - h - m, w, h };
}

// Tüm OBS durumu tek yerden, state'ten türetilir.
async function apply() {
  if (!ready) return;
  const live = state.mode === 'canli';
  // Kapatılacaklar önce: bir adım patlasa bile görüntü/ses açık kalmasın.
  await call('SetInputMute', { inputName: KAM, inputMuted: true });
  await call('SetInputMute', { inputName: MIC, inputMuted: !(live && state.mic) });
  await call('SetInputMute', { inputName: SES, inputMuted: !(live && state.reels && !state.chat) });
  await show(EKRAN, live && !state.chat);
  await show(KAM, live && (state.cam || state.chat));
  await call('SetInputVolume', { inputName: SES, inputVolumeDb: state.reelsLow ? -22 : -8 });
  const r = camRect(state);
  await call('SetSceneItemTransform', { sceneName: SCENE, sceneItemId: await itemId(KAM), sceneItemTransform: { positionX: r.x, positionY: r.y, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: r.w, boundsHeight: r.h, cropToBounds: true } });
}

setInterval(async () => {
  if (!ready) return;
  try {
    const s = await call('GetStreamStatus'), r = await call('GetRecordStatus');
    obs = { streaming: s.outputActive, duration: s.outputDuration, dropped: s.outputSkippedFrames, total: s.outputTotalFrames, congestion: s.outputCongestion, recording: r.outputActive };
  } catch {}
  push();
}, 1000);

// Uzak kamera bağlı mı: bağlantı yokken kamera kaynağı bomboştur (birkaç yüz baytlık kare).
setInterval(async () => {
  try { air = (await call('GetSourceScreenshot', { sourceName: KAM, imageFormat: 'png', imageWidth: 160 })).imageData.length > 1500; }
  catch { air = false; }
}, 3000);

// ---------- eylemler ----------
const chrome = url => new Promise((ok, fail) => execFile('osascript', ['-e', `tell application "Google Chrome"
  set w to make new window
  set bounds of w to {0, 0, 1920, 1080}
  set URL of active tab of w to "${url}"
  activate
end tell`], err => err ? fail(err) : ok()));

const actions = {
  durum: () => {},
  mola: () => { state.mode = 'mola'; },
  devam: () => { state.mode = 'canli'; },
  baslangic: () => { state.mode = 'baslangic'; },
  bitis: () => { state.mode = 'bitis'; },
  sohbet: () => { state.chat = !state.chat; },
  mikrofon: () => { state.mic = !state.mic; },
  reelsses: () => { state.reels = !state.reels; },
  reelskis: () => { state.reelsLow = !state.reelsLow; },
  kamera: () => { state.cam = !state.cam; },
  buyut: () => { state.size = Math.min(state.size + 1, WIDTHS.length - 1); },
  kucult: () => { state.size = Math.max(state.size - 1, 0); },
  konum: a => { const order = ['br', 'tr', 'tl', 'bl']; state.pos = order.includes(a) ? a : order[(order.indexOf(state.pos) + 1) % 4]; },
  konu: a => { state.topic = String(a || '').slice(0, 80); },
  soru: a => { state.question = String(a || '').slice(0, 180); },
  muzik: () => { state.music = !state.music; },
  sonraki: () => send('fx', { type: 'sonraki' }),
  abone: () => send('fx', { type: 'abone' }),
  efekt: a => send('fx', { type: 'sfx', name: a }),
  emoji: a => send('fx', { type: 'emoji', char: String(a || '🔥').slice(0, 4) }),
  yayinbaslat: async () => { if (!obs.streaming) { state.mode = 'baslangic'; await apply(); await call('StartStream'); } },
  yayinbitir: async () => { if (obs.streaming) await call('StopStream'); },
  kayit: () => call('ToggleRecord'),
  reels: () => chrome('https://www.instagram.com/reels/'),
  tiktok: () => chrome('https://www.tiktok.com/foryou'),
};

async function act(name, arg) {
  if (!Object.hasOwn(actions, name)) throw new Error('bilinmeyen komut: ' + name);
  const before = state.mode;
  await actions[name](arg);
  if (state.mode === 'canli' && before !== 'canli' && !state.startedAt) state.startedAt = Date.now();
  if (state.mode === 'baslangic') state.startedAt = 0;
  fs.writeFileSync(STATE, JSON.stringify(state));
  if (!['durum', 'sonraki', 'abone', 'efekt', 'emoji', 'reels', 'tiktok', 'kayit', 'yayinbitir'].includes(name)) {
    push();               // kapatırken perde hemen insin
    await apply();
  }
  push();
}

// ---------- HTTP ----------
const clients = new Set();
const send = (event, data) => { for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
const snapshot = () => ({ ...state, obsReady: ready, air, obs, rect: camRect(state) });
const push = () => send('state', snapshot());

http.createServer((req, res) => {
  // DNS rebinding / başka sitelerden istek koruması
  if (req.headers.host !== `127.0.0.1:${cfg.port}`) { res.writeHead(403).end(); return; }
  const path = req.url.split('?')[0];
  if (path === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    clients.add(res); res.write(`event: state\ndata: ${JSON.stringify(snapshot())}\n\n`);
    req.on('close', () => clients.delete(res)); return;
  }
  if (path === '/do' && req.method === 'POST') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    let body = ''; req.on('data', c => { body += c; if (body.length > 4000) req.destroy(); });
    req.on('end', async () => {
      try { const { name, arg } = JSON.parse(body); await act(name, arg); res.end(JSON.stringify({ ok: true, state: snapshot() })); }
      catch (e) { res.writeHead(500).end(JSON.stringify({ ok: false, error: e.message })); }
    });
    return;
  }
  if (path === '/preview.jpg') {
    call('GetSourceScreenshot', { sourceName: SCENE, imageFormat: 'jpg', imageWidth: 640, imageCompressionQuality: 60 })
      .then(r => { res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin' }); res.end(Buffer.from(r.imageData.split(',')[1], 'base64')); })
      .catch(() => res.writeHead(503).end());
    return;
  }
  const img = /^\/img\/([a-z]+)\.(jpg|svg)$/.exec(path);
  if (img && fs.existsSync(DIR + 'img/' + img[1] + '.' + img[2])) {
    res.writeHead(200, { 'content-type': img[2] === 'svg' ? 'image/svg+xml' : 'image/jpeg' }); res.end(fs.readFileSync(DIR + 'img/' + img[1] + '.' + img[2])); return;
  }
  const sfx = /^\/sfx\/([a-z]+)\.mp3$/.exec(path);
  if (sfx && fs.existsSync(DIR + 'sfx/' + sfx[1] + '.mp3')) {
    res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(fs.readFileSync(DIR + 'sfx/' + sfx[1] + '.mp3')); return;
  }
  if (path === '/profile') { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ name: cfg.name || 'YAYINCI ADI', socials: cfg.socials || {} })); return; }
  if (path === '/sfx.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }); res.end(fs.readFileSync(DIR + 'sfx.js')); return; }
  const mz = /^\/muzik\/([1-9])\.mp3$/.exec(path);
  if (mz && fs.existsSync(DIR + 'muzik/' + mz[1] + '.mp3')) { const b = fs.readFileSync(DIR + 'muzik/' + mz[1] + '.mp3'); res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': b.length }); res.end(b); return; }
  if (path === '/img/avatar.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end(fs.readFileSync(DIR + 'img/avatar.svg')); return; }
  const file = { '/': 'panel.html', '/overlay': 'overlay.html' }[path];
  if (!file) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(DIR + file));
}).listen(cfg.port, '127.0.0.1', () => { console.log(`panel: http://127.0.0.1:${cfg.port}`); connect(); });
