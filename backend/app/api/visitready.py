from typing import Optional, List
from fastapi import APIRouter, Depends, Query, Body
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.models import User, Report, ReportParameter, PatientHealthProfile
from app.schemas.schemas import VisitReadyResponse
from app.services.auth.service import get_current_user, verify_report_access
from app.services.visitready.service import VisitReadyService

router = APIRouter(prefix="/reports/{report_id}/visit-ready", tags=["VisitReady"])

def _find_previous_report(report: Report, db: Session):
    prev_reports = (
        db.query(Report)
        .filter(
            Report.owner_id == report.owner_id,
            Report.id != report.id,
            Report.family_member_id == report.family_member_id
        )
        .order_by(Report.report_date.desc(), Report.created_at.desc())
        .all()
    )
    if not prev_reports:
        return None, None
    prev_r = prev_reports[0]
    prev_p = db.query(ReportParameter).filter(ReportParameter.report_id == prev_r.id).all()
    return prev_r, prev_p

@router.get("", response_model=VisitReadyResponse)
def get_visit_ready_summary(
    report_id: str,
    lang: str = Query("en", description="Language: 'en', 'hi', or 'hinglish'"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=False)
    params = db.query(ReportParameter).filter(ReportParameter.report_id == report.id).all()
    prev_r, prev_p = _find_previous_report(report, db)

    # Pull saved profile medications/symptoms if available
    profile = db.query(PatientHealthProfile).filter(PatientHealthProfile.user_id == report.owner_id).first()
    default_ctx = None
    if profile:
        meds = [m.get("name", "") for m in (profile.medications or []) if isinstance(m, dict) and m.get("name")]
        conds = [c for c in (profile.chronic_conditions or []) if isinstance(c, str)]
        if meds or conds:
            default_ctx = {
                "age_group": f"{profile.age} yrs" if profile.age else None,
                "medications": meds,
                "symptoms": conds
            }

    vr = VisitReadyService.generate(
        report,
        params,
        patient_context=default_ctx,
        language=lang,
        previous_report=prev_r,
        previous_parameters=prev_p
    )
    return vr

@router.post("/with-context", response_model=VisitReadyResponse)
def get_visit_ready_with_patient_context(
    report_id: str,
    lang: str = Query("en"),
    context: dict = Body(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=False)
    params = db.query(ReportParameter).filter(ReportParameter.report_id == report.id).all()
    prev_r, prev_p = _find_previous_report(report, db)

    vr = VisitReadyService.generate(
        report,
        params,
        patient_context=context,
        language=lang,
        previous_report=prev_r,
        previous_parameters=prev_p
    )
    return vr

