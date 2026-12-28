// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * Input Validation for ASCE 7-22 Calculator
 *
 * Validates all input parameters against reasonable engineering bounds.
 */

import type { CalculatorInput, ValidationError } from './types';
import { checkJurisdiction, hvhzSelectionError } from './hvhz-overrides';

/**
 * Shared numeric bounds. generateReport() applies the same bounds as
 * calculate() (Review 06: the report path previously accepted 0 mph,
 * Kzt < 1 and an exposure of "A" without error).
 */
export const INPUT_LIMITS = {
  /** Accepted range for a user-entered basic wind speed, mph. */
  windSpeed: { min: 85, max: 300 },
  /** Chapter 30 Part 1 (h <= 60 ft). */
  meanRoofHeight: { min: 5, max: 60 },
  buildingDimension: { min: 5, max: 1000 },
  effectiveWindArea: { min: 1, max: 1000 },
  /** Kzt is never less than 1.0. */
  topographicFactor: { min: 1.0, max: 3.0 },
  /**
   * Ke: 1.0 is always permitted; values below 1.0 reduce pressure for
   * ground elevation. The lower bound is a sanity limit, not a code value
   * (PE REVIEW: confirm against ASCE 7-22 Table 26.9-1 for the project).
   */
  groundElevationFactor: { min: 0.5, max: 1.0 },
} as const;

/** True when value is a finite number inside [min, max]. */
export function inRange(value: unknown, limits: { min: number; max: number }): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= limits.min && value <= limits.max;
}

/**
 * Validate calculator inputs and return any errors.
 * Returns an empty array if all inputs are valid.
 */
export function validateInput(input: CalculatorInput): ValidationError[] {
  const errors: ValidationError[] = [];

  // Wind speed: ASCE 7-22 maps range from ~95 mph to ~200+ mph for Risk Cat II
  if (!inRange(input.ultimateWindSpeed, INPUT_LIMITS.windSpeed)) {
    errors.push({
      field: 'ultimateWindSpeed',
      message:
        'Ultimate wind speed must be between 85 and 300 mph. Check the ASCE 7 Hazard Tool for your location.',
      value: input.ultimateWindSpeed,
    });
  }

  // Exposure category
  if (!['B', 'C', 'D'].includes(input.exposureCategory)) {
    errors.push({
      field: 'exposureCategory',
      message: 'Exposure category must be B, C, or D.',
      value: input.exposureCategory,
    });
  }

  // Mean roof height: Part 1 C&C (Figure 30.3-1) is limited to h ≤ 60 ft.
  // Buildings taller than 60 ft require Part 2 (Section 30.4, Eq. 30.4-1) and a PE seal.
  if (!inRange(input.meanRoofHeight, INPUT_LIMITS.meanRoofHeight)) {
    errors.push({
      field: 'meanRoofHeight',
      message:
        'Mean roof height must be between 5 and 60 feet. This calculator uses ASCE 7-22 Chapter 30 Part 1 (low-rise buildings, h ≤ 60 ft). Buildings taller than 60 ft require Part 2 methods (Section 30.4) and a PE seal.',
      value: input.meanRoofHeight,
    });
  }

  // Building dimensions
  if (!inRange(input.buildingLength, INPUT_LIMITS.buildingDimension)) {
    errors.push({
      field: 'buildingLength',
      message: 'Building length must be between 5 and 1000 feet.',
      value: input.buildingLength,
    });
  }

  if (!inRange(input.buildingWidth, INPUT_LIMITS.buildingDimension)) {
    errors.push({
      field: 'buildingWidth',
      message: 'Building width must be between 5 and 1000 feet.',
      value: input.buildingWidth,
    });
  }

  // Effective wind area
  if (!inRange(input.effectiveWindArea, INPUT_LIMITS.effectiveWindArea)) {
    errors.push({
      field: 'effectiveWindArea',
      message:
        'Effective wind area must be between 1 and 1000 sq ft. For doors/windows, this is width × height.',
      value: input.effectiveWindArea,
    });
  }

  // Tributary (loaded) area — optional; used only to convert pressure to force
  if (
    input.tributaryArea !== undefined &&
    (!Number.isFinite(input.tributaryArea) ||
      input.tributaryArea <= 0 ||
      input.tributaryArea > 5000)
  ) {
    errors.push({
      field: 'tributaryArea',
      message:
        'Tributary area, when given, must be greater than 0 and not more than 5000 sq ft. It is the area that carries the pressure and is used only for the load in lbf.',
      value: input.tributaryArea,
    });
  }

  // Topographic factor
  const kzt = input.topographicFactor ?? 1.0;
  if (!inRange(kzt, INPUT_LIMITS.topographicFactor)) {
    errors.push({
      field: 'topographicFactor',
      message:
        'Topographic factor (Kzt) must be between 1.0 and 3.0. Use 1.0 for flat terrain.',
      value: kzt,
    });
  }

  // Risk category
  const rc = input.riskCategory ?? 2;
  if (![1, 2, 3, 4].includes(rc)) {
    errors.push({
      field: 'riskCategory',
      message: 'Risk category must be 1, 2, 3, or 4.',
      value: rc,
    });
  }

  // HVHZ selection must be a boolean. A string such as "false" is truthy and
  // would otherwise be read as an explicit HVHZ selection.
  const flagOk = typeof input.isHVHZ === 'boolean';
  if (!flagOk) {
    errors.push({
      field: 'isHVHZ',
      message: 'isHVHZ must be true or false (a JSON boolean).',
      value: input.isHVHZ,
    });
  }

  // County: must be present AND resolve to a Florida county, and the HVHZ flag
  // must agree with it. An unresolved county is a blocking error: it used to be
  // treated silently as "not HVHZ". When HVHZ was selected as well, both fields
  // are reported, because either one can be the entry that is wrong.
  if (typeof input.county !== 'string' || input.county.trim().length === 0) {
    errors.push({
      field: 'county',
      message: 'County is required.',
      value: input.county,
    });
  } else {
    const flag = flagOk && input.isHVHZ;
    const { resolution, error } = checkJurisdiction(input.county, flag);
    if (error) {
      const countyUnresolved =
        resolution.status === 'ambiguous' || resolution.status === 'unrecognized';
      if (countyUnresolved) {
        errors.push({ field: 'county', message: resolution.reason, value: input.county });
      }
      if (flag) {
        errors.push({
          field: 'isHVHZ',
          message: countyUnresolved ? hvhzSelectionError(input.county) : error,
          value: input.isHVHZ,
        });
      } else if (!countyUnresolved) {
        errors.push({ field: 'county', message: error, value: input.county });
      }
    } else if (resolution.status === 'outside-florida') {
      // This calculator has no state field, so a county of another state is an entry it cannot serve
      errors.push({
        field: 'county',
        message: `"${input.county.trim()}" is in ${resolution.state}. This calculator covers Florida counties only.`,
        value: input.county,
      });
    }
  }

  return errors;
}
