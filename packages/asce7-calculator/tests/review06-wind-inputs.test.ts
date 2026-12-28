// Review 06 regression tests — wizard wind speed inputs (apps/web).
//
// Fails on f8634e921cb7cbd6c4de835422d0259716b59c85:
//   * the wizard and report page start with 130 mph filled in (demo.html: 115 mph),
//   * a wind speed entered for one Risk Category is accepted for another,
//   * the letter prints neither the Risk Category nor the basis of the wind speed.
// The rules are pure functions in apps/web/src/lib/wind-inputs.ts so they can be
// tested here without React. Source-text checks cover the UI defaults.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateWindStep, describeWindSpeedBasis, WIND_SPEED_SOURCES } from '../../../apps/web/src/lib/wind-inputs';
import { calculate } from '../src/calculator';
import counties from '../../../apps/web/src/data/florida-counties.json';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const county = (name: string) => (counties as any[]).find((c) => c.name === name);

const form = (over: Record<string, unknown> = {}) => ({
  ultimateWindSpeed: 0,
  windSpeedRiskCategory: null as number | null,
  windSpeedSource: '' as const,
  riskCategory: 2,
  exposureCategory: 'C',
  ...over,
});

describe('Regression F3: no default wind speed reaches the calculation', () => {
  it('an untouched wizard (no wind speed typed) cannot leave step 2', () => {
    const errors = validateWindStep(form(), county('Monroe'));
    expect(errors.windSpeed).toMatch(/no default/i);
    expect(errors.source).toBeTruthy();
  });

  it('the engine rejects the wizard\'s initial state', () => {
    // Before: initial state was 130 mph and calculate() returned qh = 31.3 psf for Monroe County.
    const wizard = read('../../../apps/web/src/components/calculator/CalculatorWizard.tsx');
    const initial = Number((wizard.match(/ultimateWindSpeed:\s*([0-9.]+)\s*,/) || [])[1]);
    expect(initial).toBe(0);
    expect(() =>
      calculate({ county: 'Monroe', isHVHZ: false, ultimateWindSpeed: initial, exposureCategory: 'C', meanRoofHeight: 15, buildingLength: 40, buildingWidth: 30, effectiveWindArea: 50 })
    ).toThrow(/wind speed/i);
  });

  it('no page ships a numeric wind speed default', () => {
    expect(read('../../../apps/web/src/app/report/page.tsx')).not.toMatch(/ultimateWindSpeed:\s*\d/);
    const demo = read('../../../apps/web/public/demo.html');
    const windInput = demo.match(/<input[^>]*id="windSpeed"[^>]*>/)![0];
    expect(windInput).not.toMatch(/value="\d/);
  });

  it('the wizard-level Next button that skipped step validation is gone', () => {
    const wizard = read('../../../apps/web/src/components/calculator/CalculatorWizard.tsx');
    expect(wizard).not.toMatch(/currentStep < 5 && \(\s*<button\s+onClick=\{handleNext\}/);
  });
});

describe('Regression F3: wind speed is tied to the Risk Category it was entered for', () => {
  const entered = { ultimateWindSpeed: 150, windSpeedRiskCategory: 2, windSpeedSource: 'asce-hazard-tool' as const };

  it('control: entered for RC II, used for RC II -> accepted', () => {
    expect(validateWindStep(form({ ...entered, riskCategory: 2 }), county('Palm Beach'))).toEqual({});
  });

  it.each([1, 3, 4])('changing to Risk Category %i after entering the wind speed is blocked', (rc) => {
    const errors = validateWindStep(form({ ...entered, riskCategory: rc }), county('Palm Beach'));
    expect(errors.windSpeed).toMatch(/entered for Risk Category 2/);
    expect(errors.windSpeed).toMatch(new RegExp(`Risk Category ${rc} uses a different wind speed map`));
  });

  it('re-entering the wind speed for the new Risk Category clears the block', () => {
    expect(validateWindStep(form({ ...entered, ultimateWindSpeed: 165, windSpeedRiskCategory: 4, riskCategory: 4 }), county('Palm Beach'))).toEqual({});
  });

  it('a source is required outside the HVHZ', () => {
    const errors = validateWindStep(form({ ultimateWindSpeed: 150, windSpeedRiskCategory: 2, windSpeedSource: '' }), county('Palm Beach'));
    expect(errors.source).toMatch(/where this wind speed came from/i);
    expect(WIND_SPEED_SOURCES.length).toBeGreaterThanOrEqual(3);
  });

  it('bounds match the engine (85-300 mph)', () => {
    expect(validateWindStep(form({ ...entered, ultimateWindSpeed: 80 }), county('Palm Beach')).windSpeed).toMatch(/between 85 and 300/);
    expect(validateWindStep(form({ ...entered, ultimateWindSpeed: 301 }), county('Palm Beach')).windSpeed).toMatch(/between 85 and 300/);
  });
});

describe('Regression F3: HVHZ counties use FBC 2023 Section 1620.2 / 1620.3 in the wizard', () => {
  it.each([
    ['Miami-Dade', 1, 165], ['Miami-Dade', 2, 175], ['Miami-Dade', 3, 186], ['Miami-Dade', 4, 195],
    ['Broward', 1, 156], ['Broward', 2, 170], ['Broward', 3, 180], ['Broward', 4, 185],
  ] as const)('%s Risk Category %i: %i mph is accepted and 1 mph less is rejected', (name, rc, v) => {
    // Before: the wizard table said Miami-Dade RC III 185 (accepted 185) and Broward RC IV 190 (rejected 185).
    const ok = validateWindStep(form({ ultimateWindSpeed: v, windSpeedRiskCategory: rc, riskCategory: rc }), county(name));
    expect(ok).toEqual({});
    const low = validateWindStep(form({ ultimateWindSpeed: v - 1, windSpeedRiskCategory: rc, riskCategory: rc }), county(name));
    expect(low.windSpeed).toMatch(new RegExp(`HVHZ requires ${v} mph for Risk Category ${rc}`));
  });

  it('Exposure B is rejected in the HVHZ, C and D accepted', () => {
    const f = (exposureCategory: string) => validateWindStep(form({ ultimateWindSpeed: 175, windSpeedRiskCategory: 2, exposureCategory }), county('Miami-Dade'));
    expect(f('B').exposure).toMatch(/minimum Exposure Category C/);
    expect(f('C').exposure).toBeUndefined();
    expect(f('D').exposure).toBeUndefined();
  });
});

describe('Regression F3: the letter states Risk Category and wind speed basis', () => {
  it('HVHZ: basis is the code section, and shows when the entry was raised', () => {
    const line = describeWindSpeedBasis({ county: 'Miami-Dade', isHVHZ: true, riskCategory: 3, windSpeedUsed: 186, windSpeedEntered: 175, windSpeedSource: '' });
    expect(line).toBe('FBC 2023 Section 1620.2, Miami-Dade County HVHZ, Risk Category III (applicant entered 175 mph)');
  });

  it('outside the HVHZ: basis is the applicant\'s stated source, flagged as unverified', () => {
    const line = describeWindSpeedBasis({ county: 'Monroe', isHVHZ: false, riskCategory: 2, windSpeedUsed: 180, windSpeedEntered: 180, windSpeedSource: 'building-department' });
    expect(line).toMatch(/^Entered by applicant for Risk Category II from: Building department/);
    expect(line).toMatch(/Not verified by this tool\.$/);
  });

  it('LetterStep prints both lines in the PDF and in the preview', () => {
    const letter = read('../../../apps/web/src/components/calculator/LetterStep.tsx');
    expect(letter.match(/Risk Category: /g)!.length).toBeGreaterThanOrEqual(2);
    expect(letter.match(/Wind Speed Basis: /g)!.length).toBeGreaterThanOrEqual(2);
  });
});
