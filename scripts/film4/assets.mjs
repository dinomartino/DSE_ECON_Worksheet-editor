// Film 4 has one kind of asset: the stills of the real app (stage/stills.js holds their boxes, capture/states.mjs takes them). The
// renderer and the doctor read this list; a still's file is <store>/stills/<id>.png.
import { STILLS } from './stage/stills.js';

export const ASSETS = Object.fromEntries(Object.keys(STILLS).map((id) => [id, { kind: 'image', path: `stills/${id}.png` }]));
export const asset = (id) => {
  if (!ASSETS[id]) throw new Error(`no asset "${id}"`);
  return ASSETS[id];
};
export const assetUrl = (a) => `/assets/${a.path}`;
