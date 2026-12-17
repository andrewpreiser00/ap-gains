/*
  AP Gains: screens and behavior.

  The training program is in program.js, the number reader in reader.js and
  saving in store.js. This file draws the five screens and wires them up.

  House rule: nothing here measures or shows clock values. Only calendar
  dates are used.
*/
(function () {
  'use strict';

  var PROGRAM = window.PROGRAM;
  var Reader = window.Reader;
  var Store = window.Store;
  var appEl = document.getElementById('app');

  var UI_KEY = 'apgains.ui.v1';     // remembers where the Workout screen was scrolled to
  var START_WEEK = '2026-11-30';    // first training week tracked by the app
  var WORKOUTS = [];                // cleaned copy of the program
  var LIFTS = {};                   // lift id -> lift
  var LIBRARY = [];                 // built-in categorized swap lifts/machines
  var MUSCLE_GROUPS = ['Chest', 'Back', 'Side Delts', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves'];
  var notice = '';                  // one line shown once at the top of Home
  var restoreScroll = false;        // true only while starting up
  var keptScroll = false;
  var historyLift = '';             // last lift picked on the History screen
  var historyRange = '8w';          // '4w' | '8w' | 'all'
  var historyExcludeSwaps = true;   // exclude swapped machines from lift charts & PRs
  var editingSession = false;       // true when editing a finished session
  var sessionBackHash = '';         // where "Back" on a session screen returns to
  var renderedWeekMon = '';         // week Monday currently shown on Home
  var redrawCharts = null;
  var cleanup = null;               // undoes listeners of the screen being left
  var sheetEl = null;
  var sheetReturnFocus = null;
  var lastDownloadUrl = '';

  /* ====================================================================
     Small helpers
     ==================================================================== */

  function add(node, kids) {
    if (kids == null) return node;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (c) {
      if (c == null || c === false || c === '') return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  // el('p', { class: 'x', text: 'Hello', onclick: fn }, [children])
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, '');
        else n.setAttribute(k, String(v));
      });
    }
    return add(n, kids);
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, text) {
    var n = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, String(attrs[k])); });
    if (text != null) n.appendChild(document.createTextNode(String(text)));
    return n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function ymdFromDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function ptParts(now) {
    var d = now || new Date();
    try {
      var fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      });
      var map = {};
      fmt.formatToParts(d).forEach(function (p) { map[p.type] = p.value; });
      return {
        ymd: map.year + '-' + map.month + '-' + map.day,
        hour: parseInt(map.hour, 10),
        minute: parseInt(map.minute, 10)
      };
    } catch (e) {
      return {
        ymd: ymdFromDate(d),
        hour: d.getHours(),
        minute: d.getMinutes()
      };
    }
  }

  function today() {
    return ptParts().ymd;
  }

  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function parts(ymd) {
    var p = String(ymd || '').split('-');
    return { y: +p[0], m: +p[1], d: +p[2] };
  }

  function addDays(ymd, delta) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    return ymdFromDate(new Date(p.y, p.m - 1, p.d + delta));
  }

  // Training week runs Mon-Sun and resets every Monday at 12:01 AM PT.
  function currentWeekStart(now) {
    var pt = ptParts(now);
    var p = parts(pt.ymd);
    var d = new Date(p.y, p.m - 1, p.d);
    var day = d.getDay();
    var back = (day + 6) % 7;
    if (day === 1 && pt.hour === 0 && pt.minute < 1) back = 7;
    return ymdFromDate(new Date(p.y, p.m - 1, p.d - back));
  }

  function weekStartOf(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    var d = new Date(p.y, p.m - 1, p.d);
    var back = (d.getDay() + 6) % 7;
    return ymdFromDate(new Date(p.y, p.m - 1, p.d - back));
  }

  // "Mon, Nov 30" and the year too when it is not this year.
  function fmtDate(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    var d = new Date(p.y, p.m - 1, p.d);
    var s = DAY_NAMES[d.getDay()] + ', ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getDate();
    if (p.y !== new Date().getFullYear()) s += ', ' + p.y;
    return s;
  }

  // "Nov 30" for chart axes and week ranges.
  function fmtShort(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    return MONTH_NAMES[p.m - 1] + ' ' + p.d;
  }

  function fmtWeekRange(monYmd) {
    var sunYmd = addDays(monYmd, 6);
    var a = parts(monYmd), b = parts(sunYmd);
    var s = fmtShort(monYmd) + ' \u2013 ' + fmtShort(sunYmd);
    if (a.y !== new Date().getFullYear() || b.y !== new Date().getFullYear()) s += ', ' + b.y;
    return s;
  }

  function titleCaseWord(w) {
    return w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
  }

  function focusItems(str) {
    if (!str) return [];
    return String(str).split(/[,·]/).map(function (part) {
      return part.trim().split(/\s+/).map(function (word) {
        return word.split('-').map(titleCaseWord).join('-');
      }).join(' ');
    }).filter(Boolean);
  }

  function focusPills(str) {
    var items = focusItems(str);
    if (!items.length) return null;
    return el('div', { class: 'focus-pills' }, items.map(function (item) {
      return el('span', { class: 'focus-pill', text: item });
    }));
  }

  function fmtNum(v) {
    return String(Math.round(v * 100) / 100);
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* ---------- the number reader, wrapped so it can never break a screen ---------- */

  function readNums(text, hint) {
    try { return (Reader && Reader.read(text, hint)) || null; } catch (e) { return null; }
  }
  function formatNums(nums) {
    try { return nums && Reader ? Reader.format(nums) : ''; } catch (e) { return ''; }
  }
  function statsOf(nums) {
    try { if (nums && Reader) return Reader.stats(nums); } catch (e) { /* fall through */ }
    return { topWeight: null, totalReps: 0, sets: 0 };
  }
  function setsOf(nums) {
    return nums && Array.isArray(nums.sets) ? nums.sets : [];
  }
  function setPills(nums, compact, onPick, activeIdx) {
    var sets = setsOf(nums);
    if (!sets.length) return null;
    return el('div', { class: 'set-pills' + (compact ? ' compact' : '') }, sets.map(function (s, idx) {
      var val = s.w != null ? fmtNum(s.w) + ' lb \u00d7 ' + s.r : plural(s.r, 'rep', 'reps');
      var inner = [
        el('span', { class: 'set-idx', text: 'S' + (idx + 1) }),
        el('span', { class: 'set-val', text: val })
      ];
      if (typeof onPick === 'function') {
        return el('button', {
          type: 'button',
          class: 'set-pill editable' + (activeIdx === idx ? ' editing' : ''),
          'aria-label': 'Edit set ' + (idx + 1) + ': ' + val,
          onclick: function () { onPick(idx); }
        }, inner);
      }
      return el('span', { class: 'set-pill' + (activeIdx === idx ? ' current' : '') }, inner);
    }));
  }

  /* ====================================================================
     The program
     ==================================================================== */

  function posInt(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? Math.round(n) : null;
  }

  function loadProgram() {
    if (!PROGRAM || !Array.isArray(PROGRAM.workouts) || !PROGRAM.workouts.length) return false;
    var seenW = {};
    PROGRAM.workouts.forEach(function (w, wi) {
      if (!w || !w.name) return;
      var wid = String(w.id || 'workout-' + (wi + 1));
      while (seenW[wid]) wid += '-again';
      seenW[wid] = true;
      var lifts = [];
      (Array.isArray(w.lifts) ? w.lifts : []).forEach(function (l) {
        if (!l || !l.name) return;
        var id = String(l.id || wid + '-' + l.name).trim();
        while (LIFTS[id]) id += '-again';   // two lifts must never share one history
        var sets = posInt(l.sets);
        var lo = posInt(l.repsLow);
        var hi = posInt(l.repsHigh);
        if (lo == null) lo = hi;
        if (hi == null) hi = lo;
        if (lo != null && hi != null && lo > hi) { var t = lo; lo = hi; hi = t; }
        var target = l.target ? String(l.target)
          : (sets && lo ? sets + ' x ' + (lo === hi ? lo : lo + ' to ' + hi) : '');
        var lift = {
          id: id,
          workoutId: wid,
          name: String(l.name),
          muscle: l.muscle ? String(l.muscle) : '',
          bodyweight: !!l.bodyweight,
          aliases: Array.isArray(l.aliases) ? l.aliases.map(String) : [],
          machine: l.machine ? String(l.machine) : '',
          sets: sets,
          repsLow: lo,
          repsHigh: hi,
          target: target,
          why: l.why ? String(l.why) : '',
          cues: l.cues ? String(l.cues) : '',
          optional: l.optional ? (l.optional === true ? 'Optional' : String(l.optional)) : ''
        };
        LIFTS[id] = lift;
        lifts.push(lift);
      });
      WORKOUTS.push({
        id: wid,
        name: String(w.name),
        tag: w.tag ? String(w.tag) : '',
        day: w.day ? String(w.day) : '',
        focus: w.focus ? String(w.focus) : '',
        lifts: lifts
      });
    });
    if (Array.isArray(PROGRAM.library)) {
      var seenLib = {};
      PROGRAM.library.forEach(function (l) {
        if (!l || !l.id || !l.name || seenLib[l.id] || LIFTS[l.id]) return;
        seenLib[l.id] = true;
        LIBRARY.push({
          id: String(l.id),
          name: String(l.name),
          muscle: l.muscle ? String(l.muscle) : '',
          bodyweight: !!l.bodyweight,
          machine: l.machine ? String(l.machine) : '',
          aliases: Array.isArray(l.aliases) ? l.aliases.map(String) : []
        });
      });
    }
    return WORKOUTS.length > 0;
  }

  function catalogLifts() {
    var out = [], seen = {}, seenName = {};
    function pushEntry(entry) {
      var nm = String(entry.name || '').trim().toLowerCase();
      if (!entry.id || seen[entry.id] || (nm && seenName[nm])) return;
      seen[entry.id] = true;
      if (nm) seenName[nm] = true;
      out.push(entry);
    }
    WORKOUTS.forEach(function (w) {
      w.lifts.forEach(function (l) {
        pushEntry({
          id: l.id,
          name: l.name,
          muscle: l.muscle || muscleOf(l.id, l.name),
          bodyweight: !!l.bodyweight,
          machine: l.machine || '',
          aliases: l.aliases || [],
          source: 'program'
        });
      });
    });
    LIBRARY.forEach(function (l) {
      pushEntry({
        id: l.id,
        name: l.name,
        muscle: l.muscle || muscleOf(l.id, l.name),
        bodyweight: !!l.bodyweight,
        machine: l.machine || '',
        aliases: l.aliases || [],
        source: 'library'
      });
    });
    (Store.customLifts ? Store.customLifts() : []).forEach(function (l) {
      if (!l || !l.id) return;
      pushEntry({
        id: l.id,
        name: l.name,
        muscle: l.muscle || muscleOf(l.id, l.name),
        bodyweight: !!l.bodyweight,
        machine: l.machine || '',
        aliases: [],
        source: 'custom'
      });
    });
    return out;
  }

  function findCatalogLift(idOrName) {
    if (!idOrName) return null;
    var key = String(idOrName).trim();
    if (!key) return null;
    var all = catalogLifts();
    for (var i = 0; i < all.length; i++) if (all[i].id === key) return all[i];
    var low = key.toLowerCase();
    for (var j = 0; j < all.length; j++) {
      var l = all[j];
      if (l.name.toLowerCase() === low) return l;
      for (var k = 0; k < l.aliases.length; k++) {
        if (String(l.aliases[k]).toLowerCase() === low) return l;
      }
    }
    return null;
  }

  function resolveSwap(item) {
    if (!item) return null;
    var sid = item.swapId ? String(item.swapId).trim() : '';
    var sname = item.swap ? String(item.swap).trim() : '';
    if (!sid && !sname) return null;
    return (sid && findCatalogLift(sid)) || (sname && findCatalogLift(sname)) || null;
  }

  function effectiveLiftId(item) {
    if (!item) return '';
    var sname = item.swap ? String(item.swap).trim() : '';
    var sid = item.swapId ? String(item.swapId).trim() : '';
    if (sid || sname) {
      var sw = resolveSwap(item);
      if (sw) return sw.id;
      return 'swap-text:' + (sname || sid).toLowerCase();
    }
    return item.liftId;
  }

  function effectiveLiftName(item) {
    if (!item) return '';
    var sw = resolveSwap(item);
    if (sw) return sw.name;
    if (item.swap && String(item.swap).trim()) return String(item.swap).trim();
    return (LIFTS[item.liftId] && LIFTS[item.liftId].name) || item.name;
  }

  function effectiveMuscle(item) {
    if (!item) return '';
    var sw = resolveSwap(item);
    if (sw) return sw.muscle || muscleOf(sw.id, sw.name);
    if (item.swap && String(item.swap).trim()) return muscleOf('', item.swap) || muscleOf(item.liftId, item.name);
    return muscleOf(item.liftId, item.name);
  }

  function isItemBodyweight(item) {
    if (!item) return false;
    var sw = resolveSwap(item);
    if (sw) return !!sw.bodyweight;
    var base = LIFTS[item.liftId];
    return !!(base && base.bodyweight);
  }

  function workoutById(id) {
    for (var i = 0; i < WORKOUTS.length; i++) if (WORKOUTS[i].id === id) return WORKOUTS[i];
    return null;
  }

  function readerHint(lift) {
    if (!lift || !lift.sets || !lift.repsLow || !lift.repsHigh) return undefined;
    return { sets: lift.sets, repsMin: lift.repsLow, repsMax: lift.repsHigh };
  }

  /* ====================================================================
     Looking things up in the history
     ==================================================================== */

  function hasText(item) { return !!(item && item.text && item.text.trim()); }

  // Most recent written update where the effective lift matches targetId, before `before`.
  function lastUpdate(targetId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var items = list[i].items;
      for (var j = 0; j < items.length; j++) {
        if (hasText(items[j]) && effectiveLiftId(items[j]) === targetId) {
          return { session: list[i], item: items[j], index: i };
        }
      }
    }
    return null;
  }

  // Most recent update with readable numbers matching effectiveLiftId, before `before`.
  function lastNumbers(targetId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var items = list[i].items;
      for (var j = 0; j < items.length; j++) {
        if (hasText(items[j]) && items[j].nums && effectiveLiftId(items[j]) === targetId) {
          return { session: list[i], item: items[j], index: i };
        }
      }
    }
    return null;
  }

  // Every written update for targetId (both direct/swapped-into entries AND swapped-away slot entries), newest first.
  function updatesFor(targetId) {
    var list = Store.sessions();
    var out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var items = list[i].items;
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (!hasText(it)) continue;
        var effId = effectiveLiftId(it);
        if (effId === targetId) {
          out.push({
            session: list[i],
            item: it,
            index: i,
            swappedAway: false,
            viaSlot: it.liftId !== targetId ? ((LIFTS[it.liftId] && LIFTS[it.liftId].name) || it.name) : ''
          });
        } else if (it.liftId === targetId) {
          out.push({
            session: list[i],
            item: it,
            index: i,
            swappedAway: true,
            viaSlot: ''
          });
        }
      }
    }
    return out;
  }

  function lastDone(workoutId) {
    var list = Store.sessions();
    for (var i = list.length - 1; i >= 0; i--) if (list[i].workoutId === workoutId) return list[i].date;
    return '';
  }

  // "up 2 reps from last session", "down 5 lb and up 3 reps from last session", "same as last session"
  function versus(cur, prev, tail) {
    var a = statsOf(cur);
    var b = statsOf(prev);
    if (!a.sets || !b.sets) return '';
    var out = [];
    if (a.topWeight != null && b.topWeight != null && a.topWeight !== b.topWeight) {
      out.push((a.topWeight > b.topWeight ? 'up ' : 'down ') + fmtNum(Math.abs(a.topWeight - b.topWeight)) + ' lb');
    }
    if (a.totalReps !== b.totalReps) {
      var dr = Math.abs(a.totalReps - b.totalReps);
      out.push((a.totalReps > b.totalReps ? 'up ' : 'down ') + plural(dr, 'rep', 'reps'));
    }
    if (!out.length) return 'same as ' + tail;
    return out.join(' and ') + ' from ' + tail;
  }

  function capFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function titleCase(s) {
    return String(s || '').replace(/(^|[\s\-\/,(])([a-z])/g, function (_, sep, ch) {
      return sep + ch.toUpperCase();
    });
  }

  // One short hint, only when numbers were read from the previous update.
  function progression(lift, last) {
    if (!last || !last.item.nums || lift.optional || !lift.repsHigh) return '';
    var sets = last.item.nums.sets;
    if (!Array.isArray(sets) || !sets.length) return '';
    var enoughSets = !lift.sets || sets.length >= lift.sets;
    var allAtTop = enoughSets && sets.every(function (s) { return s.r >= lift.repsHigh; });
    return allAtTop ? 'Add weight today (smallest jump).' : 'Same weight, beat last time by a rep.';
  }

  /* ====================================================================
     Confirmation sheet (slides up from the bottom, within thumb reach)
     ==================================================================== */

  function closeSheet() {
    if (!sheetEl) return;
    sheetEl.remove();
    sheetEl = null;
    document.removeEventListener('keydown', sheetKeys);
    if (sheetReturnFocus && document.contains(sheetReturnFocus)) {
      try { sheetReturnFocus.focus(); } catch (e) { /* not focusable any more */ }
    }
    sheetReturnFocus = null;
  }

  function sheetKeys(e) {
    if (e.key === 'Escape') closeSheet();
  }

  // opts: { title, body, actions: [{ label, kind: 'primary' | 'danger' | '', fn }] }
  function openSheet(opts) {
    closeSheet();
    sheetReturnFocus = document.activeElement;
    var box = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title }, [
      el('h2', { text: opts.title }),
      opts.body ? el('p', { text: opts.body }) : null
    ]);
    var buttons = [];
    opts.actions.forEach(function (a) {
      var b = el('button', {
        type: 'button',
        class: 'btn' + (a.kind ? ' ' + a.kind : ''),
        text: a.label,
        onclick: function () { closeSheet(); if (a.fn) a.fn(); }
      });
      buttons.push(b);
      box.appendChild(b);
    });
    sheetEl = el('div', { class: 'scrim' }, [box]);
    sheetEl.addEventListener('click', function (e) { if (e.target === sheetEl) closeSheet(); });
    document.body.appendChild(sheetEl);
    document.addEventListener('keydown', sheetKeys);
    // Put focus on the safest choice (the last button is always the "do nothing" one).
    if (buttons.length) { try { buttons[buttons.length - 1].focus(); } catch (e) { /* fine */ } }
  }

  /* ====================================================================
     Shared page pieces
     ==================================================================== */

  function show(kids, pageClass) {
    appEl.textContent = '';
    appEl.className = 'page' + (pageClass ? ' ' + pageClass : '');
    document.documentElement.setAttribute('data-mode', 'dark');
    add(appEl, kids);
  }

  function topBar(title, kicker, badge) {
    return el('header', { class: 'bar' }, [
      kicker ? el('p', { class: 'kicker', text: kicker }) : null,
      el('div', { class: 'bar-row' }, [
        el('h1', { text: title }),
        badge ? el('span', { class: 'stat-pill', text: badge }) : null
      ])
    ]);
  }

  function dockIcon(kind) {
    var s = sv('svg', { class: 'dock-ico', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    if (kind === 'history') {
      s.appendChild(sv('path', { d: 'M4 18V6M4 18h16M8 14l4-4 3 3 5-6', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    } else if (kind === 'guide') {
      s.appendChild(sv('path', { d: 'M6 4h11a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 13h13', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    } else {
      s.appendChild(sv('circle', { cx: 12, cy: 12, r: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }));
      s.appendChild(sv('path', { d: 'M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    }
    return s;
  }

  function metaCell(label, value, wide) {
    return el('div', { class: 'meta-cell' + (wide ? ' wide' : '') }, [
      el('span', { class: 'k', text: label }),
      el('span', { class: 'v', text: value })
    ]);
  }

  // A big button pinned to the bottom edge, so going back never needs a stretch.
  function bottomBack(href, label) {
    return el('nav', { class: 'dock', 'aria-label': 'Back' }, [
      el('a', { class: 'btn', href: href, text: label })
    ]);
  }

  function storageWarning() {
    if (Store.ok()) return null;
    return el('p', { class: 'warn', role: 'alert', text: 'This browser is not letting the app save. Updates will be lost when you close it. Check that Private Browsing is off.' });
  }

  /* ====================================================================
     1. Home (Weekly Tracker)
     ==================================================================== */

  function sessionsInWeek(monYmd) {
    var sunYmd = addDays(monYmd, 6);
    return Store.sessions().filter(function (s) {
      return s.date >= monYmd && s.date <= sunYmd;
    });
  }

  function earliestWeekStart(fallback) {
    var list = Store.sessions();
    var min = fallback < START_WEEK ? START_WEEK : fallback;
    list.forEach(function (s) {
      var ws = weekStartOf(s.date);
      if (ws && ws >= START_WEEK && ws < min) min = ws;
    });
    return min;
  }

  function weekLabel(monYmd, thisWeekMon) {
    if (monYmd === thisWeekMon) return 'This week';
    if (monYmd === addDays(thisWeekMon, -7)) return 'Last week';
    return 'Week of ' + fmtShort(monYmd);
  }

  function liftSummaryText(it) {
    if (hasText(it)) {
      var formatted = formatNums(it.nums);
      return formatted || it.text.trim();
    }
    return it.done ? 'Checked' : '';
  }

  function workoutStartHandler(w) {
    return function (e) {
      var a = Store.active();
      if (a && a.workoutId !== w.id && workoutById(a.workoutId)) {
        e.preventDefault();
        askSwitch(a, w);
      }
    };
  }

  function viewHome(weekParam) {
    var thisWeekMon = currentWeekStart();
    var weekMon = weekParam ? weekStartOf(weekParam) : '';
    if (!weekMon || weekMon > thisWeekMon) weekMon = thisWeekMon;
    if (weekMon < START_WEEK) weekMon = START_WEEK;
    renderedWeekMon = weekMon;

    var isCurrentWeek = weekMon === thisWeekMon;
    var earliestMon = earliestWeekStart(START_WEEK);
    var prevMon = addDays(weekMon, -7);
    var nextMon = addDays(weekMon, 7);
    var canPrev = weekMon > earliestMon;
    var canNext = !isCurrentWeek;

    var active = Store.active();
    var weekSessions = sessionsInWeek(weekMon);
    var completedByWorkout = {};
    weekSessions.forEach(function (s) {
      if (!completedByWorkout[s.workoutId]) completedByWorkout[s.workoutId] = [];
      completedByWorkout[s.workoutId].push(s);
    });

    var doneWorkoutsCount = 0;
    WORKOUTS.forEach(function (w) {
      if (completedByWorkout[w.id] && completedByWorkout[w.id].length) doneWorkoutsCount++;
    });
    var pct = WORKOUTS.length ? Math.round((doneWorkoutsCount / WORKOUTS.length) * 100) : 0;

    var kids = [topBar('AP Gains', 'Weekly tracker', doneWorkoutsCount + ' / ' + WORKOUTS.length + ' done')];

    if (notice) {
      kids.push(el('p', { class: 'notice', role: 'status', text: notice }));
      notice = '';
    }
    kids.push(storageWarning());

    // Week switcher + progress bar
    var weekFill = el('div', { class: 'progress-fill' });
    weekFill.style.width = pct + '%';
    kids.push(el('section', { class: 'week-bar', 'aria-label': 'Week selector' }, [
      el('div', { class: 'week-nav' }, [
        canPrev
          ? el('a', { class: 'week-btn', href: '#/week/' + prevMon, 'aria-label': 'Previous week', text: '\u2039' })
          : el('span', { class: 'week-btn', 'aria-disabled': 'true', text: '\u2039' }),
        el('div', { class: 'week-mid' }, [
          el('span', { class: 'week-title', text: weekLabel(weekMon, thisWeekMon) }),
          el('span', { class: 'week-range', text: fmtWeekRange(weekMon) })
        ]),
        canNext
          ? el('a', { class: 'week-btn', href: nextMon === thisWeekMon ? '#/' : '#/week/' + nextMon, 'aria-label': 'Next week', text: '\u203a' })
          : el('span', { class: 'week-btn', 'aria-disabled': 'true', text: '\u203a' })
      ]),
      el('div', { class: 'progress-track' }, [weekFill])
    ]));

    // Build cards split into Remaining (or In Progress) vs Accomplished
    var activeCards = [];
    var todoCards = [];
    var doneCards = [];
    var missedCards = [];

    WORKOUTS.forEach(function (w) {
      var doneList = completedByWorkout[w.id] || [];
      var inProgress = isCurrentWeek && !!(active && active.workoutId === w.id);
      var liftCount = plural(w.lifts.length, 'lift', 'lifts');

      if (inProgress) {
        var cProg = el('a', {
          class: 'card next',
          href: '#/workout/' + encodeURIComponent(w.id)
        }, [
          el('div', { class: 'hero' }, [
            el('div', { class: 'hero-badges' }, [
              el('span', { class: 'badge', text: 'In progress' }),
              w.tag ? el('span', { class: 'tag', text: w.tag }) : null
            ]),
            el('h2', { text: w.name })
          ]),
          focusPills(w.focus),
          el('div', { class: 'card-meta' }, [
            metaCell('Suggested day', w.day || 'Flexible'),
            metaCell('Volume', liftCount)
          ]),
          el('span', { class: 'cta', text: 'Resume workout' })
        ]);
        activeCards.push(cProg);
      }

      if (doneList.length) {
        for (var di = doneList.length - 1; di >= 0; di--) {
          var sess = doneList[di];
          var checkedCount = sess.items.filter(function (it) { return it.done; }).length;
          var summaryRows = [];
          if (!isCurrentWeek) {
            sess.items.forEach(function (it) {
              var pills = it.nums ? setPills(it.nums, true) : null;
              if (pills) {
                summaryRows.push(el('div', { class: 'lift-sum-block' }, [
                  el('span', { class: 'lift-sum-name', text: it.name }),
                  pills
                ]));
              } else {
                var summary = liftSummaryText(it);
                if (!summary) return;
                summaryRows.push(el('div', { class: 'lift-sum-row' }, [
                  el('span', { class: 'lift-sum-name', text: it.name }),
                  el('span', { class: 'lift-sum-val', text: summary })
                ]));
              }
            });
          }
          var backTarget = isCurrentWeek ? '#/' : '#/week/' + weekMon;
          var doneCard = el('a', {
            class: 'card done-week',
            href: '#/analytics/session/' + sess.id,
            onclick: (function (bt) { return function () { sessionBackHash = bt; }; })(backTarget)
          }, [
            el('div', { class: 'card-top' }, [
              el('h2', { text: w.name }),
              el('span', { class: 'badge done', text: 'Completed' })
            ]),
            focusPills(w.focus),
            el('div', { class: 'card-meta' }, [
              metaCell('Completed', fmtDate(sess.date)),
              metaCell('Checked', checkedCount + ' / ' + sess.items.length + ' lifts')
            ]),
            summaryRows.length ? el('div', { class: 'lift-summary' }, summaryRows) : null,
            el('div', { class: 'card-foot' }, [
              el('span', { text: 'View full session \u203a' }),
              isCurrentWeek ? el('button', {
                type: 'button',
                class: 'again-link',
                text: 'Do again',
                onclick: (function (wo) {
                  return function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    var a = Store.active();
                    if (a && a.workoutId !== wo.id && workoutById(a.workoutId)) {
                      askSwitch(a, wo);
                      return;
                    }
                    location.hash = '#/workout/' + encodeURIComponent(wo.id);
                  };
                })(w)
              }) : null
            ])
          ]);
          doneCards.push(doneCard);
        }
      } else if (!inProgress) {
        if (isCurrentWeek) {
          var prior = lastDone(w.id);
          var todoCard = el('a', {
            class: 'card',
            href: '#/workout/' + encodeURIComponent(w.id)
          }, [
            el('div', { class: 'card-top' }, [
              el('h2', { text: w.name }),
              w.tag ? el('span', { class: 'tag', text: w.tag }) : null
            ]),
            focusPills(w.focus),
            el('div', { class: 'card-meta' }, [
              metaCell('Suggested day', w.day || 'Flexible'),
              metaCell('Last done', prior ? fmtDate(prior) : 'Not yet')
            ]),
            el('span', { class: 'cta', text: 'Start workout' })
          ]);
          todoCard.addEventListener('click', workoutStartHandler(w));
          todoCards.push(todoCard);
        } else {
          missedCards.push(el('div', { class: 'card missed-week' }, [
            el('div', { class: 'card-top' }, [
              el('h2', { text: w.name }),
              el('span', { class: 'tag', text: 'Not done' })
            ]),
            focusPills(w.focus)
          ]));
        }
      }
    });

    if (activeCards.length) {
      kids.push(el('h2', { class: 'section', text: 'In progress' }));
      kids.push(el('div', { class: 'cards' }, activeCards));
    }

    if (isCurrentWeek) {
      kids.push(el('h2', { class: 'section', text: 'To do this week' }));
      if (todoCards.length) {
        kids.push(el('div', { class: 'cards' }, todoCards));
      } else if (!activeCards.length) {
        kids.push(el('p', { class: 'notice', text: 'All ' + WORKOUTS.length + ' workouts completed this week. Resets Monday at 12:01 AM.' }));
      }
      if (doneCards.length) {
        kids.push(el('h2', { class: 'section', text: 'Accomplished this week' }));
        kids.push(el('div', { class: 'cards' }, doneCards));
      }
    } else {
      kids.push(el('h2', { class: 'section', text: 'Accomplished' }));
      if (doneCards.length) {
        kids.push(el('div', { class: 'cards' }, doneCards));
      } else {
        kids.push(el('p', { class: 'empty', text: 'No workouts logged this week.' }));
      }
      if (missedCards.length) {
        kids.push(el('h2', { class: 'section', text: 'Not done' }));
        kids.push(el('div', { class: 'cards' }, missedCards));
      }
      kids.push(el('a', { class: 'btn', href: '#/', text: 'Back to this week' }));
    }

    // Pinned to the bottom edge so the three links are always under the thumb.
    kids.push(el('nav', { class: 'dock three', 'aria-label': 'More' }, [
      el('a', { class: 'btn', href: '#/analytics' }, [dockIcon('history'), el('span', { text: 'Analytics' })]),
      el('a', { class: 'btn', href: '#/how' }, [dockIcon('guide'), el('span', { text: 'Guide' })]),
      el('a', { class: 'btn', href: '#/settings' }, [dockIcon('settings'), el('span', { text: 'Settings' })])
    ]));

    show(kids, 'home docked');
  }

  // One workout is open and he tapped a different one.
  function askSwitch(active, wanted) {
    var open = workoutById(active.workoutId);
    openSheet({
      title: open.name + ' is still open',
      body: 'Finish or discard it before starting ' + wanted.name + '.',
      actions: [
        { label: 'Go back to ' + open.name, kind: 'primary', fn: function () { location.hash = '#/workout/' + encodeURIComponent(open.id); } },
        { label: 'Discard ' + open.name + ' and start ' + wanted.name, kind: 'danger', fn: function () {
          Store.saveActive(null);
          location.hash = '#/workout/' + encodeURIComponent(wanted.id);
        } },
        { label: 'Cancel' }
      ]
    });
  }

  /* ====================================================================
     2. Workout (the checklist)
     ==================================================================== */

  function blankItem() {
    return { done: false, text: '', swap: '', swapId: '', nums: null, manual: false, autoKey: '', autoDone: false, targetSets: 0 };
  }

  function readUi() {
    try { return JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveUi(workoutId) {
    try { localStorage.setItem(UI_KEY, JSON.stringify({ w: workoutId, y: Math.round(window.pageYOffset || 0) })); } catch (e) { /* not important */ }
  }

  function buildSession(w, active, date) {
    return {
      date: date,
      workoutId: w.id,
      name: w.name,
      items: w.lifts.map(function (l) {
        var it = active.items[l.id] || blankItem();
        var text = it.text && it.text.trim() ? it.text : '';
        return {
          liftId: l.id,
          name: l.name,
          machine: l.machine,
          target: l.target,
          optional: l.optional,
          done: !!it.done,
          text: text,
          swap: (it.swap || '').trim(),
          swapId: (it.swapId || '').trim(),
          nums: text ? (it.nums || null) : null,
          manual: !!(text && it.manual)
        };
      })
    };
  }

  function viewWorkout(id) {
    var w = workoutById(id);
    if (!w) { history.replaceState(null, '', '#/'); viewHome(); return; }

    var open = Store.active();
    if (open && open.workoutId !== w.id && workoutById(open.workoutId)) {
      // Another workout is in progress. Show Home and ask what to do.
      history.replaceState(null, '', '#/');
      viewHome();
      askSwitch(open, w);
      return;
    }

    var afterMount = [];
    var commitPendingCallbacks = [];
    var closed = false;

    function getItem(liftId) {
      var a = Store.active();
      return (a && a.workoutId === w.id && a.items[liftId]) || null;
    }

    // Change one lift's saved state. Everything is written to the device right away.
    function touch(liftId, change) {
      if (closed) return;
      var a = Store.active();
      if (!a || a.workoutId !== w.id) a = { workoutId: w.id, date: today(), items: {} };
      var it = a.items[liftId] || (a.items[liftId] = blankItem());
      change(it);
      if (!it.done && !(it.text && it.text.trim()) && !(it.swap && it.swap.trim()) && !(it.swapId && it.swapId.trim()) && !it.targetSets) delete a.items[liftId];
      Store.saveActive(Object.keys(a.items).length ? a : null);
      discardBtn.hidden = !Store.active();
      saveWarn.hidden = Store.ok();
      updateProgress();
    }

    /* ---------- one row per lift ---------- */

    function liftRow(lift) {
      var hint = readerHint(lift);
      var start = getItem(lift.id) || blankItem();
      var uid = lift.id.replace(/[^a-zA-Z0-9_-]/g, '_');

      var li = el('li', { class: 'lift' });

      var chk = el('input', { type: 'checkbox', class: 'check', id: 'c-' + uid, 'aria-label': 'Done: ' + lift.name });
      chk.checked = !!start.done;

      var machineP = el('p', { class: 'machine' });
      var insteadP = el('p', { class: 'instead' });
      var titleLbl = el('label', { for: 'c-' + uid, text: titleCase(lift.name) });
      var targetP = null;
      if (lift.sets && lift.repsLow) {
        var repsText = (lift.repsLow === lift.repsHigh ? String(lift.repsLow) : (lift.repsLow + '\u2013' + lift.repsHigh)) + ' reps';
        targetP = el('p', { class: 'target' }, [
          plural(lift.sets, 'set', 'sets'),
          el('span', { class: 'target-sep', text: ' / ', 'aria-hidden': 'true' }),
          repsText
        ]);
      } else if (lift.target) {
        targetP = el('p', { class: 'target', text: lift.target });
      }

      var head = el('div', { class: 'lift-head' }, [
        el('div', { class: 'lift-title' }, [
          lift.optional ? el('span', { class: 'opt', text: lift.optional }) : null,
          el('h2', null, [titleLbl]),
          targetP,
          machineP,
          insteadP
        ]),
        chk
      ]);
      li.appendChild(head);

      var goalHost = el('div', { class: 'goal-host', hidden: true });
      var lastHost = el('div', { class: 'last-host', hidden: true });
      li.appendChild(goalHost);
      li.appendChild(lastHost);
      var lastOpen = false;

      var defaultSets = lift.sets || 3;
      var editingIdx = -1;

      if (start.text && !start.nums) {
        var migrated = readNums(start.text, hint);
        if (migrated) start.nums = migrated;
      }

      function targetSetsOf(cur) {
        return cur && cur.targetSets > 0 ? cur.targetSets : defaultSets;
      }

      function currentSwapLift(cur) {
        return cur ? resolveSwap(cur) : null;
      }

      function currentIsBodyweight(cur) {
        var sw = currentSwapLift(cur);
        return !!(sw ? sw.bodyweight : lift.bodyweight);
      }

      var setsStatus = el('span', { class: 'sets-status' });
      var stepMinus = el('button', { type: 'button', class: 'step-btn', text: '\u2212', 'aria-label': 'Decrease sets for ' + lift.name });
      var stepVal = el('span', { class: 'step-val' });
      var stepPlus = el('button', { type: 'button', class: 'step-btn', text: '+', 'aria-label': 'Add set for ' + lift.name });
      var setsBar = el('div', { class: 'sets-bar' }, [
        setsStatus,
        el('div', { class: 'set-stepper' }, [stepMinus, stepVal, stepPlus])
      ]);

      var pillsHost = el('div', { class: 'set-pills-host', hidden: true });

      var entryLbl = el('span', { class: 'set-entry-lbl', text: 'Set 1' });
      var rIn = el('input', {
        type: 'text',
        inputmode: 'numeric',
        pattern: '[0-9]*',
        id: 'r-' + uid,
        class: 'set-in set-in-r',
        placeholder: 'Reps',
        enterkeyhint: lift.bodyweight ? 'done' : 'next',
        autocomplete: 'off',
        'aria-label': 'Reps'
      });
      var wIn = el('input', {
        type: 'text',
        inputmode: 'decimal',
        id: 'w-' + uid,
        class: 'set-in set-in-w',
        placeholder: 'Weight',
        enterkeyhint: 'done',
        autocomplete: 'off',
        'aria-label': 'Weight in pounds'
      });
      var goBtn = el('button', { type: 'button', class: 'set-go', text: 'Enter' });

      var editMsg = el('span', { class: 'set-edit-msg' });
      var delSetBtn = el('button', { type: 'button', class: 'set-mini-btn danger', text: 'Delete' });
      var cancelEditBtn = el('button', { type: 'button', class: 'set-mini-btn', text: 'Cancel' });
      var editBar = el('div', { class: 'set-edit-bar', hidden: true }, [
        editMsg,
        el('div', { class: 'set-edit-btns' }, [delSetBtn, cancelEditBtn])
      ]);

      var entryRow = el('div', { class: 'set-entry' + (lift.bodyweight ? ' bw' : '') }, [entryLbl, rIn, wIn, goBtn]);
      var entryBox = el('div', { class: 'sets-entry-wrap' }, [
        entryRow,
        editBar
      ]);
      var doneNote = el('p', { class: 'sets-done-note', hidden: true, text: 'Tap any set above to edit, or + to add a set.' });

      li.appendChild(el('div', { class: 'sets-wrap' }, [
        setsBar,
        pillsHost,
        entryBox,
        doneNote
      ]));

      var swapBtn = el('button', { type: 'button', class: 'lift-action', text: '\u2194 Swap lift', 'aria-expanded': 'false' });
      var whyBtn = (lift.why || lift.cues)
        ? el('button', { type: 'button', class: 'lift-action', text: 'Why & how', 'aria-expanded': 'false' })
        : null;
      li.appendChild(el('div', { class: 'lift-actions' }, [swapBtn, whyBtn]));

      var swapActiveBar = el('div', { class: 'swap-active-bar', hidden: true });
      var swapSearch = el('input', {
        type: 'text',
        id: 's-' + uid,
        class: 'swap-input',
        placeholder: 'Search lifts or type a new name...',
        autocomplete: 'off',
        enterkeyhint: 'search',
        'aria-label': 'Search lifts to swap'
      });
      var swapList = el('div', { class: 'swap-list' });
      var showCreateBtn = el('button', { type: 'button', class: 'chip', text: '+ Add new lift' });

      var createName = el('input', {
        type: 'text',
        class: 'swap-input',
        placeholder: 'Lift or machine name',
        autocomplete: 'off',
        enterkeyhint: 'done'
      });
      var chosenMuscle = muscleOf(lift.id, lift.name) || MUSCLE_GROUPS[0];
      var muscleButtons = [];
      var musclePick = el('div', { class: 'muscle-pick' }, MUSCLE_GROUPS.map(function (m) {
        var b = el('button', {
          type: 'button',
          class: 'muscle-pill-btn' + (m === chosenMuscle ? ' on' : ''),
          text: m,
          onclick: function () {
            chosenMuscle = m;
            muscleButtons.forEach(function (btn, idx) {
              btn.classList.toggle('on', MUSCLE_GROUPS[idx] === chosenMuscle);
            });
          }
        });
        muscleButtons.push(b);
        return b;
      }));
      var createBwChk = el('input', { type: 'checkbox' });
      var createBox = el('div', { class: 'swap-create', hidden: true }, [
        el('label', { class: 'k', text: 'New lift name' }),
        createName,
        el('label', { class: 'k', text: 'Muscle group' }),
        musclePick,
        el('label', { class: 'bw-toggle' }, [createBwChk, el('span', { text: 'Bodyweight (reps only, no weight)' })]),
        el('div', { class: 'swap-create-btns' }, [
          el('button', { type: 'button', class: 'btn primary', text: 'Save & use', onclick: saveCustomSwap }),
          el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: function () { createBox.hidden = true; showCreateBtn.hidden = false; } })
        ])
      ]);

      var swapBox = el('div', { class: 'panel swap-panel', hidden: true }, [
        swapActiveBar,
        el('label', { class: 'k', for: 's-' + uid, text: 'Swap lift or machine' }),
        swapSearch,
        swapList,
        showCreateBtn,
        createBox
      ]);
      li.appendChild(swapBox);

      var whyBox = null;
      if (whyBtn) {
        whyBox = el('div', { class: 'panel', hidden: true }, [
          lift.why ? el('p', null, [el('span', { class: 'k', text: 'Why ' }), lift.why]) : null,
          lift.cues ? el('p', null, [el('span', { class: 'k', text: 'How ' }), lift.cues]) : null
        ]);
        li.appendChild(whyBox);
      }

      /* ----- drawing the parts that change ----- */

      function drawMachine(cur) {
        var swap = cur && cur.swap ? cur.swap.trim() : '';
        var activeTitle = titleCase(swap || lift.name);
        titleLbl.textContent = activeTitle;
        chk.setAttribute('aria-label', 'Done: ' + activeTitle);
        insteadP.textContent = '';
        if (swap) {
          machineP.textContent = '';
          machineP.classList.remove('swapped');
          machineP.hidden = true;
          add(insteadP, [
            'Swapped for ' + titleCase(lift.name) + ' \u00b7 ',
            el('button', {
              type: 'button',
              class: 'swap-reset-link',
              text: 'Reset',
              onclick: function () { chooseSwap(null); }
            })
          ]);
          insteadP.hidden = false;
        } else {
          machineP.textContent = lift.machine;
          machineP.classList.remove('swapped');
          machineP.hidden = !machineP.textContent;
          insteadP.hidden = true;
        }
      }

      function fmtCompactSet(s) {
        if (!s) return '';
        return s.w != null ? fmtNum(s.w) + '\u00d7' + s.r : plural(s.r, 'rep', 'reps');
      }

      function bestPrevSet(prevSets) {
        if (!prevSets || !prevSets.length) return null;
        return prevSets.reduce(function (best, s) {
          var bw = best.w != null ? best.w : -1;
          var sw = s.w != null ? s.w : -1;
          if (sw !== bw) return sw > bw ? s : best;
          return s.r > best.r ? s : best;
        }, prevSets[0]);
      }

      function drawLast(cur, activeIdx, setsCount, targetSets) {
        var sw = currentSwapLift(cur);
        var swapName = cur && cur.swap ? cur.swap.trim() : '';
        var targetId = cur ? effectiveLiftId({ liftId: lift.id, swap: swapName, swapId: cur.swapId }) : lift.id;
        var last = targetId ? lastUpdate(targetId) : null;

        goalHost.textContent = '';
        var tip = progression(lift, last);
        if (tip) {
          var addWeight = tip.indexOf('Add weight') === 0;
          goalHost.appendChild(el('div', { class: 'goal-bar' }, [
            el('span', { class: 'goal-badge', text: addWeight ? 'ADD WEIGHT' : 'BEAT REPS' }),
            el('span', { class: 'goal-text', text: addWeight ? 'Smallest jump today' : 'Same weight, +1 rep' })
          ]));
          goalHost.hidden = false;
        } else {
          goalHost.hidden = true;
        }

        lastHost.textContent = '';
        if (!last) {
          lastHost.hidden = true;
          return;
        }

        var prevSets = setsOf(last.item.nums);
        var dateLabel = fmtDate(last.session.date);
        var isEntering = editingIdx >= 0 || setsCount < targetSets;
        var hasSetFocus = prevSets.length > 0 && activeIdx >= 0 && activeIdx < prevSets.length && isEntering;

        var leftNodes = [el('span', { class: 'last-chev', text: lastOpen ? '\u25be' : '\u25b8', 'aria-hidden': 'true' })];
        if (lastOpen) {
          var openHead = (sw || swapName)
            ? (sw ? sw.name : swapName) + ' \u00b7 ' + dateLabel
            : 'Last \u00b7 ' + dateLabel + (prevSets.length ? ' \u00b7 ' + plural(prevSets.length, 'set', 'sets') : '');
          leftNodes.push(el('span', { text: openHead }));
        } else if (hasSetFocus) {
          leftNodes.push(el('span', { text: dateLabel + ' \u00b7 ' }));
          leftNodes.push(el('strong', { text: 'S' + (activeIdx + 1) + ': ' + fmtCompactSet(prevSets[activeIdx]) }));
        } else if (prevSets.length) {
          leftNodes.push(el('span', { text: dateLabel + ' \u00b7 ' }));
          leftNodes.push(el('strong', { text: 'Top: ' + fmtCompactSet(bestPrevSet(prevSets)) }));
        } else {
          leftNodes.push(el('span', { text: dateLabel + ' \u00b7 Tap for note' }));
        }

        var rightHint = lastOpen ? 'Hide' : (prevSets.length ? 'All sets' : 'View');

        var toggleBtn = el('button', {
          type: 'button',
          class: 'last-toggle',
          'aria-expanded': lastOpen ? 'true' : 'false',
          onclick: function () {
            lastOpen = !lastOpen;
            var latest = getItem(lift.id);
            var latestSets = setsOf(latest && latest.nums);
            var curTarget = Math.max(targetSetsOf(latest), latestSets.length || 0, 1);
            var idx = editingIdx >= 0 ? editingIdx : latestSets.length;
            drawLast(latest, idx, latestSets.length, curTarget);
          }
        }, [
          el('span', { class: 'last-meta' }, leftNodes),
          el('span', { class: 'last-hint', text: rightHint })
        ]);

        var boxChildren = [toggleBtn];
        if (lastOpen) {
          var hiIdx = hasSetFocus ? activeIdx : -1;
          var lastPills = last.item.nums ? setPills(last.item.nums, true, null, hiIdx) : null;
          boxChildren.push(el('div', { class: 'last-drawer' }, [
            lastPills || el('p', { class: 'last-text', text: last.item.text }),
            !(sw || swapName) && last.item.swap ? el('p', { class: 'last-swap', text: 'Used: ' + last.item.swap }) : null
          ]));
        }

        lastHost.appendChild(el('div', { class: 'last-bar' }, boxChildren));
        lastHost.hidden = false;
      }

      function chooseSwap(chosen) {
        touch(lift.id, function (it) {
          it.swapId = chosen ? chosen.id : '';
          it.swap = chosen ? chosen.name : '';
        });
        swapSearch.value = '';
        createBox.hidden = true;
        showCreateBtn.hidden = false;
        swapBox.hidden = true;
        swapBtn.setAttribute('aria-expanded', 'false');
        refresh();
      }

      function openCreator(prefill) {
        var q = String(prefill || '').trim();
        createName.value = q;
        var guessed = (q && muscleOf('', q)) || muscleOf(lift.id, lift.name) || MUSCLE_GROUPS[0];
        chosenMuscle = MUSCLE_GROUPS.indexOf(guessed) >= 0 ? guessed : MUSCLE_GROUPS[0];
        muscleButtons.forEach(function (btn, idx) {
          btn.classList.toggle('on', MUSCLE_GROUPS[idx] === chosenMuscle);
        });
        createBwChk.checked = false;
        createBox.hidden = false;
        showCreateBtn.hidden = true;
        try { createName.focus(); } catch (e) { /* fine */ }
      }

      function saveCustomSwap() {
        var name = createName.value.trim();
        if (!name) { try { createName.focus(); } catch (e) {} return; }
        var created = Store.addCustomLift ? Store.addCustomLift({
          name: name,
          muscle: chosenMuscle,
          bodyweight: !!createBwChk.checked
        }) : null;
        if (!created) return;
        chooseSwap(created);
      }

      function renderSwapPanel(cur) {
        var activeName = cur && cur.swap ? cur.swap.trim() : '';
        var activeId = cur ? effectiveLiftId({ liftId: lift.id, swap: activeName, swapId: cur.swapId }) : lift.id;
        var sw = currentSwapLift(cur);
        var activeMus = sw ? sw.muscle : (activeName ? muscleOf('', activeName) : '');

        swapActiveBar.textContent = '';
        if (activeName) {
          add(swapActiveBar, [
            el('span', { class: 'swap-active-lbl', text: 'Swapped: ' + activeName + (activeMus ? ' (' + activeMus + ')' : '') }),
            el('button', { type: 'button', class: 'set-mini-btn', text: 'Use default', onclick: function () { chooseSwap(null); } })
          ]);
          swapActiveBar.hidden = false;
        } else {
          swapActiveBar.hidden = true;
        }

        var slotMuscle = muscleOf(lift.id, lift.name);
        var q = swapSearch.value.trim().toLowerCase();
        var items = catalogLifts().filter(function (item) {
          if (item.id === lift.id) return false;
          if (!q) return true;
          var hay = (item.name + ' ' + item.muscle + ' ' + item.machine + ' ' + item.aliases.join(' ')).toLowerCase();
          return hay.indexOf(q) >= 0;
        });

        items.sort(function (a, b) {
          if (q) {
            var aPre = a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
            var bPre = b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
            if (aPre !== bPre) return aPre - bPre;
          }
          var aSame = a.muscle === slotMuscle ? 0 : 1;
          var bSame = b.muscle === slotMuscle ? 0 : 1;
          if (aSame !== bSame) return aSame - bSame;
          var rank = { library: 0, custom: 1, program: 2 };
          var ra = rank[a.source] != null ? rank[a.source] : 3;
          var rb = rank[b.source] != null ? rank[b.source] : 3;
          if (ra !== rb) return ra - rb;
          return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
        });

        swapList.textContent = '';
        if (!items.length) {
          swapList.appendChild(el('p', { class: 'small', text: 'No matching lifts in list.' }));
        } else {
          items.forEach(function (item) {
            var isSel = activeName && (activeId === item.id || activeName.toLowerCase() === item.name.toLowerCase());
            swapList.appendChild(el('button', {
              type: 'button',
              class: 'swap-opt' + (isSel ? ' on' : ''),
              onclick: function () { chooseSwap(item); }
            }, [
              el('span', { class: 'swap-opt-name', text: item.name }),
              el('span', { class: 'swap-opt-meta' }, [
                item.bodyweight ? el('span', { class: 'swap-tag bw', text: 'BW' }) : null,
                item.muscle ? el('span', { class: 'swap-tag', text: item.muscle }) : null
              ])
            ]));
          });
        }

        var exact = q && items.some(function (it) { return it.name.toLowerCase() === q; });
        showCreateBtn.textContent = q && !exact ? '+ Create "' + swapSearch.value.trim() + '"' : '+ Add new lift';
      }

      function pickSet(idx) {
        var cur = getItem(lift.id);
        var sets = setsOf(cur && cur.nums);
        if (idx < 0 || idx >= sets.length) return;
        editingIdx = idx;
        refresh();
        try { rIn.focus(); rIn.select && rIn.select(); } catch (e) { /* fine */ }
      }

      function refresh() {
        var cur = getItem(lift.id);
        var done = !!(cur && cur.done);
        li.classList.toggle('done', done);
        if (chk.checked !== done) chk.checked = done;
        drawMachine(cur);

        var isSwapped = !!(cur && cur.swap && cur.swap.trim());
        swapBtn.textContent = isSwapped ? '\u2194 Change lift' : '\u2194 Swap lift';
        swapBtn.classList.toggle('is-swapped', isSwapped);
        if (!swapBox.hidden) renderSwapPanel(cur);

        var bw = currentIsBodyweight(cur);
        entryRow.classList.toggle('bw', bw);
        wIn.hidden = bw;
        if (bw) wIn.value = '';
        rIn.enterkeyhint = bw ? 'done' : 'next';

        var sets = setsOf(cur && cur.nums);
        var target = Math.max(targetSetsOf(cur), sets.length || 0, 1);
        if (editingIdx >= sets.length) editingIdx = -1;

        var activeIdx = editingIdx >= 0 ? editingIdx : sets.length;
        drawLast(cur, activeIdx, sets.length, target);

        setsStatus.textContent = 'Logged \u00b7 ' + sets.length + '/' + target;
        stepVal.textContent = plural(target, 'set', 'sets');
        stepMinus.disabled = target <= 1;
        stepPlus.disabled = target >= 20;

        pillsHost.textContent = '';
        var pills = cur && cur.nums ? setPills(cur.nums, false, pickSet, editingIdx) : null;
        if (pills) {
          pillsHost.appendChild(pills);
          pillsHost.hidden = false;
        } else {
          pillsHost.hidden = true;
        }

        if (editingIdx >= 0) {
          var es = sets[editingIdx];
          entryLbl.textContent = 'Set ' + (editingIdx + 1);
          rIn.value = es && es.r != null ? String(es.r) : '';
          wIn.value = !bw && es && es.w != null ? fmtNum(es.w) : '';
          goBtn.textContent = 'Save';
          editMsg.textContent = 'Editing Set ' + (editingIdx + 1);
          editBar.hidden = false;
          entryBox.hidden = false;
          doneNote.hidden = true;
        } else if (sets.length < target) {
          entryLbl.textContent = 'Set ' + (sets.length + 1);
          goBtn.textContent = 'Enter';
          editBar.hidden = true;
          entryBox.hidden = false;
          doneNote.hidden = true;
        } else {
          editBar.hidden = true;
          entryBox.hidden = true;
          doneNote.hidden = false;
        }
      }

      function saveSets(liftSets, nextTarget) {
        var cleaned = liftSets.length && Reader && Reader.clean ? Reader.clean({ sets: liftSets }) : null;
        var txt = cleaned ? formatNums(cleaned) : '';
        touch(lift.id, function (it) {
          it.nums = cleaned;
          it.text = txt;
          it.manual = !!cleaned;
          it.autoKey = '';
          if (nextTarget != null) it.targetSets = nextTarget;
          var effTarget = nextTarget != null ? nextTarget : targetSetsOf(it);
          var count = setsOf(cleaned).length;
          if (count >= effTarget && count > 0) {
            it.done = true;
            it.autoDone = true;
          } else if (it.autoDone) {
            it.done = false;
            it.autoDone = false;
          }
        });
      }

      function commitSet(keepFocus) {
        var cur = getItem(lift.id);
        var bw = currentIsBodyweight(cur);
        var rv = parseInt(String(rIn.value).replace(/[^0-9]/g, ''), 10);
        var wv = bw ? NaN : parseFloat(String(wIn.value).replace(',', '.'));
        if (!(isFinite(rv) && rv > 0)) {
          if (keepFocus) { try { rIn.focus(); } catch (e) { /* fine */ } }
          return false;
        }
        var sets = setsOf(cur && cur.nums).slice();
        var target = targetSetsOf(cur);
        var newSet = { w: !bw && isFinite(wv) && wv > 0 ? wv : null, r: rv };

        if (editingIdx >= 0 && editingIdx < sets.length) {
          sets[editingIdx] = newSet;
          editingIdx = -1;
        } else {
          sets.push(newSet);
          if (sets.length > target) target = sets.length;
        }

        saveSets(sets, target === defaultSets && !(cur && cur.targetSets) ? null : target);
        rIn.value = '';
        wIn.value = '';
        refresh();
        if (keepFocus && !entryBox.hidden) {
          try { rIn.focus(); } catch (e) { /* fine */ }
        }
        return true;
      }

      commitPendingCallbacks.push(function () {
        if (!entryBox.hidden) commitSet(false);
      });

      rIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          if (currentIsBodyweight(getItem(lift.id))) {
            commitSet(true);
          } else {
            try { wIn.focus(); } catch (err) { /* fine */ }
          }
        }
      });
      wIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          commitSet(true);
        }
      });
      goBtn.addEventListener('click', function () { commitSet(true); });

      delSetBtn.addEventListener('click', function () {
        if (editingIdx < 0) return;
        var cur = getItem(lift.id);
        var sets = setsOf(cur && cur.nums).slice();
        sets.splice(editingIdx, 1);
        editingIdx = -1;
        saveSets(sets, null);
        rIn.value = '';
        wIn.value = '';
        refresh();
        if (!entryBox.hidden) { try { rIn.focus(); } catch (e) { /* fine */ } }
      });

      cancelEditBtn.addEventListener('click', function () {
        editingIdx = -1;
        rIn.value = '';
        wIn.value = '';
        refresh();
      });

      stepMinus.addEventListener('click', function () {
        var cur = getItem(lift.id);
        var curTarget = targetSetsOf(cur);
        if (curTarget <= 1) return;
        var nextTarget = curTarget - 1;
        var sets = setsOf(cur && cur.nums).slice();
        if (sets.length > nextTarget) {
          sets = sets.slice(0, nextTarget);
          if (editingIdx >= nextTarget) editingIdx = -1;
        }
        saveSets(sets, nextTarget);
        refresh();
      });

      stepPlus.addEventListener('click', function () {
        var cur = getItem(lift.id);
        var curTarget = targetSetsOf(cur);
        if (curTarget >= 20) return;
        var nextTarget = curTarget + 1;
        editingIdx = -1;
        rIn.value = '';
        wIn.value = '';
        touch(lift.id, function (it) {
          it.targetSets = nextTarget;
          if (it.done && it.autoDone && setsOf(it.nums).length < nextTarget) {
            it.done = false;
            it.autoDone = false;
          }
        });
        refresh();
        if (!entryBox.hidden) { try { rIn.focus(); } catch (e) { /* fine */ } }
      });

      chk.addEventListener('change', function () {
        var want = chk.checked;
        touch(lift.id, function (it) { it.done = want; it.autoDone = false; });
        refresh();
      });

      /* ----- swap lift ----- */

      function toggle(btn, box, focusEl) {
        var openNow = box.hidden;
        box.hidden = !openNow;
        btn.setAttribute('aria-expanded', openNow ? 'true' : 'false');
        if (openNow && box === swapBox) {
          createBox.hidden = true;
          showCreateBtn.hidden = false;
          renderSwapPanel(getItem(lift.id));
        }
        if (openNow && focusEl) { try { focusEl.focus(); } catch (e) { /* fine */ } }
      }
      swapBtn.addEventListener('click', function () { toggle(swapBtn, swapBox, swapSearch); });
      if (whyBtn) whyBtn.addEventListener('click', function () { toggle(whyBtn, whyBox, null); });

      swapSearch.addEventListener('input', function () { renderSwapPanel(getItem(lift.id)); });
      showCreateBtn.addEventListener('click', function () { openCreator(swapSearch.value); });
      createName.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveCustomSwap(); }
      });

      // A checked lift is dimmed, but never while he is writing in it.
      li.addEventListener('focusin', function (e) {
        if (e.target && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') li.classList.add('editing');
      });
      li.addEventListener('focusout', function () { li.classList.remove('editing'); });

      afterMount.push(function () { refresh(); });
      return li;
    }

    /* ---------- finishing ---------- */

    var finishMsg = el('p', { class: 'notice', role: 'status', hidden: true });
    var saveWarn = el('p', { class: 'warn', role: 'alert', hidden: true, text: 'This browser is not letting the app save. Updates will be lost when you close it. Check that Private Browsing is off.' });
    var discardBtn = el('button', { type: 'button', class: 'btn quiet danger-text', text: 'Discard this workout', hidden: true });

    function flush() {
      if (closed) return;
      commitPendingCallbacks.forEach(function (fn) { fn(); });
      var fields = appEl.querySelectorAll('input.swap-input');
      Array.prototype.forEach.call(fields, function (f) { f.dispatchEvent(new Event('change')); });
    }

    function finish() {
      flush();
      var a = Store.active();
      if (!a || a.workoutId !== w.id) {
        finishMsg.textContent = 'Nothing is checked yet, so there is nothing to save.';
        finishMsg.hidden = false;
        return;
      }
      var t = today();
      var missing = w.lifts.filter(function (l) { return !l.optional && !(a.items[l.id] && a.items[l.id].done); }).length;

      function save(date) {
        var saved = Store.addSession(buildSession(w, a, date));
        if (!saved) {
          finishMsg.textContent = 'Could not save this workout. Nothing was lost; try again.';
          finishMsg.hidden = false;
          return;
        }
        closed = true;
        Store.saveActive(null);
        notice = 'Saved ' + w.name + ' under ' + fmtDate(date) + '.';
        location.hash = '#/';
      }

      function pickDate() {
        if (a.date && a.date < t) {
          // Started on an earlier day and never finished. Let him file it under the right date.
          openSheet({
            title: 'Which day was this?',
            body: 'This workout was started on ' + fmtDate(a.date) + '.',
            actions: [
              { label: 'Save under ' + fmtDate(a.date), kind: 'primary', fn: function () { save(a.date); } },
              { label: 'Save under today, ' + fmtDate(t), fn: function () { save(t); } },
              { label: 'Cancel' }
            ]
          });
        } else {
          save(t);
        }
      }

      if (missing) {
        openSheet({
          title: missing === 1 ? '1 lift is not checked' : missing + ' lifts are not checked',
          body: 'Finish anyway?',
          actions: [
            { label: 'Finish anyway', kind: 'primary', fn: pickDate },
            { label: 'Keep going' }
          ]
        });
      } else {
        pickDate();
      }
    }

    discardBtn.addEventListener('click', function () {
      openSheet({
        title: 'Discard this workout?',
        body: 'Everything checked and written in it will be deleted. Past sessions are not touched.',
        actions: [
          { label: 'Discard', kind: 'danger', fn: function () {
            closed = true;
            Store.saveActive(null);
            location.hash = '#/';
          } },
          { label: 'Keep it' }
        ]
      });
    });

    /* ---------- put the screen together ---------- */

    var progressPct = el('strong', { text: '0%' });
    var progressText = el('span', { text: '0 / ' + w.lifts.length + ' lifts' });
    var progressFill = el('div', { class: 'progress-fill' });

    function updateProgress() {
      var a = Store.active();
      var doneCount = 0;
      if (a && a.workoutId === w.id) {
        w.lifts.forEach(function (l) { if (a.items[l.id] && a.items[l.id].done) doneCount++; });
      }
      var pct = w.lifts.length ? Math.round((doneCount / w.lifts.length) * 100) : 0;
      progressText.textContent = doneCount + ' / ' + w.lifts.length + ' lifts';
      progressPct.textContent = pct + '%';
      progressFill.style.width = pct + '%';
    }

    var list = el('ol', { class: 'lifts' });
    w.lifts.forEach(function (l) { list.appendChild(liftRow(l)); });

    var focusText = focusItems(w.focus).join(' ' + String.fromCharCode(183) + ' ');
    var sub = [w.tag, focusText].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ');

    show([
      el('header', { class: 'bar' }, [
        el('a', { class: 'back', href: '#/', text: 'Home', 'aria-label': 'Back to Home. This workout stays open.' }),
        sub ? el('p', { class: 'kicker', text: sub }) : null,
        el('h1', { text: w.name }),
        el('div', { class: 'progress-wrap' }, [
          el('div', { class: 'progress-meta' }, [progressText, progressPct]),
          el('div', { class: 'progress-track' }, [progressFill])
        ])
      ]),
      saveWarn,
      list,
      finishMsg,
      el('button', { type: 'button', class: 'btn primary big', text: 'Finish workout', onclick: finish }),
      el('a', { class: 'btn', href: '#/', text: 'Home' }),
      discardBtn
    ], 'workout');

    discardBtn.hidden = !Store.active();
    saveWarn.hidden = Store.ok();
    updateProgress();
    afterMount.forEach(function (fn) { fn(); });

    // Reopen exactly where he left off after the app was closed.
    if (restoreScroll) {
      var ui = readUi();
      if (ui && ui.w === w.id && ui.y > 0) {
        window.scrollTo(0, ui.y);
        keptScroll = true;
      }
    }

    var queued = false;
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; saveUi(w.id); });
    }
    function onHide() { if (closed) return; flush(); saveUi(w.id); }
    function onVis() { if (document.visibilityState === 'hidden') onHide(); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVis);
    cleanup = function (skipFlush) {
      if (!skipFlush) flush();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVis);
    };
  }

  /* ====================================================================
     3. History & Analytics
     ==================================================================== */

  var LIFT_MUSCLE = {
    'la-band-jumps': 'Quads',
    'la-pendulum-squat': 'Quads',
    'la-standing-calf-raise': 'Calves',
    'la-seated-hamstring-curl': 'Hamstrings',
    'la-leg-extension': 'Quads',
    'la-glute-drive': 'Glutes',
    'ua-seated-chest-press': 'Chest',
    'ua-row-elbows-tucked': 'Back',
    'ua-pec-fly': 'Chest',
    'ua-preacher-curl': 'Biceps',
    'ua-seated-dip': 'Triceps',
    'ua-lateral-raise': 'Side Delts',
    'lb-hack-squat': 'Quads',
    'lb-single-leg-squat': 'Quads',
    'lb-straight-leg-calf-press': 'Calves',
    'lb-seated-hamstring-curl': 'Hamstrings',
    'lb-leg-extension': 'Quads',
    'lb-glute-kickback': 'Glutes',
    'ub-incline-smith-press': 'Chest',
    'ub-lat-pulldown': 'Back',
    'ub-decline-press': 'Chest',
    'ub-row-elbows-flared': 'Back',
    'ub-overhead-triceps-extension': 'Triceps',
    'ub-behind-body-cable-curl': 'Biceps',
    'ub-farmer-carries': 'Back'
  };

  function muscleOf(liftId, name) {
    if (LIFT_MUSCLE[liftId]) return LIFT_MUSCLE[liftId];
    var cat = null;
    if (liftId && LIFTS[liftId] && LIFTS[liftId].muscle) return LIFTS[liftId].muscle;
    if (LIBRARY.length || (Store.customLifts && Store.customLifts().length)) {
      var list = LIBRARY.concat(Store.customLifts ? Store.customLifts() : []);
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === liftId && list[i].muscle) { cat = list[i].muscle; break; }
      }
      if (cat) return cat;
    }
    var s = String(name || liftId || '').toLowerCase();
    if (/calf/.test(s)) return 'Calves';
    if (/hamstring|leg curl/.test(s)) return 'Hamstrings';
    if (/glute|super squat/.test(s)) return 'Glutes';
    if (/squat|leg ext|quad|jump/.test(s)) return 'Quads';
    if (/tricep/.test(s)) return 'Triceps';
    if (/curl|bicep/.test(s)) return 'Biceps';
    if (/lateral|delt|shoulder/.test(s)) return 'Side Delts';
    if (/row|pulldown|lat|pullup|pull-up|chin|carry|carries/.test(s)) return 'Back';
    if (/chest|pec|fly|press|dip|bench/.test(s)) return 'Chest';
    return '';
  }

  function dayNum(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return 0;
    return Math.floor(Date.UTC(p.y, p.m - 1, p.d) / 86400000);
  }

  function fmtComma(v) {
    var n = Math.round(Number(v) || 0);
    return n.toLocaleString ? n.toLocaleString('en-US') : String(n);
  }

  function liftMetrics(nums) {
    var sets = setsOf(nums);
    var out = { topWeight: null, topReps: 0, bestE1RM: null, volume: 0, hasWeight: false, totalReps: 0, sets: sets.length };
    sets.forEach(function (s) {
      out.totalReps += s.r;
      if (s.w != null) {
        out.hasWeight = true;
        out.volume += s.w * s.r;
        if (out.topWeight === null || s.w > out.topWeight || (s.w === out.topWeight && s.r > out.topReps)) {
          out.topWeight = s.w;
          out.topReps = s.r;
        }
        var e1 = s.r === 1 ? s.w : s.w * (1 + s.r / 30);
        if (out.bestE1RM === null || e1 > out.bestE1RM) out.bestE1RM = e1;
      }
    });
    if (out.bestE1RM !== null) out.bestE1RM = Math.round(out.bestE1RM);
    out.volume = out.hasWeight ? Math.round(out.volume) : null;
    return out;
  }

  function historyTabs(which) {
    return el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Analytics view' }, [
      el('a', { class: 'tab' + (which === 'overview' ? ' on' : ''), href: '#/analytics/overview', role: 'tab', 'aria-selected': which === 'overview' ? 'true' : 'false', text: 'Overview' }),
      el('a', { class: 'tab' + (which === 'lift' ? ' on' : ''), href: '#/analytics/lift', role: 'tab', 'aria-selected': which === 'lift' ? 'true' : 'false', text: 'By lift' }),
      el('a', { class: 'tab' + (which === 'dates' ? ' on' : ''), href: '#/analytics/dates', role: 'tab', 'aria-selected': which === 'dates' ? 'true' : 'false', text: 'By date' })
    ]);
  }

  function statBox(label, value, sub) {
    return el('div', { class: 'stat-box' }, [
      el('span', { class: 'k', text: label }),
      el('span', { class: 'stat-num', text: value }),
      sub ? el('span', { class: 'stat-sub', text: sub }) : null
    ]);
  }

  // Lifts in the program, grouped by workout, plus swapped/custom lifts and retired lifts.
  function liftChoices() {
    var groups = WORKOUTS.map(function (w) {
      return { label: w.name, lifts: w.lifts.map(function (l) { return { id: l.id, name: l.name }; }) };
    });
    var extras = [];
    var seenExtra = {};
    LIBRARY.concat(Store.customLifts ? Store.customLifts() : []).forEach(function (l) {
      if (!l || !l.id || LIFTS[l.id] || seenExtra[l.id]) return;
      seenExtra[l.id] = true;
      extras.push({ id: l.id, name: l.name });
    });
    var retired = {};
    var order = [];
    Store.sessions().forEach(function (s) {
      s.items.forEach(function (it) {
        if (!hasText(it)) return;
        var effId = effectiveLiftId(it);
        var effName = effectiveLiftName(it);
        if (!LIFTS[effId] && !seenExtra[effId]) {
          seenExtra[effId] = true;
          extras.push({ id: effId, name: effName });
        }
        if (!LIFTS[it.liftId] && !retired[it.liftId]) {
          order.push(it.liftId);
          retired[it.liftId] = it.name;
        }
      });
    });
    if (extras.length) {
      groups.push({ label: 'Swapped & custom lifts', lifts: extras });
    }
    if (order.length) {
      groups.push({ label: 'No longer in the program', lifts: order.map(function (id) { return { id: id, name: retired[id] }; }) });
    }
    return groups;
  }

  function computeLiftPRs(chronoEntries) {
    var bestW = -1, bestWReps = 0, bestE = -1, bestV = -1;
    var tagsByIndex = {};
    chronoEntries.forEach(function (e, idx) {
      if (!e.item.nums) return;
      var m = liftMetrics(e.item.nums);
      var tags = [];
      if (m.topWeight != null && (m.topWeight > bestW || (m.topWeight === bestW && m.topReps > bestWReps))) {
        if (idx > 0 && m.topWeight > bestW) tags.push('Weight PR');
        bestW = m.topWeight;
        bestWReps = m.topReps;
      }
      if (m.bestE1RM != null && m.bestE1RM > bestE) {
        if (idx > 0) tags.push('1RM PR');
        bestE = m.bestE1RM;
      }
      if (m.volume != null && m.volume > bestV) {
        if (idx > 0) tags.push('Vol PR');
        bestV = m.volume;
      }
      if (tags.length) tagsByIndex[e.index] = tags;
    });
    return {
      bestWeight: bestW > 0 ? bestW : null,
      bestWeightReps: bestWReps,
      bestE1RM: bestE > 0 ? bestE : null,
      bestVolume: bestV > 0 ? bestV : null,
      tagsByIndex: tagsByIndex
    };
  }

  function viewHistoryOverview() {
    var list = Store.sessions().filter(function (s) { return s.date >= START_WEEK; });
    var kids = [topBar('Analytics', 'Training overview'), historyTabs('overview')];

    if (!list.length) {
      kids.push(el('p', { class: 'empty', text: 'No sessions yet starting week of 11/30. Finish a workout to unlock consistency, muscle sets, and PR analytics.' }));
      kids.push(bottomBack('#/', 'Home'));
      show(kids, 'history docked');
      return;
    }

    var thisWeekMon = currentWeekStart();
    var thisWeekSess = sessionsInWeek(thisWeekMon);
    var allSets = 0, weekSets = 0;
    var muscleSets = {};
    MUSCLE_GROUPS.forEach(function (m) { muscleSets[m] = 0; });

    list.forEach(function (s) {
      s.items.forEach(function (it) {
        var m = it.nums ? liftMetrics(it.nums) : null;
        var setCount = m && m.sets ? m.sets : (it.done && LIFTS[it.liftId] && LIFTS[it.liftId].sets ? LIFTS[it.liftId].sets : 0);
        allSets += setCount;
      });
    });

    thisWeekSess.forEach(function (s) {
      s.items.forEach(function (it) {
        var m = it.nums ? liftMetrics(it.nums) : null;
        var setCount = m && m.sets ? m.sets : (it.done && LIFTS[it.liftId] && LIFTS[it.liftId].sets ? LIFTS[it.liftId].sets : 0);
        if (setCount) {
          weekSets += setCount;
          var mus = effectiveMuscle(it);
          if (mus) muscleSets[mus] = (muscleSets[mus] || 0) + setCount;
        }
      });
    });

    // Streak of consecutive active weeks (since START_WEEK) + 4/4 weeks count
    var weekSet = {};
    var weekWorkouts = {};
    list.forEach(function (s) {
      var ws = weekStartOf(s.date);
      if (!ws || ws < START_WEEK) return;
      weekSet[ws] = true;
      if (!weekWorkouts[ws]) weekWorkouts[ws] = {};
      weekWorkouts[ws][s.workoutId] = true;
    });
    var fullWeeks = 0;
    Object.keys(weekWorkouts).forEach(function (ws) {
      if (Object.keys(weekWorkouts[ws]).length >= WORKOUTS.length) fullWeeks++;
    });
    var streak = 0;
    var probe = weekSet[thisWeekMon] ? thisWeekMon : addDays(thisWeekMon, -7);
    while (probe >= START_WEEK && weekSet[probe]) {
      streak++;
      probe = addDays(probe, -7);
    }

    kids.push(el('div', { class: 'stat-grid' }, [
      statBox('Streak', plural(streak, 'wk', 'wks'), plural(fullWeeks, 'full wk', 'full wks')),
      statBox('This week', plural(weekSets, 'set', 'sets'), thisWeekSess.length + '/' + WORKOUTS.length + ' workouts'),
      statBox('All time', plural(list.length, 'session', 'sessions'), plural(allSets, 'set', 'sets'))
    ]));

    // Weekly consistency grid (starts week of 11/30, rolls up to last 8 weeks)
    var con = el('div', { class: 'consistency' });
    var shortCodes = WORKOUTS.map(function (w) {
      var partsW = w.name.split(/\s+/);
      return partsW.length >= 2 ? (partsW[0].charAt(0) + partsW[1].charAt(0)).toUpperCase() : w.name.slice(0, 2).toUpperCase();
    });
    var conStart = addDays(thisWeekMon, -7 * 7);
    if (conStart < START_WEEK) conStart = START_WEEK;
    if (conStart > thisWeekMon) conStart = thisWeekMon;
    for (var mon = conStart; mon && mon <= thisWeekMon; mon = addDays(mon, 7)) {
      var wsess = sessionsInWeek(mon);
      var hitMap = {};
      wsess.forEach(function (s) { hitMap[s.workoutId] = true; });

      var hitCount = 0;
      var cells = WORKOUTS.map(function (w, idx) {
        var hit = !!hitMap[w.id];
        if (hit) hitCount++;
        return el('span', { class: 'con-cell' + (hit ? ' hit' : ''), text: shortCodes[idx] });
      });
      var row = el('a', {
        class: 'con-row',
        href: mon === thisWeekMon ? '#/' : '#/week/' + mon
      }, [el('span', { class: 'con-wk', text: fmtShort(mon) })].concat(cells, [
        el('span', { class: 'con-cnt', text: hitCount + '/' + WORKOUTS.length })
      ]));
      con.appendChild(row);
    }
    kids.push(el('h2', { class: 'section', text: 'Weekly consistency' }));
    kids.push(con);

    // Working sets by muscle this week
    var muscleOrder = Object.keys(muscleSets).sort(function (a, b) {
      return muscleSets[b] - muscleSets[a] || (a < b ? -1 : 1);
    });
    var maxM = Math.max(1, muscleSets[muscleOrder[0]] || 0);
    var mBars = el('div', { class: 'muscle-bars' });
    muscleOrder.forEach(function (m) {
      var c = muscleSets[m] || 0;
      var fill = el('div', { class: 'm-fill' });
      fill.style.width = Math.round((c / maxM) * 100) + '%';
      mBars.appendChild(el('div', { class: 'm-row' }, [
        el('div', { class: 'm-head' }, [
          el('span', { class: 'm-name', text: m }),
          el('span', { class: 'm-val', text: plural(c, 'set', 'sets') })
        ]),
        el('div', { class: 'm-track' }, [fill])
      ]));
    });
    kids.push(el('h2', { class: 'section', text: 'Sets by muscle this week' }));
    kids.push(mBars);

    // Recent PRs (last 30 days)
    var todayDay = dayNum(today());
    var recent = [];
    var seenLifts = {};
    list.forEach(function (s) {
      s.items.forEach(function (it) {
        if (!it.nums) return;
        var effId = effectiveLiftId(it);
        if (effId) seenLifts[effId] = effectiveLiftName(it);
      });
    });
    Object.keys(seenLifts).forEach(function (lid) {
      var chrono = updatesFor(lid).slice().reverse().filter(function (e) { return !e.swappedAway; });
      if (chrono.length < 2) return;
      var prInfo = computeLiftPRs(chrono);
      chrono.forEach(function (e) {
        var tags = prInfo.tagsByIndex[e.index];
        if (!tags || !tags.length) return;
        if (todayDay - dayNum(e.session.date) <= 30) {
          var m = liftMetrics(e.item.nums);
          recent.push({
            date: e.session.date,
            liftId: lid,
            liftName: seenLifts[lid] || effectiveLiftName(e.item),
            tag: tags[0],
            detail: m.topWeight != null ? fmtNum(m.topWeight) + ' lb \u00d7 ' + m.topReps : m.totalReps + ' reps'
          });
        }
      });
    });
    recent.sort(function (a, b) { return a.date > b.date ? -1 : a.date < b.date ? 1 : 0; });
    kids.push(el('h2', { class: 'section', text: 'Recent PRs (30 days)' }));
    if (!recent.length) {
      kids.push(el('p', { class: 'small', text: 'Log at least two sessions on a lift to track PRs.' }));
    } else {
      kids.push(el('div', { class: 'pr-feed' }, recent.slice(0, 8).map(function (pr) {
        return el('a', { class: 'pr-item', href: '#/analytics/lift/' + encodeURIComponent(pr.liftId) }, [
          el('div', { class: 'pr-item-l' }, [
            el('span', { class: 'pr-lift', text: pr.liftName }),
            el('span', { class: 'pr-meta', text: fmtShort(pr.date) + ' \u00b7 ' + pr.tag })
          ]),
          el('span', { class: 'pr-val', text: pr.detail })
        ]);
      })));
    }

    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'history docked');
    if (redrawCharts) redrawCharts();
  }

  function viewHistoryLift(wanted) {
    var groups = liftChoices();
    var known = {};
    var firstWithUpdates = '';
    var first = '';
    groups.forEach(function (g) {
      g.lifts.forEach(function (l) {
        known[l.id] = l.name;
        if (!first) first = l.id;
        if (!firstWithUpdates && updatesFor(l.id).length) firstWithUpdates = l.id;
      });
    });
    var liftId = wanted && known[wanted] ? wanted : (historyLift && known[historyLift] ? historyLift : (firstWithUpdates || first));
    historyLift = liftId;

    var select = el('select', { id: 'lift-pick', class: 'pick' });
    groups.forEach(function (g) {
      var og = el('optgroup', { label: g.label });
      g.lifts.forEach(function (l) {
        var o = el('option', { value: l.id, text: l.name });
        if (l.id === liftId) o.selected = true;
        og.appendChild(o);
      });
      select.appendChild(og);
    });
    select.addEventListener('change', function () {
      historyLift = select.value;
      history.replaceState(null, '', '#/analytics/lift/' + encodeURIComponent(select.value));
      route();
    });

    var allEntries = updatesFor(liftId);
    var swapCount = allEntries.filter(function (e) { return e.swappedAway; }).length;

    var rangePills = el('div', { class: 'range-pills', role: 'group', 'aria-label': 'Time range' }, [
      { id: '4w', label: '4W' },
      { id: '8w', label: '8W' },
      { id: 'all', label: 'All' }
    ].map(function (r) {
      return el('button', {
        type: 'button',
        class: 'range-pill' + (historyRange === r.id ? ' on' : ''),
        text: r.label,
        onclick: function () { historyRange = r.id; viewHistoryLift(liftId); }
      });
    }));

    var swapToggle = swapCount ? el('button', {
      type: 'button',
      class: 'swap-toggle' + (historyExcludeSwaps ? ' on' : ''),
      text: historyExcludeSwaps ? 'Swaps hidden (' + swapCount + ')' : 'Showing swaps (' + swapCount + ')',
      onclick: function () { historyExcludeSwaps = !historyExcludeSwaps; viewHistoryLift(liftId); }
    }) : null;

    var kids = [
      topBar('Analytics', 'Lift progress'),
      historyTabs('lift'),
      el('label', { class: 'k', for: 'lift-pick', text: 'Lift' }),
      select,
      el('div', { class: 'filter-row' }, [rangePills, swapToggle])
    ];

    if (!allEntries.length) {
      kids.push(el('p', { class: 'empty', text: 'No updates yet for this lift.' }));
    } else {
      var cutoffDay = historyRange === '4w' ? dayNum(today()) - 28 : (historyRange === '8w' ? dayNum(today()) - 56 : 0);
      var filtered = allEntries.filter(function (e) {
        if (historyExcludeSwaps && e.swappedAway) return false;
        if (cutoffDay && dayNum(e.session.date) < cutoffDay) return false;
        return true;
      });

      var chronoForPR = (historyExcludeSwaps
        ? allEntries.filter(function (e) { return !e.swappedAway; })
        : allEntries).slice().reverse();
      var prInfo = computeLiftPRs(chronoForPR);

      if (prInfo.bestWeight != null || prInfo.bestE1RM != null || prInfo.bestVolume != null) {
        kids.push(el('div', { class: 'stat-grid' }, [
          statBox('Heaviest', prInfo.bestWeight != null ? fmtNum(prInfo.bestWeight) + ' lb' : '--', prInfo.bestWeightReps ? '\u00d7 ' + prInfo.bestWeightReps + ' reps' : ''),
          statBox('Est. 1RM', prInfo.bestE1RM != null ? fmtNum(prInfo.bestE1RM) + ' lb' : '--', 'Epley best'),
          statBox('Best Vol', prInfo.bestVolume != null ? fmtComma(prInfo.bestVolume) + ' lb' : '--', 'Single session')
        ]));
      }

      var points = [];
      for (var i = filtered.length - 1; i >= 0; i--) {
        if (!filtered[i].item.nums) continue;
        var st = liftMetrics(filtered[i].item.nums);
        if (!st.sets) continue;
        points.push({
          date: filtered[i].session.date,
          top: st.topWeight,
          e1rm: st.bestE1RM,
          vol: st.volume,
          reps: st.totalReps
        });
      }
      if (points.length) {
        var chartHost = el('section', { class: 'charts', 'aria-label': 'Progress charts' });
        kids.push(chartHost);
        var series = [];
        if (points.some(function (p) { return p.top != null; })) {
          series.push({ key: 'top', title: 'Top weight', unit: ' lb', whole: false });
          series.push({ key: 'e1rm', title: 'Est. 1RM', unit: ' lb', whole: true });
          series.push({ key: 'vol', title: 'Session volume', unit: ' lb', whole: true });
        }
        series.push({ key: 'reps', title: 'Total reps', unit: '', whole: true });
        redrawCharts = function () { buildCharts(chartHost, points, series); };
      } else if (!filtered.length) {
        kids.push(el('p', { class: 'empty', text: 'No entries match this filter.' }));
      }

      var ul = el('ul', { class: 'entries' });
      filtered.forEach(function (e) {
        var pills = setPills(e.item.nums, false);
        var prev = !e.swappedAway && e.item.nums ? lastNumbers(liftId, e.index) : null;
        var vs = prev ? versus(e.item.nums, prev.item.nums, 'the session before') : '';
        var prTags = prInfo.tagsByIndex[e.index] || [];
        var badges = [];
        prTags.forEach(function (t) { badges.push(el('span', { class: 'pr-badge', text: t })); });
        if (e.swappedAway && e.item.swap && e.item.swap.trim()) {
          badges.push(el('span', { class: 'swap-badge', text: 'Used: ' + e.item.swap.trim() }));
        } else if (e.viaSlot) {
          badges.push(el('span', { class: 'swap-badge', text: 'Via ' + e.viaSlot }));
        }

        ul.appendChild(el('li', { class: 'entry' }, [
          el('div', { class: 'entry-head' }, [
            el('p', { class: 'entry-date', text: fmtDate(e.session.date) }),
            badges.length ? el('div', { class: 'entry-badges' }, badges) : null
          ]),
          pills || el('p', { class: 'entry-text', text: e.item.text }),
          vs ? el('p', { class: 'vs', text: capFirst(vs) }) : null
        ]));
      });
      if (filtered.length) {
        kids.push(el('h2', { class: 'section', text: plural(filtered.length, 'update', 'updates') }));
        kids.push(ul);
      }
    }

    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'history docked');
    if (redrawCharts) redrawCharts();
  }

  function viewHistoryDates() {
    var list = Store.sessions();
    var kids = [topBar('Analytics', 'Completed sessions'), historyTabs('dates')];
    if (!list.length) {
      kids.push(el('p', { class: 'empty', text: 'No sessions yet. Finish a workout and it shows up here.' }));
    } else {
      var ul = el('ul', { class: 'rows' });
      for (var i = list.length - 1; i >= 0; i--) {
        var s = list[i];
        var done = s.items.filter(function (it) { return it.done; }).length;
        ul.appendChild(el('li', null, [
          el('a', { class: 'row', href: '#/analytics/session/' + s.id }, [
            el('span', { class: 'row-main', text: fmtDate(s.date) }),
            el('span', { class: 'row-sub', text: s.name + ' \u00b7 ' + done + ' of ' + s.items.length + ' checked' })
          ])
        ]));
      }
      kids.push(ul);
    }
    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'history docked');
  }

  function viewSession(id) {
    var s = Store.sessionById(Number(id));
    if (!s) { history.replaceState(null, '', '#/analytics/dates'); viewHistoryDates(); return; }
    var backTo = sessionBackHash || '#/analytics/dates';
    var backLabel = (backTo.indexOf('#/analytics') === 0 || backTo.indexOf('#/history') === 0) ? 'Back to Analytics' : 'Back to week';

    if (editingSession) {
      var dateIn = el('input', { type: 'date', class: 'date-input', value: s.date });
      var editors = s.items.map(function (it) {
        var chk = el('input', { type: 'checkbox', class: 'check' });
        chk.checked = !!it.done;
        var bw = isItemBodyweight(it);
        var rows = el('div', { class: 'fix-rows' });
        function reindex() {
          Array.prototype.forEach.call(rows.children, function (row, i) {
            var lbl = row.querySelector('.fix-idx');
            if (lbl) lbl.textContent = 'S' + (i + 1);
          });
        }
        function addSetRow(st) {
          var wIn = el('input', { type: 'text', inputmode: 'decimal', class: 'fix-w', placeholder: 'Weight', autocomplete: 'off' });
          wIn.value = !bw && st && st.w != null ? fmtNum(st.w) : '';
          var rIn = el('input', { type: 'text', inputmode: 'numeric', class: 'fix-r', placeholder: 'Reps', autocomplete: 'off' });
          rIn.value = st && st.r != null ? String(st.r) : '';
          var unitSpan = el('span', { class: 'unit', text: 'lb \u00d7' });
          if (bw) { wIn.hidden = true; unitSpan.hidden = true; }
          var row = el('div', { class: 'fix-row' }, [
            el('span', { class: 'fix-idx', text: 'S' + (rows.children.length + 1) }),
            wIn,
            unitSpan,
            rIn,
            el('button', { type: 'button', class: 'fix-del', text: '\u00d7', 'aria-label': 'Remove set', onclick: function () { row.remove(); reindex(); } })
          ]);
          rows.appendChild(row);
          return bw ? rIn : wIn;
        }
        var existingSets = setsOf(it.nums);
        existingSets.forEach(addSetRow);

        var noteIn = el('input', { type: 'text', class: 'swap-input', placeholder: 'Note (optional)', autocomplete: 'off' });
        noteIn.value = it.text || '';
        var swapIn = el('input', { type: 'text', class: 'swap-input', placeholder: 'Swapped lift/machine (optional)', autocomplete: 'off' });
        swapIn.value = it.swap || '';

        var card = el('div', { class: 'edit-card' }, [
          el('div', { class: 'edit-head' }, [
            chk,
            el('p', { class: 'entry-name', text: it.name })
          ]),
          rows,
          el('div', { class: 'fix-actions' }, [
            el('button', { type: 'button', class: 'chip', text: '+ Add set', onclick: function () {
              var lr = rows.lastElementChild;
              var lw = !bw && lr ? parseFloat(String(lr.querySelector('.fix-w').value).replace(',', '.')) : NaN;
              var f = addSetRow(isFinite(lw) && lw > 0 ? { w: lw, r: '' } : null);
              try { f.focus(); } catch (e) {}
            } })
          ]),
          noteIn,
          swapIn
        ]);
        return { orig: it, origText: it.text || '', bw: bw, chk: chk, rows: rows, noteIn: noteIn, swapIn: swapIn, card: card };
      });

      function saveEdits() {
        var newDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIn.value) ? dateIn.value : s.date;
        var newItems = editors.map(function (ed) {
          var outSets = [];
          Array.prototype.forEach.call(ed.rows.children, function (row) {
            var wv = ed.bw ? NaN : parseFloat(String(row.querySelector('.fix-w').value).replace(',', '.'));
            var rv = parseInt(String(row.querySelector('.fix-r').value).replace(/[^0-9]/g, ''), 10);
            if (isFinite(rv) && rv > 0) outSets.push({ w: !ed.bw && isFinite(wv) && wv > 0 ? wv : null, r: rv });
          });
          var nums = outSets.length && Reader && Reader.clean ? Reader.clean({ sets: outSets }) : null;
          var noteVal = ed.noteIn.value.trim();
          var txt = (nums && (noteVal === ed.origText.trim() || !noteVal)) ? formatNums(nums) : noteVal;
          if (!nums && txt) nums = readNums(txt, readerHint(LIFTS[ed.orig.liftId]));
          var swapText = ed.swapIn.value.trim();
          var matchedSwap = swapText ? findCatalogLift(swapText) : null;
          return {
            liftId: ed.orig.liftId,
            name: ed.orig.name,
            machine: ed.orig.machine,
            target: ed.orig.target,
            optional: ed.orig.optional,
            done: ed.chk.checked,
            text: txt,
            swap: matchedSwap ? matchedSwap.name : swapText,
            swapId: matchedSwap ? matchedSwap.id : (swapText && swapText === (ed.orig.swap || '') ? (ed.orig.swapId || '') : ''),
            nums: txt ? nums : null,
            manual: !!(nums && outSets.length)
          };
        });
        Store.updateSession({ id: s.id, date: newDate, workoutId: s.workoutId, name: s.name, items: newItems });
        editingSession = false;
        viewSession(s.id);
      }

      var editKids = [
        topBar('Edit session', s.name),
        el('label', { class: 'k', text: 'Date' }),
        dateIn
      ].concat(editors.map(function (ed) { return ed.card; }), [
        el('button', { type: 'button', class: 'btn primary big', text: 'Save changes', onclick: saveEdits }),
        el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: function () { editingSession = false; viewSession(s.id); } })
      ]);
      show(editKids, 'history');
      return;
    }

    var index = Store.sessions().indexOf(s);
    var compare = [];
    var ul = el('ul', { class: 'entries' });
    s.items.forEach(function (it) {
      var pills = hasText(it) ? setPills(it.nums, false) : null;
      if (hasText(it) && it.nums) {
        var effId = effectiveLiftId(it);
        var prev = lastNumbers(effId, index);
        var vs = prev ? versus(it.nums, prev.item.nums, 'last session') : '';
        if (vs) compare.push(effectiveLiftName(it) + ': ' + vs);
      }
      ul.appendChild(el('li', { class: 'entry past' + (it.done ? ' was-done' : '') }, [
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('div', { class: 'past-body' }, [
          it.optional ? el('span', { class: 'opt', text: it.optional }) : null,
          el('p', { class: 'entry-name' }, [it.name, el('span', { class: 'sr', text: it.done ? ', checked' : ', not checked' })]),
          it.target ? el('p', { class: 'small', text: it.target }) : null,
          it.swap ? el('p', { class: 'small', text: 'Used: ' + it.swap + (it.machine ? ' instead of ' + it.machine : '') }) : null,
          pills || (hasText(it) ? el('p', { class: 'entry-text', text: it.text }) : null)
        ])
      ]));
    });

    var kids = [
      topBar(fmtDate(s.date), s.name),
      el('div', { class: 'session-top-actions' }, [
        el('button', { type: 'button', class: 'chip', text: 'Edit session', onclick: function () { editingSession = true; viewSession(s.id); } })
      ])
    ];
    if (compare.length) {
      kids.push(el('h2', { class: 'section', text: 'Vs last time' }));
      kids.push(el('ul', { class: 'compare' }, compare.map(function (line) { return el('li', { text: line }); })));
    }
    kids.push(el('h2', { class: 'section', text: 'Checklist' }));
    kids.push(ul);
    kids.push(el('button', {
      type: 'button',
      class: 'btn quiet danger-text',
      text: 'Delete this session',
      onclick: function () {
        openSheet({
          title: 'Delete this session?',
          body: s.name + ' on ' + fmtDate(s.date) + ' will be removed from your history. This cannot be undone.',
          actions: [
            { label: 'Delete', kind: 'danger', fn: function () { Store.deleteSession(s.id); location.hash = backTo; } },
            { label: 'Keep it' }
          ]
        });
      }
    }));
    kids.push(bottomBack(backTo, backLabel));
    show(kids, 'history docked');
  }

  /* ---------- the progress charts: date-proportional x-axis ---------- */

  function niceScale(lo, hi, wholeNumbers) {
    if (lo === hi) {
      var padBy = Math.max(1, Math.abs(lo) * 0.05);
      lo -= padBy;
      hi += padBy;
    }
    var raw = (hi - lo) / 3;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    if (wholeNumbers && mag < 1) mag = 1;
    var n = raw / mag;
    var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
    var min = Math.floor(lo / step) * step;
    var max = Math.ceil(hi / step) * step;
    if (min < 0) min = 0;
    var ticks = [];
    for (var v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
    return { min: min, max: max, ticks: ticks };
  }

  function buildCharts(host, points, customSeries) {
    host.textContent = '';
    var n = points.length;
    var sel = n - 1;
    var series = customSeries || [];
    if (!customSeries) {
      if (points.some(function (p) { return p.top != null; })) {
        series.push({ key: 'top', title: 'Top weight', unit: ' lb', whole: false });
      }
      series.push({ key: 'reps', title: 'Total reps', unit: '', whole: true });
    }

    var days = points.map(function (p) { return dayNum(p.date); });
    var minDay = days[0], maxDay = days[n - 1], daySpan = maxDay - minDay;
    function frac(i) {
      if (n <= 1) return 0.5;
      if (daySpan > 0) return (days[i] - minDay) / daySpan;
      return i / (n - 1);
    }

    var dateLine = el('p', { class: 'chart-date', 'aria-live': 'polite' });
    host.appendChild(dateLine);

    var boxes = series.map(function (s) {
      var value = el('span', { class: 'chart-value' });
      var plot = el('div', { class: 'chart-plot', tabindex: '0', role: 'group', 'aria-label': s.title + ' per session. Use the left and right arrow keys to move between sessions.' });
      host.appendChild(el('div', { class: 'chart' }, [
        el('div', { class: 'chart-head' }, [
          el('span', { class: 'chart-key ' + s.key, 'aria-hidden': 'true' }),
          el('span', { class: 'chart-title', text: s.title }),
          value
        ]),
        plot
      ]));
      var box = { s: s, value: value, plot: plot, geom: null };

      function pick(e) {
        if (!box.geom || n < 2) return;
        var rect = plot.getBoundingClientRect();
        var px = e.clientX - rect.left;
        var bestI = 0, bestDist = Infinity;
        for (var i = 0; i < n; i++) {
          var cx = box.geom.left + box.geom.span * frac(i);
          var dist = Math.abs(px - cx);
          if (dist < bestDist) { bestDist = dist; bestI = i; }
        }
        select(bestI);
      }
      plot.addEventListener('pointerdown', pick);
      plot.addEventListener('pointermove', pick);
      plot.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); select(Math.max(0, sel - 1)); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); select(Math.min(n - 1, sel + 1)); }
      });
      return box;
    });

    function select(i) {
      if (i === sel) return;
      sel = i;
      draw();
    }

    function draw() {
      dateLine.textContent = fmtDate(points[sel].date) + (sel === n - 1 ? ' (latest)' : '');
      boxes.forEach(function (b) {
        var v = points[sel][b.s.key];
        b.value.textContent = v == null ? 'no weight' : fmtComma(v) + b.s.unit;
        b.geom = drawPlot(b.plot, points, b.s, sel, frac);
      });
    }
    draw();
  }

  function drawPlot(plot, points, s, sel, frac) {
    var n = points.length;
    var W = Math.max(240, Math.floor(plot.clientWidth || 320));
    var H = 138;
    var m = { l: 52, r: 16, t: 12, b: 28 };
    var pw = W - m.l - m.r;
    var ph = H - m.t - m.b;

    var vals = [];
    points.forEach(function (p) { if (p[s.key] != null) vals.push(p[s.key]); });
    var sc = niceScale(Math.min.apply(null, vals), Math.max.apply(null, vals), s.whole);

    function x(i) { return m.l + pw * frac(i); }
    function y(v) { return m.t + ph * (1 - (v - sc.min) / (sc.max - sc.min)); }

    var svg = sv('svg', {
      width: W,
      height: H,
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label': s.title + ', ' + plural(vals.length, 'session', 'sessions') + '. From ' + fmtComma(vals[0]) + s.unit + ' to ' + fmtComma(vals[vals.length - 1]) + s.unit + '.'
    });

    var gradId = 'grad-' + s.key + '-' + Math.random().toString(36).slice(2, 7);
    var defs = sv('defs');
    var grad = sv('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
    var colorMap = { top: '#EF1E36', e1rm: '#FF6B7D', vol: '#38BDF8', reps: '#FFFFFF' };
    var c = colorMap[s.key] || '#FFFFFF';
    grad.appendChild(sv('stop', { offset: '0%', 'stop-color': c, 'stop-opacity': s.key === 'reps' ? '0.16' : '0.32' }));
    grad.appendChild(sv('stop', { offset: '100%', 'stop-color': c, 'stop-opacity': '0' }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    sc.ticks.forEach(function (t) {
      svg.appendChild(sv('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: 'grid' }));
      svg.appendChild(sv('text', { x: m.l - 8, y: y(t) + 5, class: 'tick', 'text-anchor': 'end' }, t >= 1000 ? (Math.round(t / 100) / 10) + 'k' : fmtNum(t)));
    });

    if (n > 1) svg.appendChild(sv('line', { x1: x(sel), x2: x(sel), y1: m.t, y2: m.t + ph, class: 'cross' }));

    var d = '', firstX = null, lastX = null;
    points.forEach(function (p, i) {
      if (p[s.key] == null) return;
      var px = x(i).toFixed(1), py = y(p[s.key]).toFixed(1);
      if (firstX === null) firstX = px;
      lastX = px;
      d += (d ? 'L' : 'M') + px + ' ' + py;
    });
    if (vals.length > 1) {
      var bottomY = (m.t + ph).toFixed(1);
      svg.appendChild(sv('path', { d: d + 'L' + lastX + ' ' + bottomY + 'L' + firstX + ' ' + bottomY + 'Z', fill: 'url(#' + gradId + ')' }));
      svg.appendChild(sv('path', { d: d, class: 'line ' + s.key }));
    }

    points.forEach(function (p, i) {
      if (p[s.key] == null) return;
      var isSel = i === sel;
      if (n > 16 && !isSel && i !== n - 1) return;
      svg.appendChild(sv('circle', { cx: x(i).toFixed(1), cy: y(p[s.key]).toFixed(1), r: isSel ? 6 : 4, class: 'dot ' + s.key }));
    });

    if (n === 1) {
      svg.appendChild(sv('text', { x: x(0), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, fmtShort(points[0].date)));
    } else {
      svg.appendChild(sv('text', { x: m.l, y: H - 8, class: 'tick', 'text-anchor': 'start' }, fmtShort(points[0].date)));
      svg.appendChild(sv('text', { x: W - m.r, y: H - 8, class: 'tick', 'text-anchor': 'end' }, fmtShort(points[n - 1].date)));
    }

    plot.textContent = '';
    plot.appendChild(svg);
    return { left: m.l, span: pw };
  }

  /* ====================================================================
     4. How to run it
     ==================================================================== */

  function viewHow() {
    var rules = Array.isArray(PROGRAM.rules) ? PROGRAM.rules : [];
    var kids = [topBar('How to run it')];
    rules.forEach(function (r) {
      if (!r) return;
      kids.push(el('section', { class: 'rule' }, [
        r.title ? el('h2', { text: String(r.title) }) : null,
        r.text ? el('p', { text: String(r.text) }) : null,
        Array.isArray(r.list) ? el('ul', null, r.list.map(function (line) { return el('li', { text: String(line) }); })) : null
      ]));
    });
    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'how docked');
  }

  /* ====================================================================
     5. Settings
     ==================================================================== */

  function viewSettings() {
    var status = el('p', { class: 'notice', role: 'status', hidden: true });
    function say(msg) { status.textContent = msg; status.hidden = !msg; }

    var lastLine = el('p', { class: 'small' });
    var countLine = el('p', { class: 'small' });
    function drawFacts() {
      var m = Store.meta();
      lastLine.textContent = m.lastExport ? 'Last export from this phone: ' + fmtDate(m.lastExport) + '.' : 'No export made from this phone yet.';
      var count = Store.sessions().length;
      countLine.textContent = plural(count, 'session', 'sessions') + ' saved on this phone' + (Store.active() ? ', plus one workout in progress.' : '.');
    }

    /* ----- export ----- */

    function download(json, name) {
      if (lastDownloadUrl) { try { URL.revokeObjectURL(lastDownloadUrl); } catch (e) { /* fine */ } }
      lastDownloadUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      var a = el('a', { href: lastDownloadUrl, download: name, class: 'sr' });
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    function doExport() {
      var t = today();
      var json = JSON.stringify(Store.exportObject(t), null, 2);
      var name = 'ap-gains-backup-' + t + '.json';

      function finished() {
        var m = Store.meta();
        Store.saveMeta({ lastExport: t, micOff: m.micOff });
        drawFacts();
        say('Backup made: ' + name + '. Keep it somewhere off this phone, like iCloud Drive or email.');
      }

      var file = null;
      try { file = new File([json], name, { type: 'application/json' }); } catch (e) { file = null; }
      var touchDevice = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      var canShareFile = false;
      try { canShareFile = !!(file && touchDevice && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShareFile = false; }

      if (canShareFile) {
        // On the phone this opens the share sheet: Save to Files, AirDrop, Mail.
        navigator.share({ files: [file], title: 'AP Gains backup' }).then(finished, function (err) {
          if (err && err.name === 'AbortError') return;   // he closed the share sheet
          download(json, name);
          finished();
        });
      } else {
        download(json, name);
        finished();
      }
    }

    /* ----- import ----- */

    var fileIn = el('input', { type: 'file', id: 'import-file', class: 'sr', accept: 'application/json,.json' });
    fileIn.addEventListener('change', function () {
      var f = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onerror = function () { say('Could not open that file.'); };
      reader.onload = function () {
        var obj = null;
        try { obj = JSON.parse(String(reader.result)); } catch (e) { obj = null; }
        var info = Store.inspect(obj);
        if (!info.ok) { say('That file is not an AP Gains backup.'); return; }
        openSheet({
          title: 'Replace what is on this phone?',
          body: 'The backup has ' + plural(info.sessions, 'session', 'sessions')
            + (info.exportedOn ? ', exported ' + fmtDate(info.exportedOn) : '')
            + '. It replaces everything saved here now.',
          actions: [
            { label: 'Replace with the backup', kind: 'primary', fn: function () {
              var res = Store.importObject(obj);
              drawFacts();
              if (!res.ok) { say('That file is not an AP Gains backup.'); return; }
              say('Backup restored: ' + plural(res.sessions, 'session', 'sessions') + '.'
                + (res.skipped ? ' ' + plural(res.skipped, 'entry', 'entries') + ' could not be read and ' + (res.skipped === 1 ? 'was' : 'were') + ' skipped.' : '')
                + (res.saved === false ? ' Warning: this browser did not let the app save it.' : ''));
            } },
            { label: 'Cancel' }
          ]
        });
      };
      reader.readAsText(f);
    });

    /* ----- update ----- */

    function doUpdate() {
      if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
        location.reload();
        return;
      }
      if (navigator.onLine === false) { say('No connection. Try again when you have signal.'); return; }
      say('Checking.');
      var chan = new MessageChannel();
      chan.port1.onmessage = function (e) {
        if (e.data && e.data.ok) location.reload();
        else say('Could not reach the app files. Try again when you have signal.');
      };
      navigator.serviceWorker.controller.postMessage({ type: 'refresh' }, [chan.port2]);
    }

    /* ----- reset ----- */

    function doReset() {
      openSheet({
        title: 'Delete everything on this phone?',
        body: 'Every session and update will be erased. This cannot be undone. Export a backup first if you want to keep anything.',
        actions: [
          { label: 'Delete everything', kind: 'danger', fn: function () {
            Store.reset();
            try { localStorage.removeItem(UI_KEY); } catch (e) { /* fine */ }
            drawFacts();
            say('Everything on this phone was deleted.');
          } },
          { label: 'Cancel' }
        ]
      });
    }

    drawFacts();
    show([
      topBar('Settings'),
      storageWarning(),
      status,
      el('section', { class: 'rule' }, [
        el('h2', { text: 'Backup' }),
        el('p', { text: 'Your updates are saved only on this phone. Export is the only backup. Do it often, and before you change phones.' }),
        el('button', { type: 'button', class: 'btn primary big', text: 'Export backup', onclick: doExport }),
        lastLine,
        el('label', { class: 'btn', for: 'import-file', text: 'Import backup', role: 'button', tabindex: '0', onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } } }),
        fileIn,
        el('p', { class: 'small', text: 'Import replaces everything on this phone with the contents of a backup file.' }),
        countLine
      ]),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'App' }),
        el('p', { text: 'Works offline. With signal, this fetches the newest version of the app. Your data is not touched.' }),
        el('button', { type: 'button', class: 'btn', text: 'Check for update', onclick: doUpdate })
      ]),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'Reset' }),
        el('button', { type: 'button', class: 'btn danger', text: 'Reset data', onclick: doReset })
      ]),
      bottomBack('#/', 'Home')
    ], 'settings docked');
  }

  /* ====================================================================
     If program.js has a mistake in it
     ==================================================================== */

  function viewBroken() {
    show([
      topBar('AP Gains'),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'The program file could not be read' }),
        el('p', { text: 'program.js has a mistake in it, most often a missing comma or quote from the last edit. Undo the last change to that file and reload.' }),
        el('p', { text: 'Your saved history is safe. It is stored separately.' })
      ])
    ], 'how');
  }

  /* ====================================================================
     Getting around
     ==================================================================== */

  function autoFinishExpired(now) {
    var a = Store.active();
    if (!a || !a.date) return false;
    var w = workoutById(a.workoutId);
    if (!w) { Store.saveActive(null); return false; }
    var pt = ptParts(now);
    var nextDay = addDays(a.date, 1);
    var expired = pt.ymd > a.date && (pt.ymd > nextDay || pt.hour > 0 || pt.minute >= 1);
    if (!expired) return false;
    var saved = Store.addSession(buildSession(w, a, a.date));
    if (!saved) return false;
    Store.saveActive(null);
    notice = 'Auto-finished ' + w.name + ' from ' + fmtDate(a.date) + '.';
    return true;
  }

  function route() {
    closeSheet();
    if (cleanup) { cleanup(); cleanup = null; }
    redrawCharts = null;
    renderedWeekMon = '';
    editingSession = false;
    keptScroll = false;

    if (autoFinishExpired() && /^#\/workout\//.test(location.hash)) {
      history.replaceState(null, '', '#/');
    }

    var raw = location.hash.replace(/^#\/?/, '');
    var seg = raw.split('/').map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });

    if (seg[0] === 'workout') viewWorkout(seg[1]);
    else if (seg[0] === 'week') viewHome(seg[1]);
    else if (seg[0] === 'analytics' || seg[0] === 'history') {
      if (seg[1] === 'dates') { sessionBackHash = '#/analytics/dates'; viewHistoryDates(); }
      else if (seg[1] === 'session') viewSession(seg[2]);
      else if (seg[1] === 'lift') viewHistoryLift(seg[2]);
      else viewHistoryOverview();
    }
    else if (seg[0] === 'how') viewHow();
    else if (seg[0] === 'settings') viewSettings();
    else viewHome();

    restoreScroll = false;
    if (!keptScroll) window.scrollTo(0, 0);
  }

  function start() {
    if (!Store) { appEl.textContent = 'The app files did not load. Reload the page.'; return; }
    if (!loadProgram()) { viewBroken(); return; }

    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* fine */ }

    // A workout in progress that no longer exists in the program cannot be shown.
    var a = Store.active();
    if (a && !workoutById(a.workoutId)) { Store.saveActive(null); a = null; }
    if (autoFinishExpired()) a = null;

    // Opening the app mid-workout goes straight back to it. Otherwise it opens on Home.
    var h = location.hash;
    if (a && (h === '' || h === '#' || h === '#/')) {
      history.replaceState(null, '', '#/workout/' + encodeURIComponent(a.workoutId));
    }
    restoreScroll = true;

    window.addEventListener('hashchange', route);
    window.addEventListener('resize', function () { if (redrawCharts) redrawCharts(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (autoFinishExpired()) {
        if (cleanup) { cleanup(true); cleanup = null; }
        if (/^#\/workout\//.test(location.hash)) history.replaceState(null, '', '#/');
        route();
        return;
      }
      if (renderedWeekMon && renderedWeekMon !== currentWeekStart() && (!location.hash || location.hash === '#/' || location.hash === '#')) {
        viewHome();
      }
    });
    route();

    if ('serviceWorker' in navigator) {
      // Makes the app work with no signal after the first load.
      navigator.serviceWorker.register('sw.js').catch(function () { /* still works online */ });
    }
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    } catch (e) { /* optional */ }
  }

  start();
})();
