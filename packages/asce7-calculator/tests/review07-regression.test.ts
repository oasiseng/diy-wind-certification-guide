import { describe, it, expect } from 'vitest';
import {
  calculate,
  compareProduct,
  generateReport,
  validateInput,
  calculateKz,
  calculateVelocityPressure,
  calculateDesignPressure,
  calculateRoofPressure,
  getGCp,
  getRoofGCp,
  normalizeCounty,
  resolveHVHZ,
  applyHVHZOverrides,
  roundDemand,
  roofGCpNoticeApplies,
  ROOF_GCP_NOTICE,
  ROOF_GCP_UNVERIFIED,
} from '../src/index';
import type { CalculatorInput, ProjectInput, RoofType } from '../src/index';

// ============================================================================
// REVIEW 07 regression tests
//
// Review case: enclosed building 100 x 50 ft, h = 30 ft, Exposure C,
// Vult = 150 mph, Kzt = 1, effective wind areas 10 / 20 / 50 / 100 / 500 sq ft.
//
// Expected values in this file are NOT produced by the code under test. They
// come from a separate hand calculation:
//   qh = 0.00256 Kh Kzt Ke V^2;  p = qh Kd [(GCp) - (GCpi)];  |p| >= 16 psf
//   Kh = 0.98, Kd = 0.85, GCpi = +/-0.18  ->  qh x Kd = 47.9808 psf
//   wall GCp log-linear in area between 10 and 500 sq ft:
//     positive +1.0 -> +0.7, zone 4 -1.1 -> -0.8, zone 5 -1.4 -> -0.8
// and from two county wall-pressure charts prepared to ASCE 7-22 Chapter 30.
//
// Tests marked "control" assert behaviour that must stay as it is.
//
// RECONCILED WITH REVIEW 08 (main@4841612). Review 08 replaced the roof table
// with the ASCE 7-22 figure lines, which have the same values as Review 07 at
// 10 sq ft and below and reduce with area above that. In this file:
//   - the Review 07 test "uplift is never reduced for larger effective wind
//     areas" is replaced: the Review 08 lines now apply above 10 sq ft;
//   - the roof notice test is rewritten: the notice is no longer printed with
//     every roof result (see roofGCpNoticeApplies in src/roof-formulas.ts);
//   - the block "Review 07 x Review 08" is new.
// The roof lines themselves are tested in roof-and-report.test.ts (Review 08).
//
// The Review 07 version of this file (87 tests) failed 85 of 87 against f8634e9
// and passed against the Review 07 patch.
// ============================================================================

const REVIEW_CASE: CalculatorInput = {
  county: 'Hillsborough',
  isHVHZ: false,
  ultimateWindSpeed: 150,
  exposureCategory: 'C',
  meanRoofHeight: 30,
  buildingLength: 100,
  buildingWidth: 50,
  effectiveWindArea: 10,
  topographicFactor: 1.0,
  riskCategory: 2,
};

/** Independent strength-level pressures (psf), unrounded */
const EXPECTED_WALL: Record<number, { pos: number; z4: number; z5: number }> = {
  10: { pos: 56.6173, z4: -61.4154, z5: -75.8097 },
  20: { pos: 54.0669, z4: -58.865, z5: -70.7088 },
  50: { pos: 50.6954, z4: -55.4935, z5: -63.9659 },
  100: { pos: 48.145, z4: -52.9431, z5: -58.865 },
  500: { pos: 42.2231, z4: -47.0212, z5: -47.0212 },
};

const REPORT_BASE: ProjectInput = {
  projectName: 'Review 07 synthetic',
  address: '1 Test St',
  state: 'FL',
  county: 'Hillsborough',
  isHVHZ: false,
  ultimateWindSpeed: 150,
  exposureCategory: 'C',
  meanRoofHeight: 30,
  buildingLength: 100,
  buildingWidth: 50,
  enclosureType: 'Enclosed',
  riskCategory: 2,
  openings: [{ markId: 'D-1', type: 'Door', widthInches: 36, heightInches: 80, floorLevel: 1, zone: 5 }],
};

// ----------------------------------------------------------------------------
// Finding 1 — roof C&C coefficients
// ----------------------------------------------------------------------------
describe('Review 07 / F1: roof C&C coefficients', () => {
  const ANCHORS: Array<[RoofType, number, number, number, number]> = [
    ['Flat', -1.7, -2.3, -3.2, 0.3],
    ['Gable ≤7°', -1.7, -2.3, -3.2, 0.3],
    ['Monoslope ≤3°', -1.7, -2.3, -3.2, 0.3],
    ['Gable 7-20°', -2.0, -2.7, -3.6, 0.6],
    ['Gable 20-27°', -1.5, -2.5, -3.0, 0.6],
    ['Gable 27-45°', -1.8, -2.0, -2.5, 0.9],
    ['Hip 7-20°', -1.8, -2.4, -2.6, 0.7],
    ['Hip 20-27°', -1.4, -2.0, -2.0, 0.7],
  ];

  it.each(ANCHORS)('%s: GCp at A <= 10 sq ft', (roofType, z1, z2, z3, pos) => {
    expect(getRoofGCp(10, 1, roofType).negative).toBe(z1);
    expect(getRoofGCp(10, 2, roofType).negative).toBe(z2);
    expect(getRoofGCp(10, 3, roofType).negative).toBe(z3);
    expect(getRoofGCp(10, 1, roofType).positive).toBe(pos);
  });

  it('review case, flat roof, A = 10 sq ft: Zone 1 uplift is -90.3 psf, not -71.0', () => {
    const qhKd = calculateVelocityPressure(calculateKz(30, 'C'), 1.0, 150);
    expect(qhKd).toBeCloseTo(47.9808, 4);
    const r = calculateRoofPressure({ qh: qhKd, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(r.zone1.negative).toBe(-90.3); // 47.9808 x 1.88 = 90.2039
    expect(r.zone2.negative).toBe(-119.0); // 47.9808 x 2.48 = 118.9924
    expect(r.zone3.negative).toBe(-162.2); // 47.9808 x 3.38 = 162.1751
    expect(r.zone1.positive).toBe(23.1); // 47.9808 x 0.48 = 23.0308
  });

  // Replaces the Review 07 test "uplift is never reduced for larger effective wind areas". Review 07 held the
  // 10 sq ft coefficient at every area because it could not read the figure lines; Review 08 supplied them.
  it('above 10 sq ft the Review 08 figure lines apply, and uplift is never more than the 10 sq ft value', () => {
    // Fig. 30.3-2A, Zone 1: -1.7 at 10 sq ft to -1.0 at 500 sq ft, straight on a log(area) axis.
    //   at 100 sq ft: -1.7 + 0.7 x ln(10) / ln(50) = -1.288
    expect(getRoofGCp(100, 1, 'Flat').negative).toBeCloseTo(-1.288, 3);
    expect(getRoofGCp(500, 1, 'Flat').negative).toBe(-1.0);
    for (const [roofType] of ANCHORS) {
      for (const zone of [1, 2, 3] as const) {
        const at10 = getRoofGCp(10, zone, roofType).negative;
        expect(getRoofGCp(5, zone, roofType).negative).toBe(at10); // control: unchanged at and below 10 sq ft
        for (const area of [20, 50, 100, 500, 1000]) {
          const gcp = getRoofGCp(area, zone, roofType).negative;
          expect(gcp).toBeLessThan(0);
          expect(gcp).toBeGreaterThanOrEqual(at10); // never more uplift than at 10 sq ft
        }
      }
    }
  });

  /**
   * Palm Beach County "Simplified Roof Uplift Chart" (ASCE 7-22 Part 1, FBC 2023,
   * 170 mph, Exposure C, ASD, tributary area 10 sq ft), uplift in psf for zones 1/2/3.
   * The county's Kh is about 0.6% above the tabulated value used here, so agreement
   * within -2% / +3% is required. The h = 30 ft block is omitted: one printed cell
   * there breaks the chart's own height scaling.
   */
  const PBC_ROOF: Array<[RoofType, number, [number, number, number]]> = [
    ['Flat', 15, [60.5, 79.8, 109]], ['Flat', 20, [64.2, 84.8, 116]], ['Flat', 25, [67.3, 88.8, 121]],
    ['Gable 7-20°', 15, [70.1, 92, 121]], ['Gable 7-20°', 20, [74.5, 97, 129]], ['Gable 7-20°', 25, [78.1, 102, 135]],
    ['Gable 20-27°', 15, [54, 86.2, 102]], ['Gable 20-27°', 20, [57.4, 91.5, 108]], ['Gable 20-27°', 25, [60.2, 96, 113]],
    ['Gable 27-45°', 15, [63.7, 70, 86]], ['Gable 27-45°', 20, [67.7, 74, 91]], ['Gable 27-45°', 25, [70.9, 77, 95]],
    ['Hip 7-20°', 15, [63.7, 83, 89.4]], ['Hip 7-20°', 20, [67.6, 88.1, 95]], ['Hip 7-20°', 25, [70.9, 92.4, 99.6]],
    ['Hip 20-27°', 15, [50.8, 70.1, 70.1]], ['Hip 20-27°', 20, [54, 74.5, 74.5]], ['Hip 20-27°', 25, [56, 78.1, 78.1]],
  ];

  it.each(PBC_ROOF)('%s at h = %i ft agrees with the county ASCE 7-22 roof chart', (roofType, h, chart) => {
    const qhKd = calculateVelocityPressure(calculateKz(h, 'C'), 1.0, 170);
    const r = calculateRoofPressure({ qh: qhKd, effectiveWindArea: 10, roofType, enclosureType: 'Enclosed' });
    const asd = [r.zone1.negative, r.zone2.negative, r.zone3.negative].map((p) => -0.6 * p);
    asd.forEach((value, i) => {
      const ratio = value / chart[i];
      expect(ratio).toBeGreaterThan(0.98);
      expect(ratio).toBeLessThan(1.03);
    });
  });

  it('applies the 16 psf minimum to roof pressures', () => {
    const r = calculateRoofPressure({ qh: 20, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(r.zone1.positive).toBe(16); // 20 x 0.48 = 9.6 -> 16
    expect(r.zone1.negative).toBe(-37.6); // control: 20 x 1.88
  });

  // Rewritten for Review 08. Review 07 printed ROOF_GCP_NOTICE with every roof result and a second line containing
  // "UNVERIFIED" for the monoslope types. Review 08's tests require no roof warning on a verified roof with all
  // three zones, and exactly one on an unverified roof type.
  it('roof warnings after Review 08: none on a verified roof, one on an unverified roof type', () => {
    const roofWarnings = (warnings: string[]) => warnings.filter((w) => /roof/i.test(w));
    const flat = generateReport({ ...REPORT_BASE, roof: { roofType: 'Flat', effectiveArea: 10 } });
    expect(roofWarnings(flat.warnings)).toEqual([]);
    const mono = generateReport({ ...REPORT_BASE, roof: { roofType: 'Monoslope 10-30°', effectiveArea: 10 } });
    expect(roofWarnings(mono.warnings)).toHaveLength(1);
    expect(roofWarnings(mono.warnings)[0]).toMatch(/not been verified/);
    expect(mono.roofFigure!.verified).toBe(false);
    // the Review 07 list is now read from the Review 08 `verified` flags
    expect(ROOF_GCP_UNVERIFIED).toEqual(['Monoslope 3-10°', 'Monoslope 10-30°']);
  });

  it('ROOF_GCP_NOTICE is printed only where a GCp line end is not confirmed: Figs. 30.3-2B and 2E above 100 sq ft', () => {
    for (const roofType of ['Gable 7-20°', 'Hip 7-20°'] as const) {
      expect(roofGCpNoticeApplies(roofType, 100)).toBe(false); // control: the outside check reaches 100 sq ft
      expect(roofGCpNoticeApplies(roofType, 100.5)).toBe(true);
      const above = generateReport({ ...REPORT_BASE, roof: { roofType, effectiveArea: 150 } });
      expect(above.warnings).toContain(ROOF_GCP_NOTICE);
      const at100 = generateReport({ ...REPORT_BASE, roof: { roofType, effectiveArea: 100 } });
      expect(at100.warnings).not.toContain(ROOF_GCP_NOTICE);
    }
    // controls: roof types whose lines Review 08 confirmed over their whole length carry no notice at any area
    for (const roofType of ['Flat', 'Gable 20-27°', 'Gable 27-45°', 'Hip 20-27°'] as const) {
      expect(roofGCpNoticeApplies(roofType, 500)).toBe(false);
    }
    const flat = generateReport({ ...REPORT_BASE, roof: { roofType: 'Flat', effectiveArea: 500 } });
    expect(flat.warnings).not.toContain(ROOF_GCP_NOTICE);
  });

  it('rejects an invalid roof zone, area, velocity pressure or enclosure instead of returning NaN', () => {
    expect(() => getRoofGCp(10, 4 as never, 'Flat')).toThrow('Roof zone');
    expect(() => getRoofGCp(NaN, 1, 'Flat')).toThrow(/effective wind area/i);
    expect(() => getRoofGCp(0, 1, 'Flat')).toThrow(/positive number/); // Review 07: zero and negative areas too
    expect(() => getRoofGCp(-5, 1, 'Flat')).toThrow(/positive number/);
    expect(() => calculateRoofPressure({ qh: 48, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Open' as never })).toThrow('Enclosure type');
    expect(() => calculateRoofPressure({ qh: NaN, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Enclosed' })).toThrow('Velocity pressure');
  });
});

// ----------------------------------------------------------------------------
// Review 07 x Review 08 — behaviour that exists only with both applied:
// the Section 30.2.2 minimum and rounding away from zero on the Review 08 lines.
//
// Expected values are from a separate calculation, not from the code under test.
// ----------------------------------------------------------------------------
describe('Review 07 x Review 08: minimum and rounding on the Review 08 roof lines', () => {
  it('exact values at A = 10 sq ft, rounded away from zero (the two Review 07 roof reference cases)', () => {
    // 155 mph, Exposure C, h = 15 ft: Kz = 0.85; qh x Kd = 0.00256 x 0.85 x 0.85 x 155^2 = 44.43664 psf; flat roof
    const q1 = calculateVelocityPressure(calculateKz(15, 'C'), 1.0, 155);
    expect(q1).toBeCloseTo(44.43664, 5);
    const flat = calculateRoofPressure({ qh: q1, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(flat.zone1.positive).toBe(21.4); // 44.43664 x (0.3 + 0.18) = 21.3296
    expect(flat.zone1.negative).toBe(-83.6); // 44.43664 x (-1.7 - 0.18) = -83.5409
    expect(flat.zone2.negative).toBe(-110.3); // 44.43664 x (-2.3 - 0.18) = -110.2029
    expect(flat.zone3.negative).toBe(-150.2); // 44.43664 x (-3.2 - 0.18) = -150.1958
    // 175 mph, Exposure C, h = 12 ft (15 ft minimum): qh x Kd = 56.644 psf; gable 7 to 20 degrees
    const q2 = calculateVelocityPressure(calculateKz(12, 'C'), 1.0, 175);
    expect(q2).toBeCloseTo(56.644, 5);
    const gable = calculateRoofPressure({ qh: q2, effectiveWindArea: 10, roofType: 'Gable 7-20°', enclosureType: 'Enclosed' });
    expect(gable.zone1.positive).toBe(44.2); // 56.644 x (0.6 + 0.18) = 44.1823
    expect(gable.zone1.negative).toBe(-123.5); // 56.644 x (-2.0 - 0.18) = -123.4839
    expect(gable.zone2.negative).toBe(-163.2); // 56.644 x (-2.7 - 0.18) = -163.1347
    expect(gable.zone3.negative).toBe(-214.2); // 56.644 x (-3.6 - 0.18) = -214.1143
  });

  it('the 16 psf minimum and rounding away from zero apply to area-reduced roof pressures', () => {
    // Flat roof (Fig. 30.3-2A) at 100 sq ft, Review 08 lines: GCp + 0.2, Zone 1 -1.288, Zone 2 -1.770, Zone 3 -2.141
    const r = calculateRoofPressure({ qh: 40, effectiveWindArea: 100, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(r.zone1.positive).toBe(16); // 40 x (0.2 + 0.18) = 15.2 -> Section 30.2.2 minimum
    expect(r.zone1.negative).toBe(-58.8); // 40 x (-1.288 - 0.18) = -58.72 (rounding to nearest gives -58.7)
    expect(r.zone2.negative).toBe(-78.1); // 40 x (-1.77027 - 0.18) = -78.011
    expect(r.zone3.negative).toBe(-92.9); // 40 x (-2.141 - 0.18) = -92.84 (rounding to nearest gives -92.8)
    // control: at 10 sq ft the positive pressure is above the minimum
    const c = calculateRoofPressure({ qh: 40, effectiveWindArea: 10, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(c.zone1.positive).toBe(19.2); // 40 x (0.3 + 0.18): an exact step is not pushed up to 19.3
    expect(c.zone1.negative).toBe(-75.2); // 40 x (-1.7 - 0.18)
  });

  it('review case report, flat roof at 100 sq ft: Review 08 lines with Review 07 rounding', () => {
    // qh x Kd = 47.9808 psf. The Review 07 patch alone reported the 10 sq ft values here:
    // -90.3 / -119.0 / -162.2 / +23.1 psf.
    const report = generateReport({ ...REPORT_BASE, roof: { roofType: 'Flat', effectiveArea: 100 } });
    expect(report.roofZonesAbsent).toEqual([]);
    expect(report.roofResults!.zone1!.negative).toBe(-70.5); // 47.9808 x (-1.288 - 0.18) = -70.4358
    expect(report.roofResults!.zone2!.negative).toBe(-93.6); // 47.9808 x (-1.770 - 0.18) = -93.5626
    expect(report.roofResults!.zone3.negative).toBe(-111.4); // 47.9808 x (-2.141 - 0.18) = -111.3634
    expect(report.roofResults!.zone3.positive).toBe(18.3); // 47.9808 x (0.2 + 0.18) = 18.2327 (nearest gives 18.2)
  });
});

// ----------------------------------------------------------------------------
// Finding 2 — explicit HVHZ selection vs county auto-detection
// ----------------------------------------------------------------------------
describe('Review 07 / F2: HVHZ selection', () => {
  const entered = { ...REVIEW_CASE, exposureCategory: 'B' as const };

  it('an explicit HVHZ selection with an unrecognized county is rejected, not silently ignored', () => {
    for (const county of ['Palm Beach', 'Fort Lauderdale', 'Monroe']) {
      const errors = validateInput({ ...entered, county, isHVHZ: true });
      expect(errors.some((e) => e.field === 'isHVHZ')).toBe(true);
      expect(() => calculate({ ...entered, county, isHVHZ: true })).toThrow('HVHZ was selected');
    }
  });

  it.each([
    ['Miami-Dade County, FL', 175],
    ['Miami-Dade, FL', 175],
    ['Miami\u2013Dade', 175],
    ['Miami Dade County Florida', 175],
    ['Broward County, Florida', 170],
    ['Broward Co.', 170],
    ['County of Broward', 170],
  ])('county text %s resolves to the HVHZ and FBC 1620.2/1620.3 values are applied', (county, speed) => {
    const r = calculate({ ...entered, county, isHVHZ: true });
    expect(r.input.ultimateWindSpeed).toBe(speed);
    expect(r.input.exposureCategory).toBe('C');
    expect(r.input.isHVHZ).toBe(true);
    expect(r.warnings.some((w) => w.includes('HVHZ Override'))).toBe(true);
  });

  it('explicit selection and auto-detection give the same pressures (Miami-Dade, RC II)', () => {
    const flagged = calculate({ ...entered, county: 'Miami-Dade', isHVHZ: true });
    const detected = calculate({ ...entered, county: 'Miami-Dade', isHVHZ: false });
    expect(detected.zone5).toEqual(flagged.zone5);
    expect(detected.zone4).toEqual(flagged.zone4);
    // independent: 0.00256 x 0.98 x 0.85 x 175^2 x 1.58 = 103.185 -> 103.2
    expect(flagged.zone5.negative).toBe(-103.2);
    expect(detected.warnings.some((w) => w.includes('HVHZ Auto-Detected'))).toBe(true);
  });

  it('isHVHZ must be a boolean ("false" is not read as a selection)', () => {
    const errors = validateInput({ ...entered, isHVHZ: 'false' as unknown as boolean });
    expect(errors.some((e) => e.field === 'isHVHZ')).toBe(true);
  });

  it('report: flagged HVHZ with an unresolvable county throws; resolvable text applies the overrides', () => {
    expect(() => generateReport({ ...REPORT_BASE, exposureCategory: 'B', county: 'Palm Beach', isHVHZ: true })).toThrow('HVHZ was selected');
    const r = generateReport({ ...REPORT_BASE, exposureCategory: 'B', county: 'Miami-Dade County, FL', isHVHZ: true });
    expect(r.project.ultimateWindSpeed).toBe(175);
    expect(r.project.exposureCategory).toBe('C');
    expect(r.openingResults[0].designPressureNegative).toBeLessThan(-90);
  });

  it('report: project.isHVHZ is the resolved status (drives the printed "(HVHZ)" label)', () => {
    const detected = generateReport({ ...REPORT_BASE, county: 'Miami-Dade', isHVHZ: false });
    expect(detected.project.isHVHZ).toBe(true);
    expect(detected.project.ultimateWindSpeed).toBe(175);
    const control = generateReport({ ...REPORT_BASE });
    expect(control.project.isHVHZ).toBe(false);
    expect(control.project.ultimateWindSpeed).toBe(150);
  });

  it('report: a Dade County outside Florida is not treated as HVHZ; flagging HVHZ there is an error', () => {
    const ga = generateReport({ ...REPORT_BASE, state: 'GA', county: 'Dade', isHVHZ: false });
    expect(ga.project.ultimateWindSpeed).toBe(150);
    expect(ga.project.isHVHZ).toBe(false);
    expect(ga.warnings.some((w) => w.includes('HVHZ'))).toBe(false);
    expect(() => generateReport({ ...REPORT_BASE, state: 'GA', county: 'Dade', isHVHZ: true })).toThrow('only in Florida');
  });

  it('resolveHVHZ / normalizeCounty unit behaviour', () => {
    expect(normalizeCounty('Miami-Dade County, FL')).toBe('Miami-Dade');
    expect(normalizeCounty('Fort Lauderdale')).toBeNull(); // cities are not mapped to counties
    expect(resolveHVHZ('Orange', false)).toEqual({ config: null, autoDetected: false }); // control
    expect(resolveHVHZ('Broward', false).autoDetected).toBe(true);
    expect(resolveHVHZ('Broward', true).autoDetected).toBe(false);
  });

  it('an invalid risk category can no longer skip the Section 1620.2 minimum', () => {
    expect(() => applyHVHZOverrides('Miami-Dade', 150, 'C', 5 as never)).toThrow('Risk category');
    expect(() => generateReport({ ...REPORT_BASE, county: 'Miami-Dade', riskCategory: 5 as never })).toThrow('riskCategory');
  });
});

// ----------------------------------------------------------------------------
// Finding 3 — wall GCp (Figure 30.3-1)
// ----------------------------------------------------------------------------
describe('Review 07 / F3: wall GCp follows the Figure 30.3-1 line', () => {
  it.each([
    [10, 1.0, -1.1, -1.4],
    [20, 0.9468, -1.0468, -1.2937],
    [50, 0.8766, -0.9766, -1.1532],
    [100, 0.8234, -0.9234, -1.0468],
    [200, 0.7703, -0.8703, -0.9405],
    [500, 0.7, -0.8, -0.8],
    [1000, 0.7, -0.8, -0.8],
  ])('A = %i sq ft', (area, pos, z4, z5) => {
    expect(getGCp(area, 4).positive).toBeCloseTo(pos, 4);
    expect(getGCp(area, 5).positive).toBeCloseTo(pos, 4);
    expect(getGCp(area, 4).negative).toBeCloseTo(z4, 4);
    expect(getGCp(area, 5).negative).toBeCloseTo(z5, 4);
  });

  it.each([10, 20, 50, 100, 500])('review case, A = %i sq ft: reported pressure brackets the independent value from above', (area) => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: area });
    const e = EXPECTED_WALL[area];
    const check = (reported: number, expected: number) => {
      expect(Math.abs(reported)).toBeGreaterThanOrEqual(Math.abs(expected) - 1e-4); // never below
      expect(Math.abs(reported)).toBeLessThan(Math.abs(expected) + 0.1 + 1e-4); // within one display step
      expect(Math.sign(reported)).toBe(Math.sign(expected));
    };
    check(r.zone4.positive, e.pos);
    check(r.zone5.positive, e.pos);
    check(r.zone4.negative, e.z4);
    check(r.zone5.negative, e.z5);
  });

  it('A = 100 sq ft: a +47 psf rating no longer passes (demand is +48.2, was reported as +47.0)', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 100 });
    expect(r.zone4.positive).toBe(48.2);
    expect(compareProduct(r, { name: 's', ratedPositive: 47.0, ratedNegative: 100, ratingBasis: 'strength' }).overallPass).toBe(false);
    expect(compareProduct(r, { name: 's', ratedPositive: 48.2, ratedNegative: 100, ratingBasis: 'strength' }).overallPass).toBe(true); // control
  });

  /**
   * Miami-Dade County wind load chart for openings in walls (Board and Code
   * Administration Division memorandum, 26 Jan 2024): ASCE 7-22 Chapter 30,
   * FBC 2023 1620.2/1620.3, 175 mph, Exposure C, Kd 0.85, ASD, whole psf.
   * [area, zone 4 +, zone 4 -, zone 5 -]
   */
  const MIAMI_DADE: Record<number, Array<[number, number, number, number]>> = {
    15: [[10, 40, 43, 54], [20, 38, 42, 50], [50, 36, 39, 45], [100, 34, 37, 42], [500, 30, 33, 33]],
    30: [[10, 46, 50, 62], [20, 44, 48, 58], [50, 42, 45, 52], [100, 39, 43, 48], [500, 35, 38, 38]],
  };

  it.each([15, 30])('ASD pressures agree with the Miami-Dade county chart at h = %i ft (within 0.75 psf of whole-psf values)', (h) => {
    for (const [area, pos, z4, z5] of MIAMI_DADE[h]) {
      const r = calculate({ ...REVIEW_CASE, county: 'Miami-Dade', isHVHZ: true, ultimateWindSpeed: 175, meanRoofHeight: h, effectiveWindArea: area });
      expect(Math.abs(r.zone4.asd.positive - pos)).toBeLessThanOrEqual(0.75);
      expect(Math.abs(Math.abs(r.zone4.asd.negative) - z4)).toBeLessThanOrEqual(0.75);
      expect(Math.abs(Math.abs(r.zone5.asd.negative) - z5)).toBeLessThanOrEqual(0.75);
    }
  });

  it('getGCp rejects anything but wall zones 4 and 5', () => {
    expect(() => getGCp(10, 3 as never)).toThrow('Wall zone');
  });
});

// ----------------------------------------------------------------------------
// Finding 4 — minimum design pressure (ASCE 7-22 Section 30.2.2)
// ----------------------------------------------------------------------------
describe('Review 07 / F4: 16 psf minimum', () => {
  it('100 mph, Exposure B, h = 15 ft, A = 100 sq ft reports +16.0 / -16.0 (was +12.2 / -14.0)', () => {
    const r = calculate({ ...REVIEW_CASE, ultimateWindSpeed: 100, exposureCategory: 'B', meanRoofHeight: 15, effectiveWindArea: 100 });
    expect(r.zone4.positive).toBe(16);
    expect(r.zone4.negative).toBe(-16);
    expect(r.zone4.asd.positive).toBe(9.6);
    expect(r.warnings.some((w) => w.includes('Section 30.2.2'))).toBe(true);
  });

  it('control: the review case is not affected and carries no minimum-pressure warning', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 500 });
    expect(r.zone4.positive).toBe(42.3);
    expect(r.warnings.some((w) => w.includes('Section 30.2.2'))).toBe(false);
  });

  it('calculateDesignPressure applies the minimum in both directions', () => {
    const p = calculateDesignPressure(8, 1.0, -1.1);
    expect(p.positive).toBe(16);
    expect(p.negative).toBe(-16);
    expect(p.minimumGoverns).toEqual({ positive: true, negative: true });
  });
});

// ----------------------------------------------------------------------------
// Finding 5 — rounding, comparison basis and sign of ratings
// ----------------------------------------------------------------------------
describe('Review 07 / F5: decision uses demand that is never rounded down', () => {
  it('roundDemand rounds away from zero and tolerates floating-point noise', () => {
    expect(roundDemand(75.8097)).toBe(75.9);
    expect(roundDemand(-75.8097)).toBe(-75.9);
    expect(roundDemand(59.00000000000001)).toBe(59);
    expect(roundDemand(50 * (1.0 + 0.18))).toBe(59);
    expect(roundDemand(59.0000001)).toBe(59.1);
    expect(roundDemand(0)).toBe(0);
  });

  it('review case, A = 10 sq ft: a 75.8 psf suction rating is below the 75.8097 psf demand and FAILS', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 10 });
    expect(r.zone5.negative).toBe(-75.9);
    const just = compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: 75.8, ratingBasis: 'strength' });
    expect(just.overallPass).toBe(false);
    expect(just.margin.negative).toBeLessThan(0); // a deficit never displays as 0.0
    expect(compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: 75.85, ratingBasis: 'strength' }).margin.negative).toBeLessThan(0);
    expect(compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: 75.9, ratingBasis: 'strength' }).overallPass).toBe(true); // control
    expect(compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: 75.7, ratingBasis: 'strength' }).overallPass).toBe(false); // control
  });

  it('Kz is interpolated without rounding (Exposure B, 15.5 ft is 0.575, not 0.57)', () => {
    expect(calculateKz(15.5, 'B')).toBeCloseTo(0.575, 10);
    expect(calculateKz(32.5, 'D')).toBeCloseTo(1.175, 10);
    expect(calculateKz(30, 'C')).toBe(0.98); // control: table rows are exact
  });

  it('over a grid of inputs the reported demand is never below the unrounded demand', () => {
    let checked = 0;
    for (const exposure of ['B', 'C', 'D'] as const) {
      for (let h = 15; h <= 60; h += 0.5) {
        for (let v = 85; v <= 200; v += 5) {
          const r = calculate({ ...REVIEW_CASE, exposureCategory: exposure, meanRoofHeight: h, ultimateWindSpeed: v, effectiveWindArea: 10 });
          const unrounded = Math.max(0.00256 * calculateKz(h, exposure) * 0.85 * v * v * 1.58, 16);
          expect(Math.abs(r.zone5.negative)).toBeGreaterThanOrEqual(unrounded - 1e-9);
          expect(Math.abs(r.zone5.negative)).toBeLessThan(unrounded + 0.1 + 1e-9);
          const atReported = compareProduct(r, { name: 's', ratedPositive: 999, ratedNegative: Math.abs(r.zone5.negative), ratingBasis: 'strength' });
          expect(atReported.overallPass).toBe(true); // a rating equal to the reported demand is adequate
          checked++;
        }
      }
    }
    expect(checked).toBe(3 * 91 * 24);
  });

  it('a suction rating entered with a minus sign is read as a magnitude and reported', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 10 });
    const signed = compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: -90, ratingBasis: 'strength' });
    expect(signed.overallPass).toBe(true);
    expect(signed.margin.negative).toBeCloseTo(14.1, 5);
    expect(signed.warnings.some((w) => w.includes('interpreted as a magnitude'))).toBe(true);
    expect(compareProduct(r, { name: 's', ratedPositive: 100, ratedNegative: -70, ratingBasis: 'strength' }).overallPass).toBe(false); // control
  });

  it('unusable ratings throw instead of producing a decision', () => {
    const r = calculate({ ...REVIEW_CASE });
    expect(() => compareProduct(r, { name: 's', ratedPositive: NaN, ratedNegative: 90 })).toThrow('ratedPositive');
    expect(() => compareProduct(r, { name: 's', ratedPositive: -55, ratedNegative: 90 })).toThrow('ratedPositive');
    expect(() => compareProduct(r, { name: 's', ratedPositive: 55, ratedNegative: 0 })).toThrow('ratedNegative');
    expect(() => compareProduct(r, { name: 's', ratedPositive: 55, ratedNegative: 90, ratingBasis: 'ASD' as never })).toThrow('ratingBasis');
  });
});

describe('Review 07: pressure basis is explicit', () => {
  const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 10 });

  it('output states the basis and carries ASD equivalents computed from unrounded pressures', () => {
    expect(r.pressureBasis).toBe('strength');
    expect(r.criticalPressure).toEqual({ positive: 56.7, negative: 75.9 });
    expect(r.criticalPressureASD).toEqual({ positive: 34.0, negative: 45.5 }); // 0.6 x 56.6173 / 75.8097
    expect(r.zone5.asd).toEqual({ positive: 34.0, negative: -45.5 });
    expect(r.intermediate.velocityPressure).toBeCloseTo(47.98, 2); // qh x Kd
    expect(r.intermediate.velocityPressureExcludingKd).toBeCloseTo(56.45, 2); // Eq. 26.10-1 qh
  });

  it('an ASD-rated product is compared with the ASD demand', () => {
    const pass = compareProduct(r, { name: 's', ratedPositive: 34.0, ratedNegative: 45.5, ratingBasis: 'asd' });
    expect(pass.overallPass).toBe(true);
    expect(pass.basis).toBe('asd');
    expect(pass.requiredPressure).toEqual({ positive: 34.0, negative: 45.5 });
    expect(compareProduct(r, { name: 's', ratedPositive: 34.0, ratedNegative: 45.4, ratingBasis: 'asd' }).overallPass).toBe(false);
  });

  it('with no stated basis the comparison stays on the strength-level demand and says so', () => {
    const c = compareProduct(r, { name: 's', ratedPositive: 60, ratedNegative: 70 });
    expect(c.basis).toBe('strength');
    expect(c.basisAssumed).toBe(true);
    expect(c.overallPass).toBe(false); // 70 < 75.9 strength level
    expect(c.warnings.some((w) => w.includes('Rating basis not stated'))).toBe(true);
    const stated = compareProduct(r, { name: 's', ratedPositive: 60, ratedNegative: 70, ratingBasis: 'strength' });
    expect(stated.warnings.some((w) => w.includes('Rating basis not stated'))).toBe(false);
  });
});

describe('Review 07: force uses the tributary area', () => {
  it('defaults to the effective wind area and reports which area was used (control)', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 10 });
    expect(r.loadArea).toBe(10);
    expect(r.zone5.loads.negative).toBe(-759); // -75.9 x 10
  });

  it('a 48 sq ft unit checked with a 10 sq ft effective wind area is loaded on 48 sq ft', () => {
    const r = calculate({ ...REVIEW_CASE, effectiveWindArea: 10, tributaryArea: 48 });
    expect(r.zone5.negative).toBe(-75.9); // coefficient still from the 10 sq ft effective wind area
    expect(r.loadArea).toBe(48);
    expect(r.zone5.loads.negative).toBe(-3643.2); // -75.9 x 48 (was -758 lbf)
    expect(r.warnings.some((w) => w.includes('tributary area'))).toBe(true);
  });

  it('rejects an unusable tributary area', () => {
    expect(validateInput({ ...REVIEW_CASE, tributaryArea: 0 }).some((e) => e.field === 'tributaryArea')).toBe(true);
    expect(validateInput({ ...REVIEW_CASE, tributaryArea: NaN }).some((e) => e.field === 'tributaryArea')).toBe(true);
  });
});

describe('Review 07: generateReport() input guards', () => {
  it.each([
    ['wind speed below any mapped value', { ultimateWindSpeed: 10 }, 'ultimateWindSpeed'],
    ['unknown exposure', { exposureCategory: 'X' as never }, 'exposureCategory'],
    ['Ke = 0', { groundElevationFactor: 0 }, 'groundElevationFactor'],
    ['Kzt < 1', { topographicFactor: 0.5 }, 'topographicFactor'],
    ['roof area NaN', { roof: { roofType: 'Flat' as const, effectiveArea: NaN } }, 'roof.effectiveArea'],
    ['unknown enclosure', { enclosureType: 'Open' as never }, 'enclosureType'],
  ])('%s is rejected', (_label, patch, field) => {
    expect(() => generateReport({ ...REPORT_BASE, ...patch })).toThrow(field);
  });

  it('a wall opening in a zone other than 4 or 5 is rejected (was silently treated as zone 5)', () => {
    expect(() => generateReport({ ...REPORT_BASE, openings: [{ ...REPORT_BASE.openings[0], zone: 3 as never }] })).toThrow('wall zone');
  });

  it('control: the review case still produces a report with strength and ASD pressures', () => {
    const r = generateReport({ ...REPORT_BASE });
    expect(r.pressureBasis).toBe('strength');
    expect(r.commonFactors.qh).toBeCloseTo(47.98, 2);
    expect(r.commonFactors.qhExcludingKd).toBeCloseTo(56.45, 2);
    // 36 x 80 in. = 20 sq ft, zone 5: 47.9808 x (1.2937 + 0.18) = 70.709 -> -70.8
    expect(r.openingResults[0].designPressureNegative).toBe(-70.8);
    expect(r.openingResults[0].designPressureNegativeASD).toBe(-42.5);
  });
});

describe('Review 07: response echoes both the request and the values used', () => {
  it('enteredInput is the request; input holds the adjusted values', () => {
    const request: CalculatorInput = { ...REVIEW_CASE, county: 'Broward', exposureCategory: 'B' };
    const r = calculate(request);
    expect(r.enteredInput).toEqual(request);
    expect(r.input.ultimateWindSpeed).toBe(170);
    expect(r.input.exposureCategory).toBe('C');
    expect(r.input.isHVHZ).toBe(true);
  });
});

describe('Review 07: documented example matches the engine', () => {
  it('the package doc-comment example (Broward, 170 mph, Exp C, h = 12 ft, 20 sq ft)', () => {
    const r = calculate({
      county: 'Broward',
      isHVHZ: true,
      ultimateWindSpeed: 170,
      exposureCategory: 'C',
      meanRoofHeight: 12,
      buildingLength: 50,
      buildingWidth: 50,
      effectiveWindArea: 20,
    });
    expect(r.criticalPressure).toEqual({ positive: 60.3, negative: 78.8 });
    expect(r.criticalPressureASD).toEqual({ positive: 36.2, negative: 47.3 });
    expect(r.zone5.negative).toBe(-78.8);
    const c = compareProduct(r, { name: 'MasterCraft Impact Door', ratedPositive: 55, ratedNegative: 90, ratingBasis: 'asd' });
    expect(c.overallPass).toBe(true);
  });
});

describe('Roof GCp is not rounded before the pressure is taken', () => {
  it('flat roof, Zone 3, Exposure C, 180 mph, h = 30 ft, 81 sq ft', () => {
    // GCp = -3.2 + 1.8 ln(8.1)/ln(50) = -2.237477; qh x Kd = 0.00256 x 0.85 x Kz x 180^2
    const qh = calculateVelocityPressure(calculateKz(30, 'C'), 1.0, 180);
    const exact = qh * (-3.2 + (1.8 * Math.log(8.1)) / Math.log(50) - 0.18);
    const r = calculateRoofPressure({ qh, effectiveWindArea: 81, roofType: 'Flat', enclosureType: 'Enclosed' });
    expect(r.zone3.negative).toBeCloseTo(-Math.ceil(-exact * 10) / 10, 6);
    expect(r.zone3.negative).toBe(-167.1); // -167.0 when GCp was rounded to 3 decimals first
  });
});
