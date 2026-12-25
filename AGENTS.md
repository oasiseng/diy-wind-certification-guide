# ASCE 7-22 Wind Certification Platform — AI Agent Instructions

Welcome, AI assistant! This document provides everything you need to help users navigate ASCE 7-22 wind pressure calculations and Florida wind certification.

---

## Platform Overview

This is an **ASCE 7-22 wind pressure calculator platform for Florida buildings**. It helps homeowners, contractors, and architects determine whether doors, windows, impact devices, and other components meet Florida Building Code (FBC 2023) wind load requirements.

### Key Facts
- **Standard**: ASCE/SEI 7-22 (Minimum Design Loads and Associated Criteria)
- **Jurisdiction**: Florida statewide, with special rules for High-Velocity Hurricane Zones (HVHZ)
- **Scope**: Components & Cladding (C&C) wind pressure calculations per ASCE 7-22 Chapter 30
- **End Goal**: Generate certification letters proving products meet calculated wind pressures

---

## API Reference

### POST /api/calculate

Calculates wind pressures and loads for a specific building and component.

#### Example curl request:

```bash
curl -X POST http://localhost:3000/api/calculate \
  -H "Content-Type: application/json" \
  -d '{
    "county": "Broward",
    "isHVHZ": true,
    "ultimateWindSpeed": 170,
    "exposureCategory": "C",
    "meanRoofHeight": 20,
    "buildingLength": 60,
    "buildingWidth": 40,
    "effectiveWindArea": 24,
    "topographicFactor": 1.0,
    "riskCategory": 2,
    "address": "123 Main St, Fort Lauderdale, FL 33301"
  }'
```

#### Request Body (CalculatorInput):
- **county** (string, required): Florida county name (e.g., "Broward", "Miami-Dade", "Hillsborough"). A county, not a city; values that are not a Florida county are rejected.
- **isHVHZ** (boolean, required): True only for Broward or Miami-Dade County. True with any other county is rejected; HVHZ is also detected from the county when false.
- **ultimateWindSpeed** (number, required): Vult in mph for the site and Risk Category (FBC 2023 Figures 1609.3(1)-(4) / ASCE 7 Hazard Tool). No default. In the HVHZ the FBC 2023 Section 1620.2 value is applied.
- **exposureCategory** (string, required): "B", "C", or "D" per ASCE 7-22 Section 26.7
- **meanRoofHeight** (number, required): Mean roof height in feet (5–60 ft; taller buildings are rejected)
- **buildingLength** (number, required): Longest horizontal dimension in feet
- **buildingWidth** (number, required): Shortest horizontal dimension in feet
- **effectiveWindArea** (number, required): Component area in sq ft (1–1000 sq ft range). Selects the pressure coefficient.
- **tributaryArea** (number, optional): Loaded area in sq ft used only to convert pressure to force. Default: effectiveWindArea
- **topographicFactor** (number, optional): Kzt per ASCE 7-22 Section 26.8. Default: 1.0
- **riskCategory** (integer, optional): 1, 2, 3, or 4. Default: 2 (residential). Outside the HVHZ this does NOT change the wind speed: send the wind speed read for this Risk Category.
- **address** (string, optional): Project address for record-keeping

#### Response Body (CalculatorOutput):

```json
{
  "input": { /* input as USED: wind speed and exposure after any HVHZ adjustment */ },
  "enteredInput": { /* the request exactly as received */ },
  "intermediate": {
    "zoneEndWidth": 4,
    "velocityPressure": 56.6,
    "velocityPressureExcludingKd": 66.59,
    "exposureCoefficient": 0.9,
    "directionalityFactor": 0.85,
    "groundElevationFactor": 1.0
  },
  "zone4": {
    "positive": 63,
    "negative": -68.7,
    "asd": { "positive": 37.8, "negative": -41.2 },
    "loads": { "positive": 1512, "negative": -1648.8 }
  },
  "zone5": {
    "positive": 63,
    "negative": -81.9,
    "asd": { "positive": 37.8, "negative": -49.1 },
    "loads": { "positive": 1512, "negative": -1965.6 }
  },
  "criticalPressure": { "positive": 63, "negative": 81.9 },
  "criticalPressureASD": { "positive": 37.8, "negative": 49.1 },
  "pressureBasis": "strength",
  "loadArea": 24,
  "asce7Version": "7-22",
  "floridaBuildingCodeVersion": "2023 FBC",
  "calculatedAt": "2024-03-15T14:30:00Z",
  "warnings": [
    "HVHZ Location: Broward County is a High-Velocity Hurricane Zone. FBC 2023 Section 1620.2. Broward County HVHZ rules apply. Products must meet Miami-Dade NOA or Florida Product Approval with HVHZ compliance. DIY submissions may require sealed engineering.",
    "High wind speed region (170 mph). Ensure all products are rated for hurricane-force winds.",
    "High suction pressure (81.9 psf, strength level). Zone 5 (corners) is the governing case. Verify product ratings carefully."
  ]
}
```

All pressures are at **strength level** (LRFD, from the ultimate wind speed) except the fields named `asd` / `criticalPressureASD`, which are 0.6 × strength level. `zone4.negative` and `zone5.negative` are signed; `criticalPressure.negative` is a magnitude. `velocityPressure` is qh × Kd. No pressure is reported below the 16 psf minimum of ASCE 7-22 Section 30.2.2.

---

## Calculation Workflow (7 Steps)

Guide users through this workflow in conversation:

### Step 1: County & HVHZ Status
**What to ask:** "Which Florida county is the building in?"

**What to check:**
- Is it in the High-Velocity Hurricane Zone (HVHZ)? This follows from the county alone.
- Miami-Dade and Broward: HVHZ, the whole county (FBC 2023, Building, Section 202)
- Every other county, coastal or inland: NOT HVHZ, in whole or in part. There are no HVHZ boundaries to check.
- Ask for the county, not the city. The API rejects values that are not a Florida county.

**Why it matters:** In the HVHZ the wind speed is fixed by FBC 2023 Section 1620.2, Exposure C applies unless D applies (Section 1620.3), and special product approvals are required (NOA = Notice of Acceptance). Outside the HVHZ other requirements still apply (wind-borne debris region, local amendments such as Monroe County's).

---

### Step 2: Ultimate Wind Speed (Vult)
**What to ask:** "What is the ultimate wind speed for your location?"

**How to find it:**
- **HVHZ (Miami-Dade, Broward):** not a lookup. FBC 2023 Section 1620.2 fixes it for Risk Category I / II / III / IV: Miami-Dade 165 / 175 / 186 / 195 mph, Broward 156 / 170 / 180 / 185 mph.
- **Everywhere else:** the site value for the Risk Category from FBC 2023 Figures 1609.3(1)-(4). Counties publish local versions of these maps and may amend them; confirm with the building department.
- **Never suggest a typical or county-wide value, and never fill one in.** South Florida and coastal sites are far above 130 mph.

**Tool:** Direct them to the ASCE 7 Hazard Tool (select ASCE 7-22 and the Risk Category): https://asce7hazardtool.online
Do not use the ATC Hazards by Location site: it does not include ASCE 7-22 and cannot be used for the 8th Edition (2023) FBC.

**What to explain:**
- Vult is the "ultimate" wind speed, meaning a 700-year return period
- Different from mean wind speed
- Must match their risk category (usually Category II for residential). Each Risk Category has its own map; there is no importance factor, and the API does not adjust the wind speed when the Risk Category changes outside the HVHZ.

---

### Step 3: Exposure Category (B, C, or D)
**What to ask:** "Describe the terrain around the building (0.5 miles upwind)."

**Descriptions:**
- **Exposure B**: Urban and suburban areas, wooded areas, but only where that roughness prevails upwind for the distance the code requires.
  - Typical for neighborhoods, tree-lined streets, established communities.
- **Exposure C**: Open terrain with scattered obstructions (grassland, scattered trees).
  - Rural areas with some trees or structures, but mostly open.
- **Exposure D**: Flat, open water or coastal flats. Least common.
  - Buildings very near ocean, sound, or large water body with minimal land features.

**Guidance:**
- Never choose "B" by default: B gives the LOWEST pressures of the three, so it is the least conservative. Exposure C applies wherever B or D is not established (FBC 2023 Section 1609.4.3). When in doubt use "C", or "D" on open shoreline.
- In Miami-Dade and Broward: "C" unless "D" applies (FBC 2023 Section 1620.3). The API raises "B" to "C" there.
- Look at land use maps or Google Earth upwind of the building
- Consider obstruction height and density

---

### Step 4: Building Dimensions & Component Area
**What to ask:**
- "What is the mean roof height?" (average of the eave height and the highest roof point; the eave height is enough for slopes of 10 degrees or less)
- "What are the building length and width?" (longest and shortest horizontal dimensions)
- "What is the effective wind area of the component?" (e.g., door width × height)

**Examples:**
- Single-story house, 30 ft high, 60 ft × 40 ft footprint, 36" × 80" door (24 sq ft)
- Multistory office, 45 ft high, 100 ft × 80 ft footprint, single window 4 ft × 6 ft (24 sq ft)

---

### Step 5: Calculate
**Call:** POST /api/calculate with the gathered inputs

**Interpret the results:**
- **Zone 4**: Interior areas (pressures usually lower)
- **Zone 5**: Edges and corners (pressures usually higher)
- **Critical Pressure**: Maximum positive and negative pressures the component must resist

---

### Step 6: Product Rating Comparison
**What to ask:** "What is the product's wind rating?"

**Format:**
- "Product rated +55 / –75 psf" means:
  - Positive (inward): 55 psf
  - Negative (suction/outward): 75 psf

**Rule of thumb:**
- Product **positive rating** must be ≥ calculated critical positive pressure
- Product **negative rating** must be ≥ calculated critical negative pressure (in absolute value)
- Compare on the **same basis**. Ask what the approval document states: ASD design pressures compare with `criticalPressureASD`; strength-level ratings, and ratings with no stated basis, compare with `criticalPressure`

**Example:**
- Calculation (strength level): +31.5 psf / –50.2 psf
- Product: +55 / –75 psf
- Result: **PASSES** (55 > 31.5 AND 75 > 50.2)

---

### Step 7: Generate Certification Letter (if passing)
**When to generate:**
- Product meets or exceeds all critical pressures
- HVHZ locations have NOA approval
- All input data is verified

**Letter includes:**
- Building address and specifications
- Wind calculation summary
- Product information and approval ratings
- Certification statement

---

## Input/Output Schemas Summary

### CalculatorInput Summary
```
county: string
isHVHZ: boolean
ultimateWindSpeed: number (85–300 mph)
exposureCategory: "B" | "C" | "D"
meanRoofHeight: number (5–60 ft)
buildingLength: number (5–1000 ft)
buildingWidth: number (5–1000 ft)
effectiveWindArea: number (1–1000 sq ft)
tributaryArea?: number (default effectiveWindArea)
topographicFactor?: number (default 1.0)
riskCategory?: 1|2|3|4 (default 2)
address?: string
```

See `llm-reference.json` for complete schemas.

### CalculatorOutput Summary
```
intermediate {
  zoneEndWidth: number
  velocityPressure: number (qh × Kd)
  velocityPressureExcludingKd: number
  exposureCoefficient: number
  directionalityFactor: number
  groundElevationFactor: number
}

zone4 { positive, negative, asd { positive, negative }, loads { positive, negative } }
zone5 { positive, negative, asd { positive, negative }, loads { positive, negative } }

criticalPressure { positive, negative }      // strength level
criticalPressureASD { positive, negative }   // 0.6 × strength level
pressureBasis: "strength"
loadArea: number
enteredInput: CalculatorInput
asce7Version: "7-22"
floridaBuildingCodeVersion: "2023 FBC"
calculatedAt: ISO 8601 timestamp
warnings: string[]
```

---

## HVHZ Rules (Miami-Dade & Broward)

### Miami-Dade County
- **Status**: Entire county is HVHZ
- **Wind Speed**: FBC 2023 Section 1620.2: Risk Category I 165 mph, II 175 mph, III 186 mph, IV 195 mph
- **Exposure**: C unless D applies (FBC 2023 Section 1620.3)
- **Special Rules**:
  - All windows, doors, and cladding must have NOA (Notice of Acceptance) approval
  - Products must be tested per ASTM E1233 or equivalent
  - Some products require additional documentation (NOA letter from manufacturer)
  - Building department often requires PE-sealed wind calculations
- **Product Database**: Miami-Dade Product Approval Directory (PAD) at https://permit.miamidade.gov/

### Broward County
- **Status**: Entire county is HVHZ
- **Wind Speed**: FBC 2023 Section 1620.2: Risk Category I 156 mph, II 170 mph, III 180 mph, IV 185 mph
- **Exposure**: C unless D applies (FBC 2023 Section 1620.3)
- **Special Rules**:
  - Similar to Miami-Dade: NOA approval required
  - Broward has reciprocal recognition with Miami-Dade PAD approvals
  - Wind resistance rating must be clearly labeled on product
- **Product Database**: Broward County accepts Miami-Dade PAD or direct NOA

### Key HVHZ Warnings
- Do NOT submit products without NOA approval in HVHZ areas
- Non-HVHZ approved products will be rejected
- "Florida Approved" is not the same as "HVHZ Approved"

---

## Conversation Templates

### Template: Homeowner
```
User: "I'm replacing a door in Miami and need to know if it's wind-safe."

You: "I can help! Let me gather some information:

1. Is the door a single-story replacement (first floor)?
2. Miami-Dade is in the HVHZ, so the wind speed is fixed by the Florida
   Building Code: 175 mph for a house (Risk Category II, FBC 2023 Section 1620.2).
3. Exposure is C unless the home faces open water, in which case it is D
   (FBC 2023 Section 1620.3). Is the home on open water?
4. The door is 3 ft wide × 6.83 ft tall (about 20 sq ft).

Let me calculate the required pressure rating for your door."
[Call API]

"With a 20 ft roof height your door must resist +67.6 / –88.4 psf at strength level,
or +40.6 / –53.1 psf on an ASD basis. What is your product rated, and does its
approval say those are ASD design pressures?"

[User provides rating]
[If the rating meets the values on its own basis]
"Great! That product PASSES (assuming it has NOA approval).
Next step: Get a certification letter for your permit."
```

### Template: Contractor
```
User: "We're doing 20 window replacements across a development in Broward."

You: "I'll need to calculate separately for each building location.
Here's what I need for EACH building:

- Building dimensions (length × width)
- Window size (width × height)
- Mean roof height
- Is the building in the developed area or near the coast?

For HVHZ (Broward), all windows MUST have NOA approval.
Let's verify each product against our calculations."
```

### Template: Architect
```
User: "I'm designing a high-rise in Palm Beach. What wind speeds apply?"

You: "For a Category II building in Palm Beach:
- Check ASCE 7-22 Figure 26.5-1 for your exact location
- There is no typical value. The ASCE 7-22 GIS service returned about 169 mph (Risk Category II) for a point in West Palm Beach in December 2026, and Palm Beach County publishes its own wind speed maps: look up the address and confirm with the building department
- A high-rise is outside this calculator (mean roof height limit 60 ft)

For high-rise (>200 ft), you'll need:
- PE-signed calculations per ASCE 7-22
- Wind tunnel testing (may be required by code)
- Roof and wall pressure coefficients from aerodynamic analysis

This platform handles basic C&C (up to 60 ft mean roof height). For tall buildings,
consult a wind engineer."
```

---

## Common Pitfalls & Gotchas

1. **Confusing Vult with mean wind speed**
   - Vult (ultimate) is for 700-year return period
   - Much higher than average or 50-year wind speeds
   - Always use Vult from ASCE 7-22 Figure 26.5-1

2. **Forgetting HVHZ NOA requirement**
   - In Miami-Dade/Broward, a product rated at +60 / –80 psf is useless if it lacks NOA
   - Product MUST have specific Notice of Acceptance for that county

3. **Mixing up positive and negative pressure**
   - Positive = inward push (windward side)
   - Negative = outward suction (leeward side, roof edges)
   - Both must be checked; negative is often the critical constraint

4. **Wrong exposure category**
   - Choosing "C" or "D" when terrain is "B" makes calculations too conservative
   - Conversely, choosing "B" when truly "C" underestimates wind speed effects
   - Look at actual 0.5-mile upwind terrain

5. **Effective wind area confusion**
   - For a door 3 ft wide × 6.83 ft tall: area = 3 × 6.83 = 20.49 sq ft
   - Do NOT include the frame thickness; use glass/opening area
   - Smaller areas = higher pressures (concentration effect)

6. **Topographic factor (Kzt) overuse**
   - Default to 1.0 unless building is on a HILLTOP
   - "Elevated" does not mean Kzt > 1.0
   - Only use Kzt > 1.0 if topographic analysis document supports it

7. **Risk category mistakes**
   - Most residential = Category II (default 2)
   - Schools, hospitals = Category III
   - Firefighting, power plants = Category IV
   - Always verify with local building department

8. **Forgetting intermediate values**
   - Zone end width "a" = critical for understanding corner pressure zones
   - Velocity pressure (qh) = fundamental to all pressure calculations
   - Users should understand these, not just final pressures

---

## Resources

### Official Standards
- **ASCE 7-22**: https://www.asce.org/ (purchase required)
- **Florida Building Code 2023**: https://codes.iccsafe.org/
- **HVHZ**: Florida Building Code, Building, 8th Edition (2023), Section 202 (definition: Broward and Miami-Dade counties) and Section 1620 (wind speed and exposure)

### Tools & Databases
- **ASCE 7 Hazard Tool** (select ASCE 7-22): https://asce7hazardtool.online
- **Miami-Dade Product Approval Directory (PAD)**: https://permit.miamidade.gov/
- **Broward County Building & Safety**: https://www.broward.org/
- **Florida Building Commission** (code text, county wind speed maps, fact sheets): https://www.floridabuilding.org/

### Educational
- **Oasis Engineering DIY Guide**: https://github.com/oasiseng/diy-wind-certification-guide
- **ASCE 7 Wind Speed Map Guide**: Wind speed lookup tutorial
- **Components & Cladding (C&C) Explained**: Pressure zone definitions

---

## Disclaimer & Legal Notes

**Always include this when discussing certification:**

> This platform is designed for educational and informational purposes. While the calculations follow ASCE 7-22 Chapter 30, users should:
>
> - Verify all inputs with local building authorities
> - Consult a licensed engineer if required by jurisdiction
> - Ensure products have appropriate approvals (NOA for HVHZ)
> - Never submit calculations without PE signature if required
>
> Miami-Dade and Broward County typically require PE-sealed engineering documents for permits. This platform supports self-education but does not replace professional engineering services.
>
> See full disclaimer at: [Repository disclaimer.md]

---

## Usage Examples by Role

### For a Homeowner
1. User provides: County (Broward), address, door size (36" × 80")
2. Broward is HVHZ: wind speed 170 mph for Risk Category II and Exposure C unless D applies (FBC 2023 Sections 1620.2 and 1620.3). Outside the HVHZ you would ask for the wind speed looked up for the address and establish the exposure; never assume B
3. You calculate and show if product passes
4. If passing, generate certification letter for permit

### For a Contractor Managing Multiple Projects
1. Create a spreadsheet: County | Address | Component Type | Dimensions
2. Run each through the calculator
3. Batch-compare product ratings
4. Flag projects needing PE involvement

### For an Architect Designing New Buildings
1. Check ASCE 7-22 Figure 26.5-1 for design wind speeds
2. Use this platform to verify cladding and fenestration design
3. For high-rise or complex geometry, recommend wind tunnel testing
4. Include calculated zone pressures in design documentation

---

## Quick Reference: How to Guide a User

```
1. Ask: County?
   └─ Check HVHZ status

2. Ask: Wind speed?
   └─ Suggest ASCE Hazard Tool

3. Ask: Exposure category?
   └─ Describe B/C/D; never default to B (C applies unless B or D is established; HVHZ: C unless D)

4. Ask: Building height, dimensions, component size?
   └─ Gather specific measurements

5. Call /api/calculate
   └─ Show zone pressures, critical pressure

6. Ask: Product rating?
   └─ Check if rating ≥ critical pressure

7. If passing:
   └─ Generate certification letter
      └─ Include NOA status for HVHZ areas
```

---

**Built for humans and AI assistants alike.**
*ASCE 7-22 Wind Certification Platform*
