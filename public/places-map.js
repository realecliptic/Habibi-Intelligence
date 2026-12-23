/* Draws numbered places on a Google map. Runs inside a sandboxed frame that knows only what the workspace sends it. */
(() => {
  const site = new URL(location.href).origin;
  const workspace = parent;
  const tell = (message) => workspace.postMessage(message, site);
  // Google's script listens on the page around it when there is one. It isn't allowed to here, and doesn't need to.
  window.parent = window;
  let map;
  let markers = [];
  let state;
  let open;

  const fail = () => tell({ type: 'failed' });
  window.gm_authFailure = fail;

  function load(key, language) {
    return new Promise((resolve, reject) => {
      window.mapReady = resolve;
      const script = document.createElement('script');
      script.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({ ...(key && { key }), v: 'quarterly', loading: 'async', callback: 'mapReady', language });
      script.onerror = reject;
      document.head.append(script);
    });
  }

  const pin = (selected) => ({ path: 'M0 0C-3 -9 -13 -13 -13 -23A13 13 0 1 1 13 -23C13 -13 3 -9 0 0Z', labelOrigin: new google.maps.Point(0, -23), scale: selected ? 1.2 : 1,
    fillColor: selected ? '#8f2440' : '#c23a5c', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 });

  function select(index, move) {
    markers.forEach((marker, position) => { marker.setIcon(pin(position === index)); marker.setZIndex(position === index ? 100 : 50 - position); });
    if (move && markers[index]) map.panTo(markers[index].getPosition());
  }

  function frame() {
    const bounds = new google.maps.LatLngBounds();
    for (const { lat, lng } of [...state.places, ...(state.user ? [state.user] : [])]) bounds.extend({ lat, lng });
    if (state.places.length + (state.user ? 1 : 0) === 1) { map.setCenter(bounds.getCenter()); map.setZoom(15); } else map.fitBounds(bounds, { top: 48, right: 28, bottom: 28, left: 28 });
  }

  async function draw() {
    map = new google.maps.Map(document.getElementById('map'), {
      center: state.places[0], zoom: 14, colorScheme: state.dark ? 'DARK' : 'LIGHT', gestureHandling: 'cooperative', clickableIcons: false,
      streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
    });
    markers = state.places.map(({ lat, lng, name }, index) => {
      const marker = new google.maps.Marker({ map, position: { lat, lng }, title: `${index + 1}. ${name}`, icon: pin(false), label: { text: String(index + 1), color: '#fff', fontSize: '13px', fontWeight: '700' } });
      marker.addListener('click', () => { select(index); tell({ type: 'select', index }); });
      return marker;
    });
    if (state.user) new google.maps.Marker({ map, position: state.user, title: state.user.label, clickable: false, zIndex: 1,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#1a73e8', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } });
    frame();
    select(state.selected ?? -1);
    tell({ type: 'drawn' });
  }

  addEventListener('message', async ({ source, origin, data }) => {
    if (source !== workspace || origin !== site) return;
    if (data.type === 'places') {
      state = data;
      open ??= load(data.key, data.language);
      try { await open; await draw(); } catch { fail(); }
    }
    if (data.type === 'select' && map) select(data.index, true);
    if (data.type === 'full' && map) { map.setOptions({ gestureHandling: data.full ? 'greedy' : 'cooperative' }); setTimeout(frame, 60); }
  });
  tell({ type: 'ready' });
})();
