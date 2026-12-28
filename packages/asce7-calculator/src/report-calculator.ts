// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * ASCE 7-22 Project Report Calculator
 *
 * Full project report generation for multiple openings (windows, doors)
 * AND roof components. Generates a comprehensive calculation report
 * snapshot including all inputs, intermediate factors, and results.
 *
 * Reference: ASCE/SEI 7-22, Chapter 30 (Components and Cladding)
 */

import type { ExposureCategory, RiskCategory } from './types';
import type { RoofType, RoofZone } from './roof-formulas';
import {
  calculateKz,
  calculateVelocityPressure,
  calculateZoneEndWidth,
  getGCp,
  calculateDesignPressureRaw,
  roundDemand,
  ASD_WIND_FACTOR,
  KD_COMPONENTS_CLADDING,
  GCPI_ENCLOSED,
  MIN_CC_DESIGN_PRESSURE_PSF,
} from './formulas';
import {
  calculateRoofPressure,
  getRoofFigure,
  getRoofZonesAbsent,
  roofGCpNoticeApplies,
  ROOF_GCP_NOTICE,
} from './roof-formulas';
import { applyHVHZOverrides, checkJurisdiction } from './hvhz-overrides';
import { INPUT_LIMITS, inRange } from './validations';

// ============================================================
// Types
// ============================================================

/** A single window/door opening in the project */
export interface Opening {
  /** Label like W-1, D-2, SL-3 */
  markId: string;
  /** Type of opening */
  type: 'Window' | 'Door' | 'Sliding Door' | 'Storefront' | 'Fixed Window' | 'Curtain Wall';
  /** Width in inches */
  widthInches: number;
  /** Height in inches */
  heightInches: number;
  /** Floor level (1-based) */
  floorLevel: number;
  /** Wall pressure zone */
  zone: 4 | 5;
  /** Optional manufacturer */
  manufacturer?: string;
  /** Optional model */
  model?: string;
  /** Optional FL Product Approval number */
  flApproval?: string;
  /** Optional Miami-Dade NOA number */
  noaNumber?: string;
}

/** Project-level inputs */
export interface ProjectInput {
  /** Project name/description */
  projectName: string;
  /** Building address */
  address: string;
  /** State abbreviation */
  state: string;
  /** County name (free text; resolved by resolveCounty together with `state`) */
  county: string;
  /**
   * HVHZ selection from the form. May only be true for Broward / Miami-Dade,
   * Florida. In the returned report this field is the RESOLVED status: true
   * only when FBC Section 1620 was actually applied.
   */
  isHVHZ: boolean;
  /** Ultimate wind speed (mph) */
  ultimateWindSpeed: number;
  /** Exposure category */
  exposureCategory: ExposureCategory;
  /** Mean roof height (ft) */
  meanRoofHeight: number;
  /** Building length (ft) */
  buildingLength: number;
  /** Building width (ft) */
  buildingWidth: number;
  /** Risk category (default 2) */
  riskCategory?: RiskCategory;
  /** Topographic factor (default 1.0) */
  topographicFactor?: number;
  /** Ground elevation factor (default 1.0) */
  groundElevationFactor?: number;
  /** Enclosure type */
  enclosureType: 'Enclosed' | 'Partially Enclosed';
  /** All window/door openings */
  openings: Opening[];
  /** Roof info (optional, for roof C&C) */
  roof?: {
    roofType: RoofType;
    /** Effective wind area for roof components (sq ft) */
    effectiveArea: number;
  };
}

/** Result for a single opening */
export interface OpeningResult {
  opening: Opening;
  /** Effective wind area in sq ft (converted from inches) */
  effectiveWindArea: number;
  /** Height used for Kz (floor-adjusted if needed) */
  heightUsed: number;
  /** Kz at the opening's height */
  kz: number;
  /** Velocity pressure at opening height (psf) */
  qz: number;
  /** GCp values used */
  gcpPositive: number;
  gcpNegative: number;
  /** Design pressures (psf), STRENGTH LEVEL, rounded away from zero; negative is signed */
  designPressurePositive: number;
  designPressureNegative: number;
  /** The same pressures on an ASD basis (0.6 × strength level); negative is signed */
  designPressurePositiveASD: number;
  designPressureNegativeASD: number;
}

/** Full project report output */
export interface ProjectReport {
  /** Input snapshot */
  project: ProjectInput;
  /** Date of calculation */
  calculatedAt: string;
  /** ASCE 7-22 version */
  asce7Version: string;
  /** Basis of every pressure in the report other than the explicit ASD fields */
  pressureBasis: 'strength';
  /** Common calculation factors */
  commonFactors: {
    kd: number;
    ke: number;
    kzt: number;
    gcpiPositive: number;
    gcpiNegative: number;
    zoneEndWidth: number;
    /** Kz at mean roof height (interpolated, shown to 4 decimals) */
    kzRoof: number;
    /** qh × Kd at mean roof height, psf (shown to 0.01). ASCE 7-22 qh excludes Kd: see qhExcludingKd */
    qh: number;
    /** qh as defined by ASCE 7-22 Eq. 26.10-1 (Kd not included), psf (shown to 0.01) */
    qhExcludingKd: number;
  };
  /** Results for each opening */
  openingResults: OpeningResult[];
  /**
   * Roof C&C results (if roof info provided). Strength level, signed, to 0.1 psf rounded away from zero and not
   * less than the Section 30.2.2 minimum of 16 psf in either direction.
   * A zone that has no area on this roof (a roof too narrow for it) has no entry: see roofZonesAbsent.
   * Zone 3 is on every roof.
   */
  roofResults?: {
    zone1?: { positive: number; negative: number };
    zone2?: { positive: number; negative: number };
    zone3: { positive: number; negative: number };
  };
  /**
   * The ASCE 7-22 figure behind the roof results, whether its coefficients are verified, and where each roof zone
   * is for this roof type. Zone numbers mean different places on different roof types: print these labels.
   */
  roofFigure?: {
    figure: string;
    verified: boolean;
    zoneLabels: Record<RoofZone, string>;
  };
  /**
   * Roof zones that have no area on this roof. They are left out of roofResults, and a warning says which
   * pressure applies instead. Empty when every zone is on the roof.
   */
  roofZonesAbsent?: RoofZone[];
  /** Any warnings */
  warnings: string[];
}

// ============================================================
// Main Report Generator
// ============================================================

/**
 * Generate a complete project report with all openings calculated.
 *
 * Per ASCE 7-22 Chapter 30 for low-rise C&C (h ≤ 60 ft), uses qh
 * (velocity pressure at mean roof height) for all openings regardless
 * of floor level. For higher buildings, implementations may adjust
 * the height used for Kz based on floor level.
 *
 * @param input - Project input parameters
 * @returns Complete project report with all calculations and results
 */
export function generateReport(input: ProjectInput): ProjectReport {
  const warnings: string[] = [];

  // Runtime validation — reject NaN/Infinity before any calculation
  const numericFields: Array<[string, number]> = [
    ['ultimateWindSpeed', input.ultimateWindSpeed],
    ['meanRoofHeight', input.meanRoofHeight],
    ['buildingLength', input.buildingLength],
    ['buildingWidth', input.buildingWidth],
  ];
  const invalidFields = numericFields.filter(([, v]) => !Number.isFinite(v));
  if (invalidFields.length > 0) {
    const names = invalidFields.map(([n]) => n).join(', ');
    throw new Error(`Invalid numeric input(s): ${names}. All values must be finite numbers.`);
  }

  // Apply defaults
  const riskCategory: RiskCategory = input.riskCategory ?? 2;
  const topographicFactor = input.topographicFactor ?? 1.0;
  const groundElevationFactor = input.groundElevationFactor ?? 1.0;

  // Range validation (Reviews 06 and 07), against the same INPUT_LIMITS that
  // calculate() uses. generateReport() is a public entry point and previously
  // accepted, without any message: wind speeds below any map value, an unknown
  // exposure (NaN pressures), Ke = 0 (zero pressures), Kzt < 1, wall zones other
  // than 4/5 and a non-numeric roof area. All problems are reported together,
  // each as "fieldName: message".
  const problems: string[] = [];
  const span = (l: { min: number; max: number }) => `between ${l.min} and ${l.max}`;
  if (!inRange(input.ultimateWindSpeed, INPUT_LIMITS.windSpeed)) {
    problems.push(`ultimateWindSpeed: Wind speed must be ${span(INPUT_LIMITS.windSpeed)} mph`);
  }
  if (!['B', 'C', 'D'].includes(input.exposureCategory)) {
    problems.push('exposureCategory: Exposure category must be B, C, or D');
  }
  // The upper limit (60 ft) has its own message further down.
  if (input.meanRoofHeight < INPUT_LIMITS.meanRoofHeight.min) {
    problems.push(`meanRoofHeight: Mean roof height must be at least ${INPUT_LIMITS.meanRoofHeight.min} ft`);
  }
  if (!inRange(input.buildingLength, INPUT_LIMITS.buildingDimension)) {
    problems.push(`buildingLength: Building length must be ${span(INPUT_LIMITS.buildingDimension)} ft`);
  }
  if (!inRange(input.buildingWidth, INPUT_LIMITS.buildingDimension)) {
    problems.push(`buildingWidth: Building width must be ${span(INPUT_LIMITS.buildingDimension)} ft`);
  }
  if (![1, 2, 3, 4].includes(riskCategory)) {
    problems.push('riskCategory: Risk category must be 1, 2, 3, or 4');
  }
  if (!inRange(topographicFactor, INPUT_LIMITS.topographicFactor)) {
    problems.push(`topographicFactor: Kzt must be ${span(INPUT_LIMITS.topographicFactor)} (1.0 for flat terrain)`);
  }
  if (!inRange(groundElevationFactor, INPUT_LIMITS.groundElevationFactor)) {
    problems.push(`groundElevationFactor: Ke must be ${span(INPUT_LIMITS.groundElevationFactor)} (1.0 is permitted at all elevations)`);
  }
  if (input.enclosureType !== 'Enclosed' && input.enclosureType !== 'Partially Enclosed') {
    problems.push('enclosureType: Enclosure must be "Enclosed" or "Partially Enclosed"');
  }
  if (typeof input.isHVHZ !== 'boolean') {
    problems.push('isHVHZ: HVHZ selection must be true or false');
  }
  if (typeof input.county !== 'string' || input.county.trim().length === 0) {
    problems.push('county: County is required');
  }
  if (!Array.isArray(input.openings)) {
    problems.push('openings: Openings must be a list');
  }
  // The wording names both the field (Review 07) and "roof effective wind area" (Review 08), so a caller
  // matching on either still finds it. Review 08's own check further down stays as a second line of defence.
  if (input.roof && (!Number.isFinite(input.roof.effectiveArea) || input.roof.effectiveArea <= 0)) {
    problems.push('roof.effectiveArea (roof effective wind area) must be a positive number of square feet');
  }
  if (problems.length > 0) {
    throw new Error(`Invalid input: ${problems.join('; ')}.`);
  }

  // Validate each opening has finite dimensions and a wall zone
  for (const opening of input.openings) {
    if (!Number.isFinite(opening.widthInches) || !Number.isFinite(opening.heightInches) || opening.widthInches <= 0 || opening.heightInches <= 0) {
      throw new Error(`Opening "${opening.markId}" has invalid dimensions. Width and height must be positive numbers.`);
    }
    if (opening.zone !== 4 && opening.zone !== 5) {
      throw new Error(`Opening "${opening.markId}" has wall zone "${String(opening.zone)}". Wall zones are 4 (interior) and 5 (end zone).`);
    }
  }

  let ultimateWindSpeed = input.ultimateWindSpeed;
  let exposureCategory = input.exposureCategory;

  // Jurisdiction — resolved from county + state, fail-closed.
  //   * Florida: the county must be one of the 67 counties.
  //   * The HVHZ selection is only valid for Broward / Miami-Dade, Florida.
  //   * Outside Florida a county named "Dade" or "Miami" is NOT the HVHZ.
  const { resolution: jurisdiction, error: jurisdictionError } = checkJurisdiction(
    input.county,
    input.isHVHZ,
    input.state
  );
  if (jurisdictionError) {
    throw new Error(jurisdictionError);
  }
  const hvhzApplies = jurisdiction.status === 'hvhz';
  const resolvedCounty =
    jurisdiction.status === 'hvhz' || jurisdiction.status === 'florida-non-hvhz'
      ? jurisdiction.county
      : input.county.trim();

  if (hvhzApplies && !input.isHVHZ) {
    warnings.push(
      `HVHZ Auto-Detected: ${input.county} is a High-Velocity Hurricane Zone. FBC 2023 overrides have been applied automatically.`
    );
  }

  // Apply HVHZ overrides when the county resolves to Broward / Miami-Dade
  if (hvhzApplies) {
    const hvhzResult = applyHVHZOverrides(
      resolvedCounty,
      ultimateWindSpeed,
      exposureCategory,
      riskCategory,
      'FL'
    );
    ultimateWindSpeed = hvhzResult.windSpeed;
    exposureCategory = hvhzResult.exposureCategory;
    warnings.push(...hvhzResult.warnings);
  } else if (riskCategory !== 2) {
    warnings.push(
      `Risk Category ${riskCategory}: the wind speed (${ultimateWindSpeed} mph) is used exactly as entered. Each Risk Category has its own wind speed map; confirm that ${ultimateWindSpeed} mph was read for Risk Category ${riskCategory}, not Risk Category II.`
    );
  }

  // Kzt advisory warning
  if (topographicFactor > 1.0) {
    warnings.push(
      `Topographic factor Kzt = ${topographicFactor}. Per ASCE 7-22 Section 26.8, Kzt must be calculated using the procedure in Chapter 26 for buildings on hills, ridges, or escarpments. Verify this value per Figure 26.8-1.`
    );
  }

  // Mean roof height hard limit — Chapter 30 Part 1 is only valid for h ≤ 60 ft
  if (input.meanRoofHeight > 60) {
    throw new Error(
      `Mean roof height (${input.meanRoofHeight} ft) exceeds the 60 ft limit for ASCE 7-22 Chapter 30 Part 1 (low-rise C&C). Buildings taller than 60 ft require Part 2 methods (Section 30.4) and a licensed PE seal. Contact info@oasisengineering.com for a sealed engineering package.`
    );
  }

  // Calculate common factors (once, used for all openings and roof). Unrounded.
  const kzRoof = calculateKz(input.meanRoofHeight, exposureCategory);
  // qh here is the product qh × Kd (see formulas.ts)
  const qh = calculateVelocityPressure(
    kzRoof,
    topographicFactor,
    ultimateWindSpeed,
    KD_COMPONENTS_CLADDING,
    groundElevationFactor
  );
  const zoneEndWidth = calculateZoneEndWidth(
    input.buildingLength,
    input.buildingWidth,
    input.meanRoofHeight
  );

  // Determine GCpi based on enclosure type
  const gcpiPositive = input.enclosureType === 'Enclosed' ? GCPI_ENCLOSED : 0.55;
  const gcpiNegative = input.enclosureType === 'Enclosed' ? -GCPI_ENCLOSED : -0.55;

  // Calculate each opening
  const minimumGoverned: string[] = [];
  const openingResults: OpeningResult[] = input.openings.map((opening) => {
    // Convert dimensions from inches to feet, compute effective wind area (sq ft)
    const widthFt = opening.widthInches / 12;
    const heightFt = opening.heightInches / 12;
    const effectiveWindArea = widthFt * heightFt;

    // For low-rise C&C (h <= 60 ft), use mean roof height for all openings
    const heightUsed = input.meanRoofHeight;

    // Get GCp from Figure 30.3-1 (unrounded)
    const gcpValues = getGCp(effectiveWindArea, opening.zone);

    // Design pressures: both ±GCpi cases, Section 30.2.2 minimum, unrounded
    const raw = calculateDesignPressureRaw(qh, gcpValues.positive, gcpValues.negative, gcpiPositive);
    if (raw.minimumGoverns.positive || raw.minimumGoverns.negative) {
      minimumGoverned.push(opening.markId);
    }

    return {
      opening,
      effectiveWindArea: Math.round(effectiveWindArea * 100) / 100,
      heightUsed,
      kz: Math.round(kzRoof * 10000) / 10000,
      qz: Math.round(qh * 100) / 100,
      gcpPositive: Math.round(gcpValues.positive * 1000) / 1000,
      gcpNegative: Math.round(gcpValues.negative * 1000) / 1000,
      designPressurePositive: roundDemand(raw.positive),
      designPressureNegative: roundDemand(raw.negative),
      designPressurePositiveASD: roundDemand(ASD_WIND_FACTOR * raw.positive),
      designPressureNegativeASD: roundDemand(ASD_WIND_FACTOR * raw.negative),
    };
  });

  if (minimumGoverned.length > 0) {
    warnings.push(
      `Minimum design pressure governs for ${minimumGoverned.join(', ')}: ASCE 7-22 Section 30.2.2 requires not less than ${MIN_CC_DESIGN_PRESSURE_PSF} psf in either direction.`
    );
  }

  // Calculate roof pressures if roof info is provided
  let roofResults: ProjectReport['roofResults'] | undefined;
  let roofFigure: ProjectReport['roofFigure'] | undefined;
  let roofZonesAbsent: RoofZone[] | undefined;
  if (input.roof) {
    if (!Number.isFinite(input.roof.effectiveArea) || input.roof.effectiveArea <= 0) {
      throw new Error('Roof effective wind area must be a positive number.');
    }
    const figure = getRoofFigure(input.roof.roofType);
    roofFigure = { figure: figure.figure, verified: figure.verified, zoneLabels: figure.zoneLabels };
    if (!figure.verified) {
      warnings.push(
        `Roof pressures for "${input.roof.roofType}" use coefficients that have not been verified against ASCE 7-22 ${figure.figure}. No reduction for effective wind area is taken. A licensed engineer must confirm them before they are used.`
      );
    }
    // Review 07 printed ROOF_GCP_NOTICE with every roof result, and a second "UNVERIFIED" warning for the monoslope
    // types. After Review 08 the warning above covers the unverified types, and the notice is printed only where
    // roof-formulas.ts stops the area reduction early (Figs. 30.3-2B and 2E above 100 sq ft).
    if (roofGCpNoticeApplies(input.roof.roofType, input.roof.effectiveArea)) {
      warnings.push(ROOF_GCP_NOTICE);
    }

    // Zones that have no area on a roof this narrow. Zone 1 is the lowest uplift, so reporting it for a roof
    // that has no Zone 1 understates the load everywhere on that roof.
    roofZonesAbsent = getRoofZonesAbsent(
      input.roof.roofType,
      input.buildingLength,
      input.buildingWidth,
      input.meanRoofHeight,
      zoneEndWidth
    );
    if (roofZonesAbsent.length > 0) {
      const least = Math.min(input.buildingLength, input.buildingWidth);
      const longest = Math.max(input.buildingLength, input.buildingWidth);
      const ft = (v: number) => `${Math.round(v * 10) / 10} ft`;
      const h = input.meanRoofHeight;
      const allZone3 = roofZonesAbsent.includes(2);
      let why: string;
      if (figure.layout === 'lowslope') {
        why = allZone3
          ? `this roof is ${ft(least)} by ${ft(longest)}, not wider than 0.4h = ${ft(0.4 * h)} and not longer than 1.2h = ${ft(1.2 * h)}, so the Zone 3 corner zones of ${figure.figure} cover all of it`
          : `this roof is ${ft(least)} wide, which is not more than 1.2h = ${ft(1.2 * h)}, so the 0.6h-wide Zone 2 edge strips of ${figure.figure} meet and there is no Zone 1 on it`;
      } else {
        why = allZone3
          ? `this roof is ${ft(least)} wide, which is not more than 2a = ${ft(2 * zoneEndWidth)}, so the Zone 3 eave strips of ${figure.figure} cover all of it`
          : `this roof is ${ft(least)} wide, which is not more than 4a = ${ft(4 * zoneEndWidth)}, so the Zone 3 eave strips and the Zone 2 bands along the hips and ridge of ${figure.figure} cover all of it and there is no Zone 1 on it`;
      }
      warnings.push(
        `Roof zones: ${why}. ` +
          (allZone3
            ? 'Use the Zone 3 pressure everywhere on this roof. No Zone 1 or Zone 2 pressure is reported.'
            : 'The least uplift anywhere on this roof is the Zone 2 value. No Zone 1 pressure is reported.')
      );
    }

    const roofPressures = calculateRoofPressure({
      qh,
      effectiveWindArea: input.roof.effectiveArea,
      roofType: input.roof.roofType,
      enclosureType: input.enclosureType,
    });

    roofResults = {
      zone3: {
        positive: roofPressures.zone3.positive,
        negative: roofPressures.zone3.negative,
      },
    };
    if (!roofZonesAbsent.includes(1)) {
      roofResults.zone1 = {
        positive: roofPressures.zone1.positive,
        negative: roofPressures.zone1.negative,
      };
    }
    if (!roofZonesAbsent.includes(2)) {
      roofResults.zone2 = {
        positive: roofPressures.zone2.positive,
        negative: roofPressures.zone2.negative,
      };
    }
  }

  // Compile the complete report
  const report: ProjectReport = {
    project: {
      ...input,
      riskCategory,
      topographicFactor,
      groundElevationFactor,
      // Canonical county name when it resolved to a Florida county.
      county: resolvedCounty,
      // Values actually used. isHVHZ is the RESOLVED status: true only when FBC
      // Section 1620 was applied, so the printed "(HVHZ)" label always agrees
      // with the wind speed and exposure.
      ultimateWindSpeed,
      exposureCategory,
      isHVHZ: hvhzApplies,
    },
    calculatedAt: new Date().toISOString(),
    asce7Version: 'ASCE 7-22',
    pressureBasis: 'strength',
    commonFactors: {
      kd: KD_COMPONENTS_CLADDING,
      ke: groundElevationFactor,
      kzt: topographicFactor,
      gcpiPositive,
      gcpiNegative,
      zoneEndWidth,
      kzRoof: Math.round(kzRoof * 10000) / 10000,
      qh: Math.round(qh * 100) / 100,
      qhExcludingKd: Math.round((qh / KD_COMPONENTS_CLADDING) * 100) / 100,
    },
    openingResults,
    roofResults,
    roofFigure,
    roofZonesAbsent,
    warnings,
  };

  return report;
}
