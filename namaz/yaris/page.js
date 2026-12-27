/* What stands on the page and what a tap does. The rules and the sentences are in game.js, the link in link.js, the questions
   in the parts that tool/yarisma_web.py writes. What a stranger wrote only ever becomes a text node.
   Tried in real browsers by test/web/browsers.js. */
(function () {
  'use strict';

  var link = window.QuizLink, game = window.QuizGame, data = window.QUIZ_DATA;
  if (!link || !game || !data) return; // a file did not come: the page says by itself after a while that one should reload it

  // pt and ct: App Store Connect counts what came from this page, without knowing who it was.
  var APP = 'namazvakti://yaris', APP_STORE = 'https://apps.apple.com/tr/app/id6796658533?pt=129150588&ct=yaris&mt=8';
  var IN_APP = 'Aynı yarışma Namaz\u00a0Vakti uygulamasında da var.';
  var apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  var main = document.getElementById('game'), live = document.getElementById('live');
  var address = document.querySelector('link[rel=canonical]').href;

  var memory;
  try { memory = window.localStorage; } catch (e) { /* forbidden: played without memory */ }
  var store = game.open(memory);

  var set, day, sender, invitation, inApp; // what is played; the day whose seven it is, if any; who sent it, and how
  var bank = {}, asked = {}, lost = false, running = []; // questions by number, null when there is none; parts on their way or here
  var waiting = false, since = 0, drawn = '', routed, refill, settling, patience; // drawn: the day on which this view was

  // --- drawing ---------------------------------------------------------------------------------------------------------------

  // A string in `inside` always stays plain text.
  function el(tag, look, inside, more) {
    var node = document.createElement(tag), key;
    if (look) node.className = look;
    add(node, inside);
    for (key in more) node.setAttribute(key, more[key]);
    return node;
  }

  function add(node, inside) {
    if (Array.isArray(inside)) inside.forEach(function (part) { add(node, part); });
    else if (inside || inside === 0) node.appendChild(typeof inside === 'object' ? inside : document.createTextNode(inside));
  }

  function button(look, inside, tap) {
    var node = el('button', look, inside, { type: 'button' });
    node.onclick = tap;
    return node;
  }

  function svg(look, box, shapes) {
    function shape(tag, more) {
      var node = document.createElementNS('http://www.w3.org/2000/svg', tag), key;
      for (key in more) node.setAttribute(key, more[key]);
      return node;
    }
    var node = shape('svg', { 'class': look, viewBox: box, 'aria-hidden': 'true' });
    shapes.forEach(function (s) { node.appendChild(shape(s[0], s[1])); });
    return node;
  }

  function check() {
    return svg('', '0 0 24 24', [['path',
      { d: 'M4 12.5l5.5 5.5L20 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]);
  }

  // The moon, lit as far as `part` of the questions was answered right.
  function moon(part) {
    var edge = 46 * Math.abs(1 - 2 * part), full = part > 0.5 ? 1 : 0;
    return svg('moon', '-50 -50 100 100', [
      ['circle', { r: 46, fill: 'currentColor', opacity: 0.18 }],
      ['path', { fill: 'currentColor', transform: 'rotate(-20)', d: 'M0-46A46 46 0 0 1 0 46A' + edge + ' 46 0 0 ' + full + ' 0-46Z' }]
    ]);
  }

  function name(row) { return el('bdi', '', row.name); }

  function hero(part, title, text, more) {
    return el('section', 'hero', [part !== null && moon(part), el('h2', '', title, { tabindex: -1 }), text && el('p', '', text), more]);
  }

  function marks(row) {
    return el('div', 'marks', row.right.map(function (ok) { return el('i', ok ? 'yes' : ''); }), { 'aria-hidden': 'true' });
  }

  function draw(view, parts) {
    waiting = false;
    refill = null;
    clearTimeout(patience);
    document.body.className = view;
    main.textContent = '';
    add(main, parts);
    fit(main);
    settle();
    if (drawn) {
      window.scrollTo(0, 0);
      focus(main.querySelector('h2'));
    }
    drawn = new Date().toDateString();
  }

  // The second tap of a double tap falls on whatever has just come under the finger: an answer, where "Başla" was, and an answer
  // is final. So nothing on the page takes a tap before it has stood there for half a second. The keyboard needs no such rest.
  function settle() {
    main.className = 'new';
    clearTimeout(settling);
    settling = setTimeout(function () { main.className = ''; }, 500);
  }

  function focus(node) { node.focus({ preventScroll: true }); }

  // Large text on a narrow phone: a word that is wider than its line is divided like a Turkish word. Long ones first, and the short
  // ones beside them only when that is not enough.
  function fit(root) {
    function tooWide(node) { return node.clientWidth && node.scrollWidth > node.clientWidth; }
    function divide(node, least) {
      [].forEach.call(node.childNodes, function (part) {
        if (part.nodeType === 3) part.nodeValue = game.syllables(part.nodeValue, least); else divide(part, least);
      });
    }
    [].forEach.call(root.querySelectorAll('h2, h3, p, th, span:not(.unseen), button'), function (node) {
      node.style.overflowWrap = 'normal';
      if (tooWide(node)) divide(node, 10);
      if (tooWide(node)) divide(node);
      node.style.overflowWrap = '';
    });
  }

  // --- files -----------------------------------------------------------------------------------------------------------------

  // done(content); null when there is no such file, undefined when it did not come after three tries.
  function get(path, done, tried) {
    var request = new XMLHttpRequest();
    tried = tried || 0;
    running.push(request);
    request.anew = function () { get(path, done); };
    request.open('GET', path);
    request.timeout = 15000;
    request.onloadend = function () {
      var content;
      running.splice(running.indexOf(request), 1);
      if (request.status === 404) content = null;
      if (request.status === 200) try { content = JSON.parse(request.responseText); } catch (e) { /* cut off */ }
      if (content !== undefined || tried === 2) return done(content);
      setTimeout(function () { get(path, done, tried + 1); }, 1000 + 2000 * tried);
    };
    request.send();
  }

  // On a dead line a request ends only after a long while: lets go of what hangs and asks for it once more.
  function anew() {
    running.splice(0).forEach(function (request) {
      request.onloadend = null;
      request.abort();
      request.anew();
    });
  }

  function load() {
    lost = false;
    set.q.forEach(function (n) {
      var part = n - n % data.block;
      if (asked[part]) return;
      asked[part] = true;
      get('questions/' + part + '.json', function (found) {
        if (found === undefined) asked[part] = false, lost = true;
        else for (var i = part; i < part + data.block; i++) bank[i] = found && found[i] || null;
        if (set && (waiting || unknown())) show();
        if (refill) refill();
      });
    });
  }

  // The link was made with a later question file than this one.
  function unknown() { return set.at < set.q.length && set.q.some(function (n) { return bank[n] === null; }); }

  // --- the way in ------------------------------------------------------------------------------------------------------------

  function route() {
    var payload = location.hash.slice(1), read;
    if (routed === location.href) return;
    routed = location.href;
    leave();
    set = day = null;
    read = payload && link.read(payload);
    invitation = !!read && link.invited(location.search);
    inApp = APP + (invitation ? '?oda' : '');
    // Only a link that could be read goes on to the store's banner: "#x,app-id=1" would make it the banner of another app.
    if (read && typeof read === 'object') inApp += '#' + link.encode(read.questions, read.rows);
    document.querySelector('meta[name=apple-itunes-app]').content = 'app-id=6796658533, app-argument=' + inApp;
    if (!payload) daily();
    else if (typeof read === 'string') notice(read);
    else {
      open(read.questions, read.rows);
      if (set && set.q.length === 7) recognise(new Date());
    }
  }

  // done(a part of the list of the days, where `date` stands in it); without the part when it did not come.
  function around(date, done) {
    var i = game.dayIndex(date, data.first, data.days), at = i % data.dayBlock, here = routed;
    get('days/' + (i - at) + '.json', function (days) { if (routed === here) done(days, at); });
  }

  // Also a link can hold the seven of a day: mostly of today or the day before, so that part of the list and the one before are
  // looked through. The end and the message speak of the day.
  function recognise(date, before) {
    around(date, function (days, at) {
      function away(step) { return new Date(date.getFullYear(), date.getMonth(), date.getDate() + step); }
      var found = days && set ? days.map(String).indexOf(String(set.q)) : -1;
      if (found >= 0) {
        day = away(found - at);
        if (set.at === set.q.length) renew();
      } else if (days && !before) recognise(away(-at - 1), true);
    });
  }

  function isToday() { return !!day && day.toDateString() === new Date().toDateString(); }

  function daily() {
    var now = new Date();
    lost = false;
    wait(daily);
    around(now, function (days, at) {
      if (!days || !days[at]) return lost = true, wait(daily);
      day = now;
      open(days[at], []);
    });
  }

  function open(questions, rows) {
    set = store.set(questions, rows);
    sender = rows.length && rows[0].who !== set.who ? game.merge([], rows)[0] : null;
    if (game.join(set, link.encode(questions, rows))) store.save(set);
    load();
    show();
  }

  function show() {
    if (set.at === set.q.length) result();
    else if (unknown()) notice('newer');
    else if (!set.begun) start();
    else if (bank[set.q[set.at]]) question();
    else wait(load);
  }

  // Nobody can tell a dead line from a slow one. So after a while (`long`) the page offers to begin anew, and goes on waiting.
  function wait(again, long) {
    clearTimeout(patience); // the first view is not drawn, and every part that comes leads here again
    if (drawn || lost || long) draw('start', hero(null, lost ? 'Sorular gelmedi.' : 'Sorular geliyor…',
      lost ? 'İnternet bağlantını kontrol et, sonra yeniden dene.' : long && 'Biraz uzun sürüyor, bağlantın zayıf olabilir.',
      (lost || long) && button('', 'Yeniden dene', function () {
        lost = false;
        wait(again);
        anew();
        if (!long) again();
      })));
    else main.querySelector('.late').textContent = ''; // the page begins with the same words, and from here on this script says the rest
    waiting = true;
    if (!lost && !long) patience = setTimeout(function () { if (waiting) wait(again, true); }, 12000);
  }

  function notice(what) {
    var newer = what === 'newer';
    set = day = null;
    draw('start', [
      hero(null, newer ? 'Bu yarışma daha yeni bir sürümle hazırlanmış.' : 'Bağlantı eksik gelmiş.',
        newer ? 'Sayfayı yenileyince açılabilir.' : 'Yeniden göndermesini iste.',
        [newer && button('', 'Sayfayı yenile', function () { location.reload(); }), toDaily(newer ? 'plain' : '')])
    ]);
  }

  function toDaily(look) {
    return button(look, 'Bugünün 7 sorusu', function () {
      if (location.search || location.hash) history.pushState(null, '', location.pathname);
      routed = ''; // after midnight the address is the same and the seven are others
      route();
    });
  }

  // --- before the first question ---------------------------------------------------------------------------------------------

  function start() {
    var count = set.q.length, same = 'Aynı ' + (count === 10 ? 'on' : count) + ' soru', rows = game.others(set);
    var title, text, go = button('', invitation ? 'Burada oyna' : 'Başla', begin);
    if (invitation) {
      title = 'Arkadaşın seni yarışa çağırıyor.';
      text = apple ? 'Burada oynayıp sonucunu gönderebilirsin.' :
        'Karşılıklı yarışma şimdilik yalnız iPhone uygulamasında. ' + same + 'yu burada cevaplayıp sonucunu gönderebilirsin.';
      if (apple) go = [go, el('p', '', 'Aynı anda yarışmak için Namaz\u00a0Vakti uygulaması gerekir.'), toStore()];
    } else if (sender) {
      title = [name(sender), ' ' + game.score(game.points(sender), count, '') + '. Sıra\u00a0sende.'];
      text = same + ', aynı sırayla.';
    } else {
      title = isToday() ? 'Bugünün ' + count + ' sorusu' : count + ' soru seni bekliyor.';
      text = isToday() ? game.dateText(day) + '. Bugün herkese aynı sorular.' : 'Bitince sonucunu gönderebilirsin.';
    }
    // Whoever has the app gets there by the link itself and mostly does not come by here. Without the app this address ends in an
    // alert of Safari, so the way stands last and says what it needs.
    var way = apple && el('section', 'card', [
      invitation ? el('p', '', 'Uygulamayı indirince ya da güncelleyince bağlantıya yeniden dokun, yarış orada açılır.') :
        [el('p', '', IN_APP), toStore()],
      el('a', 'button plain', 'Uygulama yüklüyse orada aç', { href: inApp })
    ]);
    draw('start', [hero(sender ? game.points(sender) / count : 0.12, title, text, go), rows.length > 1 && table(rows), way]);
  }

  function toStore() { return el('a', 'button plain', "App Store'dan indir", { href: APP_STORE }); }

  function begin() {
    set.begun = true;
    store.save(set);
    show();
  }

  // --- a question ------------------------------------------------------------------------------------------------------------

  // Time runs only while an open question is on the screen.
  function clock(run) {
    var now = Date.now();
    if (since) set.ms += Math.max(0, now - since);
    since = run && document.visibilityState !== 'hidden' ? now : 0;
  }

  function leave() {
    if (!since) return;
    clock(false);
    store.save(set);
  }

  function question() {
    var at = set.at, count = set.q.length, item = bank[set.q[at]], order = game.places(item.a, link.answerOrder(set.q, at));
    var statement = item.a.length === 2;
    var buttons = order.map(function (position, place) {
      return button('', [el('i', '', !statement && 'ABCD'[place]), el('span', '', el('span', '', item.a[position]))],
        function () { answer(position); });
    });
    var list = el('div', 'answers', buttons), onward = el('div', 'onward');

    function answer(pick) {
      clock(false);
      set.picks.push(pick);
      store.save(set);
      focus(reveal(pick));
      settle();
      bring(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    // On a small phone the line worth knowing lies behind "Devam". Measured against the button and not left to scrollIntoView():
    // Safari takes the strip below its own bar for visible.
    function bring(smoothly) {
      var note = list.nextSibling.getBoundingClientRect(), gap = note.bottom + 8 - onward.firstChild.getBoundingClientRect().top;
      gap = Math.min(gap, note.top - 16); // a very long one begins at the top
      if (gap <= 0) return;
      if (smoothly && 'scrollBehavior' in document.documentElement.style) window.scrollBy({ top: gap, behavior: 'smooth' });
      else window.scrollBy(0, gap);
    }

    function reveal(pick) {
      buttons.forEach(function (node, place) {
        var position = order[place];
        node.disabled = true;
        if (position && position !== pick) return;
        node.className = position ? 'mine' : 'right';
        add(node.lastChild, [el('small', '', position ? 'Senin cevabın' : statement ? 'Cevap bu' : 'Doğru cevap'),
          !pick && el('span', 'unseen', ', senin cevabın')]);
        if (!position) node.replaceChild(el('i', '', check()), node.firstChild);
      });
      main.querySelector('.now').className = pick ? 'no' : 'yes';
      var note = el('section', 'note', [
        el('p', '', el('strong', '', game.verdictOn(item, pick))), el('p', '', item.why), el('p', '', el('small', '', 'Kaynak: ' + item.src))
      ], { tabindex: -1 });
      list.parentNode.insertBefore(note, list.nextSibling);
      add(onward, button('', at + 1 === count ? 'Sonucu gör' : 'Devam', function () {
        set.at++;
        store.save(set);
        show();
      }));
      fit(list);
      fit(note);
      return note;
    }

    draw('question', [
      el('p', 'where', [
        el('b', '', at + 1 + ' / ' + count, { 'aria-hidden': 'true' }), el('span', '', data.topics[item.topic])
      ]),
      el('ol', 'steps', set.q.map(function (_, i) {
        return el('li', i > at ? '' : i === at ? 'now' : set.picks[i] ? 'no' : 'yes');
      }), { 'aria-hidden': 'true' }),
      el('h2', 'asked', [el('span', 'unseen', count + ' sorudan ' + (at + 1) + '.: '), item.q], { tabindex: -1 }), list, onward
    ]);
    if (set.picks.length > at) reveal(set.picks[at]), bring(); else clock(true);
  }

  // --- the result ------------------------------------------------------------------------------------------------------------

  // `me` is the own number; without it nobody's marks are shown, because this visitor has not answered yet.
  function table(rows, me) {
    var best = game.table(rows), timed = game.timed(best);
    return el('section', 'card', [
      el('table', '', [el('caption', '', 'Tablo'), el('tbody', '', best.map(function (t) {
        return el('tr', t.row.who === me ? 'me' : '', [
          el('td', '', t.place + '.'),
          el('th', '', [name(t.row), me !== undefined && marks(t.row), timed && el('small', '', game.secondsText(t.row.seconds))], { scope: 'row' }),
          el('td', '', [t.points, el('span', 'unseen', ' puan')])
        ]);
      }))]),
      timed && el('p', '', 'Puanlar eşitse daha çabuk cevaplayan önde.')
    ]);
  }

  function result() {
    var count = set.q.length, me = game.mine(set, 'Sen'), others = game.others(set), rows = [me].concat(others);
    var right = game.points(me), lead = game.verdict(rows, me.who), text = lead.text + '.';
    if (lead.name) text = [el('bdi', '', lead.name), ' ' + text];
    if (!others.length) text = day ? 'Aynı soruları bir arkadaşına da sor.' : 'Arkadaşın kaç bilir? Aynı soruları ona gönder.';
    draw('result', [
      hero(right / count, [right > 0 && el('span', 'over', game.moonText(right, count)), game.score(right, count, 'n') + '.'], text,
        [marks(me), sending(others.length > 0)]),
      others.length > 0 && table(rows, me.who), answers(),
      el('section', 'card', isToday() ? el('p', '', 'Yarın 7 yeni soru var.') : [el('p', '', 'Her gün 7 yeni soru var.'), toDaily('plain')]),
      apple && el('section', 'card', [el('p', '', IN_APP), toStore()])
    ]);
  }

  // The button that sends the result. The name is asked for the first time only.
  function sending(reply) {
    var box = el('div', ''), withSheet = !!navigator.share, send = reply || day ? 'Sonucu gönder' : 'Arkadaşına gönder';

    function message() {
      var me = game.mine(set, store.name());
      return game.message(me.right, reply, address + '#' + link.encode(set.q, game.linkRows(me, game.others(set))), day);
    }

    function share() {
      navigator.share({ text: message() }).catch(function (problem) {
        if (problem.name === 'AbortError') return; // closed again without sending
        withSheet = false;
        offer(true);
      });
    }

    function copy() {
      var text = message(), node = this;
      function done() { node.textContent = live.textContent = 'Kopyalandı'; }
      function byHand() {
        var field = el('textarea', 'unseen');
        field.value = text;
        add(document.body, field);
        field.select();
        if (document.execCommand('copy')) done();
        document.body.removeChild(field);
        node.focus();
      }
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, byHand); else byHand();
    }

    function fill(parts, first) {
      box.textContent = '';
      add(box, parts);
      fit(box);
      if (first) first.focus();
    }

    function offer(moved) {
      var first = withSheet ? button('', send, share) :
        el('a', 'button', "WhatsApp'tan gönder", { href: 'https://wa.me/?text=' + encodeURIComponent(message()), target: '_blank', rel: 'noopener' });
      var other = button('word', 'Değiştir', ask);
      other.setAttribute('aria-label', 'Adını değiştir');
      fill([first, button('plain', 'Kopyala', copy), el('p', '', ['Adın: ', el('bdi', '', store.name()), '\u00a0· ', other])], moved && first);
    }

    function ask() {
      var input = el('input', '', [], { id: 'name', autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'send', maxlength: 20 });
      var hint = el('p', '', 'Adın yalnız gönderdiğin bağlantıda görünür.', { id: 'hint' });
      input.setAttribute('aria-describedby', 'hint');
      input.value = store.name();
      var form = el('form', '', [el('label', '', 'Adın', { 'for': 'name' }), input, hint, el('button', '', withSheet ? 'Gönder' : 'Tamam')]);
      form.onsubmit = function () {
        var typed = link.typedName(input.value);
        if (typed) {
          store.setName(typed);
          offer(true);
          if (withSheet) share();
        } else {
          hint.textContent = live.textContent = 'Önce adını yaz.';
          input.focus();
        }
        return false;
      };
      fill(form, input);
    }

    if (store.name()) offer(); else fill(button('', send, ask));
    return box;
  }

  // All questions of the set with their answers, to read again.
  function answers() {
    var list = el('ol', 'again'), box = el('details', 'card', [el('summary', '', 'Cevaplara bak'), list]);
    function fill() {
      if (!box.open) return;
      list.textContent = '';
      add(list, set.q.map(function (n, i) {
        var item = bank[n], pick = set.picks[i], number = i + 1 + '. ';
        return el('li', '', [marks({ right: [!pick] }), el('div', '', !item ? el('p', '', number +
          (item === null ? 'Bu soru artık yok.' : lost ? 'Bu soru gelmedi.' : 'Soru geliyor…')) : [
          el('h3', '', number + item.q), el('p', '', el('b', '', item.a[0])), pick > 0 && el('p', '', 'Senin cevabın: ' + item.a[pick]),
          el('p', '', item.why), el('p', '', el('small', '', 'Kaynak: ' + item.src))
        ])]);
      }));
      fit(list);
    }
    box.ontoggle = function () {
      if (box.open && lost) load();
      refill = fill;
      fill();
    };
    return box;
  }

  // Back on the screen. Another tab may have gone on with this set: then that is what stands here as well.
  function resume() {
    catchUp();
    if (document.body.className === 'question' && set.picks.length === set.at) clock(true);
  }

  function catchUp() { if (set && store.catchUp(set)) renew(); }

  // Shows what is new, except to somebody who is just typing a name: that would be gone. It goes into the message all the same.
  function renew() { if (!main.querySelector('input')) show(); }

  // --- the browser -----------------------------------------------------------------------------------------------------------

  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  window.addEventListener('storage', catchUp);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', resume);
  window.addEventListener('online', function () {
    var retry = waiting && main.querySelector('button');
    if (retry) retry.click(); else if (lost && set) load();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') return leave();
    resume();
    // The page was left open over night.
    if (day && drawn !== new Date().toDateString() && (!set.begun || set.at === set.q.length)) routed = '', route();
  });
  route();
})();
