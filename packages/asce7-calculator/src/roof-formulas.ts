// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2025 Oasis Engineering — windcalculations.com
// This file is part of @oasis/asce7-calculator.
// Commercial license: info@oasisengineering.com

/**
 * ASCE 7-22 Roof Components & Cladding (C&C) Wind Pressure Formulas
 *
 * External pressure coefficients (GCp) for roofs of low-rise buildings (h ≤ 60 ft).
 * Reference: ASCE/SEI 7-22, Chapter 30, Part 1:
 *   Figure 30.3-2A         gable roofs, θ ≤ 7° (used here for flat roofs and for monoslope roofs up to 3°)
 *   Figures 30.3-2B to 2D  gable roofs, 7° < θ ≤ 20°, 20° < θ ≤ 27°, 27° < θ ≤ 45°
 *   Figures 30.3-2E, 2F    hip roofs, 7° < θ ≤ 20°, 20° < θ ≤ 27°
 *   Figures 30.3-5A, 5B    monoslope roofs over 3° (NOT verified in this file: see "Where the numbers come from")
 *
 * Key equation:
 *   p = qh × [(GCp) − (GCpi)]                     (Eq. 30.3-1)
 *   |p| ≥ 16 psf in either direction              (Section 30.2.2; added by Review 07)
 *
 * This package carries the directionality factor Kd inside qh (calculateVelocityPressure in formulas.ts). ASCE 7-22
 * applies Kd in the pressure equation instead; the product is the same.
 *
 * Pressures are strength level (LRFD), not ASD. They are reported to 0.1 psf rounded away from zero, so a reported
 * pressure is never smaller in magnitude than the calculated one (Review 07: roundDemand in formulas.ts).
 *
 * Where:
 *   qh  = velocity pressure at mean roof height, including Kd (psf)
 *   GCp = external pressure coefficient (from Figure 30.3-2)
 *   GCpi = internal pressure coefficient (±0.18 for enclosed, ±0.55 for partially enclosed)
 *
 * CRITICAL: GCp values from ASCE 7-22 figures are COMBINED coefficients
 * (gust factor already embedded). Do NOT apply a separate G factor.
 *
 * Where the numbers come from
 * ---------------------------
 * In the ASCE 7-22 figures each GCp line is flat up to one effective wind area, straight on a logarithmic area axis
 * to a second area, and flat beyond it. The two areas are not the same for every line: the lines of the figures for
 * slopes over 7° end at 100, 200 or 300 sq ft, not at 500 sq ft, and the positive (downward) coefficient depends on
 * the area as well. The end points below were checked as follows.
 *   - Figs. 30.3-2A, 2C, 2D and 2F: against the commentary equations (Tables C30.3-2, -4, -5 and -8) as ASCE reprints
 *     them in ASCE 7-22 Errata 1 (effective 20 September 2024), and for Fig. 30.3-2A against the graph reprinted there.
 *   - Figs. 30.3-2B and 2E: by back-calculating the printed 2024 IRC Table R301.2.1(1) at every wind speed in that
 *     table. That table stops at 100 sq ft, so it confirms these lines from 10 to 100 sq ft only. Where a line of
 *     these two figures runs on past 100 sq ft (to 200 or 300 sq ft), its end point is the one used by
 *     roof-wind-calculator (cc-wind.js) and has NOT been confirmed here against the figures or their commentary
 *     tables. Until an engineer confirms them, these two roof types keep the 100 sq ft values at larger areas:
 *     see ROOF_AREA_REDUCTION below, which is the one place to change this.
 *   - Monoslope roofs over 3°: the three-zone values this file had before are kept unchanged. They have NOT been
 *     checked against Figs. 30.3-5A and 30.3-5B. getRoofFigure() reports them as unverified and generateReport()
 *     adds a warning. No reduction for area is taken on them (the 10 sq ft values apply at every area). A licensed
 *     engineer must confirm them before they are used.
 * Do not check Fig. 30.3-2A against the 2024 IRC table: its "0 to 7 degrees" block prints less uplift above 10 sq ft
 * than the figure and Table C30.3-2 give.
 *
 * Zones
 * -----
 * ASCE 7-22 uses three roof zones above 7°, and what each number means depends on the figure. Zone 3, for example,
 * is the corners of a low-slope roof, the ridge ends of a gable roof up to 27°, and the whole eave perimeter of a
 * hip roof. getRoofFigure() returns the meaning of each zone for a roof type; a report must print that, not a fixed
 * label. Zone 1′ of Fig. 30.3-2A (the interior of a roof wider than 2.4 h) is not offered: Zone 1 is used there,
 * which is the larger value.
 *
 * Review 07 and Review 08
 * -----------------------
 * Both reviews replaced the roof table this file had at f8634e9, which was not the ASCE 7-22 one. Review 07 set the
 * coefficients at 10 sq ft from a county ASCE 7-22 roof chart and applied NO reduction for larger areas, because it
 * could not read the figure lines. Review 08 supplied the lines above. The two agree at 10 sq ft and below for every
 * roof type, so the Review 08 lines are used at every area and Review 07's no-reduction rule is retired: above
 * 10 sq ft this file reports less uplift than the Review 07 patch did.
 * Combined Reviews 06, 07 and 08: the reduction is taken only over areas where a line has an outside check
 * (ROOF_AREA_REDUCTION = 'confirmed').
 * Kept from Review 07: the Section 30.2.2 minimum, rounding away from zero, the stricter input checks,
 * ROOF_GCP_UNVERIFIED (now read from the `verified` flags) and ROOF_GCP_NOTICE. Review 07 printed that notice with
 * every roof result. It is now printed only where this file itself says a line is not confirmed: Figs. 30.3-2B and
 * 2E above 100 sq ft (roofGCpNoticeApplies).
 */

import { MIN_CC_DESIGN_PRESSURE_PSF, roundDemand } from './formulas';

/** Roof zone types per ASCE 7-22 roof pressure figures */
export type RoofZone = 1 | 2 | 3;

/** Roof types offered. See getRoofFigure() for the figure behind each and whether its values are verified. */
export type RoofType =
  | 'Flat'
  | 'Gable ≤7°'
  | 'Gable 7-20°'
  | 'Gable 20-27°'
  | 'Gable 27-45°'
  | 'Hip 7-20°'
  | 'Hip 20-27°'
  | 'Monoslope ≤3°'
  | 'Monoslope 3-10°'
  | 'Monoslope 10-30°';

// ============================================================
// GCp lines
// ============================================================

/**
 * How a figure lays its zones out in plan:
 *   lowslope   Figure 30.3-2A, measured from h (0.6h edge strips, 0.2h corner depth)
 *   gable      Figures 30.3-2B to 2D, measured from the zone width a
 *   hip        Figures 30.3-2E and 2F, measured from the zone width a
 *   unverified not checked against the figure
 */
export type RoofLayout = 'lowslope' | 'gable' | 'hip' | 'unverified';

/** One GCp line: `v1` up to area `a1`, straight on a log(area) axis to `v2` at area `a2`, `v2` beyond. */
interface GCpLine {
  a1: number;
  v1: number;
  a2: number;
  v2: number;
}

const line = (a1: number, v1: number, a2: number, v2: number): GCpLine => ({ a1, v1, a2, v2 });

interface RoofFigureData {
  /** ASCE 7-22 figure */
  figure: string;
  /** false where the values have not been checked against the figure */
  verified: boolean;
  /** How the zones are laid out in plan */
  layout: RoofLayout;
  /** Positive (downward) GCp, all zones */
  positive: GCpLine;
  /** Negative (uplift) GCp by zone */
  negative: Record<RoofZone, GCpLine>;
  /** Where each zone is on this roof */
  zoneLabels: Record<RoofZone, string>;
}

// Figure 30.3-2A: gable roofs θ ≤ 7°, flat roofs. Table C30.3-2 (ASCE 7-22 Errata 1, p. E32).
const FIG_2A: RoofFigureData = {
  figure: 'Figure 30.3-2A',
  verified: true,
  layout: 'lowslope',
  positive: line(10, 0.3, 100, 0.2),
  negative: {
    1: line(10, -1.7, 500, -1.0),
    2: line(10, -2.3, 500, -1.4),
    3: line(10, -3.2, 500, -1.4),
  },
  zoneLabels: {
    1: 'Field, 0.6h to 1.2h from an edge',
    2: 'Edge strip, 0.6h wide',
    3: 'Corners, L-shaped, 0.6h by 0.2h',
  },
};

const GABLE_LE27_ZONES: Record<RoofZone, string> = {
  1: 'Field and eave edges',
  2: 'Rake edges (a wide) and ridge (a each side)',
  3: 'Ridge ends',
};

const HIP_ZONES: Record<RoofZone, string> = {
  1: 'Field',
  2: 'Hips and ridge, a each side',
  3: 'Eave perimeter, a wide',
};

/**
 * Unverified three-zone monoslope values: the 10 and 500 sq ft values this file had before, positive constant.
 * Which of Figures 30.3-5A and 30.3-5B covers which slope range has not been checked either, so both are named.
 */
const unverifiedMonoslope = (
  positive: number,
  z1: [number, number],
  z2: [number, number],
  z3: [number, number]
): RoofFigureData => ({
  figure: 'Figures 30.3-5A and 30.3-5B',
  verified: false,
  layout: 'unverified',
  positive: line(10, positive, 500, positive),
  negative: { 1: line(10, z1[0], 500, z1[1]), 2: line(10, z2[0], 500, z2[1]), 3: line(10, z3[0], 500, z3[1]) },
  zoneLabels: {
    1: 'location not verified',
    2: 'location not verified',
    3: 'location not verified',
  },
});

const ROOF_FIGURES: Record<RoofType, RoofFigureData> = {
  'Flat': FIG_2A,
  'Gable ≤7°': FIG_2A,
  // Figure 30.3-2B: gable roofs 7° < θ ≤ 20°. 2024 IRC Table R301.2.1(1), "Gable roof > 7 to 20 degrees", confirms
  // 10 to 100 sq ft. NOT confirmed: the ends of Zone 1 (300 sq ft), Zone 2 and the positive line (200 sq ft).
  'Gable 7-20°': {
    figure: 'Figure 30.3-2B',
    verified: true,
    layout: 'gable',
    positive: line(10, 0.6, 200, 0.3),
    negative: {
      1: line(10, -2.0, 300, -0.5),
      2: line(10, -2.7, 200, -1.0),
      3: line(10, -3.6, 100, -1.8),
    },
    zoneLabels: GABLE_LE27_ZONES,
  },
  // Figure 30.3-2C: gable roofs 20° < θ ≤ 27°. Table C30.3-4 (ASCE 7-22 Errata 1, p. E32).
  'Gable 20-27°': {
    figure: 'Figure 30.3-2C',
    verified: true,
    layout: 'gable',
    positive: line(10, 0.6, 200, 0.3),
    negative: {
      1: line(10, -1.5, 200, -0.8),
      2: line(10, -2.5, 100, -1.2),
      3: line(10, -3.0, 100, -1.4),
    },
    zoneLabels: GABLE_LE27_ZONES,
  },
  // Figure 30.3-2D: gable roofs 27° < θ ≤ 45°. Table C30.3-5 (ASCE 7-22 Errata 1, p. E32).
  'Gable 27-45°': {
    figure: 'Figure 30.3-2D',
    verified: true,
    layout: 'gable',
    positive: line(10, 0.9, 200, 0.5),
    negative: {
      1: line(10, -1.8, 100, -0.8),
      2: line(10, -2.0, 200, -1.0),
      3: line(10, -2.5, 200, -1.0),
    },
    zoneLabels: {
      1: 'Field, eave edges and ridge',
      2: 'Rake edges, a wide',
      3: 'Corners, a by a',
    },
  },
  // Figure 30.3-2E: hip roofs 7° < θ ≤ 20°. 2024 IRC Table R301.2.1(1), "Hipped roof > 7 to 20 degrees", confirms
  // 10 to 100 sq ft. NOT confirmed: the ends of Zones 1, 2 and 3 (200 sq ft).
  'Hip 7-20°': {
    figure: 'Figure 30.3-2E',
    verified: true,
    layout: 'hip',
    positive: line(10, 0.7, 100, 0.3),
    negative: {
      1: line(10, -1.8, 200, -0.8),
      2: line(10, -2.4, 200, -1.3),
      3: line(10, -2.6, 200, -1.4),
    },
    zoneLabels: HIP_ZONES,
  },
  // Figure 30.3-2F: hip roofs 20° < θ ≤ 27°. Table C30.3-8 (ASCE 7-22 Errata 1, p. E32).
  'Hip 20-27°': {
    figure: 'Figure 30.3-2F',
    verified: true,
    layout: 'hip',
    positive: line(10, 0.7, 100, 0.3),
    negative: {
      1: line(10, -1.4, 100, -0.8),
      2: line(10, -2.0, 100, -1.0),
      3: line(10, -2.0, 100, -1.0),
    },
    zoneLabels: HIP_ZONES,
  },
  // Monoslope roofs up to 3° use Figure 30.3-2A.
  'Monoslope ≤3°': FIG_2A,
  // NOT VERIFIED against Figures 30.3-5A and 30.3-5B. Values unchanged from the previous version of this file.
  'Monoslope 3-10°': unverifiedMonoslope(0.4, [-1.5, -1.0], [-2.5, -1.7], [-3.5, -2.4]),
  'Monoslope 10-30°': unverifiedMonoslope(0.5, [-1.7, -1.1], [-2.7, -1.8], [-3.8, -2.6]),
};

/** Internal pressure coefficient for enclosed buildings, Table 26.13-1 */
const GCPI_ENCLOSED = 0.18;

/** Internal pressure coefficient for partially enclosed buildings, Table 26.13-1 */
const GCPI_PARTIALLY_ENCLOSED = 0.55;

// ============================================================
// Coefficients that are not confirmed (Review 07 exports, reconciled with Review 08)
// ============================================================

/** Roof types whose coefficients are not verified against ASCE 7-22: the ones ROOF_FIGURES marks `verified: false`. */
export const ROOF_GCP_UNVERIFIED: ReadonlyArray<RoofType> = (Object.keys(ROOF_FIGURES) as RoofType[]).filter(
  (roofType) => !ROOF_FIGURES[roofType].verified
);

/**
 * How far the reduction of roof GCp with effective wind area is taken:
 *   'full'       along the whole of every line in ROOF_FIGURES
 *   'confirmed'  only up to the area in GCP_LINES_CONFIRMED_TO_SF; larger areas keep the value at that area
 *   'none'       no reduction: the 10 sq ft values at every area (the Review 07 rule)
 */
export type RoofAreaReduction = 'full' | 'confirmed' | 'none';

/**
 * THE SWITCH for the area reduction. Everything that reports a roof pressure reads it through getRoofGCp().
 * 'confirmed' can only report the same or more uplift than 'full'. Set it to 'full' once an engineer has checked the
 * line ends of Figs. 30.3-2B and 2E above 100 sq ft against the standard, or raise or remove the entry of one figure
 * in GCP_LINES_CONFIRMED_TO_SF. apps/web/public/demo.html carries a copy of the limits; the tests compare the two.
 */
export const ROOF_AREA_REDUCTION: RoofAreaReduction = 'confirmed';

/**
 * Effective wind area (sq ft) up to which the GCp lines of a roof type have an outside check, where that is less than
 * the lines run to: see "Where the numbers come from" at the top of this file. The unverified monoslope types have no
 * outside check at any area, so they stay at their 10 sq ft values.
 */
const GCP_LINES_CONFIRMED_TO_SF: Partial<Record<RoofType, number>> = {
  'Gable 7-20°': 100,
  'Hip 7-20°': 100,
  'Monoslope 3-10°': 10,
  'Monoslope 10-30°': 10,
};

/** Effective wind area (sq ft) above which no further reduction is taken for a roof type. Infinity = no limit. */
export function getRoofAreaLimit(
  roofType: RoofType,
  reduction: RoofAreaReduction = ROOF_AREA_REDUCTION
): number {
  if (reduction === 'none') return 10;
  if (reduction === 'full') return Infinity;
  return GCP_LINES_CONFIRMED_TO_SF[roofType] ?? Infinity;
}

/**
 * Notice for roof results where the area reduction stops at the confirmed area. Review 07 printed a notice with
 * every roof result; it is now printed only where roofGCpNoticeApplies() is true.
 */
export const ROOF_GCP_NOTICE =
  'Roof effective wind area above 100 sq ft on a gable or hip roof over 7° and up to 20°: the GCp lines of ' +
  'ASCE 7-22 Figures 30.3-2B and 30.3-2E used here have an outside check up to 100 sq ft only, so the 100 sq ft ' +
  'coefficients are used for the larger area. A licensed engineer may confirm smaller values from the figures.';

/**
 * Whether ROOF_GCP_NOTICE applies: the roof type is a verified one whose GCp lines have an outside check only up to
 * a smaller area than they run to, and the effective wind area is above that area. The unverified types carry their
 * own warning instead.
 */
export function roofGCpNoticeApplies(roofType: RoofType, effectiveWindArea: number): boolean {
  const confirmedTo = GCP_LINES_CONFIRMED_TO_SF[roofType];
  return ROOF_FIGURES[roofType].verified && confirmedTo !== undefined && effectiveWindArea > confirmedTo;
}

// ============================================================
// Interpolation Helper
// ============================================================

/**
 * GCp on one line at an effective wind area.
 *
 * Constant at or below a1 and at or above a2; between them, straight on a logarithmic area axis:
 *   y = v1 + (v2 − v1) × ln(A / a1) / ln(a2 / a1)
 * (the base of the logarithm does not matter).
 */
function gcpOnLine(area: number, l: GCpLine): number {
  if (area <= l.a1) return l.v1;
  if (area >= l.a2) return l.v2;
  return l.v1 + (l.v2 - l.v1) * (Math.log(area / l.a1) / Math.log(l.a2 / l.a1));
}

// ============================================================
// Core Calculation Functions
// ============================================================

/**
 * The ASCE 7-22 figure behind a roof type, whether its values have been verified, how its zones are laid out and
 * where each zone is on the roof.
 *
 * @throws Error if roof type is not supported
 */
export function getRoofFigure(roofType: RoofType): {
  figure: string;
  verified: boolean;
  layout: RoofLayout;
  zoneLabels: Record<RoofZone, string>;
} {
  const data = ROOF_FIGURES[roofType];
  if (!data) {
    throw new Error(`Unsupported roof type: ${roofType}`);
  }
  return {
    figure: data.figure,
    verified: data.verified,
    layout: data.layout,
    zoneLabels: { ...data.zoneLabels },
  };
}

/**
 * Roof zones that have no area on a roof of these plan dimensions. A pressure for such a zone must not be reported:
 * Zone 1 is the lowest uplift, so quoting it for a roof that has no Zone 1 understates the load everywhere on it.
 *
 * Figure 30.3-2A is laid out from h. Zone 3 is an L at each corner, 0.6h along each edge and 0.2h deep; Zone 2 is
 * the rest of a strip 0.6h wide along every edge; Zone 1 is the next 0.6h. So Zone 1 needs a roof wider than 1.2h,
 * and on a roof no wider than 0.4h and no longer than 1.2h the corner zones cover everything.
 *
 * On hip roofs (Figures 30.3-2E and 2F) Zone 3 is a strip a wide along every eave and Zone 2 is a band a wide on each
 * side of the hips and the ridge, so Zone 1 needs a roof wider than 4a and Zone 2 a roof wider than 2a.
 *
 * Gable roofs over 7° lose a zone only where a plan dimension is 2a or less (6 ft or so); that is not checked here.
 *
 * @param roofType        - Roof type
 * @param buildingLength  - One plan dimension of the roof in feet
 * @param buildingWidth   - The other plan dimension in feet
 * @param meanRoofHeight  - Mean roof height h in feet
 * @param zoneWidthA      - Zone width a in feet (calculateZoneEndWidth)
 * @returns the absent zones, in ascending order; empty when every zone is on the roof
 */
export function getRoofZonesAbsent(
  roofType: RoofType,
  buildingLength: number,
  buildingWidth: number,
  meanRoofHeight: number,
  zoneWidthA: number
): RoofZone[] {
  const { layout } = getRoofFigure(roofType);
  const least = Math.min(buildingLength, buildingWidth);
  const longest = Math.max(buildingLength, buildingWidth);
  const absent: RoofZone[] = [];
  if (layout === 'lowslope') {
    if (least <= 1.2 * meanRoofHeight) absent.push(1);
    if (least <= 0.4 * meanRoofHeight && longest <= 1.2 * meanRoofHeight) absent.push(2);
  } else if (layout === 'hip') {
    if (least <= 4 * zoneWidthA) absent.push(1);
    if (least <= 2 * zoneWidthA) absent.push(2);
  }
  return absent;
}

/**
 * Get roof GCp coefficients for a given zone, effective area, and roof type.
 *
 * Both the positive and the negative coefficient depend on the effective wind area. Each follows its own line of
 * the figure: constant up to the line's first area (10 sq ft), log-linear to its second, constant beyond. The area
 * used on the line is limited by getRoofAreaLimit(): see ROOF_AREA_REDUCTION.
 *
 * @param effectiveWindArea - Effective wind area in sq ft (a positive number)
 * @param zone              - Roof zone (1, 2, or 3)
 * @param roofType          - Roof type (e.g., "Flat", "Gable 20-27°")
 * @param reduction         - How far the area reduction is taken; leave out for the package setting
 * @returns { positive: GCp+, negative: GCp- }
 * @throws Error if the roof type is not supported, the zone is not 1, 2 or 3, or the area is not a positive number
 */
export function getRoofGCp(
  effectiveWindArea: number,
  zone: RoofZone,
  roofType: RoofType,
  reduction: RoofAreaReduction = ROOF_AREA_REDUCTION
): { positive: number; negative: number } {
  // Validate roof type
  const data = ROOF_FIGURES[roofType];
  if (!data) {
    throw new Error(`Unsupported roof type: ${roofType}`);
  }
  // Review 07: only 1, 2 and 3 are roof zones. A lookup alone lets an inherited key such as "toString" through.
  if (zone !== 1 && zone !== 2 && zone !== 3) {
    throw new Error(`Unsupported roof zone: ${String(zone)}. Roof zone must be 1, 2, or 3.`);
  }
  // NaN compares false with everything, so it would pass through the interpolation and come out as NaN.
  // Review 07: an area of zero or less is refused as well.
  if (!Number.isFinite(effectiveWindArea) || effectiveWindArea <= 0) {
    throw new Error(
      `Effective wind area must be a positive number of square feet (received ${String(effectiveWindArea)}).`
    );
  }

  const area = Math.min(effectiveWindArea, getRoofAreaLimit(roofType, reduction));
  // Not rounded here: rounding GCp first can bring a pressure down by 0.1 psf
  return {
    positive: gcpOnLine(area, data.positive),
    negative: gcpOnLine(area, data.negative[zone]),
  };
}

/**
 * Calculate design wind pressure for roof C&C per ASCE 7-22 Eq. 30.3-1:
 *
 *   p = qh × [(GCp) − (±GCpi)]        (qh includes Kd, see the note at the top of this file)
 *
 * Computes both load cases (+GCpi and −GCpi) and returns the worst case:
 *   - Positive pressure: max of qh*(GCp+ + GCpi), qh*(GCp+ - GCpi)
 *   - Negative pressure: min of qh*(GCp- - GCpi), qh*(GCp- + GCpi)
 *
 * Each result is then held to the Section 30.2.2 minimum of 16 psf in its own direction and reported to 0.1 psf
 * rounded away from zero, never down (Review 07). Pressures are strength level.
 *
 * What each zone means depends on the roof type: see getRoofFigure(roofType).zoneLabels.
 *
 * @param params.qh                 - Velocity pressure at mean roof height, including Kd (psf); a positive number
 * @param params.effectiveWindArea  - Effective wind area in sq ft
 * @param params.roofType           - Roof type (e.g., "Flat", "Gable 20-27°")
 * @param params.enclosureType      - "Enclosed" or "Partially Enclosed"
 * @returns Pressures for zones 1, 2, 3 with positive and negative values (psf)
 * @throws Error if qh is not a positive number, the enclosure type is not one of the two, or getRoofGCp refuses
 */
export function calculateRoofPressure(params: {
  qh: number;
  effectiveWindArea: number;
  roofType: RoofType;
  enclosureType: 'Enclosed' | 'Partially Enclosed';
}): {
  zone1: { positive: number; negative: number };
  zone2: { positive: number; negative: number };
  zone3: { positive: number; negative: number };
} {
  const { qh, effectiveWindArea, roofType, enclosureType } = params;

  // Review 07: refuse inputs that would otherwise come out as NaN, or as GCpi for the wrong enclosure
  if (!Number.isFinite(qh) || qh <= 0) {
    throw new Error(`Velocity pressure must be a positive number (received ${String(qh)}).`);
  }
  if (enclosureType !== 'Enclosed' && enclosureType !== 'Partially Enclosed') {
    throw new Error(
      `Enclosure type must be "Enclosed" or "Partially Enclosed" (received "${String(enclosureType)}").`
    );
  }

  // Select GCpi based on enclosure type
  const gcpi = enclosureType === 'Enclosed' ? GCPI_ENCLOSED : GCPI_PARTIALLY_ENCLOSED;

  // Calculate pressures for each zone
  const zones: { zone1: RoofZone; zone2: RoofZone; zone3: RoofZone } = {
    zone1: 1,
    zone2: 2,
    zone3: 3,
  };

  const result: Record<
    'zone1' | 'zone2' | 'zone3',
    { positive: number; negative: number }
  > = {
    zone1: { positive: 0, negative: 0 },
    zone2: { positive: 0, negative: 0 },
    zone3: { positive: 0, negative: 0 },
  };

  Object.entries(zones).forEach(([zoneKey, zone]) => {
    const { positive: gcpPos, negative: gcpNeg } = getRoofGCp(
      effectiveWindArea,
      zone,
      roofType
    );

    // For positive pressure, take worst case:
    //   p+ = max(qh*(GCp+ + GCpi), qh*(GCp+ - GCpi))
    const posPressure1 = qh * (gcpPos + gcpi);
    const posPressure2 = qh * (gcpPos - gcpi);
    const positivePressure = Math.max(posPressure1, posPressure2);

    // For negative pressure, take worst case:
    //   p- = min(qh*(GCp- - GCpi), qh*(GCp- + GCpi))
    const negPressure1 = qh * (gcpNeg - gcpi);
    const negPressure2 = qh * (gcpNeg + gcpi);
    const negativePressure = Math.min(negPressure1, negPressure2);

    // Review 07: Section 30.2.2 minimum in each direction, then 0.1 psf rounded away from zero (never down)
    result[zoneKey as 'zone1' | 'zone2' | 'zone3'] = {
      positive: roundDemand(Math.max(positivePressure, MIN_CC_DESIGN_PRESSURE_PSF)),
      negative: roundDemand(Math.min(negativePressure, -MIN_CC_DESIGN_PRESSURE_PSF)),
    };
  });

  return result;
}
