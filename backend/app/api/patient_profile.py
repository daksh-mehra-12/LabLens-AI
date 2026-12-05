import csv
from datetime import datetime
import io
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.models import (
    User, Report, ReportParameter,
    PatientHealthProfile, FamilyMember, HealthReminder, HealthGoal, HealthAlertRule
)
from app.schemas.schemas import (
    PatientHealthProfileUpdate, PatientHealthProfileOut,
    FamilyMemberCreate, FamilyMemberOut,
    HealthReminderCreate, HealthReminderUpdate, HealthReminderOut,
    HealthGoalCreate, HealthGoalUpdate, HealthGoalOut,
    HealthAlertRuleCreate, HealthAlertRuleUpdate, HealthAlertRuleOut
)
from app.services.auth.service import get_current_user
from app.core.security import sanitize_csv_cell
from app.services.exports.service import PdfExportService

router = APIRouter(prefix="/patient", tags=["Patient Health History & Portfolio"])


def _get_or_create_profile(user: User, db: Session) -> PatientHealthProfile:
    prof = db.query(PatientHealthProfile).filter(PatientHealthProfile.user_id == user.id).first()
    if not prof:
        prof = PatientHealthProfile(
            user_id=user.id,
            age=34,
            gender="Male",
            blood_group="O+",
            allergies=[],
            chronic_conditions=[],
            medications=[],
            previous_doctor_visits=[],
            consent_analytics=True,
            consent_doctor_sharing=True,
            retention_days=365
        )
        db.add(prof)
        db.commit()
        db.refresh(prof)
    return prof


@router.get("/profile", response_model=PatientHealthProfileOut)
def get_patient_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    return _get_or_create_profile(current_user, db)


@router.put("/profile", response_model=PatientHealthProfileOut)
def update_patient_profile(
    update_data: PatientHealthProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    prof = _get_or_create_profile(current_user, db)
    payload = update_data.model_dump(exclude_unset=True)
    for k, v in payload.items():
        setattr(prof, k, v)
    db.commit()
    db.refresh(prof)
    return prof


@router.get("/dashboard-summary")
def get_dashboard_summary(
    family_member_id: Optional[str] = Query(None, description="Filter by family member ID or 'self'"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Calculates real statistics directly from verified database records:
    - Total uploaded reports
    - Total extracted parameters
    - In-range parameters
    - Below-range parameters
    - Above-range parameters
    - Parameters pending verification
    - Historical changes across reports
    - Recent reports
    - Understandable health summary of available records
    """
    query = db.query(Report).filter(Report.owner_id == current_user.id)
    if family_member_id == "self":
        query = query.filter(Report.family_member_id.is_(None))
    elif family_member_id:
        query = query.filter(Report.family_member_id == family_member_id)

    reports = query.order_by(Report.report_date.desc(), Report.created_at.desc()).all()

    total_reports = len(reports)
    total_parameters = 0
    in_range_count = 0
    below_range_count = 0
    above_range_count = 0
    pending_verification_count = 0

    report_ids = [r.id for r in reports]
    all_params: List[ReportParameter] = []
    if report_ids:
        all_params = db.query(ReportParameter).filter(ReportParameter.report_id.in_(report_ids)).all()

    for p in all_params:
        total_parameters += 1
        if p.classification_status == "In Range":
            in_range_count += 1
        elif p.classification_status == "Below Range":
            below_range_count += 1
        elif p.classification_status == "Above Range":
            above_range_count += 1
        if p.verification_status == "needs_review" or p.classification_status == "Needs Verification":
            pending_verification_count += 1

    # Calculate historical changes between the 2 most recent reports (if >= 2 exist)
    historical_changes = []
    if len(reports) >= 2:
        newest = reports[0]
        previous = reports[1]
        newest_params = [p for p in all_params if p.report_id == newest.id]
        prev_params = [p for p in all_params if p.report_id == previous.id]
        prev_map = {(p.canonical_code or p.test_name.lower()): p for p in prev_params}

        for p_new in newest_params:
            k = p_new.canonical_code or p_new.test_name.lower()
            p_old = prev_map.get(k)
            if p_old and p_old.numeric_value is not None and p_new.numeric_value is not None:
                v_old = float(p_old.numeric_value)
                v_new = float(p_new.numeric_value)
                delta = round(v_new - v_old, 2)
                pct = round(((v_new - v_old) / abs(v_old)) * 100.0, 1) if v_old != 0 else 0.0
                direction = "stable" if abs(delta) < 0.001 else ("increasing" if delta > 0 else "decreasing")
                historical_changes.append({
                    "test_name": p_new.test_name,
                    "canonical_code": p_new.canonical_code,
                    "unit": p_new.unit,
                    "previous_value": v_old,
                    "previous_date": previous.report_date or previous.created_at.strftime("%Y-%m-%d"),
                    "current_value": v_new,
                    "current_date": newest.report_date or newest.created_at.strftime("%Y-%m-%d"),
                    "delta": delta,
                    "percent_change": pct,
                    "direction": direction,
                    "current_status": p_new.classification_status
                })

    # Generate factual, non-diagnostic summary of available records
    if total_reports == 0:
        summary_text = (
            "No laboratory reports have been uploaded for this profile yet. "
            "Upload a PDF, JPG, or PNG lab report to extract parameters, verify printed reference ranges, and track longitudinal trends."
        )
    else:
        latest_r = reports[0]
        latest_params = [p for p in all_params if p.report_id == latest_r.id]
        latest_flagged = [p.test_name for p in latest_params if p.classification_status in ("Below Range", "Above Range")]
        flagged_clause = (
            f"In your most recent report ({latest_r.file_name}, {latest_r.report_date or 'Recent'}), "
            f"flagged parameters outside printed reference intervals include: {', '.join(latest_flagged[:5])}."
            if latest_flagged else
            f"In your most recent report ({latest_r.file_name}, {latest_r.report_date or 'Recent'}), all verified parameters were within printed reference intervals."
        )
        summary_text = (
            f"Across {total_reports} verified laboratory report(s), LabLens has indexed {total_parameters} test parameters: "
            f"{in_range_count} In Range, {above_range_count} Above Range, {below_range_count} Below Range, and "
            f"{pending_verification_count} Pending Verification. {flagged_clause}"
        )

    recent_reports_data = [
        {
            "id": r.id,
            "file_name": r.file_name,
            "lab_name": r.lab_name,
            "report_date": r.report_date or r.created_at.strftime("%Y-%m-%d"),
            "panel_category": r.panel_category or "General Lab Panel",
            "status": r.status,
            "parameter_count": sum(1 for p in all_params if p.report_id == r.id),
            "out_of_range_count": sum(
                1 for p in all_params
                if p.report_id == r.id and p.classification_status in ("Below Range", "Above Range")
            )
        }
        for r in reports[:5]
    ]

    return {
        "total_reports": total_reports,
        "total_parameters": total_parameters,
        "in_range_count": in_range_count,
        "below_range_count": below_range_count,
        "above_range_count": above_range_count,
        "out_of_range_total": below_range_count + above_range_count,
        "pending_verification_count": pending_verification_count,
        "historical_changes": historical_changes,
        "recent_reports": recent_reports_data,
        "health_summary_text": summary_text
    }


# --- Family Health Profiles ---

@router.get("/family", response_model=List[FamilyMemberOut])
def list_family_members(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    return (
        db.query(FamilyMember)
        .filter(FamilyMember.owner_id == current_user.id)
        .order_by(FamilyMember.created_at.asc())
        .all()
    )


@router.post("/family", response_model=FamilyMemberOut)
def create_family_member(
    data: FamilyMemberCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    member = FamilyMember(
        owner_id=current_user.id,
        full_name=data.full_name,
        relationship_type=data.relationship_type,
        age=data.age,
        gender=data.gender,
        blood_group=data.blood_group,
        allergies=data.allergies,
        chronic_conditions=data.chronic_conditions,
        separate_permissions=data.separate_permissions
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return member


@router.delete("/family/{member_id}")
def delete_family_member(
    member_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    member = db.query(FamilyMember).filter(
        FamilyMember.id == member_id,
        FamilyMember.owner_id == current_user.id
    ).first()
    if not member:
        raise HTTPException(status_code=404, detail="Family member profile not found.")
    db.delete(member)
    db.commit()
    return {"status": "deleted", "id": member_id}


# --- Smart Appointment & Follow-Up Reminders ---

@router.get("/reminders", response_model=List[HealthReminderOut])
def list_reminders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    return (
        db.query(HealthReminder)
        .filter(HealthReminder.user_id == current_user.id)
        .order_by(HealthReminder.due_date.asc())
        .all()
    )


@router.post("/reminders", response_model=HealthReminderOut)
def create_reminder(
    data: HealthReminderCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    rem = HealthReminder(
        user_id=current_user.id,
        family_member_id=data.family_member_id,
        title=data.title,
        reminder_type=data.reminder_type,
        due_date=data.due_date,
        notes=data.notes,
        is_completed=False
    )
    db.add(rem)
    db.commit()
    db.refresh(rem)
    return rem


@router.patch("/reminders/{reminder_id}", response_model=HealthReminderOut)
def update_reminder(
    reminder_id: str,
    data: HealthReminderUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    rem = db.query(HealthReminder).filter(
        HealthReminder.id == reminder_id,
        HealthReminder.user_id == current_user.id
    ).first()
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    payload = data.model_dump(exclude_unset=True)
    for k, v in payload.items():
        setattr(rem, k, v)
    db.commit()
    db.refresh(rem)
    return rem


@router.delete("/reminders/{reminder_id}")
def delete_reminder(
    reminder_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    rem = db.query(HealthReminder).filter(
        HealthReminder.id == reminder_id,
        HealthReminder.user_id == current_user.id
    ).first()
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    db.delete(rem)
    db.commit()
    return {"status": "deleted", "id": reminder_id}


# --- Personal Biomarker Health Goals ---

@router.get("/goals", response_model=List[HealthGoalOut])
def list_health_goals(
    family_member_id: Optional[str] = Query(None, description="Filter goals by family member ID or 'self'"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = db.query(HealthGoal).filter(HealthGoal.user_id == current_user.id)
    if family_member_id == "self":
        query = query.filter(HealthGoal.family_member_id.is_(None))
    elif family_member_id:
        query = query.filter(HealthGoal.family_member_id == family_member_id)
    return query.order_by(HealthGoal.created_at.desc()).all()


@router.post("/goals", response_model=HealthGoalOut)
def create_health_goal(
    data: HealthGoalCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resolved_family_id = None
    if data.family_member_id and data.family_member_id != "self":
        member = db.query(FamilyMember).filter(
            FamilyMember.id == data.family_member_id,
            FamilyMember.owner_id == current_user.id
        ).first()
        if not member:
            raise HTTPException(status_code=404, detail="Family member profile not found.")
        resolved_family_id = member.id

    goal = HealthGoal(
        user_id=current_user.id,
        family_member_id=resolved_family_id,
        canonical_code=data.canonical_code,
        test_name=data.test_name.strip(),
        unit=data.unit.strip() if data.unit else None,
        target_low=data.target_low,
        target_high=data.target_high,
        target_date=data.target_date,
        notes=data.notes.strip() if data.notes else None,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@router.patch("/goals/{goal_id}", response_model=HealthGoalOut)
def update_health_goal(
    goal_id: str,
    data: HealthGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    goal = db.query(HealthGoal).filter(
        HealthGoal.id == goal_id,
        HealthGoal.user_id == current_user.id
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Health goal not found.")

    payload = data.model_dump(exclude_unset=True)
    if "family_member_id" in payload:
        fm_id = payload["family_member_id"]
        if not fm_id or fm_id == "self":
            payload["family_member_id"] = None
        else:
            member = db.query(FamilyMember).filter(
                FamilyMember.id == fm_id,
                FamilyMember.owner_id == current_user.id
            ).first()
            if not member:
                raise HTTPException(status_code=404, detail="Family member profile not found.")

    effective_low = payload.get("target_low", float(goal.target_low) if goal.target_low is not None else None)
    effective_high = payload.get("target_high", float(goal.target_high) if goal.target_high is not None else None)
    if effective_low is None and effective_high is None:
        raise HTTPException(status_code=400, detail="Provide at least a target minimum or target maximum value.")
    if effective_low is not None and effective_high is not None and effective_low > effective_high:
        raise HTTPException(status_code=400, detail="Target minimum cannot be greater than target maximum.")

    for k, v in payload.items():
        if isinstance(v, str):
            v = v.strip()
        setattr(goal, k, v)
    db.commit()
    db.refresh(goal)
    return goal


@router.delete("/goals/{goal_id}")
def delete_health_goal(
    goal_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    goal = db.query(HealthGoal).filter(
        HealthGoal.id == goal_id,
        HealthGoal.user_id == current_user.id
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Health goal not found.")
    db.delete(goal)
    db.commit()
    return {"status": "deleted", "id": goal_id}


# --- Custom Multi-Report Biomarker Alert Thresholds ---

@router.get("/alert-rules", response_model=List[HealthAlertRuleOut])
def list_alert_rules(
    family_member_id: Optional[str] = Query(None, description="Filter alert rules by family member ID or 'self'"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(HealthAlertRule).filter(HealthAlertRule.user_id == current_user.id)
    if family_member_id == "self":
        query = query.filter(HealthAlertRule.family_member_id.is_(None))
    elif family_member_id:
        query = query.filter(HealthAlertRule.family_member_id == family_member_id)
    return query.order_by(HealthAlertRule.created_at.desc()).all()


@router.post("/alert-rules", response_model=HealthAlertRuleOut)
def create_alert_rule(
    data: HealthAlertRuleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolved_family_id = None
    if data.family_member_id and data.family_member_id != "self":
        member = db.query(FamilyMember).filter(
            FamilyMember.id == data.family_member_id,
            FamilyMember.owner_id == current_user.id,
        ).first()
        if not member:
            raise HTTPException(status_code=404, detail="Family member profile not found.")
        resolved_family_id = member.id

    rule = HealthAlertRule(
        user_id=current_user.id,
        family_member_id=resolved_family_id,
        canonical_code=data.canonical_code.strip() if data.canonical_code else None,
        test_name=data.test_name.strip(),
        unit=data.unit.strip() if data.unit else None,
        min_threshold=data.min_threshold,
        max_threshold=data.max_threshold,
        min_consecutive_reports=data.min_consecutive_reports,
        is_active=data.is_active,
        notes=data.notes.strip() if data.notes else None,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return rule


@router.patch("/alert-rules/{rule_id}", response_model=HealthAlertRuleOut)
def update_alert_rule(
    rule_id: str,
    data: HealthAlertRuleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.query(HealthAlertRule).filter(
        HealthAlertRule.id == rule_id,
        HealthAlertRule.user_id == current_user.id,
    ).first()
    if not rule:
        raise HTTPException(status_code=404, detail="Alert threshold rule not found.")

    payload = data.model_dump(exclude_unset=True)
    if "family_member_id" in payload:
        fm_id = payload["family_member_id"]
        if not fm_id or fm_id == "self":
            payload["family_member_id"] = None
        else:
            member = db.query(FamilyMember).filter(
                FamilyMember.id == fm_id,
                FamilyMember.owner_id == current_user.id,
            ).first()
            if not member:
                raise HTTPException(status_code=404, detail="Family member profile not found.")

    effective_min = payload.get("min_threshold", float(rule.min_threshold) if rule.min_threshold is not None else None)
    effective_max = payload.get("max_threshold", float(rule.max_threshold) if rule.max_threshold is not None else None)
    if effective_min is None and effective_max is None:
        raise HTTPException(status_code=400, detail="Provide at least a minimum or maximum alert threshold.")
    if effective_min is not None and effective_max is not None and effective_min > effective_max:
        raise HTTPException(status_code=400, detail="Minimum threshold cannot be greater than maximum threshold.")

    for k, v in payload.items():
        if isinstance(v, str):
            v = v.strip()
        setattr(rule, k, v)
    db.commit()
    db.refresh(rule)
    return rule


@router.delete("/alert-rules/{rule_id}")
def delete_alert_rule(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.query(HealthAlertRule).filter(
        HealthAlertRule.id == rule_id,
        HealthAlertRule.user_id == current_user.id,
    ).first()
    if not rule:
        raise HTTPException(status_code=404, detail="Alert threshold rule not found.")
    db.delete(rule)
    db.commit()
    return {"status": "deleted", "id": rule_id}


# --- Downloadable Health Portfolio (PDF & CSV) ---

@router.get("/export-portfolio-pdf")
def export_health_portfolio_pdf(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    prof = _get_or_create_profile(current_user, db)
    reports = (
        db.query(Report)
        .filter(Report.owner_id == current_user.id)
        .order_by(Report.report_date.desc(), Report.created_at.desc())
        .all()
    )
    reports_with_params = []
    for r in reports:
        params = db.query(ReportParameter).filter(ReportParameter.report_id == r.id).all()
        reports_with_params.append((r, params))

    family = db.query(FamilyMember).filter(FamilyMember.owner_id == current_user.id).all()
    pdf_bytes = PdfExportService.generate_health_portfolio_pdf(
        user=current_user,
        profile=prof,
        reports_with_params=reports_with_params,
        family_members=family
    )
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="LabLens_Health_Portfolio.pdf"'}
    )


def _validate_iso_date(date_str: Optional[str], field_label: str) -> Optional[str]:
    if not date_str or not date_str.strip():
        return None
    cleaned = date_str.strip()
    try:
        parsed = datetime.strptime(cleaned, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {field_label}. Expected YYYY-MM-DD date format.",
        )
    return parsed.strftime("%Y-%m-%d")


def _effective_report_date(report: Report) -> str:
    raw = (report.report_date or "").strip()
    if len(raw) >= 10:
        candidate = raw[:10]
        try:
            datetime.strptime(candidate, "%Y-%m-%d")
            return candidate
        except ValueError:
            pass
    if report.created_at:
        return report.created_at.strftime("%Y-%m-%d")
    return ""


@router.get("/export-summary-pdf")
def export_consolidated_summary_pdf(
    start_date: Optional[str] = Query(None, description="Inclusive start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="Inclusive end date (YYYY-MM-DD)"),
    family_member_id: Optional[str] = Query(None, description="Filter by family member ID or 'self'"),
    flagged_only: bool = Query(False, description="Only include parameters outside printed reference ranges"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    validated_start = _validate_iso_date(start_date, "start_date")
    validated_end = _validate_iso_date(end_date, "end_date")
    if validated_start and validated_end and validated_start > validated_end:
        raise HTTPException(
            status_code=400,
            detail="Start date cannot be later than end date.",
        )

    prof = _get_or_create_profile(current_user, db)
    query = db.query(Report).filter(Report.owner_id == current_user.id)

    if family_member_id == "self":
        query = query.filter(Report.family_member_id.is_(None))
    elif family_member_id:
        member = (
            db.query(FamilyMember)
            .filter(
                FamilyMember.id == family_member_id,
                FamilyMember.owner_id == current_user.id,
            )
            .first()
        )
        if not member:
            raise HTTPException(status_code=404, detail="Family member profile not found.")
        query = query.filter(Report.family_member_id == family_member_id)

    candidate_reports = query.order_by(Report.report_date.desc(), Report.created_at.desc()).all()

    filtered_reports: List[Report] = []
    for rep in candidate_reports:
        eff_date = _effective_report_date(rep)
        if validated_start and eff_date and eff_date < validated_start:
            continue
        if validated_end and eff_date and eff_date > validated_end:
            continue
        filtered_reports.append(rep)

    reports_with_params = []
    for rep in filtered_reports:
        params = db.query(ReportParameter).filter(ReportParameter.report_id == rep.id).all()
        reports_with_params.append((rep, params))

    pdf_bytes = PdfExportService.generate_timeframe_consolidated_pdf(
        user=current_user,
        profile=prof,
        reports_with_params=reports_with_params,
        start_date=validated_start,
        end_date=validated_end,
        flagged_only=flagged_only,
    )

    if validated_start and validated_end:
        range_slug = f"{validated_start}_to_{validated_end}"
    elif validated_start:
        range_slug = f"from_{validated_start}"
    elif validated_end:
        range_slug = f"until_{validated_end}"
    else:
        range_slug = "all_time"

    filename = f"LabLens_Consolidated_Summary_{range_slug}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export-csv")
def export_all_parameters_csv(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reports = (
        db.query(Report)
        .filter(Report.owner_id == current_user.id)
        .order_by(Report.report_date.desc(), Report.created_at.desc())
        .all()
    )
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Report ID", "File Name", "Laboratory", "Report Date", "Panel Category",
        "Test Name", "Canonical Code", "Section Panel", "Numeric Value", "Raw Value",
        "Unit", "Printed Reference Range", "Deterministic Status", "Verification Status"
    ])
    for r in reports:
        params = db.query(ReportParameter).filter(ReportParameter.report_id == r.id).all()
        for p in params:
            writer.writerow([
                r.id,
                sanitize_csv_cell(r.file_name),
                sanitize_csv_cell(r.lab_name or ""),
                sanitize_csv_cell(r.report_date or ""),
                sanitize_csv_cell(r.panel_category or ""),
                sanitize_csv_cell(p.test_name),
                sanitize_csv_cell(p.canonical_code or ""),
                sanitize_csv_cell(p.section_panel or ""),
                p.numeric_value if p.numeric_value is not None else "",
                sanitize_csv_cell(p.raw_value or ""),
                sanitize_csv_cell(p.unit or ""),
                sanitize_csv_cell(p.reference_range_raw or ""),
                sanitize_csv_cell(p.classification_status),
                sanitize_csv_cell(p.verification_status)
            ])
    csv_bytes = output.getvalue().encode("utf-8")
    return StreamingResponse(
        io.BytesIO(csv_bytes),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="LabLens_Complete_Health_Records.csv"'}
    )
