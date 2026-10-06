// https://github.com/oha-yo/clip-tools
// clip-tools：SVG 整形ツール（Office などで出力した SVG を、読みやすく整形し、ブログなどで使いやすい大きさに調整する）
// 置き方：<div class="clip-tool" data-tool="svg-format"></div> のあとで、common/output.js → svg-format.js の順に読み込む
//         （output.js は、貼り付けを横取りしてよいかの判定 ClipPaste を使うため）。画面の部品はこの JS が箱の中に作る。
// もとは単独のツール（https://github.com/oha-yo/svg-format v1.0.0）。機能はそのままで、ブログに組み込める形にした。
// ファイルはブラウザの中だけで処理し、どこにも送らない。
(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // 文字を持つ要素。中の空白も意味を持つので、字下げや改行を加えない
  const INLINE_ELEMENTS = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style', 'script']);
  // 追加するフォント。YuGothic は Mac での游ゴシックの名前（Windows の "Yu Gothic" では Mac で見つからないことがある）。
  // そのあとは游ゴシックがない端末向け（iPhone・Mac のヒラギノ、Windows のメイリオ、Android などの Noto Sans JP）
  const FALLBACK_FONTS = ['YuGothic', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Meiryo', 'Noto Sans JP'];
  const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);

  function init(root){
    root.innerHTML = `
      <div class="ct-grid ct-grid-side">
        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">1. 読み込みと設定</span></div>
          <div class="ct-drop ct-svg-drop" tabindex="0" role="button">
            <div class="ct-hint">
              <span class="ct-key" style="font-size:20px">SVG をここにドロップ</span>
              <span class="ct-what">またはクリックしてファイルを選択</span>
              SVG のコードを Ctrl+V で貼り付けることもできます
            </div>
          </div>
          <input type="file" class="ct-file" accept=".svg,image/svg+xml" hidden>

          <div class="ct-svg-group">
            <div class="ct-svg-legend">見た目の大きさ</div>
            <label><input type="radio" name="ct-size" value="width" checked> 幅を指定する</label>
            <div class="ct-svg-indent">
              <select class="ct-preset">
                <option value="480">480</option><option value="640">640</option><option value="800" selected>800</option>
                <option value="1024">1024</option><option value="1200">1200</option><option value="custom">任意</option>
              </select>
              <input type="number" class="ct-custom-width" min="16" max="10000" value="800" disabled> px
              <div class="ct-note">高さは縦横比を保って自動で計算します</div>
            </div>
            <label><input type="radio" name="ct-size" value="original"> 元の大きさのまま</label>
            <label><input type="radio" name="ct-size" value="responsive"> レスポンシブ（表示する場所の幅に合わせる）</label>
            <div class="ct-svg-indent ct-note">width と height を外し、viewBox だけを残します</div>
          </div>

          <div class="ct-svg-group">
            <div class="ct-svg-legend">余白</div>
            <label><input type="checkbox" class="ct-crop"> 図形のある範囲に切り詰める</label>
            <div class="ct-svg-indent">周りに <input type="number" class="ct-padding" min="0" max="200" value="8"> px の余白を残す</div>
          </div>

          <div class="ct-svg-group">
            <div class="ct-svg-legend">フォント</div>
            <label><input type="checkbox" class="ct-font"> Windows 以外の端末向けのフォントを追加する</label>
            <div class="ct-svg-indent ct-note">Mac では Windows と同じ游ゴシックで、游ゴシックがない端末（iPhone、Android など）では近いゴシック体で表示されるようにします。文字の位置は固定されているため、游ゴシック以外で表示されると、文字の幅が変わって少しずれることがあります</div>
          </div>

          <div class="ct-svg-group">
            <div class="ct-svg-legend">整形</div>
            <label>字下げ <select class="ct-indent">
              <option value="2">スペース 2 個</option><option value="4" selected>スペース 4 個</option><option value="tab">タブ</option>
            </select></label>
          </div>
        </section>

        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">2. 結果</span></div>
          <div class="ct-svg-empty">SVG を読み込むと、ここに表示されます。「オリジナル」と「整形後」を切り替えて見比べられます。</div>
          <div class="ct-svg-result" hidden>
            <div class="ct-svg-switches">
              <div class="ct-seg"><button type="button" class="ct-show-original" aria-pressed="true">オリジナル</button><button type="button" class="ct-show-formatted" aria-pressed="false">整形後</button></div>
              <div class="ct-seg"><button type="button" class="ct-view-fit" aria-pressed="true">画面に合わせる</button><button type="button" class="ct-view-actual" aria-pressed="false">実寸</button></div>
            </div>
            <p class="ct-svg-meta"></p>
            <div class="ct-svg-stage ct-fit"></div>
            <div class="ct-row">
              <button type="button" class="ct-download" disabled>整形後をダウンロード</button>
              <button type="button" class="ct-copy" disabled>整形後のコードをコピー</button>
            </div>
            <div class="ct-svg-notice"></div>
            <details>
              <summary class="ct-code-title">SVG のコード（オリジナル）</summary>
              <pre class="ct-svg-code"></pre>
            </details>
          </div>
        </section>
      </div>`;

    const q = s => root.querySelector(s);
    const el = {
      drop: q('.ct-svg-drop'), file: q('.ct-file'), preset: q('.ct-preset'), customWidth: q('.ct-custom-width'),
      crop: q('.ct-crop'), padding: q('.ct-padding'), font: q('.ct-font'), indent: q('.ct-indent'),
      empty: q('.ct-svg-empty'), result: q('.ct-svg-result'), meta: q('.ct-svg-meta'), stage: q('.ct-svg-stage'),
      showOriginal: q('.ct-show-original'), showFormatted: q('.ct-show-formatted'), viewFit: q('.ct-view-fit'), viewActual: q('.ct-view-actual'),
      download: q('.ct-download'), copy: q('.ct-copy'), notice: q('.ct-svg-notice'), codeTitle: q('.ct-code-title'), code: q('.ct-svg-code'),
    };
    // ラジオボタンの name は、同じページに2つ置いても混ざらないよう、箱ごとに変える
    const radioName = 'ct-size-' + Math.random().toString(36).slice(2, 8);
    root.querySelectorAll('input[name="ct-size"]').forEach(r => r.name = radioName);

    const state = {
      name: '', source: '', output: '', outputUrl: '', sourceUrl: '',
      result: null,        // 整形の結果（読み込めなかった場合は null）
      view: 'original',    // 表示中の側：original / formatted
      fit: true,           // 画面に合わせて縮小するか
    };

    // ---------- 読み込み ----------
    el.drop.addEventListener('click', () => el.file.click());
    el.drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.file.click(); } });
    el.file.addEventListener('change', () => { if (el.file.files[0]) readFile(el.file.files[0]); el.file.value = ''; });

    // ファイルのドラッグ＆ドロップ。ページのほかの場所に落としても、ブラウザがファイルを開いてページから離れないようにする。
    // 読み込むのは、ツールの枠の中に落としたときだけ
    const isFileDrag = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    document.addEventListener('dragover', e => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      el.drop.classList.toggle('ct-over', root.contains(e.target));
    });
    document.addEventListener('dragleave', e => { if (isFileDrag(e) && !root.contains(e.relatedTarget)) el.drop.classList.remove('ct-over'); });
    document.addEventListener('drop', e => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      el.drop.classList.remove('ct-over');
      if (root.contains(e.target) && e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
    });

    // SVG のコードの貼り付け。ツールの外の入力欄（検索欄など）への貼り付けは横取りしない
    document.addEventListener('paste', e => {
      if (ClipPaste.isForeignInput(e.target, root)) return;
      if (e.target.closest && e.target.closest('input, textarea') && root.contains(e.target)) return;   // ツールの中の数字の入力欄など
      const text = e.clipboardData.getData('text/plain');
      if (text && /<svg[\s>]/i.test(text)) { e.preventDefault(); load('pasted.svg', text); }
    });

    /** 使い終わった画像の URL を片付ける。表示の切り替え中に消さないよう、少し待ってから行う */
    const retireUrl = url => { if (url) setTimeout(() => URL.revokeObjectURL(url), 5000); };

    function readFile(file){
      const reader = new FileReader();
      reader.onload = () => load(file.name, reader.result);
      reader.readAsText(file, 'utf-8');
    }

    function load(name, text){
      state.name = name.replace(/\.svg$/i, '');
      state.source = text;
      state.output = '';
      state.result = null;
      state.view = 'original';
      retireUrl(state.sourceUrl);
      retireUrl(state.outputUrl);
      state.sourceUrl = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
      state.outputUrl = '';
      el.empty.hidden = true;
      el.result.hidden = false;
      hideNotice();
      // 整形は一瞬で終わるので、読み込んだ時点で今の設定のまま整形しておく（表示はオリジナル）
      if (!runFormat()) render();
    }

    // 設定を変えたら、すぐに整形し直す
    root.querySelectorAll('.ct-card:first-child input, .ct-card:first-child select').forEach(c => c.addEventListener('input', () => {
      el.customWidth.disabled = el.preset.value !== 'custom';
      if (state.source) runFormat();
    }));

    el.showOriginal.onclick = () => { state.view = 'original'; render(); };
    el.showFormatted.onclick = () => { if (state.result) { state.view = 'formatted'; render(); } };
    el.viewFit.onclick = () => { state.fit = true; render(); };
    el.viewActual.onclick = () => { state.fit = false; render(); };

    function readOptions(){
      const sizeMode = root.querySelector(`input[name="${radioName}"]:checked`).value;
      const width = el.preset.value === 'custom' ? Number(el.customWidth.value) : Number(el.preset.value);
      return {
        sizeMode,
        width,
        crop: el.crop.checked,
        padding: Math.max(0, Number(el.padding.value) || 0),
        fontFallback: el.font.checked,
        indent: el.indent.value === 'tab' ? '\t' : ' '.repeat(Number(el.indent.value)),
      };
    }

    /** 今の設定で整形する。成功したら true */
    function runFormat(){
      let result;
      try {
        result = formatSvg(state.source, readOptions());
      } catch (e) {
        showNotice('warn', e.message);
        return false;
      }
      state.result = result;
      state.output = result.svg;
      retireUrl(state.outputUrl);
      state.outputUrl = URL.createObjectURL(new Blob([state.output], { type: 'image/svg+xml' }));
      const msgs = [];
      if (result.report.removed.length) msgs.push('安全のため取り除いたもの：' + [...new Set(result.report.removed)].join('、'));
      msgs.push(...result.report.warnings);
      if (msgs.length) showNotice('warn', msgs.join(' ')); else hideNotice();
      render();
      return true;
    }

    /** 表示中の側（オリジナル／整形後）を画面に出す */
    function render(){
      const formatted = state.view === 'formatted' && state.result;
      const text = formatted ? state.output : state.source;
      const url = formatted ? state.outputUrl : state.sourceUrl;
      const press = (b, on) => b.setAttribute('aria-pressed', String(on));
      press(el.showOriginal, !formatted);
      press(el.showFormatted, !!formatted);
      press(el.viewFit, state.fit);
      press(el.viewActual, !state.fit);
      el.showFormatted.disabled = !state.result;
      el.download.disabled = !state.result;
      el.copy.disabled = !state.result;

      // 画像として表示する（<img> で表示すると SVG の中のスクリプトは動かない）
      const responsive = formatted && readOptions().sizeMode === 'responsive';
      // レスポンシブには実際の大きさがないので、「実寸」は選べないようにする
      el.viewActual.disabled = responsive;
      if (responsive) { press(el.viewFit, true); press(el.viewActual, false); }
      el.stage.classList.toggle('ct-fit', state.fit || responsive);
      el.stage.innerHTML = `<img alt="${formatted ? '整形後' : 'オリジナル'}" src="${url}">`;

      const svgEl = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
      const w = svgEl.getAttribute('width'), h = svgEl.getAttribute('height');
      const size = responsive ? '表示する場所の幅に合わせる' : (w && h ? `${w} × ${h}` : '指定なし');
      const kb = (new Blob([text]).size / 1024).toFixed(1) + ' KB';
      const lines = text.trimEnd().split('\n').length;
      const how = responsive ? '表示エリアの幅で表示' : (state.fit ? '大きい場合は画面に合わせて縮小して表示' : '実寸で表示');
      el.meta.innerHTML = `<b>${formatted ? '整形後' : 'オリジナル'}</b> ／ 大きさ <b>${escapeText(size)}</b>（${how}）／ viewBox ${escapeText(svgEl.getAttribute('viewBox') || 'なし')} ／ ${kb} ／ ${lines} 行`;
      el.codeTitle.textContent = `SVG のコード（${formatted ? '整形後' : 'オリジナル'}）`;
      el.code.textContent = text;
    }

    el.download.onclick = () => {
      const a = document.createElement('a');
      a.href = state.outputUrl;
      a.download = `${state.name || 'image'}-formatted.svg`;
      a.click();
    };
    el.copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(state.output);
        showNotice('ok', 'SVG のコードをコピーしました。');
      } catch (e) {
        showNotice('warn', 'コピーできませんでした。下の「SVG のコード」から選択してコピーしてください。');
      }
    };
    function showNotice(kind, msg){ el.notice.className = 'ct-svg-notice ct-' + kind; el.notice.textContent = msg; }
    function hideNotice(){ el.notice.className = 'ct-svg-notice'; el.notice.textContent = ''; }
  }

  // ---------- 変換の本体（画面には触らない） ----------
  /** SVG の文字列を整形・サイズ調整して返す */
  function formatSvg(source, opts){
    const o = Object.assign({
      sizeMode: 'width', width: 800, crop: false, padding: 8,
      // selfClose: 中身のない要素を <rect /> と書くか（false なら <rect></rect>）。画面では <rect /> に固定
      fontFallback: false, indent: '    ', selfClose: true,
    }, opts);
    const report = { removed: [], warnings: [] };

    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    if (doc.querySelector('parsererror')) throw new Error('SVG として読み込めませんでした。ファイルの書式に誤りがあるか、SVG ではないファイルです。');
    const svg = doc.documentElement;
    if (svg.localName !== 'svg') throw new Error('ルートの要素が <svg> ではありません');

    sanitize(svg, report);
    if (o.fontFallback) addFontFallback(svg);

    // 元の大きさと viewBox
    const origW = parseLength(svg.getAttribute('width'));
    const origH = parseLength(svg.getAttribute('height'));
    let vb = parseViewBox(svg.getAttribute('viewBox'));
    if (!vb) {
      if (origW && origH) vb = { x: 0, y: 0, w: origW, h: origH };
      else report.warnings.push('width・height・viewBox のどれからも大きさが分からないため、大きさは変更していません。');
    }

    if (vb && o.crop) {
      const box = measureContent(svg, vb);
      if (box && box.width > 0 && box.height > 0) {
        // 余白（px）を viewBox の単位に換算する。
        // 幅を指定する場合：出力幅 W に対して (box + 2*pad) が W px になるので、pad * W / (box + 2*pad) = padding を解く
        // それ以外の場合：viewBox の 1 単位 = 1 px として扱う
        const W = o.width;
        const pad = o.sizeMode === 'width' && W > o.padding * 2 ? o.padding * box.width / (W - o.padding * 2) : o.padding;
        vb = { x: round(box.x - pad), y: round(box.y - pad), w: round(box.width + pad * 2), h: round(box.height + pad * 2) };
      } else {
        report.warnings.push('図形の範囲を測れなかったため、余白の切り詰めは行っていません。');
      }
    }

    if (vb) {
      const attrs = {};
      if (o.sizeMode === 'width') {
        attrs.width = String(o.width);
        attrs.height = String(Math.round(o.width * vb.h / vb.w));
      } else if (o.sizeMode === 'original') {
        attrs.width = String(o.crop ? round(vb.w) : (origW || vb.w));
        attrs.height = String(o.crop ? round(vb.h) : (origH || vb.h));
      }
      attrs.viewBox = [vb.x, vb.y, vb.w, vb.h].map(round).join(' ');
      setRootSize(svg, attrs);
    }

    const lines = [];
    const decl = source.match(/^﻿?\s*(<\?xml[^?]*\?>)/);   // 先頭の XML 宣言は残す（BOM があってもよい）
    if (decl) lines.push(decl[1]);
    lines.push(serialize(svg, 0, o));
    return { svg: lines.join('\n') + '\n', report, viewBox: vb, origW, origH };
  }

  /** スクリプトやイベント属性など、表示に不要で危険になりうるものを取り除く */
  function sanitize(root, report){
    root.querySelectorAll('script').forEach(e => { e.remove(); report.removed.push('<script> 要素'); });
    for (const e of [root, ...root.querySelectorAll('*')]) {
      for (const a of [...e.attributes]) {
        const v = a.value.trim().toLowerCase();
        if (/^on/i.test(a.localName)) { e.removeAttributeNode(a); report.removed.push(`${a.name} 属性`); }
        else if (a.localName === 'href' && v.startsWith('javascript:')) { e.removeAttributeNode(a); report.removed.push('javascript: のリンク'); }
      }
    }
  }

  /** font-family に、游ゴシックがない環境向けのフォントを書き足す */
  function addFontFallback(root){
    const fix = value => {
      const names = value.split(',').map(s => s.trim()).filter(Boolean);
      const plain = n => n.replace(/^['"]|['"]$/g, '').toLowerCase();
      const have = new Set(names.map(plain));
      if (FALLBACK_FONTS.every(f => have.has(f.toLowerCase()))) return value;
      const generic = names.filter(n => GENERIC_FONTS.has(plain(n)));
      const specific = names.filter(n => !GENERIC_FONTS.has(plain(n)));
      const extra = FALLBACK_FONTS.filter(f => !have.has(f.toLowerCase()));
      return [...specific, ...extra, ...(generic.length ? generic : ['sans-serif'])].join(',');
    };
    for (const e of [root, ...root.querySelectorAll('*')]) {
      if (e.hasAttribute('font-family')) e.setAttribute('font-family', fix(e.getAttribute('font-family')));
      const style = e.getAttribute('style');
      if (style && /font-family/i.test(style)) e.setAttribute('style', style.replace(/font-family\s*:\s*([^;]+)/gi, (m, v) => 'font-family:' + fix(v)));
    }
  }

  /** 図形のある範囲を、実際に描画して測る（viewBox の座標で返す） */
  function measureContent(svg, vb){
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
    const clone = document.importNode(svg, true);
    clone.setAttribute('width', vb.w);
    clone.setAttribute('height', vb.h);
    clone.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].join(' '));
    holder.appendChild(clone);
    document.body.appendChild(holder);
    try {
      const b = clone.getBBox();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    } catch (e) {
      return null;
    } finally {
      holder.remove();
    }
  }

  /** ルートの width・height・viewBox を設定し、属性の並びを width, height, viewBox, その他 にする */
  function setRootSize(svg, attrs){
    const others = [...svg.attributes].filter(a => !['width', 'height', 'viewBox'].includes(a.name)).map(a => [a.name, a.value, a.namespaceURI]);
    for (const a of [...svg.attributes]) svg.removeAttributeNode(a);
    for (const k of ['width', 'height', 'viewBox']) if (attrs[k] !== undefined) svg.setAttribute(k, attrs[k]);
    for (const [name, value, ns] of others) { if (ns) svg.setAttributeNS(ns, name, value); else svg.setAttribute(name, value); }
  }

  /** 字下げを付けて文字列にする */
  function serialize(node, depth, o){
    const pad = o.indent.repeat(depth);
    switch (node.nodeType) {
      case Node.ELEMENT_NODE: {
        const name = node.nodeName;
        const attrs = [...node.attributes].map(a => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
        const children = [...node.childNodes];
        const hasText = children.some(c => (c.nodeType === Node.TEXT_NODE && c.nodeValue.trim() !== '') || c.nodeType === Node.CDATA_SECTION_NODE);
        if (children.length === 0 || children.every(c => c.nodeType === Node.TEXT_NODE && c.nodeValue.trim() === '' && !INLINE_ELEMENTS.has(name))) {
          return o.selfClose ? `${pad}<${name}${attrs} />` : `${pad}<${name}${attrs}></${name}>`;
        }
        if (INLINE_ELEMENTS.has(node.localName) || hasText) {
          // 文字を含む要素は、中身をそのまま 1 行で書く（空白を変えない）
          return `${pad}<${name}${attrs}>${children.map(serializeInline).join('')}</${name}>`;
        }
        const inner = children.filter(c => !(c.nodeType === Node.TEXT_NODE && c.nodeValue.trim() === '')).map(c => serialize(c, depth + 1, o)).join('\n');
        return `${pad}<${name}${attrs}>\n${inner}\n${pad}</${name}>`;
      }
      case Node.TEXT_NODE: return pad + escapeText(node.nodeValue.trim());
      case Node.CDATA_SECTION_NODE: return `${pad}<![CDATA[${node.nodeValue}]]>`;
      case Node.COMMENT_NODE: return `${pad}<!--${node.nodeValue}-->`;
      default: return '';
    }
  }
  function serializeInline(node){
    switch (node.nodeType) {
      case Node.ELEMENT_NODE: {
        const name = node.nodeName;
        const attrs = [...node.attributes].map(a => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
        return `<${name}${attrs}>${[...node.childNodes].map(serializeInline).join('')}</${name}>`;
      }
      case Node.TEXT_NODE: return escapeText(node.nodeValue);
      case Node.CDATA_SECTION_NODE: return `<![CDATA[${node.nodeValue}]]>`;
      case Node.COMMENT_NODE: return `<!--${node.nodeValue}-->`;
      default: return '';
    }
  }

  const escapeAttr = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const escapeText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const round = n => Math.round(n * 100) / 100;
  function parseLength(v){
    if (!v) return null;
    const m = String(v).trim().match(/^([0-9.]+)(px)?$/);
    return m ? Number(m[1]) : null;
  }
  function parseViewBox(v){
    if (!v) return null;
    const n = v.trim().split(/[\s,]+/).map(Number);
    return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null;
  }

  // 外から試せるようにする（例：ClipSvgFormat.formatSvg(text, { sizeMode: 'width', width: 800 })）
  window.ClipSvgFormat = { formatSvg };

  const start = () => document.querySelectorAll('.clip-tool[data-tool="svg-format"]').forEach(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
