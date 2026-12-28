// apps/web/public/demo.html carries its own copy of the pressure calculation. This test runs that copy and compares
// every step with the package, so the two pages of the site cannot print different pressures for one building.
// Before: the demo kept the earlier wall lines (Zone 4 -0.85 and Zone 5 -1.0 at 500 sq ft), had no 16 psf minimum
// (ASCE 7-22 Section 30.2.2) and rounded to nearest.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  calculateKz,
  calculateVelocityPressure,
  calculateDesignPressure,
  calculateRoofPressure,
  getGCp,
  getRoofGCp,
} from '../src/index';
import type { RoofType, RoofZone } from '../src/index';

const html = readFileSync(fileURLToPath(new URL('../../../apps/web/public/demo.html', import.meta.url)), 'utf8');
const between = (from: string, to: string) => {
  const a = html.indexOf(from);
  const b = html.indexOf(to, a);
  expect(a, from).toBeGreaterThan(0);
  expect(b, to).toBeGreaterThan(a);
  return html.slice(a, b);
};

/** The data tables and pure functions of the demo page, without the parts that touch the document. */
const demo: any = vm.runInNewContext(
  between('const KZ_TABLE = [', '// Opening counters by type prefix') +
    between('function getKz(', 'function calculate() {') +
    ';({ getKz, getWallGCp, getRoofGCp, getGCpi, designPressures, types: Object.keys(ROOF_DATA.types) })'
);

const AREAS = [1, 5, 10, 15, 20, 24, 50, 100, 150, 200, 300, 500, 1000];

describe('demo.html pressures match the package', () => {
  it('Kz at every height from 5 to 60 ft', () => {
    for (const exposure of ['B', 'C', 'D'] as const) {
      for (let h = 5; h <= 60; h += 0.5) expect(demo.getKz(h, exposure)).toBeCloseTo(calculateKz(h, exposure), 10);
    }
  });

  it('wall pressures: Zones 4 and 5, both enclosure types, from the 16 psf minimum up to HVHZ wind speeds', () => {
    for (const [V, exposure, h] of [[90, 'B', 15], [120, 'B', 25], [150, 'C', 30], [170, 'C', 20], [195, 'D', 60]] as const) {
      const qh = calculateVelocityPressure(calculateKz(h, exposure), 1.0, V);
      for (const enclosure of ['Enclosed', 'Partially Enclosed']) {
        const gcpi = demo.getGCpi(enclosure);
        for (const area of AREAS) {
          for (const zone of [4, 5] as const) {
            const g = getGCp(area, zone);
            const mine = demo.designPressures(qh, demo.getWallGCp(zone, area, true), demo.getWallGCp(zone, area, false), gcpi);
            const theirs = calculateDesignPressure(qh, g.positive, g.negative, gcpi);
            expect({ V, area, zone, p: mine.positive, n: mine.negative }).toEqual({ V, area, zone, p: theirs.positive, n: theirs.negative });
          }
        }
      }
    }
  });

  it('roof pressures: every roof type, zone and area', () => {
    const qh = calculateVelocityPressure(calculateKz(30, 'C'), 1.0, 150);
    for (const roofType of demo.types as RoofType[]) {
      for (const area of AREAS) {
        const theirs = calculateRoofPressure({ qh, effectiveWindArea: area, roofType, enclosureType: 'Enclosed' });
        for (const zone of [1, 2, 3] as RoofZone[]) {
          const gp = demo.getRoofGCp(roofType, zone, area, true);
          const gn = demo.getRoofGCp(roofType, zone, area, false);
          const g = getRoofGCp(area, zone, roofType);
          expect(Math.abs(gp - g.positive), `${roofType} + at ${area}`).toBeLessThanOrEqual(0.0006);
          expect(Math.abs(gn - g.negative), `${roofType} Zone ${zone} at ${area}`).toBeLessThanOrEqual(0.0006);
          // The package rounds roof GCp to three decimals first, so the printed values can differ by one 0.1 psf step.
          const mine = demo.designPressures(qh, gp, gn, 0.18);
          const pkg = theirs[`zone${zone}` as 'zone1' | 'zone2' | 'zone3'];
          expect(Math.abs(mine.positive - pkg.positive), `${roofType} + psf at ${area}`).toBeLessThan(0.11);
          expect(Math.abs(mine.negative - pkg.negative), `${roofType} Zone ${zone} psf at ${area}`).toBeLessThan(0.11);
        }
      }
    }
  });

  it('the page uses these functions for what it prints', () => {
    const body = html.slice(html.indexOf('function calculate() {'));
    expect(body.match(/designPressures\(qh, gcpPos, gcpNeg, GCpi\)/g)).toHaveLength(2);
    expect(body).not.toMatch(/qh \* \(gcp/);
  });
});
