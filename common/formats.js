// https://github.com/oha-yo/clip-tools
// clip-tools の共通の部品：表（2次元の配列）を各形式に変換する。
// 表の変換（table）と画像の文字読み取り（ocr）の両方で使う。画面には触らず、設定は opts で受け取る。
//
// 表のセルは、文字だけ（'abc'）か、書式付きのオブジェクト（{ t: 文字, b: 太字, s: 取り消し線, bg: 背景色, fg: 文字の色 }）。
// opts = { header: 1行目を見出しにするか, fmt: 書式を使うか, artStyle: 'full' | 'half' | 'ascii' }
const ClipFormats = (() => {
  const textOf = c => typeof c === 'string' ? c : c.t;
  const obj = c => typeof c === 'string' ? { t: c } : c;
  const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escMd = s => s.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const isWhite = c => /^(white|#fff|#ffffff)$/i.test(c || '');

  // ---------- Markdown ----------
  // 見出しの行は Markdown でも太字で表示されるので、太字の印は付けない
  function mdText(c, isHead, opts){
    const o = obj(c);
    let t = o.t;
    if (!t || !opts.fmt) return t;
    if (o.b && !isHead) t = `**${t}**`;
    if (o.s) t = `~~${t}~~`;
    return t;
  }
  // 戻り値：{ md: Markdown の文字列, html: プレビュー用の HTML }
  function toMarkdown(grid, opts){
    const n = grid[0].length;
    const head = opts.header ? grid[0].map(c => mdText(c, true, opts)) : Array.from({ length: n }, (_, i) => `列${i + 1}`);
    const body = (opts.header ? grid.slice(1) : grid).map(r => r.map(c => mdText(c, false, opts)));
    const md = [`| ${head.map(escMd).join(' | ')} |`, `|${' --- |'.repeat(n)}`, ...body.map(l => `| ${l.map(escMd).join(' | ')} |`)].join('\n');
    const cell = v => escHtml(v).replace(/\n/g, '<br>');
    const html = '<table><tr>' + head.map(h => `<th>${cell(h)}</th>`).join('') + '</tr>' +
      body.map(l => '<tr>' + l.map(v => `<td>${cell(v)}</td>`).join('') + '</tr>').join('') + '</table>';
    return { md, html };
  }

  // ---------- HTML（WordPress・メール・Wiki に貼れるきれいな表） ----------
  // Excel の HTML は飾り（mso-... など）だらけなので、中身と最低限の見た目だけの表にする。
  // 見た目は style 属性で直接書く（メールや WordPress では <style> が効かないことが多いため）
  function toHtml(grid, opts){
    const base = 'border:1px solid #bfbfbf;padding:4px 8px;vertical-align:top';
    const td = (c, head) => {
      const o = obj(c);
      let inner = escHtml(o.t).replace(/\n/g, '<br>');
      if (opts.fmt && o.b && !head && inner) inner = `<strong>${inner}</strong>`;
      if (opts.fmt && o.s && inner) inner = `<s>${inner}</s>`;
      let style = base + (head ? ';text-align:left' : '');
      if (opts.fmt && o.bg) style += `;background:${o.bg}`;
      else if (head) style += ';background:#f2f2f2';
      // 背景色が取れずに白い文字だけ残ると見えなくなるので、そのときは文字の色を付けない
      if (opts.fmt && o.fg && (o.bg || !isWhite(o.fg))) style += `;color:${o.fg}`;
      const tag = head ? 'th' : 'td';
      return `<${tag} style="${style}">${inner}</${tag}>`;
    };
    const row = (r, head) => '    <tr>' + r.map(c => td(c, head)).join('') + '</tr>';
    const lines = ['<table style="border-collapse:collapse">'];
    if (opts.header) lines.push('  <thead>', row(grid[0], true), '  </thead>');
    lines.push('  <tbody>', ...(opts.header ? grid.slice(1) : grid).map(r => row(r, false)), '  </tbody>', '</table>');
    return lines.join('\n');
  }

  // ---------- テキスト（タブ区切り） ----------
  // Excel に貼り戻せるよう、タブ・改行・" を含むセルは "..." で囲む（Excel のコピーと同じ形式）
  function toText(grid){
    return grid.map(r => r.map(c => {
      const t = textOf(c);
      return /[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    }).join('\t')).join('\n');
  }

  // ---------- CSV ----------
  // 区切りはカンマ。" は "" にする（CSV の標準の書き方：RFC 4180）。
  // opts.csvQuoteAll が true ならすべてのセルを "..." で囲み、false ならカンマ・" ・改行を含むセルだけ囲む
  function toCsv(grid, opts = {}){
    return grid.map(r => r.map(c => {
      const t = textOf(c);
      return opts.csvQuoteAll || /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    }).join(',')).join('\n');
  }

  // ---------- テキストアート（罫線の表） ----------
  // 表示の幅（半角＝1、全角＝2）。罫線の文字は、日本語フォントでは全角になるので boxWide のときは 2 と数える
  function dispWidth(s, boxWide){
    let w = 0;
    for (const ch of s) {
      const c = ch.codePointAt(0);
      const wide = (c >= 0x1100 && c <= 0x115F) || (c >= 0x2E80 && c <= 0xA4CF) || (c >= 0xAC00 && c <= 0xD7A3) ||
                   (c >= 0xF900 && c <= 0xFAFF) || (c >= 0xFE30 && c <= 0xFE4F) || (c >= 0xFF00 && c <= 0xFF60) ||
                   (c >= 0xFFE0 && c <= 0xFFE6) || c >= 0x1F300 || (boxWide && c >= 0x2500 && c <= 0x257F);
      w += wide ? 2 : 1;
    }
    return w;
  }
  const ART_STYLES = {
    full:  { h: '─', v: '│', tl: '┌', tm: '┬', tr: '┐', ml: '├', mm: '┼', mr: '┤', bl: '└', bm: '┴', br: '┘', wide: true },
    half:  { h: '─', v: '│', tl: '┌', tm: '┬', tr: '┐', ml: '├', mm: '┼', mr: '┤', bl: '└', bm: '┴', br: '┘', wide: false },
    ascii: { h: '-', v: '|', tl: '+', tm: '+', tr: '+', ml: '+', mm: '+', mr: '+', bl: '+', bm: '+', br: '+', wide: false },
  };
  function toArt(grid, opts){
    const st = ART_STYLES[opts.artStyle] || ART_STYLES.ascii;
    const cells = grid.map(r => r.map(c => textOf(c).split('\n')));   // セル内の改行は、行の中で複数行にする
    const n = grid[0].length;
    const unit = st.wide ? 2 : 1;                                     // 罫線1文字の幅
    // 列ごとの中身の幅（左右の余白1つずつを含む）。全角罫線では罫線1文字＝2なので、偶数にそろえる
    const widths = Array.from({ length: n }, (_, i) => {
      const w = Math.max(...cells.map(r => Math.max(...r[i].map(l => dispWidth(l, st.wide))))) + 2;
      return Math.ceil(w / unit) * unit;
    });
    const line = (l, m, r) => l + widths.map(w => st.h.repeat(w / unit)).join(m) + r;
    const rowLines = r => {
      const height = Math.max(...r.map(c => c.length));
      return Array.from({ length: height }, (_, k) =>
        st.v + r.map((c, i) => { const t = c[k] || ''; return ' ' + t + ' '.repeat(widths[i] - 1 - dispWidth(t, st.wide)); }).join(st.v) + st.v);
    };
    const out = [line(st.tl, st.tm, st.tr)];
    cells.forEach((r, i) => {
      out.push(...rowLines(r));
      if (i === 0 && opts.header && cells.length > 1) out.push(line(st.ml, st.mm, st.mr));   // 見出しの下に区切り線
    });
    out.push(line(st.bl, st.bm, st.br));
    return out.join('\n');
  }

  // ---------- SVG（ブログなどに貼れる表の図） ----------
  const SVG_FONT = '"Yu Gothic UI","Meiryo",sans-serif';
  const xmlEsc = s => escHtml(s).replace(/"/g, '&quot;');
  let measureCtx = null;
  function textW(s, bold, size){
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    measureCtx.font = `${bold ? 'bold ' : ''}${size}px ${SVG_FONT}`;
    return measureCtx.measureText(s).width;
  }
  function toSvg(grid, opts){
    const size = 14, lineH = 20, padX = 8, padY = 6, border = '#BFBFBF';
    const cell = (c, r) => {
      const o = obj(c);
      const head = opts.header && r === 0;
      // Excel の色があればそれを使い、なければ見出しだけ薄い青にする
      const bg = (opts.fmt && o.bg) || (head ? '#DDEBF7' : '#FFFFFF');
      let fg = (opts.fmt && o.fg) || '#222222';
      if (!(opts.fmt && o.bg) && isWhite(fg)) fg = '#222222';   // 背景色が取れず白い文字だけ残ると見えなくなるので黒に戻す
      return { lines: o.t.split('\n'), b: head || (opts.fmt && o.b), s: opts.fmt && o.s, bg, fg };
    };
    const cells = grid.map((row, r) => row.map(c => cell(c, r)));
    const n = grid[0].length;
    // 列の幅は、その列で一番長い行の幅。他の環境のフォント（Mac・iPhone には Yu Gothic UI がない）で少し広がっても切れないよう、8% の余裕を足す
    const widths = Array.from({ length: n }, (_, i) =>
      Math.ceil(Math.max(...cells.map(r => Math.max(...r[i].lines.map(l => textW(l, r[i].b, size))))) * 1.08) + padX * 2);
    const heights = cells.map(r => Math.max(...r.map(c => c.lines.length)) * lineH + padY * 2);
    const W = widths.reduce((a, b) => a + b, 0) + 1, H = heights.reduce((a, b) => a + b, 0) + 1;
    const out = [];
    let y = 0.5;
    cells.forEach((r, ri) => {
      let x = 0.5;
      r.forEach((c, ci) => {
        out.push(`<rect x="${x}" y="${y}" width="${widths[ci]}" height="${heights[ri]}" fill="${c.bg}" stroke="${border}"/>`);
        c.lines.forEach((l, k) => {
          if (!l) return;
          const attrs = `x="${x + padX}" y="${y + padY + lineH * k + lineH * 0.72}" font-size="${size}" fill="${c.fg}"` +
            (c.b ? ' font-weight="bold"' : '') + (c.s ? ' text-decoration="line-through"' : '');
          out.push(`<text ${attrs}>${xmlEsc(l)}</text>`);
        });
        x += widths[ci];
      });
      y += heights[ri];
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="max-width:100%;height:auto" font-family='${SVG_FONT}'>\n` +
      out.join('\n') + '\n</svg>';
  }

  // ---------- 表ではない文字（OCR で表にならなかったとき） ----------
  const BULLET = /^[・●○■□◆◇▪\-*]\s*/;
  const linesToMarkdown = lines => lines.map(t => BULLET.test(t) ? '- ' + t.replace(BULLET, '') : t).join('\n');
  const linesToHtml = lines => lines.map(t => `<p>${escHtml(t)}</p>`).join('\n');

  return { textOf, escHtml, toMarkdown, toHtml, toText, toCsv, toArt, toSvg, linesToMarkdown, linesToHtml };
})();
