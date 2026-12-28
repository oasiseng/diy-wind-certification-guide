// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * ASCE 7-22 Wind Pressure Calculator
 *
 * Main entry point that composes all formula functions into
 * a complete C&C wind pressure calculation.
 *
 * Usage:
 *   import { calculate, compareProduct } from '@oasis/asce7-calculator';
 *
 *   const result = calculate({
 *     county: 'Broward',
 *     isHVHZ: true,
 *     ultimateWindSpeed: 170,
 *     exposureCategory: 'C',
 *     meanRoofHeight: 12,
 *     buildingLength: 50,
 *     buildingWidth: 50,
 *     effectiveWindArea: 20,
 *   });
 *
 * All pressures are strength-level (LRFD). ASD equivalents (0.6 ×) are
 * reported in the `asd` / `criticalPressureASD` fields.
 */

import type {
  CalculatorInput,
  CalculatorOutput,
  ProductRating,
  ProductComparison,
  ZonePressure,
} from './types';

import {
  calculateKz,
  calculateVelocityPressure,
  calculateZoneEndWidth,
  getGCp,
  calculateDesignPressureRaw,
  calculateWindLoad,
  roundDemand,
  ASD_WIND_FACTOR,
  KD_COMPONENTS_CLADDING,
  KE_SEA_LEVEL,
  MIN_CC_DESIGN_PRESSURE_PSF,
} from './formulas';

import { applyHVHZOverrides, resolveCounty } from './hvhz-overrides';
import { validateInput } from './validations';

/** Build the reported pressures for one wall zone from unrounded values */
function buildZone(
  raw: { positive: number; negative: number },
  loadArea: number
): ZonePressure {
  const positive = roundDemand(raw.positive);
  const negative = roundDemand(raw.negative);
  return {
    positive,
    negative,
    asd: {
      positive: roundDemand(ASD_WIND_FACTOR * raw.positive),
      negative: roundDemand(ASD_WIND_FACTOR * raw.negative),
    },
    loads: {
      // Reported pressure × area, so the printed numbers reconcile.
      positive: calculateWindLoad(positive, loadArea),
      negative: calculateWindLoad(negative, loadArea),
    },
  };
}

/**
 * Perform a complete ASCE 7-22 C&C wind pressure calculation.
 *
 * @param input - All required calculation parameters
 * @returns Complete calculation output with zone pressures, loads, and warnings
 * @throws Error if input validation fails
 */
export function calculate(input: CalculatorInput): CalculatorOutput {
  // 1. Validate inputs (includes jurisdiction: the county must resolve to a
  //    Florida county and the HVHZ flag must agree with it)
  const errors = validateInput(input);
  if (errors.length > 0) {
    const messages = errors.map((e) => `${e.field}: ${e.message}`).join('; ');
    throw new Error(`Invalid input: ${messages}`);
  }

  const warnings: string[] = [];
  const riskCategory = input.riskCategory ?? 2;
  const kzt = input.topographicFactor ?? 1.0;

  // 2. Apply HVHZ overrides — decided by the RESOLVED county, never by the
  //    checkbox alone. After validation the resolution is either 'hvhz' or
  //    'florida-non-hvhz'.
  let windSpeed = input.ultimateWindSpeed;
  let exposure = input.exposureCategory;

  const jurisdiction = resolveCounty(input.county);
  const hvhzApplies = jurisdiction.status === 'hvhz';
  const canonicalCounty =
    jurisdiction.status === 'hvhz' || jurisdiction.status === 'florida-non-hvhz'
      ? jurisdiction.county
      : input.county;

  if (hvhzApplies && !input.isHVHZ) {
    warnings.push(
      `HVHZ Auto-Detected: ${input.county} is a High-Velocity Hurricane Zone. FBC 2023 overrides applied automatically.`
    );
  }

  if (hvhzApplies) {
    const overrides = applyHVHZOverrides(
      canonicalCounty,
      windSpeed,
      exposure,
      riskCategory
    );
    windSpeed = overrides.windSpeed;
    exposure = overrides.exposureCategory;
    warnings.push(...overrides.warnings);
  } else if (riskCategory !== 2) {
    // Outside the HVHZ this package has no mapped wind speed: the value is
    // whatever the caller entered. Each Risk Category has its own map, so
    // say so instead of silently reusing a Risk Category II value.
    warnings.push(
      `Risk Category ${riskCategory}: the wind speed (${windSpeed} mph) is used exactly as entered. Outside the HVHZ each Risk Category has its own wind speed map (FBC 2023 Section 1609.3, Figures 1609.3(1)-(4)); confirm that ${windSpeed} mph was read for Risk Category ${riskCategory}, not Risk Category II.`
    );
  }

  // 3. Exposure coefficient (unrounded)
  const kz = calculateKz(input.meanRoofHeight, exposure);

  // 4. Velocity pressure × Kd (unrounded)
  const qhKd = calculateVelocityPressure(kz, kzt, windSpeed);

  // 5. Zone end width (a)
  const zoneEndWidth = calculateZoneEndWidth(
    input.buildingLength,
    input.buildingWidth,
    input.meanRoofHeight
  );

  // 6. External pressure coefficients for each zone (Figure 30.3-1)
  const gcpZone4 = getGCp(input.effectiveWindArea, 4);
  const gcpZone5 = getGCp(input.effectiveWindArea, 5);

  // 7. Design pressures (unrounded, Section 30.2.2 minimum applied)
  const rawZone4 = calculateDesignPressureRaw(qhKd, gcpZone4.positive, gcpZone4.negative);
  const rawZone5 = calculateDesignPressureRaw(qhKd, gcpZone5.positive, gcpZone5.negative);

  // 8. Wind loads (force) act on the tributary area, which defaults to the
  //    effective wind area when not given separately.
  const loadArea = input.tributaryArea ?? input.effectiveWindArea;

  const zone4 = buildZone(rawZone4, loadArea);
  const zone5 = buildZone(rawZone5, loadArea);

  // 9. Critical pressures (worst case across zones). Negative is a magnitude.
  const rawCriticalPositive = Math.max(rawZone4.positive, rawZone5.positive);
  const rawCriticalNegative = Math.max(Math.abs(rawZone4.negative), Math.abs(rawZone5.negative));

  const criticalPressure = {
    positive: roundDemand(rawCriticalPositive),
    negative: roundDemand(rawCriticalNegative),
  };
  const criticalPressureASD = {
    positive: roundDemand(ASD_WIND_FACTOR * rawCriticalPositive),
    negative: roundDemand(ASD_WIND_FACTOR * rawCriticalNegative),
  };

  // 10. Advisory warnings
  const minimumGoverned: string[] = [];
  if (rawZone4.minimumGoverns.positive) minimumGoverned.push('Zone 4 positive');
  if (rawZone4.minimumGoverns.negative) minimumGoverned.push('Zone 4 negative');
  if (rawZone5.minimumGoverns.positive) minimumGoverned.push('Zone 5 positive');
  if (rawZone5.minimumGoverns.negative) minimumGoverned.push('Zone 5 negative');
  if (minimumGoverned.length > 0) {
    warnings.push(
      `Minimum design pressure governs: ASCE 7-22 Section 30.2.2 requires not less than ${MIN_CC_DESIGN_PRESSURE_PSF} psf in either direction. Applied to: ${minimumGoverned.join(', ')}.`
    );
  }

  if (input.tributaryArea !== undefined && input.tributaryArea !== input.effectiveWindArea) {
    warnings.push(
      `Loads use the tributary area (${input.tributaryArea} sq ft); pressure coefficients use the effective wind area (${input.effectiveWindArea} sq ft).`
    );
  }

  if (kzt > 1.0) {
    warnings.push(
      `Topographic factor Kzt = ${kzt}. Per ASCE 7-22 Section 26.8, Kzt must be calculated using the procedure in Chapter 26 for buildings on hills, ridges, or escarpments. Verify that this value has been properly determined per Figure 26.8-1.`
    );
  }

  if (windSpeed >= 170) {
    warnings.push(
      `High wind speed region (${windSpeed} mph). Ensure all products are rated for hurricane-force winds.`
    );
  }

  if (criticalPressure.negative > 80) {
    warnings.push(
      `High suction pressure (${criticalPressure.negative} psf, strength level). Zone 5 (corners) is the governing case. Verify product ratings carefully.`
    );
  }

  return {
    input: {
      ...input,
      topographicFactor: kzt,
      riskCategory,
      // The ADJUSTED values actually used in the calculation
      ultimateWindSpeed: windSpeed,
      exposureCategory: exposure,
      // HVHZ is reported only when the county resolved to Broward/Miami-Dade
      // and the Section 1620 values were applied.
      isHVHZ: hvhzApplies,
    },
    enteredInput: { ...input },
    intermediate: {
      zoneEndWidth,
      velocityPressure: Math.round(qhKd * 100) / 100,
      velocityPressureExcludingKd: Math.round((qhKd / KD_COMPONENTS_CLADDING) * 100) / 100,
      exposureCoefficient: Math.round(kz * 10000) / 10000,
      directionalityFactor: KD_COMPONENTS_CLADDING,
      groundElevationFactor: KE_SEA_LEVEL,
    },
    zone4,
    zone5,
    criticalPressure,
    criticalPressureASD,
    pressureBasis: 'strength',
    loadArea,
    asce7Version: '7-22',
    floridaBuildingCodeVersion: '2023 FBC',
    calculatedAt: new Date().toISOString(),
    warnings,
  };
}

/** Largest value that is ≤ x on a 0.1 grid; a deficit never displays as zero */
function floorTenth(x: number): number {
  return Math.floor(x * 10 + 1e-9) / 10;
}

/**
 * Compare a product's rated pressures against calculated requirements.
 *
 * The comparison uses the REPORTED demand, which is rounded away from zero, so
 * a rating below the computed demand can never pass by rounding.
 *
 * Basis: demand from calculate() is strength-level. If the product states
 * `ratingBasis: 'asd'` the rating is compared with the ASD demand
 * (0.6 × strength level). If no basis is stated the strength-level demand is
 * used (conservative) and a warning says so.
 *
 * @param calcOutput - Result from calculate()
 * @param product    - Product pressure ratings
 * @returns Detailed comparison with pass/fail for each zone
 * @throws Error if a rating is not a usable number
 */
export function compareProduct(
  calcOutput: CalculatorOutput,
  product: ProductRating
): ProductComparison {
  const warnings: string[] = [];

  // --- Validate ratings -------------------------------------------------
  if (!Number.isFinite(product.ratedPositive) || product.ratedPositive <= 0) {
    throw new Error(
      'Invalid product rating: ratedPositive must be a positive number in psf.'
    );
  }
  if (!Number.isFinite(product.ratedNegative) || product.ratedNegative === 0) {
    throw new Error(
      'Invalid product rating: ratedNegative must be a non-zero number in psf (enter the suction rating as a magnitude, e.g. 65).'
    );
  }
  if (
    product.ratingBasis !== undefined &&
    product.ratingBasis !== 'asd' &&
    product.ratingBasis !== 'strength'
  ) {
    throw new Error(`Invalid product rating: ratingBasis must be 'asd' or 'strength'.`);
  }

  const ratedPositive = product.ratedPositive;
  const ratedNegative = Math.abs(product.ratedNegative);
  if (product.ratedNegative < 0) {
    warnings.push(
      `Suction rating was entered as ${product.ratedNegative} psf and has been interpreted as a magnitude of ${ratedNegative} psf.`
    );
  }

  // --- Demand on the comparison basis -------------------------------------
  const basis: 'asd' | 'strength' = product.ratingBasis ?? 'strength';
  const basisAssumed = product.ratingBasis === undefined;

  const demand = (zone: ZonePressure): { positive: number; negative: number } => {
    if (basis === 'strength') {
      return { positive: zone.positive, negative: Math.abs(zone.negative) };
    }
    // ASD: prefer values computed from unrounded pressures by calculate()
    const asd = zone.asd ?? {
      positive: roundDemand(ASD_WIND_FACTOR * zone.positive),
      negative: roundDemand(ASD_WIND_FACTOR * zone.negative),
    };
    return { positive: asd.positive, negative: Math.abs(asd.negative) };
  };

  const d4 = demand(calcOutput.zone4);
  const d5 = demand(calcOutput.zone5);
  const requiredPositive = Math.max(d4.positive, d5.positive);
  const requiredNegative = Math.max(d4.negative, d5.negative);

  // --- Zone comparisons ----------------------------------------------------
  const z4PosPass = ratedPositive >= d4.positive;
  const z4NegPass = ratedNegative >= d4.negative;
  const z5PosPass = ratedPositive >= d5.positive;
  const z5NegPass = ratedNegative >= d5.negative;

  const overallPass = z4PosPass && z4NegPass && z5PosPass && z5NegPass;

  const marginPositive = ratedPositive - requiredPositive;
  const marginNegative = ratedNegative - requiredNegative;
  const basisLabel = basis === 'asd' ? 'ASD' : 'strength-level';

  // --- Warnings ------------------------------------------------------------
  if (!overallPass) {
    if (!z5NegPass) {
      warnings.push(
        `FAIL: Product suction rating (${ratedNegative} psf) does not meet Zone 5 requirement (${d5.negative} psf, ${basisLabel}). Zone 5 (corners/edges) is the most critical location.`
      );
    }
    if (!z5PosPass) {
      warnings.push(
        `FAIL: Product positive rating (${ratedPositive} psf) does not meet Zone 5 requirement (${d5.positive} psf, ${basisLabel}).`
      );
    }
    if (z5PosPass && z5NegPass && (!z4PosPass || !z4NegPass)) {
      warnings.push(
        `FAIL: Product passes Zone 5 but fails Zone 4. This is unusual — verify product ratings.`
      );
    }
  } else {
    warnings.push(
      `PASS: Product meets all required wind pressures (${basisLabel} basis). Margin: +${floorTenth(marginPositive).toFixed(1)} psf (positive), +${floorTenth(marginNegative).toFixed(1)} psf (negative).`
    );
  }

  if (basisAssumed) {
    warnings.push(
      `Rating basis not stated: the rating was compared with STRENGTH-LEVEL pressures (+${calcOutput.zone5.positive} / -${Math.abs(calcOutput.zone5.negative)} psf in Zone 5), which is conservative if the rating is an allowable-stress (ASD) design pressure, the usual basis of Florida Product Approval and NOA ratings. The ASD demand is 0.6 × these values. Set ratingBasis to 'asd' or 'strength' after confirming the basis on the approval document.`
    );
  }

  // HVHZ warning
  if (calcOutput.input.isHVHZ && !product.isHVHZApproved) {
    warnings.push(
      `WARNING: This location is in an HVHZ. Product may require a Miami-Dade NOA (Notice of Acceptance) in addition to Florida Product Approval.`
    );
  }

  return {
    product,
    requiredPressure: {
      positive: requiredPositive,
      negative: requiredNegative,
    },
    basis,
    basisAssumed,
    zone4: {
      positivePass: z4PosPass,
      negativePass: z4NegPass,
    },
    zone5: {
      positivePass: z5PosPass,
      negativePass: z5NegPass,
    },
    overallPass,
    margin: {
      positive: floorTenth(marginPositive),
      negative: floorTenth(marginNegative),
    },
    warnings,
  };
}
