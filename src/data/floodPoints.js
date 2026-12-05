// Known flood points used for the 0-100 route score.
// Source: Hurricane Harvey (Aug 2017) USGS high-water marks in src/harveyData.js.
// depthFt is the feet of water above ground recorded at that spot.
import { harveyMarks } from '../harveyData.js';

export const FLOOD_POINTS = harveyMarks.map((m) => ({
  id: m.id,
  lat: m.lat,
  lng: m.lng,
  depthFt: m.heightAboveGround,
  place: m.place,
}));
