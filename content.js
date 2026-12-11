'use strict';
/*
 * Fallback auto-fill for the SteadFast fraud-create page.
 * Runs only when popup.js stashed a `pendingFill` (direct submit failed).
 * Fills what it can; clicks "Submit report" ONLY if phone + name + at
 * least one reason were verifiably set — otherwise leaves the page filled
 * for a manual check and says so in a banner.
 */
(function () {
  var E = window.SFEngine;
  if (!E) return;

  chrome.storage.local.get(['pendingFill'], function (res) {
    var data = res && res.pendingFill;
    if (!data) return;
    // Use it once — clear immediately so a refresh doesn't refill/resubmit.
    chrome.storage.local.remove(['pendingFill'], function () {
      fillWhenReady(data, 0);
    });
  });

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function fillWhenReady(data, tries) {
    if (findPhoneInput() || tries > 20) {
      run(data);
    } else {
      setTimeout(function () { fillWhenReady(data, tries + 1); }, 300);
    }
  }

  function norm(s) { return E.normalize(s || ''); }

  function visibleText(el) {
    return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function findPhoneInput() {
    var inputs = document.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (el.placeholder === '01XXXXXXXXXX' || /phone/i.test(el.name || '') || /phone/i.test(el.id || '')) return el;
    }
    return null;
  }

  function labelTextFor(el) {
    var parts = [];
    if (el.id) {
      var lab = document.querySelector('label[for="' + el.id + '"]');
      if (lab) parts.push(visibleText(lab));
    }
    var wrap = el.closest ? el.closest('label') : null;
    if (wrap) parts.push(visibleText(wrap));
    return parts.join(' ');
  }

  function setValue(el, value) {
    if (!el) return false;
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value === value;
  }

  function findField(kind) {
    var inputs = document.querySelectorAll('input, textarea');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      var hay = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '') + ' ' + labelTextFor(el)).toLowerCase();
      if (kind === 'name' && el.tagName === 'INPUT' && /name/.test(hay) && !/phone/.test(hay) && !/parcel/.test(hay)) return el;
      if (kind === 'parcel' && /parcel/.test(hay)) return el;
      if (kind === 'details' && (el.tagName === 'TEXTAREA' || /detail|description|note/.test(hay))) return el;
    }
    return null;
  }

  function tickReasons(wanted) {
    var done = [];
    // Pass 1: real checkboxes matched by label/value text.
    var boxes = document.querySelectorAll('input[type="checkbox"]');
    boxes.forEach(function (cb) {
      var texts = [labelTextFor(cb), cb.value || ''];
      var r = E.matchReason(texts);
      if (r && wanted.indexOf(r) !== -1 && done.indexOf(r) === -1) {
        if (!cb.checked) {
          var lab = cb.closest ? cb.closest('label') : null;
          if (lab) lab.click(); else cb.click();
          if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        if (cb.checked) done.push(r);
      }
    });
    // Pass 2: custom clickable options (labels/divs/spans) with matching text.
    if (done.length < wanted.length) {
      var clickables = document.querySelectorAll('label, li, span, div, button');
      clickables.forEach(function (el) {
        if (done.length >= wanted.length) return;
        var t = visibleText(el);
        if (!t || t.length > 90) return;
        var r = E.matchReason([t]);
        if (r && wanted.indexOf(r) !== -1 && done.indexOf(r) === -1) {
          el.click();
          done.push(r); // optimistic; verified by caller only for checkboxes
        }
      });
    }
    return done;
  }

  function reasonVerified(wanted) {
    var n = 0;
    document.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      if (cb.checked && E.matchReason([labelTextFor(cb), cb.value || '']) &&
          wanted.indexOf(E.matchReason([labelTextFor(cb), cb.value || ''])) !== -1) n++;
    });
    if (n > 0) return n;
    // custom UI: selected-looking elements with matching text
    var sel = document.querySelectorAll('[aria-selected="true"], .selected, .active, .checked');
    sel.forEach(function (el) {
      var r = E.matchReason([visibleText(el)]);
      if (r && wanted.indexOf(r) !== -1) n++;
    });
    return n;
  }

  function banner(msg, ok) {
    var d = document.createElement('div');
    d.textContent = msg;
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:999999;' +
      'padding:12px 16px;font-size:15px;font-weight:600;text-align:center;color:#fff;' +
      'background:' + (ok ? '#0aa655' : '#d64545') + ';';
    document.body.appendChild(d);
  }

  async function run(data) {
    var phoneOk = setValue(findPhoneInput(), data.phone || '');
    var nameOk = setValue(findField('name'), data.name || '');
    if (data.details) setValue(findField('details'), data.details);
    if (data.parcelId) setValue(findField('parcel'), data.parcelId);

    // The reasons live behind a "What happened?" disclosure — open it.
    var opener = null;
    document.querySelectorAll('label, legend, button, div, span, select').forEach(function (el) {
      if (!opener && /what happened/i.test(visibleText(el)) && visibleText(el).length < 60) opener = el;
    });
    if (opener) { try { opener.click(); } catch (e) { /* ignore */ } }
    await sleep(400);

    tickReasons(data.reasons || []);
    await sleep(200);
    var reasonsOk = reasonVerified(data.reasons || []) > 0;

    if (phoneOk && nameOk && reasonsOk) {
      var btn = null;
      document.querySelectorAll('button, input[type="submit"]').forEach(function (el) {
        var t = (visibleText(el) + ' ' + (el.value || '')).toLowerCase();
        if (!btn && /submit report/.test(t)) btn = el;
      });
      if (btn) {
        banner('✅ Muse sob fill koreche — auto submit hocche...', true);
        await sleep(600);
        btn.click();
        return;
      }
    }
    banner('⚠️ Muse kichu field fill koreche — nije check kore Submit report chapo (phone/name/reason thik ache kina dekho)', false);
  }
})();
