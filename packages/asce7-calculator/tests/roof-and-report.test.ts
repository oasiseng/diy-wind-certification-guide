import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  getRoofGCp,
  getRoofFigure,
  getRoofZonesAbsent,
  getRoofAreaLimit,
  ROOF_AREA_REDUCTION,
  calculateRoofPressure,
  calculateKz,
  calculateVelocityPressure,
  calculateZoneEndWidth,
  generateReport,
} from '../src/index';
import type { RoofType, RoofZone } from '../src/index';

// ============================================================
// ROOF C&C: WHERE THE EXPECTED VALUES COME FROM
//
// The roof values below are not read back from roof-formulas.ts. They come from:
//   [E1]  ASCE 7-22 Errata 1 (effective 20 September 2024), pp. E20 and E32: the graph of Fig. 30.3-2A and the
//         commentary equations of Tables C30.3-2, -4, -5 and -8 as ASCE reprints them there. The GCp values marked
//         [E1] were worked out from those equations for the Review 08 audit of this package.
//   [E2]  ASCE 7-22 Errata 2 (effective 27 May 2025), p. E39: the plan of Fig. 30.3-2A (Zone 2 strip 0.6h wide,
//         Zone 1 the next 0.6h, Zone 3 an L of 0.6h by 0.2h at each corner).
//   [IRC] 2024 IRC Table R301.2.1(1) and Figure R301.2.1 as printed on codes.iccsafe.org. The table is ASD, h = 30 ft,
//         Exposure B with Kh rounded to 0.70: p = 0.6 x 0.85 x 0.00256 x 0.70 x V^2 x (GCp -/+ 0.18), printed to
//         0.1 psf, so those cases allow 0.08 psf. It is the only outside check used for Figs. 30.3-2B and 2E, and
//         it stops at 100 sq ft.
// Two things have no outside source here and are marked where they are tested: monoslope roofs over 3 degrees, and
// the lines of Figs. 30.3-2B and 2E above 100 sq ft.
// ============================================================

const VERIFIED_TYPES: RoofType[] = [
  'Flat', 'Gable ≤7°', 'Gable 7-20°', 'Gable 20-27°', 'Gable 27-45°', 'Hip 7-20°', 'Hip 20-27°', 'Monoslope ≤3°',
];
const ALL_TYPES: RoofType[] = [...VERIFIED_TYPES, 'Monoslope 3-10°', 'Monoslope 10-30°'];
const ZONES: RoofZone[] = [1, 2, 3];

type Spot = Record<number, number>;
/**
 * Compare getRoofGCp with spot values { area: GCp } for the positive line and each zone.
 * getRoofGCp returns three decimals and the spot values have four, so 0.0006 is allowed.
 */
function expectSpots(roofType: RoofType, rows: { pos: Spot; 1: Spot; 2: Spot; 3: Spot }) {
  for (const [area, want] of Object.entries(rows.pos)) {
    expect(Math.abs(getRoofGCp(+area, 1, roofType).positive - want), `${roofType} GCp+ at ${area} sq ft`).toBeLessThanOrEqual(0.0006);
  }
  for (const zone of ZONES) {
    for (const [area, want] of Object.entries(rows[zone])) {
      expect(Math.abs(getRoofGCp(+area, zone, roofType).negative - want), `${roofType} Zone ${zone} at ${area} sq ft`).toBeLessThanOrEqual(0.0006);
    }
  }
}

/**
 * Hand value against a reported pressure. The package reports a pressure to 0.1 psf rounded away from zero
 * (Review 07: roundDemand; qh itself is no longer rounded first) and the hand values here are typed to 0.1 psf, so
 * a reported pressure can sit up to about 0.15 psf from the hand value. Review 08's allowance of 0.25 psf is kept.
 */
const expectPsf = (got: number, hand: number, what: string) => expect(Math.abs(got - hand), what).toBeLessThanOrEqual(0.25);

/** 2024 IRC Table R301.2.1(1) basis: ASD pressure in psf at wind speed V (mph) */
const ircPressure = (V: number, gcp: number) => 0.6 * 0.85 * 0.00256 * 0.7 * V * V * (gcp + (gcp > 0 ? 0.18 : -0.18));

describe('Roof C&C Calculator — ASCE 7-22 Accuracy', () => {
  // ----- GCp against the figures -----
  describe('GCp against ASCE 7-22 Errata 1 [E1]', () => {
    // Fig. 30.3-2A (Table C30.3-2). The same figure serves flat roofs, gable roofs up to 7° and monoslope roofs up to 3°.
    for (const roofType of ['Flat', 'Gable ≤7°', 'Monoslope ≤3°'] as RoofType[]) {
      it(`${roofType}: Fig. 30.3-2A`, () => {
        expectSpots(roofType, {
          pos: { 10: 0.3, 15: 0.2824, 60: 0.2222, 100: 0.2, 500: 0.2 },
          1: { 10: -1.7, 60: -1.3794, 100: -1.288, 250: -1.124, 500: -1.0 },
          2: { 10: -2.3, 60: -1.8878, 100: -1.7703, 250: -1.5595, 500: -1.4 },
          3: { 10: -3.2, 60: -2.3755, 100: -2.1405, 250: -1.7189, 500: -1.4 },
        });
      });
    }

    it('Gable 20-27°: Fig. 30.3-2C', () => {
      expectSpots('Gable 20-27°', {
        pos: { 10: 0.6, 30: 0.49, 75: 0.3982, 200: 0.3, 500: 0.3 },
        1: { 10: -1.5, 30: -1.2433, 75: -1.0292, 200: -0.8, 500: -0.8 },
        2: { 10: -2.5, 30: -1.8797, 75: -1.3624, 100: -1.2, 500: -1.2 },
        3: { 10: -3.0, 30: -2.2366, 75: -1.5999, 100: -1.4, 500: -1.4 },
      });
    });

    it('Gable 27-45°: Fig. 30.3-2D', () => {
      expectSpots('Gable 27-45°', {
        pos: { 10: 0.9, 30: 0.7533, 75: 0.631, 200: 0.5, 500: 0.5 },
        1: { 10: -1.8, 30: -1.3229, 75: -0.9249, 100: -0.8, 500: -0.8 },
        2: { 10: -2.0, 30: -1.6333, 75: -1.3274, 200: -1.0, 500: -1.0 },
        3: { 10: -2.5, 30: -1.9499, 75: -1.4911, 200: -1.0, 500: -1.0 },
      });
    });

    it('Hip 20-27°: Fig. 30.3-2F', () => {
      expectSpots('Hip 20-27°', {
        pos: { 10: 0.7, 30: 0.5092, 75: 0.35, 100: 0.3, 500: 0.3 },
        1: { 10: -1.4, 30: -1.1137, 75: -0.875, 100: -0.8, 500: -0.8 },
        2: { 10: -2.0, 30: -1.5229, 75: -1.1249, 100: -1.0, 500: -1.0 },
        3: { 10: -2.0, 30: -1.5229, 75: -1.1249, 100: -1.0, 500: -1.0 },
      });
    });
  });

  describe('Pressures against the printed 2024 IRC table [IRC], 90 mph', () => {
    const cases: [RoofType, 'pos' | RoofZone, number, number][] = [
      // Gable roof > 7 to 20 degrees (Fig. 30.3-2B)
      ['Gable 7-20°', 'pos', 10, 5.8], ['Gable 7-20°', 'pos', 20, 5.3], ['Gable 7-20°', 'pos', 100, 4.1],
      ['Gable 7-20°', 1, 10, -16.2], ['Gable 7-20°', 1, 20, -13.9], ['Gable 7-20°', 1, 50, -10.9], ['Gable 7-20°', 1, 100, -8.6],
      ['Gable 7-20°', 2, 10, -21.3], ['Gable 7-20°', 2, 20, -18.4], ['Gable 7-20°', 2, 100, -11.7],
      ['Gable 7-20°', 3, 10, -28.0], ['Gable 7-20°', 3, 50, -18.7], ['Gable 7-20°', 3, 100, -14.7],
      // Hipped roof > 7 to 20 degrees (Fig. 30.3-2E)
      ['Hip 7-20°', 'pos', 10, 6.5], ['Hip 7-20°', 'pos', 100, 3.6],
      ['Hip 7-20°', 1, 10, -14.7], ['Hip 7-20°', 1, 50, -10.7], ['Hip 7-20°', 1, 100, -9.0],
      ['Hip 7-20°', 2, 10, -19.1], ['Hip 7-20°', 2, 50, -14.7], ['Hip 7-20°', 2, 100, -12.8],
      ['Hip 7-20°', 3, 10, -20.6], ['Hip 7-20°', 3, 50, -15.8], ['Hip 7-20°', 3, 100, -13.8],
      // A second source for three figures that [E1] also covers
      ['Gable 20-27°', 1, 10, -12.4], ['Gable 20-27°', 2, 20, -17.0], ['Gable 20-27°', 3, 50, -15.3], ['Gable 20-27°', 'pos', 50, 4.6],
      ['Gable 27-45°', 1, 20, -12.4], ['Gable 27-45°', 2, 50, -12.2], ['Gable 27-45°', 3, 20, -17.3], ['Gable 27-45°', 'pos', 10, 8.0],
      ['Hip 20-27°', 1, 20, -10.4], ['Hip 20-27°', 2, 50, -11.0], ['Hip 20-27°', 3, 100, -8.7],
    ];
    for (const [roofType, line, area, printed] of cases) {
      it(`${roofType}, ${line === 'pos' ? 'positive' : 'Zone ' + line}, ${area} sq ft = ${printed} psf`, () => {
        const gcp = line === 'pos' ? getRoofGCp(area, 1, roofType).positive : getRoofGCp(area, line, roofType).negative;
        expect(Math.abs(ircPressure(90, gcp) - printed)).toBeLessThanOrEqual(0.08);
      });
    }

    it('Fig. 30.3-2A is NOT pinned to the IRC "0 to 7 degrees" block', () => {
      // That block prints -46.8 psf for Zone 3 at 100 sq ft and 180 mph, which back-calculates to GCp = -1.40: the
      // 500 sq ft value of the figure. Fig. 30.3-2A and Table C30.3-2 [E1] give -2.14 at 100 sq ft, which is
      // -68.7 psf on the same basis. This case fails if the low-slope lines are ever changed to match the IRC block.
      const p = ircPressure(180, getRoofGCp(100, 3, 'Flat').negative);
      expect(Math.abs(p - -68.7)).toBeLessThanOrEqual(0.08);
      expect(Math.abs(p)).toBeGreaterThan(46.8 + 20);
    });
  });

  describe('GCp lines: ends and shape', () => {
    it('Areas below 10 sq ft take the 10 sq ft value', () => {
      for (const roofType of ALL_TYPES) {
        for (const zone of ZONES) {
          expect(getRoofGCp(5, zone, roofType)).toEqual(getRoofGCp(10, zone, roofType));
        }
      }
      expect(getRoofGCp(5, 2, 'Flat').negative).toBe(-2.3); // [E1]
    });

    it('The lines do not all end at 500 sq ft: above 7° they end at 100 or 200 sq ft [E1]', () => {
      // Fig. 30.3-2C Zone 3 reaches -1.4 at 100 sq ft; Fig. 30.3-2D Zone 2 reaches -1.0 at 200 sq ft
      expect(getRoofGCp(100, 3, 'Gable 20-27°').negative).toBe(-1.4);
      expect(getRoofGCp(500, 3, 'Gable 20-27°').negative).toBe(-1.4);
      expect(getRoofGCp(150, 2, 'Gable 27-45°').negative).toBeLessThan(-1.0);
      expect(getRoofGCp(200, 2, 'Gable 27-45°').negative).toBe(-1.0);
      // Fig. 30.3-2A does run to 500 sq ft
      expect(getRoofGCp(400, 1, 'Flat').negative).toBeLessThan(getRoofGCp(500, 1, 'Flat').negative);
      expect(getRoofGCp(800, 1, 'Flat').negative).toBe(-1.0);
    });

    it('Figs. 30.3-2B and 2E above 100 sq ft: NOT independently sourced (records the roof-wind-calculator end points)', () => {
      // [IRC] stops at 100 sq ft. These end points are the ones in roof-wind-calculator's cc-wind.js and still need
      // an engineer's check against the figures. A change here must come with a source. They are used only when the
      // reduction is taken along the whole line ('full'), which is not the package setting: see the next test.
      expect(getRoofGCp(300, 1, 'Gable 7-20°', 'full').negative).toBe(-0.5);
      expect(getRoofGCp(200, 2, 'Gable 7-20°', 'full').negative).toBe(-1.0);
      expect(getRoofGCp(200, 1, 'Gable 7-20°', 'full').positive).toBe(0.3);
      expect(getRoofGCp(200, 1, 'Hip 7-20°', 'full').negative).toBe(-0.8);
      expect(getRoofGCp(200, 2, 'Hip 7-20°', 'full').negative).toBe(-1.3);
      expect(getRoofGCp(200, 3, 'Hip 7-20°', 'full').negative).toBe(-1.4);
    });

    it('The area reduction stops where the outside check stops: Figs. 30.3-2B and 2E keep their 100 sq ft values', () => {
      expect(ROOF_AREA_REDUCTION).toBe('confirmed');
      // By hand on the lines: -2.0 + 1.5 ln(10)/ln(30) = -0.985; -2.7 + 1.7 ln(10)/ln(20) = -1.393;
      // -1.8 + 1.0 ln(10)/ln(20) = -1.031; -2.4 + 1.1 ln(10)/ln(20) = -1.555; -2.6 + 1.2 ln(10)/ln(20) = -1.678
      const held: [RoofType, [number, number, number], number][] = [
        ['Gable 7-20°', [-0.985, -1.393, -1.8], 0.369], // + : 0.6 - 0.3 ln(10)/ln(20)
        ['Hip 7-20°', [-1.031, -1.555, -1.678], 0.3],
      ];
      for (const [roofType, z, pos] of held) {
        for (const area of [100, 101, 200, 300, 500, 1000]) {
          ZONES.forEach((zone, i) => expect(getRoofGCp(area, zone, roofType).negative, `${roofType} Zone ${zone} at ${area}`).toBeCloseTo(z[i], 3));
          expect(getRoofGCp(area, 1, roofType).positive).toBeCloseTo(pos, 3);
        }
      }
      // Lines with an outside check over their whole length are not cut short
      for (const roofType of ['Flat', 'Gable ≤7°', 'Monoslope ≤3°', 'Gable 20-27°', 'Gable 27-45°', 'Hip 20-27°'] as RoofType[]) {
        expect(getRoofAreaLimit(roofType)).toBe(Infinity);
        for (const zone of ZONES) expect(getRoofGCp(400, zone, roofType)).toEqual(getRoofGCp(400, zone, roofType, 'full'));
      }
    });

    it('No area reduction on the unverified monoslope types, and none on any type when the switch is "none"', () => {
      for (const roofType of ['Monoslope 3-10°', 'Monoslope 10-30°'] as RoofType[]) {
        for (const zone of ZONES) expect(getRoofGCp(500, zone, roofType)).toEqual(getRoofGCp(10, zone, roofType));
      }
      for (const roofType of ALL_TYPES) {
        for (const zone of ZONES) expect(getRoofGCp(500, zone, roofType, 'none')).toEqual(getRoofGCp(10, zone, roofType));
      }
    });

    it('The positive coefficient depends on the effective wind area', () => {
      // [E1] Fig. 30.3-2A: 0.3 at 10 sq ft, 0.2 from 100 sq ft; Fig. 30.3-2D: 0.9 at 10 sq ft, 0.5 from 200 sq ft
      expect(getRoofGCp(10, 1, 'Flat').positive).toBe(0.3);
      expect(getRoofGCp(100, 1, 'Flat').positive).toBe(0.2);
      expect(getRoofGCp(10, 1, 'Gable 27-45°').positive).toBe(0.9);
      expect(getRoofGCp(200, 1, 'Gable 27-45°').positive).toBe(0.5);
    });

    it('Shape check (no outside source): uplift never grows with area, and Zone 3 >= Zone 2 >= Zone 1 in uplift', () => {
      const areas = [10, 14, 20, 35, 50, 75, 100, 150, 200, 300, 500, 1000];
      for (const roofType of VERIFIED_TYPES) {
        for (const zone of ZONES) {
          for (let i = 1; i < areas.length; i++) {
            expect(getRoofGCp(areas[i], zone, roofType).negative).toBeGreaterThanOrEqual(getRoofGCp(areas[i - 1], zone, roofType).negative);
          }
        }
        for (const area of areas) {
          const [z1, z2, z3] = ZONES.map((zone) => getRoofGCp(area, zone, roofType).negative);
          expect(z3, `${roofType} at ${area} sq ft`).toBeLessThanOrEqual(z2);
          expect(z2, `${roofType} at ${area} sq ft`).toBeLessThanOrEqual(z1);
        }
      }
    });

    it('An effective wind area that is not a number is refused', () => {
      expect(() => getRoofGCp(NaN, 1, 'Flat')).toThrow(/Effective wind area/);
      expect(() => getRoofGCp(Infinity, 1, 'Flat')).toThrow(/Effective wind area/);
      expect(() => getRoofGCp(undefined as unknown as number, 1, 'Flat')).toThrow(/Effective wind area/);
      expect(() => calculateRoofPressure({ qh: 50, effectiveWindArea: NaN, roofType: 'Flat', enclosureType: 'Enclosed' })).toThrow();
    });
  });

  describe('Roof types that are not verified', () => {
    it('Monoslope roofs over 3° are reported as unverified, the other eight types as verified', () => {
      for (const roofType of VERIFIED_TYPES) expect(getRoofFigure(roofType).verified, roofType).toBe(true);
      expect(getRoofFigure('Monoslope 3-10°').verified).toBe(false);
      expect(getRoofFigure('Monoslope 10-30°').verified).toBe(false);
      expect(getRoofFigure('Monoslope 3-10°').layout).toBe('unverified');
    });

    it('Their coefficients are the earlier, unchecked ones (a change here must come with a source)', () => {
      // Not ASCE-verified values: these only record what the package returns until Figs. 30.3-5A and 5B are checked.
      expect(getRoofGCp(10, 3, 'Monoslope 3-10°').negative).toBe(-3.5);
      expect(getRoofGCp(10, 3, 'Monoslope 10-30°').negative).toBe(-3.8);
    });
  });

  // ----- Where the zones are -----
  describe('Zone labels follow the figure', () => {
    it('Zone 3 is the corners on a low-slope roof, the ridge ends on a gable up to 27°, the eaves on a hip roof', () => {
      expect(getRoofFigure('Flat').zoneLabels[3]).toMatch(/corner/i); // [E2]
      expect(getRoofFigure('Flat').zoneLabels[2]).toMatch(/edge/i);
      expect(getRoofFigure('Gable 7-20°').zoneLabels[3]).toMatch(/ridge end/i); // [IRC] Figure R301.2.1
      expect(getRoofFigure('Gable 7-20°').zoneLabels[2]).toMatch(/rake/i);
      expect(getRoofFigure('Gable 27-45°').zoneLabels[3]).toMatch(/corner/i);
      expect(getRoofFigure('Gable 27-45°').zoneLabels[2]).toMatch(/rake/i);
      expect(getRoofFigure('Hip 7-20°').zoneLabels[3]).toMatch(/eave/i);
      expect(getRoofFigure('Hip 7-20°').zoneLabels[2]).toMatch(/hip/i);
      expect(getRoofFigure('Hip 20-27°').zoneLabels).toEqual(getRoofFigure('Hip 7-20°').zoneLabels);
    });

    it('Each roof type names its figure', () => {
      expect(getRoofFigure('Flat').figure).toBe('Figure 30.3-2A');
      expect(getRoofFigure('Monoslope ≤3°').figure).toBe('Figure 30.3-2A');
      expect(getRoofFigure('Gable 7-20°').figure).toBe('Figure 30.3-2B');
      expect(getRoofFigure('Gable 20-27°').figure).toBe('Figure 30.3-2C');
      expect(getRoofFigure('Gable 27-45°').figure).toBe('Figure 30.3-2D');
      expect(getRoofFigure('Hip 7-20°').figure).toBe('Figure 30.3-2E');
      expect(getRoofFigure('Hip 20-27°').figure).toBe('Figure 30.3-2F');
    });
  });

  describe('Zones that have no area on a narrow roof [E2]', () => {
    // h = 30 ft: 0.4h = 12 ft, 1.2h = 36 ft
    it('Low slope: no Zone 1 on a roof 1.2h wide or less', () => {
      expect(getRoofZonesAbsent('Flat', 60, 20, 30, 3)).toEqual([1]);
      expect(getRoofZonesAbsent('Flat', 20, 60, 30, 3)).toEqual([1]); // the order of the two dimensions does not matter
      expect(getRoofZonesAbsent('Gable ≤7°', 100, 36, 30, 3.6)).toEqual([1]); // exactly 1.2h: the strips just meet
      expect(getRoofZonesAbsent('Monoslope ≤3°', 100, 36.5, 30, 3.7)).toEqual([]);
    });

    it('Low slope: the corner zones cover a roof no wider than 0.4h and no longer than 1.2h', () => {
      expect(getRoofZonesAbsent('Flat', 30, 10, 30, 3)).toEqual([1, 2]);
      expect(getRoofZonesAbsent('Flat', 40, 10, 30, 3)).toEqual([1]); // longer than 1.2h: Zone 2 between the corners
    });

    it('Hip: no Zone 1 on a roof 4a wide or less, no Zone 2 on one 2a wide or less', () => {
      expect(getRoofZonesAbsent('Hip 7-20°', 30, 10, 12, 3)).toEqual([1]);
      expect(getRoofZonesAbsent('Hip 20-27°', 30, 6, 12, 3)).toEqual([1, 2]);
      expect(getRoofZonesAbsent('Hip 7-20°', 30, 12.5, 12, 3)).toEqual([]);
    });

    it('Controls: every zone is on an ordinary roof', () => {
      for (const roofType of ALL_TYPES) expect(getRoofZonesAbsent(roofType, 100, 50, 30, 5), roofType).toEqual([]);
    });
  });

  // ----- Full Roof Pressure Calculation -----
  describe('Full Roof Pressure — Hand Verification', () => {
    /**
     * REFERENCE CASE 1: Flat roof, Tampa area
     * V = 155 mph, Exposure C, h = 15 ft, Enclosed
     *
     * Step-by-step:
     *   Kz at 15 ft, Exp C = 0.85 (Table 26.10-1)
     *   qh = 0.00256 × 0.85 × 1.0 × 0.85 × 1.0 × 155² = 44.44 psf
     *   GCpi = ±0.18
     *
     * Flat roof, 10 sq ft area, GCp from Fig. 30.3-2A [E1]: +0.3, Zone 1 -1.7, Zone 2 -2.3, Zone 3 -3.2
     *   p+ = 44.44 × (0.3 + 0.18) = 21.3 psf (all zones)
     *   Zone 1: p- = 44.44 × (-1.7 - 0.18) = -83.5 psf
     *   Zone 2: p- = 44.44 × (-2.3 - 0.18) = -110.2 psf
     *   Zone 3: p- = 44.44 × (-3.2 - 0.18) = -150.2 psf
     */
    it('Reference Case 1: Flat roof, Tampa, 155 mph, Exp C (ASCE 7-22)', () => {
      const kz = calculateKz(15, 'C');
      expect(kz).toBe(0.85);
      const qh = calculateVelocityPressure(0.85, 1.0, 155);
      expect(qh).toBeCloseTo(44.4, 0);

      const result = calculateRoofPressure({
        qh,
        effectiveWindArea: 10,
        roofType: 'Flat',
        enclosureType: 'Enclosed',
      });

      expectPsf(result.zone1.positive, 21.3, 'Zone 1 +');
      expectPsf(result.zone1.negative, -83.5, 'Zone 1 -');
      expectPsf(result.zone2.positive, 21.3, 'Zone 2 +');
      expectPsf(result.zone2.negative, -110.2, 'Zone 2 -');
      expectPsf(result.zone3.positive, 21.3, 'Zone 3 +');
      expectPsf(result.zone3.negative, -150.2, 'Zone 3 -');
    });

    /**
     * REFERENCE CASE 2: Gable 7-20° roof, Miami-Dade
     * V = 175 mph, Exposure C, h = 12 ft, Enclosed
     *
     * Kz at 12 ft → use 15 ft min → 0.85 (Exp C)
     * qh = 0.00256 × 0.85 × 1.0 × 0.85 × 1.0 × 175² = 56.64 psf
     *
     * Gable 7-20°, 10 sq ft, GCp from Fig. 30.3-2B (checked against [IRC]): +0.6, Zone 1 -2.0, Zone 2 -2.7, Zone 3 -3.6
     *   p+ = 56.64 × (0.6 + 0.18) = 44.2 psf
     *   Zone 1: p- = 56.64 × (-2.0 - 0.18) = -123.5 psf
     *   Zone 2: p- = 56.64 × (-2.7 - 0.18) = -163.1 psf
     *   Zone 3: p- = 56.64 × (-3.6 - 0.18) = -214.1 psf
     */
    it('Reference Case 2: Gable 7-20°, Miami, 175 mph, Exp C', () => {
      const kz = calculateKz(12, 'C');
      expect(kz).toBe(0.85);
      const qh = calculateVelocityPressure(0.85, 1.0, 175);
      expect(qh).toBeCloseTo(56.6, 0);

      const result = calculateRoofPressure({
        qh,
        effectiveWindArea: 10,
        roofType: 'Gable 7-20°',
        enclosureType: 'Enclosed',
      });

      expectPsf(result.zone1.positive, 44.2, 'Zone 1 +');
      expectPsf(result.zone1.negative, -123.5, 'Zone 1 -');
      expectPsf(result.zone2.negative, -163.1, 'Zone 2 -');
      expectPsf(result.zone3.negative, -214.1, 'Zone 3 -');
    });

    /**
     * REFERENCE CASE 3 (Review 08 start point): V = 160 mph, Exposure C, h = 30 ft, 100 × 50 ft, A = 10 sq ft, Enclosed
     *
     *   Kz at 30 ft, Exp C = 0.98 (Table 26.10-1)
     *   qh = 0.00256 × 0.98 × 1.0 × 0.85 × 1.0 × 160² = 54.59 psf
     *   p = qh × (GCp ∓ 0.18), GCp at 10 sq ft from the figure named
     */
    it('Reference Case 3: 160 mph, Exp C, h = 30 ft, 10 sq ft, four roof types', () => {
      const qh = calculateVelocityPressure(calculateKz(30, 'C'), 1.0, 160);
      expect(qh).toBeCloseTo(54.59, 1);
      // GCp at 10 sq ft, typed in from the source named: [positive, Zone 1, Zone 2, Zone 3]
      const sourced: [RoofType, number[]][] = [
        ['Flat', [0.3, -1.7, -2.3, -3.2]], // Fig. 30.3-2A [E1]: 26.2, -102.6, -135.4, -184.5 psf
        ['Gable 7-20°', [0.6, -2.0, -2.7, -3.6]], // Fig. 30.3-2B [IRC]: 42.6, -119.0, -157.2, -206.4 psf
        ['Gable 27-45°', [0.9, -1.8, -2.0, -2.5]], // Fig. 30.3-2D [E1]: 59.0, -108.1, -119.0, -146.3 psf
        ['Hip 7-20°', [0.7, -1.8, -2.4, -2.6]], // Fig. 30.3-2E [IRC]: 48.0, -108.1, -140.8, -151.8 psf
      ];
      for (const [roofType, [pos, z1, z2, z3]] of sourced) {
        const r = calculateRoofPressure({ qh, effectiveWindArea: 10, roofType, enclosureType: 'Enclosed' });
        const got = [r.zone1.positive, r.zone1.negative, r.zone2.negative, r.zone3.negative];
        const want = [54.5915 * (pos + 0.18), 54.5915 * (z1 - 0.18), 54.5915 * (z2 - 0.18), 54.5915 * (z3 - 0.18)];
        got.forEach((v, i) => expectPsf(v, want[i], `${roofType} value ${i}`));
        // the positive pressure is the same in every zone
        expect(r.zone2.positive).toBe(r.zone1.positive);
        expect(r.zone3.positive).toBe(r.zone1.positive);
      }
    });
  });
});

// ============================================================
// The standalone demo page carries its own copy of the roof data. This is a parity check between the two copies,
// not a check of either against ASCE 7-22: the cases above do that for the package.
// ============================================================
const demoPath = fileURLToPath(new URL('../../../apps/web/public/demo.html', import.meta.url));

describe.skipIf(!existsSync(demoPath))('apps/web/public/demo.html carries the same roof data as the package', () => {
  const html = existsSync(demoPath) ? readFileSync(demoPath, 'utf8') : '';
  const begin = html.indexOf('/* ROOF_DATA:BEGIN */');
  const end = html.indexOf('/* ROOF_DATA:END */');
  const block = begin >= 0 && end > begin ? html.slice(begin + '/* ROOF_DATA:BEGIN */'.length, end) : '';
  const demo = block ? JSON.parse(block.replace(/^\s*const ROOF_DATA =/, '').replace(/;\s*$/, '')) : { types: {}, labels: {}, areaLimit: {} };
  const limit = (roofType: RoofType): number => demo.areaLimit[roofType] ?? Infinity;
  const onLine = (area: number, [a1, v1, a2, v2]: number[]) =>
    area <= a1 ? v1 : area >= a2 ? v2 : v1 + ((v2 - v1) * Math.log(area / a1)) / Math.log(a2 / a1);

  it('the demo page has the marked roof data block and no other roof table', () => {
    expect(block.length).toBeGreaterThan(0);
    expect(Object.keys(demo.types).sort()).toEqual([...ALL_TYPES].sort());
    expect(html).not.toMatch(/ROOF_GCP_NEG|ROOF_GCP_POS/);
  });

  it('same GCp at every area, zone and roof type', () => {
    for (const roofType of ALL_TYPES) {
      expect(limit(roofType), `${roofType} area limit`).toBe(getRoofAreaLimit(roofType));
      const t = demo.types[roofType];
      for (const area of [5, 10, 14, 20, 50, 99, 100, 150, 200, 250, 300, 400, 500, 800]) {
        const used = Math.min(area, limit(roofType));
        expect(Math.abs(onLine(used, t.pos) - getRoofGCp(area, 1, roofType).positive), `${roofType} + at ${area}`).toBeLessThanOrEqual(0.0006);
        for (const zone of ZONES) {
          expect(Math.abs(onLine(used, t[zone]) - getRoofGCp(area, zone, roofType).negative), `${roofType} Zone ${zone} at ${area}`).toBeLessThanOrEqual(0.0006);
        }
      }
    }
  });

  it('same figure, verification status, layout and zone labels', () => {
    for (const roofType of ALL_TYPES) {
      const t = demo.types[roofType];
      const f = getRoofFigure(roofType);
      expect(t.figure, roofType).toBe(f.figure);
      expect(t.verified, roofType).toBe(f.verified);
      expect(t.layout, roofType).toBe(f.layout);
      for (const zone of ZONES) expect(demo.labels[t.labels][zone], `${roofType} Zone ${zone}`).toBe(f.zoneLabels[zone]);
    }
  });
});

describe('Report Generator — Full Project', () => {
  /**
   * REFERENCE PROJECT: Fort Lauderdale commercial building
   * V = 175 mph (HVHZ, Broward), Exposure C, h = 20 ft
   * Building: 60×40 ft, Enclosed
   * Risk Cat II
   *
   * Common factors:
   *   Kz at 20 ft, Exp C = 0.90 (Table 26.10-1)
   *   qh = 0.00256 × 0.90 × 1.0 × 0.85 × 1.0 × 175² = 59.9 psf
   *   a = min(0.1×40, 0.4×20) = min(4, 8) = 4 ft
   *   GCpi = ±0.18
   *
   * Opening W-1: 36"×60" window, Zone 4
   *   Area = (36/12)*(60/12) = 3*5 = 15 sq ft
   *   GCp Zone 4 at 15 sq ft: positive ≈ 1.0, negative ≈ -1.1
   *   p+ = 59.9*(1.0 + 0.18) = 70.7 psf
   *   p- = 59.9*(-1.1 - 0.18) = -76.7 psf
   *
   * Opening D-1: 36"×84" door, Zone 5
   *   Area = (36/12)*(84/12) = 3*7 = 21 sq ft
   *   GCp Zone 5 at 21 sq ft: positive ≈ 1.0, negative ≈ -1.4
   *   p+ = 59.9*(1.0 + 0.18) = 70.7 psf
   *   p- = 59.9*(-1.4 - 0.18) = -94.6 psf
   */
  it('generates correct report for Fort Lauderdale project', () => {
    const report = generateReport({
      projectName: 'Test Commercial Building',
      address: '500 E Las Olas Blvd, Fort Lauderdale, FL 33301',
      state: 'FL',
      county: 'Broward',
      isHVHZ: true,
      ultimateWindSpeed: 175,
      exposureCategory: 'C',
      meanRoofHeight: 20,
      buildingLength: 60,
      buildingWidth: 40,
      enclosureType: 'Enclosed',
      openings: [
        {
          markId: 'W-1',
          type: 'Window',
          widthInches: 36,
          heightInches: 60,
          floorLevel: 1,
          zone: 4,
        },
        {
          markId: 'D-1',
          type: 'Door',
          widthInches: 36,
          heightInches: 84,
          floorLevel: 1,
          zone: 5,
        },
      ],
      roof: {
        roofType: 'Flat',
        effectiveArea: 10,
      },
    });

    // Verify common factors
    expect(report.commonFactors.kd).toBe(0.85);
    expect(report.commonFactors.kzRoof).toBe(0.90);
    expect(report.commonFactors.kzt).toBe(1.0);
    expect(report.commonFactors.ke).toBe(1.0);
    expect(report.commonFactors.zoneEndWidth).toBe(4.0);
    expect(report.commonFactors.qh).toBeCloseTo(59.9, 0);

    // Verify opening W-1
    const w1 = report.openingResults.find(r => r.opening.markId === 'W-1')!;
    expect(w1).toBeTruthy();
    expect(w1.effectiveWindArea).toBeCloseTo(15, 0);
    expect(w1.designPressurePositive).toBeGreaterThan(60);
    expect(w1.designPressurePositive).toBeLessThan(80);

    // Verify opening D-1 (Zone 5 should have higher suction)
    const d1 = report.openingResults.find(r => r.opening.markId === 'D-1')!;
    expect(d1).toBeTruthy();
    expect(d1.effectiveWindArea).toBeCloseTo(21, 0);
    expect(d1.designPressureNegative).toBeLessThan(w1.designPressureNegative);

    // Verify roof results exist. 60 × 40 ft with h = 20 ft is wider than 1.2h = 24 ft, so the roof has all three zones.
    expect(report.roofResults).toBeTruthy();
    expect(report.roofZonesAbsent).toEqual([]);
    expect(report.roofResults!.zone3.negative).toBeLessThan(report.roofResults!.zone1!.negative);
    // qh = 0.00256 × 0.90 × 0.85 × 175² = 59.98 psf; Fig. 30.3-2A at 10 sq ft [E1]: -1.7, -2.3, -3.2
    expect(report.roofResults!.zone1!.negative).toBeCloseTo(59.98 * (-1.7 - 0.18), 0);
    expect(report.roofResults!.zone2!.negative).toBeCloseTo(59.98 * (-2.3 - 0.18), 0);
    expect(report.roofResults!.zone3.negative).toBeCloseTo(59.98 * (-3.2 - 0.18), 0);
    expect(report.roofFigure!.figure).toBe('Figure 30.3-2A');
    expect(report.roofFigure!.zoneLabels[3]).toMatch(/corner/i);

    // Verify HVHZ warnings
    expect(report.warnings.some(w => w.includes('HVHZ'))).toBe(true);

    // Verify metadata
    expect(report.asce7Version).toBe('ASCE 7-22');
    expect(report.calculatedAt).toBeTruthy();
  });

  it('handles project without roof info', () => {
    const report = generateReport({
      projectName: 'Windows Only',
      address: '123 Main St, Orlando, FL',
      state: 'FL',
      county: 'Orange',
      isHVHZ: false,
      ultimateWindSpeed: 150,
      exposureCategory: 'C',
      meanRoofHeight: 15,
      buildingLength: 40,
      buildingWidth: 30,
      enclosureType: 'Enclosed',
      openings: [
        {
          markId: 'W-1',
          type: 'Window',
          widthInches: 48,
          heightInches: 48,
          floorLevel: 1,
          zone: 4,
        },
      ],
    });

    expect(report.openingResults).toHaveLength(1);
    expect(report.roofResults).toBeUndefined();
  });

  it('handles partially enclosed building (GCpi = ±0.55)', () => {
    const reportEnclosed = generateReport({
      projectName: 'Enclosed Test',
      address: '123 Test St',
      state: 'FL',
      county: 'Orange',
      isHVHZ: false,
      ultimateWindSpeed: 150,
      exposureCategory: 'C',
      meanRoofHeight: 15,
      buildingLength: 40,
      buildingWidth: 30,
      enclosureType: 'Enclosed',
      openings: [{ markId: 'W-1', type: 'Window', widthInches: 36, heightInches: 60, floorLevel: 1, zone: 4 }],
    });

    const reportPartial = generateReport({
      projectName: 'Partial Test',
      address: '123 Test St',
      state: 'FL',
      county: 'Orange',
      isHVHZ: false,
      ultimateWindSpeed: 150,
      exposureCategory: 'C',
      meanRoofHeight: 15,
      buildingLength: 40,
      buildingWidth: 30,
      enclosureType: 'Partially Enclosed',
      openings: [{ markId: 'W-1', type: 'Window', widthInches: 36, heightInches: 60, floorLevel: 1, zone: 4 }],
    });

    // Partially enclosed should have higher pressures (GCpi = 0.55 vs 0.18)
    expect(reportPartial.openingResults[0].designPressurePositive)
      .toBeGreaterThan(reportEnclosed.openingResults[0].designPressurePositive);
    expect(reportPartial.openingResults[0].designPressureNegative)
      .toBeLessThan(reportEnclosed.openingResults[0].designPressureNegative);
  });
});

describe('Report Generator — roof zones, labels and unverified roof types', () => {
  const base = {
    projectName: 'Review 08',
    address: 'Synthetic',
    state: 'FL',
    county: 'Orange',
    isHVHZ: false,
    ultimateWindSpeed: 160,
    exposureCategory: 'C' as const,
    meanRoofHeight: 30,
    buildingLength: 100,
    buildingWidth: 50,
    enclosureType: 'Enclosed' as const,
    openings: [{ markId: 'W-1', type: 'Window' as const, widthInches: 36, heightInches: 60, floorLevel: 1, zone: 4 as const }],
  };
  const roofWarnings = (warnings: string[]) => warnings.filter((w) => /roof/i.test(w));

  it('Control: 100 × 50 ft low-slope roof reports all three zones and no roof warning', () => {
    const report = generateReport({ ...base, roof: { roofType: 'Flat', effectiveArea: 10 } });
    expect(report.roofZonesAbsent).toEqual([]);
    // qh = 0.00256 × 0.98 × 0.85 × 160² = 54.59 psf; Fig. 30.3-2A [E1]
    expectPsf(report.roofResults!.zone1!.negative, -102.6, 'zone1 negative');
    expectPsf(report.roofResults!.zone2!.negative, -135.4, 'zone2 negative');
    expectPsf(report.roofResults!.zone3.negative, -184.5, 'zone3 negative');
    expectPsf(report.roofResults!.zone3.positive, 26.2, 'zone3 positive');
    expect(roofWarnings(report.warnings)).toEqual([]);
  });

  it('60 × 20 ft low-slope roof, h = 30 ft: no Zone 1 pressure is reported [E2]', () => {
    // 20 ft is not more than 1.2h = 36 ft, so the 0.6h Zone 2 strips meet. The Zone 1 value (-102.6 psf) is
    // 24% less uplift than the Zone 2 value (-135.4 psf) that is the least anywhere on this roof.
    const report = generateReport({ ...base, buildingLength: 60, buildingWidth: 20, roof: { roofType: 'Flat', effectiveArea: 10 } });
    expect(report.roofZonesAbsent).toEqual([1]);
    expect(report.roofResults!.zone1).toBeUndefined();
    expectPsf(report.roofResults!.zone2!.negative, -135.4, 'zone2 negative');
    expectPsf(report.roofResults!.zone3.negative, -184.5, 'zone3 negative');
    const w = roofWarnings(report.warnings);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/no Zone 1/);
    expect(w[0]).toMatch(/1\.2h = 36 ft/);
    expect(w[0]).toMatch(/Zone 2 value/);
  });

  it('30 × 10 ft low-slope roof, h = 30 ft: only the Zone 3 pressure is reported [E2]', () => {
    const report = generateReport({ ...base, buildingLength: 30, buildingWidth: 10, roof: { roofType: 'Flat', effectiveArea: 10 } });
    expect(report.roofZonesAbsent).toEqual([1, 2]);
    expect(Object.keys(report.roofResults!)).toEqual(['zone3']);
    expect(roofWarnings(report.warnings)[0]).toMatch(/Zone 3 pressure everywhere/);
  });

  it('30 × 10 ft hip roof, h = 12 ft: no Zone 1 pressure is reported', () => {
    // a = 3 ft (the minimum), so the two 3 ft eave strips and the 6 ft ridge band fill the 10 ft width
    const report = generateReport({ ...base, meanRoofHeight: 12, buildingLength: 30, buildingWidth: 10, roof: { roofType: 'Hip 7-20°', effectiveArea: 10 } });
    expect(report.commonFactors.zoneEndWidth).toBe(3);
    expect(report.roofZonesAbsent).toEqual([1]);
    expect(report.roofResults!.zone1).toBeUndefined();
    expect(report.roofResults!.zone2).toBeTruthy();
    expect(roofWarnings(report.warnings)[0]).toMatch(/4a = 12 ft/);
  });

  it('Roof zone labels come with the report and differ by roof type', () => {
    const hip = generateReport({ ...base, roof: { roofType: 'Hip 7-20°', effectiveArea: 10 } });
    expect(hip.roofFigure).toEqual({ figure: 'Figure 30.3-2E', verified: true, zoneLabels: getRoofFigure('Hip 7-20°').zoneLabels });
    expect(hip.roofFigure!.zoneLabels[3]).toMatch(/eave/i);
    const gable = generateReport({ ...base, roof: { roofType: 'Gable 7-20°', effectiveArea: 10 } });
    expect(gable.roofFigure!.zoneLabels[3]).toMatch(/ridge end/i);
    expect(roofWarnings(hip.warnings)).toEqual([]);
  });

  it('A monoslope roof over 3° carries a warning that its coefficients are not verified', () => {
    const report = generateReport({ ...base, roof: { roofType: 'Monoslope 3-10°', effectiveArea: 10 } });
    expect(report.roofFigure!.verified).toBe(false);
    const w = roofWarnings(report.warnings);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/not been verified/);
    expect(w[0]).toMatch(/licensed engineer/);
    // control: a monoslope roof up to 3° uses Fig. 30.3-2A and carries no such warning
    const low = generateReport({ ...base, roof: { roofType: 'Monoslope ≤3°', effectiveArea: 10 } });
    expect(roofWarnings(low.warnings)).toEqual([]);
    expectPsf(low.roofResults!.zone1!.negative, -102.6, 'zone1 negative');
  });

  it('A roof effective wind area that is not a positive number is refused', () => {
    for (const effectiveArea of [NaN, 0, -10, Infinity]) {
      expect(() => generateReport({ ...base, roof: { roofType: 'Flat', effectiveArea } })).toThrow(/effective wind area/i);
    }
    // control
    expect(() => generateReport({ ...base, roof: { roofType: 'Flat', effectiveArea: 1 } })).not.toThrow();
  });

  it('A building over 60 ft is refused, and the message points to Part 2 (Section 30.4) of ASCE 7-22', () => {
    expect(() => generateReport({ ...base, meanRoofHeight: 61, roof: { roofType: 'Flat', effectiveArea: 10 } })).toThrow(/Part 2/);
    expect(() => generateReport({ ...base, meanRoofHeight: 60, roof: { roofType: 'Flat', effectiveArea: 10 } })).not.toThrow();
  });
});

describe('Wall C&C — Hand-Computed Reference Values', () => {
  /**
   * REFERENCE CASE: Known calculation verification
   * V = 150 mph, Exposure C, h = 15 ft
   * Kz = 0.85, Kd = 0.85, Kzt = 1.0, Ke = 1.0
   * qh = 0.00256 × 0.85 × 1.0 × 0.85 × 1.0 × 150² = 41.6 psf
   *
   * For 20 sq ft effective area:
   *   Zone 4: GCp+ = 1.0, GCp- = -1.1, GCpi = 0.18
   *     p+ = 41.6*(1.0+0.18) = 49.1 psf
   *     p- = 41.6*(-1.1-0.18) = -53.2 psf
   *   Zone 5: GCp+ = 1.0, GCp- = -1.4
   *     p+ = 41.6*(1.0+0.18) = 49.1 psf
   *     p- = 41.6*(-1.4-0.18) = -65.7 psf
   */
  it('Hand-computed: 150 mph, Exp C, 15 ft, 20 sq ft area', () => {
    const kz = calculateKz(15, 'C');
    expect(kz).toBe(0.85);

    const qh = calculateVelocityPressure(0.85, 1.0, 150);
    // 0.00256 * 0.85 * 0.85 * 22500 = 41.6
    expect(qh).toBeCloseTo(41.6, 0);
  });

  it('Zone end width for 60×40 building, 20 ft height', () => {
    // a = min(0.1*40, 0.4*20) = min(4, 8) = 4 ft
    // aMin = max(0.04*40, 3) = max(1.6, 3) = 3 ft
    // result = max(4, 3) = 4 ft
    const a = calculateZoneEndWidth(60, 40, 20);
    expect(a).toBe(4.0);
  });

  it('Zone end width minimum 3 ft enforcement', () => {
    // Small building: 20×15, h=10
    // a = min(0.1*15, 0.4*10) = min(1.5, 4) = 1.5
    // aMin = max(0.04*15, 3) = max(0.6, 3) = 3
    // result = max(1.5, 3) = 3 ft
    const a = calculateZoneEndWidth(20, 15, 10);
    expect(a).toBe(3.0);
  });
});
