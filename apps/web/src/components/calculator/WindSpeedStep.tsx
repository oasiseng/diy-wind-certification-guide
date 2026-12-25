'use client';

import { useState } from 'react';
import { getCounty, getMinimumWindSpeed } from '@/lib/counties';
import { validateWindStep, WIND_SPEED_SOURCES } from '@/lib/wind-inputs';
import type { WindSpeedSource } from '@/lib/wind-inputs';
import type { ExposureCategory } from '@oasis/asce7-calculator';

interface WindSpeedStepProps {
  formData: any;
  onDataChange: (updates: any) => void;
  onNext: () => void;
  onBack: () => void;
}

const EXPOSURE_CATEGORIES: { id: ExposureCategory; label: string; description: string }[] = [
  {
    id: 'B',
    label: 'Exposure B',
    description: 'Urban and suburban areas with trees and buildings',
  },
  {
    id: 'C',
    label: 'Exposure C',
    description: 'Open terrain with scattered obstructions',
  },
  {
    id: 'D',
    label: 'Exposure D',
    description: 'Flat unobstructed coastal areas',
  },
];

export function WindSpeedStep({ formData, onDataChange, onNext, onBack }: WindSpeedStepProps) {
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const county = getCounty(formData.county);

  const minimumWindSpeed = county?.isHVHZ
    ? getMinimumWindSpeed(formData.county, formData.riskCategory.toString())
    : undefined;

  const minExposureCategory = county?.minimumExposureCategory;

  const handleValidation = () => {
    // Rules live in lib/wind-inputs.ts (pure, unit-tested): no default wind
    // speed, a stated source outside the HVHZ, and a wind speed entered for
    // the Risk Category that is currently selected.
    const found = validateWindStep(
      {
        ultimateWindSpeed: formData.ultimateWindSpeed,
        windSpeedRiskCategory: formData.windSpeedRiskCategory ?? null,
        windSpeedSource: formData.windSpeedSource ?? '',
        riskCategory: formData.riskCategory,
        exposureCategory: formData.exposureCategory,
      },
      county ?? null
    );
    const errors: Record<string, string> = {};
    if (found.windSpeed) errors.windSpeed = found.windSpeed;
    if (found.source) errors.source = found.source;
    if (found.exposure) errors.exposure = found.exposure;

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleNext = () => {
    if (handleValidation()) {
      onNext();
    }
  };

  return (
    <div className="space-y-6">
      {/* Wind Speed Input */}
      <div className="space-y-3">
        <div className="flex items-start justify-between">
          <label className="block text-sm font-semibold text-gray-900">
            Ultimate Wind Speed (mph)
          </label>
          <a
            href="https://asce7hazardtool.online"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-blue-600 hover:text-blue-800 underline"
          >
            Find your wind speed →
          </a>
        </div>
        <input
          type="number"
          value={formData.ultimateWindSpeed ? formData.ultimateWindSpeed : ''}
          onChange={(e) => {
            // Remember which Risk Category this number was entered for.
            onDataChange({
              ultimateWindSpeed: parseFloat(e.target.value) || 0,
              windSpeedRiskCategory: formData.riskCategory,
            });
            setValidationErrors((prev) => ({ ...prev, windSpeed: '' }));
          }}
          min="85"
          max="300"
          step="1"
          className={`w-full px-4 py-3 border-2 rounded-lg focus:outline-none transition-colors ${
            validationErrors.windSpeed
              ? 'border-red-500 focus:border-red-600'
              : 'border-gray-300 focus:border-blue-600'
          }`}
          placeholder="Required: look up this address (no default)"
        />
        <p className="text-xs text-gray-600">
          Look up the wind speed for this address and for the Risk Category selected below. A county-wide
          or typical value is not a site value.
        </p>
        {!minimumWindSpeed && (
          <div className="space-y-1">
            <label className="block text-sm font-semibold text-gray-900">
              Where did this wind speed come from?
            </label>
            <select
              value={formData.windSpeedSource ?? ''}
              onChange={(e) => {
                onDataChange({ windSpeedSource: e.target.value as WindSpeedSource | '' });
                setValidationErrors((prev) => ({ ...prev, source: '' }));
              }}
              className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:outline-none focus:border-blue-600 transition-colors"
            >
              <option value="">Select a source...</option>
              {WIND_SPEED_SOURCES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {validationErrors.source && (
              <p className="text-sm text-red-600 font-medium">{validationErrors.source}</p>
            )}
          </div>
        )}
        {minimumWindSpeed && (
          <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm text-blue-900">
            HVHZ wind speed: {minimumWindSpeed} mph (Risk Category {formData.riskCategory}, FBC 2023 Section 1620.2)
          </div>
        )}
        {validationErrors.windSpeed && (
          <p className="text-sm text-red-600 font-medium">{validationErrors.windSpeed}</p>
        )}
      </div>

      {/* Risk Category */}
      <div className="space-y-3">
        <label className="block text-sm font-semibold text-gray-900">
          Risk Category
        </label>
        <select
          value={formData.riskCategory}
          onChange={(e) => {
            // The wind speed is NOT carried over to the new Risk Category:
            // windSpeedRiskCategory keeps the old value, so validation asks
            // for the wind speed to be looked up again.
            onDataChange({ riskCategory: parseInt(e.target.value) as 1 | 2 | 3 | 4 });
            setValidationErrors((prev) => ({ ...prev, windSpeed: '' }));
          }}
          className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:outline-none focus:border-blue-600 transition-colors"
        >
          <option value="1">Category 1 - Agricultural, temporary structures</option>
          <option value="2">Category 2 - Residential (default)</option>
          <option value="3">Category 3 - Commercial, office buildings</option>
          <option value="4">Category 4 - Emergency, essential services</option>
        </select>
        <p className="text-xs text-gray-600">Most residential buildings use Category 2</p>
        {!minimumWindSpeed &&
          formData.ultimateWindSpeed > 0 &&
          formData.windSpeedRiskCategory != null &&
          formData.windSpeedRiskCategory !== formData.riskCategory && (
            <div className="bg-red-50 border border-red-300 rounded p-3 text-sm text-red-900">
              The wind speed above was entered for Risk Category {formData.windSpeedRiskCategory}. Each Risk
              Category has its own wind speed map. Look up Risk Category {formData.riskCategory} and re-enter
              the wind speed.
            </div>
          )}
      </div>

      {/* Exposure Category */}
      <div className="space-y-3">
        <label className="block text-sm font-semibold text-gray-900">
          Exposure Category
        </label>
        <div className="space-y-2">
          {EXPOSURE_CATEGORIES.map((category) => {
            const isDisabled = minExposureCategory && category.id < minExposureCategory;
            return (
              <label
                key={category.id}
                className={`flex items-start space-x-3 p-3 border-2 rounded-lg cursor-pointer transition-colors ${
                  formData.exposureCategory === category.id
                    ? 'border-blue-600 bg-blue-50'
                    : isDisabled
                    ? 'border-gray-200 bg-gray-100 opacity-60 cursor-not-allowed'
                    : 'border-gray-300 hover:border-blue-400'
                }`}
              >
                <input
                  type="radio"
                  name="exposure"
                  value={category.id}
                  checked={formData.exposureCategory === category.id}
                  onChange={(e) => {
                    onDataChange({ exposureCategory: e.target.value as ExposureCategory });
                    setValidationErrors((prev) => ({ ...prev, exposure: '' }));
                  }}
                  disabled={isDisabled}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold text-gray-900">{category.label}</div>
                  <div className="text-sm text-gray-600">{category.description}</div>
                </div>
              </label>
            );
          })}
        </div>
        {validationErrors.exposure && (
          <p className="text-sm text-red-600 font-medium">{validationErrors.exposure}</p>
        )}
      </div>

      {/* HVHZ Notice */}
      {county?.isHVHZ && minExposureCategory && (
        <div className="bg-yellow-50 border-2 border-yellow-400 rounded-lg p-4">
          <div className="flex items-start space-x-2">
            <span className="text-xl">⚠️</span>
            <div className="text-sm">
              <p className="font-semibold text-yellow-900 mb-1">HVHZ Restrictions</p>
              <p className="text-yellow-800">
                This HVHZ county requires minimum Exposure Category {minExposureCategory} and minimum wind speeds.
                These selections may be restricted.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Navigation */}
      <div className="flex justify-between pt-4 border-t">
        <button
          onClick={onBack}
          className="px-6 py-3 bg-gray-200 text-gray-800 rounded-lg font-semibold hover:bg-gray-300 transition-colors"
        >
          Back
        </button>
        <button
          onClick={handleNext}
          className="px-6 py-3 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 transition-colors"
        >
          Next
        </button>
      </div>
    </div>
  );
}
