from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.models import User, Report, ReportParameter
from app.schemas.schemas import ChatRequest, ChatResponse
from app.services.auth.service import get_current_user, verify_report_access
from app.services.chat.service import ChatbotService

router = APIRouter(prefix="/chat", tags=["LabLens Assistant Chatbot"])

@router.post("", response_model=ChatResponse)
def chat_with_assistant(
    request: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Context-aware educational chat endpoint powered by Gemini and verified medical knowledge.
    Enforces anti-diagnosis, anti-prescription, and report ownership safety checks.
    """
    verified_context = None

    if request.context and request.context.report_id:
        report = verify_report_access(request.context.report_id, current_user, db, require_write=False)
        all_params = db.query(ReportParameter).filter(ReportParameter.report_id == report.id).all()

        # Also fetch previous report for historical context if available
        prev_reports = (
            db.query(Report)
            .filter(Report.owner_id == current_user.id, Report.id != report.id)
            .order_by(Report.report_date.desc(), Report.created_at.desc())
            .all()
        )
        historical_summary = []
        if prev_reports:
            prev_r = prev_reports[0]
            prev_params = db.query(ReportParameter).filter(ReportParameter.report_id == prev_r.id).all()
            prev_map = {(p.canonical_code or p.test_name.lower()): p for p in prev_params}
            for p_curr in all_params:
                k = p_curr.canonical_code or p_curr.test_name.lower()
                if k in prev_map and prev_map[k].numeric_value is not None and p_curr.numeric_value is not None:
                    historical_summary.append(
                        f"{p_curr.test_name}: {prev_map[k].numeric_value} ({prev_r.report_date or 'previous'}) -> {p_curr.numeric_value} {p_curr.unit or ''} ({report.report_date or 'current'})"
                    )

        report_overview = [
            {
                "test_name": p.test_name,
                "numeric_value": float(p.numeric_value) if p.numeric_value is not None else p.raw_value,
                "unit": p.unit,
                "reference_range": p.reference_range_raw,
                "status": p.classification_status,
                "reason": p.classification_reason
            }
            for p in all_params
        ]

        selected_param = None
        if request.context.parameter_id:
            selected_param = next((p for p in all_params if p.id == request.context.parameter_id), None)
        elif request.context.test_name:
            t_lower = request.context.test_name.lower()
            selected_param = next((p for p in all_params if t_lower in p.test_name.lower()), None)

        # Also check if user's message mentions any parameter in the report
        if not selected_param:
            msg_lower = request.message.lower()
            for p in all_params:
                if p.test_name.lower() in msg_lower or (p.canonical_code and p.canonical_code.split("_")[-1].lower() in msg_lower):
                    selected_param = p
                    break

        if selected_param:
            verified_context = {
                "test_name": selected_param.test_name,
                "numeric_value": float(selected_param.numeric_value) if selected_param.numeric_value is not None else selected_param.raw_value,
                "unit": selected_param.unit,
                "reference_range": selected_param.reference_range_raw,
                "status": selected_param.classification_status,
                "reason": selected_param.classification_reason,
                "report_lab_name": report.lab_name,
                "report_date": report.report_date,
                "all_parameters": report_overview,
                "historical_trends": historical_summary
            }
        else:
            verified_context = {
                "test_name": None,
                "report_lab_name": report.lab_name,
                "report_date": report.report_date,
                "all_parameters": report_overview,
                "historical_trends": historical_summary
            }

    history_dicts = [{"role": m.role, "content": m.content} for m in request.conversation_history]

    response_data = ChatbotService.generate_chat_response(
        user_message=request.message,
        conversation_history=history_dicts,
        verified_context=verified_context,
        language=request.language
    )

    return response_data

