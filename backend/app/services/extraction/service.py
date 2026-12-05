import os
import re
import io
import hashlib
from typing import List, Dict, Any, Tuple, Optional
from pypdf import PdfReader
from app.services.classification.engine import DeterministicClassificationEngine
from app.services.knowledge.service import MedicalKnowledgeService

class DocumentExtractionService:
    """
    Advanced Medical Report Decoder & Strict Authenticity Validator.
    Supports PDF, Scanned PDF, JPG, and PNG across diverse laboratory formats.
    Extracts test names, numeric values, units, printed reference ranges, report dates, and lab names.
    Strictly rejects non-medical documents (resumes, marksheets, random images, blank/corrupted files)
    and never fabricates missing values or reference ranges.
    """

    SUPPORTED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png"}
    MAX_SIZE = 15 * 1024 * 1024 # 15 MB

    # Non-medical document signature patterns to strictly reject
    RESUME_INDICATORS = [
        r"\bcurriculum\s+vitae\b", r"\bresume\b", r"\bwork\s+experience\b",
        r"\bprofessional\s+summary\b", r"\bcareer\s+objective\b", r"\blinkedin\.com\b",
        r"\bgithub\.com\b", r"\btechnical\s+skills\b", r"\bemployment\s+history\b"
    ]
    MARKSHEET_INDICATORS = [
        r"\bmarksheet\b", r"\bstatement\s+of\s+marks\b", r"\bgrade\s+point\s+average\b",
        r"\bcgpa\b", r"\bsgpa\b", r"\bsemester\s+examination\b", r"\broll\s+no\b",
        r"\bsubject\s+code\b", r"\bmarks\s+obtained\b", r"\buniversity\s+examination\b"
    ]
    UNRELATED_DOC_INDICATORS = [
        r"\btax\s+invoice\b", r"\boarding\s+pass\b", r"\bbank\s+statement\b",
        r"\bflight\s+itinerary\b", r"\bpurchase\s+order\b"
    ]

    # Authentic clinical pathology keywords
    MEDICAL_REPORT_INDICATORS = [
        r"\bhemoglobin\b", r"\bhaemoglobin\b", r"\bplatelet\b", r"\bleukocyte\b",
        r"\bwbc\b", r"\brbc\b", r"\bglucose\b", r"\bhba1c\b", r"\bcholesterol\b",
        r"\btriglyceride\b", r"\bcreatinine\b", r"\burea\b", r"\buric\s+acid\b",
        r"\bbilirubin\b", r"\bsgpt\b", r"\bsgot\b", r"\balt\b", r"\bast\b",
        r"\btsh\b", r"\bthyroid\b", r"\bvitamin\b", r"\bpathology\b", r"\blaboratory\b",
        r"\breference\s+range\b", r"\bbiological\s+reference\b", r"\bdiagnostic\b",
        r"\bspecimen\b", r"\bserum\b", r"\bplasma\b", r"\bwhole\s+blood\b"
    ]

    PANEL_MAP = {
        "CBC_HEMOGLOBIN": "CBC (Complete Blood Count)",
        "CBC_PLATELETS": "CBC (Complete Blood Count)",
        "CBC_WBC": "CBC (Complete Blood Count)",
        "CBC_RBC": "CBC (Complete Blood Count)",
        "METABOLIC_FASTING_GLUCOSE": "Blood Glucose & Diabetes",
        "DIABETES_HBA1C": "Blood Glucose & Diabetes",
        "LIPID_TOTAL_CHOLESTEROL": "Lipid Profile",
        "LIPID_TRIGLYCERIDES": "Lipid Profile",
        "LIPID_HDL": "Lipid Profile",
        "LIPID_LDL": "Lipid Profile",
        "KIDNEY_CREATININE": "Kidney Function Test (KFT)",
        "KIDNEY_UREA": "Kidney Function Test (KFT)",
        "KIDNEY_URIC_ACID": "Kidney Function Test (KFT)",
        "LFT_ALT": "Liver Function Test (LFT)",
        "LFT_AST": "Liver Function Test (LFT)",
        "LFT_BILIRUBIN_TOTAL": "Liver Function Test (LFT)",
        "THYROID_TSH": "Thyroid Profile",
        "VITAMIN_D": "Vitamin Profile",
        "VITAMIN_B12": "Vitamin Profile",
    }

    @classmethod
    def validate_file(cls, filename: str, content: bytes) -> Tuple[bool, str]:
        if not filename:
            return False, "Missing filename."
        ext = os.path.splitext(filename)[1].lower()
        if ext not in cls.SUPPORTED_EXTENSIONS:
            return False, f"Unsupported file format '{ext}'. Allowed: PDF, JPG, PNG."

        if len(content) == 0:
            return False, "Blank or empty file uploaded. Please upload a valid medical laboratory report."

        if len(content) < 64:
            return False, "Corrupted or truncated file binary. Document is too small to contain valid medical laboratory data."

        if len(content) > cls.MAX_SIZE:
            return False, "File exceeds maximum upload size of 15 MB."

        # Check filename for obvious non-medical uploads (unless filename clearly indicates a medical/lab report)
        lower_name = filename.lower()
        has_medical_name_hint = any(
            h in lower_name for h in ["report", "lab", "blood", "cbc", "lft", "kft", "lipid", "thyroid", "path", "test", "health", "med", "patient", "diagnostic"]
        )
        if not has_medical_name_hint and any(
            w in lower_name for w in ["resume", "curriculum_vitae", "marksheet", "transcript", "syllabus", "boarding_pass"]
        ):
            return False, f"Authenticity Gate Rejected: '{filename}' appears to be a non-medical document (Resume/Marksheet). Only clinical laboratory reports are permitted."

        # Magic bytes sniffing (PDF spec allows %PDF header within first 1024 bytes)
        if ext == ".pdf" and b"%PDF" not in content[:1024]:
            return False, "Corrupted or invalid PDF header."
        if ext in [".jpg", ".jpeg"] and not (content.startswith(b"\xFF\xD8\xFF") or b"JFIF" in content[:32] or b"Exif" in content[:32]):
            return False, "Invalid or corrupted JPEG image binary."
        if ext == ".png" and not content.startswith(b"\x89PNG\r\n\x1a\n"):
            return False, "Invalid or corrupted PNG image binary."

        return True, "Valid"

    @classmethod
    def compute_sha256(cls, content: bytes) -> str:
        return hashlib.sha256(content).hexdigest()

    @classmethod
    def validate_text_authenticity(cls, text: str, filename: str = "") -> Tuple[bool, str]:
        """
        Inspects extracted text to reject resumes, marksheets, blank documents, or unrelated PDFs.
        """
        cleaned = (text or "").strip()
        if len(cleaned) < 15:
            return False, "Blank or unreadable document detected. No recognizable laboratory text or test parameters were found."

        resume_hits = sum(1 for pat in cls.RESUME_INDICATORS if re.search(pat, cleaned, re.IGNORECASE))
        if resume_hits >= 2:
            return False, "Authenticity Gate Rejected: Uploaded document matches a Resume / Curriculum Vitae, not a clinical laboratory report."

        marksheet_hits = sum(1 for pat in cls.MARKSHEET_INDICATORS if re.search(pat, cleaned, re.IGNORECASE))
        if marksheet_hits >= 2:
            return False, "Authenticity Gate Rejected: Uploaded document matches an academic Marksheet / Transcript, not a medical laboratory report."

        unrelated_hits = sum(1 for pat in cls.UNRELATED_DOC_INDICATORS if re.search(pat, cleaned, re.IGNORECASE))
        if unrelated_hits >= 2:
            return False, "Authenticity Gate Rejected: Uploaded document appears to be a financial invoice or travel document, not a medical laboratory report."

        med_hits = sum(1 for pat in cls.MEDICAL_REPORT_INDICATORS if re.search(pat, cleaned, re.IGNORECASE))
        if med_hits == 0:
            return False, "Authenticity Gate Rejected: Document does not contain recognizable medical laboratory terminology, units, or reference intervals."

        return True, "Authentic medical report text verified"

    @classmethod
    def extract_metadata_from_text(cls, text: str) -> Dict[str, Optional[str]]:
        """
        Extracts laboratory facility name, report date, and detected panel categories from report text.
        """
        lab_name = None
        report_date = None

        # Detect known laboratory formats
        known_labs = [
            ("Metropolis", "Metropolis Healthcare Ltd"),
            ("Lal PathLabs", "Dr. Lal PathLabs"),
            ("Thyrocare", "Thyrocare Technologies"),
            ("Agilus", "Agilus Diagnostics (SRL)"),
            ("SRL Diagnostics", "SRL Diagnostics"),
            ("Apollo Diagnostics", "Apollo Diagnostics"),
            ("Apollo Hospitals", "Apollo Hospitals Lab"),
            ("Max Lab", "Max Lab Diagnostics"),
            ("Redcliffe", "Redcliffe Labs"),
            ("Tata 1mg", "Tata 1mg Labs"),
            ("Healthians", "Healthians Diagnostics"),
            ("Suburban Diagnostics", "Suburban Diagnostics"),
            ("Vijaya Diagnostic", "Vijaya Diagnostic Centre"),
            ("City Diagnostic", "City Diagnostic Clinic"),
            ("Quest Diagnostics", "Quest Diagnostics"),
            ("LabCorp", "LabCorp Clinical Lab"),
        ]
        for token, canonical_lab in known_labs:
            if re.search(re.escape(token), text, re.IGNORECASE):
                lab_name = canonical_lab
                break

        if not lab_name:
            lab_match = re.search(
                r"(?:Laboratory|Diagnostic\s+Cent(?:re|er)|Lab\s+Name|Facility)\s*[:\-]\s*([A-Za-z0-9\s\.\,&\-]{4,60})",
                text,
                re.IGNORECASE
            )
            if lab_match:
                lab_name = lab_match.group(1).strip().split("\n")[0].strip()

        # Detect report date (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD Mon YYYY, Mon DD, YYYY)
        month_map = {
            "jan": "01", "feb": "02", "mar": "03", "apr": "04",
            "may": "05", "jun": "06", "jul": "07", "aug": "08",
            "sep": "09", "sept": "09", "oct": "10", "nov": "11", "dec": "12"
        }
        iso_match = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", text)
        if iso_match:
            report_date = iso_match.group(1)
        else:
            dmy_match = re.search(r"\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b", text)
            if dmy_match:
                day, month, year = int(dmy_match.group(1)), int(dmy_match.group(2)), dmy_match.group(3)
                if 1 <= month <= 12 and 1 <= day <= 31:
                    report_date = f"{year}-{month:02d}-{day:02d}"
            if not report_date:
                d_mon_y = re.search(
                    r"\b(\d{1,2})[\s\-/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s,\-/]+(20\d{2})\b",
                    text,
                    re.IGNORECASE
                )
                if d_mon_y:
                    day = int(d_mon_y.group(1))
                    mon = month_map.get(d_mon_y.group(2).lower()[:4], month_map.get(d_mon_y.group(2).lower()[:3]))
                    year = d_mon_y.group(3)
                    if mon and 1 <= day <= 31:
                        report_date = f"{year}-{mon}-{day:02d}"
            if not report_date:
                mon_d_y = re.search(
                    r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s\-]+(\d{1,2}),?\s+(20\d{2})\b",
                    text,
                    re.IGNORECASE
                )
                if mon_d_y:
                    mon = month_map.get(mon_d_y.group(1).lower()[:4], month_map.get(mon_d_y.group(1).lower()[:3]))
                    day = int(mon_d_y.group(2))
                    year = mon_d_y.group(3)
                    if mon and 1 <= day <= 31:
                        report_date = f"{year}-{mon}-{day:02d}"

        return {
            "lab_name": lab_name,
            "report_date": report_date
        }

    @classmethod
    def _extract_with_gemini_vision(cls, file_path: str, ext: str) -> Tuple[Optional[bool], Optional[str], List[Dict[str, Any]], Dict[str, Any]]:
        """
        Uses Gemini multimodal vision/PDF OCR when a Scanned PDF, JPG, PNG,
        or complex multi-column PDF yields fewer than 2 text-layer parameters.
        Prefers the local Node Gemini sidecar (127.0.0.1:8002) and falls back to Python google-genai.
        Strictly validates document authenticity and never fabricates missing reference ranges.
        """
        import base64
        import json
        import urllib.request

        mime_map = {
            ".pdf": "application/pdf",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
        }
        mime_type = mime_map.get(ext, "application/pdf")

        try:
            with open(file_path, "rb") as f:
                file_bytes = f.read()
        except Exception:
            return None, None, [], {}

        parsed = None

        # Path A: Gemini sidecar service (Render private network / explicit URL, or localhost in dev)
        from app.core.config import settings as _settings
        sidecar_base = (_settings.GEMINI_SIDECAR_URL or os.environ.get("GEMINI_SIDECAR_URL") or "").strip().rstrip("/")
        if sidecar_base and not sidecar_base.startswith(("http://", "https://")):
            sidecar_base = f"http://{sidecar_base}"
        if not sidecar_base and not _settings.is_production:
            sidecar_port = os.environ.get("GEMINI_SERVER_PORT", "8002")
            sidecar_base = f"http://127.0.0.1:{sidecar_port}"
        if sidecar_base:
            try:
                payload = json.dumps({
                    "fileBase64": base64.b64encode(file_bytes).decode("ascii"),
                    "mimeType": mime_type,
                    "filename": os.path.basename(file_path),
                }).encode("utf-8")
                headers = {"Content-Type": "application/json"}
                sidecar_secret = (_settings.GEMINI_SIDECAR_SECRET or os.environ.get("GEMINI_SIDECAR_SECRET") or "").strip()
                if sidecar_secret:
                    headers["X-Sidecar-Secret"] = sidecar_secret
                req = urllib.request.Request(
                    f"{sidecar_base}/api/gemini/extract-report",
                    data=payload,
                    headers=headers,
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=45) as resp:
                    if resp.status == 200:
                        parsed = json.loads(resp.read().decode("utf-8"))
            except Exception:
                parsed = None

        # Path B: Python google-genai SDK fallback
        if parsed is None:
            api_key = (_settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY") or "").strip()
            if not api_key:
                return None, None, [], {}
            try:
                from google import genai
                from google.genai import types

                client = genai.Client(api_key=api_key)
                prompt = (
                    "You are a strict Clinical Pathology OCR & Document Authenticity Engine.\n"
                    "1. First, determine if this document/image is an authentic medical laboratory report.\n"
                    "   - If it is a Resume/CV, Academic Marksheet/Transcript, Invoice/Receipt, Random Photo, Landscape, Selfie, or Unrelated Document, set is_medical_report=false and provide a clear rejection_reason.\n"
                    "2. If it IS a medical laboratory report, extract ONLY the laboratory test parameters actually printed on the document.\n"
                    "   - NEVER invent or guess missing values or reference ranges. If a reference range is not printed for a test, set reference_range_raw to null.\n"
                    "Return strict JSON matching this schema:\n"
                    "{\n"
                    '  "is_medical_report": boolean,\n'
                    '  "rejection_reason": string or null,\n'
                    '  "lab_name": string or null,\n'
                    '  "report_date": "YYYY-MM-DD" or null,\n'
                    '  "extracted_text_summary": string,\n'
                    '  "parameters": [\n'
                    "    {\n"
                    '      "test_name": string,\n'
                    '      "raw_value": string,\n'
                    '      "unit": string or null,\n'
                    '      "reference_range_raw": string or null,\n'
                    '      "raw_text": string,\n'
                    '      "ocr_confidence": number\n'
                    "    }\n"
                    "  ]\n"
                    "}"
                )

                response = client.models.generate_content(
                    model="gemini-2.5-flash",
                    contents=[
                        types.Part.from_bytes(data=file_bytes, mime_type=mime_type),
                        prompt,
                    ],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )
                raw_json = (response.text or "").strip()
                if raw_json:
                    parsed = json.loads(raw_json)
            except Exception:
                return None, None, [], {}

        if not isinstance(parsed, dict):
            return None, None, [], {}

        try:
            if not parsed.get("is_medical_report"):
                reason = parsed.get("rejection_reason") or "Authenticity Gate Rejected: Uploaded file is not a recognizable medical laboratory report."
                return False, reason, [], {}

            params_out: List[Dict[str, Any]] = []
            y_offset = 0.14
            for item in parsed.get("parameters") or []:
                test_name = (item.get("test_name") or "").strip()
                val_str = str(item.get("raw_value") or "").strip()
                if not test_name or not val_str:
                    continue
                unit = (item.get("unit") or "").strip() or None
                ref_range = (item.get("reference_range_raw") or "").strip() or None
                raw_line = (item.get("raw_text") or f"{test_name} {val_str} {unit or ''} {ref_range or ''}").strip()

                try:
                    num_val = float(re.sub(r"[^\d\.\-]", "", val_str))
                except ValueError:
                    num_val = None

                low_dec, high_dec, _ = DeterministicClassificationEngine.parse_range_string(ref_range) if ref_range else (None, None, None)
                low_val = float(low_dec) if low_dec is not None else None
                high_val = float(high_dec) if high_dec is not None else None

                canon = MedicalKnowledgeService.find_canonical_code(test_name)
                conf = float(item.get("ocr_confidence") or 0.92)
                needs_review = conf < 0.85 or not ref_range or (low_val is None and high_val is None)

                class_res = DeterministicClassificationEngine.classify(
                    test_name=test_name,
                    numeric_value=num_val,
                    raw_value=val_str,
                    unit=unit,
                    range_low=low_val,
                    range_high=high_val,
                    reference_range_raw=ref_range,
                )

                params_out.append({
                    "test_name": test_name,
                    "canonical_code": canon,
                    "raw_text": raw_line,
                    "raw_value": val_str,
                    "numeric_value": num_val,
                    "unit": unit,
                    "reference_range_raw": ref_range,
                    "range_low": low_val,
                    "range_high": high_val,
                    "ocr_confidence": round(conf, 2),
                    "page_number": 1,
                    "bounding_box": {
                        "x0": 0.08,
                        "y0": round(min(y_offset, 0.90), 2),
                        "x1": 0.92,
                        "y1": round(min(y_offset + 0.05, 0.95), 2),
                    },
                    "verification_status": "needs_review" if needs_review else "auto_extracted",
                    "classification_status": class_res["status"],
                    "classification_reason": class_res["reason"],
                    "rule_engine_version": class_res["rule_version"],
                })
                y_offset += 0.05

            meta_out = {
                "lab_name": parsed.get("lab_name"),
                "report_date": parsed.get("report_date"),
                "extracted_text_preview": parsed.get("extracted_text_summary") or "\n".join(p["raw_text"] for p in params_out),
            }
            return True, "Authentic medical report decoded via OCR", params_out, meta_out
        except Exception:
            return None, None, [], {}

    @classmethod
    def extract_document(cls, file_path: str, filename: str = "") -> Tuple[bool, str, List[Dict[str, Any]], Dict[str, Any]]:
        """
        Full extraction and authenticity verification pipeline for PDF, Scanned PDF, JPG, and PNG.
        Returns (is_authentic, message, parameters, metadata).
        """
        ext = os.path.splitext(file_path)[1].lower()
        full_text = ""
        extracted_parameters: List[Dict[str, Any]] = []

        pdf_read_error: Optional[str] = None
        gem_meta_override: Dict[str, Any] = {}

        if ext == ".pdf":
            try:
                reader = PdfReader(file_path)
                # Many diagnostic lab PDFs use owner-password restrictions with an empty user password
                if reader.is_encrypted:
                    try:
                        reader.decrypt("")
                    except Exception:
                        pass
                for idx, page in enumerate(reader.pages):
                    plain_text = ""
                    try:
                        plain_text = page.extract_text() or ""
                    except Exception:
                        plain_text = ""
                    layout_text = ""
                    try:
                        layout_text = page.extract_text(extraction_mode="layout") or ""
                    except Exception:
                        layout_text = ""

                    # Prefer layout text when it yields more rows, otherwise standard extraction
                    page_params_plain = cls._parse_text_lines(plain_text, page_number=idx + 1)
                    page_params_layout = cls._parse_text_lines(layout_text, page_number=idx + 1) if layout_text else []
                    chosen_params = page_params_layout if len(page_params_layout) > len(page_params_plain) else page_params_plain
                    chosen_text = layout_text if len(page_params_layout) > len(page_params_plain) else plain_text
                    full_text += f"\n--- Page {idx+1} ---\n" + (chosen_text or plain_text)
                    extracted_parameters.extend(chosen_params)
            except Exception as exc:
                # Defer returning error so multimodal Gemini PDF OCR can still decode complex/protected lab PDFs
                pdf_read_error = str(exc)
        elif ext in [".jpg", ".jpeg", ".png"]:
            # Inspect image dimensions & embedded text/EXIF metadata or OCR text chunks
            try:
                from PIL import Image
                with Image.open(file_path) as img:
                    width, height = img.size
                    if width < 100 or height < 100:
                        return False, "Random or low-resolution thumbnail image rejected. Image dimensions are too small for a readable laboratory report.", [], {}
                    info_text = " ".join(str(v) for v in img.info.values() if isinstance(v, (str, bytes)))
                    full_text = info_text
                # Also check printable ASCII lines embedded in scan if any
                with open(file_path, "rb") as f:
                    raw_bytes = f.read()
                ascii_chunks = [m.decode("ascii", errors="ignore") for m in re.findall(b"[ -~]{8,120}", raw_bytes)]
                full_text = full_text + "\n" + "\n".join(ascii_chunks)
                extracted_parameters = cls._parse_text_lines(full_text, page_number=1)
            except Exception:
                return False, "Corrupted or unreadable image file.", [], {}

        # First check if extracted text explicitly matches a Resume, Marksheet, or Invoice
        if full_text and len(full_text.strip()) >= 15:
            is_auth_text, auth_reason_text = cls.validate_text_authenticity(full_text, filename or os.path.basename(file_path))
            if not is_auth_text and "Authenticity Gate Rejected:" in auth_reason_text and ("Resume" in auth_reason_text or "Marksheet" in auth_reason_text or "invoice" in auth_reason_text):
                return False, auth_reason_text, [], {}

        # If Scanned PDF, JPG/PNG image, or complex multi-column lab PDF yielded <2 parameters via regex, run multimodal Gemini OCR
        if len(extracted_parameters) < 2:
            gem_ok, gem_reason, gem_params, gem_meta = cls._extract_with_gemini_vision(file_path, ext)
            if gem_ok is False and gem_reason:
                return False, gem_reason, [], {}
            if gem_ok is True and gem_params and len(gem_params) > len(extracted_parameters):
                extracted_parameters = gem_params
                gem_meta_override = gem_meta or {}
                if gem_meta.get("extracted_text_preview"):
                    full_text = gem_meta["extracted_text_preview"]

        if not extracted_parameters and pdf_read_error:
            return False, f"Corrupted or unreadable PDF structure: {pdf_read_error}", [], {}

        # Validate authenticity of text if still no parameters
        is_auth, auth_reason = cls.validate_text_authenticity(full_text, filename or os.path.basename(file_path))
        if not is_auth and not extracted_parameters:
            return False, auth_reason, [], {}

        if not extracted_parameters:
            return (
                False,
                "Authenticity Gate Rejected: No recognizable medical test parameters, numerical values, or reference ranges could be extracted from this file. LabLens never fabricates missing data.",
                [],
                {}
            )

        # Post-process duplicates and panel categories
        seen_keys: Dict[str, int] = {}
        panels_seen = set()
        for param in extracted_parameters:
            key = (param.get("canonical_code") or param["test_name"].strip().lower())
            seen_keys[key] = seen_keys.get(key, 0) + 1
            if seen_keys[key] > 1:
                param["is_duplicate"] = True
                param["verification_status"] = "needs_review"
                param["ocr_confidence"] = min(float(param.get("ocr_confidence", 0.85)), 0.75)
            else:
                param["is_duplicate"] = False

            canon = param.get("canonical_code")
            panel = cls.PANEL_MAP.get(canon or "", "General Clinical Pathology")
            param["section_panel"] = panel
            panels_seen.add(panel)

        meta = cls.extract_metadata_from_text(full_text)
        if not meta.get("lab_name") and gem_meta_override.get("lab_name"):
            meta["lab_name"] = gem_meta_override["lab_name"]
        if not meta.get("report_date") and gem_meta_override.get("report_date"):
            meta["report_date"] = gem_meta_override["report_date"]
        meta["panel_category"] = ", ".join(sorted(panels_seen)) if panels_seen else "Clinical Pathology"
        meta["extracted_text_preview"] = full_text.strip()[:1200]

        return True, "Authentic medical report decoded", extracted_parameters, meta

    @classmethod
    def _stitch_multiline_rows(cls, lines: List[str]) -> List[str]:
        """
        Reconstructs PDF table rows when pypdf splits columns across consecutive lines, e.g.:
          Hemoglobin
          13.4 g/dL
          12.0 - 15.5
        or:
          Hemoglobin
          13.4
          g/dL
          12.0 - 15.5
        """
        stitched: List[str] = []
        cleaned = [ln.strip() for ln in lines if ln and ln.strip()]
        num_only_re = re.compile(r"^[<>≤≥]?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:H|L|High|Low|\*|↑|↓))?$", re.IGNORECASE)
        val_unit_re = re.compile(
            r"^[<>≤≥]?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:H|L|High|Low|\*|↑|↓))?\s+[A-Za-z%µμ][A-Za-z0-9\/\^\.\-%µμ\s]{0,18}$",
            re.IGNORECASE,
        )
        unit_only_re = re.compile(
            r"^(?:g\/dL|gm\/dL|mg\/dL|mg\/L|g\/L|10\^3\/[uµμ]L|10\^6\/[uµμ]L|cells\/cu\.?mm|lakhs\/cu\.?mm|million\/(?:cu\.?mm|[uµμ]L)|U\/L|IU\/L|IU\/mL|[uµμ]IU\/mL|mIU\/L|mIU\/mL|ng\/mL|ng\/dL|pg\/mL|ug\/dL|µg\/dL|mmol\/L|mEq\/L|%|fL|pg|mm\/hr|sec)$",
            re.IGNORECASE,
        )
        range_only_re = re.compile(
            r"^(?:\(?\s*(?:Ref|Normal|Desirable|Optimal)?\s*[:\-]?\s*)?(?:\d[\d,]*(?:\.\d+)?\s*(?:-|–|—|to)\s*\d[\d,]*(?:\.\d+)?|(?:<=|<|≤|>=|>|≥|up\s*to|upto|less\s+than|greater\s+than)\s*\d[\d,]*(?:\.\d+)?)\s*\)?$",
            re.IGNORECASE,
        )
        label_only_re = re.compile(r"^[A-Za-z][A-Za-z0-9\s\(\)\-\/\.,]{1,50}$")

        i = 0
        n = len(cleaned)
        while i < n:
            cur = cleaned[i]
            # 4-line split: Name / Value / Unit / Range
            if (
                i + 3 < n
                and label_only_re.match(cur)
                and not re.search(r"\d\s*[-–—]\s*\d", cur)
                and num_only_re.match(cleaned[i + 1])
                and unit_only_re.match(cleaned[i + 2])
                and range_only_re.match(cleaned[i + 3])
            ):
                stitched.append(f"{cur} {cleaned[i + 1]} {cleaned[i + 2]} {cleaned[i + 3]}")
                i += 4
                continue

            # 3-line split: Name / Value Unit / Range
            if (
                i + 2 < n
                and label_only_re.match(cur)
                and val_unit_re.match(cleaned[i + 1])
                and range_only_re.match(cleaned[i + 2])
            ):
                stitched.append(f"{cur} {cleaned[i + 1]} {cleaned[i + 2]}")
                i += 3
                continue

            # 3-line split without range: Name / Value / Unit
            if (
                i + 2 < n
                and label_only_re.match(cur)
                and num_only_re.match(cleaned[i + 1])
                and unit_only_re.match(cleaned[i + 2])
            ):
                stitched.append(f"{cur} {cleaned[i + 1]} {cleaned[i + 2]}")
                i += 3
                continue

            # 2-line split: Name Value Unit / Range
            if (
                i + 1 < n
                and range_only_re.match(cleaned[i + 1])
                and re.search(r"\d", cur)
                and not range_only_re.match(cur)
            ):
                stitched.append(f"{cur} {cleaned[i + 1]}")
                i += 2
                continue

            stitched.append(cur)
            i += 1
        return stitched

    @classmethod
    def _parse_text_lines(cls, text: str, page_number: int = 1) -> List[Dict[str, Any]]:
        parameters = []
        raw_lines = text.split("\n")
        # Evaluate raw lines plus stitched multi-line candidates (avoiding duplicates)
        stitched_lines = cls._stitch_multiline_rows(raw_lines)
        candidate_lines = list(dict.fromkeys([ln.strip() for ln in raw_lines if ln.strip()] + stitched_lines))

        # Comprehensive unit token covering Indian & global lab reports
        unit_pat = (
            r"(?:10\^[369]\/[uµμ]L|cells\/cu\.?\s*mm|lakhs\/cu\.?\s*mm|million\/(?:cu\.?\s*mm|[uµμ]L)|"
            r"gm?\/dL|mg\/dL|mg\/L|g\/L|U\/L|IU\/L|IU\/mL|[uµμm]IU\/m?L|ng\/mL|ng\/dL|pg\/mL|[uµμ]g\/dL|"
            r"mmol\/L|mEq\/L|mm\/hr|sec|fL|pg|%|/cumm|[A-Za-z][A-Za-z0-9\/\^\.%µμ]{0,14})"
        )
        val_pat = r"([<>≤≥]?\s*\d[\d,]*(?:\.\d+)?)"
        flag_pat = r"(?:\s+(?:H|L|High|Low|Borderline|\*|↑|↓))?"
        range_pat = (
            r"(\(?\s*(?:(?:Ref(?:erence)?|Normal|Desirable|Optimal|Adult|Male|Female)\s*[:\-]?\s*)?"
            r"(?:\d[\d,]*(?:\.\d+)?\s*(?:-|–|—|to)\s*\d[\d,]*(?:\.\d+)?|"
            r"(?:<=|<|≤|>=|>|≥|up\s*to|upto|less\s+than|greater\s+than|below|above)\s*\d[\d,]*(?:\.\d+)?)\s*\)?)"
        )

        # Pattern 1: Standard Lab Tabular Format (supports commas, H/L flags, natural ranges)
        # e.g. "Hemoglobin 13.4 g/dL 12.0 - 15.5", "LDL Cholesterol 142 H mg/dL Up to 100", "Platelet Count 2,45,000 cells/cu.mm 1,50,000 - 4,50,000"
        pattern_tabular = re.compile(
            rf"^\s*([A-Za-z][A-Za-z0-9\s\(\)\-\/\.,]{{1,55}}?)\s+{val_pat}{flag_pat}\s+({unit_pat})\s+{range_pat}\s*$",
            re.IGNORECASE
        )

        # Pattern 1b: Value + Range + Unit order (some Indian labs print: Test | Result | Ref Range | Unit)
        pattern_val_range_unit = re.compile(
            rf"^\s*([A-Za-z][A-Za-z0-9\s\(\)\-\/\.,]{{1,55}}?)\s+{val_pat}{flag_pat}\s+{range_pat}\s+({unit_pat})\s*$",
            re.IGNORECASE
        )

        # Pattern 2: Pipe or Colon Delimited Lab Format
        # e.g. "Serum Creatinine | 0.95 | mg/dL | 0.70 - 1.30" or "TSH : 3.20 uIU/mL (Ref: 0.40 - 4.50)"
        pattern_delimited = re.compile(
            rf"^\s*([A-Za-z][A-Za-z0-9\s\(\)\-\/\.,]{{1,55}}?)\s*[\|\:]\s*{val_pat}{flag_pat}\s*[\|\s]\s*({unit_pat})\s*(?:[\|]?\s*{range_pat})?\s*$",
            re.IGNORECASE
        )

        # Pattern 3: Missing Printed Reference Range (Requires User Verification)
        strict_unit_pat = (
            r"(?:10\^[369]\/[uµμ]L|cells\/cu\.?\s*mm|lakhs\/cu\.?\s*mm|million\/(?:cu\.?\s*mm|[uµμ]L)|"
            r"gm?\/dL|mg\/dL|mg\/L|g\/L|U\/L|IU\/L|IU\/mL|[uµμm]IU\/m?L|ng\/mL|ng\/dL|pg\/mL|[uµμ]g\/dL|"
            r"mmol\/L|mEq\/L|mm\/hr|fL|pg|%)"
        )
        pattern_no_range = re.compile(
            rf"^\s*([A-Za-z][A-Za-z0-9\s\(\)\-\/]{{2,50}}?)\s+{val_pat}{flag_pat}\s+({strict_unit_pat})\s*$",
            re.IGNORECASE
        )

        ignored_headers = {
            "investigation", "test name", "parameter", "result", "value",
            "unit", "units", "reference range", "biological reference interval",
            "page", "date", "patient name", "age", "gender", "sample collection date",
            "report date", "collected on", "reported on", "method", "specimen"
        }

        seen_fingerprints = set()
        y_offset = 0.14
        for line_str in candidate_lines:
            if not line_str or len(line_str) < 5:
                continue

            matched = None
            m1 = pattern_tabular.match(line_str)
            if m1:
                matched = (m1.group(1), m1.group(2), m1.group(3), m1.group(4))
            else:
                m1b = pattern_val_range_unit.match(line_str)
                if m1b:
                    matched = (m1b.group(1), m1b.group(2), m1b.group(4), m1b.group(3))
                else:
                    m2 = pattern_delimited.match(line_str)
                    if m2:
                        matched = (m2.group(1), m2.group(2), m2.group(3), m2.group(4))
                    else:
                        m3 = pattern_no_range.match(line_str)
                        if m3:
                            matched = (m3.group(1), m3.group(2), m3.group(3), None)

            if not matched:
                continue

            test_name = re.sub(r"\s{2,}", " ", matched[0].strip(" -:|•"))
            if test_name.lower() in ignored_headers or len(test_name) < 2:
                continue
            # Skip non-analyte metadata lines (e.g. "Age 34 Years", "Page 1 of 2")
            if re.match(r"^(?:age|page|phone|mobile|pin|zip|id|uhid|lab\s+no|ref\s+by)\b", test_name, re.IGNORECASE):
                continue

            val_str = matched[1].strip()
            unit = re.sub(r"\s+", " ", matched[2].strip()) if matched[2] else None
            ref_range = re.sub(r"\s+", " ", matched[3].strip()) if matched[3] and matched[3].strip() else None

            # Normalize comma-formatted numbers (e.g., "2,45,000" -> 245000.0)
            cleaned_num = re.sub(r"[<>≤≥,\s]", "", val_str)
            try:
                num_val = float(cleaned_num)
            except ValueError:
                num_val = None

            fingerprint = (test_name.lower(), cleaned_num, (unit or "").lower(), (ref_range or "").lower())
            if fingerprint in seen_fingerprints:
                continue
            seen_fingerprints.add(fingerprint)

            low_dec, high_dec, _ = DeterministicClassificationEngine.parse_range_string(ref_range) if ref_range else (None, None, None)
            low_val = float(low_dec) if low_dec is not None else None
            high_val = float(high_dec) if high_dec is not None else None

            canon = MedicalKnowledgeService.find_canonical_code(test_name)

            # Calculate OCR confidence based on completeness and decimal sanity
            confidence = 0.97
            needs_review = False
            if not ref_range or (low_val is None and high_val is None):
                confidence = 0.74
                needs_review = True
            if canon in ["CBC_HEMOGLOBIN", "KIDNEY_CREATININE", "THYROID_TSH"] and num_val and num_val > 50 and "." not in cleaned_num:
                confidence = 0.65
                needs_review = True

            class_res = DeterministicClassificationEngine.classify(
                test_name=test_name,
                numeric_value=num_val,
                raw_value=cleaned_num,
                unit=unit,
                range_low=low_val,
                range_high=high_val,
                reference_range_raw=ref_range
            )

            parameters.append({
                "test_name": test_name,
                "canonical_code": canon,
                "raw_text": line_str,
                "raw_value": val_str,
                "numeric_value": num_val,
                "unit": unit,
                "reference_range_raw": ref_range,
                "range_low": low_val,
                "range_high": high_val,
                "ocr_confidence": confidence,
                "page_number": page_number,
                "bounding_box": {
                    "x0": 0.08,
                    "y0": round(min(y_offset, 0.90), 2),
                    "x1": 0.92,
                    "y1": round(min(y_offset + 0.05, 0.95), 2)
                },
                "verification_status": "needs_review" if needs_review else "auto_extracted",
                "classification_status": class_res["status"],
                "classification_reason": class_res["reason"],
                "rule_engine_version": class_res["rule_version"]
            })
            y_offset += 0.05

        return parameters

    @classmethod
    def generate_sample_clinical_pdf(cls, sample_type: str = "comprehensive") -> Tuple[str, bytes]:
        """
        Generates an authentic, text-searchable PDF laboratory report using ReportLab
        so users can test PDF extraction, verification, and longitudinal comparison.
        """
        from reportlab.lib.pagesizes import letter
        from reportlab.pdfgen import canvas

        buffer = io.BytesIO()
        c = canvas.Canvas(buffer, pagesize=letter)
        c.setFont("Helvetica-Bold", 14)

        if sample_type == "imperfect":
            filename = "City_Diagnostics_Scan_Needs_Review.pdf"
            c.drawString(50, 750, "Laboratory: City Diagnostic Clinic")
            c.setFont("Helvetica", 11)
            c.drawString(50, 732, "Sample Collection Date: 2026-02-18")
            c.drawString(50, 714, "Patient Report: Hematology & Metabolic Panel")
            lines = [
                "Hemoglobin 134 g/dL 12.0 - 15.5",
                "Platelet Count 210 10^3/uL",
                "Fasting Blood Glucose 118 mg/dL 70 - 99",
                "Serum Creatinine 0.98 mg/dL 0.70 - 1.30",
                "TSH 4.85 uIU/mL 0.40 - 4.50",
            ]
        elif sample_type == "baseline":
            filename = "Dr_Lal_PathLabs_Prior_Baseline_2025.pdf"
            c.drawString(50, 750, "Laboratory: Dr. Lal PathLabs")
            c.setFont("Helvetica", 11)
            c.drawString(50, 732, "Sample Collection Date: 2025-11-15")
            c.drawString(50, 714, "Comprehensive Master Health Checkup (CBC, LFT, KFT, Lipid, Thyroid, Vitamin)")
            lines = [
                "Hemoglobin 12.6 g/dL 12.0 - 15.5",
                "Total WBC Count 6.8 10^3/uL 4.0 - 10.0",
                "Platelet Count 225 10^3/uL 150 - 450",
                "Fasting Blood Glucose 124 mg/dL 70 - 99",
                "HbA1c 6.3 % 4.0 - 5.6",
                "Total Cholesterol 228 mg/dL < 200",
                "Triglycerides 175 mg/dL < 150",
                "HDL Cholesterol 42 mg/dL 40 - 60",
                "LDL Cholesterol 142 mg/dL < 100",
                "Serum Creatinine 0.92 mg/dL 0.70 - 1.30",
                "Blood Urea 28 mg/dL 15 - 40",
                "Uric Acid 6.1 mg/dL 3.5 - 7.2",
                "SGPT (ALT) 48 U/L 10 - 40",
                "SGOT (AST) 36 U/L 10 - 40",
                "Total Bilirubin 0.85 mg/dL 0.20 - 1.20",
                "TSH 5.10 uIU/mL 0.40 - 4.50",
                "Vitamin D 18.4 ng/mL 30.0 - 100.0",
                "Vitamin B12 245 pg/mL 211 - 911",
            ]
        else:
            filename = "Metropolis_Comprehensive_Pathology_2026.pdf"
            c.drawString(50, 750, "Laboratory: Metropolis Healthcare Ltd")
            c.setFont("Helvetica", 11)
            c.drawString(50, 732, "Sample Collection Date: 2026-03-01")
            c.drawString(50, 714, "Comprehensive Clinical Pathology Report (CBC, LFT, KFT, Lipid, Thyroid, HbA1c, Vitamins)")
            lines = [
                "Hemoglobin 13.8 g/dL 12.0 - 15.5",
                "Total WBC Count 7.2 10^3/uL 4.0 - 10.0",
                "Platelet Count 248 10^3/uL 150 - 450",
                "Fasting Blood Glucose 108 mg/dL 70 - 99",
                "HbA1c 5.8 % 4.0 - 5.6",
                "Total Cholesterol 206 mg/dL < 200",
                "Triglycerides 142 mg/dL < 150",
                "HDL Cholesterol 48 mg/dL 40 - 60",
                "LDL Cholesterol 118 mg/dL < 100",
                "Serum Creatinine 0.89 mg/dL 0.70 - 1.30",
                "Blood Urea 24 mg/dL 15 - 40",
                "Uric Acid 5.8 mg/dL 3.5 - 7.2",
                "SGPT (ALT) 34 U/L 10 - 40",
                "SGOT (AST) 29 U/L 10 - 40",
                "Total Bilirubin 0.78 mg/dL 0.20 - 1.20",
                "TSH 3.20 uIU/mL 0.40 - 4.50",
                "Vitamin D 32.5 ng/mL 30.0 - 100.0",
                "Vitamin B12 380 pg/mL 211 - 911",
            ]

        y = 680
        c.setFont("Helvetica", 10)
        for line in lines:
            c.drawString(50, y, line)
            y -= 20

        c.save()
        buffer.seek(0)
        return filename, buffer.getvalue()
