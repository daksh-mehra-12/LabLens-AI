import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMapsLibrary,
  useMap,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Navigation,
  Phone,
  Globe,
  Clock,
  Search,
  Stethoscope,
  ExternalLink,
  AlertCircle,
  Building2,
  CheckCircle2,
  LocateFixed,
  Sparkles,
  RefreshCw,
  Star,
  Loader2,
  Compass,
} from 'lucide-react';
import { Report } from '../../types';
import { deriveHealthCareContext } from '../../utils/nearbyRecommendations';
import { RichClinicalMessage } from '../../components/RichClinicalMessage';

interface NearbyHealthcareViewProps {
  reports?: Report[];
  activeReport?: Report | null;
}

interface LiveHospitalPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  rating: number | null;
  userRatingCount: number | null;
  phone: string | null;
  website: string | null;
  googleMapsUri: string;
  primaryType: string;
  isOpenNow: boolean | null;
  openHoursSummary: string | null;
}

interface GeoCoords {
  lat: number;
  lng: number;
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

const SPECIALTY_FILTERS: Array<{
  id: string;
  label: string;
  queryTerm: string;
  primaryTypes: string[];
}> = [
  { id: 'all', label: 'Hospitals & Clinics', queryTerm: 'hospital OR medical clinic', primaryTypes: ['hospital', 'doctor', 'medical_lab'] },
  { id: 'cardiology', label: 'Cardiology / Heart', queryTerm: 'cardiology hospital heart specialist', primaryTypes: ['hospital', 'doctor'] },
  { id: 'endocrinology', label: 'Diabetes & Thyroid', queryTerm: 'endocrinologist diabetes thyroid clinic', primaryTypes: ['doctor', 'hospital'] },
  { id: 'nephrology', label: 'Kidney / Nephrology', queryTerm: 'nephrology kidney specialist hospital', primaryTypes: ['hospital', 'doctor'] },
  { id: 'gastroenterology', label: 'Liver / Gastro', queryTerm: 'gastroenterology hepatology liver clinic', primaryTypes: ['hospital', 'doctor'] },
  { id: 'hematology', label: 'Hematology & Blood', queryTerm: 'hematology pathology diagnostic lab', primaryTypes: ['medical_lab', 'hospital'] },
  { id: 'internal_medicine', label: 'Internal Medicine', queryTerm: 'internal medicine physician clinic', primaryTypes: ['doctor', 'hospital'] },
  { id: 'diagnostic_lab', label: 'Diagnostic Labs', queryTerm: 'pathology diagnostic laboratory', primaryTypes: ['medical_lab'] },
];

function computeHaversineKm(a: GeoCoords, b: GeoCoords): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return Number((2 * R * Math.asin(Math.min(1, Math.sqrt(h)))).toFixed(1));
}

function checkQuotaError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  const status = String((err as any)?.status || (err as any)?.code || '');
  if (/OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|QuotaExceeded|OverQuotaMapError|429/i.test(`${msg} ${status}`)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

interface HospitalMarkerPinProps {
  place: LiveHospitalPlace;
  isSelected: boolean;
  onSelect: () => void;
  onCloseInfo: () => void;
}

const HospitalMarkerPin: React.FC<HospitalMarkerPinProps> = ({
  place,
  isSelected,
  onSelect,
  onCloseInfo,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: place.lat, lng: place.lng }}
        title={place.name}
        onClick={onSelect}
        zIndex={isSelected ? 40 : 10}
      >
        <Pin
          background={isSelected ? '#D4D4D8' : '#0EA5E9'}
          borderColor="#ffffff"
          glyphColor="#ffffff"
          scale={isSelected ? 1.2 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onCloseInfo}>
          <div className="max-w-[240px] space-y-1.5 text-xs text-zinc-900 p-0.5">
            <div className="font-extrabold text-sm leading-snug text-zinc-900">{place.name}</div>
            <div className="text-[11px] text-zinc-600 leading-snug">{place.address}</div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              {place.rating !== null && (
                <span className="inline-flex items-center gap-0.5 font-bold text-amber-700">
                  ★ {place.rating.toFixed(1)}
                  {place.userRatingCount ? ` (${place.userRatingCount})` : ''}
                </span>
              )}
              {place.distanceKm !== null && (
                <span className="font-bold text-teal-700">{place.distanceKm} km</span>
              )}
            </div>
            <a
              href={place.googleMapsUri}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 mt-1 px-2.5 py-1 rounded-lg bg-zinc-900 text-white font-bold text-[11px]"
            >
              <span>Open in Google Maps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface NearbyPlacesInnerProps {
  reports: Report[];
  activeReport: Report | null;
}

const NearbyPlacesInner: React.FC<NearbyPlacesInnerProps> = ({ reports, activeReport }) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const healthContext = useMemo(
    () => deriveHealthCareContext(reports, activeReport),
    [reports, activeReport]
  );

  const recommendedSpecialtyId = useMemo(() => {
    if (!healthContext.hasFlaggedMarkers) return 'all';
    const match = SPECIALTY_FILTERS.find((s) => s.id === healthContext.recommendedSpecialtyId);
    return match ? match.id : 'all';
  }, [healthContext]);

  const [selectedSpecialty, setSelectedSpecialty] = useState<string>(recommendedSpecialtyId);
  const [centerCoords, setCenterCoords] = useState<GeoCoords | null>(null);
  const [userGpsCoords, setUserGpsCoords] = useState<GeoCoords | null>(null);
  const [locationLabel, setLocationLabel] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);

  const [geoStatus, setGeoStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied'>('idle');
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  const [places, setPlaces] = useState<LiveHospitalPlace[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [searchingPlaces, setSearchingPlaces] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Gemini Maps Grounding state
  const [mapsAiPrompt, setMapsAiPrompt] = useState<string>('');
  const [mapsAiReply, setMapsAiReply] = useState<string | null>(null);
  const [mapsAiPlaces, setMapsAiPlaces] = useState<Array<{ title: string; uri: string }>>([]);
  const [mapsAiLoading, setMapsAiLoading] = useState<boolean>(false);

  const autoTriggeredRef = useRef(false);

  const mapRawPlaces = useCallback(
    (rawPlaces: any[], refCoords: GeoCoords | null): LiveHospitalPlace[] => {
      const mapped: LiveHospitalPlace[] = [];
      for (const p of rawPlaces || []) {
        const loc = p.location;
        if (!loc) continue;
        const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
        const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const name =
          typeof p.displayName === 'string'
            ? p.displayName
            : p.displayName?.text || 'Healthcare Facility';
        const id = p.id || `${lat}_${lng}_${name}`;
        const distanceKm = refCoords ? computeHaversineKm(refCoords, { lat, lng }) : null;
        const googleMapsUri =
          p.googleMapsURI ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(id)}`;

        const isOpenNow =
          typeof p.regularOpeningHours?.openNow === 'boolean'
            ? p.regularOpeningHours.openNow
            : null;
        const weekdayDesc: string[] = p.regularOpeningHours?.weekdayDescriptions || [];
        const todayIdx = (new Date().getDay() + 6) % 7;
        const openHoursSummary = weekdayDesc[todayIdx] || null;

        mapped.push({
          id,
          name,
          address: p.formattedAddress || 'Address available on Google Maps',
          lat,
          lng,
          distanceKm,
          rating: typeof p.rating === 'number' ? p.rating : null,
          userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
          phone: p.nationalPhoneNumber || null,
          website: p.websiteURI || null,
          googleMapsUri,
          primaryType:
            typeof p.primaryTypeDisplayName === 'string'
              ? p.primaryTypeDisplayName
              : p.primaryTypeDisplayName?.text || 'Healthcare Facility',
          isOpenNow,
          openHoursSummary,
        });
      }

      return mapped.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    },
    []
  );

  // Run live Google Places API (New) search — NEVER pre-default hardcoded hospitals
  const fetchLiveNearbyHospitals = useCallback(
    async (opts: {
      coords?: GeoCoords | null;
      areaText?: string;
      specialtyId?: string;
      radius?: number;
    }) => {
      if (!placesLib) return;
      const spec =
        SPECIALTY_FILTERS.find((s) => s.id === (opts.specialtyId ?? selectedSpecialty)) ||
        SPECIALTY_FILTERS[0];
      const activeCoords = opts.coords !== undefined ? opts.coords : centerCoords;
      const activeRadius = opts.radius ?? radiusMeters;
      const activeAreaText = (opts.areaText ?? '').trim();

      const fields = [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'rating',
        'userRatingCount',
        'nationalPhoneNumber',
        'websiteURI',
        'googleMapsURI',
        'regularOpeningHours',
        'primaryTypeDisplayName',
      ];

      setSearchingPlaces(true);
      setSearchError(null);

      try {
        let rawList: any[] = [];
        let refPoint: GeoCoords | null = activeCoords;

        if (activeAreaText) {
          setLocationLabel(activeAreaText);
          const queryStr = `${spec.queryTerm} near ${activeAreaText}`;
          const searchReq: any = {
            textQuery: queryStr,
            fields,
            maxResultCount: 15,
          };
          if (refPoint) {
            searchReq.locationBias = { center: refPoint, radius: activeRadius };
          }
          const { places: found } = await (placesLib.Place as any).searchByText(searchReq);
          rawList = found || [];
          if (!refPoint && rawList[0]?.location) {
            const loc = rawList[0].location;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              refPoint = { lat, lng };
              setCenterCoords(refPoint);
            }
          }
        } else if (activeCoords) {
          if (spec.id === 'all' || spec.id === 'diagnostic_lab') {
            const { places: found } = await (placesLib.Place as any).searchNearby({
              fields,
              locationRestriction: {
                center: activeCoords,
                radius: activeRadius,
              },
              includedPrimaryTypes: spec.primaryTypes,
              maxResultCount: 15,
              rankPreference:
                (placesLib as any).SearchNearbyRankPreference?.DISTANCE || 'DISTANCE',
            });
            rawList = found || [];
          } else {
            const { places: found } = await (placesLib.Place as any).searchByText({
              textQuery: spec.queryTerm,
              fields,
              locationBias: {
                center: activeCoords,
                radius: activeRadius,
              },
              maxResultCount: 15,
            });
            rawList = found || [];
          }
        } else {
          setSearchingPlaces(false);
          return;
        }

        const liveResults = mapRawPlaces(rawList, refPoint);
        setPlaces(liveResults);
        setSelectedPlaceId(liveResults[0]?.id ?? null);

        if (map && (refPoint || liveResults[0])) {
          const target = refPoint || { lat: liveResults[0].lat, lng: liveResults[0].lng };
          map.panTo(target);
          map.setZoom(activeRadius <= 5000 ? 14 : activeRadius <= 15000 ? 13 : 12);
        }
      } catch (err: any) {
        checkQuotaError(err);
        setSearchError(
          err?.message ||
            'Unable to fetch live Google Maps places right now. Check your network or try searching a city/area name.'
        );
        setPlaces([]);
      } finally {
        setSearchingPlaces(false);
      }
    },
    [placesLib, selectedSpecialty, centerCoords, radiusMeters, mapRawPlaces, map]
  );

  // Automatic browser Geolocation API detection
  const requestBrowserLocation = useCallback(
    (isAuto = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGeoStatus('denied');
        setGeoNotice(
          'Browser GPS is unavailable on this device. Enter your city, neighborhood, or PIN code below to find live hospitals on Google Maps.'
        );
        return;
      }

      setGeoStatus('requesting');
      setGeoNotice(null);

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const coords: GeoCoords = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          setUserGpsCoords(coords);
          setCenterCoords(coords);
          setGeoStatus('granted');
          setGeoNotice(null);

          const resolvedName = `Current GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`;
          setLocationLabel(resolvedName);
          await fetchLiveNearbyHospitals({ coords, areaText: '' });
        },
        (err) => {
          setGeoStatus('denied');
          setGeoNotice(
            err.code === err.PERMISSION_DENIED
              ? isAuto
                ? 'Location permission is blocked in your browser. Click "Use My GPS Location" after allowing location access, or type your city / locality / PIN code below to load real hospitals from Google Maps.'
                : 'Location permission was denied. Allow location access in browser settings or enter your city / neighborhood / PIN code below.'
              : 'Could not acquire live GPS fix right now. Type your city, neighborhood, or PIN code below to search live Google Maps hospitals.'
          );
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    },
    [fetchLiveNearbyHospitals]
  );

  // Auto-detect GPS as soon as Places library loads
  useEffect(() => {
    if (!placesLib || autoTriggeredRef.current) return;
    autoTriggeredRef.current = true;
    requestBrowserLocation(true);
  }, [placesLib, requestBrowserLocation]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setGeoNotice(null);
    await fetchLiveNearbyHospitals({ coords: null, areaText: q });
  };

  const handleSelectSpecialty = async (specId: string) => {
    setSelectedSpecialty(specId);
    if (centerCoords || searchQuery.trim()) {
      await fetchLiveNearbyHospitals({
        coords: userGpsCoords && !searchQuery.trim() ? userGpsCoords : centerCoords,
        areaText: searchQuery.trim(),
        specialtyId: specId,
      });
    }
  };

  const handleAskGeminiMaps = async (customQuery?: string) => {
    const q = (customQuery || mapsAiPrompt).trim();
    if (!q || mapsAiLoading) return;
    setMapsAiLoading(true);
    setMapsAiReply(null);
    setMapsAiPlaces([]);

    try {
      const res = await fetch('/api/gemini/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          latitude: centerCoords?.lat,
          longitude: centerCoords?.lng,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gemini Maps grounding failed.');
      }
      setMapsAiReply(data.reply || '');
      setMapsAiPlaces(Array.isArray(data.places) ? data.places : []);
    } catch (err: any) {
      setMapsAiReply(`Unable to fetch Gemini Maps guidance: ${err?.message || 'Please try again.'}`);
    } finally {
      setMapsAiLoading(false);
    }
  };

  const selectedPlace = places.find((p) => p.id === selectedPlaceId) || null;
  const mapDefaultCenter = centerCoords || { lat: 20.5937, lng: 78.9629 };

  return (
    <div className="space-y-6 pb-12" data-testid="nearby-healthcare-view">
      {/* Header & Live Google Maps Controls */}
      <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] p-6 sm:p-7 shadow-2xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1">
              Live Google Maps Platform · Zero Pre-Default Hospitals
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Nearby Hospitals, Clinics & Specialists
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1 max-w-2xl leading-relaxed">
              Uses real-time Google Maps Places around your live GPS location or searched neighborhood — never pre-loaded fake hospital lists.
            </p>
          </div>

          <button
            type="button"
            onClick={() => requestBrowserLocation(false)}
            disabled={geoStatus === 'requesting'}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap self-start lg:self-auto"
          >
            {geoStatus === 'requesting' ? (
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : userGpsCoords ? (
              <RefreshCw className="w-4 h-4" />
            ) : (
              <LocateFixed className="w-4 h-4" />
            )}
            <span>
              {geoStatus === 'requesting'
                ? 'Detecting Live GPS…'
                : userGpsCoords
                ? 'Refresh My GPS Location'
                : 'Use My GPS Location'}
            </span>
          </button>
        </div>

        {/* Active Location Confirmation */}
        {locationLabel && (
          <div className="p-3 rounded-xl bg-white/[0.05] border border-white/[0.10] text-xs text-zinc-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Showing live Google Maps results near <strong>{locationLabel}</strong>
              </span>
            </div>
            {centerCoords && (
              <span className="font-mono text-[11px] bg-[#141417]/90 px-2 py-0.5 rounded border border-white/[0.10] tabular-nums">
                {centerCoords.lat.toFixed(4)}, {centerCoords.lng.toFixed(4)}
              </span>
            )}
          </div>
        )}

        {geoNotice && (
          <div className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-400/25 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>{geoNotice}</span>
          </div>
        )}

        {/* Search Input + Radius */}
        <form onSubmit={handleManualSearch} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search city, area, or PIN code"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Enter your city, locality, or PIN code (e.g. Koramangala Bengaluru, Sector 18 Noida)…"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 font-medium"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={radiusMeters}
              onChange={(e) => {
                const nextRad = Number(e.target.value);
                setRadiusMeters(nextRad);
                if (centerCoords || searchQuery.trim()) {
                  void fetchLiveNearbyHospitals({
                    coords: centerCoords,
                    areaText: searchQuery.trim(),
                    radius: nextRad,
                  });
                }
              }}
              aria-label="Search radius"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white font-semibold focus:outline-none focus:border-zinc-400"
            >
              <option value={5000}>Within 5 km</option>
              <option value={10000}>Within 10 km</option>
              <option value={20000}>Within 20 km</option>
              <option value={35000}>Within 35 km</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={searchingPlaces || !searchQuery.trim()}
              className="w-full py-2.5 px-4 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-55"
            >
              {searchingPlaces ? 'Searching Google Maps…' : 'Search Live Hospitals'}
            </button>
          </div>
        </form>

        {/* Specialty Filter Pills */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Stethoscope className="w-3.5 h-3.5 text-zinc-300" />
              Care Specialty Filter
            </span>
            {healthContext.hasFlaggedMarkers && (
              <span className="text-zinc-300 font-semibold">
                Matched to {healthContext.flaggedParameters.length} flagged marker(s) in your latest report
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {SPECIALTY_FILTERS.map((spec) => {
              const active = selectedSpecialty === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => void handleSelectSpecialty(spec.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#232329] text-white border-white/[0.18]'
                      : 'bg-white/[0.03] hover:bg-white/[0.08] text-white border-white/[0.10]'
                  }`}
                >
                  {spec.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Google Map + Live Google Places Results */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Interactive Google Map */}
        <div className="lg:col-span-6">
          <div className="bg-[#141417]/90 p-4 rounded-2xl border border-white/[0.09] shadow-2xs sticky top-20 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-zinc-300" />
                Interactive Google Maps View
              </span>
              <span className="text-[10px] font-mono text-zinc-300 bg-white/[0.05] px-2.5 py-0.5 rounded border border-white/[0.10] font-bold tabular-nums">
                {places.length} Live Result{places.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="w-full h-[420px] rounded-xl overflow-hidden border border-white/[0.10] bg-white/[0.05]">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={ATTRIBUTION_IDS}
                defaultCenter={mapDefaultCenter}
                defaultZoom={centerCoords ? 13 : 5}
                gestureHandling="greedy"
                disableDefaultUI={false}
                style={{ width: '100%', height: '100%' }}
              >
                {userGpsCoords && (
                  <AdvancedMarker position={userGpsCoords} title="Your Live Location" zIndex={50}>
                    <Pin background="#DC2626" borderColor="#ffffff" glyphColor="#ffffff" scale={1.05} />
                  </AdvancedMarker>
                )}

                {places.map((place) => (
                  <HospitalMarkerPin
                    key={place.id}
                    place={place}
                    isSelected={selectedPlaceId === place.id}
                    onSelect={() => setSelectedPlaceId(place.id)}
                    onCloseInfo={() => setSelectedPlaceId(null)}
                  />
                ))}
              </GoogleMap>
            </div>

            {selectedPlace && (
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.09] flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase text-zinc-300 font-bold">
                    Selected Hospital {selectedPlace.distanceKm !== null ? `· ${selectedPlace.distanceKm} km away` : ''}
                  </div>
                  <div className="font-bold text-white text-sm truncate">{selectedPlace.name}</div>
                  <div className="text-[11px] text-zinc-400 truncate">{selectedPlace.address}</div>
                </div>
                <a
                  href={selectedPlace.googleMapsUri}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#232329] text-white font-bold text-[11px] flex items-center gap-1 shrink-0 hover:bg-[#2C2C33]"
                >
                  <Navigation className="w-3 h-3" />
                  <span>Directions</span>
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Live Google Places Hospital Cards */}
        <div className="lg:col-span-6 space-y-3.5">
          {searchError && (
            <div className="p-4 rounded-2xl bg-rose-500/12 border border-rose-400/25 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{searchError}</span>
            </div>
          )}

          {searchingPlaces ? (
            <div className="p-12 rounded-2xl bg-[#141417]/90 border border-white/[0.09] text-center space-y-2">
              <Loader2 className="w-6 h-6 text-zinc-300 animate-spin mx-auto" />
              <div className="text-xs font-semibold text-white">
                Querying live hospitals and clinics from Google Maps…
              </div>
            </div>
          ) : places.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#141417]/90 border border-white/[0.09] text-center space-y-3">
              <Compass className="w-8 h-8 text-zinc-300 mx-auto" />
              <h3 className="text-sm font-bold text-white">
                {centerCoords || searchQuery
                  ? 'No Hospitals Found in This Radius'
                  : 'Allow GPS or Enter Your Locality to Load Real Nearby Hospitals'}
              </h3>
              <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                LabLens never shows pre-default fake hospital lists. Click <strong>Use My GPS Location</strong> or type your city / neighborhood / PIN code above to fetch real nearby hospitals live from Google Maps.
              </p>
            </div>
          ) : (
            places.map((place) => {
              const isSelected = selectedPlaceId === place.id;
              return (
                <div
                  key={place.id}
                  onClick={() => {
                    setSelectedPlaceId(place.id);
                    if (map) {
                      map.panTo({ lat: place.lat, lng: place.lng });
                      map.setZoom(15);
                    }
                  }}
                  className={`p-5 rounded-2xl bg-[#141417]/90 border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-white/[0.18] ring-2 ring-white/15 shadow-sm'
                      : 'border-white/[0.09] hover:border-white/[0.22] shadow-2xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.10]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.10] text-zinc-300 text-[10px] font-mono font-bold">
                          {place.primaryType}
                        </span>
                        {place.isOpenNow !== null && (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              place.isOpenNow
                                ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25'
                                : 'bg-rose-500/12 text-rose-300 border-rose-400/25'
                            }`}
                          >
                            {place.isOpenNow ? 'Open Now' : 'Closed'}
                          </span>
                        )}
                        {place.rating !== null && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            {place.rating.toFixed(1)}
                            {place.userRatingCount ? (
                              <span className="text-zinc-400 font-normal">
                                ({place.userRatingCount})
                              </span>
                            ) : null}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-white mt-1.5 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-zinc-300 shrink-0" />
                        <span className="truncate">{place.name}</span>
                      </h3>
                      <p className="text-xs text-zinc-400 mt-1">{place.address}</p>
                    </div>

                    {place.distanceKm !== null && (
                      <span className="inline-block px-3 py-1 rounded-xl bg-[#232329] text-white font-mono font-bold text-xs tabular-nums shrink-0">
                        {place.distanceKm} km
                      </span>
                    )}
                  </div>

                  <div className="pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-zinc-400">
                      {place.phone && (
                        <a
                          href={`tel:${place.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1.5 font-mono text-[11px] text-white font-semibold hover:text-white"
                        >
                          <Phone className="w-3.5 h-3.5 text-zinc-300" />
                          {place.phone}
                        </a>
                      )}
                      {place.openHoursSummary && (
                        <span className="inline-flex items-center gap-1 text-[11px]">
                          <Clock className="w-3.5 h-3.5 text-zinc-300" />
                          {place.openHoursSummary}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {place.website && (
                        <a
                          href={place.website}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.10] font-semibold text-xs inline-flex items-center gap-1"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Website</span>
                        </a>
                      )}
                      <a
                        href={place.googleMapsUri}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-3.5 py-1.5 rounded-lg bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>Directions</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Gemini Maps Grounding Care Assistant */}
      <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] p-5 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Gemini Google Maps Care Finder</span>
            </div>
            <h2 className="text-base font-extrabold text-white mt-0.5">
              Ask for Specialist Care Recommendations Near Your Location
            </h2>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={mapsAiPrompt}
            onChange={(e) => setMapsAiPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAskGeminiMaps();
              }
            }}
            placeholder="e.g. Best 24-hour multi-specialty hospitals or NABL pathology labs near me…"
            className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-zinc-400"
          />
          <button
            type="button"
            disabled={mapsAiLoading || !mapsAiPrompt.trim()}
            onClick={() => void handleAskGeminiMaps()}
            className="px-4 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
          >
            {mapsAiLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>Ask Maps Assistant</span>
          </button>
        </div>

        {mapsAiReply && (
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.09] space-y-3 text-xs">
            <RichClinicalMessage content={mapsAiReply} />
            {mapsAiPlaces.length > 0 && (
              <div className="pt-2.5 border-t border-white/[0.09] flex flex-wrap gap-2">
                {mapsAiPlaces.map((p, idx) => (
                  <a
                    key={idx}
                    href={p.uri}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141417]/90 hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 font-bold text-[11px]"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>{p.title}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const NearbyHealthcareView: React.FC<NearbyHealthcareViewProps> = ({
  reports = [],
  activeReport = null,
}) => {
  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="p-8 rounded-2xl bg-[#141417]/90 border border-amber-400/30 text-center space-y-2 max-w-2xl mx-auto">
        <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
        <h2 className="text-base font-bold text-white">Google Maps API Key Not Configured</h2>
        <p className="text-xs text-zinc-400">
          Set <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in your environment to enable live nearby hospitals via Google Maps Platform.
        </p>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['places', 'marker', 'geometry', 'geocoding', 'core']}
    >
      <NearbyPlacesInner reports={reports} activeReport={activeReport} />
    </APIProvider>
  );
};
