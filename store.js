/*
  AP Gains: everything saved on this device goes through this file.

  Three small records live in the browser's localStorage:
    apgains.sessions.v1  finished workouts (the history)
    apgains.active.v1    the workout in progress, if any
    apgains.meta.v1      device-only notes (date of the last export, mic state)

  Only calendar dates are stored. No clock values are stored anywhere.
*/
(function (root) {
  'use strict';

  var KEY = {
    sessions: 'apgains.sessions.v1',
    active: 'apgains.active.v1',
    meta: 'apgains.meta.v1'
  };
  var APP_ID = 'ap-gains';
  var FORMAT = 1;

  var storageOk = true;   // false when the browser refuses to save
  var mem = {};           // keeps the app usable for this visit if saving fails
  var db = null;          // { nextId, sessions }
  var active;             // undefined = not loaded yet, null = none
  var meta = null;

  /* ---------- raw storage ---------- */

  function rawGet(key) {
    try {
      var v = root.localStorage.getItem(key);
      if (v === null && Object.prototype.hasOwnProperty.call(mem, key)) return mem[key];
      return v;
    } catch (e) {
      storageOk = false;
      return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
    }
  }

  function rawSet(key, val) {
    mem[key] = val;
    try {
      root.localStorage.setItem(key, val);
      delete mem[key];
      storageOk = true;
      return true;
    } catch (e) {
      storageOk = false;
      return false;
    }
  }

  function rawDel(key) {
    delete mem[key];
    try { root.localStorage.removeItem(key); } catch (e) { storageOk = false; }
  }

  function readJSON(key) {
    var s = rawGet(key);
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch (e) {
      // Keep a copy of anything unreadable instead of silently writing over it.
      try { root.localStorage.setItem(key + '.unreadable', s); } catch (e2) { /* nothing more to do */ }
      return null;
    }
  }

  /* ---------- cleaning: every saved or imported record passes through here ---------- */

  function str(v) { return typeof v === 'string' ? v : ''; }

  function isYmd(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v); }

  function cleanNums(nums) {
    try {
      return root.Reader && root.Reader.clean ? root.Reader.clean(nums) : null;
    } catch (e) {
      return null;
    }
  }

  function cleanSessionItem(it) {
    if (!it || typeof it !== 'object' || typeof it.liftId !== 'string' || !it.liftId) return null;
    var text = str(it.text);
    return {
      liftId: it.liftId,
      name: str(it.name) || it.liftId,
      machine: str(it.machine),
      target: str(it.target),
      optional: str(it.optional),
      done: !!it.done,
      text: text,
      swap: str(it.swap),
      swapId: str(it.swapId),
      nums: text.trim() ? cleanNums(it.nums) : null,
      manual: !!it.manual
    };
  }

  function cleanCustomLift(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = str(raw.id).trim();
    var name = str(raw.name).trim();
    if (!id || !name) return null;
    return {
      id: id,
      name: name,
      muscle: str(raw.muscle).trim(),
      bodyweight: !!raw.bodyweight,
      machine: str(raw.machine).trim()
    };
  }

  function cleanSession(s) {
    if (!s || typeof s !== 'object' || !isYmd(s.date) || typeof s.workoutId !== 'string' || !s.workoutId) return null;
    if (!Array.isArray(s.items)) return null;
    var items = [];
    for (var i = 0; i < s.items.length; i++) {
      var it = cleanSessionItem(s.items[i]);
      if (it) items.push(it);
    }
    var id = typeof s.id === 'number' && isFinite(s.id) && s.id > 0 ? Math.floor(s.id) : 0;
    return { id: id, date: s.date, workoutId: s.workoutId, name: str(s.name) || s.workoutId, items: items };
  }

  function cleanActiveItem(it) {
    if (!it || typeof it !== 'object') return null;
    var text = str(it.text);
    var ts = typeof it.targetSets === 'number' && isFinite(it.targetSets) && it.targetSets > 0
      ? Math.min(20, Math.floor(it.targetSets))
      : 0;
    var out = {
      done: !!it.done,
      text: text,
      swap: str(it.swap),
      swapId: str(it.swapId),
      nums: text.trim() ? cleanNums(it.nums) : null,
      manual: !!it.manual,
      autoKey: str(it.autoKey),
      autoDone: !!it.autoDone,
      targetSets: ts
    };
    if (!out.done && !out.text.trim() && !out.swap.trim() && !out.swapId.trim() && !out.targetSets) return null;
    return out;
  }

  function cleanActive(a) {
    if (!a || typeof a !== 'object' || typeof a.workoutId !== 'string' || !a.workoutId) return null;
    if (!a.items || typeof a.items !== 'object' || Array.isArray(a.items)) return null;
    var items = {};
    var count = 0;
    Object.keys(a.items).forEach(function (liftId) {
      var it = cleanActiveItem(a.items[liftId]);
      if (it) { items[liftId] = it; count++; }
    });
    if (!count) return null;
    return { workoutId: a.workoutId, date: isYmd(a.date) ? a.date : '', items: items };
  }

  // Builds a clean { nextId, sessions, customLifts } and reports how many entries were unreadable.
  function cleanDb(d) {
    var out = { nextId: 1, sessions: [], customLifts: [] };
    var skipped = 0;
    var list = d && Array.isArray(d.sessions) ? d.sessions : [];
    var used = {};
    var maxId = 0;
    var needId = [];
    list.forEach(function (raw) {
      var s = cleanSession(raw);
      if (!s) { skipped++; return; }
      if (s.id && !used[s.id]) {
        used[s.id] = true;
        if (s.id > maxId) maxId = s.id;
      } else {
        s.id = 0;
        needId.push(s);
      }
      out.sessions.push(s);
    });
    var next = d && typeof d.nextId === 'number' && isFinite(d.nextId) ? Math.floor(d.nextId) : 1;
    if (next <= maxId) next = maxId + 1;
    if (next < 1) next = 1;
    needId.forEach(function (s) { s.id = next++; });
    out.nextId = next;

    var seenL = {};
    var cl = d && Array.isArray(d.customLifts) ? d.customLifts : [];
    cl.forEach(function (raw) {
      var l = cleanCustomLift(raw);
      if (!l || seenL[l.id]) return;
      seenL[l.id] = true;
      out.customLifts.push(l);
    });
    return { db: out, skipped: skipped };
  }

  /* ---------- loading and saving ---------- */

  function loadDb() {
    if (!db) db = cleanDb(readJSON(KEY.sessions)).db;
    return db;
  }

  function saveDb() {
    return rawSet(KEY.sessions, JSON.stringify(db));
  }

  function loadActive() {
    if (active === undefined) active = cleanActive(readJSON(KEY.active));
    return active;
  }

  function loadMeta() {
    if (!meta) {
      var m = readJSON(KEY.meta);
      meta = {
        lastExport: m && isYmd(m.lastExport) ? m.lastExport : '',
        micOff: !!(m && m.micOff)
      };
    }
    return meta;
  }

  /* ---------- public ---------- */

  var Store = {

    ok: function () { return storageOk; },

    // Finished workouts, oldest first. Treat the result as read-only.
    sessions: function () { return loadDb().sessions; },

    sessionById: function (id) {
      var list = loadDb().sessions;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },

    // Saves a finished workout and returns the stored copy.
    addSession: function (session) {
      var d = loadDb();
      var s = cleanSession({ id: d.nextId, date: session.date, workoutId: session.workoutId, name: session.name, items: session.items });
      if (!s) return null;
      s.id = d.nextId;
      d.nextId += 1;
      d.sessions.push(s);
      saveDb();
      return s;
    },

    updateSession: function (session) {
      if (!session || !session.id) return null;
      var d = loadDb();
      var idx = -1;
      for (var i = 0; i < d.sessions.length; i++) if (d.sessions[i].id === session.id) { idx = i; break; }
      if (idx < 0) return null;
      var s = cleanSession(session);
      if (!s) return null;
      s.id = session.id;
      d.sessions[idx] = s;
      d.sessions.sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return a.id - b.id;
      });
      saveDb();
      return s;
    },

    customLifts: function () { return loadDb().customLifts; },

    addCustomLift: function (spec) {
      var name = str(spec && spec.name).trim();
      if (!name) return null;
      var d = loadDb();
      var lower = name.toLowerCase();
      for (var i = 0; i < d.customLifts.length; i++) {
        if (d.customLifts[i].name.toLowerCase() === lower) {
          if (spec.muscle) d.customLifts[i].muscle = str(spec.muscle).trim();
          if (spec.bodyweight != null) d.customLifts[i].bodyweight = !!spec.bodyweight;
          saveDb();
          return d.customLifts[i];
        }
      }
      var slug = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'lift';
      var id = 'custom-' + slug;
      var n = 2;
      while (d.customLifts.some(function (l) { return l.id === id; })) { id = 'custom-' + slug + '-' + (n++); }
      var entry = cleanCustomLift({
        id: id,
        name: name,
        muscle: spec.muscle || '',
        bodyweight: !!spec.bodyweight,
        machine: spec.machine || ''
      });
      if (!entry) return null;
      d.customLifts.push(entry);
      saveDb();
      return entry;
    },

    deleteSession: function (id) {
      var d = loadDb();
      d.sessions = d.sessions.filter(function (s) { return s.id !== id; });
      saveDb();
    },

    // The workout in progress (a live object) or null.
    active: function () { return loadActive(); },

    // Pass the workout in progress to save it, or null to clear it.
    saveActive: function (a) {
      active = a || null;
      if (active) return rawSet(KEY.active, JSON.stringify(active));
      rawDel(KEY.active);
      return true;
    },

    meta: function () { return loadMeta(); },

    saveMeta: function (m) {
      meta = { lastExport: isYmd(m && m.lastExport) ? m.lastExport : '', micOff: !!(m && m.micOff) };
      return rawSet(KEY.meta, JSON.stringify(meta));
    },

    // Everything needed to rebuild this device's data.
    exportObject: function (todayYmd) {
      var d = loadDb();
      return {
        app: APP_ID,
        format: FORMAT,
        exportedOn: isYmd(todayYmd) ? todayYmd : '',
        nextId: d.nextId,
        sessions: d.sessions,
        customLifts: d.customLifts,
        active: cleanActive(loadActive())
      };
    },

    // Looks at a parsed backup file without changing anything.
    inspect: function (obj) {
      if (!obj || typeof obj !== 'object' || obj.app !== APP_ID || !Array.isArray(obj.sessions)) {
        return { ok: false };
      }
      var res = cleanDb(obj);
      return {
        ok: true,
        sessions: res.db.sessions.length,
        customLifts: res.db.customLifts.length,
        skipped: res.skipped,
        exportedOn: isYmd(obj.exportedOn) ? obj.exportedOn : '',
        hasActive: !!cleanActive(obj.active)
      };
    },

    // Replaces everything on this device with the contents of a backup.
    importObject: function (obj) {
      var info = Store.inspect(obj);
      if (!info.ok) return info;
      db = cleanDb(obj).db;
      var saved = saveDb();
      Store.saveActive(cleanActive(obj.active));
      info.saved = saved;
      return info;
    },

    reset: function () {
      db = { nextId: 1, sessions: [], customLifts: [] };
      active = null;
      meta = { lastExport: '', micOff: false };
      rawDel(KEY.sessions);
      rawDel(KEY.active);
      rawDel(KEY.meta);
    }
  };

  root.Store = Store;
})(typeof window !== 'undefined' ? window : this);
