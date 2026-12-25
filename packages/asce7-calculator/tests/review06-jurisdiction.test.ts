// Review 06 regression tests — wind speed and site assumptions.
//
// Every test in "Regression" fails on f8634e921cb7cbd6c4de835422d0259716b59c85
// and passes with the Review 06 corrections. "Controls" pass on both.
//
// Independent expectations (not taken from this repository):
//   FBC, Building, 8th Edition (2023) Section 1620.2 — wind velocity (3-s gust):
//     Miami-Dade  RC I 165, II 175, III 186, IV 195 mph
//     Broward     RC I 156, II 170, III 180, IV 185 mph
//   FBC 2023 Section 1620.3 — Exposure Category C unless D applies.
//   FBC 2023 Section 202   — HVHZ consists of Broward and (Miami-)Dade counties.
// All inputs are synthetic.

import { describe, it, expect } from 'vitest';
import { calculate, compareProduct } from '../src/calculator';
import { generateReport } from '../src/report-calculator';
import * as hvhz from '../src/hvhz-overrides';
import { validateInput } from '../src/validations';
import type { CalculatorInput } from '../src/types';
import type { ProjectInput } from '../src/report-calculator';
import counties from '../../../apps/web/src/data/florida-counties.json';

const FBC_1620_2 = {
  'Miami-Dade': { 1: 165, 2: 175, 3: 186, 4: 195 },
  Broward: { 1: 156, 2: 170, 3: 180, 4: 185 },
} as const;

/** Synthetic single-storey building; the user enters 130 mph and Exposure B. */
const site = (over: Partial<CalculatorInput>): CalculatorInput => ({
  county: 'Miami-Dade',
  isHVHZ: false,
  ultimateWindSpeed: 130,
  exposureCategory: 'B',
  meanRoofHeight: 15,
  buildingLength: 40,
  buildingWidth: 30,
  effectiveWindArea: 20,
  ...over,
});

const project = (over: Partial<ProjectInput>): ProjectInput => ({
  projectName: 'SYNTHETIC',
  address: 'SYNTHETIC',
  state: 'FL',
  county: 'Broward',
  isHVHZ: false,
  ultimateWindSpeed: 130,
  exposureCategory: 'B',
  meanRoofHeight: 15,
  buildingLength: 40,
  buildingWidth: 30,
  enclosureType: 'Enclosed',
  openings: [
    { markId: 'W-1', type: 'Window', widthInches: 36, heightInches: 60, floorLevel: 1, zone: 5 },
  ],
  ...over,
});

// ---------------------------------------------------------------------------
describe('Controls (pass before and after)', () => {
  it('canonical "Miami-Dade": 130 mph / Exp B entered -> 175 mph / Exp C applied', () => {
    const out = calculate(site({ county: 'Miami-Dade' }));
    expect(out.input.ultimateWindSpeed).toBe(175);
    expect(out.input.exposureCategory).toBe('C');
    expect(out.input.isHVHZ).toBe(true);
    // qh = 0.00256 * Kz(0.85) * Kzt(1) * Kd(0.85) * Ke(1) * 175^2 = 56.6 psf
    expect(out.intermediate.velocityPressure).toBeCloseTo(56.6, 1);
  });

  it('non-HVHZ Florida county is left exactly as entered', () => {
    const out = calculate(site({ county: 'Hillsborough', ultimateWindSpeed: 145, exposureCategory: 'C' }));
    expect(out.input.ultimateWindSpeed).toBe(145);
    expect(out.input.exposureCategory).toBe('C');
    expect(out.input.isHVHZ).toBe(false);
  });

  it('calculator constants equal FBC 2023 Section 1620.2', () => {
    for (const county of ['Miami-Dade', 'Broward'] as const) {
      expect(hvhz.HVHZ_COUNTIES[county].minimumWindSpeeds).toEqual(FBC_1620_2[county]);
      expect(hvhz.HVHZ_COUNTIES[county].minimumExposureCategory).toBe('C');
    }
  });
});

// ---------------------------------------------------------------------------
describe('Regression F1: HVHZ must not depend on how the county is spelled', () => {
  const miamiDade = [
    'Miami-Dade County, FL',
    'Miami-Dade, FL',
    'Miami-Dade County, Florida',
    'Miami Dade Co.',
    'Miami\u2013Dade', // en dash
    'MIAMI-DADE COUNTY FL',
    'Miami-Dade (HVHZ)',
    'Dade County, FL',
  ];
  const broward = ['Broward County, FL', 'Broward County, Florida', 'Broward Co', 'Broward Co.', 'broward, fl', 'Broward (HVHZ)'];

  it.each(miamiDade)('"%s" gets the Miami-Dade Section 1620 values', (county) => {
    const out = calculate(site({ county }));
    expect(out.input.ultimateWindSpeed).toBe(175);
    expect(out.input.exposureCategory).toBe('C');
    expect(out.input.isHVHZ).toBe(true);
  });

  it.each(broward)('"%s" gets the Broward Section 1620 values', (county) => {
    const out = calculate(site({ county }));
    expect(out.input.ultimateWindSpeed).toBe(170);
    expect(out.input.exposureCategory).toBe('C');
    expect(out.input.isHVHZ).toBe(true);
  });

  it('the false pass is gone: a +30/-40 psf product fails in "Miami-Dade County, FL"', () => {
    // Before: 130 mph / Exp B was used -> Zone 5 = -33.2 psf -> overallPass true.
    // Expected: 175 mph / Exp C -> the product fails. By hand, with the Review 07 wall coefficients:
    //   qh Kd = 0.00256 x 0.85 x 0.85 x 175^2 = 56.644 psf; Zone 5 GCp at 20 sq ft =
    //   -1.4 + 0.6 x ln(20/10) / ln(500/10) = -1.2937; p = 56.644 x (-1.2937 - 0.18) = -83.48 -> -83.5 psf.
    // (Review 06 alone expected -89.4 psf, from the earlier wall table that held -1.4 up to 20 sq ft.)
    const out = calculate(site({ county: 'Miami-Dade County, FL', isHVHZ: true }));
    expect(out.zone5.negative).toBe(-83.5);
    const cmp = compareProduct(out, { name: 'SYNTHETIC door', ratedPositive: 30, ratedNegative: 40 });
    expect(cmp.overallPass).toBe(false);
  });

  it.each([1, 2, 3, 4] as const)('Risk Category %i uses the Section 1620.2 value for both counties', (rc) => {
    expect(calculate(site({ county: 'Miami-Dade County, FL', riskCategory: rc })).input.ultimateWindSpeed).toBe(FBC_1620_2['Miami-Dade'][rc]);
    expect(calculate(site({ county: 'Broward County, FL', riskCategory: rc })).input.ultimateWindSpeed).toBe(FBC_1620_2.Broward[rc]);
  });
});

// ---------------------------------------------------------------------------
describe('Regression F1: unresolved jurisdiction is a blocking error, not "non-HVHZ"', () => {
  it.each(['Fort Lauderdale', 'Miami Beach', 'North Miami', 'Dade City', '33139', 'Broward/Palm Beach line'])(
    'county "%s" is rejected instead of being calculated as non-HVHZ',
    (county) => {
      expect(() => calculate(site({ county }))).toThrow(/county/i);
      const fields = validateInput(site({ county })).map((e) => e.field);
      expect(fields).toContain('county');
    }
  );

  it.each(['Monroe', 'Palm Beach', 'Collier', 'Orange'])(
    'HVHZ flag with non-HVHZ county "%s" is rejected (it used to be labelled HVHZ with no Section 1620 value)',
    (county) => {
      expect(() => calculate(site({ county, isHVHZ: true }))).toThrow(/High-Velocity Hurricane Zone/);
      expect(validateInput(site({ county, isHVHZ: true })).map((e) => e.field)).toContain('isHVHZ');
    }
  );

  it('output isHVHZ is true only when Section 1620 was applied', () => {
    expect(calculate(site({ county: 'Monroe', isHVHZ: false, ultimateWindSpeed: 180, exposureCategory: 'D' })).input.isHVHZ).toBe(false);
    expect(calculate(site({ county: 'Broward', isHVHZ: false })).input.isHVHZ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('Regression F1: resolveCounty / checkJurisdiction', () => {
  it('resolves the spellings people type', () => {
    const r = (c: string, s?: string) => hvhz.resolveCounty(c, s);
    expect(r('Miami-Dade County, FL')).toMatchObject({ status: 'hvhz', county: 'Miami-Dade' });
    expect(r('Broward Co.')).toMatchObject({ status: 'hvhz', county: 'Broward' });
    expect(r('Saint Lucie County, Florida')).toMatchObject({ status: 'florida-non-hvhz', county: 'St. Lucie' });
    expect(r('st johns')).toMatchObject({ status: 'florida-non-hvhz', county: 'St. Johns' });
    expect(r('De Soto')).toMatchObject({ status: 'florida-non-hvhz', county: 'DeSoto' });
    expect(r('Washington')).toMatchObject({ status: 'florida-non-hvhz', county: 'Washington' });
    expect(r('Monroe')).toMatchObject({ status: 'florida-non-hvhz', county: 'Monroe' });
    expect(r('Miami Beach').status).toBe('ambiguous');
    expect(r('Fort Lauderdale').status).toBe('unrecognized');
    expect(r('').status).toBe('unrecognized');
  });

  it('is state-aware: Dade County GA and Miami County OH are not the Florida HVHZ', () => {
    expect(hvhz.resolveCounty('Dade', 'GA')).toMatchObject({ status: 'outside-florida', state: 'GA' });
    expect(hvhz.resolveCounty('Miami County, OH')).toMatchObject({ status: 'outside-florida', state: 'OH' });
    expect(hvhz.resolveCounty('Dade County, GA', 'FL').status).toBe('ambiguous');
    expect(hvhz.isHVHZCounty('Dade', 'Georgia')).toBe(false);
    expect(hvhz.isHVHZCounty('Dade')).toBe(true); // legacy alias, Florida assumed
  });

  it('lists exactly 67 Florida counties and exactly two HVHZ counties', () => {
    expect(hvhz.FLORIDA_COUNTIES).toHaveLength(67);
    expect(new Set(hvhz.FLORIDA_COUNTIES).size).toBe(67);
    const hv = hvhz.FLORIDA_COUNTIES.filter((c) => hvhz.resolveCounty(c).status === 'hvhz');
    expect(hv.sort()).toEqual(['Broward', 'Miami-Dade']);
  });

  it('applyHVHZOverrides reports whether it was applied', () => {
    expect(hvhz.applyHVHZOverrides('Broward County, FL', 130, 'B', 2)).toMatchObject({ windSpeed: 170, exposureCategory: 'C', applied: true });
    expect(hvhz.applyHVHZOverrides('Hillsborough', 130, 'B', 2)).toMatchObject({ windSpeed: 130, exposureCategory: 'B', applied: false });
  });
});

// ---------------------------------------------------------------------------
describe('Regression F1: report path (free-text county + state + HVHZ checkbox)', () => {
  it('"Broward County, FL" with the checkbox ticked applies 170 mph / Exp C', () => {
    // Before: V=130, Exp B, project.isHVHZ=true (PDF printed "(HVHZ)"), no warnings.
    const r = generateReport(project({ county: 'Broward County, FL', isHVHZ: true }));
    expect(r.project.ultimateWindSpeed).toBe(170);
    expect(r.project.exposureCategory).toBe('C');
    expect(r.project.isHVHZ).toBe(true);
    expect(r.project.county).toBe('Broward');
    expect(r.commonFactors.qh).toBeCloseTo(53.5, 1);
  });

  it('auto-detected HVHZ is reported as HVHZ in the project snapshot', () => {
    // Before: overrides applied but project.isHVHZ stayed false, so the PDF location line had no "(HVHZ)".
    const r = generateReport(project({ county: 'Broward', isHVHZ: false }));
    expect(r.project.ultimateWindSpeed).toBe(170);
    expect(r.project.isHVHZ).toBe(true);
  });

  it('HVHZ checkbox with a non-HVHZ or unresolved county is rejected', () => {
    expect(() => generateReport(project({ county: 'Monroe', isHVHZ: true }))).toThrow(/High-Velocity Hurricane Zone/);
    expect(() => generateReport(project({ county: 'Fort Lauderdale', isHVHZ: false }))).toThrow(/not a Florida county/);
    expect(() => generateReport(project({ state: 'TX', county: 'Harris', isHVHZ: true }))).toThrow(/High-Velocity Hurricane Zone/);
  });

  it('outside Florida, counties named Dade / Miami are not given Miami-Dade values', () => {
    // Before: state GA / county Dade -> 175 mph, Exposure C, "HVHZ Auto-Detected".
    for (const [state, county] of [['GA', 'Dade'], ['OH', 'Miami'], ['MO', 'Dade']] as const) {
      const r = generateReport(project({ state, county, ultimateWindSpeed: 115, exposureCategory: 'B' }));
      expect(r.project.ultimateWindSpeed).toBe(115);
      expect(r.project.exposureCategory).toBe('B');
      expect(r.project.isHVHZ).toBe(false);
      expect(r.warnings.join(' ')).not.toMatch(/HVHZ/);
    }
  });

  it('applies the same numeric bounds as calculate()', () => {
    // Before: 0 mph -> 0 psf, exposure "A" -> NaN psf, Kzt 0.5 and Ke 0.2 accepted.
    const ok = project({ county: 'Orange', ultimateWindSpeed: 140, exposureCategory: 'C' });
    expect(() => generateReport(ok)).not.toThrow();
    expect(() => generateReport({ ...ok, ultimateWindSpeed: 0 })).toThrow(/Wind speed/);
    expect(() => generateReport({ ...ok, ultimateWindSpeed: 40 })).toThrow(/Wind speed/);
    expect(() => generateReport({ ...ok, exposureCategory: 'A' as never })).toThrow(/Exposure category/);
    expect(() => generateReport({ ...ok, topographicFactor: 0.5 })).toThrow(/Kzt/);
    expect(() => generateReport({ ...ok, groundElevationFactor: 0.2 })).toThrow(/Ke/);
  });
});

// ---------------------------------------------------------------------------
describe('Regression F3: risk category is not silently decoupled from the wind speed', () => {
  it('outside the HVHZ a non-II Risk Category produces an explicit warning', () => {
    const rc2 = calculate(site({ county: 'Monroe', ultimateWindSpeed: 180, exposureCategory: 'D', riskCategory: 2 }));
    const rc4 = calculate(site({ county: 'Monroe', ultimateWindSpeed: 180, exposureCategory: 'D', riskCategory: 4 }));
    expect(rc2.warnings.join(' ')).not.toMatch(/Risk Category 2:/);
    expect(rc4.warnings.join(' ')).toMatch(/Risk Category 4: the wind speed \(180 mph\) is used exactly as entered/);
    // the number itself is still the caller's: this package has no mapped value outside the HVHZ
    expect(rc4.input.ultimateWindSpeed).toBe(180);
  });

  it('report path carries the same warning', () => {
    const r = generateReport(project({ county: 'Orange', ultimateWindSpeed: 140, exposureCategory: 'C', riskCategory: 3 }));
    expect(r.warnings.join(' ')).toMatch(/Risk Category 3: the wind speed \(140 mph\) is used exactly as entered/);
  });
});

// ---------------------------------------------------------------------------
describe('Regression F3: apps/web county data agrees with the calculator and FBC 1620.2', () => {
  const data = counties as Array<{
    name: string;
    isHVHZ: boolean;
    hvhzMinimumWindSpeeds: Record<string, number> | null;
    minimumExposureCategory: string | null;
  }>;

  it('has all 67 Florida counties (Bay was missing)', () => {
    expect(data).toHaveLength(67);
    expect(data.map((c) => c.name).sort()).toEqual([...hvhz.FLORIDA_COUNTIES].sort());
  });

  it('flags exactly Broward and Miami-Dade as HVHZ (Monroe is not HVHZ)', () => {
    expect(data.filter((c) => c.isHVHZ).map((c) => c.name).sort()).toEqual(['Broward', 'Miami-Dade']);
    expect(data.find((c) => c.name === 'Monroe')!.isHVHZ).toBe(false);
  });

  it.each(['Miami-Dade', 'Broward'] as const)('%s HVHZ wind speeds match Section 1620.2 and the calculator', (name) => {
    // Before: Miami-Dade RC I 170 / RC III 185; Broward RC I 165 / RC IV 190.
    const row = data.find((c) => c.name === name)!;
    const shown = Object.fromEntries(Object.entries(row.hvhzMinimumWindSpeeds!).map(([k, v]) => [Number(k), v]));
    expect(shown).toEqual(FBC_1620_2[name]);
    expect(shown).toEqual(hvhz.HVHZ_COUNTIES[name].minimumWindSpeeds);
    expect(row.minimumExposureCategory).toBe(hvhz.HVHZ_COUNTIES[name].minimumExposureCategory);
  });
});

// ---------------------------------------------------------------------------
describe('County abbreviations, other states and odd input', () => {
  it('"Broward, Co." means Broward County, not Colorado', () => {
    for (const c of ['Broward, Co.', 'Broward, Co', 'Broward, CO', 'Dade, Co.']) {
      expect(hvhz.resolveCounty(c).status, c).toBe('hvhz');
    }
    expect(calculate(site({ county: 'Miami-Dade, Co.' })).input.ultimateWindSpeed).toBe(175);
    expect(calculate(site({ county: 'Broward, Co.' })).input.ultimateWindSpeed).toBe(170);
    expect(hvhz.resolveCounty('Orange, Co.', 'FL')).toMatchObject({ status: 'florida-non-hvhz', county: 'Orange' });
    // Colorado stays Colorado where the entry can mean it
    expect(hvhz.resolveCounty('Lake, CO')).toMatchObject({ status: 'outside-florida', state: 'CO' });
    expect(hvhz.resolveCounty('Jackson, CO', 'CO')).toMatchObject({ status: 'outside-florida', state: 'CO' });
  });

  it('calculate() rejects a county of another state, because it only covers Florida', () => {
    for (const county of ['Harris County, TX', 'Dade County, GA', 'Washington, DC', 'Broward, IN']) {
      const errors = validateInput(site({ county }));
      expect(errors.map((e) => e.field), county).toEqual(['county']);
      expect(errors[0].message).toMatch(/Florida counties only/);
      expect(() => calculate(site({ county })), county).toThrow(/Florida counties only/);
    }
  });

  it('names of built-in object members are not counties or states', () => {
    for (const c of ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty']) {
      expect(hvhz.resolveCounty(c).status, c).toBe('unrecognized');
      expect(hvhz.normalizeState(c), c).toBe(null);
    }
  });
});
