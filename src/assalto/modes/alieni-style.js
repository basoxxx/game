// Assalto Baso — Alieni: the look of the two alien maps for the view (material palette, ground, environment).
// Merged into the view's tables by view.js. Format as there: MATS name -> [tint, texture set, roughness, metalness, repeats per metre].
export const AL_MATS = {
  hull: ['#3b4a62', 'metal_plate', 0.5, 0.7, 0.35], hull2: ['#5c6f8a', 'metal_plate', 0.55, 0.6, 0.45], grate: ['#2c3442', 'metal_plate', 0.6, 0.6, 0.6],
  coreb: ['#68f0d0', null, 0.25, 0.2, 1], pad: ['#b08aff', null, 0.3, 0.3, 1],
};
export const AL_GROUND = { deck: ['#3d4960', 'metal_plate', 0.6, 0.25] };
export const AL_HDRI = { cittadella: 'night', astronave: 'night' };
