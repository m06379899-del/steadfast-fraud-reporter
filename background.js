'use strict';
/*
 * SteadFast Fraud Reporter — MV3 service worker.
 *
 * Owns the batch loop so it keeps running when the popup closes or
 * Sohol switches to another window/tab (~100 rows at a 4s gap ≈
 * 7 minutes). All progress lives in chrome.storage.local (see
 * runner.js); the popup only sends commands and renders storage.
 *
 * fetch runs with credentials:'include' (inside engine.submitReport)
 * plus the steadfast.com.bd host permission, so the logged-in
 * SteadFast session cookies ride along exactly as from the popup.
 */
importScripts('engine.js', 'runner.js');

var runner = SFRunner.createRunner({
  storageGet: function (keys) {
    return new Promise(function (resolve) {
      chrome.storage.local.get(keys, resolve);
    });
  },
  storageSet: function (obj) {
    return new Promise(function (resolve) {
      chrome.storage.local.set(obj, resolve);
    });
  },
  submit: function (data) {
    return SFEngine.submitReport(fetch.bind(self), data);
  }
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.type) return;
  var p = null;
  if (msg.type === 'startBatch') p = runner.start(msg.rows || []);
  else if (msg.type === 'stopBatch') p = runner.stop();
  else if (msg.type === 'resumeBatch') p = runner.resume({ manual: true });
  else if (msg.type === 'abandonBatch') p = runner.abandon();
  else if (msg.type === 'clearMemory') p = runner.clearMemory();
  else return;
  p.then(sendResponse).catch(function (e) {
    sendResponse({ ok: false, message: String((e && e.message) || e) });
  });
  return true; // async sendResponse
});

// If the worker was killed mid-batch (MV3 idle kill / browser
// restart), storage still says status=running with pending rows —
// pick the batch up from the next pending row. A paused batch is
// left alone until Sohol presses Resume in the popup.
runner.resumeIfNeeded();
