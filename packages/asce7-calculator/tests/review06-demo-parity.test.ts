// Review 06 regression test — apps/web/public/demo.html carries its own copy of the
// HVHZ logic ("mirrors TypeScript engine"). This test runs that copy and compares it
// with the engine so the two cannot drift again.
//
// Fails on f8634e921cb7cbd6c4de835422d0259716b59c85: demo.html has no resolveCounty()
// and its normalizeCounty() returns null for "Miami-Dade County, FL".

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { resolveCounty, HVHZ_COUNTIES } from '../src/hvhz-overrides';

const html = readFileSync(fileURLToPath(new URL('../../../apps/web/public/demo.html', import.meta.url)), 'utf8');

/** Evaluate only the jurisdiction block of demo.html (data + pure functions). */
function loadDemo(): { resolveCounty?: (c: string, s?: string) => any; normalizeCounty: (c: string, s?: string) => string | null; HVHZ_COUNTIES: any } {
  const start = html.search(/\/\/ (Jurisdiction resolution|HVHZ county normalization)/);
  const end = html.indexOf('/** Sanitize user text');
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const code = html.slice(start, end);
  return vm.runInNewContext(
    `${code}\n;({ resolveCounty: typeof resolveCounty === 'function' ? resolveCounty : undefined, normalizeCounty, HVHZ_COUNTIES })`
  );
}

const COUNTIES = [
  'Miami-Dade', 'miami-dade', 'Miami Dade', 'Miami-Dade County', 'Miami-Dade County, FL', 'Miami-Dade, Florida', 'Miami Dade Co.',
  'Miami\u2013Dade', 'MIAMI-DADE COUNTY FL', 'Miami-Dade (HVHZ)', 'Dade', 'Dade County, GA', 'Miami', 'Miami County, OH', 'Miami Beach',
  'Broward', 'BROWARD COUNTY', '  Broward  ', 'Broward County, FL', 'Broward Co', 'County of Broward', 'County of Miami-Dade, FL', 'County of Orange', 'Fort Lauderdale', 'Monroe', 'Monroe County, FL',
  'Palm Beach', 'St. Johns', 'Saint Lucie County, Florida', 'De Soto', 'Washington', 'Hillsborough', 'Orange', '33139', '',
  'Broward, Co.', 'Broward, CO', 'Miami-Dade, Co.', 'Orange, Co.', 'Lake, CO', 'Broward, IN', 'constructor', 'toString', '__proto__',
];
const STATES = [undefined, 'FL', 'Florida', 'GA', 'TX', 'CO', 'constructor'];

describe('demo.html jurisdiction logic matches the engine', () => {
  const demo = loadDemo();

  it('demo.html has the same HVHZ table as the engine (FBC 2023 Section 1620.2 / 1620.3)', () => {
    for (const name of ['Miami-Dade', 'Broward'] as const) {
      const d = demo.HVHZ_COUNTIES[name];
      expect({ 1: d[1], 2: d[2], 3: d[3], 4: d[4] }).toEqual(HVHZ_COUNTIES[name].minimumWindSpeeds);
      expect(d.minExposure).toBe(HVHZ_COUNTIES[name].minimumExposureCategory);
    }
  });

  it('resolveCounty() in demo.html returns the same status / county / state as the engine', () => {
    expect(typeof demo.resolveCounty).toBe('function');
    for (const county of COUNTIES) {
      for (const state of STATES) {
        const a: any = resolveCounty(county, state);
        const b: any = demo.resolveCounty!(county, state);
        expect({ county, state, status: b.status, c: b.county, s: b.state }).toEqual({ county, state, status: a.status, c: a.county, s: a.state });
      }
    }
  });

  it('"Miami-Dade County, FL" and "Broward County, FL" are HVHZ in the demo', () => {
    expect(demo.normalizeCounty('Miami-Dade County, FL')).toBe('Miami-Dade');
    expect(demo.normalizeCounty('Broward County, FL')).toBe('Broward');
    expect(demo.normalizeCounty('Dade', 'GA')).toBeNull();
  });

  it('the demo calculate() blocks unresolved counties and a mismatched HVHZ box', () => {
    expect(html).toMatch(/jurisdiction\.status === 'ambiguous' \|\| jurisdiction\.status === 'unrecognized'/);
    expect(html).toMatch(/const isHVHZ = !!canonical;/);
    expect(html).not.toMatch(/getElementById\('hvhz'\)\.checked \|\| \(canonical/);
  });

  it('the HVHZ box follows the county and state instead of staying ticked', () => {
    // Before: typing Broward ticked the box and typing Orange afterwards left it ticked, which then blocked the report.
    const a = html.indexOf('function syncHvhzBox()');
    const b = html.indexOf('function toggleCollapse(', a);
    expect(a).toBeGreaterThan(0);
    const el: any = { county: { value: '' }, state: { value: 'FL' }, hvhz: { checked: false }, hvhzContainer: { style: {} } };
    const sync = vm.runInNewContext(`${html.slice(a, b)}\n;syncHvhzBox`, {
      normalizeCounty: demo.normalizeCounty,
      document: { getElementById: (id: string) => el[id] },
    });
    const box = (county: string, state = 'FL') => {
      el.county.value = county;
      el.state.value = state;
      sync();
      return el.hvhz.checked;
    };
    expect(box('Broward')).toBe(true);
    expect(box('Orange')).toBe(false);
    expect(box('Miami-Dade County, FL')).toBe(true);
    expect(box('Dade', 'GA')).toBe(false);
    expect(box('')).toBe(false);
  });
});
