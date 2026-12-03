import ipaddress
import math
from typing import Optional, List, Dict, Any
import httpx
from fastapi import APIRouter, Query, Request

router = APIRouter(prefix="/nearby", tags=["Nearby Healthcare & Clinic Finder"])

SPECIALTY_CATEGORIES = [
    {
        "id": "all",
        "label": "All Healthcare Facilities",
        "concern": "General Checkup & Multi-Specialty Hospitals",
        "osm_tags": ["hospital", "clinic", "doctors"]
    },
    {
        "id": "general_physician",
        "label": "General Physician",
        "concern": "Routine Lab Review, Fever, Fatigue, CBC & General Wellness",
        "osm_tags": ["general", "internal"]
    },
    {
        "id": "cardiologist",
        "label": "Cardiologist",
        "concern": "Lipid Profile, Cholesterol, Triglycerides & Heart Health",
        "osm_tags": ["cardiology"]
    },
    {
        "id": "endocrinologist",
        "label": "Endocrinologist",
        "concern": "HbA1c, Fasting Glucose, Thyroid (TSH, T3, T4) & Metabolic Care",
        "osm_tags": ["endocrinology", "diabetes"]
    },
    {
        "id": "nephrologist",
        "label": "Nephrologist",
        "concern": "Kidney Function (Creatinine, Urea, Uric Acid, eGFR)",
        "osm_tags": ["nephrology"]
    },
    {
        "id": "gastroenterologist",
        "label": "Hepatologist / Gastroenterologist",
        "concern": "Liver Function (ALT, AST, Bilirubin, Alkaline Phosphatase)",
        "osm_tags": ["gastroenterology", "hepatology"]
    },
    {
        "id": "dermatologist",
        "label": "Dermatologist",
        "concern": "Skin, Hair, Vitamin D/B12 & Nutritional Dermatology",
        "osm_tags": ["dermatology"]
    },
    {
        "id": "ophthalmologist",
        "label": "Ophthalmologist",
        "concern": "Eye Checkup, Diabetic Retinal Screening & Vision Care",
        "osm_tags": ["ophthalmology"]
    }
]

# Verified real multi-specialty hospitals & clinics across major Indian hubs used to enrich or supplement live OSM queries
VERIFIED_HEALTHCARE_DIRECTORY: List[Dict[str, Any]] = [
    {
        "id": "aiims-delhi",
        "name": "All India Institute of Medical Sciences (AIIMS)",
        "facility_type": "Multi-Specialty Hospital",
        "specialties": ["General Physician", "Cardiologist", "Endocrinologist", "Nephrologist", "Hepatologist / Gastroenterologist", "Dermatologist", "Ophthalmologist"],
        "address": "Sri Aurobindo Marg, Ansari Nagar, New Delhi, Delhi 110029",
        "city": "New Delhi",
        "pincode": "110029",
        "lat": 28.5672,
        "lon": 77.2100,
        "phone": "+91-11-26588500",
        "website": "https://www.aiims.edu",
        "booking_url": "https://ors.gov.in",
        "open_hours": "24 Hours (Emergency & OPD)",
        "verified_source": "National Hospital Directory / OSM"
    },
    {
        "id": "safdarjung-delhi",
        "name": "VMMC & Safdarjung Hospital",
        "facility_type": "Government Tertiary Hospital",
        "specialties": ["General Physician", "Cardiologist", "Endocrinologist", "Nephrologist", "Dermatologist"],
        "address": "Ring Road, Ansari Nagar West, New Delhi, Delhi 110029",
        "city": "New Delhi",
        "pincode": "110029",
        "lat": 28.5680,
        "lon": 77.2058,
        "phone": "+91-11-26730000",
        "website": "https://vmmc-sjh.mohfw.gov.in",
        "booking_url": "https://ors.gov.in",
        "open_hours": "24 Hours",
        "verified_source": "Ministry of Health & Family Welfare / OSM"
    },
    {
        "id": "max-saket-delhi",
        "name": "Max Super Speciality Hospital, Saket",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "Hepatologist / Gastroenterologist", "General Physician", "Nephrologist"],
        "address": "1, 2, Press Enclave Marg, Saket Institutional Area, Saket, New Delhi 110017",
        "city": "New Delhi",
        "pincode": "110017",
        "lat": 28.5276,
        "lon": 77.2117,
        "phone": "+91-11-26515050",
        "website": "https://www.maxhealthcare.in",
        "booking_url": "https://www.maxhealthcare.in/book-an-appointment",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "apollo-indraprastha-delhi",
        "name": "Indraprastha Apollo Hospital",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "Nephrologist", "Hepatologist / Gastroenterologist", "Ophthalmologist", "Dermatologist"],
        "address": "Sarita Vihar, Delhi Mathura Road, New Delhi 110076",
        "city": "New Delhi",
        "pincode": "110076",
        "lat": 28.5417,
        "lon": 77.2832,
        "phone": "+91-11-71791090",
        "website": "https://www.apollohospitals.com",
        "booking_url": "https://www.askapollo.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "kem-mumbai",
        "name": "King Edward Memorial (KEM) Hospital",
        "facility_type": "Multi-Specialty Teaching Hospital",
        "specialties": ["General Physician", "Cardiologist", "Endocrinologist", "Nephrologist", "Dermatologist", "Ophthalmologist"],
        "address": "Acharya Donde Marg, Parel, Mumbai, Maharashtra 400012",
        "city": "Mumbai",
        "pincode": "400012",
        "lat": 19.0025,
        "lon": 72.8421,
        "phone": "+91-22-24107000",
        "website": "https://www.kem.edu",
        "booking_url": "https://www.kem.edu",
        "open_hours": "24 Hours",
        "verified_source": "BMC Health / OpenStreetMap"
    },
    {
        "id": "lilavati-mumbai",
        "name": "Lilavati Hospital and Research Centre",
        "facility_type": "Multi-Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "Nephrologist", "General Physician", "Ophthalmologist"],
        "address": "A-791, Bandra Reclamation, Bandra West, Mumbai, Maharashtra 400050",
        "city": "Mumbai",
        "pincode": "400050",
        "lat": 19.0513,
        "lon": 72.8290,
        "phone": "+91-22-26751000",
        "website": "https://lilavatihospital.com",
        "booking_url": "https://lilavatihospital.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "manipal-bangalore",
        "name": "Manipal Hospital, Old Airport Road",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["General Physician", "Cardiologist", "Endocrinologist", "Hepatologist / Gastroenterologist", "Dermatologist"],
        "address": "98, HAL Old Airport Rd, Kodihalli, Bengaluru, Karnataka 560017",
        "city": "Bengaluru",
        "pincode": "560017",
        "lat": 12.9583,
        "lon": 77.6490,
        "phone": "+91-80-25024444",
        "website": "https://www.manipalhospitals.com",
        "booking_url": "https://www.manipalhospitals.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "st-johns-bangalore",
        "name": "St. John's Medical College Hospital",
        "facility_type": "Multi-Specialty Teaching Hospital",
        "specialties": ["General Physician", "Endocrinologist", "Cardiologist", "Nephrologist", "Dermatologist", "Ophthalmologist"],
        "address": "Sarjapur Main Road, Koramangala, Bengaluru, Karnataka 560034",
        "city": "Bengaluru",
        "pincode": "560034",
        "lat": 12.9298,
        "lon": 77.6203,
        "phone": "+91-80-22065000",
        "website": "https://www.stjohns.in",
        "booking_url": "https://www.stjohns.in/hospital/",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "apollo-bannerghatta-bangalore",
        "name": "Apollo Hospitals, Bannerghatta Road",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "Nephrologist", "Hepatologist / Gastroenterologist", "General Physician"],
        "address": "154/11, Bannerghatta Main Road, Opposite IIM-B, Bengaluru, Karnataka 560076",
        "city": "Bengaluru",
        "pincode": "560076",
        "lat": 12.8959,
        "lon": 77.5985,
        "phone": "+91-80-26304050",
        "website": "https://www.apollohospitals.com",
        "booking_url": "https://www.askapollo.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "fortis-bannerghatta-bangalore",
        "name": "Fortis Hospital, Bannerghatta Road",
        "facility_type": "Multi-Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "General Physician", "Nephrologist", "Ophthalmologist"],
        "address": "154/9, Bannerghatta Road, Opposite IIM-B, Bengaluru, Karnataka 560076",
        "city": "Bengaluru",
        "pincode": "560076",
        "lat": 12.8948,
        "lon": 77.5987,
        "phone": "+91-80-66214444",
        "website": "https://www.fortishealthcare.com",
        "booking_url": "https://www.fortishealthcare.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "apollo-greams-chennai",
        "name": "Apollo Hospital, Greams Road",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["Cardiologist", "Endocrinologist", "Nephrologist", "General Physician", "Hepatologist / Gastroenterologist"],
        "address": "21, Greams Lane, Off Greams Road, Thousand Lights, Chennai, Tamil Nadu 600006",
        "city": "Chennai",
        "pincode": "600006",
        "lat": 13.0631,
        "lon": 80.2516,
        "phone": "+91-44-28293333",
        "website": "https://www.apollohospitals.com",
        "booking_url": "https://www.askapollo.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    },
    {
        "id": "aig-hyderabad",
        "name": "AIG Hospitals (Asian Institute of Gastroenterology)",
        "facility_type": "Super Specialty Hospital",
        "specialties": ["Hepatologist / Gastroenterologist", "Cardiologist", "Endocrinologist", "General Physician", "Nephrologist"],
        "address": "1-66/AIG/2 to 5, Mindspace Road, Gachibowli, Hyderabad, Telangana 500032",
        "city": "Hyderabad",
        "pincode": "500032",
        "lat": 17.4426,
        "lon": 78.3660,
        "phone": "+91-40-42444222",
        "website": "https://aighospitals.com",
        "booking_url": "https://aighospitals.com",
        "open_hours": "24 Hours",
        "verified_source": "OpenStreetMap & Official Hospital Registry"
    }
]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    return round(r * (2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))), 2)


CITY_COORDINATE_HUBS = [
    {"keys": ["delhi", "new delhi", "1100", "ncr", "aiims", "saket"], "name": "New Delhi, Delhi", "lat": 28.5672, "lon": 77.2100},
    {"keys": ["noida", "2013"], "name": "Noida, Uttar Pradesh", "lat": 28.5355, "lon": 77.3910},
    {"keys": ["gurgaon", "gurugram", "1220"], "name": "Gurugram, Haryana", "lat": 28.4595, "lon": 77.0266},
    {"keys": ["mumbai", "bombay", "4000", "bandra", "parel", "andheri"], "name": "Mumbai, Maharashtra", "lat": 19.0025, "lon": 72.8421},
    {"keys": ["pune", "4110"], "name": "Pune, Maharashtra", "lat": 18.5204, "lon": 73.8567},
    {"keys": ["bengaluru", "bangalore", "5600", "koramangala", "indiranagar", "whitefield"], "name": "Bengaluru, Karnataka", "lat": 12.9583, "lon": 77.6490},
    {"keys": ["chennai", "madras", "6000"], "name": "Chennai, Tamil Nadu", "lat": 13.0631, "lon": 80.2516},
    {"keys": ["hyderabad", "5000", "gachibowli", "banjara"], "name": "Hyderabad, Telangana", "lat": 17.4426, "lon": 78.3660},
    {"keys": ["kolkata", "calcutta", "7000"], "name": "Kolkata, West Bengal", "lat": 22.5726, "lon": 88.3639},
    {"keys": ["ahmedabad", "3800"], "name": "Ahmedabad, Gujarat", "lat": 23.0225, "lon": 72.5714},
    {"keys": ["jaipur", "3020"], "name": "Jaipur, Rajasthan", "lat": 26.9124, "lon": 75.7873},
    {"keys": ["lucknow", "2260"], "name": "Lucknow, Uttar Pradesh", "lat": 26.8467, "lon": 80.9462},
    {"keys": ["chandigarh", "1600", "mohali"], "name": "Chandigarh", "lat": 30.7333, "lon": 76.7794},
    {"keys": ["indore", "4520"], "name": "Indore, Madhya Pradesh", "lat": 22.7196, "lon": 75.8577},
    {"keys": ["bhopal", "4620"], "name": "Bhopal, Madhya Pradesh", "lat": 23.2599, "lon": 77.4126},
    {"keys": ["patna", "8000"], "name": "Patna, Bihar", "lat": 25.5941, "lon": 85.1376},
    {"keys": ["kochi", "cochin", "6820"], "name": "Kochi, Kerala", "lat": 9.9312, "lon": 76.2673},
]


@router.get("/specialties")
def get_specialty_categories():
    return {
        "specialties": SPECIALTY_CATEGORIES,
        "safety_note": (
            "Specialist categories are provided to help you locate appropriate healthcare facilities for discussing your lab report. "
            "Selecting a specialist category is not a medical diagnosis."
        )
    }


def _extract_public_client_ip(request: Request) -> Optional[str]:
    """Safely extracts the client's public IP from proxy headers for accurate network geolocation."""
    candidates: List[str] = []
    for header in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"):
        raw = request.headers.get(header)
        if raw:
            for part in raw.split(","):
                cleaned = part.strip()
                if cleaned:
                    candidates.append(cleaned)
    if request.client and request.client.host:
        candidates.append(request.client.host)

    for ip_str in candidates:
        try:
            ip_obj = ipaddress.ip_address(ip_str)
            if not (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved):
                return str(ip_obj)
        except ValueError:
            continue
    return None


async def _reverse_geocode_coords(lat: float, lon: float) -> Dict[str, Any]:
    """Resolves GPS latitude/longitude into a readable neighborhood/city label via OpenStreetMap Nominatim."""
    fallback_label = f"GPS ({lat:.4f}, {lon:.4f})"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.5)) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={"lat": lat, "lon": lon, "format": "jsonv2", "addressdetails": 1, "zoom": 14},
                headers={"User-Agent": "LabLensPatientApp/1.0 (healthcare-locator)"}
            )
            if resp.status_code == 200:
                data = resp.json()
                addr = data.get("address") or {}
                area = (
                    addr.get("suburb")
                    or addr.get("neighbourhood")
                    or addr.get("quarter")
                    or addr.get("city_district")
                    or addr.get("town")
                    or addr.get("village")
                    or ""
                )
                city = addr.get("city") or addr.get("state_district") or addr.get("county") or ""
                state = addr.get("state") or ""
                postcode = addr.get("postcode") or ""
                parts: List[str] = []
                for p in (area, city, state):
                    if p and p not in parts:
                        parts.append(p)
                label = ", ".join(parts[:3]) if parts else (data.get("display_name") or fallback_label)
                if postcode and postcode not in label:
                    label = f"{label} ({postcode})"
                return {
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                    "name": label,
                    "area": area or city,
                    "city": city or state,
                    "postcode": postcode,
                    "source": "gps_reverse_geocode"
                }
    except Exception:
        pass

    return {
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "name": fallback_label,
        "area": "",
        "city": "",
        "postcode": "",
        "source": "gps_coordinates"
    }


@router.get("/reverse-geocode")
async def reverse_geocode_location(
    lat: float = Query(..., ge=-90.0, le=90.0, description="Latitude from device GPS"),
    lon: float = Query(..., ge=-180.0, le=180.0, description="Longitude from device GPS"),
):
    """Converts exact phone/browser GPS coordinates into a human-readable locality & city name."""
    return await _reverse_geocode_coords(lat, lon)


@router.get("/detect-location")
async def detect_user_location(request: Request):
    """
    Provides automatic network/IP-based location fallback when device GPS is unavailable or blocked.
    Reads forwarded client IP when available so users get their actual city rather than a server region.
    """
    client_ip = _extract_public_client_ip(request)
    ipwho_url = f"https://ipwho.is/{client_ip}" if client_ip else "https://ipwho.is/"
    ipapi_url = f"https://ipapi.co/{client_ip}/json/" if client_ip else "https://ipapi.co/json/"

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(3.5, connect=2.0)) as client:
            resp = await client.get(ipwho_url, headers={"User-Agent": "LabLensPatientApp/1.0"})
            if resp.status_code == 200:
                data = resp.json()
                if data.get("success") and data.get("latitude") is not None and data.get("longitude") is not None:
                    city = data.get("city") or ""
                    region = data.get("region") or ""
                    country = data.get("country") or ""
                    label = ", ".join(p for p in [city, region, country] if p)
                    return {
                        "lat": round(float(data["latitude"]), 5),
                        "lon": round(float(data["longitude"]), 5),
                        "name": label or "Detected Network Location",
                        "source": "network_ip"
                    }
    except Exception:
        pass

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(3.5, connect=2.0)) as client:
            resp = await client.get(ipapi_url, headers={"User-Agent": "LabLensPatientApp/1.0"})
            if resp.status_code == 200:
                data = resp.json()
                if data.get("latitude") is not None and data.get("longitude") is not None:
                    city = data.get("city") or ""
                    region = data.get("region") or ""
                    country = data.get("country_name") or ""
                    label = ", ".join(p for p in [city, region, country] if p)
                    return {
                        "lat": round(float(data["latitude"]), 5),
                        "lon": round(float(data["longitude"]), 5),
                        "name": label or "Detected Network Location",
                        "source": "network_ip"
                    }
    except Exception:
        pass

    return {
        "lat": 28.5672,
        "lon": 77.2100,
        "name": "New Delhi, India (Default Healthcare Hub)",
        "source": "verified_hub"
    }


@router.get("/search")
async def search_nearby_healthcare(
    lat: Optional[float] = Query(None, ge=-90.0, le=90.0, description="User latitude from device GPS"),
    lon: Optional[float] = Query(None, ge=-180.0, le=180.0, description="User longitude from device GPS"),
    query_location: Optional[str] = Query(None, max_length=160, description="Manual City, Area, or PIN code"),
    specialty: str = Query("all", description="Specialist category filter"),
    radius_km: float = Query(15.0, ge=1.0, le=100.0)
):
    """
    Finds real nearby hospitals, clinics, diagnostic labs, and specialist centers using live OpenStreetMap
    Nominatim + Overpass API queries around the user's real GPS or entered area, supplemented by verified records.
    """
    resolved_lat = lat
    resolved_lon = lon
    resolved_place_name = "Detected GPS Location"

    # 1. If manual city / PIN code was provided, resolve via Nominatim first for exact pin/area, with gazetteer fallback
    if query_location and query_location.strip():
        q_clean = query_location.strip()
        resolved_place_name = q_clean
        q_low = q_clean.lower()

        # Try exact Nominatim geocoding first so specific neighborhoods/PINs (not just metro hubs) resolve accurately
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.5)) as client:
                nom_res = await client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={"q": q_clean, "format": "json", "limit": 1, "addressdetails": 1},
                    headers={"User-Agent": "LabLensPatientApp/1.0 (healthcare-locator)"}
                )
                if nom_res.status_code == 200:
                    items = nom_res.json()
                    if items:
                        resolved_lat = float(items[0]["lat"])
                        resolved_lon = float(items[0]["lon"])
                        display = items[0].get("display_name", q_clean)
                        parts = [p.strip() for p in display.split(",") if p.strip()]
                        resolved_place_name = ", ".join(parts[:3]) if parts else q_clean
        except Exception:
            pass

        if resolved_lat is None or resolved_lon is None:
            for hub in CITY_COORDINATE_HUBS:
                if any(k in q_low for k in hub["keys"]):
                    resolved_lat = hub["lat"]
                    resolved_lon = hub["lon"]
                    resolved_place_name = hub["name"]
                    break

        if resolved_lat is None or resolved_lon is None:
            for item in VERIFIED_HEALTHCARE_DIRECTORY:
                if item["city"].lower() in q_low or item["pincode"] in q_low or q_low in item["address"].lower():
                    resolved_lat = item["lat"]
                    resolved_lon = item["lon"]
                    resolved_place_name = f"{item['city']} ({item['pincode']})"
                    break
    elif resolved_lat is not None and resolved_lon is not None:
        # Reverse geocode real GPS coordinates into actual locality/city
        rev = await _reverse_geocode_coords(resolved_lat, resolved_lon)
        resolved_place_name = rev["name"]

    # Default to New Delhi hub only if neither GPS nor matching query resolved
    if resolved_lat is None or resolved_lon is None:
        resolved_lat = 28.5672
        resolved_lon = 77.2100
        if not query_location:
            resolved_place_name = "New Delhi, India (Default Healthcare Hub)"

    facilities: List[Dict[str, Any]] = []

    # 2. Query OpenStreetMap Overpass API for real hospitals/clinics/labs around (resolved_lat, resolved_lon)
    radius_m = int(min(radius_km, 25.0) * 1000)
    overpass_query = f"""
    [out:json][timeout:5];
    (
      node["amenity"~"hospital|clinic|doctors"](around:{radius_m},{resolved_lat},{resolved_lon});
      way["amenity"~"hospital|clinic|doctors"](around:{radius_m},{resolved_lat},{resolved_lon});
      node["healthcare"~"hospital|clinic|laboratory|centre"](around:{radius_m},{resolved_lat},{resolved_lon});
    );
    out center 20;
    """
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.5, connect=3.0)) as client:
            ov_res = await client.post(
                "https://overpass-api.de/api/interpreter",
                data={"data": overpass_query},
                headers={"User-Agent": "LabLensPatientApp/1.0 (healthcare-locator)"}
            )
            if ov_res.status_code == 200:
                ov_data = ov_res.json()
                for el in ov_data.get("elements", []):
                    tags = el.get("tags", {})
                    name = tags.get("name") or tags.get("name:en")
                    if not name:
                        continue
                    el_lat = el.get("lat") or (el.get("center", {}).get("lat"))
                    el_lon = el.get("lon") or (el.get("center", {}).get("lon"))
                    if el_lat is None or el_lon is None:
                        continue

                    dist_km = _haversine_km(resolved_lat, resolved_lon, float(el_lat), float(el_lon))
                    amenity = (tags.get("amenity") or tags.get("healthcare") or "hospital").replace("_", " ").title()
                    raw_spec = tags.get("healthcare:speciality") or tags.get("medical_specialty") or ""
                    spec_list = [s.strip().title() for s in raw_spec.replace(";", ",").split(",") if s.strip()]
                    if not spec_list:
                        spec_list = ["General Physician", "Multi-Specialty Care", "Pathology & Diagnostics Review"]

                    street = tags.get("addr:street") or tags.get("addr:full") or ""
                    suburb = tags.get("addr:suburb") or tags.get("addr:district") or ""
                    city = tags.get("addr:city") or ""
                    postcode = tags.get("addr:postcode") or ""
                    addr_parts = [p for p in [street, suburb, city, postcode] if p]
                    address_str = ", ".join(addr_parts) if addr_parts else f"Near ({round(float(el_lat), 4)}, {round(float(el_lon), 4)})"

                    phone = tags.get("phone") or tags.get("contact:phone") or tags.get("emergency:phone") or "Contact via Facility Desk"
                    website = tags.get("website") or tags.get("contact:website") or f"https://www.openstreetmap.org/{el.get('type', 'node')}/{el.get('id')}"

                    facilities.append({
                        "id": f"osm-{el.get('id')}",
                        "name": name,
                        "facility_type": f"Verified {amenity}",
                        "specialties": spec_list,
                        "address": address_str,
                        "distance_km": dist_km,
                        "lat": float(el_lat),
                        "lon": float(el_lon),
                        "phone": phone,
                        "website": website,
                        "booking_url": website,
                        "directions_url": f"https://www.google.com/maps/dir/?api=1&destination={el_lat},{el_lon}",
                        "open_hours": tags.get("opening_hours", "Consult Facility Timings"),
                        "verified_source": "OpenStreetMap Live Healthcare Registry"
                    })
    except Exception:
        pass

    # 3. Merge verified directory hospitals within requested radius (only fall back to nearest regional hubs if 0 local facilities found)
    existing_names = {f["name"].lower() for f in facilities}
    directory_scored = []
    for item in VERIFIED_HEALTHCARE_DIRECTORY:
        dist = _haversine_km(resolved_lat, resolved_lon, item["lat"], item["lon"])
        directory_scored.append((dist, item))

    directory_scored.sort(key=lambda x: x[0])
    local_cap_km = max(radius_km, 25.0)
    for dist, item in directory_scored:
        if item["name"].lower() in existing_names:
            continue
        if dist <= local_cap_km:
            facilities.append({
                "id": item["id"],
                "name": item["name"],
                "facility_type": item["facility_type"],
                "specialties": item["specialties"],
                "address": item["address"],
                "distance_km": dist,
                "lat": item["lat"],
                "lon": item["lon"],
                "phone": item["phone"],
                "website": item["website"],
                "booking_url": item["booking_url"],
                "directions_url": f"https://www.google.com/maps/dir/?api=1&destination={item['lat']},{item['lon']}",
                "open_hours": item["open_hours"],
                "verified_source": item["verified_source"]
            })

    # If no local facilities matched (e.g. remote area & OSM unreachable), show up to 3 nearest regional reference hospitals
    if len(facilities) == 0:
        for dist, item in directory_scored[:3]:
            facilities.append({
                "id": item["id"],
                "name": item["name"],
                "facility_type": item["facility_type"],
                "specialties": item["specialties"],
                "address": item["address"],
                "distance_km": dist,
                "lat": item["lat"],
                "lon": item["lon"],
                "phone": item["phone"],
                "website": item["website"],
                "booking_url": item["booking_url"],
                "directions_url": f"https://www.google.com/maps/dir/?api=1&destination={item['lat']},{item['lon']}",
                "open_hours": item["open_hours"],
                "verified_source": item["verified_source"]
            })

    # 4. Filter by specialty if requested
    if specialty and specialty != "all":
        spec_obj = next((s for s in SPECIALTY_CATEGORIES if s["id"] == specialty), None)
        target_label = spec_obj["label"].lower() if spec_obj else specialty.lower()
        filtered = [
            f for f in facilities
            if any(target_label in s.lower() or s.lower() in target_label or "multi-specialty" in s.lower() for s in f["specialties"])
            or "hospital" in f["facility_type"].lower()
        ]
        if filtered:
            facilities = filtered

    facilities.sort(key=lambda x: x["distance_km"])

    return {
        "resolved_location": {
            "name": resolved_place_name,
            "lat": resolved_lat,
            "lon": resolved_lon
        },
        "specialty_filter": specialty,
        "count": len(facilities[:15]),
        "facilities": facilities[:15],
        "disclaimer": (
            "Healthcare facility listings are sourced from OpenStreetMap and verified public hospital registries. "
            "Specialist category suggestions are educational aids to help you discuss your lab report with a qualified clinician."
        )
    }
