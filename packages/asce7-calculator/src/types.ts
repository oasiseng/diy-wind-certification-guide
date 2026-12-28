// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * ASCE 7-22 Wind Pressure Calculator Types
 *
 * These types define the inputs and outputs for ASCE 7-22 Chapter 30
 * Components and Cladding (C&C) wind pressure calculations.
 *
 * Reference: ASCE/SEI 7-22, Minimum Design Loads and Associated Criteria
 * for Buildings and Other Structures
 */

/** Exposure categories per ASCE 7-22 Section 26.7 */
export type ExposureCategory = 'B' | 'C' | 'D';

/** Risk categories per ASCE 7-22 Table 1.5-1 */
export type RiskCategory = 1 | 2 | 3 | 4;

/** Wind pressure zones for C&C per ASCE 7-22 Figure 30.3-1 */
export type WindZone = 4 | 5;

/** Florida county identifiers */
export interface CountyInfo {
  name: string;
  isHVHZ: boolean;
  state: string;
}

/**
 * Calculator Input
 *
 * All parameters needed to calculate wind pressures on
 * components and cladding (doors, windows, panels).
 */
export interface CalculatorInput {
  /** Florida county name (e.g., "Broward", "Miami-Dade") */
  county: string;

  /** Whether location is in a High-Velocity Hurricane Zone */
  isHVHZ: boolean;

  /** Ultimate wind speed (Vult) in mph per ASCE 7-22 Figure 26.5-1 */
  ultimateWindSpeed: number;

  /** Exposure category per ASCE 7-22 Section 26.7 */
  exposureCategory: ExposureCategory;

  /** Mean roof height in feet */
  meanRoofHeight: number;

  /** Building length in feet (longest horizontal dimension) */
  buildingLength: number;

  /** Building width in feet (shortest horizontal dimension) */
  buildingWidth: number;

  /**
   * Effective wind area in square feet. Used ONLY to select GCp
   * (ASCE 7-22 Section 26.2 definition). For a single door or window this is
   * normally width × height.
   */
  effectiveWindArea: number;

  /**
   * Tributary (loaded) area in square feet used to convert pressure to force.
   * Optional; defaults to effectiveWindArea. Provide it whenever the two
   * differ, e.g. the effective wind area was entered conservatively small, is
   * one leaf/panel of a larger assembly, or was increased by the
   * span × span/3 rule.
   */
  tributaryArea?: number;

  /**
   * Topographic factor per ASCE 7-22 Section 26.8.
   * Default: 1.0 (flat terrain). Values > 1.0 for hills, ridges, escarpments.
   */
  topographicFactor?: number;

  /** Risk category per ASCE 7-22 Table 1.5-1. Default: 2 (residential) */
  riskCategory?: RiskCategory;

  /** Project address (optional, for record-keeping) */
  address?: string;
}

/**
 * Wind pressure results for a single zone.
 *
 * `positive` / `negative` are STRENGTH-LEVEL (LRFD) pressures from the
 * ultimate wind speed, reported to 0.1 psf rounded away from zero, with the
 * ASCE 7-22 Section 30.2.2 minimum (16 psf) applied. `negative` is signed.
 */
export interface ZonePressure {
  /** Positive (inward) pressure in psf, strength level */
  positive: number;

  /** Negative (outward/suction) pressure in psf, strength level, SIGNED (≤ 0) */
  negative: number;

  /**
   * The same pressures on an allowable-stress (ASD) basis: 0.6 × strength
   * level, rounded away from zero. `negative` is signed.
   */
  asd: {
    positive: number;
    negative: number;
  };

  /** Wind loads in pounds-force: strength-level pressure × CalculatorOutput.loadArea */
  loads: {
    /** Positive load in lbf */
    positive: number;
    /** Negative load in lbf (signed) */
    negative: number;
  };
}

/** Intermediate calculation values (for transparency/debugging) */
export interface IntermediateValues {
  /**
   * Zone end width 'a' in feet.
   * Per ASCE 7-22: a = min(0.1 × least horizontal dimension, 0.4 × h)
   * but not less than 4% of least dimension or 3 ft.
   */
  zoneEndWidth: number;

  /**
   * Velocity pressure at mean roof height MULTIPLIED BY Kd (qh × Kd) in psf,
   * shown to 0.01 psf. ASCE 7-22 Eq. 26.10-1 defines qh without Kd; see
   * velocityPressureExcludingKd for that quantity.
   */
  velocityPressure: number;

  /** qh exactly as defined by ASCE 7-22 Eq. 26.10-1 (Kd not included), psf, shown to 0.01 psf */
  velocityPressureExcludingKd: number;

  /** Velocity pressure exposure coefficient at mean roof height (interpolated, shown to 4 decimals) */
  exposureCoefficient: number;

  /** Wind directionality factor (Kd) */
  directionalityFactor: number;

  /** Ground elevation factor (Ke) */
  groundElevationFactor: number;
}

/**
 * Calculator Output
 *
 * Complete results including zone pressures, intermediate values,
 * critical pressures for product selection, and any warnings.
 */
export interface CalculatorOutput {
  /**
   * Parameters actually USED in the calculation. Where FBC HVHZ provisions
   * apply, ultimateWindSpeed, exposureCategory and isHVHZ are the adjusted
   * values, not the request. See enteredInput for the request as received.
   */
  input: CalculatorInput;

  /** The request exactly as received, before any HVHZ adjustment or defaults */
  enteredInput: CalculatorInput;

  /** Intermediate calculation values */
  intermediate: IntermediateValues;

  /** Zone 4 (interior) pressures and loads */
  zone4: ZonePressure;

  /** Zone 5 (corner/edge) pressures and loads */
  zone5: ZonePressure;

  /**
   * Critical pressures for product selection.
   * Products must meet or exceed these values.
   */
  criticalPressure: {
    /** Maximum positive pressure (psf, strength level) across all zones */
    positive: number;
    /**
     * Maximum negative (suction) pressure across all zones as a MAGNITUDE
     * (a positive number), unlike zone4.negative / zone5.negative which are signed.
     */
    negative: number;
  };

  /** criticalPressure on an ASD basis (0.6 × strength level). `negative` is a magnitude. */
  criticalPressureASD: {
    positive: number;
    negative: number;
  };

  /** Basis of every pressure in this output other than the explicit ASD fields */
  pressureBasis: 'strength';

  /** Area in sq ft used for `loads` (tributaryArea if given, otherwise effectiveWindArea) */
  loadArea: number;

  /** ASCE 7 version used */
  asce7Version: string;

  /** Florida Building Code version applied */
  floridaBuildingCodeVersion: string;

  /** ISO timestamp of calculation */
  calculatedAt: string;

  /** Any warnings or advisory messages */
  warnings: string[];
}

/** Product comparison input */
export interface ProductRating {
  /** Product name/description */
  name: string;

  /** Florida Product Approval number (e.g., "FL12345-R2") */
  approvalNumber?: string;

  /** Manufacturer name */
  manufacturer?: string;

  /** Rated positive (inward) pressure in psf */
  ratedPositive: number;

  /**
   * Rated negative (outward/suction) pressure in psf. Enter the magnitude as a
   * positive number; a negative value (e.g. -65 as printed on an approval) is
   * interpreted as its magnitude and reported in the warnings.
   */
  ratedNegative: number;

  /**
   * Basis of the rated pressures.
   *  - 'asd':      allowable-stress design pressures (the usual basis of Florida
   *                Product Approval / NOA design pressure ratings). Compared with
   *                0.6 × the strength-level demand.
   *  - 'strength': ultimate / strength-level ratings. Compared with the
   *                strength-level demand.
   *  - omitted:    compared with the strength-level demand (conservative) and a
   *                warning states the assumption.
   */
  ratingBasis?: 'asd' | 'strength';

  /** Whether product is NOA (Notice of Acceptance) approved for HVHZ */
  isHVHZApproved?: boolean;
}

/** Product comparison result */
export interface ProductComparison {
  product: ProductRating;
  /**
   * Required pressures on the basis used for the comparison (see `basis`),
   * governing zone. `negative` is a magnitude.
   */
  requiredPressure: {
    positive: number;
    negative: number;
  };
  /** Basis on which rating and demand were compared */
  basis: 'asd' | 'strength';
  /** True when the product did not state a rating basis and 'strength' was assumed */
  basisAssumed: boolean;
  zone4: {
    positivePass: boolean;
    negativePass: boolean;
  };
  zone5: {
    positivePass: boolean;
    negativePass: boolean;
  };
  overallPass: boolean;
  margin: {
    /** Margin in psf (positive = excess capacity, negative = deficient) */
    positive: number;
    negative: number;
  };
  warnings: string[];
}

/** Validation error for input checking */
export interface ValidationError {
  field: string;
  message: string;
  value?: unknown;
}
