/**
 * JSON Schema (Draft-07) for ASCE 7-22 Calculator Input
 *
 * This schema defines the structure and constraints for wind pressure calculator inputs.
 * Designed for LLM integration to guide users in providing accurate building and site data.
 */

export const calculatorInputSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'ASCE 7-22 Wind Pressure Calculator Input',
  description:
    'Input parameters for calculating wind pressures on building components and cladding using ASCE 7-22 Chapter 30. All values must comply with ASCE 7-22 and Florida Building Code requirements.',
  type: 'object',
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
  additionalProperties: false,
  properties: {
    county: {
      type: 'string',
      description:
        'Florida county name where the building is located. Examples: "Broward", "Miami-Dade", "Hillsborough", "Orange", "Palm Beach". Miami-Dade and Broward are the High-Velocity Hurricane Zone (HVHZ): for those counties the Florida Building Code 2023 Section 1620.2 wind speed and Section 1620.3 exposure are applied automatically, whether or not isHVHZ is set. Enter the county name only (not a city).',
      minLength: 1,
      maxLength: 50,
      examples: ['Broward', 'Hillsborough', 'Miami-Dade'],
    },

    isHVHZ: {
      type: 'boolean',
      description:
        'Indicates whether the building location is within a High-Velocity Hurricane Zone (HVHZ). The HVHZ consists of Miami-Dade and Broward counties (Florida Building Code 2023, Section 1620). Setting isHVHZ to true for any other county is rejected with a validation error; it never silently proceeds with the entered wind speed and exposure. Must be a JSON boolean.',
      examples: [true, false],
    },

    ultimateWindSpeed: {
      type: 'number',
      description:
        'Ultimate wind speed (Vult) in miles per hour for the building location. This is obtained from ASCE 7-22 Figure 26.5-1 (Risk Category II locations) or adjusted for your risk category. In the HVHZ the Florida Building Code 2023 Section 1620.2 value is used when it is higher than the value entered (Miami-Dade 165/175/186/195 mph and Broward 156/170/180/185 mph for Risk Categories I/II/III/IV). This is a strength-level (ultimate) wind speed; all pressures returned are strength-level, not ASD.',
      minimum: 85,
      maximum: 300,
      examples: [140, 120, 115],
    },

    exposureCategory: {
      type: 'string',
      enum: ['B', 'C', 'D'],
      description:
        'Exposure category per ASCE 7-22 Section 26.7. Determines how wind speed varies with height based on surrounding terrain. ' +
        '- "B": Urban and suburban areas, wooded areas. Most common for residential buildings in populated areas. ' +
        '- "C": Open terrain with scattered obstructions (grassland, scattered trees). Typical for rural areas. ' +
        '- "D": Flat, open water areas (coastal zones without topographic features). Used for buildings near open water or coastal areas. ' +
        'Check local land use and terrain characteristics within 0.5 miles upwind of the building.',
      examples: ['B', 'C', 'D'],
    },

    meanRoofHeight: {
      type: 'number',
      description:
        'Mean roof height h in feet above grade: the average of the eave height and the height of the highest point of the roof. For roof slopes of 10 degrees or less the eave height may be used. Do not enter the eave height for a steeper roof; that understates the velocity pressure. Minimum 5 feet, maximum 60 feet (Chapter 30 Part 1 low-rise limit). Used to determine velocity pressure (qh) per ASCE 7-22 Section 26.10.',
      minimum: 5,
      maximum: 60,
      examples: [20, 30, 45],
    },

    buildingLength: {
      type: 'number',
      description:
        'Building length in feet, defined as the longest horizontal dimension. This is the distance measured parallel to the dominant wind direction. For rectangular buildings, this is the longer of the two horizontal dimensions. Used to calculate zone end width "a" per ASCE 7-22 Figure 30.3-1. Minimum 5 feet, maximum 1000 feet.',
      minimum: 5,
      maximum: 1000,
      examples: [60, 100, 150],
    },

    buildingWidth: {
      type: 'number',
      description:
        'Building width in feet, defined as the shortest horizontal dimension. This is the distance perpendicular to the dominant wind direction. For rectangular buildings, this is the shorter of the two horizontal dimensions. Also used to calculate zone end width "a" per ASCE 7-22 Figure 30.3-1. Minimum 5 feet, maximum 1000 feet.',
      minimum: 5,
      maximum: 1000,
      examples: [40, 60, 80],
    },

    effectiveWindArea: {
      type: 'number',
      description:
        'Effective wind area in square feet for the component being analyzed. It is used ONLY to select the pressure coefficient GCp (smaller areas give higher pressures; values of 10 sq ft or less give the maximum). For a single door or window this is normally width × height. Minimum 1 sq ft, maximum 1000 sq ft. Loads in pounds-force use tributaryArea when it is given, otherwise this value.',
      minimum: 1,
      maximum: 1000,
      examples: [6, 24, 100],
    },

    tributaryArea: {
      type: 'number',
      description:
        'Optional. Tributary (loaded) area in square feet used to convert pressure to force. Defaults to effectiveWindArea. Provide it whenever the two differ: for example when the effective wind area was entered conservatively small, is one leaf or panel of a larger assembly, or was increased by the span × span/3 rule.',
      exclusiveMinimum: 0,
      maximum: 5000,
      examples: [20, 48, 96],
    },

    topographicFactor: {
      type: 'number',
      description:
        'Topographic factor (Kzt) per ASCE 7-22 Section 26.8. Accounts for wind speed-up over hills, ridges, and escarpments. Default value is 1.0 for flat terrain. Use Kzt > 1.0 only if the building is located on the summit or upper half of an isolated hill, ridge, or escarpment where the slope exceeds certain thresholds. Values typically range from 1.0 (no effect) to 3.0 (extreme topographic speed-up). Most locations use 1.0. Consult ASCE 7-22 Section 26.8 for detailed guidance.',
      default: 1.0,
      minimum: 1.0,
      maximum: 3.0,
      examples: [1.0, 1.05, 1.5],
    },

    riskCategory: {
      type: 'integer',
      enum: [1, 2, 3, 4],
      description:
        'Risk category per ASCE 7-22 Table 1.5-1. No importance factor is applied: the risk category selects the wind speed map the user reads V from, and in the HVHZ it selects the Florida Building Code Section 1620.2 wind speed. Default is 2. ' +
        '- 1: Buildings with low hazard to human life (agricultural buildings, temporary structures). ' +
        '- 2: All buildings except those in categories 1, 3, or 4 (most residential and commercial buildings). ' +
        '- 3: Buildings with substantial hazard to human life (for example large assembly occupancies and schools). ' +
        '- 4: Essential facilities (for example hospitals with emergency treatment, fire stations, emergency operations centers). ' +
        'Default: 2 for typical residential buildings.',
      default: 2,
      examples: [1, 2, 3, 4],
    },

    address: {
      type: 'string',
      description:
        'Project street address or location description for record-keeping and documentation purposes. Not used in calculations but helps track project context. Example: "123 Main St, Orlando, FL 32801".',
      minLength: 0,
      maxLength: 200,
      examples: ['123 Main St, Orlando, FL 32801', '456 Oak Ave, Tampa, FL 33602'],
    },
  },

  examples: [
    {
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

    {
      county: 'Hillsborough',
      isHVHZ: false,
      ultimateWindSpeed: 115,
      exposureCategory: 'C',
      meanRoofHeight: 25,
      buildingLength: 80,
      buildingWidth: 50,
      effectiveWindArea: 6,
      riskCategory: 2,
      address: '456 Oak Ave, Tampa, FL 33602',
    },
  ],
} as const;
