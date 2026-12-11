/*
 * SteadFast Fraud Reporter — background batch runner core.
 *
 * The batch loop used to live in the popup, so clicking another
 * window/tab closed the popup and killed the batch mid-run. Now the
 * loop lives in the MV3 service worker (background.js) and ALL state
 * lives in chrome.storage.local:
 *
 *   batchState      {status: idle|running|paused|stopped|done,
 *                    rows: [{row, phone, name, details, reasons,
 *                            parcelId, status: pending|ok|fail|skipped,
 *                            note, alreadySubmitted}],
 *                    startedAt, finishedAt, summary, pauseReason,
 *                    fallbackIndex, consecFail, stopRequested}
 *   submittedMemory {phone: timestamp} — every successfully submitted
 *                    phone, capped at the last 5000. A phone in memory
 *                    is never reported again (cross-run duplicate
 *                    protection); the popup can clear it.
 *   batchStopRequested — persisted STOP flag, so a stop survives the
 *                    service worker being killed and restarted.
 *
 * The worker rewrites batchState after EVERY row, so closing /
 * reopening the popup (or switching windows) never loses progress:
 * the popup just renders whatever is in storage. If the worker is
 * killed mid-batch (MV3 idle kill, browser restart), on startup it
 * finds status=running with pending rows and resumes automatically.
 *
 * This file is the pure/testable core: storage, submit, sleep and
 * clock are injected. background.js wires it to chrome.* + engine.js;
 * the Node tests wire it to mocks. No real submissions in tests.
 */
(function (global) {
  'use strict';

  var GAP_MS = 4000;          // pause between submissions
  var MEMORY_LIMIT = 5000;    // submitted-phone memory cap
  var STATE_KEY = 'batchState';
  var MEMORY_KEY = 'submittedMemory';
  var STOP_KEY = 'batchStopRequested';
  var ALREADY_NOTE = 'Agei report kora hoyeche — bad dewa holo';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------------- state shape ---------------- */

  // rows: prepared popup rows {row, phone, name, details, reasons,
  // parcelId, ok, error, alreadySubmitted}. Rows that were already
  // bad in the file (invalid / duplicate / in submitted-memory) start
  // as 'skipped' with their note; the rest start 'pending'.
  function createState(rows, now) {
    return {
      status: 'running',
      rows: (rows || []).map(function (r, i) {
        return {
          row: r.row != null ? r.row : i + 1,
          phone: r.phone || '',
          name: r.name || '',
          details: r.details || '',
          reasons: (r.reasons || []).slice(),
          parcelId: r.parcelId || '',
          status: r.ok === false ? 'skipped' : 'pending',
          note: r.ok === false ? (r.error || 'skip') : '',
          alreadySubmitted: !!r.alreadySubmitted
        };
      }),
      startedAt: now,
      finishedAt: null,
      summary: '',
      pauseReason: '',
      fallbackIndex: -1,
      consecFail: 0,
      stopRequested: false
    };
  }

  function counts(state) {
    var c = { total: 0, ok: 0, fail: 0, skipped: 0, pending: 0 };
    ((state && state.rows) || []).forEach(function (r) {
      c.total++;
      if (c[r.status] != null) c[r.status]++;
    });
    c.done = c.ok + c.fail + c.skipped;
    return c;
  }

  function summarize(state) {
    var c = counts(state);
    var s = 'Batch: ' + c.ok + '/' + c.total + ' ta submit hoyeche, ' +
      c.fail + ' ta fail';
    if (c.skipped) s += ', ' + c.skipped + ' ta skip';
    if (state.pauseReason) s += ' — ' + state.pauseReason;
    return s;
  }

  function nextPendingIndex(state) {
    var rows = (state && state.rows) || [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].status === 'pending') return i;
    }
    return -1;
  }

  /* ---------------- submitted memory ---------------- */

  // Preview marking (popup): rows whose phone is already in memory
  // become not-ok skips with a clear note. Pure — returns new rows.
  function markSubmittedRows(rows, memory) {
    memory = memory || {};
    return (rows || []).map(function (r) {
      var copy = {};
      Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
      if (copy.ok && memory[copy.phone]) {
        copy.ok = false;
        copy.alreadySubmitted = true;
        copy.error = ALREADY_NOTE;
      }
      return copy;
    });
  }

  // Add one phone, pruning the OLDEST entries past the cap.
  function addToMemory(memory, phone, now, limit) {
    var out = {};
    Object.keys(memory || {}).forEach(function (k) { out[k] = memory[k]; });
    out[phone] = now;
    limit = limit || MEMORY_LIMIT;
    var keys = Object.keys(out);
    if (keys.length > limit) {
      keys.sort(function (a, b) { return out[a] - out[b]; });
      keys.slice(0, keys.length - limit).forEach(function (k) {
        delete out[k];
      });
    }
    return out;
  }

  /* ---------------- runner ---------------- */

  // deps: {storageGet(keys)->Promise, storageSet(obj)->Promise,
  //        submit(data)->Promise<engine result>, sleep(ms), now(),
  //        gapMs}
  function createRunner(deps) {
    deps = deps || {};
    var get = deps.storageGet;
    var set = deps.storageSet;
    var submit = deps.submit;
    var sleep = deps.sleep || function (ms) {
      return new Promise(function (r) { setTimeout(r, ms); });
    };
    var now = deps.now || function () { return Date.now(); };
    var gapMs = deps.gapMs != null ? deps.gapMs : GAP_MS;

    var active = false;     // loop running in THIS worker instance
    var stopFlag = false;   // in-memory STOP mirror (persisted too)
    var loopPromise = null;

    function save(state) {
      state.summary = summarize(state);
      var o = {};
      o[STATE_KEY] = clone(state);
      return set(o);
    }
    function loadState() {
      return get([STATE_KEY]).then(function (res) {
        return (res && res[STATE_KEY]) || null;
      });
    }
    function loadMemory() {
      return get([MEMORY_KEY]).then(function (res) {
        return (res && res[MEMORY_KEY]) || {};
      });
    }
    function saveLast(ok, message) {
      return set({
        lastResult: { time: now(), ok: !!ok, message: message }
      });
    }
    function blocked() {
      return {
        ok: false, error: 'already_running',
        message: 'Ekta batch already cholche — seta sesh hote dao ba STOP chapo, tarpor notun batch chalao'
      };
    }

    // status: 'done' | 'stopped' | 'paused'. Persists state + the
    // popup's last-result line.
    function finish(state, status) {
      state.status = status;
      if (status !== 'paused') state.finishedAt = now();
      return save(state).then(function () {
        return saveLast(status === 'done' && counts(state).fail === 0,
          state.summary);
      }).then(function () {
        return { ok: true, status: status };
      });
    }

    function stopPersisted() {
      return get([STOP_KEY]).then(function (res) {
        return !!(stopFlag || (res && res[STOP_KEY]));
      });
    }

    // The loop. Owns `state` and rewrites it to storage after every
    // row, so progress is never lost when the popup closes or the
    // worker dies. STOP is honoured after the current row.
    function runLoop(state) {
      if (active) return Promise.resolve(blocked());
      active = true;
      loopPromise = (async function () {
        try {
          while (true) {
            if (await stopPersisted()) {
              state.stopRequested = true;
              state.pauseReason = 'Tumi STOP chapo — batch theme geche';
              return await finish(state, 'stopped');
            }
            var i = nextPendingIndex(state);
            if (i === -1) {
              state.pauseReason = '';
              return await finish(state, 'done');
            }
            var r = state.rows[i];

            // Cross-run duplicate protection, re-checked fresh from
            // storage before every submit (memory may have been
            // updated by an earlier row / earlier run).
            var memory = await loadMemory();
            if (memory[r.phone]) {
              r.status = 'skipped';
              r.alreadySubmitted = true;
              r.note = ALREADY_NOTE;
              await save(state);
              continue; // skip: no gap, straight to the next row
            }

            r.note = 'pathano hocche...';
            await save(state);
            var data = {
              phone: r.phone, name: r.name, reasons: r.reasons,
              details: r.details, parcelId: r.parcelId || ''
            };
            var result;
            try {
              result = await submit(data);
            } catch (e) {
              result = {
                ok: false, error: 'network',
                message: 'Network error: ' + (e && e.message ? e.message : e)
              };
            }

            if (result.ok) {
              r.status = 'ok';
              r.note = 'submit hoyeche';
              state.consecFail = 0;
              // Memory FIRST, then state: if the worker dies between
              // the two writes, the phone is still protected.
              var mo = {};
              mo[MEMORY_KEY] = addToMemory(await loadMemory(), r.phone, now());
              await set(mo);
              await save(state);
            } else if (result.error === 'not_logged_in') {
              // Row NOT submitted — stays pending for Resume.
              r.note = 'Login expire';
              state.pauseReason = '⛔ Login expire hoye geche — browser e SteadFast e login kore popup theke Resume chapo';
              return await finish(state, 'paused');
            } else if (result.error === 'no_form' ||
                       result.error === 'mapping') {
              // Direct submit can't find/map the form. Pause with a
              // clear state; the row is marked skipped (never
              // auto-retried, so a manual fallback submit can't
              // duplicate) and pendingFill is stashed for the
              // auto-fill tab the popup offers.
              r.status = 'skipped';
              r.note = '⚠️ form page e auto-fill hobe — popup theke form khule check kore Submit chapo';
              state.fallbackIndex = i;
              state.pauseReason = '⚠️ Auto-submit e form khuje pai nai — Row ' + r.row +
                ' popup theke form page khule (auto-fill hobe) submit koro, tarpor Resume chapo';
              await set({ pendingFill: data });
              return await finish(state, 'paused');
            } else {
              r.status = 'fail';
              r.note = result.message || 'fail';
              state.consecFail = (state.consecFail || 0) + 1;
              await save(state);
              if (state.consecFail >= 3) {
                state.pauseReason = '⛔ Por por 3 ta fail — site/network e somosya mone hocche, batch thamiye dilam. Ektu pore Resume chapo';
                return await finish(state, 'paused');
              }
            }

            // 4-second gap before the next submission (STOP breaks it).
            if (nextPendingIndex(state) !== -1) {
              var waited = 0;
              while (waited < gapMs && !stopFlag) {
                var step = Math.min(250, gapMs - waited);
                await sleep(step);
                waited += step;
              }
            }
          }
        } catch (e) {
          // Unexpected (storage etc.): pause rather than lose the batch.
          state.pauseReason = '⛔ Batch theme geche (' +
            (e && e.message ? e.message : e) + ') — popup theke Resume chapo';
          try { return await finish(state, 'paused'); }
          catch (e2) { return { ok: false, status: 'paused' }; }
        } finally {
          active = false;
        }
      })();
      return loopPromise;
    }

    // Start a NEW batch. Blocked while one is running (or paused —
    // resume/abandon that one first, so its rows are never lost).
    // Returns as soon as the loop is launched; progress is in storage.
    async function start(rows) {
      if (active) return blocked();
      var existing = await loadState();
      if (existing && existing.status === 'running') return blocked();
      if (existing && existing.status === 'paused') {
        return {
          ok: false, error: 'paused',
          message: 'Ekta batch pause hoye ache — age Resume ba Batil koro, tarpor notun batch chalao'
        };
      }
      stopFlag = false;
      var clear = {};
      clear[STOP_KEY] = false;
      await set(clear);
      var state = createState(rows, now());
      // Defensive: even if the popup's memory copy was stale, phones
      // already reported start as skips.
      var memory = await loadMemory();
      state.rows.forEach(function (r) {
        if (r.status === 'pending' && memory[r.phone]) {
          r.status = 'skipped';
          r.alreadySubmitted = true;
          r.note = ALREADY_NOTE;
        }
      });
      await save(state);
      runLoop(state); // background: not awaited
      return { ok: true, status: 'running' };
    }

    // Resume a paused batch (manual=true, from the popup Resume
    // button) or a running-but-interrupted one (manual=false, worker
    // startup after an MV3 idle kill / browser restart). A paused
    // batch is NEVER auto-resumed — it waits for Sohol.
    async function resume(opts) {
      opts = opts || {};
      if (active) return blocked();
      var state = await loadState();
      if (!state || state.status === 'idle') {
        return { ok: false, error: 'no_batch', message: 'Kono batch nai' };
      }
      if (state.status === 'done' || state.status === 'stopped') {
        return { ok: false, error: 'finished', message: 'Batch sesh hoye geche' };
      }
      if (state.status === 'paused' && !opts.manual) {
        return { ok: false, error: 'paused', message: 'Batch pause hoye ache' };
      }
      if (state.stopRequested || await stopPersisted()) {
        state.stopRequested = true;
        if (!state.pauseReason) {
          state.pauseReason = 'Tumi STOP chapo — batch theme geche';
        }
        return finish(state, 'stopped');
      }
      if (opts.manual) state.consecFail = 0; // fresh chance after a pause
      state.status = 'running';
      state.pauseReason = '';
      state.finishedAt = null;
      stopFlag = false;
      await save(state);
      runLoop(state); // background: not awaited
      return { ok: true, status: 'running' };
    }

    // Worker startup hook: pick up a batch that was running when the
    // worker/browser died. No-op for idle/paused/done/stopped.
    function resumeIfNeeded() {
      return resume({ manual: false }).catch(function () {
        return { ok: false, error: 'resume_failed' };
      });
    }

    // STOP: takes effect after the current row. Persisted, so it is
    // honoured even if the worker restarts before the loop sees it.
    // If no loop is alive in this instance (worker was killed), the
    // stored running batch is finalised as stopped right away.
    async function stop() {
      stopFlag = true;
      var o = {};
      o[STOP_KEY] = true;
      await set(o);
      if (!active) {
        var state = await loadState();
        if (state && state.status === 'running') {
          state.stopRequested = true;
          state.pauseReason = 'Tumi STOP chapo — batch theme geche';
          await finish(state, 'stopped');
        }
      }
      return { ok: true, status: 'stopping' };
    }

    // Abandon a paused (or interrupted) batch so a new one can start.
    async function abandon() {
      if (active) return blocked();
      var state = await loadState();
      if (state && (state.status === 'paused' || state.status === 'running')) {
        stopFlag = true;
        var o = {};
        o[STOP_KEY] = true;
        await set(o);
        state.stopRequested = true;
        state.pauseReason = 'Batch batil kora hoyeche';
        await finish(state, 'stopped');
      }
      return { ok: true, status: 'stopped' };
    }

    function clearMemory() {
      var o = {};
      o[MEMORY_KEY] = {};
      return set(o).then(function () { return { ok: true }; });
    }

    return {
      start: start,
      resume: resume,
      resumeIfNeeded: resumeIfNeeded,
      stop: stop,
      abandon: abandon,
      clearMemory: clearMemory,
      // test/debug helpers
      isActive: function () { return active; },
      idle: function () { return loopPromise || Promise.resolve(); }
    };
  }

  var api = {
    GAP_MS: GAP_MS,
    MEMORY_LIMIT: MEMORY_LIMIT,
    STATE_KEY: STATE_KEY,
    MEMORY_KEY: MEMORY_KEY,
    STOP_KEY: STOP_KEY,
    ALREADY_NOTE: ALREADY_NOTE,
    createState: createState,
    counts: counts,
    summarize: summarize,
    nextPendingIndex: nextPendingIndex,
    markSubmittedRows: markSubmittedRows,
    addToMemory: addToMemory,
    createRunner: createRunner
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SFRunner = api;
})(typeof window !== 'undefined' ? window : globalThis);
