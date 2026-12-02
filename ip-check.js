// https://github.com/oha-yo/clip-tools
// clip-tools：サブネット計算（CIDR 表記から機器に付けられる範囲を出す）とグローバル IP の判定。箱の data-part で、どちらの欄を出すかを選ぶ
// 置き方：<div class="clip-tool" data-tool="ip-check" data-part="range"></div>（または data-part="check"）のあとで、ip-check.js を読み込む。画面の部品はこの JS が箱の中に作る。
// 言葉は記事「サブネットマスクとは」（oha-yo.com）にそろえている（ネットワークアドレス・ブロードキャストアドレス・機器に付けられる数）。
// 入力はブラウザの中だけで計算し、どこにも送らない。
(() => {
  const BITS = { 4: 32, 6: 128 };

  // ---------------------------------------------------------------
  // 特別な用途のアドレスの一覧（IANA の IPv4 / IPv6 Special-Purpose Address Registry と RFC 6890 をもとに、よく出会うものを載せた）。
  // global：インターネットでふつうに使われる（グローバル）範囲かどうか
  // 一覧にないアドレスは、IPv4 ならグローバル、IPv6 なら 2000::/3 の中だけグローバル（外は未割り当て）とする
  // ---------------------------------------------------------------
  const SPECIAL = [
    ['0.0.0.0/8', '「このネットワーク」（起動直後に送信元として使う）', 'RFC 791'],
    ['0.0.0.0/32', '未指定のアドレス（「どれでもよい」「まだない」の意味）', 'RFC 1122'],
    ['10.0.0.0/8', 'プライベート IP', 'RFC 1918'],
    ['100.64.0.0/10', '共有アドレス（携帯回線などのキャリアグレード NAT 用）', 'RFC 6598'],
    ['127.0.0.0/8', 'ループバック（自分自身）', 'RFC 1122'],
    ['169.254.0.0/16', 'リンクローカル（DHCP で取れなかったときの自動の割り当て、AWS のメタデータなど）', 'RFC 3927'],
    ['172.16.0.0/12', 'プライベート IP', 'RFC 1918'],
    ['192.0.0.0/24', 'IETF のプロトコル用', 'RFC 6890'],
    ['192.0.2.0/24', '説明書・ドキュメント用（TEST-NET-1）', 'RFC 5737'],
    ['192.88.99.0/24', '6to4 リレー用（廃止）', 'RFC 7526'],
    ['192.168.0.0/16', 'プライベート IP', 'RFC 1918'],
    ['198.18.0.0/15', '機器の性能試験用', 'RFC 2544'],
    ['198.51.100.0/24', '説明書・ドキュメント用（TEST-NET-2）', 'RFC 5737'],
    ['203.0.113.0/24', '説明書・ドキュメント用（TEST-NET-3）', 'RFC 5737'],
    ['224.0.0.0/4', 'マルチキャスト（グループへの一斉送信の宛先）', 'RFC 5771'],
    ['240.0.0.0/4', '予約（将来のため）', 'RFC 1112'],
    ['255.255.255.255/32', 'ブロードキャスト（同じネットワークの全員）', 'RFC 919'],

    ['::/128', '未指定のアドレス', 'RFC 4291'],
    ['::1/128', 'ループバック（自分自身）', 'RFC 4291'],
    ['::ffff:0:0/96', 'IPv4 射影アドレス', 'RFC 4291'],
    ['64:ff9b::/96', 'NAT64 の変換用', 'RFC 6052', true],
    ['64:ff9b:1::/48', 'NAT64 の変換用（組織の中だけ）', 'RFC 8215'],
    ['100::/64', '破棄用（届かないようにする宛先）', 'RFC 6666'],
    ['2001::/23', 'IETF のプロトコル用', 'RFC 2928'],
    ['2001::/32', 'Teredo（IPv4 の上で IPv6 を通すしくみ）', 'RFC 4380'],
    ['2001:db8::/32', '説明書・ドキュメント用', 'RFC 3849'],
    ['2002::/16', '6to4（IPv4 の上で IPv6 を通すしくみ）', 'RFC 3056'],
    ['3fff::/20', '説明書・ドキュメント用', 'RFC 9637'],
    ['5f00::/16', 'SRv6 の識別子用', 'RFC 9602'],
    ['fc00::/7', 'ユニークローカル（IPv6 のプライベート IP）', 'RFC 4193'],
    ['fe80::/10', 'リンクローカル（同じネットワークの中だけ）', 'RFC 4291'],
    ['fec0::/10', 'サイトローカル（廃止）', 'RFC 3879'],
    ['ff00::/8', 'マルチキャスト（グループへの一斉送信の宛先）', 'RFC 4291'],
  ].map(([cidr, name, rfc, global = false]) => {
    const p = parseInput(cidr);
    return { ver: p.ver, net: p.addr, prefix: p.prefix, cidr, name, rfc, global };
  });

  const EMBEDS_V4 = new Set(['::ffff:0:0/96', '64:ff9b::/96']);   // 後ろの 32 ビットに IPv4 を入れて使う範囲
  const V6_GLOBAL = parseInput('2000::/3');   // IPv6 のグローバルユニキャスト

  // ---------------------------------------------------------------
  // 読み取り
  // ---------------------------------------------------------------
  function fail(msg){ throw new Error(msg); }

  function parseV4(s){
    const parts = s.split('.');
    if (parts.length !== 4) fail('IPv4 は「.」で区切った 4 つの数で書きます（例：192.168.1.10）');
    let n = 0n;
    for (const p of parts){
      if (!/^\d{1,3}$/.test(p)) fail(`「${p}」は 0〜255 の数ではありません`);
      if (p.length > 1 && p[0] === '0') fail(`「${p}」のように先頭に 0 のある数は、8 進数と読む道具もあり紛らわしいので受け付けません`);
      const v = Number(p);
      if (v > 255) fail(`「${p}」は 255 より大きい数です`);
      n = (n << 8n) | BigInt(v);
    }
    return n;
  }

  function parseV6(s){
    s = s.toLowerCase().replace(/%.*$/, '');   // fe80::1%eth0 のゾーン（インターフェースの名前）は外す
    let tail4 = null;
    const lastColon = s.lastIndexOf(':');
    if (s.includes('.')){                      // ::ffff:192.0.2.1 のように、最後が IPv4 の書き方
      tail4 = parseV4(s.slice(lastColon + 1));
      s = s.slice(0, lastColon + 1) + '0:0';
      if (s.endsWith(':::0:0')) fail('IPv6 の書き方が正しくありません');
    }
    const halves = s.split('::');
    if (halves.length > 2) fail('IPv6 の「::」は 1 か所にしか使えません');
    const toGroups = h => h === '' ? [] : h.split(':');
    const head = toGroups(halves[0]), back = halves.length === 2 ? toGroups(halves[1]) : [];
    for (const g of [...head, ...back]) if (!/^[0-9a-f]{1,4}$/.test(g)) fail(`「${g}」は IPv6 の区切り（16 進数 1〜4 けた）ではありません`);
    let groups;
    if (halves.length === 2){
      if (head.length + back.length > 7) fail('IPv6 の区切りが多すぎます（「::」を使うときは 7 つまで）');
      groups = [...head, ...Array(8 - head.length - back.length).fill('0'), ...back];
    } else {
      if (head.length !== 8) fail('IPv6 は「:」で区切った 8 つの区切りで書きます（「::」で 0 の続きを省けます）');
      groups = head;
    }
    let n = 0n;
    for (const g of groups) n = (n << 16n) | BigInt(parseInt(g, 16));
    if (tail4 !== null) n = (n >> 32n << 32n) | tail4;
    return n;
  }

  // 「192.168.1.0/24」「192.168.1.0 255.255.255.0」「192.168.1.0/255.255.255.0」「2001:db8::/32」「192.168.1.10」を読む
  function parseInput(text){
    let s = String(text).trim();
    if (!s) fail('入力がありません');
    const m = s.match(/^\[?([^\s\/\]]+)\]?(?:\s*\/\s*|\s+)?(\S+)?$/);
    if (!m) fail('読み取れない書き方です（例：192.168.1.0/24）');
    const [, a, len] = m;
    const ver = a.includes(':') ? 6 : 4;
    const bits = BITS[ver];
    const addr = ver === 4 ? parseV4(a) : parseV6(a);
    let prefix = null;
    if (len !== undefined){
      if (/^\d{1,3}$/.test(len)){
        prefix = Number(len);
        if (prefix > bits) fail(`IPv${ver} のプレフィックス長は 0〜${bits} です`);
      } else if (ver === 4 && len.includes('.')){
        const mask = parseV4(len);
        prefix = maskToPrefix(mask);
        if (prefix === null) fail(`サブネットマスク ${len} は、1 が前に続けて並ぶ形になっていません`);
      } else fail(`「/」の後ろの「${len}」が読めません（例：/24 や 255.255.255.0）`);
    }
    return { ver, bits, addr, prefix };
  }

  function maskToPrefix(mask){
    const b = mask.toString(2).padStart(32, '0');
    return /^1*0*$/.test(b) ? b.indexOf('0') === -1 ? 32 : b.indexOf('0') : null;
  }

  // ---------------------------------------------------------------
  // 計算
  // ---------------------------------------------------------------
  const allOnes = bits => (1n << BigInt(bits)) - 1n;
  const maskOf = (bits, prefix) => allOnes(bits) ^ allOnes(bits - prefix);   // 前から prefix ビットが 1
  const inRange = (ver, n, e) => e.ver === ver && (n & maskOf(BITS[ver], e.prefix)) === e.net;

  function range(p){
    const mask = maskOf(p.bits, p.prefix);
    const net = p.addr & mask;
    return { mask, net, last: net | (allOnes(p.bits) ^ mask), size: 1n << BigInt(p.bits - p.prefix), hostBits: (p.addr & ~mask) !== 0n };
  }

  // 1 つのアドレスの種類。{ global: true/false, name, rfc, cidr }
  function classifyAddr(ver, n){
    const hit = SPECIAL.filter(e => inRange(ver, n, e)).sort((a, b) => b.prefix - a.prefix)[0];
    if (hit && EMBEDS_V4.has(hit.cidr)){
      const v4 = n & allOnes(32), inner = classifyAddr(4, v4);
      return { ...inner, name: `${hit.name}（中の IPv4 ${fmt(4, v4)}：${inner.name}）`, rfc: hit.rfc, cidr: hit.cidr };
    }
    if (hit) return hit;
    if (ver === 4) return { global: true, name: 'グローバル IP' };
    if (inRange(6, n, { ver: 6, net: V6_GLOBAL.addr, prefix: 3 })) return { global: true, name: 'グローバル IP（グローバルユニキャスト）', cidr: '2000::/3' };
    return { global: false, name: '予約（まだどこにも割り当てられていない範囲）', rfc: 'RFC 4291' };
  }

  // 範囲（CIDR）の種類。範囲が丸ごと 1 つの種類に入るか、いろいろ混ざるか
  function classifyRange(p){
    const r = range(p);
    if (p.prefix === p.bits) return classifyAddr(p.ver, r.net);
    const outer = SPECIAL.filter(e => e.ver === p.ver && e.prefix <= p.prefix && inRange(p.ver, r.net, e)).sort((a, b) => b.prefix - a.prefix)[0];
    const inner = SPECIAL.filter(e => e.ver === p.ver && e.prefix > p.prefix && (e.net & r.mask) === r.net);
    if (outer && EMBEDS_V4.has(outer.cidr)){
      // 中の IPv4 の範囲として調べる
      const p4 = { ver: 4, bits: 32, addr: r.net & allOnes(32), prefix: p.prefix - 96 };
      const c4 = classifyRange(p4);
      return { ...c4, name: `${outer.name}（中の IPv4 ${fmt(4, p4.addr)}/${p4.prefix}：${c4.name}）`, rfc: outer.rfc, cidr: outer.cidr };
    }
    if (outer) return outer;   // 範囲が丸ごと 1 つの特別な範囲に入る（10.0.0.0/16 → プライベート IP など）
    if (inner.length){
      const names = [...new Set(inner.map(e => e.name))];
      return { global: 'mixed', name: `グローバル IP と、そうでない範囲（${names.slice(0, 4).join('、')}${names.length > 4 ? ' など' : ''}）が混ざっています` };
    }
    if (p.ver === 4) return { global: true, name: 'グローバル IP' };
    if (p.prefix >= 3 && (r.net >> 125n) === 1n) return { global: true, name: 'グローバル IP（グローバルユニキャスト）', cidr: '2000::/3' };
    if (p.prefix < 3) return { global: 'mixed', name: 'グローバル IP と、そうでない範囲が混ざっています' };
    return { global: false, name: '予約（まだどこにも割り当てられていない範囲）', rfc: 'RFC 4291' };
  }

  // 機器に付けられる範囲
  function usable(p){
    const r = range(p), host = p.bits - p.prefix;
    if (host === 0) return { from: r.net, to: r.net, count: 1n, note: `1 つの IP アドレスだけを表します（ファイアウォールなどで「この 1 台だけ」を指すときに使います）` };
    if (host === 1) return { from: r.net, to: r.last, count: 2n, note: p.ver === 4
      ? '/31 は 2 台をつなぐ線の専用で、ネットワークアドレスとブロードキャストアドレスがなく、2 つとも機器に付けられます（RFC 3021）'
      : '/127 は 2 台をつなぐ線の専用で、2 つとも機器に付けられます（RFC 6164）' };
    if (p.ver === 4) return { from: r.net + 1n, to: r.last - 1n, count: r.size - 2n, note: '最初（ネットワークアドレス）と最後（ブロードキャストアドレス）は特別な用途に使うので、機器には付けられません' };
    return { from: r.net + 1n, to: r.last, count: r.size - 1n, note: 'IPv6 にブロードキャストアドレスはありません。最初のアドレス（ホスト部がすべて 0）はルーター用（サブネットルーター エニーキャスト）なので、機器には 2 つ目から付けるのが一般的です' };
  }

  // ---------------------------------------------------------------
  // 書き出し
  // ---------------------------------------------------------------
  function fmt(ver, n){
    if (ver === 4) return [24n, 16n, 8n, 0n].map(s => String((n >> s) & 255n)).join('.');
    if (n >> 32n === 0xffffn) return `::ffff:${fmt(4, n & allOnes(32))}`;   // IPv4 射影アドレスは後ろを IPv4 の形で書く（RFC 5952）
    const g = [];
    for (let i = 7; i >= 0; i--) g.push(Number((n >> BigInt(i * 16)) & 0xffffn));
    // いちばん長い 0 の続き（2 つ以上）を「::」にする（RFC 5952）
    let best = -1, bestLen = 1;
    for (let i = 0; i < 8; ){
      if (g[i] !== 0){ i++; continue; }
      let j = i; while (j < 8 && g[j] === 0) j++;
      if (j - i > bestLen){ best = i; bestLen = j - i; }
      i = j;
    }
    const hex = a => a.map(x => x.toString(16)).join(':');
    return best < 0 ? hex(g) : `${hex(g.slice(0, best))}::${hex(g.slice(best + bestLen))}`;
  }

  // 2 進数。8 ビットごとに「.」、ネットワーク部とホスト部の境目に「|」（記事の書き方と同じ）
  function binary(n, prefix){
    const b = n.toString(2).padStart(32, '0');
    let out = '';
    for (let i = 0; i < 32; i++){
      if (i > 0 && i === prefix) out += '|';
      else if (i > 0 && i % 8 === 0) out += '.';
      out += b[i];
    }
    return out;
  }

  function count(n){
    const s = n.toLocaleString('ja-JP');
    if (n < 1n << 32n) return `${s} 個`;
    const pow = n.toString(2).length - 1;
    return (1n << BigInt(pow)) === n ? `2 の ${pow} 乗 ＝ ${s} 個` : `${s} 個`;
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function badge(c){
    if (c.global === true) return '<span class="ct-ip-badge ct-ip-global">グローバル IP</span>';
    if (c.global === 'mixed') return '<span class="ct-ip-badge ct-ip-mixed">混在</span>';
    return '<span class="ct-ip-badge ct-ip-local">グローバル IP ではない</span>';
  }
  const kind = c => `${esc(c.name)}${c.cidr || c.rfc ? `<span class="ct-ip-src">${[c.cidr, c.rfc].filter(Boolean).map(esc).join('・')}</span>` : ''}`;

  // ---------------------------------------------------------------
  // 画面
  // ---------------------------------------------------------------
  // 箱の書き方：
  //   data-part="range" … CIDR 表記から範囲を出す欄だけ（サブネット計算のページ）
  //   data-part="check" … グローバル IP かどうか調べる欄だけ（グローバル IP の判定のページ）
  //   書かない          … 両方を左右に並べる
  //   data-check-url / data-range-url … もう片方のページの URL（書くと、案内のリンクを出す）
  function init(root){
    const part = root.dataset.part, checkUrl = root.dataset.checkUrl, rangeUrl = root.dataset.rangeUrl;
    const link = (url, text) => url ? `<a href="${esc(url)}">${text}</a>` : text;
    const rangeCard = `
        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">CIDR 表記から範囲を出す</span></div>
          <input type="text" class="ct-ip-input ct-ip-cidr" placeholder="例：192.168.1.0/24" spellcheck="false" autocomplete="off" aria-label="CIDR 表記">
          <div class="ct-note">192.168.1.0/24、192.168.1.0 255.255.255.0（サブネットマスク）、2001:db8::/64 などの書き方で入力します</div>
          <div class="ct-ip-out ct-ip-cidr-out"></div>
          ${part === 'range' && checkUrl ? `<div class="ct-note">いくつもの IP アドレスがグローバル IP かどうかをまとめて調べるときは、${link(checkUrl, 'グローバル IP の判定')}へ</div>` : ''}
        </section>`;
    const checkCard = `
        <section class="ct-card">
          <div class="ct-head"><span class="ct-title">グローバル IP かどうか調べる</span></div>
          <textarea class="ct-ip-input ct-ip-list" rows="5" placeholder="例：&#10;8.8.8.8&#10;192.168.1.10&#10;100.64.0.1&#10;2001:db8::1" spellcheck="false" aria-label="調べる IP アドレス"></textarea>
          <div class="ct-note">1 行に 1 つ（空白・カンマで区切って並べても可）。CIDR 表記の範囲も調べられます</div>
          <div class="ct-ip-out ct-ip-list-out"></div>
          <div class="ct-note">判定は、IANA の特別な用途のアドレスの一覧（RFC 6890 など）によります。そのアドレスが実際にどの組織に割り当てられているか（whois）は調べません</div>
          ${part === 'check' && rangeUrl ? `<div class="ct-note">機器に付けられる範囲（from 〜 to）やブロードキャストアドレスを出すときは、${link(rangeUrl, 'サブネット計算')}へ</div>` : ''}
        </section>`;
    root.innerHTML = part === 'range' ? rangeCard : part === 'check' ? checkCard : `<div class="ct-grid">${rangeCard}${checkCard}</div>`;

    const cidrIn = root.querySelector('.ct-ip-cidr'), cidrOut = root.querySelector('.ct-ip-cidr-out');
    const listIn = root.querySelector('.ct-ip-list'), listOut = root.querySelector('.ct-ip-list-out');

    function showRange(){
      const text = cidrIn.value.trim();
      if (!text){ cidrOut.innerHTML = ''; return; }
      let p;
      try { p = parseInput(text); } catch (e){ cidrOut.innerHTML = `<div class="ct-ip-err">${esc(e.message)}</div>`; return; }
      if (p.prefix === null){
        const withIp = checkUrl && `${checkUrl}${checkUrl.includes('?') ? '&' : '?'}ip=${encodeURIComponent(text)}`;
        const where = part === 'range' ? link(withIp, 'グローバル IP の判定') : '右の「グローバル IP かどうか調べる」';
        cidrOut.innerHTML = `<div class="ct-ip-err">/24 のようにプレフィックス長（またはサブネットマスク）を付けてください。1 つの IP アドレスの種類は、${where}で調べられます</div>`;
        return;
      }
      const r = range(p), u = usable(p), c = classifyRange(p), v4 = p.ver === 4;
      const cidr = `${fmt(p.ver, r.net)}/${p.prefix}`;
      const rangeText = u.from === u.to ? fmt(p.ver, u.from) : `${fmt(p.ver, u.from)} - ${fmt(p.ver, u.to)}`;
      const rows = [
        ['機器に付けられる範囲', `<span class="ct-ip-range">${esc(u.from === u.to ? fmt(p.ver, u.from) : `${fmt(p.ver, u.from)} 〜 ${fmt(p.ver, u.to)}`)}</span> <button type="button" class="ct-ip-copy">コピー</button><div class="ct-ip-sub">${esc(u.note)}</div>`],
        ['機器に付けられる数', esc(count(u.count))],
        ['CIDR 表記', `<code>${esc(cidr)}</code>`],
        ['ネットワークアドレス', `<code>${esc(fmt(p.ver, r.net))}</code>`],
        [v4 ? 'ブロードキャストアドレス' : '最後のアドレス', `<code>${esc(fmt(p.ver, r.last))}</code>`],
        ['アドレスの数', esc(count(r.size))],
        ['プレフィックス長', `/${p.prefix}（ネットワーク部 ${p.prefix} ビット・ホスト部 ${p.bits - p.prefix} ビット）`],
      ];
      if (v4) rows.push(
        ['サブネットマスク', `<code>${fmt(4, r.mask)}</code>`],
        ['ワイルドカードマスク', `<code>${fmt(4, allOnes(32) ^ r.mask)}</code><div class="ct-ip-sub">サブネットマスクの 0 と 1 を入れ替えたもの（Cisco の ACL などで使う）</div>`],
        ['2 進数', `<code class="ct-ip-bin">${binary(p.addr, p.prefix)}　入力<br>${binary(r.mask, p.prefix)}　マスク</code><div class="ct-ip-sub">「|」より左がネットワーク部、右がホスト部</div>`],
      );
      rows.push(['種類', `${badge(c)} ${kind(c)}`]);
      cidrOut.innerHTML =
        (r.hostBits ? `<div class="ct-ip-warn">${esc(text)} はホスト部に値が入っているので、それを含むサブネット <b>${esc(cidr)}</b> として計算しました</div>` : '') +
        `<table class="ct-ip-table"><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>`;
      cidrOut.querySelector('.ct-ip-copy').addEventListener('click', e => copy(e.target, rangeText));
    }

    function showList(){
      const items = listIn.value.split(/[\s,;]+/).filter(Boolean).slice(0, 1000);
      if (!items.length){ listOut.innerHTML = ''; return; }
      const rows = items.map(t => {
        try {
          const p = parseInput(t.replace(/^\[|\]$/g, ''));
          const c = p.prefix === null ? classifyAddr(p.ver, p.addr) : classifyRange(p);
          return `<tr><td><code>${esc(t)}</code></td><td>${badge(c)}<div class="ct-ip-kind">${kind(c)}</div></td></tr>`;
        } catch (e){
          return `<tr><td><code>${esc(t)}</code></td><td><span class="ct-ip-badge ct-ip-bad">読めない</span><div class="ct-ip-kind ct-ip-err">${esc(e.message)}</div></td></tr>`;
        }
      });
      listOut.innerHTML = `<table class="ct-ip-table ct-ip-list-table"><thead><tr><th>入力</th><th>判定</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }

    function copy(btn, text){
      const done = ok => { btn.textContent = ok ? 'コピーしました' : 'コピーできません'; setTimeout(() => { btn.textContent = 'コピー'; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
      else done(false);
    }

    if (cidrIn) cidrIn.addEventListener('input', showRange);
    if (listIn) listIn.addEventListener('input', showList);

    // ?ip=… でリンクされたときは、その値を入れて表示する（記事からのリンク用。例：/tools/subnet-calc/?ip=192.168.1.0/24）
    const q = new URLSearchParams(location.search).get('ip');
    if (q){
      if (cidrIn){ cidrIn.value = q; showRange(); }
      if (listIn){ listIn.value = q; showList(); }
    }
  }

  // 外から試せるようにする（例：ClipIpCheck.check('192.168.1.0/24')）
  globalThis.ClipIpCheck = {
    check(text){
      const p = parseInput(text);
      const c = p.prefix === null ? classifyAddr(p.ver, p.addr) : classifyRange(p);
      const out = { version: p.ver, global: c.global, kind: c.name };
      if (p.prefix !== null){
        const r = range(p), u = usable(p);
        Object.assign(out, { network: `${fmt(p.ver, r.net)}/${p.prefix}`, first: fmt(p.ver, r.net), last: fmt(p.ver, r.last), size: r.size.toString(), usableFrom: fmt(p.ver, u.from), usableTo: fmt(p.ver, u.to), usableCount: u.count.toString() });
        if (p.ver === 4) out.netmask = fmt(4, r.mask);
      } else out.address = fmt(p.ver, p.addr);
      return out;
    },
  };

  if (typeof document === 'undefined') return;   // Node.js での試験用
  const start = () => document.querySelectorAll('.clip-tool[data-tool="ip-check"]').forEach(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
