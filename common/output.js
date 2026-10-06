// https://github.com/oha-yo/clip-tools
// clip-tools の共通の部品：「結果」の欄（タブ・見出し・罫線の種類・コピー・保存・プレビュー）。
// 表の変換（table.js）と画像の文字読み取り（ocr.js）の両方で使う。
// ブログ（WordPress）に組み込んでもテーマとぶつからないよう、id は使わず、渡された箱（root）の中の部品だけを触る。
//
//   const out = ClipOutput.create(root, { formats, source, fmt });
//   out.render();   // 中身が変わったら呼ぶ
//
//   formats … 出すタブ。'md' | 'html' | 'text' | 'csv' | 'art' | 'svg'
//   source  … 今の中身を返す関数。{ grid: 表 } か { lines: [文字の行] } か null
//   fmt     … 「書式を使う」かどうかを返す関数（表の変換だけ。省略すると書式なし）
const ClipOutput = (() => {
  // タブ：ボタンの名前（短く）、マウスを乗せたときの正式な名前、アイコン（SVG で直接描く。文字の色に合わせて色が変わる）
  const ICON = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const TABS = {
    md:   { label: 'Markdown', title: 'Markdown（ブログの下書き・Wiki・GitHub）',
            icon: ICON('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 15V9l2.5 3L11 9v6"/><path d="M16 9v6m-2.5-2.5L16 15l2.5-2.5"/>') },
    html: { label: 'HTML', title: 'HTML（WordPress・メール・Wiki に貼る）',
            icon: ICON('<path d="M8 7l-5 5 5 5"/><path d="M16 7l5 5-5 5"/><path d="M14 4l-4 16"/>') },
    text: { label: 'テキスト', title: 'テキスト（タブ区切り。Excel に貼り戻す）',
            icon: ICON('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h6"/>') },
    csv:  { label: 'CSV', title: 'CSV（ファイルとして渡す・ほかのシステムに取り込む）',
            icon: ICON('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.5h18M3 15h18M9 4v16M15 4v16"/>') },
    art:  { label: '罫線', title: 'テキストアート（罫線の表。メール・チャット・Redmine に貼る）',
            icon: ICON('<path d="M3 4h18v16H3z" stroke-dasharray="2 2"/><path d="M3 10h18M12 4v16" stroke-dasharray="2 2"/>') },
    svg:  { label: 'SVG', title: 'SVG（表の図。ブログにスクリーンショットの代わりに貼る）',
            icon: ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="M21 16l-5-5-9 9"/>') },
  };
  // 保存できる形式。CSV は Excel でそのまま開いても文字化けしないよう、UTF-8 の BOM を付け、改行を CRLF にする
  const SAVE = {
    html: { label: '保存（.html）', file: 'table.html', type: 'text/html', body: s => `<!doctype html>\n<html lang="ja">\n<head><meta charset="utf-8"><title>table</title></head>\n<body>\n${s}\n</body>\n</html>\n` },
    svg:  { label: '保存（.svg）',  file: 'table.svg',  type: 'image/svg+xml', body: s => s },
    csv:  { label: '保存（.csv）',  file: 'table.csv',  type: 'text/csv', body: s => '\uFEFF' + s.replace(/\r?\n/g, '\r\n') + '\r\n' },
  };

  function create(root, cfg){
    const formats = cfg.formats, source = cfg.source, fmt = cfg.fmt || (() => false);
    let mode = formats[0];
    root.innerHTML = `
      <div class="ct-head"><span class="ct-title">2. 結果</span></div>
      <div class="ct-tabs" style="--ct-tab-count:${formats.length}">${formats.map(f =>
        `<button type="button" data-mode="${f}" title="${TABS[f].title}">${TABS[f].icon}<span>${TABS[f].label}</span></button>`).join('')}</div>
      <div class="ct-row" style="margin-top:0;margin-bottom:8px">
        <label class="ct-art-opts" hidden>罫線 <select class="ct-art-style">
          <option value="full">罫線・全角（日本語フォント向け：メール、Excel、メモ帳）</option>
          <option value="half">罫線・半角（英語フォント向け：VS Code、ターミナル）</option>
          <option value="ascii">ASCII（+ - |。どこでもずれない）</option>
        </select></label>
        <label class="ct-csv-opts" hidden title="外すと、カンマ・&quot;・改行を含むセルだけを囲む（CSV の標準の最小限の書き方）"><input type="checkbox" class="ct-csv-quote" checked> すべてのセルを " で囲む</label>
        <label><input type="checkbox" class="ct-header" checked> 1行目を見出しにする</label>
        <button type="button" class="ct-copy" disabled>コピー</button>
        <button type="button" class="ct-save" hidden>保存</button>
      </div>
      <textarea class="ct-out" placeholder="ここに結果が出ます" spellcheck="false"></textarea>
      <div class="ct-preview"></div>`;
    const q = s => root.querySelector(s);
    const el = {
      tabs: q('.ct-tabs'), artOpts: q('.ct-art-opts'), artStyle: q('.ct-art-style'), header: q('.ct-header'),
      csvOpts: q('.ct-csv-opts'), csvQuote: q('.ct-csv-quote'),
      copy: q('.ct-copy'), save: q('.ct-save'), out: q('.ct-out'), preview: q('.ct-preview'),
    };
    const opts = () => ({ header: el.header.checked, fmt: fmt(), artStyle: el.artStyle.value, csvQuoteAll: el.csvQuote.checked });

    el.tabs.querySelectorAll('button').forEach(b => b.onclick = () => { mode = b.dataset.mode; render(); });
    el.artStyle.onchange = render;
    el.csvQuote.onchange = render;
    el.header.onchange = render;
    el.copy.onclick = async () => {
      await navigator.clipboard.writeText(el.out.value);
      el.copy.textContent = 'コピーしました'; setTimeout(() => el.copy.textContent = 'コピー', 1500);
    };
    // HTML・SVG・CSV をファイルとして保存（ブログのメディアにアップロードする、Excel で開く、など）
    el.save.onclick = () => {
      const s = SAVE[mode];
      if (!s) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([s.body(el.out.value)], { type: s.type }));
      a.download = s.file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    function render(){
      el.tabs.querySelectorAll('button').forEach(b => b.classList.toggle('ct-on', b.dataset.mode === mode));
      const art = mode === 'art';
      el.artOpts.hidden = !art;
      el.csvOpts.hidden = mode !== 'csv';
      el.save.hidden = !SAVE[mode];
      if (SAVE[mode]) el.save.textContent = SAVE[mode].label;
      // テキストアートは、半角と全角がぴったり1対2の日本語の等幅フォント（MS ゴシック）で見せる。
      // 英語のフォントに日本語が混ざると、全角が半角2文字分の幅にならずにずれて見えるため。罫線・半角は英語のフォントで見る前提なので Consolas
      el.out.style.fontFamily = art ? (el.artStyle.value === 'half' ? 'Consolas,"BIZ UDGothic",monospace' : '"MS Gothic","ＭＳ ゴシック","BIZ UDGothic",monospace') : '';
      el.out.wrap = art ? 'off' : 'soft';   // 折り返すと罫線が崩れて見えるので、横スクロールにする

      const src = source();
      let out = '', prev = '';
      if (src && src.grid) {
        const o = opts(), g = src.grid;
        if (mode === 'md') { const r = ClipFormats.toMarkdown(g, o); out = r.md; prev = r.html; }
        else if (mode === 'html') { out = ClipFormats.toHtml(g, o); prev = out; }
        else if (mode === 'text') out = ClipFormats.toText(g);
        else if (mode === 'csv') out = ClipFormats.toCsv(g, o);
        else if (mode === 'art') out = ClipFormats.toArt(g, o);
        else if (mode === 'svg') { out = ClipFormats.toSvg(g, o); prev = out; }
      } else if (src && src.lines) {
        // 表ではない文字（OCR で表にならなかったとき）
        if (mode === 'md') out = ClipFormats.linesToMarkdown(src.lines);
        else if (mode === 'html') { out = ClipFormats.linesToHtml(src.lines); prev = out; }
        else out = src.lines.join('\n');
      }
      el.out.value = out;
      el.preview.innerHTML = prev;
      el.copy.disabled = !out;
    }

    render();
    return { render, out: el.out };
  }

  return { create };
})();

// clip-tools の共通の部品：貼り付けをツールが受け取ってよいか。
// ブログに組み込んだとき、検索欄やコメント欄など「ツールの外の入力欄」に貼り付けたものは横取りしない
const ClipPaste = {
  isForeignInput(target, root){
    if (!target || root.contains(target)) return false;
    return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
  },
};
