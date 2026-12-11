'use strict';
/* SteadFast Fraud Reporter — popup: batch (Excel/CSV/TXT, any text
 * file) + single report.
 *
 * The batch loop itself runs in the background service worker
 * (background.js / runner.js), NOT here: Start sends the prepared
 * rows to the worker, and this popup only renders progress from
 * chrome.storage.local. Closing the popup or switching windows/tabs
 * does not stop the batch; reopening shows live progress again. */

var E = window.SFEngine;
var B = window.SFBatch;
var P = window.SFPresets;
var R = window.SFRunner;

function $(id) { return document.getElementById(id); }

var els = {
  status: $('status'),
  last: $('lastResult'),
  // single
  phone: $('phone'), name: $('custName'), reasons: $('reasons'),
  reasonCount: $('reasonCount'), details: $('details'),
  preset: $('presetSelect'),
  parcelId: $('parcelId'), btn: $('reportBtn'),
  // preset manager (edit / add / delete)
  presetList: $('presetList'), presetEditor: $('presetEditor'),
  presetLabelInput: $('presetLabelInput'),
  presetTextInput: $('presetTextInput'),
  presetSaveBtn: $('presetSaveBtn'), presetCancelBtn: $('presetCancelBtn'),
  presetAddBtn: $('presetAddBtn'), presetResetBtn: $('presetResetBtn'),
  // batch
  file: $('fileInput'), fileInfo: $('fileInfo'), list: $('batchList'),
  start: $('startBtn'), stop: $('stopBtn'), failedBtn: $('failedBtn'),
  template: $('templateBtn'),
  batchPreset: $('batchPreset'), forcePreset: $('forcePreset'),
  // background-batch progress + submitted memory
  progress: $('batchProgress'), progressInfo: $('progressInfo'),
  progressList: $('progressList'), resume: $('resumeBtn'),
  abandon: $('abandonBtn'), fallback: $('fallbackBtn'),
  memoryInfo: $('memoryInfo'), clearMemory: $('clearMemoryBtn')
};

/* ================= tabs ================= */
$('tabBatch').addEventListener('click', function () { showTab('batch'); });
$('tabSingle').addEventListener('click', function () { showTab('single'); });
function showTab(which) {
  $('tabBatch').classList.toggle('active', which === 'batch');
  $('tabSingle').classList.toggle('active', which === 'single');
  $('batchSection').classList.toggle('hidden', which !== 'batch');
  $('singleSection').classList.toggle('hidden', which !== 'single');
}

/* ================= shared status / last result ================= */
function showStatus(kind, message, snippet) {
  els.status.className = kind;
  els.status.textContent = message;
  if (snippet) {
    var s = document.createElement('span');
    s.className = 'snippet';
    s.textContent = snippet;
    els.status.appendChild(s);
  }
}

function renderLast() {
  chrome.storage.local.get(['lastResult'], function (res) {
    var lr = res && res.lastResult;
    if (!lr) { els.last.textContent = ''; return; }
    var when = '';
    try { when = new Date(lr.time).toLocaleString(); } catch (e) { /* ignore */ }
    els.last.textContent = 'Last result: ' + (lr.ok ? '✅ ' : '❌ ') + lr.message + (when ? ' — ' + when : '');
  });
}
function saveLast(ok, message) {
  chrome.storage.local.set({ lastResult: { time: Date.now(), ok: !!ok, message: message } }, renderLast);
}
renderLast();

function downloadText(filename, text) {
  var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
}

/* ================= preset "Ki korse" texts (editable) =================
 * The live list is stored in chrome.storage.local (presetsList) so
 * Sohol can edit / add / delete texts in the 📝 manager below; the
 * 8 built-ins in presets.js are only the first-run seed + Reset.
 * Both dropdowns (single + batch) render from this list and the
 * selections persist by preset id. */
var presetsList = P.seedPresets(); // until storage loads
var presetsLoaded = false;
var singlePresetId = 1;
var batchPresetId = 1;
var batchForce = false;
var appliedPresetText = null; // details-box text put there by a preset
var batchState = null;        // live state from storage (worker-owned)
var submittedMemory = {};     // phone -> timestamp (worker-owned)

function fillPresetOptions(select, includeCustom) {
  select.innerHTML = '';
  presetsList.forEach(function (p) {
    var opt = document.createElement('option');
    opt.value = String(p.id);
    opt.textContent = p.label;
    select.appendChild(opt);
  });
  if (includeCustom) {
    var custom = document.createElement('option');
    custom.value = 'custom';
    custom.textContent = '✍️ Nijer lekha (custom)';
    select.appendChild(custom);
  } else if (!presetsList.length) {
    var none = document.createElement('option');
    none.value = '';
    none.textContent = '— Kono lekha nai, niche 📝 theke add koro —';
    select.appendChild(none);
  }
}

// Rebuild both dropdowns + manager list from presetsList, keeping
// selections where possible. Deleted selection -> first preset (or
// custom when the list is empty). Edited selected preset -> new
// label shows, and the single-mode box refills only if it still
// holds the old preset text untouched.
function renderPresetDropdowns() {
  fillPresetOptions(els.preset, true);
  singlePresetId = P.resolveSelection(presetsList, singlePresetId);
  els.preset.value = String(singlePresetId);
  var sp = P.findPreset(presetsList, singlePresetId);
  if (sp && (appliedPresetText === null
      ? els.details.value === ''
      : els.details.value === appliedPresetText)) {
    els.details.value = sp.text;
    appliedPresetText = sp.text;
  }

  fillPresetOptions(els.batchPreset, false);
  var bp = P.findPreset(presetsList, batchPresetId);
  if (!bp && presetsList.length) bp = presetsList[0];
  if (bp) batchPresetId = bp.id;
  els.batchPreset.value = bp ? String(bp.id) : '';

  renderPresetManager();
  if (presetsLoaded) refreshBatchRows();
}

function savePresets(list) {
  presetsList = list;
  chrome.storage.local.set({ presetsList: list });
  renderPresetDropdowns();
}

/* ---- preset manager UI (📝 edit / add / delete / reset) ---- */
var editingPresetId = null; // null while editor open = adding new

function renderPresetManager() {
  els.presetList.innerHTML = '';
  if (!presetsList.length) {
    var empty = document.createElement('li');
    empty.textContent = 'Kono lekha nai — ➕ diye notun add koro, ba Reset diye original 8 ta ferot ano';
    els.presetList.appendChild(empty);
    return;
  }
  presetsList.forEach(function (p) {
    var li = document.createElement('li');
    var label = document.createElement('span');
    label.className = 'preset-label';
    label.textContent = p.label;
    var editBtn = document.createElement('button');
    editBtn.textContent = '✏️';
    editBtn.title = 'Edit koro';
    editBtn.addEventListener('click', function () { openPresetEditor(p); });
    var delBtn = document.createElement('button');
    delBtn.textContent = '🗑️';
    delBtn.title = 'Delete koro';
    delBtn.addEventListener('click', function () {
      if (!window.confirm('"' + p.label + '" lekha ta delete korba?')) return;
      if (String(editingPresetId) === String(p.id)) closePresetEditor();
      savePresets(P.deletePreset(presetsList, p.id));
      showStatus('ok', '🗑️ Lekha delete hoyeche: ' + p.label);
    });
    li.appendChild(label);
    li.appendChild(editBtn);
    li.appendChild(delBtn);
    els.presetList.appendChild(li);
  });
}

function openPresetEditor(preset) {
  editingPresetId = preset ? preset.id : null;
  els.presetLabelInput.value = preset ? preset.label : '';
  els.presetTextInput.value = preset ? preset.text : '';
  els.presetEditor.classList.remove('hidden');
  els.presetLabelInput.focus();
}
function closePresetEditor() {
  editingPresetId = null;
  els.presetEditor.classList.add('hidden');
}

els.presetAddBtn.addEventListener('click', function () {
  openPresetEditor(null);
});
els.presetCancelBtn.addEventListener('click', closePresetEditor);
els.presetSaveBtn.addEventListener('click', function () {
  var label = els.presetLabelInput.value;
  var text = els.presetTextInput.value;
  var v = P.validatePreset(label, text);
  if (!v.ok) { showStatus('err', '❌ ' + v.errors.join(' • ')); return; }
  if (editingPresetId === null) {
    savePresets(P.addPreset(presetsList, label, text));
    showStatus('ok', '✅ Notun lekha add hoyeche: ' + label.trim());
  } else {
    savePresets(P.updatePreset(presetsList, editingPresetId, label, text));
    showStatus('ok', '✅ Lekha edit hoyeche: ' + label.trim());
  }
  closePresetEditor();
});
els.presetResetBtn.addEventListener('click', function () {
  if (!window.confirm('Original 8 ta lekha ferot anba? Tomar edit/add kora lekha gula chole jabe.')) return;
  closePresetEditor();
  savePresets(P.resetPresets());
  showStatus('ok', '↩️ Original 8 ta lekha ferot esheche');
});

/* ================= single mode ================= */
// Default: preset 1 selected, its text shown in the details box.
// Editing the text switches the select to "Nijer lekha (custom)";
// picking a preset again refills the box with that preset's text.
renderPresetDropdowns();
els.preset.addEventListener('change', function () {
  var p = P.findPreset(presetsList, els.preset.value);
  singlePresetId = p ? p.id : 'custom';
  if (p) {
    els.details.value = p.text;
    appliedPresetText = p.text;
  } else {
    appliedPresetText = null;
    els.details.focus(); // custom: keep whatever is written
  }
  chrome.storage.local.set({ singlePresetId: singlePresetId });
});
els.details.addEventListener('input', function () {
  var p = P.findPreset(presetsList, singlePresetId);
  if (p && els.details.value !== p.text) {
    singlePresetId = 'custom';
    els.preset.value = 'custom';
    appliedPresetText = null;
    chrome.storage.local.set({ singlePresetId: 'custom' });
  }
});

E.REASONS.forEach(function (r) {
  var lab = document.createElement('label');
  var cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.value = r;
  cb.addEventListener('change', onReasonChange);
  lab.appendChild(cb);
  lab.appendChild(document.createTextNode(r));
  els.reasons.appendChild(lab);
});

function chosenReasons() {
  var out = [];
  els.reasons.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
    if (cb.checked) out.push(cb.value);
  });
  return out;
}

function onReasonChange(ev) {
  var chosen = chosenReasons();
  if (chosen.length > 3) {
    if (ev && ev.target) ev.target.checked = false;
    chosen = chosenReasons();
    showStatus('err', 'Sorbochcho 3 ta karon select kora jabe');
  }
  els.reasonCount.textContent = '(' + chosen.length + '/3)';
}

els.btn.addEventListener('click', function () {
  var reasons = chosenReasons();
  var autoNote = '';
  // No reasons ticked? Auto-select — ALWAYS exactly 3: matched from the
  // details text first, then padded with the defaults.
  if (!reasons.length) {
    var auto = B.autoReasons('', els.details.value);
    reasons = auto;
    autoNote = 'Auto 3 ta karon newa hoyeche: ' + auto.join(', ') + '. ';
  }
  var data = {
    phone: els.phone.value.trim(),
    name: els.name.value.trim(),
    reasons: reasons,
    details: els.details.value,
    parcelId: els.parcelId.value.trim()
  };
  var errors = E.validate(data);
  if (errors.length) { showStatus('err', errors.join(' • ')); return; }

  els.btn.disabled = true;
  showStatus('info', autoNote + 'Submit hocche... ektu wait koro');

  E.submitReport(window.fetch.bind(window), data).then(function (result) {
    els.btn.disabled = false;
    if (result.ok) {
      saveLast(true, 'Report submit hoyeche (phone: ' + data.phone + ')');
      showStatus('ok', '✅ ' + autoNote + result.message);
      return;
    }
    if (result.error === 'no_form' || result.error === 'mapping') {
      chrome.storage.local.set({ pendingFill: data }, function () {
        chrome.tabs.create({ url: E.CREATE_URL });
        saveLast(false, 'Auto-submit hoy nai — form page auto-fill hobe (phone: ' + data.phone + ')');
        showStatus('info', 'Auto-submit kora jay nai — form page khule dilam, auto-fill hobe (check kore Submit chapo)');
      });
      return;
    }
    saveLast(false, result.message + ' (phone: ' + data.phone + ')');
    showStatus('err', '❌ ' + result.message, result.snippet || '');
  });
});

/* ================= batch mode (background runner) ================= */
var batch = { rows: [], parsedRows: [] };
var progressHidden = false;   // old done/stopped progress dismissed by new file

// Command channel to the service worker.
function sendMsg(type, extra, cb) {
  var msg = { type: type };
  if (extra) Object.keys(extra).forEach(function (k) { msg[k] = extra[k]; });
  chrome.runtime.sendMessage(msg, function (resp) {
    if (chrome.runtime.lastError) {
      cb({ ok: false, message: 'Background worker ke pai nai: ' + chrome.runtime.lastError.message });
      return;
    }
    cb(resp || { ok: false, message: 'Worker theke response pai nai' });
  });
}

// Load stored state: editable preset list (seeded with the original
// 8 on first run), both preset selections, batch progress, memory.
chrome.storage.local.get(
  ['presetsList', 'singlePresetId', 'batchPresetId', 'batchForce',
   'batchState', 'submittedMemory'],
  function (res) {
    res = res || {};
    var stored = P.normalizePresets(res.presetsList);
    if (stored === null) {
      presetsList = P.seedPresets();
      chrome.storage.local.set({ presetsList: presetsList });
    } else {
      presetsList = stored;
    }
    if (res.singlePresetId !== undefined) singlePresetId = res.singlePresetId;
    if (res.batchPresetId !== undefined) batchPresetId = res.batchPresetId;
    batchForce = !!res.batchForce;
    els.forcePreset.checked = batchForce;
    batchState = res.batchState || null;
    submittedMemory = res.submittedMemory || {};
    presetsLoaded = true;
    renderPresetDropdowns(); // also refreshes batch rows
    renderMemory();
    renderProgress();
  });

function onBatchPresetChange() {
  var p = P.findPreset(presetsList, els.batchPreset.value);
  if (p) batchPresetId = p.id;
  batchForce = els.forcePreset.checked;
  chrome.storage.local.set({ batchPresetId: batchPresetId, batchForce: batchForce });
  refreshBatchRows();
}
els.batchPreset.addEventListener('change', onBatchPresetChange);
els.forcePreset.addEventListener('change', onBatchPresetChange);

// Live updates while the popup is open: the worker rewrites
// batchState after every row and submittedMemory after every success.
chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'local') return;
  if (changes.batchState) {
    batchState = changes.batchState.newValue || null;
    if (batchState && (batchState.status === 'running' ||
                       batchState.status === 'paused')) {
      progressHidden = false;
    }
    renderProgress();
  }
  if (changes.submittedMemory) {
    submittedMemory = changes.submittedMemory.newValue || {};
    renderMemory();
    refreshBatchRows(); // preview skip-marking stays current
  }
  if (changes.lastResult) renderLast();
  if (changes.presetsList) {
    var stored = P.normalizePresets(changes.presetsList.newValue);
    if (stored !== null) {
      presetsList = stored;
      renderPresetDropdowns();
    }
  }
});

// Effective rows = parsed rows + preset applied + submitted-memory
// skips marked. Parsed rows stay pristine, so changing preset/force
// (or memory) re-applies cleanly.
function refreshBatchRows() {
  var p = P.findPreset(presetsList, batchPresetId);
  var rows = B.applyPresetToRows(batch.parsedRows, p ? p.text : '', batchForce);
  batch.rows = R.markSubmittedRows(rows, submittedMemory);
  if (batch.parsedRows.length) {
    renderBatchList();
    updateFileInfo();
  }
}

function updateFileInfo() {
  var ready = 0, already = 0, bad = 0;
  batch.rows.forEach(function (r) {
    if (r.ok) ready++;
    else if (r.alreadySubmitted) already++;
    else bad++;
  });
  els.fileInfo.textContent = 'Mot ' + batch.rows.length + ' ta row — ' +
    ready + ' ta ready' +
    (already ? ', ' + already + ' ta agei report kora (⏭ skip hobe)' : '') +
    (bad ? ', ' + bad + ' ta row e somosya ache (niche ❌ dekho, ogula skip hobe)' : '') +
    (ready && !already && !bad ? ' — sob row thik ache ✅' : '');
}

els.template.addEventListener('click', function () {
  downloadText('steadfast-fraud-template.csv', B.TEMPLATE_CSV);
});

els.file.addEventListener('change', function () {
  var f = els.file.files && els.file.files[0];
  if (!f) return;
  batch.rows = [];
  batch.parsedRows = [];
  els.list.innerHTML = '';
  els.start.disabled = true;
  // A finished batch's progress panel gives way to the new file.
  if (batchState && (batchState.status === 'done' ||
                     batchState.status === 'stopped')) {
    progressHidden = true;
    renderProgress();
  }
  showStatus('info', 'File pora hocche: ' + f.name);

  var done = function (aoa) {
    var parsed = B.rowsFromAOA(aoa);
    if (parsed.error) { showStatus('err', '❌ ' + parsed.error); return; }
    batch.parsedRows = parsed.rows;
    refreshBatchRows();
    updateControls();
    showStatus('ok', '✅ File ready — Start chapo (batch background e cholbe)');
  };
  var fail = function (msg) { showStatus('err', '❌ File porte pari nai: ' + msg); };

  // Decide by CONTENT, not extension: ZIP signature -> Excel (SheetJS),
  // anything else decodable -> text rows. So .txt/.csv/.tsv/.log, an
  // extensionless text file, even a renamed .xlsx — sob cholbe.
  f.arrayBuffer().then(function (buf) {
    var bytes = new Uint8Array(buf);
    var kind = B.sniffFileKind(bytes);
    if (kind === 'xlsx') {
      if (typeof XLSX === 'undefined') { fail('Excel library load hoy nai'); return; }
      try {
        var wb = XLSX.read(bytes, { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        done(XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }));
      } catch (e) { fail(e.message); }
    } else if (kind === 'binary') {
      fail('Ei file ta text ba Excel file na — Excel (.xlsx), CSV ba TXT file dao');
    } else {
      done(B.parseTextRows(B.decodeText(bytes)));
    }
  }).catch(function (e) { fail(e.message); });
});

function renderBatchList() {
  els.list.innerHTML = '';
  batch.rows.forEach(function (r) {
    var li = document.createElement('li');
    li.textContent = 'Row ' + r.row + ': ' + (r.phone || '—') + ' (' + (r.name || 'name nai') + ') — ' +
      (r.ok ? '⏳ ready'
        : (r.alreadySubmitted ? '⏭ ' + r.error : '❌ ' + r.error));
    els.list.appendChild(li);
  });
}

/* ---- progress panel: rendered purely from storage state ---- */
function updateControls() {
  var st = batchState && batchState.status;
  var busy = st === 'running' || st === 'paused';
  els.start.classList.toggle('hidden', busy);
  els.stop.classList.toggle('hidden', st !== 'running');
  els.file.disabled = busy;
  els.batchPreset.disabled = busy;
  els.forcePreset.disabled = busy;
  els.start.disabled = busy || !batch.rows.length;
}

function renderProgress() {
  updateControls();
  if (!batchState || !batchState.rows || !batchState.rows.length ||
      progressHidden) {
    els.progress.classList.add('hidden');
    els.failedBtn.classList.add('hidden');
    return;
  }
  var c = R.counts(batchState);
  var head;
  if (batchState.status === 'running') {
    head = '⏳ Batch background e cholche: ' + c.done + '/' + c.total +
      ' hoyeche (✅ ' + c.ok + ' ❌ ' + c.fail + ' ⏭ ' + c.skipped +
      ') — popup bondho kore onno window/tab e geleo cholte thakbe';
  } else if (batchState.status === 'paused') {
    head = '⏸️ Batch pause hoye ache: ' + c.done + '/' + c.total +
      ' hoyeche (✅ ' + c.ok + ' ❌ ' + c.fail + ' ⏭ ' + c.skipped + ') — ' +
      (batchState.pauseReason || '');
  } else if (batchState.status === 'done') {
    head = '✅ Batch sesh: ' + (batchState.summary || '');
  } else {
    head = '⏹️ Batch theme geche: ' + (batchState.summary || '');
  }
  els.progressInfo.textContent = head;

  els.progressList.innerHTML = '';
  batchState.rows.forEach(function (r) {
    var li = document.createElement('li');
    var icon = r.status === 'ok' ? '✅'
      : r.status === 'fail' ? '❌'
      : r.status === 'skipped' ? '⏭' : '⏳';
    li.textContent = 'Row ' + r.row + ': ' + (r.phone || '—') + ' (' +
      (r.name || 'name nai') + ') — ' + icon + ' ' +
      (r.note || (r.status === 'pending' ? 'baki ache' : r.status));
    els.progressList.appendChild(li);
  });

  var paused = batchState.status === 'paused';
  els.resume.classList.toggle('hidden', !paused);
  els.abandon.classList.toggle('hidden', !paused);
  els.fallback.classList.toggle('hidden',
    !(paused && batchState.fallbackIndex >= 0));
  els.progress.classList.remove('hidden');

  var hasFailed = batchState.rows.some(function (r) {
    return r.status === 'fail' ||
      (r.status === 'skipped' && !r.alreadySubmitted);
  });
  els.failedBtn.classList.toggle('hidden',
    !(hasFailed && batchState.status !== 'running'));
}

/* ---- submitted memory ---- */
function renderMemory() {
  var n = Object.keys(submittedMemory || {}).length;
  els.memoryInfo.textContent = '🧠 Memory: ' + n +
    ' ta number agei report kora ache — file e thakle auto skip hobe';
}

els.clearMemory.addEventListener('click', function () {
  if (!window.confirm('Memory clear korle agei report kora number gula abar report hote pare. Sure clear korba?')) return;
  sendMsg('clearMemory', null, function (resp) {
    if (resp.ok) {
      showStatus('ok', '🧹 Memory clear hoyeche — ekhon sob number abar report kora jabe');
    } else {
      // Worker unreachable: clear directly, same storage key.
      chrome.storage.local.set({ submittedMemory: {} }, function () {
        showStatus('ok', '🧹 Memory clear hoyeche — ekhon sob number abar report kora jabe');
      });
    }
  });
});

/* ---- batch commands ---- */
els.start.addEventListener('click', function () {
  if (batchState && batchState.status === 'running') {
    showStatus('err', '❌ Ekta batch already cholche — seta sesh hote dao ba STOP chapo, tarpor notun batch chalao');
    return;
  }
  if (batchState && batchState.status === 'paused') {
    showStatus('err', '❌ Ekta batch pause hoye ache — age Resume ba Batil koro, tarpor notun batch chalao');
    return;
  }
  if (!batch.rows.length) return;
  progressHidden = false;
  var rows = batch.rows.map(function (r) {
    return {
      row: r.row, phone: r.phone, name: r.name, details: r.details,
      reasons: r.reasons, parcelId: '', ok: r.ok, error: r.error || '',
      alreadySubmitted: !!r.alreadySubmitted
    };
  });
  els.start.disabled = true;
  sendMsg('startBatch', { rows: rows }, function (resp) {
    if (resp.ok) {
      showStatus('info', '▶️ Batch background e shuru hoyeche — ekhon popup bondho kore onno window/tab e jete paro, kaj cholte thakbe. Popup abar khulle progress dekhba');
    } else {
      showStatus('err', '❌ ' + (resp.message || 'Batch shuru kora jay nai'));
      updateControls();
    }
  });
});

els.stop.addEventListener('click', function () {
  sendMsg('stopBatch', null, function (resp) {
    showStatus(resp.ok ? 'info' : 'err',
      resp.ok ? '⏹️ Stop bola hoyeche — cholti row er por theme jabe...'
              : '❌ ' + (resp.message || 'STOP pathano jay nai'));
  });
});

els.resume.addEventListener('click', function () {
  sendMsg('resumeBatch', null, function (resp) {
    showStatus(resp.ok ? 'info' : 'err',
      resp.ok ? '▶️ Batch abar background e cholche — popup bondho kore onno kaj korte paro'
              : '❌ ' + (resp.message || 'Resume kora jay nai'));
  });
});

els.abandon.addEventListener('click', function () {
  if (!window.confirm('Pause howa batch ta batil korba? Baki row gula pathano hobe na.')) return;
  sendMsg('abandonBatch', null, function (resp) {
    showStatus(resp.ok ? 'info' : 'err',
      resp.ok ? 'Batch batil hoyeche — ekhon notun file diye batch chalate paro'
              : '❌ ' + (resp.message || 'Batil kora jay nai'));
  });
});

// Fallback: open the real form page for the paused row, auto-filled
// via the pendingFill the worker stashed (content.js picks it up).
els.fallback.addEventListener('click', function () {
  if (!batchState || batchState.fallbackIndex < 0) return;
  var r = batchState.rows[batchState.fallbackIndex];
  if (!r) return;
  var data = {
    phone: r.phone, name: r.name, reasons: r.reasons,
    details: r.details, parcelId: r.parcelId || ''
  };
  chrome.storage.local.set({ pendingFill: data }, function () {
    chrome.tabs.create({ url: E.CREATE_URL });
    showStatus('info', '⚠️ Form page khule dilam — auto-fill hobe, check kore Submit chapo. Tarpor ekhane Resume chapo baki gula er jonno');
  });
});

els.failedBtn.addEventListener('click', function () {
  if (!batchState) return;
  var lines = ['Phone,Name,Ki korse,Karon,Error'];
  batchState.rows.forEach(function (r) {
    if (r.status === 'fail' ||
        (r.status === 'skipped' && !r.alreadySubmitted)) {
      lines.push([r.phone, r.name, r.details,
        (r.reasons || []).join(' + '), r.note || r.status]
        .map(B.csvEscape).join(','));
    }
  });
  downloadText('steadfast-failed-rows.csv', lines.join('\n') + '\n');
});
