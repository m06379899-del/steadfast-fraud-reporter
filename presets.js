/*
 * SteadFast Fraud Reporter — Sohol's 8 preset "Ki korse" (details)
 * texts, verbatim as he wrote them. Selectable in the popup instead of
 * typing the details every time:
 *   - Single mode: pick a preset (or "Nijer lekha" = custom text).
 *   - Batch mode: rows with an empty details cell get the selected
 *     preset; the force checkbox overrides every row's details.
 * The live list is editable inside the extension (edit / add / delete,
 * stored in chrome.storage.local); the 8 below are the seed + reset
 * values. Shared by popup.js (browser) and the Node tests.
 */
(function (global) {
  'use strict';

  var PRESETS = [
    {
      id: 1,
      label: '1. বিনীত অনুরোধ — রিটার্ন/চার্জ',
      text: 'বিনীত অনুরোধ এই সব বিবেকহীন অমানুষ গুলোকে কখনো অগ্রিম ছাড়া পণ্য পাঠাবেন না। পণ্য রিটার্ন করলে কোনো ডেলিভারি চার্জ দিবে না।'
    },
    {
      id: 2,
      label: '2. ঘুরায় ব্লক করে দেয়',
      text: 'অর্ডার করে ২-৩ দিন ঘুরায় পরে নাম্বার ব্লক করে দেয়। এইসব রাস্তা ঘাটের জন্ম। জাতির শত্রু দেশের শত্রু। অরে মাঝ রাস্তায় দাড়া করায়া ঝাড়ু জুতা দিয়া মারা দরকার।'
    },
    {
      id: 3,
      label: '3. SCAM ALERT (3 SIM)',
      text: 'SCAM ALERT এই লোকের কাছে প্রোডাক্ট পাঠালে নিশ্চিত ক্ষতিগ্রস্ত হবেন।প্রথমে খুব সুন্দরভাবে কথা বলে অর্ডার করবে।এরপর ডেলিভারি দেওয়ার সময় ডেলিভারি ম্যানকে বিভিন্ন ঠিকানায় ঘোরাবে,৩–৪ দিন ধরে বারবার ডেলিভারি ডেট পরিবর্তন করবে,সবশেষে মোবাইল নাম্বার ব্লক করে দেবে।আমাদের সাথে একইভাবে প্রতারণা করেছে।জানা গেছে, এই ব্যক্তি ৩টি আলাদা SIM ব্যবহার করে ব্যবসায়ীদের সাথে এভাবে প্রতারণা করে।সকল ব্যবসায়ীদের অনুরোধ:এই নাম্বার / ব্যক্তির সাথে কোনো ধরনের অর্ডার বা ডিল করবেন না।সতর্ক থাকুন, অন্যদেরও সতর্ক করুন। SCAMMER – BE AWARE'
    },
    {
      id: 4,
      label: '4. ফোন বন্ধ, রিসিভ করে না',
      text: 'অর্ডার নিশ্চিত করে ডেলিভারির সময় ফোন বন্ধ রাখে এবং পার্সেল রিসিভ করে না। সম্পূর্ণ ফালতু ও ভুয়া কাস্টমার।'
    },
    {
      id: 5,
      label: '5. লোকেশনে নিয়ে ফোন ধরে না',
      text: 'বাটপার চারদিন ডেলিভারি ম্যানকে লোকেশনে নিয়ে গিয়ে ফোন ধরে না ডেলিভারি চার্জও দেয়নি'
    },
    {
      id: 6,
      label: '6. প্রতারক থেকে সাবধান (কেন্সেল)',
      text: 'প্রতারক থেকে সাবধান-এক নাম্বার বাটপার অডার করার পর কেন্সেল করবে কুলাঙ্গারের ফোন দিয়ে অর্ডার কনফার্ম করে পাঠাইছি। বাটপার এর কাছে ভুলেও কেউ প্রোডাক্ট বিক্রি করবেন না। মানুষকে কষ্ট দেওয়া মানুষের ক্ষতি করা এই সমস্ত কুলাঙ্গারের কাজ। ভুলেও এদের কাছে কোন পণ্য বিক্রি করবেন না। ফুল পেমেন্ট ছাড়া পার্সেল দেবেন তো আমাদের মত ভোগান্তির এবং লসের শিকার হবে. এই ধরনের মানুষ আছে বলে আজ বাংলাদেশের এই অবস্থা-ফুল পেমেন্ট ছাড়া পার্সেল দেবেন তো আমাদের মত ভোগান্তির এবং লসের শিকার হবে.'
    },
    {
      id: 7,
      label: '7. রিসিভ করে না, চার্জও দেয় না',
      text: 'প্রতারক অর্ডার করে, পন্য রিসিভ করে না ডেলিভারি চার্জও দেয় না ব্যবসায়ীদের ধোঁকা দেওয়াই এদের কাজ। তাই স্পষ্টভাবে বলছি – এই জাতের আবর্জনার কাছে কোন পার্সেল পাঠাবেন না।'
    },
    {
      id: 8,
      label: '8. অগ্রিম চার্জ ছাড়া দিবেন না',
      text: 'অতীতে কন*ডমের এত প্রচার,প্রসার না থাকায় এই বেয়াদব নাম্বার ওয়ানের জন্ম। যারা এই বেয়াদবকে পার্সেল দিবেন অগ্রীম ডেলিভারি চার্জ নিয়ে নিবেন।পার্সেল এরিয়াতে যাবার পর ফোন রিসিভ করে না,পার্সেল নেয় না। রাস্তার ** খান*কি মা*গির পোলা কে কেউ ডেলিভারি চার্জ ছাড়া মাল দিবেন না, মা*গির পোলা মাল অর্ডার দিয়ে সব কিছু ব্লক করে দেয়, ডেলিভারি চার্জ এর টাকা ছাড়া কেউ অর্ডার দিবেন মারা খাবেন সাবধান।'
    }
  ];

  /* ============ editable presets (pure list helpers) ============
   * The live list lives in chrome.storage.local (key presetsList) so
   * Sohol can edit / add / delete texts inside the extension. The 8
   * built-ins above are only the SEED: used on first run and by the
   * "Original 8 ta ferot ano (Reset)" button. All helpers below are
   * pure (list in -> new list out, inputs never mutated) so the Node
   * tests can cover them without chrome APIs. Seed ids stay 1–8;
   * added presets get unique string ids. */

  var LABEL_MAX = 60;
  var TEXT_MAX = 2000;

  function clonePreset(p) {
    return { id: p.id, label: p.label, text: p.text };
  }

  function seedPresets() {
    return PRESETS.map(clonePreset);
  }

  function resetPresets() {
    return seedPresets();
  }

  // Find in a list (default: the seed list). Ids compare as strings,
  // so seed id 1 matches both 1 and "1", and custom string ids work.
  function findPreset(list, id) {
    if (id === null || id === undefined || id === '' || id === 'custom') {
      return null;
    }
    var arr = Array.isArray(list) ? list : PRESETS;
    for (var i = 0; i < arr.length; i++) {
      if (String(arr[i].id) === String(id)) return arr[i];
    }
    return null;
  }

  function presetById(id, list) {
    return findPreset(list, id);
  }

  function validatePreset(label, text) {
    var errors = [];
    var l = String(label == null ? '' : label).trim();
    var t = String(text == null ? '' : text).trim();
    if (!l) errors.push('Label (choto naam) khali rakha jabe na');
    else if (l.length > LABEL_MAX) {
      errors.push('Label sorbochcho ' + LABEL_MAX + ' character hobe');
    }
    if (!t) errors.push('Ki korse lekha khali rakha jabe na');
    else if (t.length > TEXT_MAX) {
      errors.push('Lekha sorbochcho ' + TEXT_MAX + ' character hobe');
    }
    return { ok: errors.length === 0, errors: errors };
  }

  function newPresetId() {
    return 'p' + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 8);
  }

  // Append a preset. Assumes validatePreset passed (popup checks
  // first); label/text are trimmed. Optional id for tests.
  function addPreset(list, label, text, id) {
    var arr = (Array.isArray(list) ? list : []).map(clonePreset);
    arr.push({
      id: id !== undefined ? id : newPresetId(),
      label: String(label).trim(),
      text: String(text).trim()
    });
    return arr;
  }

  // Edit label/text in place (id kept). Unknown id -> list unchanged.
  function updatePreset(list, id, label, text) {
    return (Array.isArray(list) ? list : []).map(function (p) {
      if (String(p.id) !== String(id)) return clonePreset(p);
      return {
        id: p.id,
        label: String(label).trim(),
        text: String(text).trim()
      };
    });
  }

  function deletePreset(list, id) {
    return (Array.isArray(list) ? list : [])
      .filter(function (p) { return String(p.id) !== String(id); })
      .map(clonePreset);
  }

  // Which option a dropdown should show for a remembered selection:
  // "custom" stays custom; a still-existing preset keeps its id; a
  // deleted/unknown id falls back to the first preset, or "custom"
  // when the list is empty.
  function resolveSelection(list, selectedId) {
    if (selectedId === 'custom') return 'custom';
    var found = findPreset(list, selectedId);
    if (found) return found.id;
    if (Array.isArray(list) && list.length) return list[0].id;
    return 'custom';
  }

  // Sanitise a stored value. Returns null when there is nothing
  // usable stored (key absent / not an array) — the caller then
  // seeds. A stored empty array is a real user state (all deleted)
  // and is kept empty.
  function normalizePresets(raw) {
    if (!Array.isArray(raw)) return null;
    var out = [];
    raw.forEach(function (p) {
      if (!p || p.id === null || p.id === undefined || p.id === '') return;
      var label = String(p.label == null ? '' : p.label).trim();
      var text = String(p.text == null ? '' : p.text).trim();
      if (!label || !text) return;
      out.push({ id: p.id, label: label, text: text });
    });
    return out;
  }

  var api = {
    PRESETS: PRESETS,
    presetById: presetById,
    findPreset: findPreset,
    seedPresets: seedPresets,
    resetPresets: resetPresets,
    validatePreset: validatePreset,
    addPreset: addPreset,
    updatePreset: updatePreset,
    deletePreset: deletePreset,
    resolveSelection: resolveSelection,
    normalizePresets: normalizePresets,
    newPresetId: newPresetId,
    LABEL_MAX: LABEL_MAX,
    TEXT_MAX: TEXT_MAX
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SFPresets = api;
})(typeof window !== 'undefined' ? window : globalThis);
