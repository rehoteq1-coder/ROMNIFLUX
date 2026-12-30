/* ROMNIFLUX v3 — PewBeam: the preacher calls a verse, the studio catches it.
   Feeds on the caption desk spoken lines (or a typed command), spots scripture
   references ("John chapter 3 verse 16", "Romans 8:28", "psalm 23 verses 1 to
   6", "1 Peter 5:7") and hands the passage over with everything the Bible
   board needs. Nothing airs on its own: the operator puts it on air with one
   tap, unless the PewBeam dropdown says otherwise. */

/* The 66 KJV books in bundle order, with chapter counts. */
export const BOOKS = [["Genesis",50],["Exodus",40],["Leviticus",27],["Numbers",36],["Deuteronomy",34],["Joshua",24],["Judges",21],["Ruth",4],["1 Samuel",31],["2 Samuel",24],["1 Kings",22],["2 Kings",25],["1 Chronicles",29],["2 Chronicles",36],["Ezra",10],["Nehemiah",13],["Esther",10],["Job",42],["Psalms",150],["Proverbs",31],["Ecclesiastes",12],["Song of Solomon",8],["Isaiah",66],["Jeremiah",52],["Lamentations",5],["Ezekiel",48],["Daniel",12],["Hosea",14],["Joel",3],["Amos",9],["Obadiah",1],["Jonah",4],["Micah",7],["Nahum",3],["Habakkuk",3],["Zephaniah",3],["Haggai",2],["Zechariah",14],["Malachi",4],["Matthew",28],["Mark",16],["Luke",24],["John",21],["Acts",28],["Romans",16],["1 Corinthians",16],["2 Corinthians",13],["Galatians",6],["Ephesians",6],["Philippians",4],["Colossians",4],["1 Thessalonians",5],["2 Thessalonians",3],["1 Timothy",6],["2 Timothy",4],["Titus",3],["Philemon",1],["Hebrews",13],["James",5],["1 Peter",5],["2 Peter",3],["1 John",5],["2 John",1],["3 John",1],["Jude",1],["Revelation",22]];

/* Extra wordings per book base: plural and alternate spellings, then common
   abbreviations. Kept to forms that are safe in spoken audio. */
const ALT = {
  genesis: ["genesis", "gen"],
  exodus: ["exodus", "exod", "exo"],
  leviticus: ["leviticus", "lev"],
  numbers: ["numbers", "num"],
  deuteronomy: ["deuteronomy", "deut"],
  joshua: ["joshua", "josh"],
  judges: ["judges", "judg"],
  psalms: ["psalms", "psalm"],
  proverbs: ["proverbs", "prov"],
  ecclesiastes: ["ecclesiastes", "ecc", "eccl"],
  "song of solomon": ["song of solomon", "songs of solomon", "song of songs", "canticles"],
  isaiah: ["isaiah", "isa"],
  jeremiah: ["jeremiah", "jer"],
  lamentations: ["lamentations", "lam"],
  ezekiel: ["ezekiel", "ezek"],
  daniel: ["daniel", "dan"],
  nehemiah: ["nehemiah", "neh"],
  matthew: ["matthew", "mathew", "matt", "mt"],
  mark: ["mark", "mk"],
  luke: ["luke", "lk"],
  john: ["john", "jn", "joh"],
  acts: ["acts", "act"],
  romans: ["romans", "rom"],
  corinthians: ["corinthians", "cor"],
  galatians: ["galatians", "gal"],
  ephesians: ["ephesians", "eph"],
  philippians: ["philippians", "phil", "php"],
  colossians: ["colossians", "col"],
  thessalonians: ["thessalonians", "thess"],
  timothy: ["timothy", "tim"],
  philemon: ["philemon", "philem"],
  hebrews: ["hebrews", "heb"],
  james: ["james", "jas"],
  peter: ["peter", "pet"],
  revelation: ["revelation", "revelations", "rev"]
};

const SERIES = new Map();
for (let i = 0; i < BOOKS.length; i++) {
  const name = BOOKS[i][0].toLowerCase();
  const m = name.match(/^(\d)\s+(.*)$/);
  const num = m ? m[1] : "";
  const base = m ? m[2] : name;
  if (!SERIES.has(base)) SERIES.set(base, { first: i, byNum: {} });
  const s = SERIES.get(base);
  if (num) s.byNum[num] = i; else s.first = i;
}

const MATCHERS = [];
const seenWord = new Set();
for (const [base, s] of SERIES) {
  for (const w of (ALT[base] || [base])) {
    if (seenWord.has(w)) continue;
    seenWord.add(w);
    const esc = w.replace(/ /g, "\\s+");
    const re = new RegExp("(?:^|[^a-z0-9])((\\d)\\s*)?" + esc + "(?![a-z])", "i");
    MATCHERS.push({ re, series: s, len: w.length });
  }
}
MATCHERS.sort((a, b) => b.len - a.len);

export function parseRef(text) {
  if (!text) return null;
  const s = String(text).toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\bfirst\b/g, "1 ").replace(/\bsecond\b/g, "2 ").replace(/\bthird\b/g, "3 ")
    .replace(/\bone\b/g, "1 ").replace(/\btwo\b/g, "2 ").replace(/\bthree\b/g, "3 ")
    .replace(/\b(\d)(?:st|nd|rd|th)\b/g, "$1");
  for (const M of MATCHERS) {
    const m = s.match(M.re);
    if (!m) continue;
    const digit = m[1] ? m[1].trim() : "";
    const bi = digit ? M.series.byNum[digit] : M.series.first;
    if (bi == null) continue;
    const rest = s.slice(m.index + m[0].length);
    let chap = null, from = null, to = null, mm;
    if ((mm = rest.match(/^\s*(?:chapter|chap)\s*(\d{1,3})(?:\s*(?:verses?|ver|vs?\.?|v)\.?\s*(\d{1,3}))?(?:\s*(?:to|through|and|-)\s*(\d{1,3}))?(?![0-9])/))) {
      chap = mm[1]; from = mm[2]; to = mm[3] || mm[2];
    } else if ((mm = rest.match(/^\s*(\d{1,3})\s*[:.]\s*(\d{1,3})(?:\s*(?:to|and|-)\s*(\d{1,3}))?(?![0-9])/))) {
      chap = mm[1]; from = mm[2]; to = mm[3] || mm[2];
    } else if ((mm = rest.match(/^\s*(\d{1,3})\s*(?:verses?|ver|vs?\.?|v)\.?\s*(\d{1,3})(?:\s*(?:to|and|-)\s*(\d{1,3}))?(?![0-9])/))) {
      chap = mm[1]; from = mm[2]; to = mm[3] || mm[2];
    } else if ((mm = rest.match(/^\s*(\d{1,3})\s+(\d{1,3})(?:\s*(?:to|and|-)\s*(\d{1,3}))?(?![0-9])/))) {
      chap = mm[1]; from = mm[2]; to = mm[3] || mm[2];
    } else if ((mm = rest.match(/^\s*(\d{1,3})(?![0-9a-z])/))) {
      chap = mm[1];
    }
    if (chap == null) continue;
    chap = Number(chap);
    if (chap < 1 || chap > BOOKS[bi][1]) continue;
    if (from != null) {
      from = Number(from); to = (to != null ? Number(to) : from);
      if (from > to) { const t = from; from = to; to = t; }
    }
    const label = BOOKS[bi][0] + " " + chap + (from ? ":" + (from === to ? String(from) : from + "-" + to) : "");
    return { bi, chap: chap - 1, from, to, label };
  }
  return null;
}

export class PewBeam {
  constructor(opts = {}) {
    this.log = opts.log || (() => {});
    this.onDetect = opts.onDetect || (() => {});
    this._last = null; this._lastKey = ""; this._lastAt = 0;
  }
  feed(line) {
    const ref = parseRef(line);
    if (!ref) return null;
    const now = Date.now();
    if (ref.label === this._lastKey && now - this._lastAt < 120000) return null;
    this._lastKey = ref.label; this._lastAt = now; this._last = ref;
    try { this.onDetect(ref); } catch (e) {}
    return ref;
  }
  last() { return this._last; }
}
