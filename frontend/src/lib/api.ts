function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configured) {
    return '/api/v1';
  }
  return configured.endsWith('/api/v1') ? configured : `${configured}/api/v1`;
}

const API_BASE = resolveApiBase();

export class ApiClient {
  private static token: string | null = localStorage.getItem('lablens_token');

  static setToken(token: string) {
    this.token = token;
    localStorage.setItem('lablens_token', token);
  }

  static clearToken() {
    this.token = null;
    localStorage.removeItem('lablens_token');
  }

  static getToken(): string | null {
    return this.token;
  }

  private static async request<T>(endpoint: string, options: RequestInit = {}, retries = 2): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    if (!(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (res.status === 204) {
      return {} as T;
    }

    if (res.status === 413) {
      throw new Error(
        'Uploaded file exceeded the server or proxy request size limit (4.5 MB on Vercel proxy, 15 MB direct backend limit). Configure VITE_API_BASE_URL to point directly to the backend URL or upload a smaller file.'
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    const trimmed = rawText.trimStart();
    const isHtmlPayload =
      contentType.includes('text/html') ||
      trimmed.startsWith('<');

    // Retry transient cold-start/gateway HTML pages on safe idempotent GET requests
    const method = (options.method || 'GET').toUpperCase();
    if (isHtmlPayload) {
      if (retries > 0 && (method === 'GET' || res.status === 502 || res.status === 503 || res.status === 504)) {
        const delayMs = retries >= 2 ? 1200 : 2500;
        await new Promise((r) => setTimeout(r, delayMs));
        return this.request<T>(endpoint, options, retries - 1);
      }
      throw new Error('Backend gateway returned an unexpected HTML response. If the backend is waking up from sleep, please retry in a moment.');
    }

    if (retries > 0 && method === 'GET' && [502, 503, 504].includes(res.status)) {
      const delayMs = retries >= 2 ? 1200 : 2500;
      await new Promise((r) => setTimeout(r, delayMs));
      return this.request<T>(endpoint, options, retries - 1);
    }

    if (!res.ok) {
      let errorMsg = `HTTP Error ${res.status}`;
      try {
        const errJson = JSON.parse(rawText);
        const detail = errJson.detail ?? errJson.error ?? errJson.message;
        if (detail) {
          errorMsg = typeof detail === 'string' ? detail : JSON.stringify(detail);
        }
      } catch {
        if (rawText && !trimmed.startsWith('<') && rawText.length < 300) {
          errorMsg = rawText;
        }
      }
      throw new Error(errorMsg);
    }

    if (!trimmed) {
      return {} as T;
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new Error('Invalid JSON response received from server.');
    }
  }

  // Auth
  static async register(data: any) {
    return this.request<any>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  static async login(email: string, password: string) {
    const res = await this.request<any>('/auth/login-json', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.access_token) {
      this.setToken(res.access_token);
    }
    return res;
  }

  static async firebaseLogin(idToken: string) {
    const res = await this.request<any>('/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ id_token: idToken }),
    });
    if (res.access_token) {
      this.setToken(res.access_token);
    }
    return res;
  }

  static async getMe() {
    return this.request<any>('/auth/me');
  }

  static async forgotPassword(email: string) {
    return this.request<any>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  static async resetPassword(email: string, newPassword: string, token?: string) {
    return this.request<any>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, new_password: newPassword, token }),
    });
  }

  // Reports
  static async uploadReport(formData: FormData) {
    return await this.request<any>('/reports/upload', {
      method: 'POST',
      body: formData,
    });
  }

  static async listReports(familyMemberId?: string) {
    const q = familyMemberId ? `?family_member_id=${encodeURIComponent(familyMemberId)}` : '';
    return this.request<any[]>(`/reports${q}`);
  }

  static async getReport(reportId: string) {
    return this.request<any>(`/reports/${reportId}`);
  }

  static async deleteReport(reportId: string) {
    return this.request<any>(`/reports/${reportId}`, {
      method: 'DELETE',
    });
  }

  static async fetchReportFileBlob(reportId: string): Promise<{ blob: Blob; contentType: string }> {
    const headers: Record<string, string> = {};
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    const res = await fetch(`${API_BASE}/reports/${encodeURIComponent(reportId)}/file`, {
      headers,
      credentials: 'include',
    });
    const contentType = (res.headers.get('content-type') || 'application/pdf').toLowerCase();
    if (!res.ok || contentType.includes('text/html')) {
      throw new Error('Unable to load original report document.');
    }
    const blob = await res.blob();
    return { blob, contentType };
  }

  static async fetchSampleReportPdfBlob(variant: 'comprehensive' | 'baseline' | 'imperfect' = 'comprehensive'): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    const res = await fetch(`${API_BASE}/reports/sample-pdf?sample_type=${variant}&variant=${variant}`, {
      headers,
      credentials: 'include',
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || contentType.includes('text/html')) {
      throw new Error('Failed to fetch sample clinical PDF from server.');
    }
    return res.blob();
  }

  // Verification Workspace
  static async updateParameter(reportId: string, paramId: string, updateData: any) {
    return this.request<any>(`/reports/${reportId}/parameters/${paramId}`, {
      method: 'PATCH',
      body: JSON.stringify(updateData),
    });
  }

  static async verifyParameter(reportId: string, paramId: string, verified = true) {
    return this.request<any>(`/reports/${reportId}/parameters/${paramId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ verified }),
    });
  }

  // TrustTrace
  static async getTrustTrace(reportId: string, paramId: string) {
    return this.request<any>(`/reports/${reportId}/parameters/${paramId}/trust-trace`);
  }

  // VisitReady
  static async getVisitReady(reportId: string, lang = 'en') {
    return this.request<any>(`/reports/${reportId}/visit-ready?lang=${lang}`);
  }

  static async getVisitReadyWithContext(reportId: string, context: any, lang = 'en') {
    return this.request<any>(`/reports/${reportId}/visit-ready/with-context?lang=${lang}`, {
      method: 'POST',
      body: JSON.stringify(context),
    });
  }

  // Explanations
  static async getExplanation(reportId: string, paramId: string, lang = 'en') {
    return this.request<any>(`/classification/reports/${reportId}/parameters/${paramId}/explanation?lang=${lang}`);
  }

  // Comparability & Trends
  static async evaluateComparability(payload: any) {
    return this.request<any>('/comparison/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async getAllTrends(familyMemberId?: string) {
    const q = familyMemberId ? `?family_member_id=${encodeURIComponent(familyMemberId)}` : '';
    return this.request<any>(`/comparison/all-trends${q}`);
  }

  // Patient Health History, Family & Reminders
  static async getPatientProfile() {
    return this.request<any>('/patient/profile');
  }

  static async updatePatientProfile(data: any) {
    return this.request<any>('/patient/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  static async listFamilyMembers() {
    return this.request<any[]>('/patient/family');
  }

  static async createFamilyMember(data: any) {
    return this.request<any>('/patient/family', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  static async deleteFamilyMember(memberId: string) {
    return this.request<any>(`/patient/family/${memberId}`, {
      method: 'DELETE',
    });
  }

  static async listReminders() {
    return this.request<any[]>('/patient/reminders');
  }

  static async createReminder(data: any) {
    return this.request<any>('/patient/reminders', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  static async updateReminder(reminderId: string, data: any) {
    return this.request<any>(`/patient/reminders/${reminderId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  static async deleteReminder(reminderId: string) {
    return this.request<any>(`/patient/reminders/${reminderId}`, {
      method: 'DELETE',
    });
  }

  // Personal Biomarker Health Goals
  static async listGoals(familyMemberId?: string) {
    const q = familyMemberId ? `?family_member_id=${encodeURIComponent(familyMemberId)}` : '';
    return this.request<any[]>(`/patient/goals${q}`);
  }

  static async createGoal(data: {
    test_name: string;
    canonical_code?: string | null;
    unit?: string | null;
    target_low?: number | null;
    target_high?: number | null;
    target_date?: string | null;
    notes?: string | null;
    family_member_id?: string | null;
  }) {
    return this.request<any>('/patient/goals', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  static async updateGoal(
    goalId: string,
    data: {
      test_name?: string;
      canonical_code?: string | null;
      unit?: string | null;
      target_low?: number | null;
      target_high?: number | null;
      target_date?: string | null;
      notes?: string | null;
      family_member_id?: string | null;
    }
  ) {
    return this.request<any>(`/patient/goals/${goalId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  static async deleteGoal(goalId: string) {
    return this.request<any>(`/patient/goals/${goalId}`, {
      method: 'DELETE',
    });
  }

  // Custom Multi-Report Biomarker Alert Thresholds
  static async listAlertRules(familyMemberId?: string) {
    const q = familyMemberId ? `?family_member_id=${encodeURIComponent(familyMemberId)}` : '';
    return this.request<any[]>(`/patient/alert-rules${q}`);
  }

  static async createAlertRule(data: {
    test_name: string;
    canonical_code?: string | null;
    unit?: string | null;
    min_threshold?: number | null;
    max_threshold?: number | null;
    min_consecutive_reports?: number;
    is_active?: boolean;
    notes?: string | null;
    family_member_id?: string | null;
  }) {
    return this.request<any>('/patient/alert-rules', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  static async updateAlertRule(
    ruleId: string,
    data: {
      test_name?: string;
      canonical_code?: string | null;
      unit?: string | null;
      min_threshold?: number | null;
      max_threshold?: number | null;
      min_consecutive_reports?: number;
      is_active?: boolean;
      notes?: string | null;
      family_member_id?: string | null;
    }
  ) {
    return this.request<any>(`/patient/alert-rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  static async deleteAlertRule(ruleId: string) {
    return this.request<any>(`/patient/alert-rules/${ruleId}`, {
      method: 'DELETE',
    });
  }

  // Knowledge Hub
  static async getKnowledgeTests() {
    return this.request<any[]>('/knowledge/tests');
  }

  // Downloads (PDF & CSV)
  private static async downloadEndpoint(endpoint: string, filename: string) {
    const headers: Record<string, string> = {};
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const res = await fetch(`${API_BASE}${endpoint}`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      let msg = 'Failed to generate export file.';
      try {
        const data = await res.json();
        const detail = data?.detail ?? data?.message ?? data?.error;
        if (detail) msg = String(detail);
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  }

  static async downloadPdf(reportId: string, filename = 'LabLens_Summary.pdf') {
    return this.downloadEndpoint(`/reports/${reportId}/export-pdf`, filename);
  }

  static async downloadReportCsv(reportId: string, filename = 'LabLens_Report_Parameters.csv') {
    return this.downloadEndpoint(`/reports/${reportId}/export-csv`, filename);
  }

  static async downloadPortfolioPdf(filename = 'LabLens_Health_Portfolio.pdf') {
    return this.downloadEndpoint('/patient/export-portfolio-pdf', filename);
  }

  static async downloadConsolidatedSummaryPdf(params: {
    startDate?: string;
    endDate?: string;
    familyMemberId?: string;
    flaggedOnly?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params.startDate?.trim()) qs.set('start_date', params.startDate.trim());
    if (params.endDate?.trim()) qs.set('end_date', params.endDate.trim());
    if (params.familyMemberId?.trim()) qs.set('family_member_id', params.familyMemberId.trim());
    if (params.flaggedOnly) qs.set('flagged_only', 'true');

    const querySuffix = qs.toString() ? `?${qs.toString()}` : '';
    const rangeSlug =
      params.startDate && params.endDate
        ? `${params.startDate}_to_${params.endDate}`
        : params.startDate
        ? `from_${params.startDate}`
        : params.endDate
        ? `until_${params.endDate}`
        : 'all_time';
    const filename = `LabLens_Consolidated_Summary_${rangeSlug}.pdf`;

    const headers: Record<string, string> = {};
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const res = await fetch(`${API_BASE}/patient/export-summary-pdf${querySuffix}`, {
      headers,
      credentials: 'include',
    });

    if (!res.ok) {
      let msg = 'Failed to generate consolidated PDF summary.';
      try {
        const data = await res.json();
        if (data?.detail) msg = String(data.detail);
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
    return filename;
  }

  static async downloadPortfolioCsv(filename = 'LabLens_Complete_Health_Records.csv') {
    return this.downloadEndpoint('/patient/export-csv', filename);
  }

  // Assistant Chatbot
  static async sendChatMessage(
    message: string,
    history: any[] = [],
    context?: any,
    language = 'en'
  ) {
    return this.request<any>('/chat', {
      method: 'POST',
      body: JSON.stringify({
        message,
        conversation_history: history,
        context,
        language,
      }),
    });
  }
}


