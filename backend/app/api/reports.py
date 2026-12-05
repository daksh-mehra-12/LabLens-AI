import os
import io
import csv
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query, Response, status
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import sanitize_csv_cell
from app.models.models import (
    User, Report, ReportParameter, QualityRadarEvaluation,
    AuditLog, UserRole, PrivacyMode, ReportStatus, FamilyMember
)
from app.schemas.schemas import ReportDetailOut
from app.services.auth.service import get_current_user, verify_report_access
from app.services.extraction.service import DocumentExtractionService
from app.services.quality_radar.service import ReportQualityRadarService

router = APIRouter(prefix="/reports", tags=["Reports"])

@router.get("/sample-pdf")
def download_sample_clinical_pdf(
    sample_type: Optional[str] = Query(None, description="comprehensive | baseline | imperfect"),
    variant: Optional[str] = Query(None, description="Alias for sample_type")
):
    """
    Generates a real, multi-panel clinical laboratory PDF report for testing extraction & verification.
    """
    resolved_type = sample_type or variant or "comprehensive"
    filename, pdf_bytes = DocumentExtractionService.generate_sample_clinical_pdf(resolved_type)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.post("/upload", response_model=ReportDetailOut, status_code=status.HTTP_201_CREATED)
async def upload_report(
    file: Optional[UploadFile] = File(None),
    privacy_mode: str = Form("private_history"),
    lab_name: Optional[str] = Form(None),
    report_date: Optional[str] = Form(None),
    family_member_id: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from fastapi.responses import JSONResponse

    if current_user.role != UserRole.PATIENT:
        # Use 400 instead of 403 so reverse proxies with custom 403 HTML error pages do not overwrite the JSON response
        msg = "Only patients can upload their own medical reports."
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": "error",
                "message": msg,
                "success": False,
                "error": msg,
                "detail": msg,
            }
        )

    if file is None or not file.filename:
        msg = "No report file was provided in the upload request."
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": "error",
                "message": msg,
                "success": False,
                "error": msg,
                "detail": msg,
            }
        )

    file_path: Optional[str] = None
    try:
        # Validate family_member_id ownership if provided; gracefully fall back to primary profile if stale ID
        valid_family_id = None
        if family_member_id and family_member_id.strip() and family_member_id.strip() != "self":
            fam = db.query(FamilyMember).filter(
                FamilyMember.id == family_member_id.strip(),
                FamilyMember.owner_id == current_user.id
            ).first()
            if fam:
                valid_family_id = fam.id

        # 1. Read file content and validate binary format
        content = await file.read()
        safe_filename = os.path.basename(file.filename or "report.pdf")
        is_valid, reason = DocumentExtractionService.validate_file(safe_filename, content)
        if not is_valid:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": "error",
                    "message": reason,
                    "success": False,
                    "error": reason,
                    "detail": reason
                }
            )

        os.makedirs(settings.STORAGE_DIR, exist_ok=True)
        file_hash = DocumentExtractionService.compute_sha256(content)
        unique_filename = f"{uuid.uuid4().hex}_{safe_filename}"
        file_path = os.path.join(settings.STORAGE_DIR, unique_filename)

        with open(file_path, "wb") as f:
            f.write(content)

        # 2. Run strict authenticity validation and extraction
        is_authentic, auth_msg, extracted_items, extracted_meta = DocumentExtractionService.extract_document(
            file_path, safe_filename
        )
        if not is_authentic or not extracted_items:
            if file_path and os.path.exists(file_path):
                try:
                    os.remove(file_path)
                except OSError:
                    pass
            rejection_detail = auth_msg or "Fake or invalid laboratory document detected. Please upload an authentic medical lab report."
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": "error",
                    "message": rejection_detail,
                    "success": False,
                    "error": rejection_detail,
                    "detail": rejection_detail
                }
            )

        resolved_date = (report_date and report_date.strip()) or extracted_meta.get("report_date")
        resolved_lab = (lab_name and lab_name.strip()) or extracted_meta.get("lab_name")

        ext = os.path.splitext(safe_filename)[1].lower()
        verified_mime = {
            ".pdf": "application/pdf",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
        }.get(ext, "application/pdf")

        # 3. Create Report record
        new_report = Report(
            owner_id=current_user.id,
            family_member_id=valid_family_id,
            file_name=safe_filename,
            storage_path=file_path,
            file_hash_sha256=file_hash,
            file_size_bytes=len(content),
            mime_type=verified_mime,
            privacy_mode=privacy_mode if privacy_mode in [PrivacyMode.PRIVATE_HISTORY, PrivacyMode.TEMPORARY_SESSION] else PrivacyMode.PRIVATE_HISTORY,
            status=ReportStatus.EXTRACTED,
            report_date=resolved_date,
            lab_name=resolved_lab,
            panel_category=extracted_meta.get("panel_category"),
            extracted_text_preview=extracted_meta.get("extracted_text_preview")
        )
        db.add(new_report)
        db.flush()

        # 4. Save extracted parameters
        db_parameters = []
        for item in extracted_items:
            param = ReportParameter(
                report_id=new_report.id,
                test_name=item["test_name"],
                canonical_code=item.get("canonical_code"),
                section_panel=item.get("section_panel"),
                raw_text=item["raw_text"],
                raw_value=item.get("raw_value"),
                numeric_value=item.get("numeric_value"),
                unit=item.get("unit"),
                reference_range_raw=item.get("reference_range_raw"),
                range_low=item.get("range_low"),
                range_high=item.get("range_high"),
                ocr_confidence=item.get("ocr_confidence", 1.0),
                is_duplicate=item.get("is_duplicate", False),
                page_number=item.get("page_number", 1),
                bounding_box=item.get("bounding_box"),
                verification_status=item.get("verification_status", "auto_extracted"),
                classification_status=item.get("classification_status", "Needs Verification"),
                classification_reason=item.get("classification_reason"),
                rule_engine_version=item.get("rule_engine_version", "1.0.0")
            )
            db.add(param)
            db_parameters.append(param)

        db.flush()

        # 5. Run Report Quality Radar
        radar_data = ReportQualityRadarService.evaluate(new_report, db_parameters)
        radar_rec = QualityRadarEvaluation(
            report_id=new_report.id,
            status=radar_data["status"],
            readability_score=radar_data["readability_score"],
            findings=radar_data["findings"]
        )
        db.add(radar_rec)

        # 6. Audit Log
        audit = AuditLog(
            user_id=current_user.id,
            report_id=new_report.id,
            action="upload",
            details={
                "file_name": safe_filename,
                "param_count": len(db_parameters),
                "family_member_id": valid_family_id
            }
        )
        db.add(audit)
        db.commit()
        db.refresh(new_report)

        return new_report
    except HTTPException as http_exc:
        db.rollback()
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        detail_msg = str(http_exc.detail) if http_exc.detail else "Report upload validation failed."
        return JSONResponse(
            status_code=http_exc.status_code if http_exc.status_code != 403 else status.HTTP_400_BAD_REQUEST,
            content={
                "status": "error",
                "message": detail_msg,
                "success": False,
                "error": detail_msg,
                "detail": detail_msg
            }
        )
    except Exception as exc:
        db.rollback()
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        err_msg = (
            f"Failed to process uploaded document: {str(exc)}"
            if settings.DEBUG
            else "Failed to process uploaded document. Please ensure the file is a valid PDF, JPG, or PNG lab report."
        )
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": "error",
                "message": err_msg,
                "success": False,
                "error": err_msg,
                "detail": err_msg
            }
        )

@router.get("", response_model=List[ReportDetailOut])
def list_reports(
    family_member_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role == UserRole.PATIENT:
        q = db.query(Report).filter(Report.owner_id == current_user.id)
        if family_member_id == "self":
            q = q.filter(Report.family_member_id.is_(None))
        elif family_member_id:
            q = q.filter(Report.family_member_id == family_member_id)
        reports = q.order_by(Report.report_date.desc(), Report.created_at.desc()).all()
    elif current_user.role == UserRole.DOCTOR:
        reports = db.query(Report).join(Report.shares).filter(
            Report.shares.any(doctor_id=current_user.id, is_active=True)
        ).order_by(Report.created_at.desc()).all()
    else:
        reports = []

    return reports

@router.get("/{report_id}", response_model=ReportDetailOut)
def get_report_detail(
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=False)
    return report

@router.get("/{report_id}/file")
def get_report_file(
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=False)
    if not report.storage_path or not os.path.exists(report.storage_path):
        raise HTTPException(status_code=404, detail="Original report file not found on server.")

    real_storage_dir = os.path.realpath(settings.STORAGE_DIR)
    real_file_path = os.path.realpath(report.storage_path)
    if not real_file_path.startswith(real_storage_dir + os.sep):
        raise HTTPException(status_code=403, detail="Invalid report storage path.")

    with open(real_file_path, "rb") as f:
        data = f.read()

    allowed_mimes = {"application/pdf", "image/jpeg", "image/png"}
    media_type = report.mime_type if report.mime_type in allowed_mimes else "application/pdf"
    safe_name = os.path.basename(report.file_name or "report.pdf").replace('"', "")
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f'inline; filename="{safe_name}"',
            "Cache-Control": "private, max-age=300",
            "X-Content-Type-Options": "nosniff",
        },
    )

@router.get("/{report_id}/export-csv")
def export_report_csv(
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=False)
    params = db.query(ReportParameter).filter(ReportParameter.report_id == report.id).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Report File", "Report Date", "Laboratory", "Panel Category",
        "Test Name", "Canonical Code", "Value", "Unit",
        "Reference Range", "Classification Status", "Verification Status", "OCR Confidence"
    ])
    for p in params:
        writer.writerow([
            sanitize_csv_cell(report.file_name),
            sanitize_csv_cell(report.report_date or "Unspecified"),
            sanitize_csv_cell(report.lab_name or "Unspecified"),
            sanitize_csv_cell(p.section_panel or report.panel_category or "Clinical Pathology"),
            sanitize_csv_cell(p.test_name),
            sanitize_csv_cell(p.canonical_code or ""),
            sanitize_csv_cell(p.numeric_value if p.numeric_value is not None else (p.raw_value or "")),
            sanitize_csv_cell(p.unit or ""),
            sanitize_csv_cell(p.reference_range_raw or ""),
            sanitize_csv_cell(p.classification_status),
            sanitize_csv_cell(p.verification_status),
            float(p.ocr_confidence or 1.0)
        ])

    filename = f"LabLens_Report_{report.id[:8]}.csv"
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_report(
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    report = verify_report_access(report_id, current_user, db, require_write=True)

    if os.path.exists(report.storage_path):
        try:
            os.remove(report.storage_path)
        except OSError:
            pass

    audit = AuditLog(
        user_id=current_user.id,
        report_id=report.id,
        action="delete",
        details={"file_name": report.file_name}
    )
    db.add(audit)
    db.delete(report)
    db.commit()
    return None
