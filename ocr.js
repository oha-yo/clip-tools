// https://github.com/oha-yo/clip-tools
// clip-tools：画像の文字読み取り（OCR：画像 → Markdown / HTML / テキスト / テキストアート）
// 置き方：<div class="clip-tool" data-tool="ocr" data-table-url="表の変換のページの URL"></div> のあとで、
//         common/formats.js → common/output.js → ocr.js の順に読み込む。画面の部品はこの JS が箱の中に作る。
// OCR は Tesseract.js（ブラウザの中で動く）。最初に画像を読むときだけ、本体と日本語のデータを CDN から読み込む。画像はどこにも送らない。
(() => {
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const HINT = '<span class="ct-key"><kbd>Ctrl</kbd> + <kbd>V</kbd> で貼り付け</span>'
    + '<span class="ct-what">画面の切り取り（Win+Shift+S）などの画像</span>'
    + 'ページのどこで貼り付けても大丈夫です（検索欄などの入力欄は除く）';

  // Tesseract.js は重いので、ページを開いたときではなく、最初に画像を読むときに読み込む
  let tessLoading = null;
  function loadTesseract(){
    if (window.Tesseract) return Promise.resolve();
    tessLoading = tessLoading || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_URL;
      s.onload = resolve;
      s.onerror = () => { tessLoading = null; reject(new Error('OCR の本体を読み込めませんでした。ネットにつながっているか確かめてください。')); };
      document.head.appendChild(s);
    });
    return tessLoading;
  }

  function init(root){
    const tableUrl = root.dataset.tableUrl || '../table/index.html';
    root.innerHTML = `
      <div class="ct-grid">
        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">1. 貼り付け</span><button type="button" class="ct-clear" disabled>クリア</button></div>
          <div class="ct-drop" tabindex="0">
            <div class="ct-hint">${HINT}</div>
            <div class="ct-stage"><img alt=""><canvas></canvas></div>
          </div>
          <div class="ct-row"><progress max="1" value="0" hidden></progress><span class="ct-status"></span></div>
          <details>
            <summary>OCR の設定</summary>
            <div class="ct-row">
              <label title="OCR で読んだ文字を、どれくらいの隙間でセルに分けるか（文字の高さの何倍か）。セルがくっつくなら小さく、分かれすぎるなら大きく">セルの区切りと見なす間隔 <input type="range" class="ct-gap" min="0.6" max="3" step="0.1" value="1.2"> <span class="ct-gapv">1.2</span></label>
              <label><input type="checkbox" class="ct-upscale" checked> 2倍に拡大して読む（小さい文字向け）</label>
              <label><input type="checkbox" class="ct-nolines" checked> 表の罫線を消してから読む</label>
              <label>言語 <select class="ct-lang"><option value="jpn">日本語のみ（おすすめ）</option><option value="jpn+eng">日本語＋英語</option></select></label>
              <label><input type="checkbox" class="ct-showbox" checked> 読み取った位置を表示</label>
              <button type="button" class="ct-run" disabled>この設定でもう一度読み取る</button>
            </div>
            <p class="ct-note">初回だけ、OCR の本体と日本語の読み取り用データ（十数MB）をダウンロードするので時間がかかります。2回目からはブラウザに保存されたものを使います。</p>
          </details>
        </section>
        <section class="ct-card ct-result"></section>
      </div>`;
    const q = s => root.querySelector(s);
    const el = {
      clear: q('.ct-clear'), drop: q('.ct-drop'), hint: q('.ct-hint'), stage: q('.ct-stage'), img: q('.ct-stage img'), overlay: q('.ct-stage canvas'),
      prog: q('progress'), status: q('.ct-status'), gap: q('.ct-gap'), gapv: q('.ct-gapv'), upscale: q('.ct-upscale'), nolines: q('.ct-nolines'),
      lang: q('.ct-lang'), showbox: q('.ct-showbox'), run: q('.ct-run'),
    };
    let imgBlob = null, words = [];

    // SVG は出さない。読み間違いが残る結果をきれいな図にすると、間違いが本物らしく見えてしまうため
    const output = ClipOutput.create(q('.ct-result'), { formats: ['md', 'html', 'text', 'art'], source: ocrSource });

    // ---------- 貼り付け ----------
    // このツールは画像を OCR で読む。Excel のコピーにも「表の画像」が入っているので読めるが、表の変換のほうが正確なので案内する
    document.addEventListener('paste', e => {
      if (ClipPaste.isForeignInput(e.target, root)) return;   // ツールの外の入力欄（検索欄など）への貼り付けは横取りしない
      const imgItem = [...e.clipboardData.items].find(it => it.type.startsWith('image/'));
      const hasTable = /<table/i.test(e.clipboardData.getData('text/html'));
      if (imgItem) {
        e.preventDefault();
        setImage(imgItem.getAsFile());
        if (hasTable) el.status.innerHTML = `Excel などの表のデータも入っています。表なら <a href="${tableUrl}">表の変換</a> のほうが正確です（読み間違いがありません）。`;
        runOcr();
        return;
      }
      if (e.target === output.out) return;   // 結果の欄で普通の文字を貼り付けた（手で直している最中）なら、普通に貼り付けさせる
      el.status.innerHTML = hasTable
        ? `画像ではなく表のデータです。<a href="${tableUrl}">表の変換</a> を使ってください（読み間違いがありません）。`
        : '画像が見つかりませんでした。Win+Shift+S などで画面を切り取ってから貼り付けてください。';
    });

    function setImage(blob){
      if (el.img.src.startsWith('blob:')) URL.revokeObjectURL(el.img.src);
      imgBlob = blob; words = [];
      el.img.src = URL.createObjectURL(blob);
      el.img.onload = () => { el.hint.style.display = 'none'; el.stage.style.display = 'block'; clearOverlay(); };
      el.run.disabled = false; el.clear.disabled = false;
      el.status.textContent = '画像を受け取りました。';
      output.render();   // 前の結果を消す
    }

    // ---------- 前処理（拡大・グレー化・罫線を消す） ----------
    async function prepare(blob){
      const bmp = await createImageBitmap(blob);
      const k = el.upscale.checked ? 2 : 1;
      const c = document.createElement('canvas');
      c.width = bmp.width * k; c.height = bmp.height * k;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
      const W = c.width, H = c.height, gray = new Uint8ClampedArray(W * H);
      for (let i = 0, j = 0; i < p.length; i += 4, j++) gray[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      if (el.nolines.checked) removeLines(gray, W, H, 30 * k, 4 * k);
      for (let i = 0, j = 0; i < p.length; i += 4, j++) { p[i] = p[i + 1] = p[i + 2] = gray[j]; }
      g.putImageData(d, 0, 0);
      return { canvas: c, scale: k };
    }

    // ---------- OCR（Tesseract.js） ----------
    let worker = null, workerLang = '';
    async function getWorker(){
      const lang = el.lang.value;
      if (worker && workerLang === lang) return worker;
      if (worker) await worker.terminate();
      workerLang = lang;
      el.status.textContent = 'OCR の本体を読み込み中…';
      await loadTesseract();
      worker = await Tesseract.createWorker(lang.split('+'), 1, {
        logger: m => {
          if (m.progress != null) { el.prog.hidden = false; el.prog.value = m.progress; }
          const names = { 'loading tesseract core': 'OCR の本体を読み込み中', 'loading language traineddata': '日本語の読み取り用データを読み込み中', 'initializing api': '準備中', 'recognizing text': '読み取り中' };
          if (names[m.status]) el.status.textContent = names[m.status] + '…';
        },
      });
      await worker.setParameters({ preserve_interword_spaces: '1' });
      return worker;
    }

    el.run.onclick = () => runOcr();
    async function runOcr(){
      if (!imgBlob) return;
      el.run.disabled = true;
      const target = imgBlob;
      const note = el.status.innerHTML.includes('表の変換') ? ' ' + el.status.innerHTML : '';
      try {
        const { canvas, scale } = await prepare(target);
        const w = await getWorker();
        const { data } = await w.recognize(canvas, {}, { text: true, tsv: true });
        if (imgBlob !== target) return;   // 読み取り中にクリアや別の画像の貼り付けがあったら、結果は捨てる
        words = parseTsv(data.tsv, scale);
        el.status.innerHTML = `読み取り完了：${words.length} 個の文字のかたまりを見つけました。` + note;
        output.render();
      } catch (e) {
        console.error(e);
        el.status.textContent = '失敗しました：' + e.message;
      } finally {
        el.run.disabled = !imgBlob; el.prog.hidden = true;
      }
    }

    // ---------- 表の組み立て ----------
    function buildRows(){
      const hMed = median(words.map(w => w.h)) || 10;
      // 縦の位置で行にまとめる
      const sorted = [...words].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2));
      const rows = [];
      for (const w of sorted) {
        const cy = w.y + w.h / 2;
        const r = rows[rows.length - 1];
        if (r && Math.abs(cy - r.cy) < hMed * 0.6) { r.words.push(w); r.cy = (r.cy * (r.words.length - 1) + cy) / r.words.length; }
        else rows.push({ cy, words: [w] });
      }
      // 行の中を横の間隔でセルに分ける
      const gap = parseFloat(el.gap.value) * hMed;
      for (const r of rows) {
        r.words.sort((a, b) => a.x - b.x);
        r.cells = [];
        let cur = null;
        for (const w of r.words) {
          if (cur && w.x - cur.x2 < gap) { cur.words.push(w); cur.x2 = Math.max(cur.x2, w.x + w.w); }
          else { cur = { x1: w.x, x2: w.x + w.w, words: [w] }; r.cells.push(cur); }
        }
        for (const c of r.cells) c.text = tidy(c.words.map(w => w.text).join(' '));
      }
      return { rows, hMed };
    }

    // 結果の欄に渡す中身。半分以上の行が2つ以上のセルに分かれていれば表、そうでなければ文字の行として渡す
    function ocrSource(){
      if (!words.length) return null;
      const { rows, hMed } = buildRows();
      drawOverlay(rows);
      const multi = rows.filter(r => r.cells.length >= 2).length;
      if (multi >= Math.max(2, rows.length * 0.5)) return { grid: buildTable(rows, hMed).filter(l => l.some(v => v)) };
      return { lines: rows.map(r => r.cells.map(c => c.text).join(' ')) };
    }

    // ---------- 読み取った位置の表示 ----------
    function clearOverlay(){ el.overlay.getContext('2d').clearRect(0, 0, el.overlay.width, el.overlay.height); }
    function drawOverlay(rows){
      const c = el.overlay;
      c.width = el.img.naturalWidth; c.height = el.img.naturalHeight;
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      if (!el.showbox.checked) return;
      const colors = ['#e4572e', '#17bebb', '#ffc914', '#76b041', '#2e86ab', '#a23b72', '#f18f01'];
      rows.forEach(r => r.cells.forEach((cell, i) => {
        g.strokeStyle = colors[i % colors.length]; g.lineWidth = 2;
        const y1 = Math.min(...cell.words.map(w => w.y)), y2 = Math.max(...cell.words.map(w => w.y + w.h));
        g.strokeRect(cell.x1, y1, cell.x2 - cell.x1, y2 - y1);
      }));
    }

    // ---------- 画面の操作 ----------
    el.gap.oninput = () => { el.gapv.textContent = el.gap.value; output.render(); };
    el.showbox.onchange = output.render;
    // 画像と結果を消して、最初の状態に戻す（設定はそのまま）
    el.clear.onclick = () => {
      if (el.img.src.startsWith('blob:')) URL.revokeObjectURL(el.img.src);
      imgBlob = null; words = [];
      el.img.removeAttribute('src');
      el.stage.style.display = 'none'; el.hint.style.display = '';
      clearOverlay();
      el.run.disabled = true; el.clear.disabled = true;
      el.status.textContent = '';
      output.render();
      el.drop.focus();
    };
  }

  // 表の罫線を消す。縦か横に minLen 以上つながった細い線は、文字ではなく罫線とみなして白にする。
  // 太いもの（濃い色で塗りつぶした見出しの背景など）は線ではないので残す。残さないと白い文字ごと消えてしまう
  function removeLines(gray, W, H, minLen, maxThick){
    const dark = v => v < 215;
    const hrun = new Uint16Array(W * H), vrun = new Uint16Array(W * H);   // 各画素が属する横・縦の連続の長さ
    for (let y = 0; y < H; y++) {
      let s = -1;
      for (let x = 0; x <= W; x++) {
        const on = x < W && dark(gray[y * W + x]);
        if (on && s < 0) s = x;
        if (!on && s >= 0) { for (let i = s; i < x; i++) hrun[y * W + i] = Math.min(x - s, 65535); s = -1; }
      }
    }
    for (let x = 0; x < W; x++) {
      let s = -1;
      for (let y = 0; y <= H; y++) {
        const on = y < H && dark(gray[y * W + x]);
        if (on && s < 0) s = y;
        if (!on && s >= 0) { for (let i = s; i < y; i++) vrun[i * W + x] = Math.min(y - s, 65535); s = -1; }
      }
    }
    for (let i = 0; i < W * H; i++) {
      const hLine = hrun[i] >= minLen && vrun[i] <= maxThick;   // 横に長くて縦に細い ＝ 横の罫線
      const vLine = vrun[i] >= minLen && hrun[i] <= maxThick;   // 縦に長くて横に細い ＝ 縦の罫線
      if (hLine || vLine) gray[i] = 255;
    }
  }

  // TSV（1語ごとの位置）を読む。座標は元の画像の大きさに戻す
  function parseTsv(tsv, scale){
    const out = [];
    for (const line of tsv.split('\n')) {
      const c = line.split('\t');
      if (c.length < 12 || c[0] !== '5') continue;        // level 5 = 語
      const text = c.slice(11).join('\t').trim();
      const conf = parseFloat(c[10]);
      if (!text || conf < 0) continue;
      if (/^[|｜_＿」「\[\]lI!¦]+$/.test(text)) continue;  // 罫線の消え残りを文字と間違えたもの
      const [x, y, w, h] = c.slice(6, 10).map(Number).map(v => v / scale);
      out.push({ text, x, y, w, h, conf });
    }
    return out;
  }

  const median = a => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const CJK = '\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef';
  // OCR が日本語の文字の間に入れる余計な空白を取り除く
  const tidy = s => s
    .replace(new RegExp(`([${CJK}])\\s+(?=[${CJK}])`, 'g'), '$1')
    .replace(new RegExp(`([0-9])\\s+(?=[${CJK}])`, 'g'), '$1')
    .replace(/\s+(?=[?？!！)）」』、。,.])/g, '')
    .replace(/([(（「『])\s+/g, '$1')
    .replace(/\s+/g, ' ').trim();

  function buildTable(rows, hMed){
    // 全部のセルの左端を集めて、列の位置を決める
    const lefts = rows.flatMap(r => r.cells.map(c => c.x1)).sort((a, b) => a - b);
    const cols = [];
    for (const x of lefts) {
      const c = cols[cols.length - 1];
      if (c && x - c.max < hMed * 1.5) { c.max = x; c.n++; } else cols.push({ min: x, max: x, n: 1 });
    }
    // ほとんど使われない列（はぐれたセル）は、隣の列にまとめる
    const minUse = Math.max(1, Math.round(rows.length * 0.15));
    const strong = cols.filter(c => c.n >= minUse);
    const colList = (strong.length >= 2 ? strong : cols).map(c => c.min);
    const colOf = x => { let best = 0; for (let i = 0; i < colList.length; i++) if (x >= colList[i] - hMed) best = i; return best; };
    // セル単位ではなく語単位で列に振り分ける（見出しのように間隔が狭くてくっついたセルも、列の位置で分け直せる）
    return rows.map(r => {
      const parts = colList.map(() => []);
      for (const w of r.words) parts[colOf(w.x)].push(w.text);
      return parts.map(a => tidy(a.join(' ')));
    });
  }

  const start = () => document.querySelectorAll('.clip-tool[data-tool="ocr"]').forEach(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
