/* The quiz link, as in docs/yarisma.md. tool/yarisma_link.py is the reference; both pass test/fixtures/yarisma_link.json. */
(function (root) {
  'use strict';

  var VERSION = 1, MAX_QUESTIONS = 20, MAX_ROWS = 8, MAX_NAME = 60, MAX_SECONDS = 3600, MAX_TYPED = 20;
  var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function crc16(bytes) {
    var c = 0xFFFF, i, k;
    for (i = 0; i < bytes.length; i++) {
      c ^= bytes[i] << 8;
      for (k = 0; k < 8; k++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xFFFF;
    }
    return c;
  }

  function crc32(bytes) {
    var c = -1, i, k;
    for (i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xEDB88320 : 0);
    }
    return ~c >>> 0;
  }

  function pair(n) { return [n >> 8 & 255, n & 255]; }

  function utf8(text) {
    return encodeURIComponent(text).replace(/%(..)/g, function (_, hex) { return String.fromCharCode(parseInt(hex, 16)); })
      .split('').map(function (c) { return c.charCodeAt(0); });
  }

  // Throws when the bytes are not UTF-8.
  function text(bytes) {
    return decodeURIComponent(bytes.map(function (b) { return (b < 16 ? '%0' : '%') + b.toString(16); }).join(''));
  }

  function encode(questions, rows) {
    var out = [VERSION, questions.length], written = '', i;
    questions.forEach(function (n) { out = out.concat(pair(n)); });
    rows.slice(0, MAX_ROWS).forEach(function (row) {
      var name = utf8(row.name), marks = [];
      row.right.forEach(function (ok, k) { marks[k >> 3] |= ok ? 1 << (k & 7) : 0; });
      out = out.concat(pair(row.who), name.length, name, marks, pair(Math.min(row.seconds, MAX_SECONDS)));
    });
    out = out.concat(pair(crc16(out)));
    for (i = 0; i < out.length; i += 3) {
      var three = out[i] << 16 | out[i + 1] << 8 | out[i + 2];
      written += LETTERS[three >> 18] + LETTERS[three >> 12 & 63] + LETTERS[three >> 6 & 63] + LETTERS[three & 63];
    }
    return written.slice(0, Math.ceil(out.length * 4 / 3));
  }

  // The set in a payload ({questions, rows}), or why there is none: 'broken' or 'newer'.
  function decode(payload) {
    if (typeof payload !== 'string' || !/^[\w-]{1,1000}$/.test(payload) || payload.length % 4 === 1) return 'broken';
    var bytes = [], bits = 0, held = 0, i, k;
    for (i = 0; i < payload.length; i++) {
      held = (held << 6 | LETTERS.indexOf(payload[i])) & 0xFFFF;
      bits += 6;
      if (bits >= 8) bytes.push(held >> (bits -= 8) & 255);
    }
    var end = bytes.length - 2;
    function two(at) { return bytes[at] << 8 | bytes[at + 1]; }
    if (end < 4 || crc16(bytes.slice(0, end)) !== two(end)) return 'broken';
    if (bytes[0] !== VERSION) return bytes[0] > VERSION ? 'newer' : 'broken';

    var count = bytes[1], marks = count + 7 >> 3, questions = [], rows = [], seen = {}, players = {};
    if (count < 1 || count > MAX_QUESTIONS || 2 + 2 * count > end) return 'broken';
    for (i = 2; i < 2 + 2 * count; i += 2) {
      if (!two(i) || seen[two(i)]) return 'broken';
      seen[two(i)] = true;
      questions.push(two(i));
    }
    while (i < end) {
      if (rows.length === MAX_ROWS || i + 3 > end) return 'broken';
      var row = { who: two(i), name: '', right: [], seconds: 0 }, size = bytes[i + 2], after = i + 3 + size;
      if (size < 1 || size > MAX_NAME || after + marks + 2 > end || players[row.who]) return 'broken';
      try { row.name = text(bytes.slice(i + 3, after)); } catch (e) { return 'broken'; }
      for (k = 0; k < marks * 8; k++) {
        var ok = bytes[after + (k >> 3)] >> (k & 7) & 1;
        if (k < count) row.right.push(ok === 1); else if (ok) return 'broken';
      }
      row.seconds = two(after + marks);
      if (row.seconds > MAX_SECONDS) return 'broken';
      players[row.who] = true;
      rows.push(row);
      i = after + marks + 2;
    }
    return { questions: questions, rows: rows };
  }

  // decode() for a link that went through a chat app: some leave out a "-" at the end, some take a full stop along.
  function read(payload) {
    var set = decode(payload), bare;
    if (set !== 'broken' || typeof payload !== 'string' || payload.length > 1010) return set;
    bare = payload.replace(/[^\w-]+$/, '');
    set = decode(bare);
    return set === 'broken' ? decode(bare + '-') : set;
  }

  // Whether the sender waits for an opponent: the mark "oda" in front of the "#".
  function invited(search) { return /[?&]oda(=|&|$)/.test(search); }

  // Where the four answers stand: result[place] = position in the file (0 is the right one).
  function answerOrder(questions, index) {
    var bytes = [], order = [0, 1, 2, 3], x, j, k, held;
    questions.forEach(function (n) { bytes = bytes.concat(pair(n)); });
    x = (crc32(bytes) + 0x9E3779B9 * (index + 1)) % 0x100000000 || 1;
    for (j = 3; j > 0; j--) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      k = (x >>> 0) % (j + 1);
      held = order[j];
      order[j] = order[k];
      order[k] = held;
    }
    return order;
  }

  // A stranger's name as it may be shown: no control, direction or invisible characters. '' when nothing is left to see.
  function cleanName(name) {
    var clean = name.replace(/[\0-\x08\x0E-\x1F\x7F-\x9F\xAD\u061C\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]|\uDB40[\uDC00-\uDFFF]/g, '')
      .replace(/[\s\u2800\u3164\u115F\u1160\uFFA0]+/g, ' ')
      .replace(/([\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]{2})[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]+/g, '$1')
      .replace(/^ +| +$/g, '');
    return /[^ \u0300-\u036F\u200C\u200D\uFE00-\uFE0F]/.test(clean) ? clean : '';
  }

  // A name typed on this page: at most 20 characters and 60 bytes.
  function typedName(name) {
    var kept = '';
    (cleanName(name).match(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[^\uD800-\uDFFF]/g) || []).slice(0, MAX_TYPED).some(function (c) {
      if (utf8(kept + c).length > MAX_NAME) return true;
      kept += c;
    });
    return kept.replace(/[\s\u200C\u200D]+$/, '');
  }

  var api = { encode: encode, decode: decode, read: read, invited: invited, answerOrder: answerOrder, cleanName: cleanName, typedName: typedName };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.QuizLink = api;
})(this);
