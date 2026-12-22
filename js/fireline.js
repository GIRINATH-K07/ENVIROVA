// ENVIROVA — MISSION 01: "The Fireline" Intelligence Engine
// 1. 3-Model Hybrid Ensemble Prediction Strategy (Classic Envirova AI + Physics FWI/VPD + Temporal Climate Anomaly)
// 2. Rothermel-inspired Physics Terrain, Flame Length, Intensity & Spotting Distance Model
// 3. Autonomous Multi-Agent Response Orchestrator (Sentinel, Forecast, Tactical, Evac)
// 4. Quantitative Resource Optimisation Engine (Fleet Allocation + Containment Gain)
// 5. Environmental Resilience & Carbon Loss Risk Estimator

import { predictWildfireRisk, calculateZoneVulnerability, calculateVPD } from './ai-model.js';

const FUEL_MODELS = {
  grass: { label: 'Dry Grass / Savanna', loadKgM2: 0.45, beta: 0.008, baseRate: 1.55, carbonPerHa: 18 },
  scrub: { label: 'Dense Scrub / Chaparral', loadKgM2: 1.6, beta: 0.014, baseRate: 1.15, carbonPerHa: 54 },
  mixed: { label: 'Mixed Deciduous Canopy', loadKgM2: 2.3, beta: 0.018, baseRate: 0.78, carbonPerHa: 145 },
  conifer: { label: 'Pine / Conifer Timber', loadKgM2: 3.1, beta: 0.022, baseRate: 0.92, carbonPerHa: 210 }
};

export function getFuelModels() {
  return FUEL_MODELS;
}

// 1. NEW 3-MODEL HYBRID ENSEMBLE PREDICTION (includes our original Envirova AI model!)
export function runEnsemblePrediction(input = {}, forecast = [], hourly24 = [], thresholds) {
  // Model A: Classic Envirova Weighted AI Model (kept intact!)
  const classic = predictWildfireRisk(input, thresholds);

  const tempC = Number(input.tempC ?? 34);
  const humidityPct = Math.max(1, Math.min(100, Number(input.humidityPct ?? 45)));
  const windKmh = Math.max(0, Number(input.windKmh ?? 12));
  const rainfallMm = Math.max(0, Number(input.rainfallMm ?? 0));
  const soilMoisturePct = Number(input.soilMoisturePct ?? 26);
  const slopeDeg = Math.max(0, Number(input.slopeDeg ?? 14));
  const vpd = calculateVPD(tempC, humidityPct);

  // Model B: Physics-Based Fuel Ignition Model (FFMC / VPD / Soil Moisture / Wind-Slope Coupling)
  const ffmcProxy = Math.max(0, Math.min(100, 101 - soilMoisturePct * 1.15 - Math.min(28, rainfallMm * 4.5) + Math.max(0, (tempC - 22) * 0.9)));
  const vpdRisk = Math.min(100, (vpd / 5.5) * 100);
  const ignitionProb = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        ffmcProxy * 0.36 +
        vpdRisk * 0.28 +
        Math.min(100, (windKmh / 48) * 100) * 0.20 +
        Math.min(100, (slopeDeg / 40) * 100) * 0.08 +
        (100 - humidityPct) * 0.08
      )
    )
  );

  // Model C: Temporal Climate-Shift & Dry-Spell Forecast Model (24h–72h drying momentum)
  const next3Days = (forecast || []).slice(0, 3);
  const upcomingRain3d = next3Days.reduce((s, d) => s + Number(d.rainMm || 0), 0);
  const avgFutureRisk = next3Days.length
    ? next3Days.reduce((s, d) => s + Number(d.riskScore || classic.score), 0) / next3Days.length
    : classic.score;
  const max24Temp = (hourly24 || []).reduce((m, h) => Math.max(m, Number(h.tempC || tempC)), tempC);
  const min24Hum = (hourly24 || []).reduce((m, h) => Math.min(m, Number(h.humidityPct || humidityPct)), humidityPct);
  const drySpellBonus = upcomingRain3d < 0.8 ? 14 : upcomingRain3d < 3.5 ? 6 : upcomingRain3d > 12 ? -18 : -6;
  const temporalScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        avgFutureRisk * 0.56 +
        Math.min(100, Math.max(0, ((max24Temp - 18) / 28) * 100)) * 0.22 +
        Math.min(100, 100 - min24Hum) * 0.22 +
        drySpellBonus
      )
    )
  );

  // Weighted Ensemble Score
  const ensembleScore = Math.max(
    0,
    Math.min(100, Math.round(classic.score * 0.44 + ignitionProb * 0.34 + temporalScore * 0.22))
  );

  // Consensus / Model Agreement Confidence (higher when all 3 models agree)
  const vals = [classic.score, ignitionProb, temporalScore];
  const mean = vals.reduce((a, b) => a + b, 0) / 3;
  const spread = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / 3);
  const confidencePct = Math.max(58, Math.min(99, Math.round(99 - spread * 1.15)));

  // Time-to-critical >80% prediction from 24h curve
  let timeToCritical = null;
  if (ensembleScore > 80) {
    timeToCritical = 'CRITICAL NOW (>80%)';
  } else if (hourly24 && hourly24.length) {
    const hitIdx = hourly24.findIndex((h) => {
      const hp = predictWildfireRisk({
        tempC: h.tempC,
        humidityPct: h.humidityPct,
        windKmh,
        rainfallMm,
        vegetationMoisture: input.vegetationMoisture || 'low',
        slopeDeg,
        historicalFireCount: input.historicalFireCount || 10
      });
      return hp.score > 80;
    });
    if (hitIdx >= 0) timeToCritical = `>80% breach projected in ~${hitIdx + 1}h (${hourly24[hitIdx].time})`;
    else timeToCritical = 'No >80% breach expected in next 24h';
  } else {
    timeToCritical = upcomingRain3d < 1 ? 'Dry trend — monitor next 48h' : 'Rain easing risk within 72h';
  }

  let tier = 'low';
  let label = 'Low Risk';
  let color = '#10b981';
  if (ensembleScore >= 85) { tier = 'critical'; label = 'Extreme / Crown Risk'; color = '#ef4444'; }
  else if (ensembleScore >= 70) { tier = 'high'; label = 'High Risk'; color = '#f97316'; }
  else if (ensembleScore >= 50) { tier = 'elevated'; label = 'Elevated'; color = '#f59e0b'; }
  else if (ensembleScore >= 30) { tier = 'moderate'; label = 'Moderate'; color = '#eab308'; }

  return {
    ensembleScore,
    tier,
    label,
    color,
    confidencePct,
    timeToCritical,
    vpd,
    ffmcProxy: Math.round(ffmcProxy),
    upcomingRain3d: +upcomingRain3d.toFixed(1),
    models: [
      { id: 'classic', name: 'Envirova Classic AI', desc: 'Original weighted multi-factor model (42°C/30% rule)', score: classic.score, weight: '44%' },
      { id: 'physics', name: 'Physics Ignition (FWI/VPD)', desc: 'Fine-fuel moisture, VPD dryness & wind-slope coupling', score: ignitionProb, weight: '34%' },
      { id: 'temporal', name: 'Temporal Climate Shift', desc: '24h peak drying window & 72h dry-spell momentum', score: temporalScore, weight: '22%' }
    ],
    classic,
    shouldAutoAlert: classic.shouldAutoAlert || ensembleScore > 80
  };
}

// 2. PHYSICS-BASED TERRAIN & CROWN-FIRE MODELLING + INTERVENTION SIMULATOR
export function runPhysicsTerrainModel({
  fuelType = 'scrub',
  slopeDeg = 22,
  windKmh = 28,
  humidityPct = 22,
  windAlignedWithSlope = true,
  firebreak = false,
  aerialDrones = false,
  backburn = false
}) {
  const fuel = FUEL_MODELS[fuelType] || FUEL_MODELS.scrub;
  const rad = (Math.max(0, Math.min(60, slopeDeg)) * Math.PI) / 180;
  // Rothermel-inspired slope factor: phi_s = 5.275 * beta^-0.3 * tan^2(theta)
  const phiSlope = Math.min(8.5, 5.275 * Math.pow(fuel.beta, -0.3) * Math.tan(rad) ** 2);
  const effectiveSlopeMult = windAlignedWithSlope ? 1 + phiSlope * 0.42 : 1 + phiSlope * 0.14;
  const moistureDamp = Math.max(0.28, 1 - (humidityPct - 12) / 115);

  const rawRateKmH = 0.24 * fuel.baseRate * (1 + windKmh / 18) * effectiveSlopeMult * moistureDamp;
  // Byram intensity approximation (kW/m): I = H * w * R (H=18,600 kJ/kg)
  const rateMS = (rawRateKmH * 1000) / 3600;
  const rawIntensityKwM = Math.round(18600 * fuel.loadKgM2 * rateMS);
  const rawFlameLengthM = +(0.0775 * Math.pow(Math.max(10, rawIntensityKwM), 0.46)).toFixed(1);
  const rawSpotDistKm = +(Math.max(0.1, (windKmh / 32) * (rawFlameLengthM / 3.4) * 0.9)).toFixed(2);
  const rawArea6hHa = Math.round(Math.PI * (rawRateKmH * 6) * ((rawRateKmH * 6) / Math.min(2.8, 1.1 + windKmh / 24)) * 100);

  // Containment Interventions (Decision Support "What-If"!)
  let mult = 1;
  const applied = [];
  if (firebreak) { mult *= 0.62; applied.push('15m Firebreak (-38%)'); }
  if (aerialDrones) { mult *= 0.72; applied.push('Aerial Water Drones (-28%)'); }
  if (backburn) { mult *= 0.78; applied.push('Controlled Backburn (-22%)'); }

  const rateKmH = +(rawRateKmH * mult).toFixed(2);
  const intensityKwM = Math.round(rawIntensityKwM * mult);
  const flameLengthM = +(0.0775 * Math.pow(Math.max(10, intensityKwM), 0.46)).toFixed(1);
  const spotDistKm = +(rawSpotDistKm * Math.sqrt(mult)).toFixed(2);
  const area6hHa = Math.round(rawArea6hHa * mult * mult);

  let behavior = 'Surface Creep';
  let behaviorColor = '#10b981';
  if (intensityKwM >= 3500 || flameLengthM >= 4.0) { behavior = 'Extreme Crown Fire & Spotting'; behaviorColor = '#ef4444'; }
  else if (intensityKwM >= 1400 || flameLengthM >= 2.2) { behavior = 'Running Brush / Canopy Fire'; behaviorColor = '#f97316'; }
  else if (intensityKwM >= 500) { behavior = 'Active Surface Fire'; behaviorColor = '#f59e0b'; }

  return {
    fuelLabel: fuel.label,
    phiSlope: +phiSlope.toFixed(2),
    rateKmH,
    intensityKwM,
    flameLengthM,
    spotDistKm,
    area6hHa,
    rawArea6hHa,
    hectaresSaved: Math.max(0, rawArea6hHa - area6hHa),
    reductionPct: Math.round((1 - area6hHa / Math.max(1, rawArea6hHa)) * 100),
    behavior,
    behaviorColor,
    applied
  };
}

// 3. SMART RESOURCE OPTIMISATION ENGINE
export function optimizeFleetAllocation(zones = [], hotspots = [], fleet = { tenders: 8, drones: 6, crews: 12 }) {
  if (!zones.length) return { allocations: [], summary: { totalProtectedHa: 0, avgContainment: 0, deficit: 0 } };

  const scored = zones.map((z) => {
    const v = calculateZoneVulnerability(z, hotspots);
    const weight = Math.max(8, v.composite * (z.last_risk_score > 80 ? 1.35 : 1.0) * (v.nearHotspots > 0 ? 1.25 : 1.0));
    return { zone: z, vul: v, weight, tenders: 0, drones: 0, crews: 0 };
  }).sort((a, b) => b.weight - a.weight);

  const assignResource = (key, totalUnits) => {
    for (let u = 0; u < totalUnits; u++) {
      // Marginal utility greedy optimizer: utility drops as more units stack onto one zone
      let best = scored[0];
      let bestGain = -1;
      for (const s of scored) {
        const gain = s.weight / (1 + s[key] * 0.85);
        if (gain > bestGain) { bestGain = gain; best = s; }
      }
      best[key]++;
    }
  };

  assignResource('tenders', Math.max(0, Number(fleet.tenders) || 0));
  assignResource('drones', Math.max(0, Number(fleet.drones) || 0));
  assignResource('crews', Math.max(0, Number(fleet.crews) || 0));

  let totalProtectedHa = 0;
  let sumContain = 0;
  let deficit = 0;

  const allocations = scored.map((s) => {
    const power = s.tenders * 18 + s.drones * 13 + s.crews * 9;
    const demand = s.vul.composite * 0.85 + s.vul.nearHotspots * 14;
    const containmentPct = Math.max(22, Math.min(98, Math.round((power / Math.max(18, demand)) * 78)));
    if (containmentPct < 65 && s.vul.composite >= 70) deficit++;
    const protectedHa = Math.round((s.zone.radius_km || 12) * 38 * (containmentPct / 100));
    const etaMin = Math.max(7, Math.round(28 - s.drones * 2.5 - s.tenders * 1.1));
    totalProtectedHa += protectedHa;
    sumContain += containmentPct;
    return {
      id: s.zone.id,
      name: s.zone.name,
      priority: s.vul.priority,
      composite: s.vul.composite,
      riskScore: s.zone.last_risk_score ?? 50,
      tenders: s.tenders,
      drones: s.drones,
      crews: s.crews,
      containmentPct,
      protectedHa,
      etaMin
    };
  });

  return {
    allocations,
    summary: {
      totalProtectedHa,
      avgContainment: Math.round(sumContain / allocations.length),
      deficit
    }
  };
}

// 4. AUTONOMOUS MULTI-AGENT PIPELINE
export function runMultiAgentAssessment(zone, ensemble, hotspotsCount, smokeCount, allocationRow) {
  const name = zone?.name || 'Primary Sector';
  const highAlert = ensemble.shouldAutoAlert;
  return [
    {
      agent: 'Sentinel Agent',
      role: 'Detection & Fusion',
      status: hotspotsCount + smokeCount > 0 ? 'ALERT' : 'CLEAR',
      color: hotspotsCount + smokeCount > 0 ? '#ef4444' : '#10b981',
      action: `Fused ${hotspotsCount} thermal satellite anomaly point(s) + ${smokeCount} smoke feed event(s) near ${name}.`
    },
    {
      agent: 'Forecast Agent',
      role: '3-Model Ensemble AI',
      status: `${ensemble.ensembleScore}%`,
      color: ensemble.color,
      action: `Consensus ${ensemble.confidencePct}% across Classic AI (${ensemble.models[0].score}%), Physics FWI/VPD (${ensemble.models[1].score}%) & Climate-Shift (${ensemble.models[2].score}%). ${ensemble.timeToCritical}.`
    },
    {
      agent: 'Tactical Agent',
      role: 'Resource Optimiser',
      status: allocationRow ? `${allocationRow.containmentPct}% CONTAIN` : 'READY',
      color: '#38bdf8',
      action: allocationRow
        ? `Assigned ${allocationRow.tenders} tender(s), ${allocationRow.drones} drone(s), ${allocationRow.crews} crew(s) — ETA ${allocationRow.etaMin} min, est. ${allocationRow.protectedHa} ha protected.`
        : 'Fleet standby awaiting zone telemetry.'
    },
    {
      agent: 'Evac & Comms Agent',
      role: 'Safety & Auto-SMS',
      status: highAlert ? 'DISPATCHED' : 'STANDBY',
      color: highAlert ? '#f97316' : '#10b981',
      action: highAlert
        ? `Auto-alert rule armed! Staged SMS/offline beacon & computed A* upwind safe route avoiding downwind smoke.`
        : `Monitoring thresholds (>42°C & <30% RH or Ensemble >80%). Safe corridor cached for offline fallback.`
    }
  ];
}

// 5. ENVIRONMENTAL RESILIENCE & CARBON IMPACT
export function estimateEnvironmentalResilience(zone, area6hHa = 120, fuelType = 'mixed') {
  const fuel = FUEL_MODELS[fuelType] || FUEL_MODELS.mixed;
  const carbonTonsCO2 = Math.round(area6hHa * fuel.carbonPerHa * 0.42);
  const recoveryYears = fuelType === 'grass' ? 2 : fuelType === 'scrub' ? 6 : fuelType === 'mixed' ? 16 : 24;
  const resilienceScore = Math.max(
    18,
    Math.min(
      96,
      Math.round(100 - (zone?.last_risk_score ?? 50) * 0.48 - (zone?.historical_fire_count ?? 8) * 0.85)
    )
  );
  return { carbonTonsCO2, recoveryYears, resilienceScore };
}
