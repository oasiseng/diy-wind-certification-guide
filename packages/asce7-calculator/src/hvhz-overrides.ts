// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * HVHZ (High-Velocity Hurricane Zone) Overrides
 *
 * Florida Building Code, Building, 8th Edition (2023):
 *   - Section 202 definition: the HVHZ consists of Broward and (Miami-)Dade
 *     counties. No other county, and no part of any other county, is HVHZ.
 *   - Section 1620.2: wind velocity (3-second gust) by county and Risk Category.
 *   - Section 1620.3: Exposure Category C unless Exposure Category D applies.
 *
 * These overrides supersede user-entered / ASCE 7 Hazard Tool values when
 * the FBC values are higher.
 *
 * Review 06 change: jurisdiction is now RESOLVED, not string-matched.
 * An unrecognised county string no longer falls through silently as
 * "not HVHZ" (previously "Miami-Dade County, FL" skipped Section 1620).
 * Callers must treat `ambiguous` / `unrecognized` as a blocking error.
 */

import type { ExposureCategory, RiskCategory } from './types';

/** HVHZ county configuration */
export interface HVHZCountyConfig {
  /** County name */
  county: string;
  /** Whether this is an HVHZ jurisdiction */
  isHVHZ: boolean;
  /** Wind speeds by risk category (mph), per FBC 2023 Section 1620.2 */
  minimumWindSpeeds: Record<RiskCategory, number>;
  /** Minimum exposure category per FBC 2023 Section 1620.3 */
  minimumExposureCategory: ExposureCategory;
  /** Additional notes */
  notes: string;
}

/**
 * HVHZ county configurations per FBC 2023, Section 1620.2 / 1620.3.
 * Verified against the published 8th Edition (2023) text during Review 06.
 */
export const HVHZ_COUNTIES: Record<string, HVHZCountyConfig> = {
  'Miami-Dade': {
    county: 'Miami-Dade',
    isHVHZ: true,
    minimumWindSpeeds: {
      1: 165,
      2: 175,
      3: 186,
      4: 195,
    },
    minimumExposureCategory: 'C',
    notes:
      'FBC 2023 Section 1620.2. All structures in Miami-Dade require NOA (Notice of Acceptance) approved products. DIY submissions typically require sealed engineering.',
  },
  'Broward': {
    county: 'Broward',
    isHVHZ: true,
    minimumWindSpeeds: {
      1: 156,
      2: 170,
      3: 180,
      4: 185,
    },
    minimumExposureCategory: 'C',
    notes:
      'FBC 2023 Section 1620.2. Broward County HVHZ rules apply. Products must meet Miami-Dade NOA or Florida Product Approval with HVHZ compliance. DIY submissions may require sealed engineering.',
  },
};

/** Canonical names of the 67 Florida counties. */
export const FLORIDA_COUNTIES: readonly string[] = [
  'Alachua', 'Baker', 'Bay', 'Bradford', 'Brevard', 'Broward', 'Calhoun',
  'Charlotte', 'Citrus', 'Clay', 'Collier', 'Columbia', 'DeSoto', 'Dixie',
  'Duval', 'Escambia', 'Flagler', 'Franklin', 'Gadsden', 'Gilchrist',
  'Glades', 'Gulf', 'Hamilton', 'Hardee', 'Hendry', 'Hernando', 'Highlands',
  'Hillsborough', 'Holmes', 'Indian River', 'Jackson', 'Jefferson',
  'Lafayette', 'Lake', 'Lee', 'Leon', 'Levy', 'Liberty', 'Madison',
  'Manatee', 'Marion', 'Martin', 'Miami-Dade', 'Monroe', 'Nassau',
  'Okaloosa', 'Okeechobee', 'Orange', 'Osceola', 'Palm Beach', 'Pasco',
  'Pinellas', 'Polk', 'Putnam', 'St. Johns', 'St. Lucie', 'Santa Rosa',
  'Sarasota', 'Seminole', 'Sumter', 'Suwannee', 'Taylor', 'Union',
  'Volusia', 'Wakulla', 'Walton', 'Washington',
];

/** Letters-only lookup key: "St. Johns" / "Saint Johns" -> "stjohns". */
function countyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bsaint\b/g, 'st')
    .replace(/[^a-z]/g, '');
}

const FLORIDA_COUNTY_BY_KEY: Record<string, string> = (() => {
  const map: Record<string, string> = Object.create(null);
  for (const name of FLORIDA_COUNTIES) map[countyKey(name)] = name;
  // Legacy aliases kept for backward compatibility with existing callers.
  // "Dade" is the pre-1997 county name used by FBC Section 202 itself.
  map['dade'] = 'Miami-Dade';
  // "Miami" is a city, not a county; it has always been accepted here as an
  // alias and lies wholly inside Miami-Dade County.
  map['miami'] = 'Miami-Dade';
  return map;
})();

/** US state / territory names and postal codes -> postal code. */
const US_STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', fla: 'FL',
  georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN',
  iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME',
  maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE',
  nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM',
  'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX',
  utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'district of columbia': 'DC', 'puerto rico': 'PR', guam: 'GU',
  'american samoa': 'AS', 'virgin islands': 'VI',
  'us virgin islands': 'VI', 'northern mariana islands': 'MP',
};
const US_STATE_CODES = new Set(Object.values(US_STATES));

/** Normalise a state name or postal code to a postal code, or null. */
export function normalizeState(state: string | null | undefined): string | null {
  if (state == null) return null;
  const s = String(state).trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  if (!s) return null;
  if (Object.hasOwn(US_STATES, s)) return US_STATES[s];
  const upper = s.toUpperCase();
  return US_STATE_CODES.has(upper) ? upper : null;
}

/** Result of resolving a free-text county (and optional state). */
export type CountyResolution =
  /** Broward or Miami-Dade County, Florida — FBC Section 1620 applies. */
  | { status: 'hvhz'; county: 'Miami-Dade' | 'Broward'; state: 'FL'; config: HVHZCountyConfig }
  /** A Florida county that is not in the HVHZ. */
  | { status: 'florida-non-hvhz'; county: string; state: 'FL' }
  /** Not in Florida — the HVHZ does not exist outside Florida. */
  | { status: 'outside-florida'; county: string; state: string }
  /** Mentions an HVHZ county but is not a county name (e.g. "Miami Beach"). */
  | { status: 'ambiguous'; reason: string }
  /** Not a Florida county name; HVHZ status cannot be determined. */
  | { status: 'unrecognized'; reason: string };

/**
 * Resolve a free-text county to a jurisdiction.
 *
 * Accepts the spellings people actually type: "Miami-Dade County, FL",
 * "Broward Co.", "MIAMI DADE", "Miami\u2013Dade" (en dash), "St Johns",
 * "Saint Lucie County, Florida", "Broward (HVHZ)", "County of Broward".
 *
 * @param county Free-text county.
 * @param state  Optional state (name or postal code). When omitted the
 *               state is taken from a ", XX" suffix if present, otherwise
 *               Florida is assumed (this package is Florida-scoped).
 */
export function resolveCounty(county: string, state?: string | null): CountyResolution {
  const raw = typeof county === 'string' ? county : '';
  let text = raw
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-') // unicode hyphens/dashes -> "-"
    .replace(/\([^)]*\)/g, ' ')              // drop parentheticals: "(HVHZ)"
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!text) {
    return { status: 'unrecognized', reason: 'County is required.' };
  }

  // State given after a comma: "Broward County, FL", "Dade County, Georgia 30752"
  let suffixState: string | null = null;
  const comma = text.lastIndexOf(',');
  if (comma >= 0) {
    const tail = text.slice(comma + 1).replace(/[0-9-]/g, ' ').trim();
    const parsed = normalizeState(tail);
    // "Broward, Co." is short for "Broward County", not Colorado. Colorado has no Broward or Miami-Dade, so
    // those always read as the county; other names do too when the state field names a state other than Colorado.
    const before = text.slice(0, comma).trim();
    const floridaName = FLORIDA_COUNTY_BY_KEY[countyKey(before)];
    const stateField = normalizeState(state);
    if (
      /^co\.?$/.test(tail) &&
      floridaName &&
      stateField !== 'CO' &&
      (stateField !== null || Object.hasOwn(HVHZ_COUNTIES, floridaName))
    ) {
      text = before;
    } else if (parsed) {
      suffixState = parsed;
      text = text.slice(0, comma).trim();
    } else if (tail === '' || tail === 'usa' || tail === 'us' || tail === 'united states') {
      text = text.slice(0, comma).trim();
    }
  }
  // Florida written without a comma: "Broward FL", "Miami-Dade County Florida"
  if (!suffixState) {
    const m = text.match(/^(.*\S)\s+(fl|fla|florida)\.?$/);
    if (m) {
      suffixState = 'FL';
      text = m[1].trim();
    }
  }

  const explicitState = normalizeState(state);
  if (state != null && String(state).trim() !== '' && !explicitState) {
    return { status: 'unrecognized', reason: `State "${state}" is not a recognized US state.` };
  }
  if (explicitState && suffixState && explicitState !== suffixState) {
    return {
      status: 'ambiguous',
      reason: `County "${raw}" names state ${suffixState} but the state field is ${explicitState}.`,
    };
  }
  const resolvedState = explicitState ?? suffixState ?? 'FL';

  // Strip a leading "County of" and a trailing "County" / "Co." / "Cnty" / "Cty"
  const name = text.replace(/^county of /, '').replace(/[\s,]+(county|cnty|cty|co)\.?$/, '').replace(/[.,]+$/, '').trim();

  if (resolvedState !== 'FL') {
    return { status: 'outside-florida', county: name || raw.trim(), state: resolvedState };
  }

  const canonical = FLORIDA_COUNTY_BY_KEY[countyKey(name)];
  if (canonical) {
    const config = HVHZ_COUNTIES[canonical];
    if (config) {
      return { status: 'hvhz', county: canonical as 'Miami-Dade' | 'Broward', state: 'FL', config };
    }
    return { status: 'florida-non-hvhz', county: canonical, state: 'FL' };
  }

  if (/\b(miami|dade|broward)\b/.test(name.replace(/-/g, ' '))) {
    return {
      status: 'ambiguous',
      reason:
        `"${raw.trim()}" is not a county name but refers to Miami-Dade or Broward. ` +
        'Enter the county ("Miami-Dade" or "Broward") so the FBC Section 1620 HVHZ wind speed and exposure can be applied.',
    };
  }
  return {
    status: 'unrecognized',
    reason:
      `"${raw.trim()}" is not a Florida county. Enter the county name (for example "Broward", "Palm Beach", "St. Johns"), not a city or ZIP code. ` +
      'HVHZ status cannot be determined from this value.',
  };
}

/**
 * Normalize a county name for HVHZ matching.
 * Returns the canonical HVHZ county ("Miami-Dade" | "Broward") or null when
 * the value does not resolve to an HVHZ county.
 *
 * NOTE: null means "not resolved to an HVHZ county", which is NOT the same
 * as "verified outside the HVHZ". Use resolveCounty() to tell them apart.
 */
export function normalizeCounty(county: string, state?: string | null): string | null {
  const resolution = resolveCounty(county, state);
  return resolution.status === 'hvhz' ? resolution.county : null;
}

/**
 * Check if a county is in an HVHZ jurisdiction (Broward or Miami-Dade, FL).
 */
export function isHVHZCounty(county: string, state?: string | null): boolean {
  return resolveCounty(county, state).status === 'hvhz';
}

/**
 * Get HVHZ configuration for a county.
 * Returns null if the value does not resolve to an HVHZ county.
 */
export function getHVHZConfig(county: string, state?: string | null): HVHZCountyConfig | null {
  const resolution = resolveCounty(county, state);
  return resolution.status === 'hvhz' ? resolution.config : null;
}

/**
 * Validate the jurisdiction inputs shared by calculate() and generateReport().
 * Returns a blocking error message, or null when the inputs are consistent.
 *
 * Fail-closed rules:
 *   1. In Florida the county must resolve to one of the 67 counties.
 *   2. The HVHZ flag may only be set for Broward / Miami-Dade, Florida.
 *      (Previously the flag was accepted for any string, the output was
 *      labelled HVHZ, and no Section 1620 value was applied.)
 */
export function checkJurisdiction(
  county: string,
  isHVHZFlag: boolean | undefined,
  state?: string | null
): { resolution: CountyResolution; error: string | null } {
  const resolution = resolveCounty(county, state);
  if (resolution.status === 'ambiguous' || resolution.status === 'unrecognized') {
    return { resolution, error: resolution.reason };
  }
  if (isHVHZFlag && resolution.status === 'outside-florida') {
    return {
      resolution,
      error:
        `HVHZ was selected but the project location is ${resolution.county}, ${resolution.state}. ` +
        'The High-Velocity Hurricane Zone exists only in Florida: Broward and Miami-Dade counties (FBC 2023, Building, Section 202). ' +
        'Clear the HVHZ selection, or correct the state.',
    };
  }
  if (isHVHZFlag && resolution.status !== 'hvhz') {
    return {
      resolution,
      error:
        `HVHZ was selected but ${resolution.county} County, Florida is not in the High-Velocity Hurricane Zone. ` +
        'The HVHZ consists of Broward and Miami-Dade counties only (FBC 2023, Building, Section 202). ' +
        'Clear the HVHZ selection, or correct the county. Other jurisdictions may still have their own wind speed and exposure requirements; confirm with the building department.',
    };
  }
  return { resolution, error: null };
}

/** Message used when an explicit HVHZ selection cannot be tied to an HVHZ county */
export function hvhzSelectionError(county: unknown): string {
  return (
    `HVHZ was selected but county "${String(county)}" is not recognized as Miami-Dade or Broward. ` +
    'The High-Velocity Hurricane Zone consists of Miami-Dade and Broward counties (FBC 2023, Building, Section 202). ' +
    'Enter the county as "Miami-Dade" or "Broward" so the Section 1620.2 wind speed and Section 1620.3 exposure are applied, ' +
    'or clear the HVHZ selection.'
  );
}

/** HVHZ status of a location, for callers that need only the HVHZ part of checkJurisdiction() */
export interface HVHZResolution {
  /** HVHZ configuration when the location is in the HVHZ, otherwise null */
  config: HVHZCountyConfig | null;
  /** True when the county was recognized as HVHZ although it was not flagged by the caller */
  autoDetected: boolean;
}

/**
 * Resolve the HVHZ status from the county text and the caller's explicit selection.
 * A thin wrapper around checkJurisdiction(), so there is one set of rules.
 *
 * @throws Error when checkJurisdiction() reports a blocking error: the county cannot be
 *         resolved, or HVHZ is selected for a location outside Broward / Miami-Dade
 */
export function resolveHVHZ(
  county: string,
  explicitFlag: boolean,
  state?: string | null
): HVHZResolution {
  const { resolution, error } = checkJurisdiction(county, explicitFlag, state);
  if (error) throw new Error(error);
  const config = resolution.status === 'hvhz' ? resolution.config : null;
  return { config, autoDetected: config !== null && !explicitFlag };
}

/**
 * Apply HVHZ overrides to wind speed and exposure category.
 *
 * Per FBC 2023 Section 1620.2, the wind velocity used in structural
 * calculations is fixed by county and Risk Category; values entered below
 * it are raised to it.
 *
 * Per FBC 2023 Section 1620.3, all HVHZ structures are Exposure Category C
 * unless Exposure Category D applies.
 *
 * `applied` is true only when the county resolved to Broward / Miami-Dade.
 * Callers must not label a result "HVHZ" when `applied` is false.
 *
 * @returns Adjusted wind speed and exposure, plus any warnings generated
 */
export function applyHVHZOverrides(
  county: string,
  windSpeed: number,
  exposureCategory: ExposureCategory,
  riskCategory: RiskCategory = 2,
  state?: string | null
): {
  windSpeed: number;
  exposureCategory: ExposureCategory;
  warnings: string[];
  applied: boolean;
} {
  const config = getHVHZConfig(county, state);
  const warnings: string[] = [];

  if (!config) {
    return { windSpeed, exposureCategory, warnings, applied: false };
  }

  // Apply wind speed per FBC 2023 Section 1620.2
  const minimumSpeed = config.minimumWindSpeeds[riskCategory];
  if (!Number.isFinite(minimumSpeed)) {
    // An unknown risk category must never silently skip the Section 1620.2 minimum.
    throw new Error(
      `Risk category "${String(riskCategory)}" is not valid for the HVHZ wind speed lookup (use 1, 2, 3, or 4).`
    );
  }
  let adjustedSpeed = windSpeed;
  if (windSpeed < minimumSpeed) {
    adjustedSpeed = minimumSpeed;
    warnings.push(
      `HVHZ Override: Wind speed increased from ${windSpeed} mph to ${minimumSpeed} mph per FBC 2023 Section 1620.2 (${config.county} County, Risk Category ${riskCategory}).`
    );
  }

  // Apply minimum exposure category per FBC 2023 Section 1620.3
  const exposureRank: Record<ExposureCategory, number> = { B: 1, C: 2, D: 3 };
  const minRank = exposureRank[config.minimumExposureCategory];
  const currentRank = exposureRank[exposureCategory];
  let adjustedExposure = exposureCategory;

  if (currentRank < minRank) {
    adjustedExposure = config.minimumExposureCategory;
    warnings.push(
      `HVHZ Override: Exposure category changed from ${exposureCategory} to ${config.minimumExposureCategory} per FBC 2023 Section 1620.3 (${config.county} County).`
    );
  }

  // General HVHZ warning
  warnings.push(
    `HVHZ Location: ${config.county} County is a High-Velocity Hurricane Zone. ${config.notes}`
  );

  return {
    windSpeed: adjustedSpeed,
    exposureCategory: adjustedExposure,
    warnings,
    applied: true,
  };
}
