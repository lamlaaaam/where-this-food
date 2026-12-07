/** Warm, low-contrast kopitiam-at-night map style that lets food POIs stand out. */
export const DARK_MAP_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#120e0b' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9c8f83' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#120e0b' }] },
  {
    featureType: 'administrative',
    elementType: 'geometry',
    stylers: [{ color: '#2a1c16' }],
  },
  {
    featureType: 'administrative.locality',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#e4d7c8' }],
  },
  {
    featureType: 'poi',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#93877b' }],
  },
  // Road shields (e.g. the yellow Johor route badges along the top edge) are
  // the brightest thing on the map after the pins, so drop them.
  {
    featureType: 'road',
    elementType: 'labels.icon',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#152312' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#2a211b' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#1a130f' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#8a7d70' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#3a2c22' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#241a14' }],
  },
  {
    featureType: 'transit',
    elementType: 'geometry',
    stylers: [{ color: '#241c17' }],
  },
  {
    featureType: 'transit.station',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#c8b9a9' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#0a1a20' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#4f7d80' }],
  },
]

/**
 * Same map, pushed darker for the answer reveal so the pins, dotted line and
 * distance label are the brightest things on screen. Global lightness and
 * saturation stylers apply on top of every feature above.
 */
export const DIMMED_MAP_STYLE: google.maps.MapTypeStyle[] = [
  ...DARK_MAP_STYLE,
  { stylers: [{ lightness: -34 }, { saturation: -18 }] },
]
