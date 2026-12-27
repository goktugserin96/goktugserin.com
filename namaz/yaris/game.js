/* The rules of the quiz, its sentences and its memory; no page in here. The app says the same in quiz_words.dart.
   Tests: test/web/game.test.js */
(function (root) {
  'use strict';

  var link = typeof require === 'function' ? require('./link.js') : root.QuizLink;
  var KEY = 'bilgi-yarismasi', KEPT = 40, NOBODY = 'İsimsiz';
  var MONTHS = 'Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık'.split(' ');
  var DAYS = 'Pazar Pazartesi Salı Çarşamba Perşembe Cuma Cumartesi'.split(' ');

  // Which answer of the file stands at each place: as the link says, a statement always as Doğru, Yanlış.
  function places(answers, order) {
    return answers.length === 2 ? (answers[0] === 'Doğru' ? [0, 1] : [1, 0]) : order;
  }

  function points(row) { return row.right.filter(Boolean).length; }

  function ahead(a, b) { return points(b) - points(a) || a.seconds - b.seconds; }

  // Best first; [{place, row, points}], equal results share a place.
  function table(rows) {
    var place = 0, before;
    return rows.slice().sort(ahead).map(function (row, i) {
      if (!before || ahead(before, row)) place = i + 1;
      before = row;
      return { place: place, row: row, points: points(row) };
    });
  }

  // Who is ahead, seen by the player `who`. close: the points are equal, only the time decided.
  function verdict(rows, who) {
    var best = table(rows), me = best.filter(function (t) { return t.row.who === who; })[0];
    if (best.length < 2) return { name: '', text: '', close: false };
    if (me.place > 1) return { name: best[0].row.name, text: 'önde', close: best[0].points === me.points };
    if (best[1].place === 1) return { name: '', text: 'Berabere', close: false };
    return { name: '', text: 'Öndesin', close: best[1].points === me.points };
  }

  // Whether two players have equal points and only the time put one before the other; `best` comes from table().
  function timed(best) {
    return best.some(function (t, i) { return i > 0 && t.points === best[i - 1].points && t.place !== best[i - 1].place; });
  }

  // A player is entered once; the first result counts.
  function merge(rows, more) {
    rows = rows.slice();
    more.forEach(function (row) {
      if (rows.some(function (r) { return r.who === row.who; })) return;
      rows.push({ who: row.who, name: link.cleanName(row.name) || NOBODY, right: row.right, seconds: row.seconds });
    });
    return rows;
  }

  function linkRows(mine, others) { return [mine].concat(others.slice().sort(ahead).slice(0, 7)); }

  function dayIndex(now, first, count) {
    var f = first.split('-');
    var days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(f[0], f[1] - 1, f[2])) / 864e5);
    return (days % count + count) % count;
  }

  function dayMonth(day) { return day.getDate() + ' ' + MONTHS[day.getMonth()]; }

  function dateText(day) { return dayMonth(day) + ' ' + DAYS[day.getDay()]; }

  // "48 sn", "1 dk 12 sn"
  function secondsText(seconds) {
    var minutes = Math.floor(seconds / 60), rest = seconds % 60;
    return [minutes && minutes + ' dk', (rest || !minutes) && rest + ' sn'].filter(Boolean).join(' ');
  }

  // "10 soruda 8 bildi"; the ending makes it "bildin" or "bildim".
  function score(right, count, ending) {
    if (!right) return count + ' soruyu cevapladı' + ending;
    return count + (right === count ? ' sorunun hepsini' : ' soruda ' + right) + ' bildi' + ending;
  }

  // The result as a moon, lit as far as the share of right answers. The words say that it is about them and not about the moon in
  // the sky; '' when nothing is lit.
  function moonText(right, count) {
    return !right ? '' : right === count ? 'Dolunay' : right / count < 0.65 ? 'Bildikçe ay dolar' : 'Dolunaya ' + (count - right) + ' doğru kaldı';
  }

  // The first words after an answer; `pick` is its position in the file. They name the right one: on a small phone the page has
  // moved past the answers when this is read.
  function verdictOn(question, pick) {
    var right = question.a[0];
    if (question.a.length === 4) return (pick ? 'Doğrusu: ' : 'Bildin: ') + right;
    return (pick ? 'Aslında bu bilgi ' : 'Bildin, bu bilgi ') + (right === 'Doğru' ? 'doğru.' : 'yanlış.');
  }

  // Marks where long words may be divided (soft hyphens): in Turkish a syllable begins with the last consonant before a vowel. With
  // `least` only in words of at least so many letters.
  function syllables(text, least) {
    return text.replace(/\S+/g, function (word) {
      if (word.length < least) return word;
      return word.replace(/([a-zçğıİöşüâîûêéô]{2})(?=[b-df-hj-np-tv-zçğş][aeıioöuüâîûêéôİ])/gi, '$1\u00AD');
    });
  }

  // What goes with a link. The seven of a day carry their marks: they are the same for everybody, and marks give no answer away.
  function message(marks, reply, url, day) {
    var said = score(marks.filter(Boolean).length, marks.length, 'm') + '.', call = (reply ? 'Tabloya bak' : 'Sıra sende') + ':\n' + url;
    if (!day) return 'Bilgi yarışması: ' + said + ' ' + call;
    return 'Bilgi yarışması, ' + dayMonth(day) + ': ' + said + '\n' + marks.map(function (ok) { return ok ? '🌕' : '🌑'; }).join('') + '\n' + call;
  }

  /* A set as this browser remembers it:
     q question numbers, who the own number in links, begun, at the open question, picks the answers given (0 is the right
     one), ms the time spent on them, links the links that brought somebody new. */

  function others(set) {
    return set.links.reduce(function (rows, payload) { return merge(rows, link.decode(payload).rows); }, [])
      .filter(function (row) { return row.who !== set.who; });
  }

  // Takes in the players of a link; false when it brings nobody new.
  function join(set, payload) {
    var known = others(set).length;
    set.links.push(payload);
    if (others(set).length > known) return true;
    set.links.pop();
    return false;
  }

  function mine(set, name) {
    var right = set.picks.map(function (pick) { return pick === 0; });
    return { who: set.who, name: name, right: right, seconds: Math.min(3600, Math.round(set.ms / 1000)) };
  }

  function whole(n, below) { return typeof n === 'number' && n >= 0 && n < below && n % 1 === 0; }

  // Nothing that comes out of the storage is trusted.
  function sound(set) {
    try {
      var read = link.decode(link.encode(set.q, []));
      return read.questions.join() === set.q.join() && whole(set.who, 65536) && typeof set.begun === 'boolean' &&
        set.picks.length <= set.q.length && whole(set.at, set.picks.length + 1) && set.at >= set.picks.length - 1 &&
        set.picks.every(function (pick) { return whole(pick, 4); }) && set.ms >= 0 &&
        set.links.every(function (payload) { return link.decode(payload).questions.join() === set.q.join(); });
    } catch (e) { return false; }
  }

  // How much further `a` is than `b`, two states of one set: answers are final, and time only grows.
  function further(a, b) { return a.picks.length - b.picks.length || a.at - b.at || a.begun - b.begun || a.ms - b.ms; }

  // One player in both, and nobody leaves the table.
  function gather(set, other) {
    set.who = other.who;
    other.links.forEach(function (payload) { if (set.links.indexOf(payload) < 0) join(set, payload); });
  }

  // A chat opens each link in a tab of its own, and the old tabs stay. So what is kept is looked at again before every use, and
  // no tab writes over what another one has done since.
  function open(storage) {
    var name = '', sets = [], seen;

    function look() {
      var text = null, held;
      try { text = storage.getItem(KEY); } catch (e) { /* played without memory */ }
      if (text === seen) return;
      seen = text;
      try { held = JSON.parse(text); } catch (e) { /* nothing readable */ }
      held = held || {};
      name = typeof held.name === 'string' && link.typedName(held.name) || name;
      sets = Array.isArray(held.sets) ? held.sets.filter(sound) : [];
    }
    function write() {
      var text = JSON.stringify({ name: name, sets: sets });
      try { storage.setItem(KEY, text); seen = text; } catch (e) { /* played without memory */ }
    }
    function find(questions) {
      look();
      return sets.filter(function (set) { return set.q.join() === questions.join(); })[0];
    }
    return {
      name: function () { look(); return name; },
      setName: function (text) { look(); name = text; write(); },
      // The set as it was left, or a new one; `taken` are the players of the link that brought it.
      set: function (questions, taken) {
        var who = Math.floor(Math.random() * 65536);
        function isTaken(row) { return row.who === who; }
        while (taken && taken.some(isTaken)) who = (who + 1) % 65536;
        return find(questions) || { q: questions, who: who, begun: false, at: 0, picks: [], ms: 0, links: [] };
      },
      save: function (set) {
        var old = find(set.q);
        if (old && old !== set) {
          if (further(old, set) > 0) return;
          gather(set, old);
        }
        sets = sets.filter(function (s) { return s !== old; }).concat(set).slice(-KEPT);
        write();
      },
      // Takes over what another tab has done with this set; false when there is nothing new.
      catchUp: function (set) {
        var old = find(set.q), known = set.links.length, far;
        if (!old || old === set) return false;
        far = further(old, set) > 0;
        if (far) set.begun = old.begun, set.at = old.at, set.picks = old.picks.slice(), set.ms = old.ms;
        gather(set, old);
        return far || set.links.length > known;
      }
    };
  }

  var api = {
    KEY: KEY, places: places, points: points, table: table, verdict: verdict, merge: merge, linkRows: linkRows, dayIndex: dayIndex,
    dateText: dateText, secondsText: secondsText, score: score, moonText: moonText, verdictOn: verdictOn, syllables: syllables,
    timed: timed, message: message,
    others: others, join: join, mine: mine, open: open
  };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.QuizGame = api;
})(this);
