/**
 * Wind speed / exposure input rules for the wizard (pure functions, no imports,
 * so they can be unit-tested without React or Next).
 *
 * Review 06: the wizard used to start with 130 mph already filled in and let
 * the Risk Category be changed afterwards with no effect on the wind speed.
 * Outside the HVHZ this platform has NO mapped wind speed for a site — the
 * number is whatever the applicant types — so:
 *   1. there is no default wind speed;
 *   2. the applicant must say where the value came from;
 *   3. a value entered for one Risk Category is not accepted for another.
 */

export type WindSpeedSource = 'asce-hazard-tool' | 'fbc-figure' | 'building-department';

export const WIND_SPEED_SOURCES: ReadonlyArray<{ id: WindSpeedSource; label: string }> = [
  { id: 'asce-hazard-tool', label: 'ASCE 7 Hazard Tool (ASCE 7-22) lookup for this address' },
  { id: 'fbc-figure', label: 'Florida Building Code wind speed map, Figures 1609.3(1)-(4)' },
  { id: 'building-department', label: 'Building department / locally adopted requirement' },
];

/** Same bounds the calculation engine enforces (validations.ts INPUT_LIMITS.windSpeed). */
export const WIND_SPEED_LIMITS = { min: 85, max: 300 } as const;

export interface WindStepForm {
  /** 0 / NaN means "not entered yet". */
  ultimateWindSpeed: number;
  /** Risk Category that was selected when the wind speed was typed; null = never typed. */
  windSpeedRiskCategory: number | null;
  /** '' = not selected. */
  windSpeedSource: WindSpeedSource | '';
  riskCategory: number;
  exposureCategory: string;
}

export interface WindStepCounty {
  name: string;
  isHVHZ: boolean;
  /** FBC 2023 Section 1620.2 values, keyed by Risk Category "1".."4"; null outside the HVHZ. */
  hvhzMinimumWindSpeeds: Record<string, number> | null;
  minimumExposureCategory: string | null;
}

export interface WindStepErrors {
  windSpeed?: string;
  source?: string;
  exposure?: string;
}

const EXPOSURE_RANK: Record<string, number> = { B: 1, C: 2, D: 3 };

/** Validate step 2 of the wizard. Returns {} when the step may be left. */
export function validateWindStep(form: WindStepForm, county: WindStepCounty | null | undefined): WindStepErrors {
  const errors: WindStepErrors = {};
  const v = form.ultimateWindSpeed;
  const entered = typeof v === 'number' && Number.isFinite(v) && v > 0;
  const hvhzSpeed =
    county && county.isHVHZ && county.hvhzMinimumWindSpeeds
      ? county.hvhzMinimumWindSpeeds[String(form.riskCategory)]
      : undefined;

  if (!entered) {
    errors.windSpeed =
      'Enter the wind speed for this address. There is no default: it depends on the site and on the Risk Category.';
  } else if (v < WIND_SPEED_LIMITS.min || v > WIND_SPEED_LIMITS.max) {
    errors.windSpeed = `Wind speed must be between ${WIND_SPEED_LIMITS.min} and ${WIND_SPEED_LIMITS.max} mph.`;
  } else if (hvhzSpeed !== undefined && v < hvhzSpeed) {
    errors.windSpeed = `HVHZ requires ${hvhzSpeed} mph for Risk Category ${form.riskCategory} (FBC 2023 Section 1620.2).`;
  } else if (hvhzSpeed === undefined && form.windSpeedRiskCategory !== form.riskCategory) {
    // Outside the HVHZ every Risk Category has its own wind speed map.
    errors.windSpeed =
      form.windSpeedRiskCategory == null
        ? `Confirm the wind speed for Risk Category ${form.riskCategory} by entering it.`
        : `This wind speed was entered for Risk Category ${form.windSpeedRiskCategory}. Risk Category ${form.riskCategory} uses a different wind speed map — look it up and re-enter it.`;
  }

  // Outside the HVHZ the applicant must state the source of the number.
  if (hvhzSpeed === undefined && !form.windSpeedSource) {
    errors.source = 'Select where this wind speed came from.';
  }

  const minExposure = county ? county.minimumExposureCategory : null;
  if (!EXPOSURE_RANK[form.exposureCategory]) {
    errors.exposure = 'Select an Exposure Category.';
  } else if (minExposure && EXPOSURE_RANK[form.exposureCategory] < EXPOSURE_RANK[minExposure]) {
    errors.exposure = `HVHZ requires minimum Exposure Category ${minExposure} (FBC 2023 Section 1620.3).`;
  }

  return errors;
}

/**
 * One line for the letter / PDF saying what the wind speed is based on, so a
 * reviewer can tell a code-prescribed HVHZ value from an applicant-entered one.
 */
export function describeWindSpeedBasis(args: {
  county: string;
  isHVHZ: boolean;
  riskCategory: number;
  windSpeedUsed: number;
  windSpeedEntered: number;
  windSpeedSource: WindSpeedSource | '';
}): string {
  const rc = ['I', 'II', 'III', 'IV'][args.riskCategory - 1] ?? String(args.riskCategory);
  if (args.isHVHZ) {
    const raised =
      Number.isFinite(args.windSpeedEntered) && args.windSpeedEntered < args.windSpeedUsed
        ? ` (applicant entered ${args.windSpeedEntered} mph)`
        : '';
    return `FBC 2023 Section 1620.2, ${args.county} County HVHZ, Risk Category ${rc}${raised}`;
  }
  const source = WIND_SPEED_SOURCES.find((s) => s.id === args.windSpeedSource);
  return `Entered by applicant for Risk Category ${rc} from: ${source ? source.label : 'source not stated'}. Not verified by this tool.`;
}
