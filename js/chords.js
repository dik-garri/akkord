/* Аккорды: разбор, транспонирование, поиск аппликатур, SVG-схемы */
(function () {
  'use strict';

  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  // Как отображает sbena при транспонировании
  const OUT = ['C', 'C#', 'D', 'E♭', 'E', 'F', 'F#', 'G', 'A♭', 'A', 'B♭', 'B'];
  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
  const CYR = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'Н': 'H' };
  const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+' };

  // корень, знак, суффикс, бас
  const RE = /([A-HАВСЕН])([#♯b♭]?)([^\s\-–()\/,{}]*)(?:\/([A-HАВСЕН])([#♯b♭]?))?/g;

  function noteIndex(letter, acc) {
    const l = CYR[letter] || letter;
    let i = LETTER[l];
    if (i === undefined) return -1;
    if (acc === '#' || acc === '♯') i += 1;
    if (acc === 'b' || acc === '♭') i -= 1;
    return (i + 12) % 12;
  }

  function normSuffix(s) {
    let r = '';
    for (const ch of s) r += SUP[ch] || ch;
    r = r.replace(/^min(?!or)/, 'm').replace(/^\+$/, 'aug').replace(/^°/, 'dim').replace(/^M7$/, 'maj7').replace(/^Δ7?$/, 'maj7');
    return r;
  }

  /** Транспонировать строку аккорда (может содержать несколько: "G-B⁷", "(Em)", "Dm/C") */
  function transposeText(text, semis) {
    if (!semis) return text;
    return text.replace(RE, (m, l, a, suf, bl, ba) => {
      const i = noteIndex(l, a);
      if (i < 0) return m;
      let res = OUT[(i + semis + 120) % 12] + suf;
      if (bl) {
        const b = noteIndex(bl, ba);
        res += '/' + (b < 0 ? bl + ba : OUT[(b + semis + 120) % 12]);
      }
      return res;
    });
  }

  /** Разобрать строку на отдельные аккорды (уже с учётом транспонирования) */
  function split(text, semis) {
    const res = [];
    const re = new RegExp(RE.source, 'g');
    let m;
    while ((m = re.exec(text))) {
      const root = noteIndex(m[1], m[2]);
      if (root < 0) continue;
      const r = (root + semis + 120) % 12;
      const suffix = normSuffix(m[3]);
      let bass = -1;
      if (m[4]) {
        const b = noteIndex(m[4], m[5]);
        if (b >= 0) bass = (b + semis + 120) % 12;
      }
      const label = semis ? transposeText(m[0], semis) : m[0];
      res.push({ root: r, suffix, bass, label, id: SHARP[r] + suffix + (bass >= 0 ? '/' + SHARP[bass] : '') });
    }
    return res;
  }

  /** Тональность по первому аккорду */
  function keyOf(text, semis) {
    const c = split(text, semis)[0];
    if (!c) return '';
    return OUT[c.root] + (/^m(?!aj)/.test(c.suffix) ? 'm' : '');
  }

  // Упрощение суффиксов, если точной аппликатуры нет
  const FALLBACK = {
    '': [], m: [''], '7': [''], m7: ['m'], maj7: [''], '6': [''], m6: ['m'], '9': ['7', ''], m9: ['m7', 'm'],
    add9: [''], madd9: ['m'], '2': ['sus2', ''], sus: ['sus4', ''], sus2: [''], sus4: [''], '4': ['sus4', ''],
    '7sus4': ['sus4', '7', ''], dim: ['m'], dim7: ['dim', 'm'], aug: [''], '5': [''], '11': ['7', ''], '13': ['7', ''],
  };

  function shapes(instrument, chord) {
    const db = (window.CHORD_SHAPES || {})[instrument] || {};
    const name = SHARP[chord.root];
    const tries = [];
    if (chord.bass >= 0) tries.push(name + chord.suffix + '/' + SHARP[chord.bass]);
    tries.push(name + chord.suffix);
    (FALLBACK[chord.suffix] || [/^m(?!aj)/.test(chord.suffix) ? 'm' : '']).forEach((s) => tries.push(name + s));
    for (let i = 0; i < tries.length; i++) {
      if (db[tries[i]]) return { list: db[tries[i]], approx: i > (chord.bass >= 0 ? 1 : 0) ? tries[i] : null };
    }
    return { list: [], approx: null };
  }

  /** SVG-схема аппликатуры: shape = [frets, fingers, baseFret, barres] */
  function svg(instrument, shape) {
    const n = instrument === 'guitar' ? 6 : 4;
    const sx = instrument === 'guitar' ? 10 : 13;
    const fy = 13;
    const [frets, , baseFret, barres] = shape;
    const maxF = Math.max(4, ...frets);
    const left = 14, top = 12;
    const w = left + (n - 1) * sx + 8;
    const h = top + maxF * fy + 4;
    const x = (i) => left + i * sx;
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">`;
    // сетка
    for (let f = 0; f <= maxF; f++) s += `<line class="g" x1="${x(0)}" y1="${top + f * fy}" x2="${x(n - 1)}" y2="${top + f * fy}"/>`;
    for (let i = 0; i < n; i++) s += `<line class="g" x1="${x(i)}" y1="${top}" x2="${x(i)}" y2="${top + maxF * fy}"/>`;
    if (baseFret === 1) s += `<rect class="nut" x="${x(0) - 0.75}" y="${top - 3}" width="${(n - 1) * sx + 1.5}" height="3.5"/>`;
    else s += `<text class="bf" x="${left - 4}" y="${top + fy * 0.5 + 3.5}" text-anchor="end">${baseFret}</text>`;
    // открытые / заглушённые
    frets.forEach((f, i) => {
      if (f === 0) s += `<circle class="open" cx="${x(i)}" cy="${top - 6.5}" r="2.6"/>`;
      if (f < 0) s += `<path class="mute" d="M${x(i) - 2.6} ${top - 9.1}l5.2 5.2M${x(i) + 2.6} ${top - 9.1}l-5.2 5.2"/>`;
    });
    // баррэ
    const barreSet = new Set(barres || []);
    barreSet.forEach((bf) => {
      const idx = frets.map((f, i) => (f === bf ? i : -1)).filter((i) => i >= 0);
      if (idx.length < 2) return;
      const a = Math.min(...idx), b = Math.max(...idx);
      const cy = top + (bf - 0.5) * fy;
      s += `<rect class="dot" x="${x(a) - 4.4}" y="${cy - 4.4}" width="${x(b) - x(a) + 8.8}" height="8.8" rx="4.4"/>`;
    });
    // точки
    frets.forEach((f, i) => {
      if (f > 0 && !(barreSet.has(f) && frets.filter((v) => v === f).length > 1 && isInsideBarre(frets, f, i))) {
        s += `<circle class="dot" cx="${x(i)}" cy="${top + (f - 0.5) * fy}" r="4.4"/>`;
      }
    });
    return s + '</svg>';
  }

  function isInsideBarre(frets, bf, i) {
    const idx = frets.map((f, j) => (f === bf ? j : -1)).filter((j) => j >= 0);
    return i >= Math.min(...idx) && i <= Math.max(...idx);
  }

  window.Chords = { transposeText, split, keyOf, shapes, svg, OUT };
})();
