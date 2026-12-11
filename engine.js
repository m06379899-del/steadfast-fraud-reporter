/*
 * SteadFast Fraud Reporter — discovery/payload engine.
 * Shared by popup.js (browser) and the Node fixture tests, so the exact
 * logic that runs against the live site is what gets tested.
 *
 * The live form's action URL, field names and CSRF token are NOT hardcoded:
 * everything is discovered from the fetched page HTML at runtime.
 */
(function (global) {
  'use strict';

  var CREATE_URL = 'https://steadfast.com.bd/user/frauds/create';

  var REASONS = [
    'Not answering calls',
    'Blocked the number',
    'Cancelled after confirming',
    'Refused to take, no reason given',
    'Fake order',
    'Haggled or wanted to pay less',
    'Refused to give the delivery charge',
    'Misbehaved with the delivery man',
    'Wrong or incomplete address',
    'Used the product, then returned it',
    'Other'
  ];

  var PHONE_RE = /^01[3-9]\d{8}$/;

  /* ---------------- validation ---------------- */

  function validate(data) {
    var errors = [];
    data = data || {};
    if (!PHONE_RE.test(String(data.phone || '').trim())) {
      errors.push('Sothik 11-digit phone number dao (01 diye shuru, jemon 017XXXXXXXX)');
    }
    if (!String(data.name || '').trim()) {
      errors.push('Customer er name dao');
    }
    if (!data.reasons || data.reasons.length === 0) {
      errors.push('Kom pokkhe 1 ta karon (reason) select koro');
    }
    if (data.reasons && data.reasons.length > 3) {
      errors.push('Sorbochcho 3 ta karon select kora jabe');
    }
    return errors;
  }

  /* ---------------- tiny HTML helpers ---------------- */

  function decodeEntities(s) {
    return String(s == null ? '' : s)
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>');
  }

  function stripTags(s) {
    return decodeEntities(String(s == null ? '' : s).replace(/<[^>]*>/g, ' '));
  }

  function cleanText(s) {
    return stripTags(s).replace(/\s+/g, ' ').trim();
  }

  // "Refused to take, no reason given" -> "refused to take no reason given"
  function normalize(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getAttr(tagText, name) {
    var re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
    var m = re.exec(tagText);
    if (!m) return '';
    return decodeEntities(m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3]));
  }

  function hasAttr(tagText, name) {
    return new RegExp('\\b' + name + '(\\s*=|\\s|>)', 'i').test(tagText);
  }

  /* ---------------- form parsing ---------------- */

  // Map of label-for="id" -> label text, plus labels that wrap an input.
  function parseLabels(html) {
    var byFor = {};
    var wrapping = []; // {text, id, name, value}
    var re = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var attrs = m[1];
      var inner = m[2];
      var text = cleanText(inner);
      var forId = getAttr(attrs, 'for');
      if (forId) byFor[forId] = text;
      var im = /<input\b[^>]*>/i.exec(inner);
      if (im) {
        wrapping.push({
          text: text,
          id: getAttr(im[0], 'id'),
          name: getAttr(im[0], 'name'),
          value: getAttr(im[0], 'value')
        });
      }
    }
    return { byFor: byFor, wrapping: wrapping };
  }

  function labelForInput(labels, input, followingText) {
    if (input.id && labels.byFor[input.id]) return labels.byFor[input.id];
    for (var i = 0; i < labels.wrapping.length; i++) {
      var w = labels.wrapping[i];
      if ((w.id && input.id && w.id === input.id) ||
          (w.name === input.name && w.value === input.value)) {
        return w.text;
      }
    }
    return followingText || '';
  }

  function parseForms(html) {
    var labels = parseLabels(html);
    var forms = [];
    var formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
    var fm;
    while ((fm = formRe.exec(html)) !== null) {
      var fattrs = fm[1];
      var inner = fm[2];
      var controls = [];
      var ctrlRe = /<input\b[^>]*>|<textarea\b[^>]*>[\s\S]*?<\/textarea>|<select\b[^>]*>[\s\S]*?<\/select>/gi;
      var cm;
      while ((cm = ctrlRe.exec(inner)) !== null) {
        var raw = cm[0];
        var tag = raw.charAt(1).toLowerCase() === 'i' ? 'input'
          : (raw.toLowerCase().indexOf('<textarea') === 0 ? 'textarea' : 'select');
        var openTag = raw.slice(0, raw.indexOf('>') + 1);
        // text right after the control (common label style for checkboxes)
        var after = inner.slice(ctrlRe.lastIndex, ctrlRe.lastIndex + 200);
        var followingText = cleanText((/^[^<]*/.exec(after) || [''])[0]);
        var c = {
          tag: tag,
          type: tag === 'input' ? (getAttr(openTag, 'type') || 'text').toLowerCase() : tag,
          name: getAttr(openTag, 'name'),
          id: getAttr(openTag, 'id'),
          placeholder: getAttr(openTag, 'placeholder'),
          value: '',
          checked: hasAttr(openTag, 'checked'),
          label: ''
        };
        if (tag === 'textarea') {
          c.value = decodeEntities(raw.slice(raw.indexOf('>') + 1, raw.lastIndexOf('<')));
        } else if (tag === 'select') {
          c.multiple = hasAttr(openTag, 'multiple');
          c.options = [];
          var optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
          var om;
          while ((om = optRe.exec(raw)) !== null) {
            var otext = cleanText(om[2]);
            var oval = getAttr(om[1], 'value');
            c.options.push({
              value: oval !== '' ? oval : otext,
              text: otext,
              selected: hasAttr(om[1], 'selected')
            });
          }
          var sel = c.options.filter(function (o) { return o.selected; });
          c.value = sel.length ? sel[0].value : (c.options.length ? c.options[0].value : '');
        } else {
          c.value = getAttr(openTag, 'value');
        }
        c.label = labelForInput(labels, c, followingText);
        controls.push(c);
      }
      forms.push({
        action: getAttr(fattrs, 'action'),
        method: (getAttr(fattrs, 'method') || 'GET').toUpperCase(),
        enctype: (getAttr(fattrs, 'enctype') || 'application/x-www-form-urlencoded').toLowerCase(),
        controls: controls
      });
    }
    return forms;
  }

  /* ---------------- reason matching ---------------- */

  // Which of the 11 canonical reasons does this checkbox/select-option represent?
  function matchReason(candidateTexts) {
    for (var i = 0; i < candidateTexts.length; i++) {
      var n = normalize(candidateTexts[i]);
      if (!n) continue;
      for (var j = 0; j < REASONS.length; j++) {
        if (n === normalize(REASONS[j])) return REASONS[j];
      }
    }
    return null;
  }

  function controlReason(c) {
    if (c.tag === 'input' && c.type === 'checkbox') {
      return matchReason([c.label, c.value]);
    }
    return null;
  }

  /* ---------------- form discovery ---------------- */

  function findFraudForm(forms) {
    var best = null;
    var bestScore = 0;
    forms.forEach(function (f) {
      var score = 0;
      if (/fraud/i.test(f.action || '')) score += 3;
      var reasonCount = 0;
      f.controls.forEach(function (c) {
        if (c.placeholder === '01XXXXXXXXXX') score += 3;
        if (/phone/i.test(c.name || '') || /phone/i.test(c.id || '')) score += 1;
        if (controlReason(c)) reasonCount++;
        if (c.tag === 'select' && c.multiple) {
          c.options.forEach(function (o) {
            if (matchReason([o.text, o.value])) reasonCount++;
          });
        }
      });
      if (reasonCount >= 3) score += 2;
      if (score > bestScore) { bestScore = score; best = f; }
    });
    return bestScore > 0 ? best : null;
  }

  function looksLikeLogin(html, finalUrl) {
    if (finalUrl && /\/login(\?|#|$)/i.test(finalUrl)) return true;
    var hasPassword = /<input\b[^>]*type\s*=\s*["']?password/i.test(html);
    if (hasPassword && !findFraudForm(parseForms(html))) return true;
    return false;
  }

  /* ---------------- field mapping ---------------- */

  function mapFields(form) {
    var map = { phone: null, name: null, details: null, parcel: null };
    form.controls.forEach(function (c) {
      if (c.tag === 'input' && (c.type === 'text' || c.type === 'tel' || c.type === 'number' || c.type === '')) {
        if (!map.phone && (c.placeholder === '01XXXXXXXXXX' || /phone/i.test(c.name) || /phone/i.test(c.id))) {
          map.phone = c;
        } else if (!map.parcel && (/parcel/i.test(c.name) || /parcel/i.test(c.id))) {
          map.parcel = c;
        } else if (!map.name && (/name/i.test(c.name) || /name/i.test(c.id))) {
          map.name = c;
        }
      }
      if (!map.details && c.tag === 'textarea') map.details = c;
      if (!map.details && c.tag === 'input' && /detail|description|note|comment/i.test(c.name)) map.details = c;
      if (!map.parcel && c.tag === 'input' && /parcel/i.test(c.placeholder)) map.parcel = c;
    });
    // name fallback: a text input whose label mentions "name" (and isn't phone/parcel)
    if (!map.name) {
      form.controls.forEach(function (c) {
        if (!map.name && c.tag === 'input' && c !== map.phone && c !== map.parcel &&
            /name/i.test(c.label) && !/phone/i.test(c.label)) {
          map.name = c;
        }
      });
    }
    return map;
  }

  /* ---------------- payload building ---------------- */

  // Returns {action, method, enctype, entries:[[name,value],...],
  //          foundReasons:[], missingReasons:[], missingFields:[]}
  function buildPayload(form, data, baseUrl) {
    var map = mapFields(form);
    var missingFields = [];
    if (!map.phone) missingFields.push('phone');
    if (!map.name) missingFields.push('name');

    var wanted = (data.reasons || []).slice();
    var foundReasons = [];
    var entries = [];

    form.controls.forEach(function (c) {
      if (!c.name) return;
      if (c.tag === 'input') {
        var t = c.type;
        if (t === 'submit' || t === 'button' || t === 'image' || t === 'file' || t === 'reset') return;
        if (t === 'checkbox') {
          var reason = controlReason(c);
          if (reason) {
            if (wanted.indexOf(reason) !== -1) {
              entries.push([c.name, c.value]);
              if (foundReasons.indexOf(reason) === -1) foundReasons.push(reason);
            }
          } else if (c.checked) {
            entries.push([c.name, c.value]);
          }
          return;
        }
        if (t === 'radio') {
          if (c.checked) entries.push([c.name, c.value]);
          return;
        }
        // text-like + hidden and everything else: mapped value or default
        if (c === map.phone) entries.push([c.name, String(data.phone || '').trim()]);
        else if (c === map.name) entries.push([c.name, String(data.name || '').trim()]);
        else if (c === map.parcel) entries.push([c.name, String(data.parcelId || '').trim()]);
        else if (c === map.details) entries.push([c.name, String(data.details || '')]);
        else entries.push([c.name, c.value]);
        return;
      }
      if (c.tag === 'textarea') {
        entries.push([c.name, c === map.details ? String(data.details || '') : c.value]);
        return;
      }
      if (c.tag === 'select') {
        if (c.multiple) {
          var isReasonSelect = c.options.some(function (o) { return matchReason([o.text, o.value]); });
          if (isReasonSelect) {
            c.options.forEach(function (o) {
              var r = matchReason([o.text, o.value]);
              if (r && wanted.indexOf(r) !== -1) {
                entries.push([c.name, o.value]);
                if (foundReasons.indexOf(r) === -1) foundReasons.push(r);
              }
            });
          } else {
            c.options.forEach(function (o) { if (o.selected) entries.push([c.name, o.value]); });
          }
        } else if (c.options.length) {
          entries.push([c.name, c.value]);
        }
      }
    });

    // details/parcel are optional: if the form has the field but data is
    // empty we still pushed an empty value above, exactly like a browser.
    var missingReasons = wanted.filter(function (r) { return foundReasons.indexOf(r) === -1; });

    var action = form.action || baseUrl;
    try {
      action = new URL(action, baseUrl).href;
    } catch (e) { /* keep raw action */ }

    return {
      action: action,
      method: form.method || 'POST',
      enctype: form.enctype,
      entries: entries,
      foundReasons: foundReasons,
      missingReasons: missingReasons,
      missingFields: missingFields
    };
  }

  function snippetOf(html, len) {
    var t = cleanText(html);
    return t.slice(0, len || 300);
  }

  /* ---------------- submit (browser fetch injected) ---------------- */

  // fetchFn: window.fetch bound. Returns a result object; never throws.
  function submitReport(fetchFn, data) {
    return fetchFn(CREATE_URL, { credentials: 'include', redirect: 'follow' })
      .then(function (resp) {
        return resp.text().then(function (html) {
          if (looksLikeLogin(html, resp.url)) {
            return { ok: false, error: 'not_logged_in', message: 'Age SteadFast e login koro (browser e steadfast.com.bd te login kore abar try koro)' };
          }
          var forms = parseForms(html);
          var form = findFraudForm(forms);
          if (!form) {
            return { ok: false, error: 'no_form', message: 'Fraud form khuje pai nai — fallback use hobe', snippet: snippetOf(html) };
          }
          var built = buildPayload(form, data, CREATE_URL);
          if (built.missingFields.length || built.missingReasons.length) {
            return {
              ok: false, error: 'mapping', built: built,
              message: 'Form er sob field map kora jay nai — fallback use hobe',
              snippet: 'missing fields: ' + built.missingFields.join(', ') +
                       '; missing reasons: ' + built.missingReasons.join(', ')
            };
          }
          var body;
          if (/multipart/i.test(built.enctype)) {
            body = new FormData();
            built.entries.forEach(function (kv) { body.append(kv[0], kv[1]); });
          } else {
            body = new URLSearchParams();
            built.entries.forEach(function (kv) { body.append(kv[0], kv[1]); });
          }
          return fetchFn(built.action, {
            method: 'POST',
            credentials: 'include',
            redirect: 'follow',
            body: body
          }).then(function (resp2) {
            return resp2.text().then(function (html2) {
              var hasDanger = /alert-danger|is-invalid|invalid-feedback/i.test(html2);
              if (/\/user\/frauds\/recent/i.test(resp2.url)) {
                return { ok: true, message: 'Report submit hoyeche! (My Entries te geche)' };
              }
              if (!hasDanger && html2.indexOf(String(data.phone).trim()) !== -1) {
                return { ok: true, message: 'Report submit hoyeche! (phone number list e dekha geche)' };
              }
              if (!hasDanger && /alert-success|report[^<]{0,40}(submitted|added|created)|successfully/i.test(html2)) {
                return { ok: true, message: 'Report submit hoyeche! (success message esheche)' };
              }
              return {
                ok: false, error: 'rejected',
                message: 'SteadFast submit accept kore nai mone hocche — niche site er response er ongsho deya ache',
                snippet: snippetOf(html2)
              };
            });
          });
        });
      })
      .catch(function (err) {
        return { ok: false, error: 'network', message: 'Network error: ' + (err && err.message ? err.message : err) };
      });
  }

  var api = {
    CREATE_URL: CREATE_URL,
    REASONS: REASONS,
    PHONE_RE: PHONE_RE,
    validate: validate,
    parseForms: parseForms,
    findFraudForm: findFraudForm,
    mapFields: mapFields,
    buildPayload: buildPayload,
    looksLikeLogin: looksLikeLogin,
    submitReport: submitReport,
    normalize: normalize,
    matchReason: matchReason
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.SFEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
