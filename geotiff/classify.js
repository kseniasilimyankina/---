// Классификация GeoTIFF по тегам. Без зависимостей от браузера.
// Вход: {samples, bits[], sampleFormat[], photometric, extraSamples[]}
// Альфа-каналом считается только ExtraSamples = 2 (unassociated alpha), как и в raster.js.
export function classify({samples, bits = [], sampleFormat = [], photometric, extraSamples = []}) {
  const alpha = extraSamples.includes(2);
  const spectral = samples - (alpha ? 1 : 0);
  const depth = bits[0] ?? 8;
  const isFloat = sampleFormat[0] === 3;

  if (isFloat && spectral === 1) return {kind: 'dem', level: 2, spectral, mode: 'Высоты, серый слой'};
  if (photometric === 2 && spectral >= 3) {
    return depth > 8
      ? {kind: 'rgb16', level: 4, spectral, mode: 'RGB'}
      : {kind: 'rgb8', level: 1, spectral, mode: 'RGB'};
  }
  if (spectral === 1) return {kind: depth > 8 ? 'gray16' : 'gray8', level: 3, spectral, mode: 'Первый канал'};
  return {kind: 'multispectral', level: 5, spectral, mode: 'Первый канал'};
}
