// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * ASCE 7-22 Wind Pressure Formulas
 *
 * Components and Cladding (C&C) for enclosed low-rise buildings.
 * Reference: ASCE/SEI 7-22, Chapter 30, Part 1
 *
 * Key equations (ASCE 7-22 form):
 *   qh = 0.00256 × Kz × Kzt × Ke × V²             (Eq. 26.10-1, Kd NOT included)
 *   p  = qh × Kd × [(GCp) - (GCpi)]                (Eq. 30.3-1)
 *   |p| ≥ 16 psf                                   (Section 30.2.2)
 *
 * This module keeps the product (qh × Kd) in one quantity, as it always has.
 * The numerical pressure is identical; only the label differs from the
 * ASCE 7-22 definition of qh. Callers that display "qh" must label it
 * "qh × Kd" (see calculateVelocityPressure).
 *
 * All pressures are STRENGTH-LEVEL (LRFD, from the ultimate wind speed).
 * They are not allowable-stress (ASD) pressures. ASD = 0.6 × strength level.
 *
 * Where:
 *   Kz  = velocity pressure exposure coefficient
 *   Kzt = topographic factor
 *   Kd  = wind directionality factor (0.85 for C&C)
 *   Ke  = ground elevation factor (1.0 at sea level)
 *   V   = basic wind speed, Vult (mph)
 *   GCp = external pressure coefficient (from Figure 30.3-1)
 *   GCpi = internal pressure coefficient (+/-0.18 for enclosed buildings)
 *
 * REVIEW 07 changes in this file:
 *   - Wall GCp now follows the Figure 30.3-1 line (log-linear in effective wind
 *     area between 10 and 500 sq ft). The previous piecewise table understated
 *     positive pressure between about 71 and 500 sq ft and overstated suction.
 *   - Section 30.2.2 minimum design pressure (16 psf) is applied.
 *   - No intermediate value is rounded. Reported demand is rounded AWAY from
 *     zero (never down) so a displayed demand is never below the computed one.
 */

import type { ExposureCategory } from './types';

// ============================================================
// Constants per ASCE 7-22
// ============================================================

/** Wind directionality factor for C&C, Table 26.6-1 */
export const KD_COMPONENTS_CLADDING = 0.85;

/** Ground elevation factor at sea level, Table 26.9-1 Note */
export const KE_SEA_LEVEL = 1.0;

/** Internal pressure coefficient for enclosed buildings, Table 26.13-1 */
export const GCPI_ENCLOSED = 0.18;

/** Minimum C&C design pressure, either direction, ASCE 7-22 Section 30.2.2 (psf, strength level) */
export const MIN_CC_DESIGN_PRESSURE_PSF = 16;

/**
 * Factor converting strength-level wind pressure to allowable stress design
 * (the 0.6W of the ASCE 7 ASD load combinations). FBC-B Section 1609.1.3
 * ("Testing to allowable or nominal loads") permits ASCE 7 wind loads to be
 * multiplied by 0.6 where resistance testing is based on allowable loads; that
 * text was read for the 7th Edition (2020). PE REVIEW: confirm the section and
 * wording in the 8th Edition (2023) and that it governs the product type
 * before relying on an ASD comparison.
 */
export const ASD_WIND_FACTOR = 0.6;

/**
 * Velocity pressure exposure coefficients (Kz) at various heights.
 *
 * Format: { height_ft: { B: Kz, C: Kz, D: Kz } }
 * Heights below 15 ft use the 15 ft value per code.
 *
 * PE REVIEW (Review 07): these are the long-standing tabulated values. The
 * Florida Building Commission's ASCE 7-22 fact sheet states that ASCE 7-22
 * adjusted Exposure B at 40 ft and above (and Exposure C at 140 ft and above).
 * The Exposure B rows at 40/50/60 ft below are therefore the earlier values;
 * they are higher than the 7-22 note formula gives (conservative, up to ~2.6%).
 * Exposure D rows are 0.5–1.0% below the 7-22 note formula as implemented on
 * windcalculations.com. Confirm every row against ASCE 7-22 Table 26.10-1.
 * Rows above 60 ft are unreachable (inputs are limited to h ≤ 60 ft).
 */
const KZ_TABLE: Array<{
  height: number;
  B: number;
  C: number;
  D: number;
}> = [
  { height: 0, B: 0.57, C: 0.85, D: 1.03 },
  { height: 15, B: 0.57, C: 0.85, D: 1.03 },
  { height: 20, B: 0.62, C: 0.90, D: 1.08 },
  { height: 25, B: 0.66, C: 0.94, D: 1.12 },
  { height: 30, B: 0.70, C: 0.98, D: 1.16 },
  { height: 40, B: 0.76, C: 1.04, D: 1.22 },
  { height: 50, B: 0.81, C: 1.09, D: 1.27 },
  { height: 60, B: 0.85, C: 1.13, D: 1.31 },
  { height: 70, B: 0.89, C: 1.17, D: 1.34 },
  { height: 80, B: 0.93, C: 1.21, D: 1.38 },
  { height: 90, B: 0.96, C: 1.24, D: 1.40 },
  { height: 100, B: 0.99, C: 1.26, D: 1.43 },
  { height: 120, B: 1.04, C: 1.31, D: 1.48 },
  { height: 140, B: 1.09, C: 1.36, D: 1.52 },
  { height: 160, B: 1.13, C: 1.39, D: 1.55 },
  { height: 180, B: 1.17, C: 1.43, D: 1.58 },
  { height: 200, B: 1.20, C: 1.46, D: 1.61 },
];

/**
 * External pressure coefficients (GCp) for walls, ASCE 7-22 Figure 30.3-1
 * (enclosed and partially enclosed buildings, h ≤ 60 ft).
 *
 * The figure is a straight line on a log(area) axis between 10 sq ft and
 * 500 sq ft and constant outside that range:
 *
 *   Zones 4 and 5, positive:  +1.0 (A ≤ 10)  →  +0.7 (A ≥ 500)
 *   Zone 4, negative:         -1.1 (A ≤ 10)  →  -0.8 (A ≥ 500)
 *   Zone 5, negative:         -1.4 (A ≤ 10)  →  -0.8 (A ≥ 500)
 *
 * Review 07 basis: these end points reproduce the Miami-Dade County (BORA
 * interpretation, 2024) and Palm Beach County ASCE 7-22 wall pressure charts at
 * 10, 20, 50, 100 and 500 sq ft. PE REVIEW: confirm against the figure.
 *
 * The 10% reduction the figure permits for roof slopes of 10° or less is NOT
 * applied (conservative; this calculator has no roof-slope input for walls).
 */
const WALL_GCP_ENDPOINTS = {
  positive: { area10: 1.0, area500: 0.7 },
  zone4Negative: { area10: -1.1, area500: -0.8 },
  zone5Negative: { area10: -1.4, area500: -0.8 },
} as const;

const GCP_AREA_MIN = 10;
const GCP_AREA_MAX = 500;

// ============================================================
// Rounding
// ============================================================

/**
 * Round a demand (pressure in psf or force in lbf) to 0.1 AWAY from zero.
 *
 * Demand is never rounded down: a reported value is always at least the
 * computed value, so "rating ≥ reported demand" implies "rating ≥ computed
 * demand". A tolerance of 1e-10 absorbs binary floating-point noise so that an
 * exact 59.0 does not become 59.1.
 */
export function roundDemand(value: number): number {
  if (!Number.isFinite(value)) return value;
  const tenths = Math.max(Math.ceil(Math.abs(value) * 10 - 1e-9), 0) / 10;
  if (tenths === 0) return 0; // never return -0
  return value < 0 ? -tenths : tenths;
}

// ============================================================
// Core Calculation Functions
// ============================================================

/**
 * Interpolate Kz (velocity pressure exposure coefficient) from the table.
 *
 * For heights between table entries, linear interpolation is used.
 * Heights below 15 ft use the 15 ft value.
 *
 * The interpolated value is returned UNROUNDED. (Rounding to two decimals
 * dropped up to 0.9% of the demand, e.g. Exposure B at 15.5 ft: 0.575 → 0.57.)
 */
export function calculateKz(
  height: number,
  exposure: ExposureCategory
): number {
  if (exposure !== 'B' && exposure !== 'C' && exposure !== 'D') {
    throw new Error(`Exposure category must be B, C, or D (received "${String(exposure)}").`);
  }
  if (!Number.isFinite(height) || height <= 0) {
    throw new Error(`Height must be a positive number of feet (received ${String(height)}).`);
  }

  // Heights below 15 ft use 15 ft value per ASCE 7
  const h = Math.max(height, 15);

  const last = KZ_TABLE[KZ_TABLE.length - 1];
  if (h >= last.height) {
    return last[exposure];
  }

  for (let i = 0; i < KZ_TABLE.length - 1; i++) {
    const lower = KZ_TABLE[i];
    const upper = KZ_TABLE[i + 1];
    if (h >= lower.height && h <= upper.height) {
      if (h === lower.height) return lower[exposure];
      if (h === upper.height) return upper[exposure];
      const fraction = (h - lower.height) / (upper.height - lower.height);
      return lower[exposure] + fraction * (upper[exposure] - lower[exposure]);
    }
  }

  return last[exposure];
}

/**
 * Calculate the velocity pressure at mean roof height multiplied by Kd:
 *
 *   qh × Kd = 0.00256 × Kz × Kzt × Kd × Ke × V²
 *
 * ASCE 7-22 Eq. 26.10-1 defines qh WITHOUT Kd and applies Kd in Eq. 30.3-1.
 * This function returns the product, which is what the pressure equation
 * needs. Pass kd = 1 to obtain qh exactly as defined by Eq. 26.10-1.
 *
 * The value is returned UNROUNDED.
 *
 * @param kz  - Velocity pressure exposure coefficient
 * @param kzt - Topographic factor (default 1.0)
 * @param v   - Ultimate wind speed in mph
 * @param kd  - Directionality factor (default 0.85 for C&C)
 * @param ke  - Ground elevation factor (default 1.0)
 * @returns qh × Kd in psf (strength level)
 */
export function calculateVelocityPressure(
  kz: number,
  kzt: number,
  v: number,
  kd: number = KD_COMPONENTS_CLADDING,
  ke: number = KE_SEA_LEVEL
): number {
  return 0.00256 * kz * kzt * kd * ke * v * v;
}

/**
 * Calculate the zone end width 'a' per ASCE 7-22 Figure 30.3-1 notes.
 *
 * a = min(0.1 × least horizontal dimension, 0.4 × h)
 * but not less than either:
 *   - 4% of least horizontal dimension, or
 *   - 3 ft
 *
 * @param buildingLength - Building length in feet
 * @param buildingWidth  - Building width in feet
 * @param meanRoofHeight - Mean roof height in feet
 */
export function calculateZoneEndWidth(
  buildingLength: number,
  buildingWidth: number,
  meanRoofHeight: number
): number {
  const leastDimension = Math.min(buildingLength, buildingWidth);
  const a = Math.min(0.1 * leastDimension, 0.4 * meanRoofHeight);
  const aMin = Math.max(0.04 * leastDimension, 3);
  return Math.round(Math.max(a, aMin) * 10) / 10;
}

/**
 * Straight line on a log(area) axis between 10 and 500 sq ft, constant outside.
 * The log base does not matter: ln(A/10)/ln(50) = log10(A/10)/log10(50).
 */
function interpolateLogArea(area: number, valueAt10: number, valueAt500: number): number {
  if (area <= GCP_AREA_MIN) return valueAt10;
  if (area >= GCP_AREA_MAX) return valueAt500;
  const fraction = Math.log(area / GCP_AREA_MIN) / Math.log(GCP_AREA_MAX / GCP_AREA_MIN);
  return valueAt10 + fraction * (valueAt500 - valueAt10);
}

/**
 * Get wall external pressure coefficients (GCp) for a given zone and
 * effective wind area, ASCE 7-22 Figure 30.3-1. Values are unrounded.
 *
 * @returns { positive: GCp+, negative: GCp- }
 * @throws Error if the zone is not 4 or 5 or the area is not a positive number
 */
export function getGCp(
  effectiveWindArea: number,
  zone: 4 | 5
): { positive: number; negative: number } {
  if (zone !== 4 && zone !== 5) {
    throw new Error(`Wall zone must be 4 or 5 (received ${String(zone)}).`);
  }
  if (!Number.isFinite(effectiveWindArea) || effectiveWindArea <= 0) {
    throw new Error(
      `Effective wind area must be a positive number of square feet (received ${String(effectiveWindArea)}).`
    );
  }

  const negativeEnds =
    zone === 4 ? WALL_GCP_ENDPOINTS.zone4Negative : WALL_GCP_ENDPOINTS.zone5Negative;

  return {
    positive: interpolateLogArea(
      effectiveWindArea,
      WALL_GCP_ENDPOINTS.positive.area10,
      WALL_GCP_ENDPOINTS.positive.area500
    ),
    negative: interpolateLogArea(effectiveWindArea, negativeEnds.area10, negativeEnds.area500),
  };
}

/**
 * Governing C&C design pressures, UNROUNDED, with the Section 30.2.2 minimum.
 *
 * Both ±GCpi load cases are evaluated:
 *   p+ = max[q × (GCp+ + GCpi), q × (GCp+ - GCpi)]
 *   p- = min[q × (GCp- - GCpi), q × (GCp- + GCpi)]
 * then |p| is not taken less than 16 psf in either direction.
 *
 * @param qhKd - Velocity pressure times Kd, psf (see calculateVelocityPressure)
 * @returns Unrounded strength-level pressures and whether the 16 psf minimum governed
 */
export function calculateDesignPressureRaw(
  qhKd: number,
  gcpPositive: number,
  gcpNegative: number,
  gcpi: number = GCPI_ENCLOSED
): {
  positive: number;
  negative: number;
  minimumGoverns: { positive: boolean; negative: boolean };
} {
  const g = Math.abs(gcpi);
  const positiveCalc = Math.max(qhKd * (gcpPositive + g), qhKd * (gcpPositive - g));
  const negativeCalc = Math.min(qhKd * (gcpNegative - g), qhKd * (gcpNegative + g));

  const positive = Math.max(positiveCalc, MIN_CC_DESIGN_PRESSURE_PSF);
  const negative = Math.min(negativeCalc, -MIN_CC_DESIGN_PRESSURE_PSF);

  return {
    positive,
    negative,
    minimumGoverns: {
      positive: positiveCalc < MIN_CC_DESIGN_PRESSURE_PSF,
      negative: negativeCalc > -MIN_CC_DESIGN_PRESSURE_PSF,
    },
  };
}

/**
 * Calculate design wind pressure for C&C per ASCE 7-22 Eq. 30.3-1 and
 * Section 30.2.2, reported to 0.1 psf rounded away from zero.
 *
 * @param qh   - Velocity pressure times Kd in psf (see calculateVelocityPressure)
 * @param gcpPositive - External positive pressure coefficient
 * @param gcpNegative - External negative pressure coefficient
 * @param gcpi - Internal pressure coefficient magnitude (e.g., 0.18 enclosed, 0.55 partially enclosed)
 * @returns Strength-level pressure in psf { positive, negative }
 */
export function calculateDesignPressure(
  qh: number,
  gcpPositive: number,
  gcpNegative: number,
  gcpi: number = GCPI_ENCLOSED
): {
  positive: number;
  negative: number;
  minimumGoverns: { positive: boolean; negative: boolean };
} {
  const raw = calculateDesignPressureRaw(qh, gcpPositive, gcpNegative, gcpi);
  return {
    positive: roundDemand(raw.positive),
    negative: roundDemand(raw.negative),
    minimumGoverns: raw.minimumGoverns,
  };
}

/**
 * Calculate wind load (force) on a component.
 *
 * F = p × A, where A is the TRIBUTARY (loaded) area of the component.
 *
 * The tributary area is not always the effective wind area used to select
 * GCp: the effective wind area may be taken larger than the tributary area
 * (span × span/3 rule) and may be smaller than a whole assembly (one leaf,
 * one panel). Pass the area that actually carries the pressure.
 *
 * @param pressure - Design pressure in psf
 * @param area     - Tributary area in sq ft
 * @returns Force in lbf, rounded to 0.1 lbf away from zero
 */
export function calculateWindLoad(pressure: number, area: number): number {
  return roundDemand(pressure * area);
}
