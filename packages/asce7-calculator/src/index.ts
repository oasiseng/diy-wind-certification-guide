// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * @oasis/asce7-calculator
 *
 * ASCE 7-22 Wind Pressure Calculator for Components and Cladding.
 * Pure TypeScript, zero dependencies.
 *
 * @example
 * ```typescript
 * import { calculate, compareProduct } from '@oasis/asce7-calculator';
 *
 * const result = calculate({
 *   county: 'Broward',
 *   isHVHZ: true,
 *   ultimateWindSpeed: 170,
 *   exposureCategory: 'C',
 *   meanRoofHeight: 12,
 *   buildingLength: 50,
 *   buildingWidth: 50,
 *   effectiveWindArea: 20,
 * });
 *
 * // Strength-level (LRFD) pressures; criticalPressure.negative is a MAGNITUDE
 * console.log(result.criticalPressure);    // { positive: 60.3, negative: 78.8 }
 * console.log(result.criticalPressureASD); // { positive: 36.2, negative: 47.3 }  (0.6 ×)
 * console.log(result.zone5.negative);      // -78.8 (signed)
 *
 * const comparison = compareProduct(result, {
 *   name: 'MasterCraft Impact Door',
 *   ratedPositive: 55,
 *   ratedNegative: 90,
 *   ratingBasis: 'asd', // basis of the approval's design pressures; confirm on the document
 * });
 *
 * console.log(comparison.overallPass); // true (55 ≥ 36.2 and 90 ≥ 47.3 on an ASD basis)
 * ```
 *
 * @packageDocumentation
 */

// Main calculator functions
export { calculate, compareProduct } from './calculator';

// Individual formulas (for advanced users / LLM integration)
export {
  calculateKz,
  calculateVelocityPressure,
  calculateZoneEndWidth,
  getGCp,
  calculateDesignPressure,
  calculateDesignPressureRaw,
  calculateWindLoad,
  roundDemand,
  KD_COMPONENTS_CLADDING,
  KE_SEA_LEVEL,
  GCPI_ENCLOSED,
  MIN_CC_DESIGN_PRESSURE_PSF,
  ASD_WIND_FACTOR,
} from './formulas';

// Roof C&C formulas
export {
  getRoofGCp,
  getRoofFigure,
  getRoofZonesAbsent,
  calculateRoofPressure,
  getRoofAreaLimit,
  roofGCpNoticeApplies,
  ROOF_AREA_REDUCTION,
  ROOF_GCP_NOTICE,
  ROOF_GCP_UNVERIFIED,
} from './roof-formulas';
export type { RoofZone, RoofType, RoofLayout, RoofAreaReduction } from './roof-formulas';

// Report generator
export { generateReport } from './report-calculator';
export type {
  Opening,
  ProjectInput,
  OpeningResult,
  ProjectReport,
} from './report-calculator';

// HVHZ overrides and jurisdiction resolution
export {
  isHVHZCounty,
  getHVHZConfig,
  applyHVHZOverrides,
  resolveHVHZ,
  normalizeCounty,
  normalizeState,
  resolveCounty,
  checkJurisdiction,
  HVHZ_COUNTIES,
  FLORIDA_COUNTIES,
} from './hvhz-overrides';
export type { HVHZCountyConfig, HVHZResolution, CountyResolution } from './hvhz-overrides';

// Validation
export { validateInput, INPUT_LIMITS } from './validations';

// All types
export type {
  CalculatorInput,
  CalculatorOutput,
  ZonePressure,
  IntermediateValues,
  ExposureCategory,
  RiskCategory,
  WindZone,
  ProductRating,
  ProductComparison,
  ValidationError,
  CountyInfo,
} from './types';
