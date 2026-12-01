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
  var listening = null;             // { rec, btn } while the in-app mic is on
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
  function setPills(nums, compact) {
    var sets = setsOf(nums);
    if (!sets.length) return null;
    return el('div', { class: 'set-pills' + (compact ? ' compact' : '') }, sets.map(function (s, idx) {
      var val = s.w != null ? fmtNum(s.w) + ' lb \u00d7 ' + s.r : plural(s.r, 'rep', 'reps');
      return el('span', { class: 'set-pill' }, [
        el('span', { class: 'set-idx', text: 'S' + (idx + 1) }),
        el('span', { class: 'set-val', text: val })
      ]);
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
    return WORKOUTS.length > 0;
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

  function findItem(session, liftId) {
    for (var i = 0; i < session.items.length; i++) if (session.items[i].liftId === liftId) return session.items[i];
    return null;
  }

  function hasText(item) { return !!(item && item.text && item.text.trim()); }

  // Most recent written update for a lift, looking only at sessions before index `before`.
  function lastUpdate(liftId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it)) return { session: list[i], item: it, index: i };
    }
    return null;
  }

  // Most recent update with readable numbers, before index `before`.
  function lastNumbers(liftId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it) && it.nums) return { session: list[i], item: it, index: i };
    }
    return null;
  }

  // Every written update for a lift, newest first.
  function updatesFor(liftId) {
    var list = Store.sessions();
    var out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it)) out.push({ session: list[i], item: it, index: i });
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
    return { done: false, text: '', swap: '', nums: null, manual: false, autoKey: '', autoDone: false };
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
    var micButtons = [];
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
      if (!it.done && !(it.text && it.text.trim()) && !(it.swap && it.swap.trim())) delete a.items[liftId];
      Store.saveActive(Object.keys(a.items).length ? a : null);
      discardBtn.hidden = !Store.active();
      saveWarn.hidden = Store.ok();
      updateProgress();
    }

    /* ---------- one row per lift ---------- */

    function liftRow(lift) {
      var last = lastUpdate(lift.id);
      var hint = readerHint(lift);
      var start = getItem(lift.id) || blankItem();
      var uid = lift.id.replace(/[^a-zA-Z0-9_-]/g, '_');

      var li = el('li', { class: 'lift' });

      var chk = el('input', { type: 'checkbox', class: 'check', id: 'c-' + uid, 'aria-label': 'Done: ' + lift.name });
      chk.checked = !!start.done;

      var machineP = el('p', { class: 'machine' });
      var insteadP = el('p', { class: 'instead' });

      var head = el('div', { class: 'lift-head' }, [
        chk,
        el('div', { class: 'lift-title' }, [
          lift.optional ? el('span', { class: 'opt', text: lift.optional }) : null,
          el('h2', null, [el('label', { for: 'c-' + uid, text: lift.name })]),
          machineP,
          insteadP,
          lift.target ? el('p', { class: 'target', text: lift.target }) : null
        ])
      ]);
      li.appendChild(head);

      if (last) {
        var lastPills = last.item.nums ? setPills(last.item.nums, false) : null;
        li.appendChild(el('div', { class: 'last' }, [
          el('span', { class: 'k', text: 'Last time, ' + fmtDate(last.session.date) }),
          lastPills || el('span', { class: 'last-text', text: last.item.text }),
          last.item.swap ? el('span', { class: 'last-swap', text: 'Used: ' + last.item.swap }) : null
        ]));
      }

      var tip = progression(lift, last);
      if (tip) li.appendChild(el('p', { class: 'hint', text: tip }));

      var ta = el('textarea', {
        id: 't-' + uid,
        class: 'update',
        rows: '1',
        placeholder: 'e.g. 135x8, 155x8, 175x6',
        enterkeyhint: 'done',
        autocapitalize: 'sentences',
        autocomplete: 'off'
      });
      ta.value = start.text || '';

      var mic = el('button', { type: 'button', class: 'mic', 'aria-label': 'Dictate what I did for ' + lift.name, 'aria-pressed': 'false' }, [micIcon()]);
      micButtons.push(mic);

      li.appendChild(el('label', { class: 'k field-label', for: 't-' + uid, text: 'What I did' }));
      li.appendChild(el('div', { class: 'field' }, [ta, mic]));

      var readLine = el('p', { class: 'readas', hidden: true });
      var fixBox = el('div', { class: 'fix', hidden: true });
      li.appendChild(readLine);
      li.appendChild(fixBox);

      var swapBtn = el('button', { type: 'button', class: 'chip', text: 'Swap machine', 'aria-expanded': 'false' });
      var whyBtn = (lift.why || lift.cues)
        ? el('button', { type: 'button', class: 'chip', text: 'Why and how', 'aria-expanded': 'false' })
        : null;
      li.appendChild(el('div', { class: 'chips' }, [swapBtn, whyBtn]));

      var swapIn = el('input', {
        type: 'text',
        id: 's-' + uid,
        class: 'swap-input',
        placeholder: 'Machine name',
        autocomplete: 'off',
        enterkeyhint: 'done'
      });
      swapIn.value = start.swap || '';
      var swapBox = el('div', { class: 'panel', hidden: true }, [
        el('label', { class: 'k', for: 's-' + uid, text: 'Using today instead' }),
        swapIn,
        el('p', { class: 'small', text: 'Your update still files under ' + lift.name + '. Clear the box to undo.' })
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

      function grow() {
        ta.style.height = 'auto';
        ta.style.height = Math.max(ta.scrollHeight, 52) + 'px';
      }

      function drawMachine(cur) {
        var swap = cur && cur.swap ? cur.swap.trim() : '';
        if (swap) {
          machineP.textContent = 'Today: ' + swap;
          machineP.classList.add('swapped');
          insteadP.textContent = lift.machine ? 'Instead of ' + lift.machine : '';
          insteadP.hidden = !lift.machine;
        } else {
          machineP.textContent = lift.machine;
          machineP.classList.remove('swapped');
          insteadP.hidden = true;
        }
        machineP.hidden = !machineP.textContent;
      }

      function drawReadAs(cur) {
        readLine.textContent = '';
        var pills = cur && hasText(cur) ? setPills(cur.nums, false) : null;
        if (pills) {
          add(readLine, [
            el('div', { class: 'readas-main' }, [
              cur.manual ? el('span', { class: 'readas-text', text: 'Sets (corrected)' }) : null,
              pills
            ]),
            el('button', { type: 'button', class: 'link', text: 'Fix', 'aria-label': 'Fix the sets read for ' + lift.name, onclick: openFix })
          ]);
          readLine.hidden = false;
        } else if (cur && hasText(cur) && cur.manual) {
          // He removed the numbers himself. Keep a way to bring them back.
          add(readLine, [
            el('span', { class: 'readas-text', text: 'No sets kept.' }),
            el('button', { type: 'button', class: 'link', text: 'Fix', 'aria-label': 'Fix the sets read for ' + lift.name, onclick: openFix })
          ]);
          readLine.hidden = false;
        } else {
          readLine.hidden = true;
          fixBox.hidden = true;
        }
      }

      function refresh() {
        var cur = getItem(lift.id);
        var done = !!(cur && cur.done);
        li.classList.toggle('done', done);
        if (chk.checked !== done) chk.checked = done;
        drawMachine(cur);
        drawReadAs(cur);
      }

      /* ----- the update field ----- */

      var textTimer = null;

      function commitText() {
        if (textTimer) { clearTimeout(textTimer); textTimer = null; }
        var val = ta.value;
        var cur = getItem(lift.id);
        if ((cur ? cur.text : '') === val) return;
        touch(lift.id, function (it) {
          it.text = val;
          if (!val.trim()) {
            it.nums = null;
            it.manual = false;
            it.autoKey = '';
            if (it.autoDone) { it.done = false; it.autoDone = false; }
            return;
          }
          var auto = readNums(val, hint);
          var key = formatNums(auto);
          // A correction he made by hand stays until the numbers in the text change.
          if (!(it.manual && it.autoKey === key)) {
            it.nums = auto;
            it.manual = false;
            it.autoKey = '';
          }
          // Saving an update also checks the box.
          if (!it.done) { it.done = true; it.autoDone = true; }
        });
        refresh();
      }

      function onText() {
        grow();
        if (textTimer) clearTimeout(textTimer);
        textTimer = setTimeout(commitText, 180);
      }

      ta.addEventListener('input', onText);
      ['change', 'blur', 'compositionend'].forEach(function (ev) { ta.addEventListener(ev, commitText); });
      ta.addEventListener('keydown', function (e) {
        // Return closes the keyboard instead of adding a line.
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ta.blur(); }
      });

      chk.addEventListener('change', function () {
        var want = chk.checked;
        touch(lift.id, function (it) { it.done = want; it.autoDone = false; });
        refresh();
      });

      /* ----- swap machine ----- */

      function toggle(btn, box, focusEl) {
        var openNow = box.hidden;
        box.hidden = !openNow;
        btn.setAttribute('aria-expanded', openNow ? 'true' : 'false');
        if (openNow && focusEl) { try { focusEl.focus(); } catch (e) { /* fine */ } }
      }
      swapBtn.addEventListener('click', function () { toggle(swapBtn, swapBox, swapIn); });
      if (whyBtn) whyBtn.addEventListener('click', function () { toggle(whyBtn, whyBox, null); });

      function onSwap() {
        var val = swapIn.value;
        var cur = getItem(lift.id);
        if ((cur ? cur.swap : '') === val) return;
        touch(lift.id, function (it) { it.swap = val; });
        refresh();
      }
      ['input', 'change', 'blur', 'compositionend'].forEach(function (ev) { swapIn.addEventListener(ev, onSwap); });
      swapIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); swapIn.blur(); }
      });

      /* ----- correcting the numbers that were read ----- */

      function openFix() {
        var cur = getItem(lift.id);
        if (!cur) return;
        if (!fixBox.hidden) { fixBox.hidden = true; return; }
        fixBox.textContent = '';
        var rows = el('div', { class: 'fix-rows' });

        function reindex() {
          Array.prototype.forEach.call(rows.children, function (row, i) {
            var lbl = row.querySelector('.fix-idx');
            if (lbl) lbl.textContent = 'S' + (i + 1);
          });
        }

        function addRow(s) {
          var wIn = el('input', { type: 'text', inputmode: 'decimal', class: 'fix-w', placeholder: 'Weight', 'aria-label': 'Weight in pounds', autocomplete: 'off' });
          wIn.value = s && s.w != null ? fmtNum(s.w) : '';
          var rIn = el('input', { type: 'text', inputmode: 'numeric', class: 'fix-r', placeholder: 'Reps', 'aria-label': 'Reps for this set', autocomplete: 'off' });
          rIn.value = s && s.r != null ? String(s.r) : '';
          var row = el('div', { class: 'fix-row' }, [
            el('span', { class: 'fix-idx', text: 'S' + (rows.children.length + 1) }),
            wIn,
            el('span', { class: 'unit', text: 'lb \u00d7' }),
            rIn,
            el('button', { type: 'button', class: 'fix-del', text: '\u00d7', 'aria-label': 'Remove set', onclick: function () { row.remove(); reindex(); } })
          ]);
          rows.appendChild(row);
          return wIn;
        }

        var sets = setsOf(cur.nums);
        if (!sets.length) sets = [null];
        sets.forEach(addRow);

        function done() {
          var out = [];
          Array.prototype.forEach.call(rows.children, function (row) {
            var wv = parseFloat(String(row.querySelector('.fix-w').value).replace(',', '.'));
            var rv = parseInt(String(row.querySelector('.fix-r').value).replace(/[^0-9]/g, ''), 10);
            if (isFinite(rv) && rv > 0) out.push({ w: isFinite(wv) && wv > 0 ? wv : null, r: rv });
          });
          var nums = null;
          try { nums = Reader && Reader.clean ? Reader.clean({ sets: out }) : null; } catch (e) { nums = null; }
          touch(lift.id, function (it) {
            it.nums = nums;
            it.manual = true;
            it.autoKey = formatNums(readNums(it.text, hint));
          });
          fixBox.hidden = true;
          refresh();
        }

        function reread() {
          touch(lift.id, function (it) {
            it.nums = readNums(it.text, hint);
            it.manual = false;
            it.autoKey = '';
          });
          fixBox.hidden = true;
          refresh();
        }

        function none() {
          touch(lift.id, function (it) {
            it.nums = null;
            it.manual = true;
            it.autoKey = formatNums(readNums(it.text, hint));
          });
          fixBox.hidden = true;
          refresh();
        }

        add(fixBox, [
          el('p', { class: 'k', text: 'Edit sets' }),
          el('p', { class: 'small', text: 'One row per set. Your written note stays untouched.' }),
          rows,
          el('div', { class: 'fix-actions' }, [
            el('button', { type: 'button', class: 'chip', text: '+ Add set', onclick: function () {
              var lastRow = rows.lastElementChild;
              var lastW = lastRow ? parseFloat(String(lastRow.querySelector('.fix-w').value).replace(',', '.')) : NaN;
              var f = addRow(isFinite(lastW) && lastW > 0 ? { w: lastW, r: '' } : null);
              try { f.focus(); } catch (e) { /* fine */ }
            } }),
            el('button', { type: 'button', class: 'chip', text: 'Read again', onclick: reread }),
            el('button', { type: 'button', class: 'chip', text: 'No sets', onclick: none })
          ]),
          el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: done })
        ]);
        fixBox.hidden = false;
      }

      /* ----- in-app microphone (only where the browser supports it) ----- */

      mic.addEventListener('click', function () { dictateInto(ta, mic, commitText); });

      // A checked lift is dimmed, but never while he is writing in it.
      li.addEventListener('focusin', function (e) {
        if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.type === 'text')) li.classList.add('editing');
      });
      li.addEventListener('focusout', function () { li.classList.remove('editing'); });

      afterMount.push(function () { grow(); refresh(); });
      return li;
    }

    /* ---------- finishing ---------- */

    var finishMsg = el('p', { class: 'notice', role: 'status', hidden: true });
    var saveWarn = el('p', { class: 'warn', role: 'alert', hidden: true, text: 'This browser is not letting the app save. Updates will be lost when you close it. Check that Private Browsing is off.' });
    var discardBtn = el('button', { type: 'button', class: 'btn quiet danger-text', text: 'Discard this workout', hidden: true });

    function flush() {
      if (closed) return;
      // Belt and braces: make sure whatever is in a field right now is saved.
      var fields = appEl.querySelectorAll('textarea.update, input.swap-input');
      Array.prototype.forEach.call(fields, function (f) { f.dispatchEvent(new Event('change')); });
    }

    function finish() {
      flush();
      stopListening();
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
            stopListening();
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
    setMicVisibility();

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
      stopListening();
    };
  }

  /* ---------- in-app microphone: a bonus on top of keyboard dictation ---------- */

  function micIcon() {
    var s = sv('svg', { viewBox: '0 0 24 24', width: 26, height: 26, 'aria-hidden': 'true', focusable: 'false' });
    s.appendChild(sv('rect', { x: 9, y: 3, width: 6, height: 11, rx: 3, fill: 'currentColor' }));
    s.appendChild(sv('path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    return s;
  }

  function speechClass() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function micAvailable() {
    return !!speechClass() && !Store.meta().micOff;
  }

  function setMicVisibility() {
    document.documentElement.classList.toggle('no-mic', !micAvailable());
  }

  // The browser's speech engine failed. Hide the button for good and say nothing.
  function micGone() {
    var m = Store.meta();
    Store.saveMeta({ lastExport: m.lastExport, micOff: true });
    setMicVisibility();
  }

  function stopListening() {
    if (!listening) return;
    var l = listening;
    listening = null;
    try { l.rec.onresult = null; l.rec.onerror = null; l.rec.abort(); } catch (e) { /* already stopped */ }
    l.btn.classList.remove('on');
    l.btn.setAttribute('aria-pressed', 'false');
  }

  function dictateInto(field, btn, onText) {
    if (listening) {
      var same = listening.btn === btn;
      var prev = listening;
      // Tapping the lit button ends listening and keeps what was heard.
      try { prev.rec.stop(); } catch (e) { /* already stopped */ }
      if (same) return;
      stopListening();
    }
    var SR = speechClass();
    if (!SR) { micGone(); return; }
    var rec;
    try {
      rec = new SR();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
    } catch (e) {
      micGone();
      return;
    }
    rec.onresult = function (e) {
      var said = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) said += e.results[i][0].transcript;
      }
      said = said.trim();
      if (!said) return;
      var have = field.value.replace(/\s+$/, '');
      field.value = have ? have + ' ' + said : said;
      onText();
    };
    rec.onerror = function (e) {
      var code = e && e.error;
      if (code === 'no-speech' || code === 'aborted') return;
      if (listening && listening.rec === rec) listening = null;
      btn.classList.remove('on');
      btn.setAttribute('aria-pressed', 'false');
      // Transient errors (like offline/network) should not permanently hide the mic.
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') micGone();
    };
    rec.onend = function () {
      btn.classList.remove('on');
      btn.setAttribute('aria-pressed', 'false');
      if (listening && listening.rec === rec) listening = null;
    };
    try {
      rec.start();
      listening = { rec: rec, btn: btn };
      btn.classList.add('on');
      btn.setAttribute('aria-pressed', 'true');
    } catch (e) {
      micGone();
    }
  }

  /* ====================================================================
     3. History & Analytics
     ==================================================================== */

  var LIFT_MUSCLE = {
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
    'ub-behind-body-cable-curl': 'Biceps'
  };

  function muscleOf(liftId, name) {
    if (LIFT_MUSCLE[liftId]) return LIFT_MUSCLE[liftId];
    var s = String(name || liftId || '').toLowerCase();
    if (/calf/.test(s)) return 'Calves';
    if (/hamstring|leg curl/.test(s)) return 'Hamstrings';
    if (/glute/.test(s)) return 'Glutes';
    if (/squat|leg ext|quad/.test(s)) return 'Quads';
    if (/chest|pec|fly|press|dip/.test(s) && !/tricep/.test(s)) return 'Chest';
    if (/row|pulldown|lat/.test(s)) return 'Back';
    if (/curl|bicep/.test(s)) return 'Biceps';
    if (/tricep/.test(s)) return 'Triceps';
    if (/lateral|delt|shoulder/.test(s)) return 'Side Delts';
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

  // Lifts in the program, grouped by workout, plus any that were logged and later removed.
  function liftChoices() {
    var groups = WORKOUTS.map(function (w) {
      return { label: w.name, lifts: w.lifts.map(function (l) { return { id: l.id, name: l.name }; }) };
    });
    var retired = {};
    var order = [];
    Store.sessions().forEach(function (s) {
      s.items.forEach(function (it) {
        if (LIFTS[it.liftId] || !hasText(it)) return;
        if (!retired[it.liftId]) order.push(it.liftId);
        retired[it.liftId] = it.name;
      });
    });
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
    Object.keys(LIFT_MUSCLE).forEach(function (id) { muscleSets[LIFT_MUSCLE[id]] = 0; });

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
          var mus = muscleOf(it.liftId, it.name);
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
      s.items.forEach(function (it) { if (it.nums) seenLifts[it.liftId] = it.name; });
    });
    Object.keys(seenLifts).forEach(function (lid) {
      var chrono = updatesFor(lid).slice().reverse().filter(function (e) { return !e.item.swap; });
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
            liftName: (LIFTS[lid] && LIFTS[lid].name) || e.item.name,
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
    var swapCount = allEntries.filter(function (e) { return !!(e.item.swap && e.item.swap.trim()); }).length;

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
        if (historyExcludeSwaps && e.item.swap && e.item.swap.trim()) return false;
        if (cutoffDay && dayNum(e.session.date) < cutoffDay) return false;
        return true;
      });

      var chronoForPR = (historyExcludeSwaps
        ? allEntries.filter(function (e) { return !(e.item.swap && e.item.swap.trim()); })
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
        var prev = e.item.nums ? lastNumbers(liftId, e.index) : null;
        var vs = prev ? versus(e.item.nums, prev.item.nums, 'the session before') : '';
        var prTags = prInfo.tagsByIndex[e.index] || [];
        var badges = [];
        prTags.forEach(function (t) { badges.push(el('span', { class: 'pr-badge', text: t })); });
        if (e.item.swap && e.item.swap.trim()) badges.push(el('span', { class: 'swap-badge', text: 'Swap: ' + e.item.swap.trim() }));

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
        var rows = el('div', { class: 'fix-rows' });
        function reindex() {
          Array.prototype.forEach.call(rows.children, function (row, i) {
            var lbl = row.querySelector('.fix-idx');
            if (lbl) lbl.textContent = 'S' + (i + 1);
          });
        }
        function addSetRow(st) {
          var wIn = el('input', { type: 'text', inputmode: 'decimal', class: 'fix-w', placeholder: 'Weight', autocomplete: 'off' });
          wIn.value = st && st.w != null ? fmtNum(st.w) : '';
          var rIn = el('input', { type: 'text', inputmode: 'numeric', class: 'fix-r', placeholder: 'Reps', autocomplete: 'off' });
          rIn.value = st && st.r != null ? String(st.r) : '';
          var row = el('div', { class: 'fix-row' }, [
            el('span', { class: 'fix-idx', text: 'S' + (rows.children.length + 1) }),
            wIn,
            el('span', { class: 'unit', text: 'lb \u00d7' }),
            rIn,
            el('button', { type: 'button', class: 'fix-del', text: '\u00d7', 'aria-label': 'Remove set', onclick: function () { row.remove(); reindex(); } })
          ]);
          rows.appendChild(row);
          return wIn;
        }
        var existingSets = setsOf(it.nums);
        existingSets.forEach(addSetRow);

        var noteIn = el('input', { type: 'text', class: 'swap-input', placeholder: 'Note (optional)', autocomplete: 'off' });
        noteIn.value = it.text || '';
        var swapIn = el('input', { type: 'text', class: 'swap-input', placeholder: 'Swapped machine (optional)', autocomplete: 'off' });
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
              var lw = lr ? parseFloat(String(lr.querySelector('.fix-w').value).replace(',', '.')) : NaN;
              var f = addSetRow(isFinite(lw) && lw > 0 ? { w: lw, r: '' } : null);
              try { f.focus(); } catch (e) {}
            } })
          ]),
          noteIn,
          swapIn
        ]);
        return { orig: it, chk: chk, rows: rows, noteIn: noteIn, swapIn: swapIn, card: card };
      });

      function saveEdits() {
        var newDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIn.value) ? dateIn.value : s.date;
        var newItems = editors.map(function (ed) {
          var outSets = [];
          Array.prototype.forEach.call(ed.rows.children, function (row) {
            var wv = parseFloat(String(row.querySelector('.fix-w').value).replace(',', '.'));
            var rv = parseInt(String(row.querySelector('.fix-r').value).replace(/[^0-9]/g, ''), 10);
            if (isFinite(rv) && rv > 0) outSets.push({ w: isFinite(wv) && wv > 0 ? wv : null, r: rv });
          });
          var nums = outSets.length && Reader && Reader.clean ? Reader.clean({ sets: outSets }) : null;
          var txt = ed.noteIn.value.trim();
          if (!txt && nums) txt = formatNums(nums);
          if (!nums && txt) nums = readNums(txt, readerHint(LIFTS[ed.orig.liftId]));
          return {
            liftId: ed.orig.liftId,
            name: ed.orig.name,
            machine: ed.orig.machine,
            target: ed.orig.target,
            optional: ed.orig.optional,
            done: ed.chk.checked,
            text: txt,
            swap: ed.swapIn.value.trim(),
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
        var prev = lastNumbers(it.liftId, index);
        var vs = prev ? versus(it.nums, prev.item.nums, 'last session') : '';
        if (vs) compare.push(it.name + ': ' + vs);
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
        el('button', { type: 'button', class: 'btn', text: 'Check for update', onclick: doUpdate }),
        Store.meta().micOff ? el('button', {
          type: 'button',
          class: 'btn',
          text: 'Re-enable dictation mic',
          onclick: function (e) {
            var m = Store.meta();
            Store.saveMeta({ lastExport: m.lastExport, micOff: false });
            setMicVisibility();
            e.currentTarget.remove();
            say('Dictation mic re-enabled.');
          }
        }) : null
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
