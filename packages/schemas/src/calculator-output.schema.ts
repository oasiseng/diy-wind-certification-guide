/**
 * JSON Schema (Draft-07) for ASCE 7-22 Calculator Output
 *
 * This schema defines the structure for wind pressure calculator results.
 * Includes intermediate values, zone pressures, critical pressures, and warnings.
 */

export const calculatorOutputSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'ASCE 7-22 Wind Pressure Calculator Output',
  description:
    'Complete results from the ASCE 7-22 Chapter 30 wind pressure calculation, including intermediate calculation values, zone pressures, and critical design values for product selection.',
  type: 'object',
  required: [
    'input',
    'enteredInput',
    'intermediate',
    'zone4',
    'zone5',
    'criticalPressure',
    'criticalPressureASD',
    'pressureBasis',
    'loadArea',
    'asce7Version',
    'floridaBuildingCodeVersion',
    'calculatedAt',
    'warnings',
  ],
  additionalProperties: false,
  properties: {
    input: {
      type: 'object',
      description: 'Parameters actually USED for this calculation. Where Florida Building Code HVHZ provisions apply, ultimateWindSpeed, exposureCategory and isHVHZ are the adjusted values, not the request. The request as received is in enteredInput.',
      required: [
        'county',
        'isHVHZ',
        'ultimateWindSpeed',
        'exposureCategory',
        'meanRoofHeight',
        'buildingLength',
        'buildingWidth',
        'effectiveWindArea',
      ],
      properties: {
        county: {
          type: 'string',
          description: 'Florida county where building is located',
        },
        isHVHZ: {
          type: 'boolean',
          description: 'Whether location is in High-Velocity Hurricane Zone',
        },
        ultimateWindSpeed: {
          type: 'number',
          description: 'Ultimate wind speed in mph used for calculation',
        },
        exposureCategory: {
          type: 'string',
          enum: ['B', 'C', 'D'],
          description: 'Exposure category (B/C/D)',
        },
        meanRoofHeight: {
          type: 'number',
          description: 'Mean roof height in feet',
        },
        buildingLength: {
          type: 'number',
          description: 'Building length (longest horizontal dimension) in feet',
        },
        buildingWidth: {
          type: 'number',
          description: 'Building width (shortest horizontal dimension) in feet',
        },
        effectiveWindArea: {
          type: 'number',
          description: 'Effective wind area in square feet (selects GCp)',
        },
        tributaryArea: {
          type: 'number',
          description: 'Tributary (loaded) area in square feet, if given',
        },
        topographicFactor: {
          type: 'number',
          description: 'Topographic factor (Kzt), default 1.0',
        },
        riskCategory: {
          type: 'integer',
          enum: [1, 2, 3, 4],
          description: 'Risk category (1/2/3/4), default 2',
        },
        address: {
          type: ['string', 'null'],
          description: 'Project address for record-keeping',
        },
      },
    },

    enteredInput: {
      type: 'object',
      description: 'The request exactly as received, before HVHZ adjustments and defaults. Compare with input to see what was changed.',
    },

    intermediate: {
      type: 'object',
      description:
        'Intermediate calculation values showing key steps in the computation. These values are used to calculate final pressures and help verify correct application of ASCE 7-22 formulas.',
      required: [
        'zoneEndWidth',
        'velocityPressure',
        'velocityPressureExcludingKd',
        'exposureCoefficient',
        'directionalityFactor',
        'groundElevationFactor',
      ],
      properties: {
        zoneEndWidth: {
          type: 'number',
          description:
            'Zone end width "a" in feet. Per the notes of ASCE 7-22 Figure 30.3-1: a = min(0.1 × least horizontal dimension, 0.4 × mean roof height) but not less than 4% of least dimension or 3 feet. Used to define the width of the end zone (Zone 5) along the edges and corners of the building.',
        },

        velocityPressure: {
          type: 'number',
          description:
            'Velocity pressure at mean roof height MULTIPLIED BY Kd (qh × Kd), psf, shown to 0.01. Equals 0.00256 × Kz × Kzt × Kd × Ke × V². ASCE 7-22 Eq. 26.10-1 defines qh without Kd and applies Kd in Eq. 30.3-1; see velocityPressureExcludingKd for qh as the standard defines it. Strength level.',
        },

        velocityPressureExcludingKd: {
          type: 'number',
          description:
            'qh as defined by ASCE 7-22 Eq. 26.10-1: 0.00256 × Kz × Kzt × Ke × V² (Kd not included), psf, shown to 0.01.',
        },

        exposureCoefficient: {
          type: 'number',
          description:
            'Exposure coefficient (Kz) at mean roof height. Depends on exposure category (B/C/D) and height per ASCE 7-22 Table 26.10-1, linearly interpolated and shown to 4 decimals. Accounts for how wind speed varies with height based on terrain roughness. Higher values for less obstructed terrain.',
        },

        directionalityFactor: {
          type: 'number',
          description:
            'Wind directionality factor (Kd). Per ASCE 7-22 Table 26.6-1. Typically 0.85 for buildings. Accounts for the probability of maximum wind speeds coming from any direction.',
        },

        groundElevationFactor: {
          type: 'number',
          description:
            'Ground elevation factor (Ke). Per ASCE 7-22 Section 26.9. Accounts for reduced air density above sea level. 1.0 at sea level and permitted to be taken as 1.0 at all elevations; it is less than 1.0 at higher elevations. This endpoint always uses 1.0.',
        },
      },
    },

    zone4: {
      type: 'object',
      description:
        'Wind pressures and loads for Zone 4 (interior zone). This is the pressure on internal or middle portions of the building facade, away from edges and corners. Zone 4 typically experiences lower suction than Zone 5.',
      required: ['positive', 'negative', 'asd', 'loads'],
      properties: {
        positive: {
          type: 'number',
          description:
            'Zone 4 positive (inward) pressure in psf. STRENGTH LEVEL (from the ultimate wind speed), rounded away from zero to 0.1 psf, not less than 16 psf (ASCE 7-22 Section 30.2.2). Not an ASD pressure: see asd.',
        },

        negative: {
          type: 'number',
          description:
            'Zone 4 negative (outward/suction) pressure in psf, SIGNED (a negative number). STRENGTH LEVEL, rounded away from zero to 0.1 psf, magnitude not less than 16 psf. Not an ASD pressure: see asd.',
        },

        asd: {
          type: 'object',
          description:
            'The same zone pressures on an allowable-stress (ASD) basis: 0.6 × strength level, rounded away from zero. negative is signed.',
          properties: {
            positive: { type: 'number', description: 'ASD positive pressure in psf' },
            negative: { type: 'number', description: 'ASD negative (suction) pressure in psf, signed' },
          },
        },

        loads: {
          type: 'object',
          description:
            'Wind loads in pounds-force (lbf) for Zone 4: strength-level pressure × loadArea. loadArea is the tributary area if one was given, otherwise the effective wind area; it is the total force only when that area is the whole loaded area of the component.',
          properties: {
            positive: {
              type: 'number',
              description:
                'Zone 4 positive load in lbf: positive pressure × loadArea.',
            },

            negative: {
              type: 'number',
              description:
                'Zone 4 negative load in lbf (signed): negative pressure × loadArea.',
            },
          },
        },
      },
    },

    zone5: {
      type: 'object',
      description:
        'Wind pressures and loads for Zone 5 (corner/edge zone). This is the pressure on areas within distance "a" (zone end width) from corners and edges. Zone 5 typically experiences higher suction than Zone 4 due to flow separation effects.',
      required: ['positive', 'negative', 'asd', 'loads'],
      properties: {
        positive: {
          type: 'number',
          description:
            'Zone 5 positive (inward) pressure in psf, strength level, rounded away from zero. Inward pressure near building edges and corners.',
        },

        negative: {
          type: 'number',
          description:
            'Zone 5 negative (outward/suction) pressure in psf, SIGNED, strength level, rounded away from zero. Outward suction near building edges and corners, typically higher than Zone 4.',
        },

        asd: {
          type: 'object',
          description:
            'The same zone pressures on an allowable-stress (ASD) basis: 0.6 × strength level, rounded away from zero. negative is signed.',
          properties: {
            positive: { type: 'number', description: 'ASD positive pressure in psf' },
            negative: { type: 'number', description: 'ASD negative (suction) pressure in psf, signed' },
          },
        },

        loads: {
          type: 'object',
          description: 'Actual wind loads in pounds-force (lbf) for Zone 5 components.',
          properties: {
            positive: {
              type: 'number',
              description:
                'Zone 5 positive load in pounds-force (lbf). Total inward force the component must resist at edges/corners.',
            },

            negative: {
              type: 'number',
              description:
                'Zone 5 negative load in pounds-force (lbf). Total outward suction force the component must resist at edges/corners.',
            },
          },
        },
      },
    },

    criticalPressure: {
      type: 'object',
      description:
        'Critical STRENGTH-LEVEL pressures: the maximum across all zones. Compare with a product rating only on the same basis: ratings stated as ASD design pressures (the usual basis of Florida Product Approval and NOA ratings) compare with criticalPressureASD. Note the sign convention: negative here is a MAGNITUDE (positive number), while zone4.negative and zone5.negative are signed.',
      required: ['positive', 'negative'],
      properties: {
        positive: {
          type: 'number',
          description:
            'Maximum positive (inward) pressure in psf across all zones, strength level.',
        },

        negative: {
          type: 'number',
          description:
            'Maximum negative (suction/outward) pressure MAGNITUDE in psf across all zones, strength level (a positive number).',
        },
      },
    },

    criticalPressureASD: {
      type: 'object',
      description:
        'criticalPressure on an allowable-stress (ASD) basis: 0.6 × strength level, rounded away from zero. negative is a magnitude.',
      required: ['positive', 'negative'],
      properties: {
        positive: { type: 'number', description: 'Maximum positive pressure in psf, ASD' },
        negative: { type: 'number', description: 'Maximum suction magnitude in psf, ASD' },
      },
    },

    pressureBasis: {
      type: 'string',
      enum: ['strength'],
      description:
        'Basis of every pressure in this response other than the explicit ASD fields: strength level (LRFD), from the ultimate wind speed.',
    },

    loadArea: {
      type: 'number',
      description:
        'Area in square feet used to compute loads: tributaryArea if given, otherwise effectiveWindArea.',
    },

    asce7Version: {
      type: 'string',
      description:
        'ASCE 7 standard version used for calculations. Currently "7-22" for ASCE/SEI 7-22, Minimum Design Loads and Associated Criteria for Buildings and Other Structures.',
      examples: ['7-22', '7-16'],
    },

    floridaBuildingCodeVersion: {
      type: 'string',
      description:
        'Florida Building Code version applied. Florida often adopts ASCE 7 with specific amendments. Common versions include "2023 FBC" (based on ASCE 7-22) and "2020 FBC" (based on ASCE 7-16).',
      examples: ['2023 FBC', '2020 FBC'],
    },

    calculatedAt: {
      type: 'string',
      format: 'date-time',
      description:
        'ISO 8601 timestamp indicating when the calculation was performed. Useful for audit trails and verification purposes.',
      examples: ['2024-03-15T14:30:00Z', '2024-03-15T10:15:30.123Z'],
    },

    warnings: {
      type: 'array',
      description:
        'Array of warning messages from the calculation. Warnings indicate conditions that may require special attention or verification, such as non-standard input combinations or code-specific considerations. An empty array indicates no warnings.',
      items: {
        type: 'string',
      },
      examples: [
        ['Building is in HVHZ - ensure products have NOA approval'],
        [
          'Risk category set to 3 - verify with local building department',
          'Topographic factor > 1.0 - ensure terrain analysis documentation',
        ],
      ],
    },
  },

  examples: [
    // Actual output of calculate() for the request shown in enteredInput (calculatedAt fixed).
    {
      input: {
        county: 'Broward',
        isHVHZ: true,
        ultimateWindSpeed: 170,
        exposureCategory: 'C',
        meanRoofHeight: 20,
        buildingLength: 60,
        buildingWidth: 40,
        effectiveWindArea: 24,
        topographicFactor: 1.0,
        riskCategory: 2,
        address: '123 Main St, Fort Lauderdale, FL 33301',
      },
      enteredInput: {
        county: 'Broward',
        isHVHZ: true,
        ultimateWindSpeed: 140,
        exposureCategory: 'B',
        meanRoofHeight: 20,
        buildingLength: 60,
        buildingWidth: 40,
        effectiveWindArea: 24,
        topographicFactor: 1.0,
        riskCategory: 2,
        address: '123 Main St, Fort Lauderdale, FL 33301',
      },
      intermediate: {
        zoneEndWidth: 4,
        velocityPressure: 56.6,
        velocityPressureExcludingKd: 66.59,
        exposureCoefficient: 0.9,
        directionalityFactor: 0.85,
        groundElevationFactor: 1.0,
      },
      zone4: {
        positive: 63,
        negative: -68.7,
        asd: { positive: 37.8, negative: -41.2 },
        loads: { positive: 1512, negative: -1648.8 },
      },
      zone5: {
        positive: 63,
        negative: -81.9,
        asd: { positive: 37.8, negative: -49.1 },
        loads: { positive: 1512, negative: -1965.6 },
      },
      criticalPressure: { positive: 63, negative: 81.9 },
      criticalPressureASD: { positive: 37.8, negative: 49.1 },
      pressureBasis: 'strength',
      loadArea: 24,
      asce7Version: '7-22',
      floridaBuildingCodeVersion: '2023 FBC',
      calculatedAt: '2024-03-15T14:30:00.000Z',
      warnings: [
        'HVHZ Override: Wind speed increased from 140 mph to 170 mph per FBC 2023 Section 1620.2 (Broward County, Risk Category 2).',
        'HVHZ Override: Exposure category changed from B to C per FBC 2023 Section 1620.3 (Broward County).',
        'HVHZ Location: Broward County is a High-Velocity Hurricane Zone. FBC 2023 Section 1620.2. Broward County HVHZ rules apply. Products must meet Miami-Dade NOA or Florida Product Approval with HVHZ compliance. DIY submissions may require sealed engineering.',
        'High wind speed region (170 mph). Ensure all products are rated for hurricane-force winds.',
        'High suction pressure (81.9 psf, strength level). Zone 5 (corners) is the governing case. Verify product ratings carefully.',
      ],
    },
  ],
} as const;
