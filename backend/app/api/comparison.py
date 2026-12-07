from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.models import User, Report, ReportParameter
from app.schemas.schemas import ComparabilityCheckRequest, ComparabilityResult
from app.services.auth.service import get_current_user, verify_report_access
from app.services.comparison.service import CrossLabComparabilityGate
from app.services.knowledge.service import MedicalKnowledgeService

router = APIRouter(prefix="/comparison", tags=["Cross-Lab Comparability"])

@router.post("/evaluate", response_model=ComparabilityResult)
def evaluate_comparability(req: ComparabilityCheckRequest):
    """
    Evaluates whether two lab parameters from different dates or labs can be validly compared.
    """
    res = CrossLabComparabilityGate.evaluate(
        test_code_a=req.test_code_a,
        unit_a=req.unit_a,
        range_low_a=req.range_low_a,
        range_high_a=req.range_high_a,
        lab_name_a=req.lab_name_a,
        test_code_b=req.test_code_b,
        unit_b=req.unit_b,
        range_low_b=req.range_low_b,
        range_high_b=req.range_high_b,
        lab_name_b=req.lab_name_b
    )
    return res

@router.get("/historical-trends")
def get_historical_trends(
    canonical_code: str = Query(..., description="Canonical test code e.g. CBC_HEMOGLOBIN"),
    family_member_id: Optional[str] = Query(None, description="Optional family member filter"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns historical data points for a user's reports for a specific analyte.
    """
    query = db.query(Report).filter(Report.owner_id == current_user.id)
    if family_member_id == "self":
        query = query.filter(Report.family_member_id.is_(None))
    elif family_member_id:
        query = query.filter(Report.family_member_id == family_member_id)

    reports = query.order_by(Report.report_date.asc(), Report.created_at.asc()).all()

    points = []
    for r in reports:
        param = db.query(ReportParameter).filter(
            ReportParameter.report_id == r.id,
            ReportParameter.canonical_code == canonical_code
        ).first()

        if param and param.numeric_value is not None:
            points.append({
                "report_id": r.id,
                "report_date": r.report_date or r.created_at.strftime("%Y-%m-%d"),
                "lab_name": r.lab_name,
                "file_name": r.file_name,
                "file_hash": r.file_hash_sha256,
                "value": float(param.numeric_value),
                "raw_value": param.raw_value,
                "unit": param.unit,
                "range_low": float(param.range_low) if param.range_low is not None else None,
                "range_high": float(param.range_high) if param.range_high is not None else None,
                "reference_range_raw": param.reference_range_raw,
                "status": param.classification_status
            })

    # Compute overall trend summary across points
    trend_direction = "insufficient_data"
    delta = None
    percent_change = None
    if len(points) >= 2:
        prev_val = points[-2]["value"]
        curr_val = points[-1]["value"]
        delta = round(curr_val - prev_val, 3)
        if prev_val != 0:
            percent_change = round(((curr_val - prev_val) / abs(prev_val)) * 100.0, 2)
        if abs(delta) < 0.001:
            trend_direction = "stable"
        elif delta > 0:
            trend_direction = "increasing"
        else:
            trend_direction = "decreasing"

    kb_entry = MedicalKnowledgeService.get_by_code(canonical_code)

    return {
        "canonical_code": canonical_code,
        "display_name": kb_entry.get("display_name", canonical_code) if kb_entry else canonical_code,
        "category": kb_entry.get("category", "General") if kb_entry else "General",
        "data_points": points,
        "count": len(points),
        "trend_direction": trend_direction,
        "delta": delta,
        "latest_delta": delta,
        "latest_percent_change": percent_change
    }

@router.get("/all-trends")
def get_all_patient_trends(
    family_member_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns all analytes recorded across the patient's reports along with their historical data points and trend directions.
    """
    query = db.query(Report).filter(Report.owner_id == current_user.id)
    if family_member_id == "self":
        query = query.filter(Report.family_member_id.is_(None))
    elif family_member_id:
        query = query.filter(Report.family_member_id == family_member_id)

    reports = query.order_by(Report.report_date.asc(), Report.created_at.asc()).all()
    analytes_map = {}

    for r in reports:
        params = db.query(ReportParameter).filter(ReportParameter.report_id == r.id).all()
        for p in params:
            if p.numeric_value is None:
                continue
            key = p.canonical_code or p.test_name.upper().replace(" ", "_")
            if key not in analytes_map:
                kb = MedicalKnowledgeService.get_by_code(p.canonical_code) if p.canonical_code else None
                analytes_map[key] = {
                    "canonical_code": key,
                    "test_name": kb.get("display_name", p.test_name) if kb else p.test_name,
                    "category": p.section_panel or (kb.get("category", "General") if kb else "General"),
                    "unit": p.unit,
                    "points": []
                }
            analytes_map[key]["points"].append({
                "report_id": r.id,
                "report_date": r.report_date or r.created_at.strftime("%Y-%m-%d"),
                "lab_name": r.lab_name,
                "file_name": r.file_name,
                "value": float(p.numeric_value),
                "raw_value": p.raw_value,
                "unit": p.unit,
                "range_low": float(p.range_low) if p.range_low is not None else None,
                "range_high": float(p.range_high) if p.range_high is not None else None,
                "reference_range_raw": p.reference_range_raw,
                "status": p.classification_status
            })

    results = []
    for key, item in analytes_map.items():
        pts = item["points"]
        trend_dir = "single_reading"
        delta = None
        pct = None
        if len(pts) >= 2:
            prev_v = pts[-2]["value"]
            curr_v = pts[-1]["value"]
            delta = round(curr_v - prev_v, 3)
            if prev_v != 0:
                pct = round(((curr_v - prev_v) / abs(prev_v)) * 100.0, 2)
            if abs(delta) < 0.001:
                trend_dir = "stable"
            elif delta > 0:
                trend_dir = "increasing"
            else:
                trend_dir = "decreasing"
        results.append({
            **item,
            "count": len(pts),
            "trend_direction": trend_dir,
            "delta": delta,
            "latest_delta": delta,
            "latest_percent_change": pct
        })

    return {"trends": results, "total_analytes": len(results)}

@router.get("/compare-reports")
def compare_two_reports(
    report_id_old: Optional[str] = Query(None, description="Baseline/Previous Report ID"),
    report_id_new: Optional[str] = Query(None, description="Current/Recent Report ID"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Compares two reports side-by-side parameter by parameter, evaluating cross-lab comparability,
    calculating numeric delta & percentage change, and returning original report evidence.
    """
    if not report_id_old or not report_id_new:
        user_reports = (
            db.query(Report)
            .filter(Report.owner_id == current_user.id)
            .order_by(Report.report_date.asc(), Report.created_at.asc())
            .all()
        )
        if len(user_reports) < 2:
            return {
                "has_comparison": False,
                "message": "Upload at least two authentic reports to compare parameter changes side by side.",
                "comparisons": []
            }
        report_old = user_reports[-2]
        report_new = user_reports[-1]
    else:
        report_old = verify_report_access(report_id_old, current_user, db, require_write=False)
        report_new = verify_report_access(report_id_new, current_user, db, require_write=False)

    params_old = db.query(ReportParameter).filter(ReportParameter.report_id == report_old.id).all()
    params_new = db.query(ReportParameter).filter(ReportParameter.report_id == report_new.id).all()

    old_by_key = {}
    for p in params_old:
        k = p.canonical_code or p.test_name.strip().lower()
        old_by_key[k] = p

    comparisons = []
    matched_old_keys = set()

    for p_new in params_new:
        k = p_new.canonical_code or p_new.test_name.strip().lower()
        p_old = old_by_key.get(k)
        if p_old:
            matched_old_keys.add(k)
            gate = CrossLabComparabilityGate.evaluate(
                test_code_a=k,
                unit_a=p_old.unit,
                range_low_a=float(p_old.range_low) if p_old.range_low is not None else None,
                range_high_a=float(p_old.range_high) if p_old.range_high is not None else None,
                lab_name_a=report_old.lab_name,
                test_code_b=k,
                unit_b=p_new.unit,
                range_low_b=float(p_new.range_low) if p_new.range_low is not None else None,
                range_high_b=float(p_new.range_high) if p_new.range_high is not None else None,
                lab_name_b=report_new.lab_name
            )

            delta = None
            pct_change = None
            trend_dir = "uncomparable"

            if gate["is_comparable"] and p_old.numeric_value is not None and p_new.numeric_value is not None:
                val_old = float(p_old.numeric_value)
                val_new = float(p_new.numeric_value)
                # Apply unit conversion if units differ and conversion is supported
                u_a = (p_old.unit or "").strip().lower()
                u_b = (p_new.unit or "").strip().lower()
                if u_a != u_b and (u_a, u_b) in CrossLabComparabilityGate.SUPPORTED_UNIT_CONVERSIONS:
                    val_old = val_old * CrossLabComparabilityGate.SUPPORTED_UNIT_CONVERSIONS[(u_a, u_b)]

                delta = round(val_new - val_old, 3)
                if val_old != 0:
                    pct_change = round(((val_new - val_old) / abs(val_old)) * 100.0, 2)
                if abs(delta) < 0.001:
                    trend_dir = "stable"
                elif delta > 0:
                    trend_dir = "increasing"
                else:
                    trend_dir = "decreasing"

            comparisons.append({
                "key": k,
                "canonical_code": p_new.canonical_code or k,
                "test_name": p_new.test_name,
                "section_panel": p_new.section_panel or p_old.section_panel or "General Panel",
                "previous_value": float(p_old.numeric_value) if p_old.numeric_value is not None else p_old.raw_value,
                "previous_unit": p_old.unit,
                "previous_status": p_old.classification_status,
                "current_value": float(p_new.numeric_value) if p_new.numeric_value is not None else p_new.raw_value,
                "current_unit": p_new.unit,
                "range_low": float(p_new.range_low) if p_new.range_low is not None else None,
                "range_high": float(p_new.range_high) if p_new.range_high is not None else None,
                "current_status": p_new.classification_status,
                "comparability_status": gate["status"],
                "previous": {
                    "report_id": report_old.id,
                    "report_date": report_old.report_date,
                    "lab_name": report_old.lab_name,
                    "numeric_value": float(p_old.numeric_value) if p_old.numeric_value is not None else None,
                    "raw_value": p_old.raw_value,
                    "unit": p_old.unit,
                    "reference_range_raw": p_old.reference_range_raw,
                    "classification_status": p_old.classification_status
                },
                "current": {
                    "report_id": report_new.id,
                    "report_date": report_new.report_date,
                    "lab_name": report_new.lab_name,
                    "numeric_value": float(p_new.numeric_value) if p_new.numeric_value is not None else None,
                    "raw_value": p_new.raw_value,
                    "unit": p_new.unit,
                    "reference_range_raw": p_new.reference_range_raw,
                    "classification_status": p_new.classification_status
                },
                "delta": delta,
                "pct_change": pct_change,
                "percent_change": pct_change,
                "trend_direction": trend_dir,
                "comparability": gate
            })
        else:
            comparisons.append({
                "key": k,
                "canonical_code": p_new.canonical_code or k,
                "test_name": p_new.test_name,
                "section_panel": p_new.section_panel or "General Panel",
                "previous_value": "—",
                "previous_unit": "",
                "previous_status": "Not Tested Previously",
                "current_value": float(p_new.numeric_value) if p_new.numeric_value is not None else p_new.raw_value,
                "current_unit": p_new.unit,
                "range_low": float(p_new.range_low) if p_new.range_low is not None else None,
                "range_high": float(p_new.range_high) if p_new.range_high is not None else None,
                "current_status": p_new.classification_status,
                "comparability_status": "New Parameter",
                "previous": None,
                "current": {
                    "report_id": report_new.id,
                    "report_date": report_new.report_date,
                    "lab_name": report_new.lab_name,
                    "numeric_value": float(p_new.numeric_value) if p_new.numeric_value is not None else None,
                    "raw_value": p_new.raw_value,
                    "unit": p_new.unit,
                    "reference_range_raw": p_new.reference_range_raw,
                    "classification_status": p_new.classification_status
                },
                "delta": None,
                "pct_change": None,
                "percent_change": None,
                "trend_direction": "new_parameter",
                "comparability": {
                    "is_comparable": False,
                    "status": "New Parameter",
                    "reasons": ["Not present in the baseline report."],
                    "allow_trend_chart": False
                }
            })

    return {
        "has_comparison": True,
        "previous_report": {
            "id": report_old.id,
            "file_name": report_old.file_name,
            "file_hash": report_old.file_hash_sha256,
            "lab_name": report_old.lab_name,
            "report_date": report_old.report_date or report_old.created_at.strftime("%Y-%m-%d"),
            "extracted_text_preview": report_old.extracted_text_preview
        },
        "current_report": {
            "id": report_new.id,
            "file_name": report_new.file_name,
            "file_hash": report_new.file_hash_sha256,
            "lab_name": report_new.lab_name,
            "report_date": report_new.report_date or report_new.created_at.strftime("%Y-%m-%d"),
            "extracted_text_preview": report_new.extracted_text_preview
        },
        "comparisons": comparisons,
        "summary": {
            "total_compared": len(comparisons),
            "increasing_count": sum(1 for c in comparisons if c["trend_direction"] == "increasing"),
            "decreasing_count": sum(1 for c in comparisons if c["trend_direction"] == "decreasing"),
            "stable_count": sum(1 for c in comparisons if c["trend_direction"] == "stable"),
            "new_parameters_count": sum(1 for c in comparisons if c["trend_direction"] == "new_parameter")
        }
    }

