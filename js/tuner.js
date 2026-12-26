/* Тюнер: слушает струну через микрофон и играет эталонный звук каждой струны.
   Высота — методом McLeod (NSDF + выбор первого «ключевого» максимума), он устойчив
   к обертонам и почти не ошибается на октаву. Эталон — щипок по Карплусу — Стронгу
   с дробной задержкой, чтобы нота звучала точно, а не «примерно». */
(function () {
  'use strict';

  const A4 = 440;
  const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  // MIDI-номера струн слева направо: гитара E2 A2 D3 G3 B3 E4, укулеле G4 C4 E4 A4
  const TUNINGS = { guitar: [40, 45, 50, 55, 59, 64], ukulele: [67, 60, 64, 69] };
  // в каком диапазоне слушаем, Гц
  const RANGE = { guitar: [65, 420], ukulele: [200, 520] };
  const IN_TUNE = 5;          // ±центов — «в строю»
  const hzOf = (m) => A4 * Math.pow(2, (m - 69) / 12);

  // ---------- Высота тона (McLeod pitch method) ----------
  let nsdf = null;
  function detect(x, sr, lo, hi) {
    const N = x.length;
    const maxLag = Math.min((N >> 1) - 1, Math.ceil(sr / lo) + 2);
    const minLag = Math.max(2, Math.floor(sr / hi));
    if (!nsdf || nsdf.length < maxLag + 1) nsdf = new Float32Array(maxLag + 1);

    let m = 0;
    for (let i = 0; i < N; i++) m += x[i] * x[i];
    m *= 2;
    for (let tau = 0; tau <= maxLag; tau++) {
      let acf = 0;
      for (let i = 0, n = N - tau; i < n; i++) acf += x[i] * x[i + tau];
      nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
      m -= x[N - 1 - tau] * x[N - 1 - tau] + x[tau] * x[tau];
    }

    // максимум каждой положительной «доли» после нулевой
    const peaks = [];
    let tau = 1;
    while (tau < maxLag && nsdf[tau] > 0) tau++;
    while (tau < maxLag) {
      while (tau < maxLag && nsdf[tau] <= 0) tau++;
      let pk = -1, pv = -Infinity;
      while (tau < maxLag && nsdf[tau] > 0) {
        if (nsdf[tau] > pv) { pv = nsdf[tau]; pk = tau; }
        tau++;
      }
      if (pk >= minLag && tau < maxLag) peaks.push(pk);
    }
    if (!peaks.length) return 0;
    let top = 0;
    for (const p of peaks) top = Math.max(top, nsdf[p]);
    if (top < 0.8) return 0;                        // это не чистый тон
    const k = peaks.find((p) => nsdf[p] >= 0.9 * top);

    // уточняем вершину параболой
    const a = nsdf[k - 1], b = nsdf[k], c = nsdf[k + 1];
    const d = a - 2 * b + c;
    return sr / (k + (d ? (0.5 * (a - c)) / d : 0));
  }

  // ---------- Эталонный щипок (Карплус — Стронг) ----------
  function pluckSamples(sr, hz, seconds) {
    const len = Math.floor(sr * seconds);
    const y = new Float32Array(len);
    // полный круг = D (линия задержки) + ½ (усредняющий фильтр) = sr / hz
    const D = sr / hz - 0.5, Di = Math.floor(D), fr = D - Di;
    const P = Di + 2;
    let lp = 0, mean = 0;
    for (let i = 0; i < P; i++) { lp += 0.55 * (Math.random() * 2 - 1 - lp); y[i] = lp; mean += lp; }
    mean /= P;
    for (let i = 0; i < P; i++) y[i] -= mean;
    const t60 = 2.2 + 2.6 * Math.min(1, 110 / hz);   // басы звенят дольше
    const rho = Math.pow(10, -3 / (t60 * hz));
    for (let n = P; n < len; n++) {
      const s1 = (1 - fr) * y[n - Di] + fr * y[n - Di - 1];
      const s2 = (1 - fr) * y[n - Di - 1] + fr * y[n - Di - 2];
      y[n] = rho * 0.5 * (s1 + s2);
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(y[i]));
    const g = peak ? 0.55 / peak : 0, fade = Math.floor(sr * 0.25);
    for (let i = 0; i < len; i++) y[i] *= g * Math.min(1, (len - i) / fade);
    return y;
  }

  // В браузере дальше UI; в тестах (node) — только чистые функции.
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { detect, pluckSamples, hzOf, TUNINGS };
    return;
  }

  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* приватный режим */ } },
  };

  let inst = 'guitar', running = false, ready = false;
  let ctx = null, stream = null, source = null, analyser = null, buf = null, raf = 0, frame = 0;
  let hist = [], target = null, pending = null, pendingN = 0, cents = null, lastHeard = 0;
  let voice = null;
  const pluckCache = new Map();

  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // ---------- Разметка ----------
  function setup() {
    if (ready) return;
    ready = true;
    const scale = $('tnScale');
    for (let c = -50; c <= 50; c += 5) {
      const t = document.createElement('i');
      t.className = 't' + (c === 0 ? ' mid' : c % 25 === 0 ? ' big' : '');
      t.style.left = 50 + c + '%';
      scale.append(t);
    }
    document.querySelectorAll('#tunerInst button').forEach((b) => (b.onclick = () => setInst(b.dataset.v)));
    $('tnStrings').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-m]');
      if (b) pluck(+b.dataset.m, b);
    });
    $('tnMic').onclick = startMic;
    document.addEventListener('visibilitychange', () => {
      if (!running) return;
      if (document.visibilityState === 'hidden') stopMic(); else startMic();
    });
  }

  function setInst(v) {
    inst = TUNINGS[v] ? v : 'guitar';
    store.set('sb-tuner', inst);
    const t = TUNINGS[inst];
    $('tnStrings').innerHTML = t.map((m, i) =>
      `<button data-m="${m}" aria-label="Струна ${t.length - i}, ${NAMES[m % 12]}: сыграть эталон">` +
      `<b>${NAMES[m % 12]}</b><small>${t.length - i}</small></button>`).join('');
    document.querySelectorAll('#tunerInst button').forEach((b) => b.classList.toggle('on', b.dataset.v === inst));
    reset();
  }

  // ---------- Показ ----------
  function reset() {
    hist = []; target = null; pending = null; cents = null;
    const dial = $('tnDial');
    dial.dataset.state = 'idle';
    $('tnNote').textContent = '—';
    $('tnOct').textContent = '';
    $('tnHz').textContent = '';
    $('tnCents').textContent = '';
    $('tnNeedle').style.left = '50%';
    markStrings();
  }

  function idle() {
    $('tnDial').dataset.state = 'idle';
    $('tnNeedle').style.left = '50%';
    $('tnHz').textContent = '';
    $('tnCents').textContent = '';
    if (stream) $('tnMsg').textContent = 'Сыграйте струну';
    markStrings();
    target = null; cents = null;
  }

  function markStrings(ok) {
    document.querySelectorAll('#tnStrings button').forEach((b) => {
      const on = +b.dataset.m === target;
      b.classList.toggle('on', on && !ok);
      b.classList.toggle('ok', on && !!ok);
    });
  }

  function heard(hz) {
    const mf = 69 + 12 * Math.log2(hz / A4);
    let best = TUNINGS[inst][0];
    for (const m of TUNINGS[inst]) if (Math.abs(mf - m) < Math.abs(mf - best)) best = m;
    // другую струну принимаем, только если она слышна несколько кадров подряд
    if (best !== target) {
      if (best === pending) pendingN++; else { pending = best; pendingN = 1; }
      if (target !== null && pendingN < 3) return;
      target = best; pending = null; cents = null;
    }
    const c = (mf - target) * 100;
    cents = cents === null ? c : cents + (c - cents) * 0.35;
    lastHeard = performance.now();

    const ok = Math.abs(cents) <= IN_TUNE;
    const shown = Math.round(cents);
    $('tnDial').dataset.state = ok ? 'ok' : 'off';
    $('tnNote').textContent = NAMES[target % 12];
    $('tnOct').textContent = Math.floor(target / 12) - 1;
    $('tnHz').textContent = hz.toFixed(1).replace('.', ',') + ' Гц';
    $('tnCents').textContent = (shown > 0 ? '+' : shown < 0 ? '−' : '') + Math.abs(shown) + ' ц';
    $('tnNeedle').style.left = 50 + Math.max(-50, Math.min(50, cents)) + '%';
    $('tnMsg').textContent = ok ? 'В строю' : cents < 0 ? 'Низко — подтяните' : 'Высоко — ослабьте';
    markStrings(ok);
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    if (++frame & 1) return;                       // ~30 раз в секунду хватает
    analyser.getFloatTimeDomainData(buf);
    let e = 0;
    for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
    const now = performance.now();
    if (Math.sqrt(e / buf.length) > 0.006) {
      const [lo, hi] = RANGE[inst];
      const hz = detect(buf, ctx.sampleRate, lo, hi);
      if (hz) {
        hist.push(hz);
        if (hist.length > 3) hist.shift();
        heard(hist.slice().sort((a, b) => a - b)[hist.length >> 1]);
      }
    }
    if (now - lastHeard > 250) hist = [];          // новая нота — с чистого листа
    if (target !== null && now - lastHeard > 1500) idle();
  }

  // ---------- Микрофон ----------
  async function startMic() {
    if (stream || !running) return;
    const msg = $('tnMsg');
    $('tnMic').hidden = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'Микрофон здесь недоступен — настраивайте на слух';
      return;
    }
    msg.textContent = 'Разрешите доступ к микрофону';
    try {
      // без шумоподавления и автоусиления: они искажают высоту
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (!running || stream) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      const c = audio();
      source = c.createMediaStreamSource(stream);
      analyser = c.createAnalyser();
      analyser.fftSize = 2048;
      buf = new Float32Array(analyser.fftSize);
      source.connect(analyser);
      msg.textContent = 'Сыграйте струну';
      lastHeard = 0;
      raf = requestAnimationFrame(loop);
    } catch (err) {
      msg.textContent = 'Нет доступа к микрофону — можно настраивать на слух';
      $('tnMic').hidden = false;
    }
  }

  function stopMic() {
    cancelAnimationFrame(raf);
    if (source) source.disconnect();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = source = analyser = null;
    reset();
  }

  // ---------- Эталон ----------
  function pluck(m, btn) {
    const c = audio();
    const key = m + ':' + c.sampleRate;
    let b = pluckCache.get(key);
    if (!b) {
      const data = pluckSamples(c.sampleRate, hzOf(m), 3.2);
      b = c.createBuffer(1, data.length, c.sampleRate);
      b.getChannelData(0).set(data);
      pluckCache.set(key, b);
    }
    hush();
    const src = c.createBufferSource();
    const gain = c.createGain();
    src.buffer = b;
    src.connect(gain).connect(c.destination);
    src.start();
    voice = { src, gain, btn };
    src.onended = () => { btn.classList.remove('ring'); if (voice && voice.src === src) voice = null; };
    btn.classList.remove('ring');
    void btn.offsetWidth;
    btn.classList.add('ring');
  }

  function hush() {
    if (!voice) return;
    const { src, gain, btn } = voice;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + 0.04);
    src.stop(t + 0.05);
    btn.classList.remove('ring');
    voice = null;
  }

  // ---------- Наружу ----------
  window.Tuner = {
    /** Открыть: вызывать прямо из обработчика нажатия (иначе iOS не даст звук) */
    start(preferred) {
      setup();
      running = true;
      audio();
      setInst(store.get('sb-tuner', preferred === 'ukulele' ? 'ukulele' : 'guitar'));
      $('tnMsg').textContent = '';
      startMic();
    },
    stop() {
      if (!running) return;
      running = false;
      hush();
      stopMic();
      setTimeout(() => { if (!running && ctx) ctx.suspend(); }, 300);
    },
  };
})();
