/// Format Rupiah: 250000 -> "Rp 250.000".
String rupiah(int value) {
  final s = value.abs().toString();
  final buf = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) buf.write('.');
    buf.write(s[i]);
  }
  return '${value < 0 ? '-' : ''}Rp $buf';
}

/// 499 -> "499 m", 1200 -> "1.2 km".
String distance(num meters) =>
    meters < 1000 ? '${meters.round()} m' : '${(meters / 1000).toStringAsFixed(1)} km';

/// 2026-12-20 -> "20/12/2026".
String dateLabel(DateTime d) =>
    '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';


/// 6220000 -> "5,9 MB", 340000 -> "332 KB". Memakai koma desimal.
String sizeLabel(int bytes) {
  if (bytes < 1024 * 1024) return '${(bytes / 1024).round()} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1).replaceAll('.', ',')} MB';
}

/// "Kabupaten Manggarai Barat" -> "Kab. Manggarai Barat".
String shortRegionName(String name) => name.startsWith('Kabupaten ')
    ? 'Kab. ${name.substring('Kabupaten '.length)}'
    : name;
