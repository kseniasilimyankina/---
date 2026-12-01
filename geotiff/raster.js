import {classify} from './classify.js';

// 16-бит целые: растяжка по 2–98 перцентилям, только по видимым пикселям
// (альфа > 0 и не NoData), чтобы заливка не портила контраст.
function stretch16(plane, alphaPlane, noData) {
  const histogram = new Uint32Array(65536);
  let count = 0;
  for (let i = 0; i < plane.length; i++) {
    if (alphaPlane && alphaPlane[i] === 0) continue;
    const value = plane[i];
    if (value === noData) continue;
    histogram[value]++;
    count++;
  }
  if (!count) return [0, 65535];
  const pick = share => {
    let sum = 0;
    for (let v = 0; v < 65536; v++) {
      sum += histogram[v];
      if (sum >= count * share) return v;
    }
    return 65535;
  };
  const low = pick(0.02);
  const high = pick(0.98);
  return [low, high > low ? high : low + 1];
}

export async function readRaster(file) {
  const tiff = await GeoTIFF.fromBlob(file);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const channels = image.getSamplesPerPixel();
  const tags = image.getFileDirectory();
  const keys = image.getGeoKeys() ?? {};
  const epsg = keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey;
  let name = 'EPSG:' + epsg;

  if (epsg >= 32601 && epsg <= 32760 && epsg % 100 >= 1 && epsg % 100 <= 60) {
    proj4.defs(name, '+proj=utm +zone=' + (epsg % 100) + (epsg >= 32701 ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs');
  }
  proj4.defs('EPSG:31276', '+proj=tmerc +lat_0=0 +lon_0=18 +k=0.9999 +x_0=6500000 +y_0=0 +ellps=bessel +towgs84=577.326,90.129,463.919,5.137,1.474,5.297,2.4232 +units=m +no_defs');
  const crsClass = epsg === 4326 ? 'geographic'
    : epsg >= 32601 && epsg <= 32760 ? 'utm'
    : epsg === 32767 ? 'user-defined' : 'projected';
  if (epsg === 32767) {
    // Пользовательская СК: собираем строку proj4 из GeoKeys файла.
    if (keys.ProjCoordTransGeoKey !== 1) throw new Error('Пользовательская проекция пока не поддерживается: нужна поперечная Меркатора');
    const a = keys.GeogSemiMajorAxisGeoKey;
    const rf = keys.GeogInvFlatteningGeoKey;
    if (!Number.isFinite(a) || !Number.isFinite(rf)) throw new Error('В файле нет параметров эллипсоида');
    name = 'USER:' + String(keys.PCSCitationGeoKey ?? 'tmerc').split('|')[0];
    proj4.defs(name, '+proj=tmerc +lat_0=' + (keys.ProjNatOriginLatGeoKey ?? 0) + ' +lon_0=' + (keys.ProjNatOriginLongGeoKey ?? 0) +
      ' +k=' + (keys.ProjScaleAtNatOriginGeoKey ?? 1) + ' +x_0=' + (keys.ProjFalseEastingGeoKey ?? 0) + ' +y_0=' + (keys.ProjFalseNorthingGeoKey ?? 0) +
      ' +a=' + a + ' +rf=' + rf + ' +units=m +no_defs');
  }
  if (!proj4.defs(name)) throw new Error('Система координат пока не поддерживается: ' + (epsg ?? 'код отсутствует'));
  // The legacy Banja Luka tile declares EPSG:31276 with Austrian datum parameters.
  // Use Bosnia's EPSG:8823 only inside the surveyed tile (bounds in source metres).
  let sourceProjection = name;
  if (epsg === 31276) {
    const [west, south, east, north] = image.getBoundingBox();
    if (west >= 6434165 && south >= 4960220 && east <= 6434667 && north <= 4960722) {
      sourceProjection = '+proj=tmerc +lat_0=0 +lon_0=18 +k=0.9999 +x_0=6500000 +y_0=0 +ellps=bessel ' +
        '+towgs84=489.88,183.912,533.711,5.76545,4.69994,-12.58211,1.00646 +units=m +no_defs';
    }
  }
  const projection = proj4(sourceProjection, 'EPSG:4326');
  const matrix = tags.ModelTransformation;
  const origin = matrix ? [matrix[3], matrix[7]] : image.getOrigin();
  const resolution = matrix ? null : image.getResolution();
  const a = matrix ? matrix[0] : resolution[0];
  const b = matrix ? matrix[1] : 0;
  const c = matrix ? matrix[4] : 0;
  const d = matrix ? matrix[5] : resolution[1];
  const det = a * d - b * c;
  if (!Number.isFinite(det) || det === 0) throw new Error('Некорректная геопривязка файла');
  const offset = keys.GTRasterTypeGeoKey === 2 ? -0.5 : 0;
  const corners = [[0,0],[width,0],[0,height],[width,height]].map(([x,y]) => {
    x += offset;
    y += offset;
    return projection.forward([origin[0]+a*x+b*y, origin[1]+c*x+d*y]);
  });
  const xs = corners.map(point => point[0]);
  const ys = corners.map(point => point[1]);
  const bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (!bounds.every(Number.isFinite) || bounds[2]-bounds[0] >= 180) throw new Error('Границы растра пока не поддерживаются');

  const scale = Math.min(1, 768 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const color = channels >= 3 && tags.PhotometricInterpretation === 2;
  const samples = color ? [0,1,2] : [0];
  const alpha = Array.from(tags.ExtraSamples ?? []).indexOf(2);
  if (alpha >= 0) samples.push(channels - tags.ExtraSamples.length + alpha);
  const planes = await tiff.readRasters({width:w, height:h, samples});
  const noData = image.getGDALNoData();
  const info = classify({samples: channels, bits: Array.from(tags.BitsPerSample ?? []), sampleFormat: Array.from(tags.SampleFormat ?? []),
    photometric: tags.PhotometricInterpretation, extraSamples: Array.from(tags.ExtraSamples ?? [])});
  const alphaPlane = alpha >= 0 ? planes[planes.length-1] : null;
  const limits = planes.map((plane, index) => {
    if (color && tags.BitsPerSample?.[samples[index]] === 8) return [0,255];
    if (index === planes.length-1 && alpha >= 0) return [0, 2 ** (tags.BitsPerSample?.[samples[index]] ?? 8) - 1];
    const band = samples[index];
    if ((tags.BitsPerSample?.[band] ?? 8) === 16 && (tags.SampleFormat?.[band] ?? 1) === 1) return stretch16(plane, alphaPlane, noData);
    let min = Infinity;
    let max = -Infinity;
    for (const value of plane) {
      if (!Number.isFinite(value) || value === noData) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return [min, max > min ? max : min + 1];
  });
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(w,h);
  const normalize = (band, index) => 255 * (planes[band][index]-limits[band][0]) / (limits[band][1]-limits[band][0]);
  for (let y=0; y<h; y++) {
    const lat = bounds[3] - (y+0.5)/h * (bounds[3]-bounds[1]);
    for (let x=0; x<w; x++) {
      const lon = bounds[0] + (x+0.5)/w * (bounds[2]-bounds[0]);
      const [px,py] = projection.inverse([lon,lat]);
      const dx = px-origin[0];
      const dy = py-origin[1];
      const sx = Math.floor(((d*dx-b*dy)/det-offset)*w/width);
      const sy = Math.floor(((a*dy-c*dx)/det-offset)*h/height);
      if (sx<0 || sy<0 || sx>=w || sy>=h) continue;
      const index = sy*w+sx;
      if (!Number.isFinite(planes[0][index]) || planes[0][index] === noData) continue;
      const out = 4*(y*w+x);
      pixels.data[out] = normalize(0,index);
      pixels.data[out+1] = color ? normalize(1,index) : pixels.data[out];
      pixels.data[out+2] = color ? normalize(2,index) : pixels.data[out];
      pixels.data[out+3] = alpha >= 0 ? normalize(planes.length-1,index) : 255;
    }
  }
  ctx.putImageData(pixels,0,0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  if (!blob) throw new Error('Не удалось создать превью');
  return {blob,bounds,width,height,channels,bits:Array.from(tags.BitsPerSample ?? []).join(', '),name,mode:info.mode, kind:info.kind, level:info.level, spectral:info.spectral, hasAlpha:alpha >= 0, crsClass, noData};
}
