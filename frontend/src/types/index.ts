export interface User {
  id: string;
  email: string;
  full_name: string;
  role: 'patient' | 'doctor' | 'admin';
  created_at?: string;
}

export interface ParameterCorrection {
  id: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  corrected_at: string;
}

export interface ReportParameter {
  id: string;
  report_id: string;
  test_name: string;
  canonical_code?: string;
  section_panel?: string;
  raw_text?: string;
  raw_value?: string;
  numeric_value?: number;
  unit?: string;
  reference_range_raw?: string;
  range_low?: number;
  range_high?: number;
  ocr_confidence?: number;
  confidence_score?: number;
  is_duplicate?: boolean;
  page_number?: number;
  bounding_box?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
  verification_status: 'auto_extracted' | 'auto_verified' | 'user_verified' | 'user_corrected' | 'needs_review';
  classification_status: 'In Range' | 'Below Range' | 'Above Range' | 'Needs Verification' | 'Unable to Classify';
  classification_reason?: string;
  rule_engine_version?: string;
  corrections?: ParameterCorrection[];
}

export interface RadarFinding {
  check: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  remediation: string;
}

export interface QualityRadarData {
  report_id: string;
  status: 'Readable' | 'Needs Review' | 'Incomplete' | 'Unsupported';
  readability_score: number;
  findings: RadarFinding[];
  summary_message: string;
}

export interface Report {
  id: string;
  owner_id: string;
  family_member_id?: string | null;
  file_name: string;
  file_hash?: string;
  file_hash_sha256?: string;
  file_size_bytes?: number;
  mime_type?: string;
  privacy_mode?: 'private_history' | 'temporary_session';
  status: string;
  report_date?: string;
  lab_name?: string;
  panel_category?: string;
  extracted_text_preview?: string;
  created_at: string;
  updated_at?: string;
  parameters?: ReportParameter[];
  radar?: QualityRadarData;
}

export interface TrustTraceNode {
  step: string;
  title: string;
  description: string;
  data: Record<string, any>;
  verified: boolean;
}

export interface TrustTraceData {
  parameter_id: string;
  test_name: string;
  provenance_chain: TrustTraceNode[];
  official_sources: Array<{
    source_id: string;
    name: string;
    organization: string;
    url: string;
    trust_tier: string;
    description: string;
  }>;
  remaining_uncertainty?: string | null;
}

export interface VisitReadyQuestion {
  category: string;
  question_text: string;
  rationale: string;
  context_trigger: string;
}

export interface VisitReadyData {
  report_id: string;
  language: string;
  patient_context_summary?: string;
  report_summary?: string;
  abnormal_parameters?: Array<{
    test_name: string;
    value: string;
    unit: string;
    reference_range: string;
    status: string;
    section_panel?: string;
  }>;
  unverified_parameters?: Array<{
    test_name: string;
    raw_value: string;
    unit: string;
    reference_range: string;
    reason: string;
  }>;
  previous_comparison?: Array<{
    test_name: string;
    previous_date?: string;
    previous_value: string | number;
    current_value: string | number;
    unit?: string;
    delta: string | number;
    direction?: string;
    trend?: string;
    current_status?: string;
  }>;
  key_discussion_points: string[];
  suggested_questions: VisitReadyQuestion[];
  clinical_disclaimer: string;
}

export interface MedicalKnowledgeEntry {
  canonical_code: string;
  test_name?: string;
  display_name?: string;
  category?: string;
  verified_aliases?: string[];
  aliases?: string[];
  definition: string;
  test_purpose: string;
  what_it_measures: string;
  clinical_significance_high?: string;
  clinical_significance_low?: string;
  non_disease_factors?: string[];
  doctor_questions_bank: string[];
  sources: Array<{
    source_id: string;
    name: string;
    organization: string;
    url: string;
    trust_tier: string;
    description: string;
  }>;
  review_status?: string;
  last_reviewed?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatResponse {
  reply: string;
  suggested_followups: string[];
  sources: Array<{
    source_id: string;
    name: string;
    organization: string;
    url: string;
    trust_tier: string;
    description: string;
  }>;
  disclaimer: string;
}

export interface PatientHealthProfile {
  id: string;
  user_id: string;
  age?: number | null;
  gender?: string | null;
  blood_group?: string | null;
  allergies: string[];
  chronic_conditions: string[];
  current_medications?: string[];
  medical_history_notes?: string | null;
  medications?: Array<{
    name: string;
    dosage?: string;
    frequency?: string;
  }>;
  previous_doctor_visits: Array<{
    doctor?: string;
    doctor_name?: string;
    specialty?: string;
    facility?: string;
    date?: string;
    visit_date?: string;
    notes?: string;
  }>;
  emergency_contact?: string | null;
  consent_analytics: boolean;
  consent_doctor_sharing: boolean;
  retention_days?: number;
}

export interface FamilyMember {
  id: string;
  owner_id?: string;
  primary_user_id?: string;
  full_name: string;
  relationship_type: string;
  age?: number | null;
  gender?: string | null;
  blood_group?: string | null;
  permission_level?: string;
  allergies?: string[];
  chronic_conditions?: string[];
  separate_permissions?: boolean;
  created_at: string;
}

export interface HealthReminder {
  id: string;
  user_id: string;
  family_member_id?: string | null;
  title: string;
  reminder_type: string;
  due_date: string;
  notes?: string | null;
  is_completed: boolean;
  created_at: string;
}

export interface HealthGoal {
  id: string;
  user_id: string;
  family_member_id?: string | null;
  canonical_code?: string | null;
  test_name: string;
  unit?: string | null;
  target_low?: number | null;
  target_high?: number | null;
  target_date?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface HealthAlertRule {
  id: string;
  user_id: string;
  family_member_id?: string | null;
  canonical_code?: string | null;
  test_name: string;
  unit?: string | null;
  min_threshold?: number | null;
  max_threshold?: number | null;
  min_consecutive_reports: number;
  is_active: boolean;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  total_reports: number;
  total_parameters: number;
  in_range_count: number;
  below_range_count: number;
  above_range_count: number;
  out_of_range_total: number;
  pending_verification_count: number;
  historical_changes: Array<{
    test_name: string;
    canonical_code?: string;
    unit?: string;
    previous_value: number;
    previous_date: string;
    current_value: number;
    current_date: string;
    delta: number;
    percent_change: number;
    direction: 'increasing' | 'decreasing' | 'stable';
    current_status: string;
  }>;
  recent_reports: Array<{
    id: string;
    file_name: string;
    lab_name?: string;
    report_date: string;
    panel_category: string;
    status: string;
    parameter_count: number;
    out_of_range_count: number;
  }>;
  health_summary_text: string;
}

export interface NearbyFacility {
  id: string;
  name: string;
  facility_type: string;
  specialties: string[];
  address: string;
  distance_km: number;
  lat: number;
  lon: number;
  phone: string;
  website: string;
  booking_url: string;
  directions_url: string;
  open_hours: string;
  verified_source: string;
}

