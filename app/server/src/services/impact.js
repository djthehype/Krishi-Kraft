// Environmental impact of stubble that is sold instead of burnt.
//
// These are planning figures, not measurements. Burning paddy straw releases roughly 1.46 tonnes of CO2
// per tonne of straw in commonly cited emission-factor studies; real values vary with moisture and burn
// efficiency. The constant is exported (and shown in the UI) so it is easy to change or challenge.

export const CO2_TONNES_PER_TONNE_STRAW = 1.46;

export const round = (n, dp = 2) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/** CO2 (tonnes) avoided by selling `tonnes` of straw rather than burning it. */
export const co2AvoidedTonnes = (tonnes) => round(tonnes * CO2_TONNES_PER_TONNE_STRAW);
