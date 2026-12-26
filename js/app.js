/* Молодёжный сборник — клиент (vanilla JS, без сборки) */
(function () {
  'use strict';

  const ALBUM = window.ALBUM;
  const SONGS = ALBUM.songs;
  const byNum = new Map(SONGS.map((s) => [s.n, s]));
  const NUMS = SONGS.map((s) => s.n);
  const $ = (id) => document.getElementById(id);

  // ---------- Хранилище ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* приватный режим */ } },
  };
  const DEFAULTS = {
    chords: true, key: true, transpose: true, repeat: true, center: false,
    dark: matchMedia('(prefers-color-scheme: dark)').matches, keepAwake: false,
    instrument: 'guitar', fs: 18,
  };
  const S = Object.assign({}, DEFAULTS, store.get('sb-settings', {}));
  const trMap = store.get('sb-transpose', {});
  const favs = new Set(store.get('sb-favs', []));
  const variants = store.get('sb-variants', {});
  const saveS = () => store.set('sb-settings', S);

  let cur = NUMS[0];
  let curChords = [];

  // ---------- Утилиты ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const semisOf = (n) => (S.transpose ? trMap[n] || 0 : 0);
  const INST_NAMES = { off: 'Схемы выкл', guitar: 'Гитара', ukulele: 'Укулеле' };

  function shiftLabel(semis) {
    if (!semis) return 'исх. тон';
    const a = Math.abs(semis);
    const whole = Math.floor(a / 2);
    const half = a % 2 ? '½' : '';
    const num = (whole ? whole : '') + half;
    const word = a === 2 ? 'тон' : 'тона';
    return (semis > 0 ? '+' : '−') + num + ' ' + word;
  }

  let toastT;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.hidden = true), 1400);
  }

  // ---------- Рендер песни ----------
  function render(dir) {
    const song = byNum.get(cur);
    if (!song) return;
    const semis = semisOf(cur);
    document.title = `${song.n}. ${song.t}`;
    $('numBtn').textContent = song.n;
    $('title').textContent = song.t;

    // аккорды в тексте
    const seen = new Map();
    curChords = [];
    let html = song.b.replace(/\r?\n\r?\n/g, '<br/>');
    html = html.replace(/\{([^}]+)\}/g, (m, tok) => {
      const parts = Chords.split(tok, semis);
      parts.forEach((c) => {
        if (!seen.has(c.id)) { seen.set(c.id, curChords.length); curChords.push(c); }
      });
      const label = Chords.transposeText(tok, semis);
      const first = parts.length ? seen.get(parts[0].id) : -1;
      return `<b class="ch"><i data-ci="${first}">${esc(label)}</i></b>`;
    });
    const el = $('song');
    el.className = 'song-text' + (S.chords ? ' chords' : '') + (S.repeat ? '' : ' hide-repeat') + (S.center ? ' center' : '');
    el.innerHTML = html || '<div class="song-empty">Текст отсутствует</div>';

    // тональность и транспонирование
    const firstTok = (song.b.match(/\{([^}]+)\}/) || [])[1] || '';
    const key = song.k ? Chords.transposeText(song.k, semis) : Chords.keyOf(firstTok, semis);
    const hasChords = curChords.length > 0;
    $('keyBox').hidden = !(S.key && key);
    $('keyName').textContent = key;
    $('transBox').hidden = !(S.transpose && hasChords);
    $('trLabel').textContent = shiftLabel(semis);
    $('trLabel').classList.toggle('changed', !!semis);
    $('metaRow').hidden = !S.chords || !hasChords || (!S.key && !S.transpose);

    $('favBtn').classList.toggle('on', favs.has(cur));
    $('mediaBtn').hidden = !(song.a || song.p);

    // соседние песни
    const i = NUMS.indexOf(cur);
    setNav($('prevBtn'), NUMS[i - 1]);
    setNav($('nextBtn'), NUMS[i + 1]);

    renderDiagrams();
    requestAnimationFrame(fixOverlaps);

    const c = $('content');
    if (dir !== 'keep') c.scrollTop = 0;
    c.classList.remove('swipe-l', 'swipe-r');
    if (dir === 'next' || dir === 'prev') {
      void c.offsetWidth;
      c.classList.add(dir === 'next' ? 'swipe-l' : 'swipe-r');
    }
    store.set('sb-last', cur);
  }

  function setNav(btn, n) {
    btn.style.visibility = n ? 'visible' : 'hidden';
    if (n) btn.querySelector('span').textContent = `${n}. ${byNum.get(n).t}`;
    btn.dataset.n = n || '';
  }

  // Раздвигаем аккорды, налезающие друг на друга в одной строке
  function fixOverlaps() {
    if (!S.chords) return;
    const items = $('song').querySelectorAll('b.ch');
    items.forEach((b) => (b.style.marginLeft = ''));
    let prev = null;
    const gap = 5;
    items.forEach((b) => {
      const i = b.firstChild;
      let r = i.getBoundingClientRect();
      if (prev && Math.abs(r.top - prev.top) < 3 && r.left < prev.right + gap) {
        b.style.marginLeft = Math.ceil(prev.right + gap - r.left) + 'px';
        r = i.getBoundingClientRect();
      }
      prev = r;
    });
  }

  // ---------- Схемы аккордов ----------
  function renderDiagrams() {
    const box = $('diagrams');
    const inst = S.instrument;
    if (!S.chords || inst === 'off' || !curChords.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = curChords.map((c, idx) => {
      const { list, approx } = Chords.shapes(inst, c);
      const vk = inst + ':' + c.id;
      const v = list.length ? (variants[vk] || 0) % list.length : 0;
      const body = list.length ? Chords.svg(inst, list[v]) : '<div class="nodata">нет схемы</div>';
      return `<button class="dcard ${inst}" data-ci="${idx}" data-vk="${esc(vk)}" data-len="${list.length}" title="${list.length > 1 ? 'Нажмите — другой вариант' : ''}">` +
        `<span class="dname">${esc(c.label)}</span>${body}` +
        (approx ? `<span class="approx">≈ ${esc(approx.replace('#', '♯'))}</span>` : '') +
        (list.length > 1 ? `<span class="dvar">${v + 1}/${list.length}</span>` : '') + '</button>';
    }).join('');
    box.scrollLeft = 0;
  }

  $('diagrams').addEventListener('click', (e) => {
    const card = e.target.closest('.dcard');
    if (!card) return;
    const len = +card.dataset.len;
    if (len < 2) return;
    const vk = card.dataset.vk;
    variants[vk] = ((variants[vk] || 0) + 1) % len;
    store.set('sb-variants', variants);
    const left = $('diagrams').scrollLeft;
    renderDiagrams();
    $('diagrams').style.scrollBehavior = 'auto';
    $('diagrams').scrollLeft = left;
    $('diagrams').style.scrollBehavior = '';
  });

  // нажатие на аккорд в тексте → подсветить его схему
  $('song').addEventListener('click', (e) => {
    const i = e.target.closest('b.ch i');
    if (!i) return;
    const card = $('diagrams').querySelector(`.dcard[data-ci="${i.dataset.ci}"]`);
    if (!card) return;
    const box = $('diagrams');
    box.scrollLeft = card.offsetLeft - box.clientWidth / 2 + card.offsetWidth / 2;
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    setTimeout(() => card.classList.remove('flash'), 900);
  });

  // ---------- Навигация ----------
  function go(n, dir) {
    n = +n;
    if (!byNum.has(n)) { toast(`Песни №${n} нет`); return false; }
    if (n === cur && dir !== 'force') { render('keep'); return true; }
    cur = n;
    if (location.hash !== '#' + n) history.pushState(null, '', '#' + n);
    render(dir);
    return true;
  }
  function step(d) {
    const i = NUMS.indexOf(cur) + d;
    if (i >= 0 && i < NUMS.length) go(NUMS[i], d > 0 ? 'next' : 'prev');
  }
  window.addEventListener('popstate', () => {
    const n = +location.hash.slice(1);
    if (byNum.has(n) && n !== cur) { cur = n; render(); }
  });
  $('prevBtn').onclick = () => step(-1);
  $('nextBtn').onclick = () => step(1);

  // ---------- Транспонирование ----------
  function transpose(d) {
    let v = (trMap[cur] || 0) + d;
    if (v > 11) v -= 12;
    if (v < -11) v += 12;
    if (v) trMap[cur] = v; else delete trMap[cur];
    store.set('sb-transpose', trMap);
    render('keep');
  }
  $('trUp').onclick = () => transpose(1);
  $('trDown').onclick = () => transpose(-1);
  $('trLabel').onclick = () => { if (trMap[cur]) { delete trMap[cur]; store.set('sb-transpose', trMap); render('keep'); toast('Исходная тональность'); } };

  // ---------- Избранное ----------
  $('favBtn').onclick = () => {
    if (favs.has(cur)) { favs.delete(cur); toast('Убрано из избранного'); } else { favs.add(cur); toast('Добавлено в избранное'); }
    store.set('sb-favs', [...favs]);
    $('favBtn').classList.toggle('on', favs.has(cur));
  };

  // ---------- Инструмент ----------
  function setInstrument(v, silent) {
    S.instrument = v;
    if (v !== 'off') S.chords = true;
    saveS();
    syncSettingsUI();
    render('keep');
    if (!silent) toast(INST_NAMES[v]);
  }
  $('instBtn').onclick = () => {
    const order = ['guitar', 'ukulele', 'off'];
    setInstrument(order[(order.indexOf(S.instrument) + 1) % order.length]);
  };

  // ---------- Листы ----------
  let openSheet = null;
  function open(id) {
    close();
    openSheet = $(id);
    openSheet.hidden = false;
    if (!openSheet.classList.contains('full')) $('backdrop').hidden = false;
  }
  function close() {
    if (!openSheet) return;
    openSheet.hidden = true;
    $('backdrop').hidden = true;
    if (openSheet.id === 'mediaSheet') $('audio').pause();
    if (openSheet.id === 'tunerSheet') Tuner.stop();
    openSheet = null;
  }
  $('backdrop').onclick = close;
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));

  // ---------- Оглавление ----------
  let tab = 'num';
  function renderToc() {
    const q = norm($('search').value);
    let list;
    let snip = null;
    if (q) {
      const isNum = /^\d+$/.test(q);
      const scored = [];
      for (const s of SONGS) {
        let score = 0;
        if (isNum && String(s.n) === q) score = 100;
        else if (isNum && String(s.n).startsWith(q)) score = 50;
        else {
          const t = s._t || (s._t = norm(s.t));
          const r = s._r || (s._r = norm(s.r));
          if (t.startsWith(q)) score = 40;
          else if (t.includes(q)) score = 30;
          else if (r.includes(q)) score = 10;
        }
        if (score) scored.push([score, s]);
      }
      scored.sort((a, b) => b[0] - a[0] || a[1].n - b[1].n);
      list = scored.map((x) => x[1]);
      snip = q;
    } else if (tab === 'abc') {
      list = SONGS.slice().sort((a, b) => a.o - b.o || a.t.localeCompare(b.t, 'ru'));
    } else if (tab === 'fav') {
      list = SONGS.filter((s) => favs.has(s.n));
    } else {
      list = SONGS;
    }
    const ul = $('tocList');
    if (!list.length) {
      ul.innerHTML = `<li class="toc-empty">${tab === 'fav' && !q ? 'Пока пусто. Нажмите ☆ на странице песни.' : 'Песни не найдены'}</li>`;
      return;
    }
    ul.innerHTML = list.slice(0, 300).map((s) => {
      let extra = '';
      if (snip && !/^\d+$/.test(snip) && !s._t.includes(snip)) {
        const line = s.r.split('\n').find((l) => norm(l).includes(snip));
        if (line) extra = `<span class="snip">${esc(line.trim())}</span>`;
      }
      return `<li data-n="${s.n}" class="${s.n === cur ? 'cur' : ''}"><span class="n">${s.n}</span><span class="t">${esc(s.t)}${favs.has(s.n) ? ' <span class="star">★</span>' : ''}${extra}</span></li>`;
    }).join('');
  }
  $('tocBtn').onclick = () => {
    open('tocSheet');
    $('search').value = '';
    renderToc();
    const c = $('tocList').querySelector('.cur');
    if (c && tab === 'num') c.scrollIntoView({ block: 'center' });
  };
  $('search').addEventListener('input', renderToc);
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = $('tocList').querySelector('li[data-n]');
      if (first) { close(); go(first.dataset.n); }
    }
  });
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
    tab = b.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('search').value = '';
    renderToc();
    $('tocList').scrollTop = 0;
  }));
  $('tocList').onclick = (e) => {
    const li = e.target.closest('li[data-n]');
    if (li) { close(); go(li.dataset.n); }
  };

  // ---------- Набор номера ----------
  let padVal = '';
  function padUpdate() {
    $('padValue').textContent = padVal || ' ';
    const s = byNum.get(+padVal);
    $('padTitle').textContent = padVal ? (s ? s.t : 'Нет такой песни') : 'Номер песни…';
  }
  function openPad(initial) {
    padVal = initial || '';
    padUpdate();
    open('padSheet');
  }
  $('numBtn').onclick = () => openPad();
  $('padBtn').onclick = () => openPad();
  document.querySelector('.pad-keys').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    padKey(b.dataset.k || b.textContent);
  };
  function padKey(k) {
    if (k === 'del') padVal = padVal.slice(0, -1);
    else if (k === 'ok') { if (padVal && go(padVal)) close(); return; }
    else if (padVal.length < 3) padVal += k;
    padUpdate();
  }

  // ---------- Настройки ----------
  function syncSettingsUI() {
    document.querySelectorAll('[data-s]').forEach((inp) => (inp.checked = !!S[inp.dataset.s]));
    document.querySelectorAll('#instSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.instrument));
    $('fsVal').textContent = S.fs;
    $('instLabel').textContent = S.instrument === 'off' ? 'Схемы' : INST_NAMES[S.instrument];
    $('instBtn').classList.toggle('on', S.instrument !== 'off' && S.chords);
    document.documentElement.dataset.theme = S.dark ? 'dark' : 'light';
    document.documentElement.style.setProperty('--fs', S.fs + 'px');
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => (m.content = S.dark ? '#14181c' : '#f6f4ef'));
  }
  document.querySelectorAll('[data-s]').forEach((inp) => (inp.onchange = () => {
    S[inp.dataset.s] = inp.checked;
    saveS();
    syncSettingsUI();
    if (inp.dataset.s === 'keepAwake') wake();
    render('keep');
  }));
  document.querySelectorAll('#instSeg button').forEach((b) => (b.onclick = () => setInstrument(b.dataset.v, true)));
  function setFs(v) {
    S.fs = Math.max(12, Math.min(40, Math.round(v)));
    saveS();
    syncSettingsUI();
    requestAnimationFrame(fixOverlaps);
  }
  $('fsUp').onclick = () => setFs(S.fs + 2);
  $('fsDown').onclick = () => setFs(S.fs - 2);
  $('setBtn').onclick = () => open('setSheet');
  $('albumTitle').textContent = ALBUM.title;
  $('albumVer').textContent = ALBUM.version;

  // ---------- Медиа ----------
  $('mediaBtn').onclick = () => {
    const s = byNum.get(cur);
    const a = $('audio');
    a.hidden = !s.a;
    if (s.a && a.getAttribute('src') !== s.a) a.src = s.a;
    $('pdfLink').hidden = !s.p;
    if (s.p) $('pdfLink').href = s.p;
    open('mediaSheet');
  };

  // ---------- Тюнер ----------
  function openTuner() {
    open('tunerSheet');
    Tuner.start(S.instrument);
  }
  $('tunerBtn').onclick = openTuner;

  // ---------- Не гасить экран ----------
  let lock = null;
  async function wake() {
    try {
      if (S.keepAwake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
        if (!lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => (lock = null)); }
      } else if (lock) { await lock.release(); lock = null; }
    } catch (e) { /* не поддерживается */ }
  }
  document.addEventListener('visibilitychange', wake);

  // ---------- Жесты: свайп между песнями, щипок — размер шрифта ----------
  const content = $('content');
  let t0 = null, pinch = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  content.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { pinch = { d: dist(e.touches), fs: S.fs }; t0 = null; return; }
    if (e.touches.length === 1) t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });
  content.addEventListener('touchmove', (e) => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      const fs = Math.max(12, Math.min(40, Math.round(pinch.fs * dist(e.touches) / pinch.d)));
      if (fs !== S.fs) { S.fs = fs; document.documentElement.style.setProperty('--fs', fs + 'px'); }
    }
  }, { passive: false });
  content.addEventListener('touchend', (e) => {
    if (pinch) { if (e.touches.length < 2) { setFs(S.fs); pinch = null; } return; }
    if (!t0) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - t0.x, dy = t.clientY - t0.y;
    if (Date.now() - t0.t < 700 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) step(dx < 0 ? 1 : -1);
    t0 = null;
  });
  content.addEventListener('dblclick', (e) => {
    if (e.target.closest('b.ch, button')) return;
    document.body.classList.toggle('focus');
    requestAnimationFrame(fixOverlaps);
  });

  // ---------- Клавиатура (планшет/ноутбук) ----------
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') close(); return; }
    if (openSheet && openSheet.id === 'padSheet') {
      if (/^\d$/.test(e.key)) padKey(e.key);
      else if (e.key === 'Backspace') padKey('del');
      else if (e.key === 'Enter') padKey('ok');
      else if (e.key === 'Escape') close();
      return;
    }
    if (e.key === 'Escape') return close();
    if (openSheet) return;
    if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (/^\d$/.test(e.key)) openPad(e.key);
    else if (e.key === '/') { e.preventDefault(); $('tocBtn').click(); }
    else if (e.key === 't' || e.key === 'е') openTuner();
    else if (e.key === '+' || e.key === '=') setFs(S.fs + 2);
    else if (e.key === '-') setFs(S.fs - 2);
  });

  let rz;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(fixOverlaps, 120); });

  // ---------- Старт ----------
  const fromHash = +location.hash.slice(1);
  cur = byNum.has(fromHash) ? fromHash : (byNum.has(store.get('sb-last')) ? store.get('sb-last') : NUMS[0]);
  history.replaceState(null, '', '#' + cur);
  syncSettingsUI();
  render();
  wake();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
