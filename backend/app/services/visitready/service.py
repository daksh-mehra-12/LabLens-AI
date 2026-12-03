from typing import List, Dict, Any, Optional
from app.models.models import Report, ReportParameter
from app.services.knowledge.service import MedicalKnowledgeService

DISCLAIMER = (
    "VisitReady provides educational discussion prompts to prepare for an informed conversation with your doctor. "
    "It is NOT a diagnosis, medical advice, or recommendation for any medical procedure."
)

class VisitReadyService:
    """
    Builds structured, doctor-ready appointment discussion points
    in English, Hindi, and Hinglish, including complete report summary,
    previous report comparison, verified abnormal parameters, and unverified values.
    """

    @classmethod
    def generate(
        cls,
        report: Report,
        parameters: List[ReportParameter],
        patient_context: Optional[Dict[str, Any]] = None,
        language: str = "en",
        previous_report: Optional[Report] = None,
        previous_parameters: Optional[List[ReportParameter]] = None
    ) -> Dict[str, Any]:
        key_points = []
        questions = []

        # Categorize parameters
        in_range_params = [p for p in parameters if p.classification_status == "In Range"]
        flagged_params = [p for p in parameters if p.classification_status in ["Below Range", "Above Range"]]
        unverified_params = [p for p in parameters if p.verification_status == "needs_review" or p.classification_status == "Needs Verification"]

        # Build structured lists for frontend & PDF
        abnormal_list = [
            {
                "test_name": p.test_name,
                "value": f"{p.numeric_value if p.numeric_value is not None else (p.raw_value or '-')}",
                "unit": p.unit or "",
                "reference_range": p.reference_range_raw or "Unspecified",
                "status": p.classification_status,
                "section_panel": p.section_panel or "General"
            }
            for p in flagged_params
        ]

        unverified_list = [
            {
                "test_name": p.test_name,
                "raw_value": p.raw_value or (str(p.numeric_value) if p.numeric_value is not None else "-"),
                "unit": p.unit or "",
                "reference_range": p.reference_range_raw or "Missing / Unverified",
                "reason": p.classification_reason or "Requires manual check against printed document"
            }
            for p in unverified_params
        ]

        # Previous report comparison if available
        previous_comparison_list = []
        if previous_report and previous_parameters:
            prev_map = {(p.canonical_code or p.test_name.strip().lower()): p for p in previous_parameters}
            for p_curr in parameters:
                k = p_curr.canonical_code or p_curr.test_name.strip().lower()
                p_prev = prev_map.get(k)
                if p_prev and p_prev.numeric_value is not None and p_curr.numeric_value is not None:
                    diff = round(float(p_curr.numeric_value) - float(p_prev.numeric_value), 2)
                    direction = "Stable" if abs(diff) < 0.001 else ("Increased" if diff > 0 else "Decreased")
                    previous_comparison_list.append({
                        "test_name": p_curr.test_name,
                        "previous_date": previous_report.report_date or "Previous",
                        "previous_value": f"{p_prev.numeric_value} {p_prev.unit or ''}".strip(),
                        "current_value": f"{p_curr.numeric_value} {p_curr.unit or ''}".strip(),
                        "delta": f"{'+' if diff > 0 else ''}{diff}",
                        "direction": direction,
                        "current_status": p_curr.classification_status
                    })

        # Complete report summary text
        total_cnt = len(parameters)
        if language == "hi":
            report_summary = (
                f"रिपोर्ट सारांश ({report.lab_name or 'लैब रिपोर्ट'}, दिनांक: {report.report_date or 'अनिर्दिष्ट'}): "
                f"कुल {total_cnt} पैरामीटर जाँचे गए — {len(in_range_params)} सामान्य सीमा में, "
                f"{len(flagged_params)} सीमा से बाहर, और {len(unverified_params)} सत्यापन के लिए लंबित।"
            )
        elif language == "hinglish":
            report_summary = (
                f"Report Summary ({report.lab_name or 'Lab Report'}, Date: {report.report_date or 'N/A'}): "
                f"Total {total_cnt} parameters analyze kiye gaye — {len(in_range_params)} In Range, "
                f"{len(flagged_params)} Out-of-Range, aur {len(unverified_params)} Needs Verification."
            )
        else:
            report_summary = (
                f"Complete Report Summary ({report.lab_name or 'Clinical Laboratory'}, Date: {report.report_date or 'Unspecified'}): "
                f"Analyzed {total_cnt} total parameters — {len(in_range_params)} In Range, "
                f"{len(flagged_params)} Out of Range ({sum(1 for p in flagged_params if p.classification_status == 'Above Range')} Above, "
                f"{sum(1 for p in flagged_params if p.classification_status == 'Below Range')} Below), "
                f"and {len(unverified_params)} Pending Verification."
            )

        # Context notes
        ctx_summary = ""
        if patient_context:
            parts = []
            if patient_context.get("age_group"):
                parts.append(f"Age group: {patient_context['age_group']}")
            if patient_context.get("fasting_status"):
                parts.append(f"Fasting: {patient_context['fasting_status']}")
            if patient_context.get("symptoms"):
                sym_val = patient_context["symptoms"]
                sym_str = ", ".join(sym_val) if isinstance(sym_val, list) else str(sym_val)
                if sym_str.strip():
                    parts.append(f"Patient-reported symptoms: {sym_str}")
            if patient_context.get("medications"):
                med_val = patient_context["medications"]
                med_str = ", ".join(med_val) if isinstance(med_val, list) else str(med_val)
                if med_str.strip():
                    parts.append(f"Current medications/supplements: {med_str}")
            if patient_context.get("notes"):
                parts.append(f"Patient notes: {patient_context['notes']}")
            ctx_summary = " | ".join(parts)

        # 1. Flagged Parameters Questions
        for p in flagged_params:
            code = p.canonical_code or MedicalKnowledgeService.find_canonical_code(p.test_name)
            kb = MedicalKnowledgeService.get_by_code(code) if code else None

            val_str = f"{p.numeric_value} {p.unit or ''}".strip()
            range_str = p.reference_range_raw or "Printed range"

            if language == "hi":
                point = f"{p.test_name}: {val_str} ({p.classification_status}, संदर्भ सीमा: {range_str})"
                q_text = f"डॉक्टर साहब, मेरा {p.test_name} स्तर ({val_str}) सामान्य सीमा से अलग है। क्या मेरे हालिया आहार, पानी की मात्रा या जीवनशैली का इस पर कोई असर हो सकता है?"
                rationale = f"यह सवाल {p.test_name} के मान और व्यक्तिगत संदर्भ को समझने में मदद करेगा।"
            elif language == "hinglish":
                point = f"{p.test_name}: {val_str} ({p.classification_status}, Ref Range: {range_str})"
                q_text = f"Doctor, mera {p.test_name} ({val_str}) normal range se thoda different hai. Kya meri recent routine ya diet ka is par koi impact ho sakta hai?"
                rationale = f"{p.test_name} ke variations aur next steps par clarity lene ke liye."
            else:
                point = f"{p.test_name}: {val_str} ({p.classification_status}, Reference: {range_str})"
                q_text = f"My {p.test_name} is {val_str}, which is categorized as {p.classification_status}. Could recent lifestyle, hydration, or stress have influenced this result?"
                rationale = f"Clarifies physiological context behind the {p.test_name} reading without self-diagnosing."

            key_points.append(point)
            questions.append({
                "category": "Parameter Review",
                "question_text": q_text,
                "rationale": rationale,
                "context_trigger": f"{p.test_name} ({p.classification_status})"
            })

            if kb and kb.get("doctor_questions_bank"):
                questions.append({
                    "category": "Follow-Up & Clinical Evaluation",
                    "question_text": kb["doctor_questions_bank"][0],
                    "rationale": f"Approved clinical question from {kb.get('sources', [{}])[0].get('name', 'MedlinePlus')}.",
                    "context_trigger": p.test_name
                })

        # Add comparison question if historical shift exists
        if previous_comparison_list:
            notable_shifts = [c for c in previous_comparison_list if c["direction"] != "Stable"]
            if notable_shifts:
                top_shift = notable_shifts[0]
                if language == "en":
                    questions.append({
                        "category": "Historical Comparison",
                        "question_text": f"Compared to my previous report ({top_shift['previous_date']}), my {top_shift['test_name']} changed from {top_shift['previous_value']} to {top_shift['current_value']} ({top_shift['delta']}). Is this variation clinically meaningful?",
                        "rationale": "Evaluates longitudinal trend significance across lab dates.",
                        "context_trigger": f"{top_shift['test_name']} Trend"
                    })

        # 2. General Follow-Up Questions
        if not flagged_params:
            if language == "hi":
                key_points.append("इस रिपोर्ट के सभी जाँचे गए पैरामीटर मुद्रित संदर्भ सीमा के भीतर पाए गए।")
                questions.append({
                    "category": "General Health",
                    "question_text": "मेरी रिपोर्ट सामान्य सीमा में दिख रही है, लेकिन मेरे समग्र लक्षणों के अनुसार क्या कोई अन्य जाँच या जीवनशैली सुझाव है?",
                    "rationale": "सामान्य सीमा भी संपूर्ण स्वास्थ्य की गारंटी नहीं देती, इसलिए डॉक्टर से पुष्टि आवश्यक है।",
                    "context_trigger": "All Parameters In Range"
                })
            elif language == "hinglish":
                key_points.append("Report ke sabhi verified parameters normal range mein hain.")
                questions.append({
                    "category": "General Health",
                    "question_text": "Results normal range mein hain, par meri current physical health aur symptoms ke according kya koi precaution leni chahiye?",
                    "rationale": "Holistic checkup confirmation.",
                    "context_trigger": "All Parameters In Range"
                })
            else:
                key_points.append("All verified laboratory parameters fall within their printed reference intervals.")
                questions.append({
                    "category": "Holistic Review",
                    "question_text": "While my results are in-range, do they align with my reported energy levels, lifestyle, and preventive goals?",
                    "rationale": "Ensures laboratory data is interpreted within the patient's lived experience.",
                    "context_trigger": "All Parameters In Range"
                })

        # 3. Unverified Questions if any
        if unverified_params:
            warn = f"{len(unverified_params)} parameter(s) had unverified or missing reference intervals and require visual confirmation on the original printout."
            key_points.append(warn)

        return {
            "report_id": report.id,
            "language": language,
            "patient_context_summary": ctx_summary or "No patient-reported symptoms or medication context specified.",
            "report_summary": report_summary,
            "abnormal_parameters": abnormal_list,
            "unverified_parameters": unverified_list,
            "previous_comparison": previous_comparison_list,
            "key_discussion_points": key_points,
            "suggested_questions": questions[:8],
            "clinical_disclaimer": DISCLAIMER
        }

