/**
 * GET /api/llm-context
 *
 * LLM Integration Context Endpoint
 *
 * Returns comprehensive, structured context about wind certification
 * that enables LLMs to guide users through the entire process.
 */

import { NextRequest, NextResponse } from 'next/server';
import { calculatorInputSchema, calculatorOutputSchema } from '@oasis/schemas';
import type { CalculatorInput, CalculatorOutput } from '@oasis/asce7-calculator';
import { calculate } from '@oasis/asce7-calculator';

export async function GET(request: NextRequest) {
  // Add CORS headers for external access
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  try {
    // Generate example outputs by running calculations
    const hvhzExample: CalculatorInput = {
      county: 'Broward',
      isHVHZ: true,
      // FBC 2023 Section 1620.2 (Risk Category II) and 1620.3
      ultimateWindSpeed: 170,
      exposureCategory: 'C',
      meanRoofHeight: 20,
      buildingLength: 60,
      buildingWidth: 40,
      effectiveWindArea: 24,
      topographicFactor: 1.0,
      riskCategory: 2,
      address: '123 Main St, Fort Lauderdale, FL 33301',
    };

    const nonHVHZExample: CalculatorInput = {
      county: 'Hillsborough',
      isHVHZ: false,
      // Illustrative only: the ASCE 7-22 GIS service returned 141.3 mph
      // (Risk Category II) for a downtown Tampa point in December 2026.
      ultimateWindSpeed: 142,
      exposureCategory: 'C',
      meanRoofHeight: 25,
      buildingLength: 80,
      buildingWidth: 50,
      effectiveWindArea: 6,
      topographicFactor: 1.0,
      riskCategory: 2,
      address: '456 Oak Ave, Tampa, FL 33602',
    };

    const hvhzOutput = calculate(hvhzExample);
    const nonHVHZOutput = calculate(nonHVHZExample);

    const contextData = {
      // Metadata
      platform: 'Oasis Engineering Wind Certification Platform',
      version: '1.0.0',
      description:
        'Comprehensive context for LLM-guided wind load certification for Florida homeowners.',
      lastUpdated: new Date().toISOString(),

      // Standards and versions
      standards: {
        asce7Version: '7-22',
        floridaBuildingCodeVersion: '2023 FBC',
      },

      // JSON Schemas
      schemas: {
        input: calculatorInputSchema,
        output: calculatorOutputSchema,
      },

      // API endpoint information
      endpoints: {
        calculate: {
          method: 'POST',
          path: '/api/calculate',
          description: 'Calculate wind pressures for a given location and building parameters',
          inputSchema: 'schemas.input',
          outputSchema: 'schemas.output',
        },
        llmContext: {
          method: 'GET',
          path: '/api/llm-context',
          description: 'Get comprehensive context and examples for LLM integration',
        },
      },

      // Example inputs for LLM reference
      example_inputs: [
        {
          name: 'HVHZ Example (High-Velocity Hurricane Zone)',
          description: 'Example from Broward County with HVHZ conditions',
          input: hvhzExample,
        },
        {
          name: 'Non-HVHZ Example',
          description: 'Example from Hillsborough County without HVHZ',
          input: nonHVHZExample,
        },
      ],

      // Example outputs from running calculations
      example_outputs: [
        {
          name: 'HVHZ Example Output',
          description: 'Calculation result for Broward County (HVHZ)',
          output: hvhzOutput,
        },
        {
          name: 'Non-HVHZ Example Output',
          description: 'Calculation result for Hillsborough County (non-HVHZ)',
          output: nonHVHZOutput,
        },
      ],

      // Key terminology glossary
      glossary: {
        Vult: 'Ultimate wind speed in mph for the site and the building Risk Category (700-year return period for Risk Category II), from FBC 2023 Figures 1609.3(1)-(4) or the ASCE 7 Hazard Tool. In Broward and Miami-Dade it is fixed by FBC 2023 Section 1620.2. There is no typical or default value.',
        Kz: 'Exposure coefficient at mean roof height. Depends on exposure category (B/C/D) per ASCE 7-22 Table 26.10-1. Accounts for how wind speed varies with terrain roughness.',
        qh: 'Velocity pressure in psf at mean roof height: qh = 0.00256 × Kz × Kzt × Ke × V² with V in mph (ASCE 7-22 Eq. 26.10-1). The output field velocityPressure is qh × Kd.',
        'Zone 4':
          'Interior zone pressure on building facades, away from edges and corners. Zone 4 typically experiences lower suction pressure than Zone 5.',
        'Zone 5':
          'Corner/edge zone pressure near building edges and corners. Zone 5 experiences higher suction due to flow separation. This is the governing (most critical) case.',
        HVHZ: 'High-Velocity Hurricane Zone: Broward and Miami-Dade counties, each in its entirety, and nowhere else (FBC 2023, Building, Section 202). Wind speed per Section 1620.2; Exposure C unless D applies per Section 1620.3.',
        GCp: 'External pressure coefficient for components and cladding per ASCE 7-22 Figure 30.3-1 (walls). Depends on effective wind area and zone.',
        GCpi: 'Internal pressure coefficient per ASCE 7-22 Section 26.13. For enclosed buildings, typically ±0.18.',
        'Design pressure': 'Final pressure on component p = qh × Kd × (GCp − GCpi) (ASCE 7-22 Eq. 30.3-1), not less than 16 psf (Section 30.2.2). Results are at strength level; the ASD fields are 0.6 × those values.',
        'Effective wind area':
          'Tributary area for the component being analyzed. For doors/windows = width × height. Determines which GCp curve applies.',
        'Exposure category':
          'B = urban/suburban (obstructed), only where established; C = open terrain and every case where B or D is not established (FBC 2023 Section 1609.4.3); D = coastal/flat open water. B gives the lowest pressures: never assume it. HVHZ: C unless D applies. Determines exposure coefficient Kz.',
        Kzt: 'Topographic factor per ASCE 7-22 Section 26.8. Default 1.0 for flat terrain. Higher on hills, ridges and escarpments; it must be calculated for the site.',
        'Risk category':
          'Building risk category per ASCE 7-22 Table 1.5-1. Default 2 for residential. There is no importance factor for wind: each Risk Category has its own wind speed map (FBC 2023 Figures 1609.3(1)-(4)). Outside the HVHZ the calculator does not change the wind speed when the Risk Category changes, so the wind speed must be looked up for that Risk Category.',
        'Florida Product Approval': 'Number (e.g., FL12345-R3) indicating door/window is tested and approved for use in Florida per FBC.',
        NOA: 'Notice of Acceptance. Miami-Dade County approval for products in HVHZ. Some HVHZ locations require both Florida Product Approval AND Miami-Dade NOA.',
      },

      // Wind certification workflow
      workflow_steps: [
        {
          step: 1,
          title: 'Find Your Wind Speed',
          description:
            'Use ASCE 7 Hazard Tool to get the ultimate wind speed (Vult) for your location.',
          details: [
            'Visit https://asce7hazardtool.online',
            'Enter your full project address',
            'Use Risk Category II',
            'Note the Ultimate Wind Speed (Vult) in mph',
          ],
          inputs: ['projectAddress', 'riskCategory'],
          outputs: ['ultimateWindSpeed'],
        },
        {
          step: 2,
          title: 'Determine Exposure Category',
          description:
            'Classify your property based on surrounding terrain and obstructions.',
          details: [
            'B = Urban/suburban with buildings and trees (most common)',
            'C = Open terrain with scattered obstructions (rural areas)',
            'D = Coastal/open water areas (beaches, waterfront)',
            'Check ASCE 7-22 Section 26.7 for detailed guidance',
          ],
          inputs: ['surroundingTerrain', 'landUse'],
          outputs: ['exposureCategory'],
        },
        {
          step: 3,
          title: 'Measure Door/Window Dimensions',
          description: 'Get exact dimensions of the product being analyzed.',
          details: [
            'Width in feet (decimal format)',
            'Height in feet (decimal format)',
            'Effective wind area = width × height',
            'Small components (< 10 sqft) may have different GCp curves',
          ],
          inputs: ['doorWidth', 'doorHeight'],
          outputs: ['effectiveWindArea'],
        },
        {
          step: 4,
          title: 'Calculate Wind Pressures',
          description:
            'Use the calculator to determine required pressure ratings for your location and component.',
          details: [
            'POST to /api/calculate with CalculatorInput',
            'Receives CalculatorOutput with zone pressures',
            'Zone 5 (corners) is governing case',
            'Critical pressure is the maximum across all zones',
          ],
          inputs: [
            'ultimateWindSpeed',
            'exposureCategory',
            'effectiveWindArea',
            'buildingDimensions',
          ],
          outputs: ['zone4Pressure', 'zone5Pressure', 'criticalPressure'],
        },
        {
          step: 5,
          title: "Look Up Product's Florida Approval",
          description:
            'Find the product approval number and review rated pressures.',
          details: [
            'Go to https://www.floridabuilding.org/pri/Pages/FloridaProductApprovalSearch.aspx',
            'Search by approval number (e.g., FL12345-R3)',
            'Download the approval PDF',
            'Locate tested pressures (e.g., +65 psf / –70 psf)',
            'Note if product has Miami-Dade NOA for HVHZ',
          ],
          inputs: ['productApprovalNumber'],
          outputs: ['ratedPositivePressure', 'ratedNegativePressure', 'hvhzApproved'],
        },
        {
          step: 6,
          title: 'Compare Required vs Rated Pressures',
          description:
            'Verify that product ratings meet or exceed calculated requirements.',
          details: [
            'For all zones (4 and 5):',
            'Rated positive ≥ required positive?',
            'Rated negative ≥ required negative?',
            'If yes to all → PASS → Product suitable for location',
            'If no to any → FAIL → Product not suitable',
            'Zone 5 is most critical for edge/corner components',
          ],
          inputs: [
            'requiredPositivePressure',
            'requiredNegativePressure',
            'ratedPositivePressure',
            'ratedNegativePressure',
          ],
          outputs: ['comparisonResult', 'passFailStatus', 'margin'],
        },
        {
          step: 7,
          title: 'Prepare Certification Package',
          description:
            'Compile documentation for your building department submission.',
          details: [
            'Generate homeowner certification letter',
            'Include: address, product info, wind speed source, calculation result, product approval',
            'Attach screenshots or PDFs of:',
            '  - ASCE 7 Hazard Tool result (wind speed)',
            '  - Wind pressure calculator output',
            '  - Florida Product Approval PDF',
            'Optional: Diameter verification photos, product spec sheets',
          ],
          inputs: ['projectAddress', 'productName', 'calculatorOutput', 'approvalPDF'],
          outputs: ['certificationPackage', 'PDF'],
        },
      ],

      // HVHZ-specific rules
      hvhz_rules: {
        description:
          'Special requirements for High-Velocity Hurricane Zone (HVHZ) areas in Florida',
        // FBC 2023, Building, Section 202: the HVHZ consists of Broward and
        // (Miami-)Dade counties. Monroe, Collier and Lee are NOT HVHZ.
        hvhzCounties: ['Miami-Dade', 'Broward'],
        notHvhz:
          'Every other Florida county, in whole and in part (including Monroe, Collier, Lee and Palm Beach). Local requirements may still apply there, for example in Monroe County.',
        requirements: [
          'HVHZ wind speed is fixed by FBC 2023 Section 1620.2 for Risk Category I / II / III / IV: Miami-Dade 165 / 175 / 186 / 195 mph; Broward 156 / 170 / 180 / 185 mph',
          'Exposure Category C unless Exposure Category D applies (FBC 2023 Section 1620.3)',
          'Products may require Miami-Dade NOA (Notice of Acceptance) in addition to Florida Product Approval',
          'Some products are Florida-approved but not Miami-Dade NOA approved',
          'Always check HVHZ status and product approvals carefully',
        ],
        miamidadeDade: {
          description: 'Miami-Dade County HVHZ overrides',
          windSpeedOverride:
            'Wind speed below the FBC 2023 Section 1620.2 value is raised to it: 165 / 175 / 186 / 195 mph for Risk Category I / II / III / IV. Exposure B is raised to C (Section 1620.3).',
          requiresNOA: 'Products typically require Miami-Dade NOA for any exterior element',
        },
        broward: {
          description: 'Broward County HVHZ overrides',
          windSpeedOverride:
            'Wind speed below the FBC 2023 Section 1620.2 value is raised to it: 156 / 170 / 180 / 185 mph for Risk Category I / II / III / IV. Exposure B is raised to C (Section 1620.3).',
          requiresNOA:
            'Check current Broward requirements; NOA may be required for some elements',
        },
      },

      // Product comparison instructions
      product_comparison_instructions: {
        overview:
          'To determine if a product is suitable for a location, compare calculated required pressures against product rated pressures.',
        steps: [
          {
            step: 1,
            description: 'Get required pressures from calculator output (critical pressure)',
            detail: 'criticalPressure.positive and criticalPressure.negative are at strength level; criticalPressureASD is 0.6 × those. Use the basis stated in the product approval; if none is stated, use criticalPressure.',
          },
          {
            step: 2,
            description: 'Get product rated pressures from Florida Product Approval',
            detail:
              'Usually shown as "+XX psf / −YY psf" (positive / negative, with negative as positive number)',
          },
          {
            step: 3,
            description: 'Compare for BOTH positive and negative pressure',
            detail:
              'Product must meet or exceed BOTH to pass. Zone 5 (corners) is the critical case.',
          },
          {
            step: 4,
            description: 'Calculate margins (optional, for reference)',
            detail: 'Positive margin = rated - required. Negative = deficient.',
          },
          {
            step: 5,
            description: 'Check HVHZ requirements if applicable',
            detail:
              'If location is HVHZ, verify product has appropriate Miami-Dade NOA or equivalent approval',
          },
        ],
        passFailCriteria: {
          pass: 'Product rated positive ≥ required positive AND product rated negative ≥ required negative (for all zones)',
          fail: 'If any condition fails, product does not meet requirements',
        },
        exampleComparison: {
          location: 'Broward County (HVHZ)',
          requiredPositive: '+31.5 psf',
          requiredNegative: '−50.2 psf (shown as 50.2)',
          productRated: '+65 psf / −70 psf',
          result: 'PASS (65 ≥ 31.5 and 70 ≥ 50.2)',
          margin: '+33.5 psf positive, +19.8 psf negative',
        },
      },

      // Example prompts for users
      conversation_prompts: [
        {
          prompt:
            'I want to replace my front door in Miami-Dade County. Help me find the right product.',
          guidance:
            'Ask for: address, current door dimensions, product name/number. Then use the calculator to determine required pressures.',
        },
        {
          prompt: 'Is my window rated for my location?',
          guidance:
            'Ask for: location (address or county), window approval number. Get required pressures from calculator, lookup product ratings, compare.',
        },
        {
          prompt: 'What does "Zone 5" mean?',
          guidance:
            'Explain: Zone 5 is the corner/edge zone (within distance "a" of corners). It experiences higher suction. This is the governing case for most doors and windows.',
        },
        {
          prompt: 'Do I need Miami-Dade approval?',
          guidance:
            'HVHZ is Broward and Miami-Dade only. If the county is one of those two, the product needs HVHZ approval (NOA) in addition to Florida Product Approval. Other counties are not HVHZ; ask the building department what it accepts.',
        },
        {
          prompt: 'How do I prepare my submission package?',
          guidance:
            'Walk through steps 1-7 of the workflow. Help generate certification letter, gather screenshots, organize PDFs.',
        },
        {
          prompt: 'What is the exposure category?',
          guidance:
            'Describe the three categories: B (urban/suburban), C (open terrain), D (coastal/open water). Ask about surrounding terrain and land use.',
        },
        {
          prompt:
            'My product has a margin of 20 psf. Is that good?',
          guidance:
            'Explain: Margin = rated - required. Positive margin is good (excess capacity). 10-20 psf is typical. Higher margins provide more safety factor.',
        },
      ],

      // Helpful links and resources
      links: {
        'ASCE 7 Hazard Tool': 'https://asce7hazardtool.online',
        'Florida Product Approval Database':
          'https://www.floridabuilding.org/pri/Pages/FloridaProductApprovalSearch.aspx',
        'Wind Calculations Free Tools': 'https://windcalculations.com/free-wind-calculators',
        'ASCE 7-22 Standard': 'https://www.asce.org/publications-and-resources/standards/asce-7-22',
        'Florida Building Code 2023 FBC': 'https://www.floridabuilding.org/',
        'Miami-Dade Product Approval':
          'https://www.miamidade.gov/business/library/emergency-management/product-approval-search.html',
      },
    };

    return NextResponse.json(contextData, {
      status: 200,
      headers: corsHeaders,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    return NextResponse.json(
      {
        error: 'Failed to generate context',
        details: errorMessage,
      },
      {
        status: 500,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      }
    );
  }
}

/**
 * OPTIONS endpoint for CORS preflight
 */
export async function OPTIONS(request: NextRequest) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  return NextResponse.json({}, { headers: corsHeaders });
}
