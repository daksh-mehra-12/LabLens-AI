import io
from datetime import datetime, timezone
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from app.models.models import Report, ReportParameter
from app.services.visitready.service import VisitReadyService

class PdfExportService:
    """
    Generates a professional doctor-ready summary PDF for an authorized lab report.
    """

    @classmethod
    def generate_doctor_summary_pdf(cls, report: Report, parameters: list[ReportParameter]) -> bytes:
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=40,
            leftMargin=40,
            topMargin=40,
            bottomMargin=40
        )

        styles = getSampleStyleSheet()

        # Custom typography styles
        title_style = ParagraphStyle(
            'ReportTitle',
            parent=styles['Heading1'],
            fontName='Helvetica-Bold',
            fontSize=20,
            textColor=colors.HexColor('#0B132B'),
            spaceAfter=4
        )

        subtitle_style = ParagraphStyle(
            'ReportSubtitle',
            parent=styles['Normal'],
            fontName='Helvetica',
            fontSize=10,
            textColor=colors.HexColor('#475569'),
            spaceAfter=12
        )

        section_heading = ParagraphStyle(
            'SectionHeading',
            parent=styles['Heading2'],
            fontName='Helvetica-Bold',
            fontSize=13,
            textColor=colors.HexColor('#0F172A'),
            spaceBefore=10,
            spaceAfter=6
        )

        disclaimer_style = ParagraphStyle(
            'Disclaimer',
            parent=styles['Normal'],
            fontName='Helvetica-Oblique',
            fontSize=8,
            textColor=colors.HexColor('#64748B'),
            spaceBefore=10
        )

        cell_text = ParagraphStyle('Cell', parent=styles['Normal'], fontSize=8.5, leading=10)
        cell_bold = ParagraphStyle('CellBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8.5, leading=10)

        story = []

        # Header with branding and metadata
        story.append(Paragraph("LabLens — Clinical Report Summary", title_style))
        story.append(Paragraph("Tagline: Understand your report. Prepare for a better conversation. | AAYU 2026", subtitle_style))
        story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#0284C7'), spaceAfter=10))

        # Metadata table
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        meta_data = [
            [
                Paragraph(f"<b>Report File:</b> {report.file_name}", cell_text),
                Paragraph(f"<b>Report Date:</b> {report.report_date or 'Not Specified'}", cell_text)
            ],
            [
                Paragraph(f"<b>Laboratory:</b> {report.lab_name or 'Independent Clinical Lab'}", cell_text),
                Paragraph(f"<b>Generated At:</b> {now_str}", cell_text)
            ]
        ]
        t_meta = Table(meta_data, colWidths=[270, 260])
        t_meta.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#F8FAFC')),
            ('PADDING', (0,0), (-1,-1), 5),
            ('BOTTOMPADDING', (0,0), (-1,-1), 5),
            ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor('#E2E8F0')),
        ]))
        story.append(t_meta)
        story.append(Spacer(1, 12))

        # Section: Verified Laboratory Findings
        story.append(Paragraph("Verified Laboratory Findings & Deterministic Status", section_heading))

        table_rows = [
            [
                Paragraph("Test Analyte", cell_bold),
                Paragraph("Result", cell_bold),
                Paragraph("Unit", cell_bold),
                Paragraph("Printed Ref Range", cell_bold),
                Paragraph("Classification", cell_bold),
                Paragraph("Verification", cell_bold)
            ]
        ]

        for p in parameters:
            status_color = colors.HexColor('#16A34A') if p.classification_status == "In Range" else colors.HexColor('#DC2626')
            status_para = Paragraph(f"<font color='{status_color.hexval()}'><b>{p.classification_status}</b></font>", cell_text)

            table_rows.append([
                Paragraph(f"<b>{p.test_name}</b>", cell_text),
                Paragraph(str(p.numeric_value or p.raw_value or "-"), cell_text),
                Paragraph(p.unit or "-", cell_text),
                Paragraph(p.reference_range_raw or "Unspecified", cell_text),
                status_para,
                Paragraph(p.verification_status.replace("_", " ").title(), cell_text)
            ])

        t_results = Table(table_rows, colWidths=[150, 65, 60, 110, 85, 60])
        t_results.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#0F172A')),
            ('TEXTCOLOR', (0,0), (-1,0), colors.white),
            ('ALIGN', (0,0), (-1,-1), 'LEFT'),
            ('GRID', (0,0), (-1,-1), 0.5, colors.HexColor('#CBD5E1')),
            ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor('#F8FAFC')]),
            ('PADDING', (0,0), (-1,-1), 5),
        ]))
        story.append(t_results)
        story.append(Spacer(1, 14))

        # Section: VisitReady Doctor Conversation Prompts
        story.append(Paragraph("VisitReady™ Clinician Discussion Prompts", section_heading))
        vr_data = VisitReadyService.generate(report, parameters, language="en")

        for idx, q in enumerate(vr_data["suggested_questions"]):
            q_p = Paragraph(f"<b>{idx+1}. [{q['category']}]</b> {q['question_text']}", cell_text)
            story.append(q_p)
            story.append(Spacer(1, 4))

        story.append(Spacer(1, 14))

        # Non-Diagnostic & Safety Disclaimer
        story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor('#CBD5E1'), spaceAfter=8))
        story.append(Paragraph(
            "<b>IMPORTANT CLINICAL NOTICE:</b> LabLens is an educational reporting and patient communication tool. "
            "It is NOT a medical device, diagnostic system, or treatment planner. Out-of-range results do not establish a diagnosis; "
            "in-range results do not guarantee optimal health. All findings must be interpreted by a licensed clinician "
            "in the context of clinical history, physical examination, and symptoms.",
            disclaimer_style
        ))

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()

    @classmethod
    def generate_health_portfolio_pdf(
        cls,
        user,
        profile,
        reports_with_params: list[tuple[Report, list[ReportParameter]]],
        family_members: list = None
    ) -> bytes:
        """
        Generates a comprehensive, multi-report Patient Health Portfolio PDF
        including medical history, allergies, medications, doctor visits, and all verified reports.
        """
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=40,
            leftMargin=40,
            topMargin=40,
            bottomMargin=40
        )
        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            'PortfolioTitle',
            parent=styles['Heading1'],
            fontName='Helvetica-Bold',
            fontSize=19,
            textColor=colors.HexColor('#204D3B'),
            spaceAfter=4
        )
        subtitle_style = ParagraphStyle(
            'PortfolioSubtitle',
            parent=styles['Normal'],
            fontName='Helvetica',
            fontSize=10,
            textColor=colors.HexColor('#475569'),
            spaceAfter=10
        )
        section_heading = ParagraphStyle(
            'PortfolioSection',
            parent=styles['Heading2'],
            fontName='Helvetica-Bold',
            fontSize=12.5,
            textColor=colors.HexColor('#0F172A'),
            spaceBefore=12,
            spaceAfter=6
        )
        cell_text = ParagraphStyle('PCell', parent=styles['Normal'], fontSize=8.5, leading=11)
        cell_bold = ParagraphStyle('PCellBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8.5, leading=11)

        story = []
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        story.append(Paragraph(f"LabLens — Comprehensive Patient Health Portfolio", title_style))
        story.append(Paragraph(f"Patient: {user.full_name} ({user.email}) | Generated: {now_str}", subtitle_style))
        story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#204D3B'), spaceAfter=10))

        # 1. Patient Medical Profile Section
        story.append(Paragraph("1. Patient Health History & Clinical Context", section_heading))
        if profile:
            allergies_str = ", ".join(profile.allergies or []) or "None reported"
            conditions_str = ", ".join(profile.chronic_conditions or []) or "None reported"
            meds_list = [f"{m.get('name', '')} ({m.get('dosage', '')})" for m in (profile.medications or []) if isinstance(m, dict)]
            meds_str = ", ".join(meds_list) or "None reported"
            prof_rows = [
                [
                    Paragraph(f"<b>Age / Gender:</b> {profile.age or 'N/A'} / {profile.gender or 'N/A'}", cell_text),
                    Paragraph(f"<b>Blood Group:</b> {profile.blood_group or 'Not specified'}", cell_text)
                ],
                [
                    Paragraph(f"<b>Reported Allergies:</b> {allergies_str}", cell_text),
                    Paragraph(f"<b>Medical History:</b> {conditions_str}", cell_text)
                ],
                [
                    Paragraph(f"<b>Active Medications:</b> {meds_str}", cell_text),
                    Paragraph(f"<b>Emergency Contact:</b> {profile.emergency_contact or 'Not specified'}", cell_text)
                ]
            ]
            t_prof = Table(prof_rows, colWidths=[265, 265])
            t_prof.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#F8FAFC')),
                ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#CBD5E1')),
                ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#E2E8F0')),
                ('PADDING', (0, 0), (-1, -1), 6),
            ]))
            story.append(t_prof)

            if profile.previous_doctor_visits:
                story.append(Spacer(1, 8))
                story.append(Paragraph("<b>Previous Doctor Visits:</b>", cell_bold))
                for v in profile.previous_doctor_visits[:5]:
                    if isinstance(v, dict):
                        story.append(Paragraph(
                            f"• <b>{v.get('visit_date', 'Date N/A')}</b> — {v.get('doctor_name', 'Clinician')} "
                            f"({v.get('specialty', 'General')}) at {v.get('facility', 'Clinic')}: {v.get('notes', '')}",
                            cell_text
                        ))
        else:
            story.append(Paragraph("No supplemental medical history recorded yet.", cell_text))

        story.append(Spacer(1, 12))

        # 2. Historical Laboratory Reports
        story.append(Paragraph(f"2. Verified Laboratory Reports ({len(reports_with_params)} Total)", section_heading))
        for idx, (rep, params) in enumerate(reports_with_params):
            story.append(Paragraph(
                f"<b>Report #{idx + 1}: {rep.file_name}</b> — Lab: {rep.lab_name or 'Unspecified'} | Date: {rep.report_date or 'N/A'} | Panel: {rep.panel_category or 'General'}",
                cell_bold
            ))
            story.append(Spacer(1, 4))
            rows = [[
                Paragraph("Test Name", cell_bold),
                Paragraph("Result", cell_bold),
                Paragraph("Unit", cell_bold),
                Paragraph("Ref Range", cell_bold),
                Paragraph("Status", cell_bold)
            ]]
            for p in params:
                rows.append([
                    Paragraph(p.test_name, cell_text),
                    Paragraph(str(p.numeric_value if p.numeric_value is not None else (p.raw_value or "-")), cell_text),
                    Paragraph(p.unit or "-", cell_text),
                    Paragraph(p.reference_range_raw or "-", cell_text),
                    Paragraph(p.classification_status, cell_text)
                ])
            t_rep = Table(rows, colWidths=[170, 75, 65, 115, 105])
            t_rep.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#204D3B')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#CBD5E1')),
                ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F8FAFC')]),
                ('PADDING', (0, 0), (-1, -1), 4),
            ]))
            story.append(t_rep)
            story.append(Spacer(1, 10))

        story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor('#CBD5E1'), spaceAfter=6))
        story.append(Paragraph(
            "<b>SAFETY NOTICE:</b> This portfolio compiles patient-verified laboratory records and self-reported medical history for clinician review. "
            "LabLens does not diagnose medical conditions or prescribe treatments.",
            cell_text
        ))

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()

    @classmethod
    def generate_timeframe_consolidated_pdf(
        cls,
        user,
        profile,
        reports_with_params: list[tuple[Report, list[ReportParameter]]],
        start_date: str | None = None,
        end_date: str | None = None,
        flagged_only: bool = False,
    ) -> bytes:
        """
        Generates a consolidated multi-report PDF summary of all extracted health parameters
        within a user-defined timeframe, including analyte progression deltas and per-report records.
        """
        from xml.sax.saxutils import escape as xml_escape

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=36,
            leftMargin=36,
            topMargin=36,
            bottomMargin=36,
        )
        styles = getSampleStyleSheet()

        title_style = ParagraphStyle(
            'ConsolidatedTitle',
            parent=styles['Heading1'],
            fontName='Helvetica-Bold',
            fontSize=19,
            textColor=colors.HexColor('#0F5C4D'),
            spaceAfter=4,
        )
        subtitle_style = ParagraphStyle(
            'ConsolidatedSubtitle',
            parent=styles['Normal'],
            fontName='Helvetica',
            fontSize=9.5,
            textColor=colors.HexColor('#475569'),
            spaceAfter=10,
        )
        section_heading = ParagraphStyle(
            'ConsolidatedSection',
            parent=styles['Heading2'],
            fontName='Helvetica-Bold',
            fontSize=12,
            textColor=colors.HexColor('#0F172A'),
            spaceBefore=12,
            spaceAfter=6,
        )
        cell_text = ParagraphStyle('CCell', parent=styles['Normal'], fontSize=8, leading=10.5)
        cell_bold = ParagraphStyle('CCellBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=10.5)
        cell_white_bold = ParagraphStyle(
            'CCellWhiteBold',
            parent=styles['Normal'],
            fontName='Helvetica-Bold',
            fontSize=8,
            leading=10.5,
            textColor=colors.white,
        )
        disclaimer_style = ParagraphStyle(
            'ConsolidatedDisclaimer',
            parent=styles['Normal'],
            fontName='Helvetica-Oblique',
            fontSize=7.8,
            textColor=colors.HexColor('#64748B'),
            spaceBefore=10,
        )

        # Sort chronologically ascending for earliest -> latest progression computation
        sorted_pairs = sorted(
            reports_with_params,
            key=lambda item: (item[0].report_date or (item[0].created_at.strftime("%Y-%m-%d") if item[0].created_at else "")),
        )

        all_params_flat: list[tuple[Report, ReportParameter]] = []
        for rep, params in sorted_pairs:
            for p in params:
                if flagged_only and p.classification_status == "In Range":
                    continue
                all_params_flat.append((rep, p))

        total_reports = len(sorted_pairs)
        total_params = len(all_params_flat)
        in_range_count = sum(1 for _, p in all_params_flat if p.classification_status == "In Range")
        flagged_count = sum(
            1 for _, p in all_params_flat
            if p.classification_status in ("Above Range", "Below Range")
        )
        in_range_pct = round((in_range_count / total_params) * 100) if total_params > 0 else 0

        timeframe_label = (
            f"{start_date} to {end_date}"
            if start_date and end_date
            else f"From {start_date}" if start_date
            else f"Up to {end_date}" if end_date
            else "All Recorded Dates"
        )
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

        story = [
            Paragraph("LabLens — Consolidated Health Summary Report", title_style),
            Paragraph(
                f"Patient: <b>{xml_escape(user.full_name or '')}</b> ({xml_escape(user.email or '')}) | "
                f"Timeframe: <b>{xml_escape(timeframe_label)}</b> | Generated: {now_str}",
                subtitle_style,
            ),
            HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#0F5C4D'), spaceAfter=10),
        ]

        # Executive Summary KPI Box
        kpi_rows = [[
            Paragraph(f"<b>Reports Included</b><br/>{total_reports}", cell_text),
            Paragraph(f"<b>Parameters Indexed</b><br/>{total_params}", cell_text),
            Paragraph(f"<b>In Printed Range</b><br/>{in_range_count} ({in_range_pct}%)", cell_text),
            Paragraph(f"<b>Out-of-Range Flagged</b><br/>{flagged_count}", cell_text),
            Paragraph(
                f"<b>Scope Filter</b><br/>{'Flagged Only' if flagged_only else 'All Extracted'}",
                cell_text,
            ),
        ]]
        t_kpi = Table(kpi_rows, colWidths=[108, 108, 112, 108, 104])
        t_kpi.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#EEF6F3')),
            ('BOX', (0, 0), (-1, -1), 0.75, colors.HexColor('#B5D6C9')),
            ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#C6DBD3')),
            ('PADDING', (0, 0), (-1, -1), 7),
        ]))
        story.append(t_kpi)
        story.append(Spacer(1, 10))

        # Section 1: Consolidated Biomarker Progression Summary
        story.append(Paragraph("1. Consolidated Biomarker Overview & Progression", section_heading))

        if total_params == 0:
            story.append(Paragraph(
                "No extracted laboratory parameters matched the selected timeframe and filter criteria.",
                cell_text,
            ))
        else:
            grouped: dict[str, list[tuple[Report, ReportParameter]]] = {}
            for rep, p in all_params_flat:
                key = (p.canonical_code or p.test_name or "unknown").strip().upper()
                grouped.setdefault(key, []).append((rep, p))

            summary_rows = [[
                Paragraph("Biomarker", cell_white_bold),
                Paragraph("Count", cell_white_bold),
                Paragraph("Earliest", cell_white_bold),
                Paragraph("Latest", cell_white_bold),
                Paragraph("Delta", cell_white_bold),
                Paragraph("Ref Range", cell_white_bold),
                Paragraph("Latest Status", cell_white_bold),
            ]]

            for _, entries in sorted(grouped.items(), key=lambda kv: kv[1][-1][1].test_name.lower()):
                first_rep, first_p = entries[0]
                last_rep, last_p = entries[-1]
                unit_str = last_p.unit or ""

                def _fmt_val(p_obj: ReportParameter) -> str:
                    if p_obj.numeric_value is not None:
                        val = float(p_obj.numeric_value)
                        return f"{val:g}"
                    return p_obj.raw_value or "-"

                earliest_str = f"{_fmt_val(first_p)} {unit_str}".strip()
                if first_rep.report_date:
                    earliest_str += f"<br/><font size='6.5' color='#64748B'>{xml_escape(first_rep.report_date)}</font>"

                latest_str = f"<b>{_fmt_val(last_p)} {xml_escape(unit_str)}</b>".strip()
                if last_rep.report_date:
                    latest_str += f"<br/><font size='6.5' color='#64748B'>{xml_escape(last_rep.report_date)}</font>"

                delta_str = "—"
                if (
                    len(entries) >= 2
                    and first_p.numeric_value is not None
                    and last_p.numeric_value is not None
                ):
                    diff = round(float(last_p.numeric_value) - float(first_p.numeric_value), 2)
                    sign = "+" if diff > 0 else ""
                    delta_str = f"{sign}{diff:g} {xml_escape(unit_str)}".strip()

                status_hex = (
                    '#15803D' if last_p.classification_status == 'In Range'
                    else '#B91C1C' if last_p.classification_status in ('Above Range', 'Below Range')
                    else '#B45309'
                )

                summary_rows.append([
                    Paragraph(
                        f"<b>{xml_escape(last_p.test_name)}</b><br/>"
                        f"<font size='6.5' color='#64748B'>{xml_escape(last_p.section_panel or 'General Panel')}</font>",
                        cell_text,
                    ),
                    Paragraph(str(len(entries)), cell_text),
                    Paragraph(earliest_str, cell_text),
                    Paragraph(latest_str, cell_text),
                    Paragraph(delta_str, cell_text),
                    Paragraph(xml_escape(last_p.reference_range_raw or "-"), cell_text),
                    Paragraph(f"<font color='{status_hex}'><b>{xml_escape(last_p.classification_status)}</b></font>", cell_text),
                ])

            t_sum = Table(summary_rows, colWidths=[128, 34, 72, 76, 62, 86, 82], repeatRows=1)
            t_sum.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0F5C4D')),
                ('GRID', (0, 0), (-1, -1), 0.45, colors.HexColor('#CBD5E1')),
                ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F8FBFA')]),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('PADDING', (0, 0), (-1, -1), 4.5),
            ]))
            story.append(t_sum)

        # Section 2: Chronological Per-Report Breakdown
        if total_reports > 0:
            story.append(Spacer(1, 10))
            story.append(Paragraph(f"2. Chronological Report Breakdown ({total_reports} Report{'s' if total_reports != 1 else ''})", section_heading))

            for idx, (rep, params) in enumerate(reversed(sorted_pairs), start=1):
                filtered_p = [
                    p for p in params
                    if not (flagged_only and p.classification_status == "In Range")
                ]
                story.append(Paragraph(
                    f"<b>#{idx}. {xml_escape(rep.file_name)}</b> — "
                    f"Date: {xml_escape(rep.report_date or 'Unspecified')} | "
                    f"Lab: {xml_escape(rep.lab_name or 'Clinical Laboratory')} | "
                    f"Showing {len(filtered_p)} of {len(params)} parameters",
                    cell_bold,
                ))
                story.append(Spacer(1, 4))

                if not filtered_p:
                    story.append(Paragraph("No flagged parameters in this report.", cell_text))
                    story.append(Spacer(1, 8))
                    continue

                rep_rows = [[
                    Paragraph("Analyte", cell_white_bold),
                    Paragraph("Result", cell_white_bold),
                    Paragraph("Unit", cell_white_bold),
                    Paragraph("Printed Range", cell_white_bold),
                    Paragraph("Status", cell_white_bold),
                ]]
                for p in filtered_p:
                    val_str = f"{float(p.numeric_value):g}" if p.numeric_value is not None else (p.raw_value or "-")
                    st_hex = '#15803D' if p.classification_status == 'In Range' else '#B91C1C'
                    rep_rows.append([
                        Paragraph(xml_escape(p.test_name), cell_text),
                        Paragraph(f"<b>{xml_escape(val_str)}</b>", cell_text),
                        Paragraph(xml_escape(p.unit or "-"), cell_text),
                        Paragraph(xml_escape(p.reference_range_raw or "-"), cell_text),
                        Paragraph(f"<font color='{st_hex}'><b>{xml_escape(p.classification_status)}</b></font>", cell_text),
                    ])

                t_rep = Table(rep_rows, colWidths=[175, 70, 65, 130, 100], repeatRows=1)
                t_rep.setStyle(TableStyle([
                    ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#134E4A')),
                    ('GRID', (0, 0), (-1, -1), 0.45, colors.HexColor('#CBD5E1')),
                    ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F8FAFC')]),
                    ('PADDING', (0, 0), (-1, -1), 4),
                ]))
                story.append(t_rep)
                story.append(Spacer(1, 9))

        # Optional Profile Context Footer
        if profile and (profile.allergies or profile.chronic_conditions):
            allergies_str = xml_escape(", ".join(profile.allergies or []) or "None reported")
            conditions_str = xml_escape(", ".join(profile.chronic_conditions or []) or "None reported")
            story.append(Paragraph(
                f"<b>Patient Profile Context:</b> Reported Allergies: {allergies_str} | Chronic Conditions: {conditions_str}",
                cell_text,
            ))
            story.append(Spacer(1, 6))

        story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor('#CBD5E1'), spaceAfter=6))
        story.append(Paragraph(
            "<b>EDUCATIONAL CLINICAL NOTICE:</b> This consolidated summary compiles patient-verified extracted laboratory parameters "
            "over the selected timeframe against printed laboratory reference ranges. LabLens does not diagnose medical conditions "
            "or recommend treatment; always review this summary with a licensed healthcare professional.",
            disclaimer_style,
        ))

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()


