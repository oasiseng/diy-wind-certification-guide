// Review 06 regression tests — LLM-facing documents (AGENTS.md, llm-reference.json,
// openapi.yaml, /api/llm-context) must agree with the engine and with FBC 2023.
//
// Fails on f8634e921cb7cbd6c4de835422d0259716b59c85, where these documents:
//   * gave "typical" HVHZ wind speeds of 140-150 mph (FBC 2023 Section 1620.2: 170/175 for RC II),
//   * listed Monroe, "Collier (parts)" and "Lee (parts)" as HVHZ (FBC Section 202: Broward and Miami-Dade only),
//   * told agents to default to Exposure B and called it "more conservative" (it gives the lowest pressures),
//   * documented a Miami-Dade door example needing +27.6 / -44.8 psf with a "+55 / -80 PASSES" verdict,
//     where the engine itself returns +70.6 / -94.6 psf (the documented product fails),
//   * sent users to the ATC Hazards by Location site, which does not include ASCE 7-22,
//   * cited Florida Administrative Code 62-6.002 (the onsite sewage rule) as the HVHZ authority.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { calculate } from '../src/calculator';
import { HVHZ_COUNTIES } from '../src/hvhz-overrides';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const DOCS = {
  'AGENTS.md': read('../../../AGENTS.md'),
  'llm-reference.json': read('../../../llm-reference.json'),
  'openapi.yaml': read('../../../openapi.yaml'),
  'llm-context/route.ts': read('../../../apps/web/src/app/api/llm-context/route.ts'),
};
const reference = JSON.parse(DOCS['llm-reference.json']);

describe('Regression F3: documented examples are engine outputs, not invented numbers', () => {
  const examples: Array<[string, any]> = reference.example_calculations.map((e: any): [string, any] => [e.title, e]);
  it.each(examples)('%s', (_title, example) => {
    const out = calculate(example.inputs);
    // The documented inputs must be what the engine actually uses (no silent HVHZ override hiding behind the example).
    expect(out.input.ultimateWindSpeed).toBe(example.inputs.ultimateWindSpeed);
    expect(out.input.exposureCategory).toBe(example.inputs.exposureCategory);
    expect(out.input.isHVHZ).toBe(example.inputs.isHVHZ);
    expect(example.outputs.intermediate).toEqual(out.intermediate);
    expect(example.outputs.zone4).toEqual(out.zone4);
    expect(example.outputs.zone5).toEqual(out.zone5);
    expect(example.outputs.criticalPressure).toEqual(out.criticalPressure);
    expect(example.outputs.criticalPressureASD).toEqual(out.criticalPressureASD);
    // The prose must quote the same critical pressures.
    expect(example.interpretation).toContain(String(out.criticalPressure.positive));
    expect(example.interpretation).toContain(String(out.criticalPressure.negative));
  });

  it('no documented HVHZ example uses a wind speed below Section 1620.2 or Exposure B', () => {
    const pattern = /county['"]?:\s*['"](Broward|Miami-Dade)['"][\s\S]{0,200}?ultimateWindSpeed['"]?:\s*(\d+)[\s\S]{0,80}?exposureCategory['"]?:\s*['"]([BCD])['"]/g;
    let seen = 0;
    for (const [name, text] of Object.entries(DOCS)) {
      for (const m of text.matchAll(pattern)) {
        seen++;
        const county = m[1] as 'Broward' | 'Miami-Dade';
        expect({ doc: name, county, windSpeed: Number(m[2]) >= HVHZ_COUNTIES[county].minimumWindSpeeds[2] }).toEqual({ doc: name, county, windSpeed: true });
        expect({ doc: name, county, exposure: m[3] }).not.toEqual({ doc: name, county, exposure: 'B' });
      }
    }
    expect(seen).toBeGreaterThanOrEqual(6);
  });
});

describe('Regression F3: statements that contradict FBC 2023 are gone', () => {
  const forbidden: Array<[string, RegExp]> = [
    ['HVHZ wind speed given as 140-150 mph', /140\+ mph|140[–-]150 mph|typically 140 mph|typically 150 mph/i],
    ['"typical" HVHZ / non-HVHZ ranges', /Typical HVHZ speeds|Typical non-HVHZ speeds|HVHZ areas: 140|Non-HVHZ coastal: 110|non-HVHZ 100[–-]120/i],
    ['partially-HVHZ counties', /Partially HVHZ|partially HVHZ|Collier \(parts\)|Lee \(parts\)|have HVHZ zones|HVHZ near Tampa Bay|Almost entirely HVHZ/],
    ['Monroe listed as HVHZ', /Broward, Miami-Dade, Monroe|'Monroe',\s*\n\s*'Collier/],
    ['HVHZ boundary maps to check', /Check (county )?HVHZ boundary map|check HVHZ boundary maps|HVHZ map \(high-velocity areas\)|\(HVHZ maps\)|Manages HVHZ maps/i],
    ['Exposure B as the default', /(?<!not )(?<!never )default to B\b|default to Category B|Default to "B"|Default to B for|choose "B" \(more conservative|assume B for residential|Assume Exposure B/],
    ['wrong hazard tool', /hazards\.atcouncil\.org\/|\(hazards\.atcouncil\.org\)|\[hazards\.atcouncil\.org\]/],
    ['wrong legal citation for HVHZ', /HVHZ status per Florida Administrative Code|Administrative Code 62-6\.002: HVHZ|per Florida Administrative Code 62-6\.002|62-6\.002\*\*: HVHZ/],
    ['importance factor applied to wind speed', /Determines importance factor|Determines the importance factor|have higher importance factors/],
    ['invented override rule', /140 mph for Exposure B/],
  ];
  for (const [label, pattern] of forbidden) {
    it(`no document states: ${label}`, () => {
      for (const [name, text] of Object.entries(DOCS)) {
        const hit = text.match(pattern);
        expect({ doc: name, found: hit ? hit[0] : null }).toEqual({ doc: name, found: null });
      }
    });
  }
});

describe('Regression F3: the documents state the verified values', () => {
  it('/api/llm-context lists exactly Miami-Dade and Broward as HVHZ', () => {
    const m = DOCS['llm-context/route.ts'].match(/hvhzCounties:\s*\[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const names = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    expect(names).toEqual(['Broward', 'Miami-Dade']);
  });

  it('every document gives the Section 1620.2 wind speeds for both counties', () => {
    const md = Object.values(HVHZ_COUNTIES['Miami-Dade'].minimumWindSpeeds); // 165,175,186,195
    const br = Object.values(HVHZ_COUNTIES['Broward'].minimumWindSpeeds); // 156,170,180,185
    const seq = (v: number[]) => new RegExp(v.join('\\D{1,24}'));
    for (const [name, text] of Object.entries(DOCS)) {
      expect({ doc: name, miamiDade: seq(md).test(text), broward: seq(br).test(text) }).toEqual({ doc: name, miamiDade: true, broward: true });
    }
  });

  it('every document points to the ASCE 7 Hazard Tool', () => {
    for (const [name, text] of Object.entries(DOCS)) {
      expect({ doc: name, ok: text.includes('asce7hazardtool.online') }).toEqual({ doc: name, ok: true });
    }
  });
});
