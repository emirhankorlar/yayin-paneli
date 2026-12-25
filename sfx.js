// Efektler açılışta belleğe çözülür; basıldığı anda, baştaki sessizlik atlanarak başlar.
const SFX_NAMES = ['alkis','tezahurat','kahkaha','davul','olmadi','ding','dogru','yanlis','sok','gerilim','yuh','gecis'];
const actx = new AudioContext({ latencyHint: 'interactive' });
const buffers = {};
let current;
for (const n of SFX_NAMES) fetch('/sfx/' + n + '.mp3').then(r => r.arrayBuffer()).then(b => actx.decodeAudioData(b)).then(buffer => {
  const d = buffer.getChannelData(0); let i = 0;
  while (i < d.length && Math.abs(d[i]) < .02) i++;
  buffers[n] = { buffer, start: i < d.length ? i / buffer.sampleRate : 0 };
});
function sfx(name) {
  try { current?.stop(); } catch {}
  const s = buffers[name]; if (!s) return;
  actx.resume();
  current = actx.createBufferSource(); current.buffer = s.buffer;
  const g = actx.createGain(); g.gain.value = .8;
  current.connect(g).connect(actx.destination); current.start(0, s.start);
}
