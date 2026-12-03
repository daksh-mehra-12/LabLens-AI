import { NearbyFacility, Report, ReportParameter } from '../types';

export interface SpecialtyRecommendation {
  specialtyId: string;
  label: string;
  priority: 'primary' | 'secondary' | 'routine';
  flaggedMarkers: string[];
  reason: string;
  careTip: string;
}

export interface HealthCareContext {
  recommendedSpecialtyId: string;
  recommendations: SpecialtyRecommendation[];
  flaggedParameters: Array<{
    testName: string;
    valueDisplay: string;
    status: string;
    specialtyId: string;
  }>;
  sourceReportName: string | null;
  sourceReportDate: string | null;
  hasFlaggedMarkers: boolean;
}

export interface RankedFacility extends NearbyFacility {
  contextScore: number;
  matchBadge: 'Top Context Match' | 'Recommended' | 'Nearby Care';
  matchedDepartments: string[];
  contextReason: string;
}

interface SpecialtyRule {
  specialtyId: string;
  label: string;
  keywords: string[];
  careTip: string;
  departmentAliases: string[];
}

const SPECIALTY_RULES: SpecialtyRule[] = [
  {
    specialtyId: 'endocrinologist',
    label: 'Endocrinologist',
    keywords: [
      'hba1c',
      'a1c',
      'glucose',
      'blood sugar',
      'fasting',
      'insulin',
      'tsh',
      'thyroid',
      'free t3',
      'free t4',
      't3',
      't4',
      'cortisol',
    ],
    careTip: 'Bring your glucose/HbA1c or thyroid trend log and note fasting duration before blood draw.',
    departmentAliases: ['endocrinologist', 'endocrinology', 'diabetes', 'diabetology', 'thyroid', 'metabolic'],
  },
  {
    specialtyId: 'cardiologist',
    label: 'Cardiologist',
    keywords: [
      'cholesterol',
      'ldl',
      'hdl',
      'vldl',
      'triglyceride',
      'lipid',
      'apob',
      'lp(a)',
      'hs-crp',
      'homocysteine',
      'troponin',
    ],
    careTip: 'Share recent lipid profile trends alongside blood pressure readings and family cardiovascular history.',
    departmentAliases: ['cardiologist', 'cardiology', 'heart', 'cardiac', 'vascular'],
  },
  {
    specialtyId: 'nephrologist',
    label: 'Nephrologist',
    keywords: [
      'creatinine',
      'egfr',
      'gfr',
      'urea',
      'bun',
      'uric acid',
      'albumin/creatinine',
      'microalbumin',
      'potassium',
      'sodium',
      'kidney',
      'renal',
    ],
    careTip: 'Bring hydration notes, current medications/supplements, and prior kidney panel comparisons.',
    departmentAliases: ['nephrologist', 'nephrology', 'kidney', 'renal'],
  },
  {
    specialtyId: 'gastroenterologist',
    label: 'Hepatologist / Gastroenterologist',
    keywords: [
      'sgpt',
      'alt',
      'sgot',
      'ast',
      'bilirubin',
      'alkaline phosphatase',
      'alp',
      'ggt',
      'liver',
      'amylase',
      'lipase',
      'albumin',
    ],
    careTip: 'List any over-the-counter pain relievers, herbal supplements, or recent dietary changes.',
    departmentAliases: ['gastroenterologist', 'gastroenterology', 'hepatologist', 'hepatology', 'liver', 'gastro'],
  },
  {
    specialtyId: 'general_physician',
    label: 'General Physician',
    keywords: [
      'hemoglobin',
      'haemoglobin',
      'wbc',
      'rbc',
      'platelet',
      'mcv',
      'mch',
      'hematocrit',
      'pcv',
      'esr',
      'crp',
      'vitamin d',
      'vitamin b12',
      'b12',
      'ferritin',
      'iron',
      'calcium',
      'cbc',
    ],
    careTip: 'A primary care physician can review full blood counts, vitamin levels, and coordinate any specialist referrals.',
    departmentAliases: ['general physician', 'general', 'internal medicine', 'primary care', 'family medicine', 'multi-specialty'],
  },
  {
    specialtyId: 'dermatologist',
    label: 'Dermatologist',
    keywords: ['biotin', 'zinc', 'ige', 'allergy'],
    careTip: 'Bring recent vitamin and nutritional deficiency results when discussing skin or hair symptoms.',
    departmentAliases: ['dermatologist', 'dermatology', 'skin'],
  },
  {
    specialtyId: 'ophthalmologist',
    label: 'Ophthalmologist',
    keywords: ['retinal', 'eye'],
    careTip: 'Routine dilated retinal screening is commonly discussed when long-term glucose markers are elevated.',
    departmentAliases: ['ophthalmologist', 'ophthalmology', 'eye', 'retina'],
  },
];

function isParameterFlagged(param: ReportParameter): boolean {
  const status = (param.classification_status || '').toLowerCase();
  return (
    status.includes('above') ||
    status.includes('below') ||
    status.includes('high') ||
    status.includes('low') ||
    status.includes('critical') ||
    status.includes('borderline')
  );
}

function matchSpecialtyForParameter(param: ReportParameter): SpecialtyRule {
  const haystack = `${param.test_name || ''} ${param.canonical_code || ''} ${param.section_panel || ''}`.toLowerCase();
  for (const rule of SPECIALTY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule;
    }
  }
  return SPECIALTY_RULES.find((r) => r.specialtyId === 'general_physician')!;
}

function formatParamValue(param: ReportParameter): string {
  const val =
    param.numeric_value !== undefined && param.numeric_value !== null
      ? String(param.numeric_value)
      : param.raw_value || '';
  return [val, param.unit].filter(Boolean).join(' ').trim();
}

/**
 * Picks the most relevant report (activeReport if it has parameters, else latest by report_date/created_at)
 * and derives deterministic, educational care-navigation specialty recommendations.
 */
export function deriveHealthCareContext(
  reports: Report[],
  activeReport?: Report | null
): HealthCareContext {
  const candidates = (reports || []).filter((r) => (r.parameters?.length || 0) > 0);
  let targetReport: Report | null = null;

  if (activeReport && (activeReport.parameters?.length || 0) > 0) {
    targetReport = activeReport;
  } else if (candidates.length > 0) {
    targetReport = [...candidates].sort((a, b) => {
      const da = a.report_date || a.created_at || '';
      const db = b.report_date || b.created_at || '';
      return db.localeCompare(da);
    })[0];
  }

  if (!targetReport) {
    return {
      recommendedSpecialtyId: 'all',
      recommendations: [
        {
          specialtyId: 'general_physician',
          label: 'General Physician',
          priority: 'routine',
          flaggedMarkers: [],
          reason: 'Upload a lab report to unlock biomarker-matched specialist recommendations, or browse routine checkup clinics near you.',
          careTip: 'Bring previous lab printouts and a list of regular medications to your wellness consultation.',
        },
      ],
      flaggedParameters: [],
      sourceReportName: null,
      sourceReportDate: null,
      hasFlaggedMarkers: false,
    };
  }

  const flagged = (targetReport.parameters || []).filter(isParameterFlagged);
  if (flagged.length === 0) {
    return {
      recommendedSpecialtyId: 'general_physician',
      recommendations: [
        {
          specialtyId: 'general_physician',
          label: 'General Physician',
          priority: 'routine',
          flaggedMarkers: [],
          reason: `All ${targetReport.parameters?.length || 0} indexed markers in ${targetReport.file_name} fall within printed reference limits. A General Physician can assist with routine annual preventive follow-ups.`,
          careTip: 'Keep your verified LabLens summary handy for annual preventive checkups.',
        },
      ],
      flaggedParameters: [],
      sourceReportName: targetReport.file_name,
      sourceReportDate: targetReport.report_date || null,
      hasFlaggedMarkers: false,
    };
  }

  const grouped = new Map<
    string,
    { rule: SpecialtyRule; markers: string[]; count: number; hasGlycemicFlag: boolean }
  >();
  const flaggedParameters: HealthCareContext['flaggedParameters'] = [];

  for (const param of flagged) {
    const rule = matchSpecialtyForParameter(param);
    const valStr = formatParamValue(param);
    const markerLabel = valStr ? `${param.test_name} (${valStr})` : param.test_name;
    flaggedParameters.push({
      testName: param.test_name,
      valueDisplay: valStr || param.classification_status,
      status: param.classification_status,
      specialtyId: rule.specialtyId,
    });

    const lowerName = (param.test_name || '').toLowerCase();
    const isGlycemic =
      lowerName.includes('hba1c') || lowerName.includes('glucose') || lowerName.includes('sugar');

    const entry = grouped.get(rule.specialtyId);
    if (entry) {
      if (!entry.markers.includes(markerLabel)) entry.markers.push(markerLabel);
      entry.count += 1;
      entry.hasGlycemicFlag = entry.hasGlycemicFlag || isGlycemic;
    } else {
      grouped.set(rule.specialtyId, {
        rule,
        markers: [markerLabel],
        count: 1,
        hasGlycemicFlag: isGlycemic,
      });
    }
  }

  const sortedGroups = Array.from(grouped.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const order = [
      'endocrinologist',
      'cardiologist',
      'nephrologist',
      'gastroenterologist',
      'general_physician',
      'dermatologist',
      'ophthalmologist',
    ];
    return order.indexOf(a.rule.specialtyId) - order.indexOf(b.rule.specialtyId);
  });

  const recommendations: SpecialtyRecommendation[] = sortedGroups.map((g, idx) => ({
    specialtyId: g.rule.specialtyId,
    label: g.rule.label,
    priority: idx === 0 ? 'primary' : 'secondary',
    flaggedMarkers: g.markers,
    reason: `Suggested for discussing ${g.markers.slice(0, 3).join(', ')}${
      g.markers.length > 3 ? ` +${g.markers.length - 3} more` : ''
    } with a qualified clinician.`,
    careTip: g.rule.careTip,
  }));

  // If multiple distinct specialist categories are involved, include General Physician as a care coordinator option
  if (!grouped.has('general_physician')) {
    const gpRule = SPECIALTY_RULES.find((r) => r.specialtyId === 'general_physician')!;
    recommendations.push({
      specialtyId: 'general_physician',
      label: gpRule.label,
      priority: 'routine',
      flaggedMarkers: flaggedParameters.slice(0, 3).map((f) => f.testName),
      reason: 'Ideal starting point to review your complete panel holistically and coordinate specialist referrals if needed.',
      careTip: gpRule.careTip,
    });
  }

  return {
    recommendedSpecialtyId: recommendations[0]?.specialtyId || 'all',
    recommendations,
    flaggedParameters,
    sourceReportName: targetReport.file_name,
    sourceReportDate: targetReport.report_date || null,
    hasFlaggedMarkers: true,
  };
}

/**
 * Scores and ranks nearby facilities based on both distance and how well their departments
 * match the patient's active specialty filter and lab-report care context.
 */
export function rankFacilitiesForContext(
  facilities: NearbyFacility[],
  context: HealthCareContext,
  selectedSpecialty: string
): RankedFacility[] {
  const activeRuleIds =
    selectedSpecialty && selectedSpecialty !== 'all'
      ? [selectedSpecialty]
      : context.recommendations
          .filter((r) => r.priority === 'primary' || r.priority === 'secondary')
          .map((r) => r.specialtyId);

  const relevantRules = SPECIALTY_RULES.filter((r) => activeRuleIds.includes(r.specialtyId));

  const ranked: RankedFacility[] = (facilities || []).map((fac) => {
    const facSpecsLower = (fac.specialties || []).map((s) => s.toLowerCase());
    const facTypeLower = (fac.facility_type || '').toLowerCase();
    const matchedDepartments: string[] = [];

    for (const rule of relevantRules) {
      const hasDirectMatch = facSpecsLower.some((sp) =>
        rule.departmentAliases.some((alias) => sp.includes(alias) || alias.includes(sp))
      );
      if (hasDirectMatch) {
        matchedDepartments.push(rule.label);
      }
    }

    const isMultiSpecialtyHospital =
      facTypeLower.includes('multi-specialty') ||
      facTypeLower.includes('super specialty') ||
      facTypeLower.includes('hospital') ||
      facSpecsLower.some((s) => s.includes('multi-specialty'));

    const is24Hours = (fac.open_hours || '').toLowerCase().includes('24');

    // Proximity bonus (0-40 points, higher for closer clinics/hospitals)
    const dist = Number.isFinite(fac.distance_km) ? fac.distance_km : 50;
    const proximityScore = Math.max(0, 40 - Math.min(dist, 40));

    // Context relevance bonus (0-60 points)
    let relevanceScore = 0;
    if (matchedDepartments.length > 0) {
      relevanceScore += Math.min(50, 32 + (matchedDepartments.length - 1) * 10);
    } else if (isMultiSpecialtyHospital) {
      relevanceScore += 18;
    }
    if (is24Hours) relevanceScore += 6;
    if ((fac.verified_source || '').toLowerCase().includes('registry') || (fac.verified_source || '').toLowerCase().includes('ministry')) {
      relevanceScore += 4;
    }

    const contextScore = Math.round(proximityScore + relevanceScore);

    let matchBadge: RankedFacility['matchBadge'] = 'Nearby Care';
    let contextReason = `${dist} km from your location · Verified care center.`;

    if (matchedDepartments.length > 0 && context.hasFlaggedMarkers && dist <= 50) {
      matchBadge = 'Top Context Match';
      contextReason = `Offers ${matchedDepartments.slice(0, 2).join(' & ')} aligned with your flagged lab markers (${dist} km away).`;
    } else if (matchedDepartments.length > 0) {
      matchBadge = 'Recommended';
      contextReason = `Matches your ${matchedDepartments[0]} care filter (${dist} km away).`;
    } else if (isMultiSpecialtyHospital && dist <= 50) {
      matchBadge = 'Recommended';
      contextReason = `Multi-specialty hospital with comprehensive diagnostic & specialist review (${dist} km away).`;
    }

    return {
      ...fac,
      contextScore,
      matchBadge,
      matchedDepartments,
      contextReason,
    };
  });

  // Sort by context match tier first when flagged markers exist, then by distance cleanly
  return ranked.sort((a, b) => {
    const tierWeight = (badge: RankedFacility['matchBadge']) =>
      badge === 'Top Context Match' ? 2 : badge === 'Recommended' ? 1 : 0;
    const diffTier = tierWeight(b.matchBadge) - tierWeight(a.matchBadge);
    if (diffTier !== 0) return diffTier;
    if (Math.abs(a.distance_km - b.distance_km) > 0.2) {
      return a.distance_km - b.distance_km;
    }
    return b.contextScore - a.contextScore;
  });
}
