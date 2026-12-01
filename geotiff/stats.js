// Чистые функции без браузера и Cesium: статистика замеров, CSV, рамка для перелёта камеры.
// Их можно проверить в Node: node tests/stats.test.mjs

// Медиана, минимум, максимум по числам. NaN и null пропускаются.
export function summarize(values) {
  const list = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!list.length) return {n: 0, median: NaN, min: NaN, max: NaN};
  const mid = list.length >> 1;
  const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  return {n: list.length, median, min: list[0], max: list[list.length - 1]};
}

// Число для CSV в русской локали: десятичная запятая, как в measurements.csv.
export function ruNumber(value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits).replace('.', ',') : '';
}

// CSV с разделителем «;», BOM и переводом строки \r\n: так файл открывается в русском Excel.
export function toCsv(header, rows) {
  const cell = value => {
    const text = String(value ?? '');
    return /[;"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return '\ufeff' + [header, ...rows].map(row => row.map(cell).join(';')).join('\r\n') + '\r\n';
}

// Рамка вокруг растра, в которую вписывается камера при перелёте.
// Нужна для узких растров: полоска 331 × 1,6 м (Magadan) вписалась бы по высоте,
// и камера оказалась бы в сантиметрах над землёй. Поля считаются от большей стороны в метрах.
export function paddedBounds([west, south, east, north], factor = 0.25) {
  const cos = Math.max(Math.cos(((south + north) / 2) * Math.PI / 180), 0.01);
  const span = Math.max((east - west) * cos, north - south);
  const padLat = span * factor;
  const padLon = padLat / cos;
  return [
    Math.max(west - padLon, -180),
    Math.max(south - padLat, -89.9),
    Math.min(east + padLon, 180),
    Math.min(north + padLat, 89.9)
  ];
}
