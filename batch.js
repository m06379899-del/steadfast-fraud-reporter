/*
 * SteadFast Fraud Reporter — batch file parsing (Excel / CSV / TXT /
 * any text file). Shared by popup.js (browser) and the Node tests.
 * Files are sniffed by CONTENT: ZIP signature -> xlsx, otherwise the
 * file is decoded as text and parsed line by line (tab / pipe /
 * semicolon / comma separated, or plain space-separated lines).
 *
 * Expected sheet columns (header row, case-insensitive, aliases allowed):
 *   Phone   (Phone / Mobile / Number / Customer Phone)
 *   Name    (Name / Customer Name)
 *   Ki korse( Ki korse / Details / What happened / Description)
 *   Karon   (Karon / Reason / Reasons)  — optional
 *
 * Headerless files work too: columns are taken positionally in the
 * order Phone, Name, Ki korse, Karon — no header row needed. Name-first
 * lines also work ("Rahim - 01700000000", name in Latin or Bengali
 * script, phone last, details usually empty for the preset to fill),
 * and formats may be mixed in one file.
 */
(function (global) {
  'use strict';

  var PHONE_RE = /^01[3-9]\d{8}$/;

  var HEADER_ALIASES = {
    phone: ['phone', 'mobile', 'number', 'phone number', 'mobile number',
            'customer phone', 'customer mobile', 'mobile no', 'phone no',
            'ফোন', 'মোবাইল', 'নম্বর'],
    name: ['name', 'customer name', 'customer', 'full name',
           'নাম', 'ক্রেতা', 'কাস্টমার'],
    details: ['ki korse', 'details', 'detail', 'what happened', 'description',
              'desc', 'note', 'comment', 'ঘটনা', 'বিবরণ', 'কি করছে', 'কী করছে'],
    reasons: ['karon', 'reason', 'reasons', 'কারণ', 'কারন']
  };

  // Keyword -> canonical SteadFast reason. Order matters: specific first.
  // Roman Bangla / English + Bengali-script keywords (Sohol writes the
  // "Ki korse" details in Bangla script too).
  var KEYWORD_MAP = [
    [['call dhore na', 'not answering', 'answer kore na', 'phone dhore na',
      'call received kore na', 'dhorche na',
      'কল ধরে না', 'ফোন ধরে না', 'কল রিসিভ করে না', 'ফোন রিসিভ করে না',
      'কল ধরেনা', 'ফোন ধরেনা', 'ফোন বন্ধ'],
     'Not answering calls'],
    [['block', 'ব্লক'], 'Blocked the number'],
    [['cancel', 'বাতিল', 'ক্যানসেল', 'ক্যান্সেল', 'কেন্সেল'],
     'Cancelled after confirming'],
    [['fake', 'ভুয়া', 'ফেক', 'বাটপার', 'প্রতারক', 'প্রতারণা',
      'scam', 'scammer'], 'Fake order'],
    [['charge dey nai', 'charge dei nai', 'charge dey na', 'delivery charge',
      'ডেলিভারি চার্জ দিবে না', 'ডেলিভারি চার্জ দেবে না',
      'ডেলিভারি চার্জ দিতে চায় না', 'চার্জ দিবে না', 'চার্জ দেবে না',
      'চার্জও দেয়নি', 'চার্জ দেয়নি', 'চার্জ দেয় না', 'চার্জও দেয় না'],
      'Refused to give the delivery charge'],
    [['kharap bebohar', 'misbehav', 'bebohar kharap', 'bad behav',
      'খারাপ ব্যবহার', 'গালি', 'অসভ্য', 'বাজে ব্যবহার'],
      'Misbehaved with the delivery man'],
    [['thikana vul', 'wrong address', 'address vul', 'vul thikana',
      'incomplete address',
      'ঠিকানা ভুল', 'ভুল ঠিকানা', 'ঠিকানা ঠিক না'],
      'Wrong or incomplete address'],
    [['ferot', 'returned', 'return kore', 'use kore ferot', 'used',
      'রিটার্ন', 'ফেরত'],
      'Used the product, then returned it'],
    [['dam kom', 'haggle', 'kom dam', 'damadami',
      'দাম কম', 'কম দাম', 'দরদাম', 'দাম কমাতে'],
      'Haggled or wanted to pay less'],
    [['nite chay nai', 'refused', 'nebe na', 'nibe na', 'refuse',
      'নিতে চায় না', 'নেয় নাই', 'নেয় না', 'নিবে না', 'গ্রহণ করে নাই',
      'নিতে অস্বীকার', 'রিসিভ করে না', 'রিসিভ করেনা', 'রিসিভ করে নাই'],
      'Refused to take, no reason given']
  ];

  var CANONICAL = [
    'Not answering calls', 'Blocked the number', 'Cancelled after confirming',
    'Refused to take, no reason given', 'Fake order',
    'Haggled or wanted to pay less', 'Refused to give the delivery charge',
    'Misbehaved with the delivery man', 'Wrong or incomplete address',
    'Used the product, then returned it', 'Other'
  ];

  function normalize(s) {
    return String(s == null ? '' : s).toLowerCase()
      // Fold Bengali precomposed য়/ড়/ঢ় to base+nukta so keywords match
      // whichever encoding the sheet/text uses.
      .replace(/\u09DF/g, '\u09AF\u09BC')
      .replace(/\u09DC/g, '\u09A1\u09BC')
      .replace(/\u09DD/g, '\u09A2\u09BC')
      .replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  /* ---------------- phone ---------------- */

  // 01712345678 / 8801712345678 / +8801712345678 / 1712345678 -> 01XXXXXXXXX
  // raw may be a NUMBER cell from SheetJS (Excel eats the leading 0, so
  // 019... arrives as the number 19...), handled via String() below.
  function normalizePhone(raw) {
    var p = String(raw == null ? '' : raw).trim().replace(/[\s\-()]/g, '');
    if (/^\d+\.0+$/.test(p)) p = p.split('.')[0]; // "1900000003.0" style cells
    if (p.charAt(0) === '+') p = p.slice(1);
    if (/^8801[3-9]\d{8}$/.test(p)) p = '0' + p.slice(3);
    else if (/^1[3-9]\d{8}$/.test(p)) p = '0' + p;
    return p;
  }

  // Does this cell look like a phone number (data, not a header)?
  // After stripping spaces/dashes/+, all digits, length 10-13.
  function looksLikePhoneCell(cell) {
    var p = String(cell == null ? '' : cell).replace(/[\s\-+]/g, '');
    return /^\d{10,13}$/.test(p);
  }

  /* ---------------- reasons ---------------- */

  // Free text (one Karon cell, maybe several reasons separated by , ; + /)
  // -> up to 3 canonical SteadFast reasons.
  function mapReasons(text) {
    var out = [];
    if (!text) return out;
    var parts = String(text).split(/[,;+\n\/|]+/);
    parts.forEach(function (part) {
      if (out.length >= 3) return;
      var n = normalize(part);
      if (!n) return;
      var i, j;
      // 1) exact canonical match
      for (i = 0; i < CANONICAL.length; i++) {
        if (n === normalize(CANONICAL[i])) {
          if (out.indexOf(CANONICAL[i]) === -1) out.push(CANONICAL[i]);
          return;
        }
      }
      // 2) keyword match
      for (i = 0; i < KEYWORD_MAP.length; i++) {
        var kws = KEYWORD_MAP[i][0];
        for (j = 0; j < kws.length; j++) {
          if (n.indexOf(normalize(kws[j])) !== -1) {
            var r = KEYWORD_MAP[i][1];
            if (out.indexOf(r) === -1) out.push(r);
            return;
          }
        }
      }
    });
    return out.slice(0, 3);
  }

  /* ---------------- headers ---------------- */

  function mapHeaders(headerRow) {
    var map = { phone: -1, name: -1, details: -1, reasons: -1 };
    (headerRow || []).forEach(function (h, idx) {
      var n = normalize(h);
      Object.keys(HEADER_ALIASES).forEach(function (key) {
        if (map[key] !== -1) return;
        if (HEADER_ALIASES[key].some(function (a) { return normalize(a) === n; })) {
          map[key] = idx;
        }
      });
    });
    return map;
  }

  // Scan free text (e.g. the "Ki korse" details) and collect ALL matching
  // reasons, ordered by where their keyword appears in the text, max 3.
  // Where keyword spans overlap, the LONGEST (most specific) keyword
  // wins: "কল রিসিভ করে না" (Not answering calls) contains
  // "রিসিভ করে না" (Refused to take) — only the longer match counts,
  // so a phone-not-answered story does not also count as refused-parcel.
  function matchReasonsInText(text) {
    var n = normalize(text);
    if (!n) return [];
    var hits = []; // {pos, end, reason}
    KEYWORD_MAP.forEach(function (entry) {
      entry[0].forEach(function (kw) {
        var nkw = normalize(kw);
        var idx = n.indexOf(nkw);
        if (idx !== -1) hits.push({ pos: idx, end: idx + nkw.length, reason: entry[1] });
      });
    });
    CANONICAL.forEach(function (r) {
      if (r === 'Other') return;
      var nr = normalize(r);
      var idx = n.indexOf(nr);
      if (idx !== -1) hits.push({ pos: idx, end: idx + nr.length, reason: r });
    });
    // Longest keyword first; drop a hit whose span overlaps an
    // already-kept hit of a DIFFERENT reason.
    hits.sort(function (a, b) { return (b.end - b.pos) - (a.end - a.pos); });
    var kept = [];
    hits.forEach(function (h) {
      var overlapped = kept.some(function (k) {
        return k.reason !== h.reason && h.pos < k.end && k.pos < h.end;
      });
      if (!overlapped) kept.push(h);
    });
    kept.sort(function (a, b) { return a.pos - b.pos; });
    var out = [];
    kept.forEach(function (h) {
      if (out.length < 3 && out.indexOf(h.reason) === -1) out.push(h.reason);
    });
    return out;
  }

  /* ---------------- auto-pick: always exactly 3 ---------------- */

  // Sohol's rule: auto-selection ALWAYS ends with exactly 3 reasons.
  // Matched reasons are padded with these defaults, in this order,
  // skipping any that are already selected.
  var PAD_DEFAULTS = [
    'Other', 'Refused to take, no reason given', 'Not answering calls'
  ];

  function padToThree(reasons) {
    var out = [];
    (reasons || []).forEach(function (r) {
      if (out.length < 3 && out.indexOf(r) === -1) out.push(r);
    });
    PAD_DEFAULTS.forEach(function (d) {
      if (out.length < 3 && out.indexOf(d) === -1) out.push(d);
    });
    return out;
  }

  // Auto-pick for one report: explicit Karon text wins; otherwise scan
  // the "Ki korse" details text. The result is ALWAYS exactly 3 reasons
  // (matched ones first, then the padding defaults above).
  function autoReasons(karon, details) {
    var reasons = karon ? mapReasons(karon) : [];
    if (!reasons.length) reasons = matchReasonsInText(details);
    return padToThree(reasons);
  }

  /* ---------------- rows ---------------- */

  // Strip separator junk from the edges of a name/details fragment
  // ("Rahim Ahmed -" -> "Rahim Ahmed", "- call dhore na." -> "call
  // dhore na"). Internal punctuation is kept as-is.
  function cleanEdgeText(s) {
    return String(s == null ? '' : s).trim()
      .replace(/^[\s\-–—:,.|;()"'।]+/, '')
      .replace(/[\s\-–—:,.|;()"'।]+$/, '')
      .trim();
  }

  // Find a BD phone-like token ANYWHERE in a line of text
  // ("Rahim - 01712345678", "রহিম +880 1712-345678", ...). Tolerant of
  // +880/880/0 prefixes, internal spaces/dashes and Bengali digits.
  // Returns {phone (normalised), raw, index, end} or null. Only a
  // token that normalises to a valid 01[3-9] number counts.
  function findPhoneInText(text) {
    // Bengali digits -> Latin (same string length, indices still align)
    var s = String(text == null ? '' : text)
      .replace(/[০-৯]/g, function (d) {
        return String('০১২৩৪৫৬৭৮৯'.indexOf(d));
      });
    var re = /(?<![\d+])(?:\+?880[\s-]?|0)?1[3-9](?:[\s-]?\d){8}(?!\d)/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      var phone = normalizePhone(m[0]);
      if (PHONE_RE.test(phone)) {
        return { phone: phone, raw: m[0], index: m.index, end: m.index + m[0].length };
      }
      if (re.lastIndex === m.index) re.lastIndex++;
    }
    return null;
  }

  // Name-first line: "Name - 01XXXXXXXXX" / "Name 01XXXXXXXXX" (name in
  // Latin or Bengali script, 1-4 words, maybe trailing punctuation).
  // Name = text before the phone, Details = text after it (usually
  // empty — the preset selector fills it). Null if no phone in line.
  function parseNameFirstText(text) {
    var hit = findPhoneInText(text);
    if (!hit) return null;
    var s = String(text == null ? '' : text);
    return {
      phone: hit.phone,
      name: cleanEdgeText(s.slice(0, hit.index)),
      details: cleanEdgeText(s.slice(hit.end))
    };
  }

  // Parse one data row flexibly (no usable header mapping for it):
  //   1. phone-first positional: Phone, Name, Ki korse, Karon
  //   2. delimited name-first: Name, Phone, Details... (phone-like
  //      whole cell somewhere after the first)
  //   3. free-text name-first: phone token embedded in the line
  //      ("Rahim - 017...", "রহিম উদ্দিন 017...")
  // Returns {phone, name, details, karon, rawPhone} or null when the
  // row contains no phone at all.
  function parseFlexibleRow(cells) {
    var strs = (cells || []).map(function (c) {
      return String(c == null ? '' : c).trim();
    });
    if (looksLikePhoneCell(strs[0])) {
      return {
        phone: normalizePhone(strs[0]), name: strs[1] || '',
        details: strs[2] || '', karon: strs[3] || '', rawPhone: strs[0]
      };
    }
    for (var i = 1; i < strs.length; i++) {
      if (looksLikePhoneCell(strs[i]) &&
          PHONE_RE.test(normalizePhone(strs[i]))) {
        return {
          phone: normalizePhone(strs[i]),
          name: cleanEdgeText(strs.slice(0, i).join(' ')),
          details: cleanEdgeText(strs.slice(i + 1).join(', ')),
          karon: '', rawPhone: strs[i]
        };
      }
    }
    var nf = parseNameFirstText(strs.filter(Boolean).join(' '));
    if (nf) {
      return {
        phone: nf.phone, name: nf.name, details: nf.details,
        karon: '', rawPhone: nf.phone
      };
    }
    return null;
  }

  function buildRow(rowNum, parsed) {
    var row = {
      row: rowNum, // 1-based sheet/line number (header = 1 when present)
      phone: parsed.phone,
      name: parsed.name,
      details: parsed.details,
      karon: parsed.karon || '', // raw Karon cell — preset fill needs it
      // Reasons: auto-pick (Karon wins, else scan "Ki korse") —
      // always exactly 3, padded with defaults when fewer match.
      reasons: autoReasons(parsed.karon, parsed.details),
      ok: true,
      duplicate: false,
      error: ''
    };
    if (!PHONE_RE.test(row.phone)) {
      row.ok = false;
      row.error = (parsed.rawPhone && /\d/.test(parsed.rawPhone))
        ? 'Phone number vul (' + parsed.rawPhone + ')'
        : 'Phone pai nai';
    } else if (!row.name) {
      row.ok = false;
      row.error = 'Name nai';
    }
    return row;
  }

  // Same normalised phone twice in one file: keep the first, mark
  // later ones duplicate-skipped (never submitted).
  function markDuplicates(rows) {
    var seen = {};
    rows.forEach(function (r) {
      if (!r.ok) return;
      if (seen[r.phone]) {
        r.ok = false;
        r.duplicate = true;
        r.error = 'Duplicate — bad dewa hoyeche';
      } else {
        seen[r.phone] = true;
      }
    });
  }

  // aoa: array of arrays. Either the first row is a header row (Phone /
  // Name / Ki korse / Karon, aliases allowed), OR the file is headerless
  // and every row is data — phone-first positional (Phone, Name, Ki
  // korse, Karon), delimited name-first (Name, Phone, ...), or a
  // free-text name-first line ("Rahim - 01700000000"). Formats may be
  // MIXED in one file; each row is tried phone-first, then name-first.
  // One unparseable line becomes an error-marked row ("Phone pai nai")
  // and does not abort the batch; only when NO line yields a phone is
  // the whole file rejected with a clear error.
  // Returns {rows:[{row, phone, name, details, reasons, ok, error}], error}
  function rowsFromAOA(aoa) {
    if (!aoa || !aoa.length) return { rows: [], error: 'File khali — kono row nai' };
    var map = mapHeaders(aoa[0]);
    var headered = map.phone !== -1;
    var start = headered ? 1 : 0;
    var rows = [];
    var parsedCount = 0; // rows where a valid phone was found
    for (var i = start; i < aoa.length; i++) {
      var cells = aoa[i] || [];
      var strs = cells.map(function (c) {
        return String(c == null ? '' : c).trim();
      });
      if (!strs.some(Boolean)) continue; // blank line
      var parsed = null;
      if (headered) {
        var get = function (idx) { return idx === -1 ? '' : (strs[idx] || ''); };
        parsed = {
          phone: normalizePhone(get(map.phone)),
          name: get(map.name),
          details: get(map.details),
          karon: get(map.reasons),
          rawPhone: get(map.phone)
        };
        if (!PHONE_RE.test(parsed.phone)) {
          // Header mapping failed for this row — try name-first etc.
          var alt = parseFlexibleRow(cells);
          if (alt) {
            if (!alt.name) alt.name = parsed.name;
            alt.karon = parsed.karon;
            parsed = alt;
          }
        }
      } else {
        parsed = parseFlexibleRow(cells);
        if (!parsed) {
          // Garbage line: error-marked row, batch carries on.
          rows.push(buildRow(i + 1, {
            phone: '', name: cleanEdgeText(strs[0] || ''),
            details: '', karon: '', rawPhone: ''
          }));
          continue;
        }
      }
      if (PHONE_RE.test(parsed.phone)) parsedCount++;
      rows.push(buildRow(i + 1, parsed));
    }
    if (!headered && parsedCount === 0) {
      return { rows: [], error: 'File e "Phone" column pai nai — file e ekta Phone (ba Mobile/Number) column lagbe, ba header chara hole prothom column e phone number thakte hobe, ba naam age phone pore likhleo cholbe (jemon "Rahim - 01700000000"). Template ta download kore seta use koro.' };
    }
    if (!rows.length) return { rows: [], error: 'File e data row nai — header er niche customer er row dao' };
    markDuplicates(rows);
    return { rows: rows, error: '' };
  }

  /* ---------------- preset "Ki korse" texts (batch) ---------------- */

  // Apply a selected preset details text to parsed batch rows.
  // Rows whose details cell is EMPTY get the preset text (reasons
  // auto-picked from it — an explicit Karon column still wins).
  // Rows with their own details keep them, unless force=true, which
  // overrides EVERY row's details with the preset text.
  // Pure: returns NEW row objects, the parsed rows stay untouched, so
  // changing the preset/force selection can re-apply cleanly.
  function applyPresetToRows(rows, presetText, force) {
    return (rows || []).map(function (r) {
      var copy = {};
      Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
      if (presetText && (force || !String(r.details || '').trim())) {
        copy.details = presetText;
        copy.reasons = autoReasons(r.karon || '', presetText);
      }
      return copy;
    });
  }

  /* ---------------- CSV ---------------- */

  // Small RFC-4180-ish CSV parser (quotes, commas, CRLF, BOM).
  function parseCSV(text) {
    text = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
      } else if (ch === '\r') {
        // handled by \n
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function csvEscape(v) {
    v = String(v == null ? '' : v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  /* ---------------- any text file (.txt/.csv/.tsv/...) ---------------- */

  // Decide how to read an uploaded file by CONTENT, not extension:
  // ZIP signature (PK\x03\x04) -> 'xlsx' (SheetJS path; a renamed .xlsx
  // still works); UTF-16 BOM or plain bytes -> 'text'; NUL bytes with
  // no BOM -> 'binary' (not a text/Excel file we can use).
  function sniffFileKind(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4B &&
        b[2] === 0x03 && b[3] === 0x04) {
      return 'xlsx';
    }
    if (b.length >= 2 &&
        ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF))) {
      return 'text'; // UTF-16 with BOM (e.g. Notepad "Unicode")
    }
    var n = Math.min(b.length, 1024);
    for (var i = 0; i < n; i++) {
      if (b[i] === 0) return 'binary';
    }
    return 'text';
  }

  // Decode text-file bytes (UTF-8 default, UTF-16 when BOM says so).
  function decodeText(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    var enc = 'utf-8';
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) enc = 'utf-16le';
    else if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) enc = 'utf-16be';
    return new TextDecoder(enc).decode(b);
  }

  // Split one line on a delimiter, honouring double-quoted fields
  // ("" inside quotes = one literal quote, so a details cell may
  // contain the delimiter). Cells are trimmed.
  function parseDelimitedLine(line, delim) {
    var cells = [];
    var field = '';
    var inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"' && field.trim() === '') {
        inQuotes = true;
        field = '';
      } else if (ch === delim) {
        cells.push(field.trim()); field = '';
      } else field += ch;
    }
    cells.push(field.trim());
    return cells;
  }

  // Does this (possibly re-joined) line end inside a quoted field?
  // Only a quote at a field start opens one, so a stray quote inside
  // hand-written details does not swallow the next line.
  function endsInsideQuotes(line) {
    var inQ = false;
    var fieldStart = true;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') i++;
          else { inQ = false; fieldStart = false; }
        }
      } else if (ch === '"' && fieldStart) {
        inQ = true;
      } else if (ch === ',' || ch === '\t' || ch === '|' || ch === ';') {
        fieldStart = true;
      } else if (ch !== ' ') {
        fieldStart = false;
      }
    }
    return inQ;
  }

  // Words that start a "Ki korse" story, not a customer name — the first
  // word of every reason keyword, plus common extras. Used only by the
  // space-separated line fallback below.
  var DETAILS_STOP_WORDS = (function () {
    var set = {};
    KEYWORD_MAP.forEach(function (entry) {
      entry[0].forEach(function (kw) {
        var first = normalize(kw).split(' ')[0];
        if (first) set[first] = true;
      });
    });
    ['order', 'parcel', 'product', 'customer', 'taka', 'advance',
     'confirm', 'confirmed', 'pore', 'ar', 'dise', 'korse', 'kore',
     'the', 'a', 'an'].forEach(function (w) { set[w] = true; });
    return set;
  })();

  function isNameWord(tok) {
    // Latin letters only (inner . ' - allowed, as in "Md." /
    // "Abdul-Karim"), and not a word that starts a details story.
    // A Bengali-script token is never a name word here.
    if (!/^[A-Za-z][A-Za-z.'-]*$/.test(tok)) return false;
    return !DETAILS_STOP_WORDS[normalize(tok)];
  }

  // Space-separated fallback line: "01700000001 Jowel Ahmed call dhore na"
  // -> [phone, name, details]. Name = next 1-2 name words; if the word
  // after the phone is Bengali script or a details keyword, there is no
  // name ('' — the row will be marked "Name nai") and the whole rest of
  // the line is the details.
  function parseSpaceLine(line) {
    var tokens = line.split(/\s+/).filter(Boolean);
    if (!tokens.length || !looksLikePhoneCell(tokens[0])) return null;
    var nameWords = [];
    var i = 1;
    while (i < tokens.length && nameWords.length < 2 && isNameWord(tokens[i])) {
      nameWords.push(tokens[i]);
      i++;
    }
    return [tokens[0], nameWords.join(' '), tokens.slice(i).join(' ')];
  }

  // Any text file -> array of arrays for rowsFromAOA (which then does
  // headered/headerless detection, phone normalisation and reason
  // matching exactly as for Excel/CSV).
  // Per line, delimiter = first match of: tab, pipe, semicolon, comma
  // (quote-aware). No delimiter + phone-like first token -> the
  // space-separated fallback above. Empty lines are skipped.
  function parseTextRows(text) {
    text = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    var physical = text.split(/\r\n|\r|\n/);
    // Re-join physical lines while a quoted field is still open, so a
    // details cell containing a newline (Excel CSV export) survives.
    var lines = [];
    var buf = null;
    physical.forEach(function (ln) {
      buf = buf === null ? ln : buf + '\n' + ln;
      if (!endsInsideQuotes(buf)) { lines.push(buf); buf = null; }
    });
    if (buf !== null) lines.push(buf);

    var rows = [];
    lines.forEach(function (line) {
      if (!line.trim()) return; // skip empty lines
      var delim = null;
      if (line.indexOf('\t') !== -1) delim = '\t';
      else if (line.indexOf('|') !== -1) delim = '|';
      else if (line.indexOf(';') !== -1) delim = ';';
      else if (line.indexOf(',') !== -1) delim = ',';
      if (delim) {
        rows.push(parseDelimitedLine(line, delim));
        return;
      }
      var spaced = parseSpaceLine(line.trim());
      if (spaced) { rows.push(spaced); return; }
      // No delimiter and not a data line: maybe a space-separated
      // header ("Phone Name Ki korse") — use it if the words map.
      var words = line.trim().split(/\s+/);
      if (mapHeaders(words).phone !== -1) { rows.push(words); return; }
      rows.push([line.trim()]);
    });
    return rows;
  }

  var TEMPLATE_CSV =
    'Phone,Name,Ki korse,Karon\n' +
    '01700000000,Example Customer,Call dhore na pore phone off kore dise,call dhore na\n' +
    '01800000000,Ar Ekjon Customer,Order confirm kore pore cancel kore dise,cancel\n';

  var api = {
    PHONE_RE: PHONE_RE,
    normalizePhone: normalizePhone,
    looksLikePhoneCell: looksLikePhoneCell,
    mapReasons: mapReasons,
    matchReasonsInText: matchReasonsInText,
    padToThree: padToThree,
    autoReasons: autoReasons,
    PAD_DEFAULTS: PAD_DEFAULTS,
    mapHeaders: mapHeaders,
    rowsFromAOA: rowsFromAOA,
    findPhoneInText: findPhoneInText,
    parseNameFirstText: parseNameFirstText,
    applyPresetToRows: applyPresetToRows,
    parseCSV: parseCSV,
    csvEscape: csvEscape,
    sniffFileKind: sniffFileKind,
    decodeText: decodeText,
    parseTextRows: parseTextRows,
    TEMPLATE_CSV: TEMPLATE_CSV,
    CANONICAL: CANONICAL
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SFBatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
