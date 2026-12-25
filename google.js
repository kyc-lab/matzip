// 구글 지도와 장소 검색
const FIELDS = ['displayName', 'location', 'rating', 'userRatingCount', 'primaryType', 'primaryTypeDisplayName', 'types', 'googleMapsURI', 'businessStatus', 'attributions'];
const plain = (p, id = p.id) => ({
  id, name: p.displayName || '이름 없음', lat: p.location.lat(), lng: p.location.lng(),
  rating: p.rating, reviews: p.userRatingCount || 0, primaryType: p.primaryType || '', typeName: p.primaryTypeDisplayName || '',
  types: p.types || [], url: p.googleMapsURI, closed: p.businessStatus && p.businessStatus !== 'OPERATIONAL', credits: p.attributions || [],
});

export function loadGoogle(key) {
  return new Promise((resolve, reject) => {
    window.matzipReady = () => Promise.all(['maps', 'places', 'core'].map((n) => google.maps.importLibrary(n))).then(resolve, reject);
    const s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({ key, v: 'weekly', loading: 'async', language: 'ko', region: 'KR', callback: 'matzipReady' });
    s.onerror = () => reject(new Error('network'));
    document.head.append(s);
  });
}

// 1회 호출. 가까운 순으로 평점 4.0 이상 최대 20곳을 받습니다.
export async function search({ query, type, center }) {
  const { Place, SearchByTextRankPreference } = google.maps.places;
  const { places } = await Place.searchByText({
    textQuery: query, includedType: type, useStrictTypeFiltering: true, minRating: 4, fields: FIELDS,
    locationBias: { center, radius: 1000 }, rankPreference: SearchByTextRankPreference.DISTANCE,
    maxResultCount: 20, language: 'ko', region: 'kr',
  });
  return places.filter((p) => p.location && p.rating >= 4).map((p) => plain(p)).filter((p) => !p.closed);
}

// 즐겨찾기 1곳에 1회 호출
export async function details(id) {
  const p = new google.maps.places.Place({ id, requestedLanguage: 'ko', requestedRegion: 'kr' });
  await p.fetchFields({ fields: FIELDS });
  return plain(p, id);
}

export function makeMap(node, center) {
  const map = new google.maps.Map(node, {
    center, zoom: 16, disableDefaultUI: true, gestureHandling: 'greedy', clickableIcons: false, backgroundColor: '#f1ecdf',
    styles: [{ featureType: 'poi.business', stylers: [{ visibility: 'off' }] }],
  });
  let items = [];
  const layer = new google.maps.OverlayView();
  layer.onAdd = () => layer.draw();
  layer.onRemove = () => items.forEach((i) => i.node.remove());
  layer.draw = () => {
    const proj = layer.getProjection();
    if (!proj) return;
    for (const { node: n, pos } of items) {
      const at = proj.fromLatLngToDivPixel(new google.maps.LatLng(pos));
      n.style.left = at.x + 'px'; n.style.top = at.y + 'px';
      if (!n.isConnected) layer.getPanes().overlayMouseTarget.append(n);
    }
  };
  layer.setMap(map);
  return {
    map,
    center: () => map.getCenter().toJSON(),
    pan: (pos) => map.panTo(pos),
    show(next) {
      items.forEach((i) => i.node.remove());
      items = next;
      items.forEach((i) => google.maps.OverlayView.preventMapHitsFrom(i.node));
      layer.draw();
    },
  };
}
