/* ROMNIFLUX v3 — AI operator (v103): the attached operator.
   Text commands in, studio actions out. It drives the studio through the same
   command path the remote desk uses, plus the lower third and the info ticker,
   so everything it does is exactly what a trained operator would do by hand.
   Nothing airs on its own: it only acts when a command is sent. Voice rides
   on this same core later. */

function findSource(t, env) {
  const srcs = env.sources() || [];
  if (!srcs.length) return null;
  const camNum = t.match(/\b(?:camera|cam|phone)\s*(\d+)/);
  const hymnNum = t.match(/\bhymn\s*(\d+)/);
  for (const s of srcs) {
    const lb = String(s.label || '').toLowerCase();
    const lbNum = lb.match(/(\d+)/);
    if (camNum && /cam|phone/.test(lb) && lbNum && Number(lbNum[1]) === Number(camNum[1])) return s;
    if (hymnNum && (s.type === 'hymn' || /hymn/.test(lb)) && lb.includes(String(hymnNum[1]))) return s;
  }
  const want = [
    [/\bslides?\b|photo show|slideshow/, /slides|photo|slideshow/],
    [/\bscreen\b|\bdesktop\b|laptop screen/, /screen|desktop|laptop/],
    [/\bmedia\b|video|music|song file/, /media|video|music|song/],
    [/\bhymn\b/, /hymn/],
    [/\bbible\b|scripture/, /bible|scripture/],
    [/\bmessage\b|preacher|sermon/, /message|preach|sermon/],
    [/\bcount ?down\b/, /count/],
    [/\b(lower third|third bar|name ?plate)\b/, /lower third|lowerthird|third/],
    [/\bstinger\b|intro video/, /stinger/]
  ];
  for (const [wordRe, labRe] of want) {
    if (wordRe.test(t)) {
      for (const s of srcs) if (labRe.test(String(s.label || '').toLowerCase()) || labRe.test(String(s.type || ''))) return s;
    }
  }
  return null;
}

export function aiRun(rawIn, env) {
  // keep the typed case for anything that goes on air (lower third, ticker);
  // match on a lowercased copy only
  const raw = String(rawIn || '').replace(/[.,!?;]+/g, (c, i, s) => c).trim();
  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const t = norm(raw.replace(/[.,!?;:]+/g, ' '));
  if (!t) return 'Type a command and send it.';
  const say = (s) => { try { env.log('AI: ' + s); } catch (e) {} return s; };

  if (/\b(status|what is on air|whats on air|what.s (on|going)|on air now|report)\b/.test(t)) {
    const st = env.state() || {};
    return say(`on air: ${st.program || 'nothing yet'} · preview: ${st.preview || 'nothing yet'}`);
  }

  if (/\b(ticker|scroll(?:ing)? (?:message|text)|info bar)\b/.test(t)) {
    if (/\b(hide|off|stop|clear|remove|take off)\b/.test(t)) { env.tickerOff(); return say('ticker off'); }
    const m = raw.match(/(?:[Tt]icker|[Ss]croll(?:ing)? (?:[Mm]essage|[Tt]ext)|[Ii]nfo [Bb]ar)\s*(.*)$/);
    const text = m && m[1] ? m[1].trim() : '';
    if (text && !/^(on|show)\b/.test(text)) { env.tickerOn(text); return say(`ticker on: ${text}`); }
    env.tickerOn(null); return say('ticker on');
  }

  if (/\b(lower ?third|third bar|name ?plate)\b/.test(t)) {
    if (/\b(hide|off|stop|clear|remove|take off|down)\b/.test(t)) { env.ltHide(); return say('lower third hidden'); }
    const m = raw.match(/(?:[Ll]ower ?[Tt]hird|[Tt]hird [Bb]ar|[Nn]ame ?[Pp]late)\s*(.*)$/);
    const rest = m && m[1] ? m[1].trim() : '';
    if (rest && !/^(on|show|up|put)\b/.test(rest)) {
      const parts = rest.split(/\s*(?:,|\|| - )\s*/);
      env.lt(parts[0] || '', parts[1] || '');
      env.ltShow();
      return say(`lower third: ${parts[0] || ''}${parts[1] ? ' · ' + parts[1] : ''}`.trim());
    }
    env.ltShow(); return say('lower third shown');
  }

  if (/\bslides?\b/.test(t) && /\b(next|forward|prev|previous|back)\b/.test(t)) {
    const dir = /\b(prev|previous|back)\b/.test(t) ? 'prev' : 'next';
    env.apply({ cmd: 'slides', dir });
    return say(`slide ${dir === 'next' ? 'next' : 'previous'}`);
  }

  if (/^(take|cut|go)\b/.test(t) && !/\bon\b/.test(t.split(/\s+/)[1] || '')) {
    env.apply({ cmd: 'take' }); return say('take: preview is now on air');
  }

  if (/\b(mute|unmute|silence)\b/.test(t)) {
    const off = /\bunmute\b/.test(t);
    const s = findSource(t, env);
    if (!s) return say('which one? name it like: mute camera 2');
    const cur = env.isMuted ? env.isMuted(s.id) : null;
    if (cur === !off) return say(`${s.label} is already ${off ? 'unmuted' : 'muted'}`);
    env.apply({ cmd: 'mute', id: s.id });
    return say(`${off ? 'unmuted' : 'muted'}: ${s.label}`);
  }

  /* PewBeam: a verse command ("verse john 3:16 on air", "open bible romans 8")
     prepares the passage on the Bible board and follows its own on-air choice. */
  if (/\bverses?\b/.test(t) || ((/\bbible\b|\bscripture\b/.test(t)) && /\d/.test(t))) {
    if (env.verseOnAir) return say(env.verseOnAir(raw));
  }

  const wantPrev = /\b(prev|prv|preview|look at|check)\b/.test(t) && !/^(take|cut)\b/.test(t);
  const s = findSource(t, env);
  if (s) {
    if (wantPrev) { env.apply({ cmd: 'prv', id: s.id }); return say(`preview: ${s.label}`); }
    env.apply({ cmd: 'pgm', id: s.id });
    return say(`on air: ${s.label}`);
  }

  /* A named hymn nobody opened yet: open it from the hymn book, then take it. */
  const hm = t.match(/\bhymn\s*(\d+)/);
  if (hm && env.openHymn) return say(env.openHymn(Number(hm[1])));

  if (/\b(camera|cam|phone|screen|media|hymn|bible|message|countdown|stinger|slides?)\b/.test(t)) {
    return say('I could not match that to a source here. Name it like: put camera 1 on air, or hymn 426 on air.');
  }

  return say('I did not catch that. Try: take · put camera 1 on air · hymn 426 on air · verse john 3:16 on air · lower third Pastor Ade, Lead Pastor · hide lower third · ticker Offering is open at the back · hide ticker · slides next · what is on air');
}
