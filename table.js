// https://github.com/oha-yo/clip-tools
// clip-tools：表の変換（Excel・Word・Web の表 → Markdown / HTML / テキスト / テキストアート / SVG）
// 置き方：<div class="clip-tool" data-tool="table" data-ocr-url="OCR のページの URL"></div> のあとで、
//         common/formats.js → common/output.js → table.js の順に読み込む。画面の部品はこの JS が箱の中に作る。
// OCR は使わないので読み間違いはない。ネットにつながっていなくても動き、どこにも送らない。
(() => {
  const HINT = '<span class="ct-key"><kbd>Ctrl</kbd> + <kbd>V</kbd> で貼り付け</span>'
    + '<span class="ct-what">Excel・Word・Web ページなどで、表（セル）を選んでコピーしたもの</span>'
    + 'ページのどこで貼り付けても大丈夫です（検索欄などの入力欄は除く）';

  function init(root){
    const ocrUrl = root.dataset.ocrUrl || '../ocr/index.html';
    root.innerHTML = `
      <div class="ct-grid">
        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">1. 貼り付け</span><button type="button" class="ct-clear" disabled>クリア</button></div>
          <div class="ct-drop" tabindex="0"><div class="ct-hint">${HINT}</div></div>
          <div class="ct-row"><span class="ct-status"></span></div>
          <div class="ct-row">
            <label title="太字・取り消し線は Markdown・HTML・SVG に、色は HTML・SVG に反映"><input type="checkbox" class="ct-fmt" checked> 貼り付けた表の書式を使う（太字・取り消し線・色）</label>
          </div>
        </section>
        <section class="ct-card ct-result"></section>
      </div>`;
    const q = s => root.querySelector(s);
    const el = { clear: q('.ct-clear'), drop: q('.ct-drop'), hint: q('.ct-hint'), status: q('.ct-status'), fmt: q('.ct-fmt') };
    let grid = null;   // 貼り付けた表。セルは { t: 文字, b: 太字, s: 取り消し線, bg: 背景色, fg: 文字の色 }

    const output = ClipOutput.create(q('.ct-result'), {
      formats: ['md', 'html', 'text', 'csv', 'art', 'svg'],
      source: () => grid ? { grid } : null,
      fmt: () => el.fmt.checked,
    });
    el.fmt.onchange = output.render;

    // ---------- 貼り付け ----------
    // Excel でセルをコピーすると、クリップボードには HTML・タブ区切りのテキスト・表の画像などが一緒に入る。
    // このツールは表のデータ（HTML、なければタブ区切り）だけを使う。画像しかないときは OCR のページを案内する
    document.addEventListener('paste', e => {
      if (ClipPaste.isForeignInput(e.target, root)) return;   // ツールの外の入力欄（検索欄など）への貼り付けは横取りしない
      const html = e.clipboardData.getData('text/html');
      const text = e.clipboardData.getData('text/plain');
      let g = null, kind = '';
      if (html && /<table/i.test(html)) { g = gridFromHtml(html); kind = 'HTML'; }
      if (!g && text && text.includes('\t')) { g = gridFromTsv(text); kind = 'タブ区切り'; }
      if (g) { e.preventDefault(); setGrid(g, kind); return; }
      if (e.target === output.out) return;   // 結果の欄で普通の文字を貼り付けた（手で直している最中）なら、普通に貼り付けさせる
      const hasImage = [...e.clipboardData.items].some(it => it.type.startsWith('image/'));
      el.status.innerHTML = hasImage
        ? `画像が貼り付けられました。画像の文字を読み取るなら <a href="${ocrUrl}">画像の文字読み取り（OCR）</a> を使ってください。`
        : '表のデータが見つかりませんでした。Excel などで表（セル）を選んでコピーしてから貼り付けてください。';
    });

    function setGrid(g, kind){
      grid = g;
      el.hint.innerHTML = `表を受け取りました（${g.length}行 × ${g[0].length}列、${kind}）`;
      el.status.textContent = '変換しました。「結果」でほしい形式を選んで「コピー」してください。';
      el.clear.disabled = false;
      output.render();
    }

    // 表と結果を消して、最初の状態に戻す（設定はそのまま）
    el.clear.onclick = () => {
      grid = null;
      el.hint.innerHTML = HINT;
      el.status.textContent = '';
      el.clear.disabled = true;
      output.render();
      el.drop.focus();
    };
  }

  // Excel のコピーは HTML でも入っている。結合セル・セル内の改行・取り消し線・太字・色が分かる
  function gridFromHtml(html){
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('table');
    if (!table) return null;
    // Excel は書式を <style> のクラスで持っているので、クラス名 → 書式 の表を作る
    const cls = {};
    for (const st of doc.querySelectorAll('style')) {
      for (const m of st.textContent.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) cls[m[1]] = (cls[m[1]] || '') + m[2];
    }
    const styleOf = el => (el.className ? el.className.split(/\s+/).map(c => cls[c] || '').join(';') : '') + ';' + (el.getAttribute('style') || '');
    const g = [], taken = [];
    [...table.rows].forEach((tr, r) => {
      g[r] = g[r] || []; taken[r] = taken[r] || [];
      let c = 0;
      for (const td of tr.cells) {
        while (taken[r][c]) c++;
        const st = styleOf(td);
        // HTML の中の改行や空白の並びは、見た目では空白1つ（Excel は長い行を途中で改行して書き出す）。
        // セル内の改行（Alt+Enter）は <br> なので、いったん目印の文字に置き換えてから空白をまとめる
        const BR = '\uE000';
        td.querySelectorAll('br').forEach(b => b.replaceWith(BR));
        const t = td.textContent.replace(/[\s\u00a0]+/g, ' ').replace(new RegExp(` *${BR} *`, 'g'), '\n').trim();
        // 書式は印（** や ~~）として文字に埋め込まず、情報として持っておく。印を付けるのは各形式に変換するときだけ
        // Excel は取り消し線が「ない」ことも text-line-through:none と書くので、none を取り消し線と間違えない
        const cell = {
          t,
          s: !!(/text-decoration\s*:[^;]*line-through/.test(st) || /text-line-through\s*:\s*(single|double)/.test(st) || td.querySelector('s, strike, del')),
          b: !!(/font-weight:\s*(700|bold)/.test(st) || td.querySelector('b, strong')),
          bg: cssColor(st, 'background(?:-color)?'),
          fg: cssColor(st, 'color'),
        };
        const rs = td.rowSpan || 1, cs = td.colSpan || 1;
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) {
          g[r + i] = g[r + i] || []; taken[r + i] = taken[r + i] || [];
          g[r + i][c + j] = (i === 0 && j === 0) ? cell : { t: '' };   // 結合セルは左上だけに文字を入れる
          taken[r + i][c + j] = true;
        }
        c += cs;
      }
    });
    return trimGrid(g);
  }

  // スタイルの文字列から色を取り出す（最後に書かれたものを使う）。Excel 独自の windowtext などは黒にする
  function cssColor(st, prop){
    let found = '';
    for (const m of st.matchAll(new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+)`, 'g'))) found = m[1].trim().split(/\s+/)[0];
    if (!found || /^(none|transparent|auto|inherit|initial)$/i.test(found)) return '';
    if (/^windowtext$/i.test(found)) return '#000000';
    if (/^window$/i.test(found)) return '#FFFFFF';
    return /^(#[0-9a-f]{3,8}|rgb\(|[a-z]+$)/i.test(found) ? found : '';
  }

  // タブ区切り。セル内に改行があるセルは "..." で囲まれ、" は "" になっている
  function gridFromTsv(text){
    const rows = [[]]; let cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === '\t') { rows[rows.length - 1].push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
      else cell += ch;
    }
    rows[rows.length - 1].push(cell);
    return trimGrid(rows.map(r => r.map(v => ({ t: v.trim() }))));
  }

  // 列数をそろえ、末尾の空の行・空の列を取り除く
  function trimGrid(g){
    const n = Math.max(...g.map(r => r.length));
    let out = g.map(r => Array.from({ length: n }, (_, i) => r[i] ?? { t: '' }));
    while (out.length && out[out.length - 1].every(v => !v.t)) out.pop();
    if (!out.length) return null;
    let last = n - 1;
    while (last > 0 && out.every(r => !r[last].t)) last--;
    return out.map(r => r.slice(0, last + 1));
  }

  const start = () => document.querySelectorAll('.clip-tool[data-tool="table"]').forEach(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
