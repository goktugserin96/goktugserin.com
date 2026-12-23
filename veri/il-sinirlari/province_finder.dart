/// Finds the province of Türkiye for a position, on the phone alone.
///
/// Plain Dart without any package. The borders are in province_borders.dart,
/// made from OpenStreetMap: the app has to name its source, see README.md.
library;

import 'dart:math' as math;
import 'dart:typed_data';

import 'province_borders.dart';

/// The plate number (1 to 81) of the province at a position in degrees, or
/// null outside of Türkiye.
///
/// On the water, a bridge or a small island the nearest province counts, up to
/// 15 km from the coast, unless a neighbour's land is nearer. A few steps
/// behind the land border still count as Türkiye, because no phone knows its
/// position to the metre.
int? provinceAt(double latitude, double longitude) =>
    _map.provinceAt(latitude, longitude);

/// Read when the first position is asked for, then kept.
final _map = ProvinceMap(provinceBorders);

/// The borders of all provinces, the coast and the land of the neighbours.
class ProvinceMap {
  ProvinceMap(String text) : _lines = _read(text);

  final List<_Line> _lines;

  /// What a line can have on a side besides a province.
  static const sea = 0, abroad = 82;

  /// Metres behind the land border that still count as Türkiye.
  static const doubt = 150.0;

  /// Metres from the coast up to which the water belongs to a province.
  static const offshore = 15000.0;

  /// Steps of the map in one degree: 37 metres to the north, about 29 to the
  /// east.
  static const perDegree = 3000;

  int? provinceAt(double latitude, double longitude) {
    // Too far away for any answer; also true for NaN.
    final near = (latitude - 39).abs() < 4 && (longitude - 35.3).abs() < 10;
    if (!near) return null;
    final x = longitude * perDegree, y = latitude * perDegree;
    final region = regionAt(x, y);
    if (region != sea && region != abroad) return region;

    // Look for the nearest coast or land border. Metres of one step on the map:
    final high = 111050 / perDegree;
    final wide = 111400 / perDegree * math.cos(latitude * math.pi / 180);
    var province = 0, home = double.infinity, foreign = double.infinity;
    for (final line in _lines) {
      if (line.edgeOf == 0) continue;
      final best = line.edgeOf == abroad ? foreign : home;
      if (line.metresToBox(x, y, wide, high) >= best) continue;
      final metres = line.metresTo(x, y, wide, high);
      if (metres >= best) continue;
      if (line.edgeOf == abroad) {
        foreign = metres;
      } else {
        home = metres;
        province = line.edgeOf;
      }
    }
    if (home <= doubt) return province;
    if (region != sea || home > offshore || foreign < home) return null;
    return province;
  }

  /// What lies at a place of the map: a plate number, [sea] or [abroad].
  ///
  /// Every line has two sides. The numbers of all sides that one passes on the
  /// way from here to the far east, put together with XOR, leave the number of
  /// the place where one started.
  int regionAt(double x, double y) {
    var region = sea;
    for (final line in _lines) {
      if (line.liesEastOf(x, y)) region ^= line.sides;
    }
    return region;
  }
}

/// A line that has the same neighbours all along.
class _Line {
  _Line(int a, int b, this.points)
    : sides = a ^ b,
      edgeOf = a == ProvinceMap.sea ? b : (b == ProvinceMap.abroad ? a : 0) {
    for (var i = 0; i < points.length; i += 2) {
      _west = math.min(_west, points[i]);
      _east = math.max(_east, points[i]);
      _south = math.min(_south, points[i + 1]);
      _north = math.max(_north, points[i + 1]);
    }
  }

  /// The numbers of both sides, XOR.
  final int sides;

  /// Whose land ends here, at the water or at the land border; 0 for a line
  /// between two provinces.
  final int edgeOf;

  /// x, y, x, y ...
  final Int32List points;
  int _west = 1 << 30, _south = 1 << 30, _east = 0, _north = 0;

  /// Whether the way from x, y straight to the east crosses this line an odd
  /// number of times.
  bool liesEastOf(double x, double y) {
    if (x >= _east || y < _south || y >= _north) return false;
    final p = points, n = p.length;
    if (x < _west) return (p[1] > y) != (p[n - 1] > y);
    var odd = false;
    for (var i = 2; i < n; i += 2) {
      final y1 = p[i - 1], y2 = p[i + 1];
      if ((y1 > y) != (y2 > y) &&
          x < p[i - 2] + (y - y1) / (y2 - y1) * (p[i] - p[i - 2])) {
        odd = !odd;
      }
    }
    return odd;
  }

  /// Metres to the box around this line; no point of the line is nearer.
  double metresToBox(double x, double y, double wide, double high) => _length(
    math.max(0, math.max(_west - x, x - _east)) * wide,
    math.max(0, math.max(_south - y, y - _north)) * high,
  );

  /// Metres to the nearest point of this line.
  double metresTo(double x, double y, double wide, double high) {
    final p = points;
    var best = double.infinity;
    var x1 = (p[0] - x) * wide, y1 = (p[1] - y) * high;
    for (var i = 2; i < p.length; i += 2) {
      final x2 = (p[i] - x) * wide, y2 = (p[i + 1] - y) * high;
      final dx = x2 - x1, dy = y2 - y1;
      final t = -(x1 * dx + y1 * dy) / (dx * dx + dy * dy);
      final part = t < 0 ? 0 : (t > 1 ? 1 : t);
      best = math.min(best, _length(x1 + part * dx, y1 + part * dy));
      x1 = x2;
      y1 = y2;
    }
    return best;
  }

  static double _length(double x, double y) => math.sqrt(x * x + y * y);
}

/// Unpacks the text of province_borders.dart.
///
/// A letter stands for a number from 0 to 86. Numbers up to 74 take one letter,
/// larger ones two. A line is: its two sides, how many steps it has, its first
/// point, then the steps to the east and north from point to point, with the
/// sign in the last bit.
List<_Line> _read(String text) {
  var at = 0;
  int number() {
    final n = text.codeUnitAt(at++) - 40;
    return n < 75 ? n : 75 + (n - 75) * 87 + text.codeUnitAt(at++) - 40;
  }

  int step() {
    final n = number();
    return n.isEven ? n >> 1 : -(n >> 1) - 1;
  }

  final lines = <_Line>[];
  while (at < text.length) {
    final a = number(), b = number();
    final points = Int32List(2 * number() + 2);
    var x = points[0] = number() * 1000 + number();
    var y = points[1] = number() * 1000 + number();
    for (var i = 2; i < points.length; i += 2) {
      points[i] = x += step();
      points[i + 1] = y += step();
    }
    lines.add(_Line(a, b, points));
  }
  return lines;
}
