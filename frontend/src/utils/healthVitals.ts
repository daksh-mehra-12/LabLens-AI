import { Report } from '../types';

export type VitalMetric = 'weight' | 'blood_pressure';

export interface VitalReading {
  id: string;
  date: string; // YYYY-MM-DD
  weightKg?: number;
  systolic?: number;
  diastolic?: number;
  note?: string;
  source: 'manual' | 'report';
}

export interface SparklinePoint {
  id: string;
  date: string;
  shortDate: string;
  weightKg?: number;
  systolic?: number;
  diastolic?: number;
  note?: string;
  source: 'manual' | 'report';
}

export interface VitalTrendSummary {
  count: number;
  latestDisplay: string;
  latestDate: string | null;
  deltaDisplay: string | null;
  deltaDirection: 'up' | 'down' | 'flat';
  rangeDisplay: string | null;
  statusLabel: string;
  statusTone: 'emerald' | 'amber' | 'rose' | 'slate';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoDateUtcMs(dateStr: string): number | null {
  if (!dateStr || !ISO_DATE_RE.test(dateStr.trim())) return null;
  const [y, m, d] = dateStr.trim().split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

export function formatShortDate(dateStr: string): string {
  const ms = parseIsoDateUtcMs(dateStr);
  if (ms === null) return dateStr;
  const dt = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${dt.getUTCDate()} ${months[dt.getUTCMonth()]}`;
}

export function getTodayIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Filters readings strictly to the trailing inclusive 30-day window ending on `referenceDateIso`
 * and returns chronologically sorted sparkline points for the requested metric.
 */
export function filterLast30Days(
  readings: VitalReading[],
  metric: VitalMetric,
  referenceDateIso: string = getTodayIsoDate()
): SparklinePoint[] {
  const refMs = parseIsoDateUtcMs(referenceDateIso);
  if (refMs === null) return [];

  const windowStartMs = refMs - 29 * 24 * 60 * 60 * 1000;

  return readings
    .filter((r) => {
      const ms = parseIsoDateUtcMs(r.date);
      if (ms === null || ms < windowStartMs || ms > refMs) return false;
      if (metric === 'weight') {
        return typeof r.weightKg === 'number' && Number.isFinite(r.weightKg) && r.weightKg > 0;
      }
      return (
        typeof r.systolic === 'number' &&
        Number.isFinite(r.systolic) &&
        r.systolic > 0 &&
        typeof r.diastolic === 'number' &&
        Number.isFinite(r.diastolic) &&
        r.diastolic > 0
      );
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({
      id: r.id,
      date: r.date,
      shortDate: formatShortDate(r.date),
      weightKg: r.weightKg,
      systolic: r.systolic,
      diastolic: r.diastolic,
      note: r.note,
      source: r.source,
    }));
}

/**
 * Extracts genuine Weight or Blood Pressure readings if present in verified lab reports.
 * Never fabricates missing values.
 */
export function extractVitalsFromReports(reports: Report[]): VitalReading[] {
  const out: VitalReading[] = [];
  for (const rep of reports || []) {
    const dateStr = (rep.report_date || rep.created_at || '').slice(0, 10);
    if (!parseIsoDateUtcMs(dateStr)) continue;

    let weightKg: number | undefined;
    let systolic: number | undefined;
    let diastolic: number | undefined;

    for (const p of rep.parameters || []) {
      const name = `${p.test_name || ''} ${p.canonical_code || ''}`.toLowerCase();
      const rawVal = String(p.raw_value || '').trim();
      const numVal = typeof p.numeric_value === 'number' && Number.isFinite(p.numeric_value) ? p.numeric_value : null;

      if (/\b(body\s+)?weight\b/.test(name) && numVal !== null && numVal >= 20 && numVal <= 300) {
        const unit = (p.unit || '').toLowerCase();
        weightKg = unit.includes('lb') ? Number((numVal * 0.453592).toFixed(1)) : Number(numVal.toFixed(1));
      } else if (/blood\s+pressure|\bbp\b/.test(name)) {
        const bpMatch = rawVal.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
        if (bpMatch) {
          const sys = Number(bpMatch[1]);
          const dia = Number(bpMatch[2]);
          if (sys >= 70 && sys <= 260 && dia >= 40 && dia <= 160) {
            systolic = sys;
            diastolic = dia;
          }
        }
      } else if (/systolic/.test(name) && numVal !== null && numVal >= 70 && numVal <= 260) {
        systolic = Math.round(numVal);
      } else if (/diastolic/.test(name) && numVal !== null && numVal >= 40 && numVal <= 160) {
        diastolic = Math.round(numVal);
      }
    }

    if (weightKg !== undefined || (systolic !== undefined && diastolic !== undefined)) {
      out.push({
        id: `rep_${rep.id}`,
        date: dateStr,
        weightKg,
        systolic,
        diastolic,
        note: `From ${rep.file_name}`,
        source: 'report',
      });
    }
  }
  return out;
}

export function validateVitalInput(
  metric: VitalMetric,
  payload: { date: string; weightKg?: string; systolic?: string; diastolic?: string }
): { valid: true; reading: Omit<VitalReading, 'id' | 'source'> } | { valid: false; error: string } {
  if (!parseIsoDateUtcMs(payload.date)) {
    return { valid: false, error: 'Please choose a valid reading date (YYYY-MM-DD).' };
  }

  if (metric === 'weight') {
    const val = Number(payload.weightKg);
    if (!Number.isFinite(val) || val < 20 || val > 300) {
      return { valid: false, error: 'Enter a realistic weight between 20 kg and 300 kg.' };
    }
    return {
      valid: true,
      reading: {
        date: payload.date,
        weightKg: Number(val.toFixed(1)),
      },
    };
  }

  const sys = Number(payload.systolic);
  const dia = Number(payload.diastolic);
  if (!Number.isFinite(sys) || sys < 70 || sys > 260) {
    return { valid: false, error: 'Enter a valid systolic pressure between 70 and 260 mmHg.' };
  }
  if (!Number.isFinite(dia) || dia < 40 || dia > 160) {
    return { valid: false, error: 'Enter a valid diastolic pressure between 40 and 160 mmHg.' };
  }
  if (dia >= sys) {
    return { valid: false, error: 'Diastolic pressure must be lower than systolic pressure.' };
  }

  return {
    valid: true,
    reading: {
      date: payload.date,
      systolic: Math.round(sys),
      diastolic: Math.round(dia),
    },
  };
}

export function summarizeVitalTrend(points: SparklinePoint[], metric: VitalMetric): VitalTrendSummary {
  if (points.length === 0) {
    return {
      count: 0,
      latestDisplay: '—',
      latestDate: null,
      deltaDisplay: null,
      deltaDirection: 'flat',
      rangeDisplay: null,
      statusLabel: 'No readings in last 30 days',
      statusTone: 'slate',
    };
  }

  const first = points[0];
  const latest = points[points.length - 1];

  if (metric === 'weight') {
    const vals = points.map((p) => p.weightKg!).filter((v) => Number.isFinite(v));
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const latestVal = latest.weightKg!;
    const delta = points.length >= 2 ? Number((latestVal - first.weightKg!).toFixed(1)) : 0;

    return {
      count: points.length,
      latestDisplay: `${latestVal.toFixed(1)} kg`,
      latestDate: latest.date,
      deltaDisplay:
        points.length >= 2 ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)} kg (30d)` : '1 reading logged',
      deltaDirection: delta > 0.05 ? 'up' : delta < -0.05 ? 'down' : 'flat',
      rangeDisplay: `${min.toFixed(1)} – ${max.toFixed(1)} kg`,
      statusLabel: '30-Day Weight Log',
      statusTone: 'emerald',
    };
  }

  const sysVals = points.map((p) => p.systolic!).filter((v) => Number.isFinite(v));
  const diaVals = points.map((p) => p.diastolic!).filter((v) => Number.isFinite(v));
  const latestSys = latest.systolic!;
  const latestDia = latest.diastolic!;
  const sysDelta = points.length >= 2 ? latestSys - first.systolic! : 0;

  let statusLabel = 'Normal (<120/80)';
  let statusTone: VitalTrendSummary['statusTone'] = 'emerald';
  if (latestSys >= 140 || latestDia >= 90) {
    statusLabel = 'High Stage 2 (≥140/90)';
    statusTone = 'rose';
  } else if (latestSys >= 130 || latestDia >= 80) {
    statusLabel = 'Elevated / Stage 1';
    statusTone = 'amber';
  } else if (latestSys >= 120) {
    statusLabel = 'Elevated (120–129/<80)';
    statusTone = 'amber';
  }

  return {
    count: points.length,
    latestDisplay: `${latestSys}/${latestDia} mmHg`,
    latestDate: latest.date,
    deltaDisplay:
      points.length >= 2 ? `${sysDelta > 0 ? '+' : ''}${sysDelta} mmHg sys (30d)` : '1 reading logged',
    deltaDirection: sysDelta > 0 ? 'up' : sysDelta < 0 ? 'down' : 'flat',
    rangeDisplay: `Sys ${Math.min(...sysVals)}–${Math.max(...sysVals)} · Dia ${Math.min(...diaVals)}–${Math.max(...diaVals)}`,
    statusLabel,
    statusTone,
  };
}
