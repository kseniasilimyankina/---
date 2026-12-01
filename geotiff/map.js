export function createMap() {
  const viewer = new Cesium.Viewer('map', {
    baseLayer:false, baseLayerPicker:false, geocoder:false, animation:false,
    timeline:false, sceneModePicker:false, navigationHelpButton:false
  });
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#213945');
  viewer.imageryLayers.addImageryProvider(new Cesium.OpenStreetMapImageryProvider({maximumLevel:18}));
  let current;
  return async function showRaster(raster) {
    const rectangle = Cesium.Rectangle.fromDegrees(...raster.bounds);
    const url = URL.createObjectURL(raster.blob);
    try {
      const provider = await Cesium.SingleTileImageryProvider.fromUrl(url, {rectangle});
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      if (current) viewer.imageryLayers.remove(current);
      current = layer;
      viewer.camera.setView({destination:rectangle});
      await new Promise(resolve => {
        const off = viewer.scene.postRender.addEventListener(() => { off(); resolve(); });
        viewer.scene.requestRender();
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  };
}
