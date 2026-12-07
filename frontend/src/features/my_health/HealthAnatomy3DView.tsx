import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { Report, ReportParameter } from '../../types';

interface HealthAnatomy3DViewProps {
  reports: Report[];
  onInspectTrend?: (canonicalCode: string) => void;
  onNavigateTab?: (tab: string) => void;
}

type OrganSystemId = 'cardio' | 'hepatic' | 'renal' | 'thyroid' | 'hematology';

interface OrganSystemSummary {
  id: OrganSystemId;
  label: string;
  subtitle: string;
  status: 'in_range' | 'out_of_range' | 'unmeasured';
  parameters: Array<{
    testName: string;
    canonicalCode: string;
    valueDisplay: string;
    status: string;
    reportDate: string;
  }>;
}

function classifyOrganSystem(param: ReportParameter): OrganSystemId | null {
  const hay = `${param.canonical_code || ''} ${param.section_panel || ''} ${param.test_name || ''}`.toLowerCase();
  if (/lipid|chol|ldl|hdl|triglyceride|cardio|hs-crp|apob|homocysteine/.test(hay)) return 'cardio';
  if (/liver|lft|sgpt|sgot|alt|ast|bilirubin|albumin|alkaline|ggt|hba1c|glucose|metabolic/.test(hay))
    return 'hepatic';
  if (/kidney|kft|renal|creatinine|urea|bun|uric|egfr|sodium|potassium/.test(hay)) return 'renal';
  if (/thyroid|tsh|t3|t4|endocrine/.test(hay)) return 'thyroid';
  if (/cbc|hemoglobin|haemoglobin|wbc|rbc|platelet|mcv|mch|hematocrit|vitamin|ferritin|iron/.test(hay))
    return 'hematology';
  return null;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const basicRenderer = String(gl.getParameter(gl.RENDERER) || '');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const unmaskedRenderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    return /SwiftShader|llvmpipe|Software|Subzero|Mesa/i.test(`${basicRenderer} ${unmaskedRenderer}`);
  } catch {
    return false;
  }
}

export const HealthAnatomy3DView: React.FC<HealthAnatomy3DViewProps> = ({
  reports,
  onInspectTrend,
  onNavigateTab,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [selectedSystemId, setSelectedSystemId] = useState<OrganSystemId>('cardio');
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [resetTick, setResetTick] = useState<number>(0);

  // Derive 100% genuine system summaries strictly from latest verified numeric readings per marker
  const organSystems = useMemo<OrganSystemSummary[]>(() => {
    const definitions: Array<{ id: OrganSystemId; label: string; subtitle: string }> = [
      { id: 'cardio', label: 'Cardiovascular & Lipids', subtitle: 'LDL, HDL, Triglycerides, Total Cholesterol' },
      { id: 'hepatic', label: 'Hepatic & Metabolic', subtitle: 'SGPT/ALT, SGOT/AST, Bilirubin, Glucose, HbA1c' },
      { id: 'renal', label: 'Renal & Electrolytes', subtitle: 'Creatinine, Blood Urea, Uric Acid, eGFR' },
      { id: 'thyroid', label: 'Thyroid & Endocrine', subtitle: 'TSH, Free T3, Free T4' },
      { id: 'hematology', label: 'Hematologic & Vitamins', subtitle: 'Hemoglobin, WBC, Platelets, Vitamin D, B12' },
    ];

    const latestByMarker: Record<
      string,
      { param: ReportParameter; reportDate: string; systemId: OrganSystemId }
    > = {};

    const newestFirst = [...reports].sort((a, b) =>
      (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
    );

    for (const rep of newestFirst) {
      const dateStr = rep.report_date || rep.created_at?.slice(0, 10) || 'Archived';
      for (const p of rep.parameters || []) {
        const sysId = classifyOrganSystem(p);
        if (!sysId) continue;
        const markerKey = (p.canonical_code || p.test_name || '').toLowerCase().trim();
        if (!markerKey || latestByMarker[markerKey]) continue;
        latestByMarker[markerKey] = { param: p, reportDate: dateStr, systemId: sysId };
      }
    }

    return definitions.map((def) => {
      const entries = Object.values(latestByMarker)
        .filter((e) => e.systemId === def.id)
        .map((e) => ({
          testName: e.param.test_name,
          canonicalCode: e.param.canonical_code || e.param.test_name,
          valueDisplay:
            e.param.numeric_value !== undefined && e.param.numeric_value !== null
              ? `${e.param.numeric_value} ${e.param.unit || ''}`.trim()
              : `${e.param.raw_value || '—'} ${e.param.unit || ''}`.trim(),
          status: e.param.classification_status,
          reportDate: e.reportDate,
        }));

      let status: OrganSystemSummary['status'] = 'unmeasured';
      if (entries.length > 0) {
        const anyFlagged = entries.some(
          (e) => e.status === 'Above Range' || e.status === 'Below Range'
        );
        status = anyFlagged ? 'out_of_range' : 'in_range';
      }

      return {
        ...def,
        status,
        parameters: entries,
      };
    });
  }, [reports]);

  const statusBySystem = useMemo(() => {
    const map: Record<OrganSystemId, OrganSystemSummary['status']> = {
      cardio: 'unmeasured',
      hepatic: 'unmeasured',
      renal: 'unmeasured',
      thyroid: 'unmeasured',
      hematology: 'unmeasured',
    };
    for (const s of organSystems) {
      map[s.id] = s.status;
    }
    return map;
  }, [organSystems]);

  const selectedSystem =
    organSystems.find((s) => s.id === selectedSystemId) || organSystems[0];

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    const isSoftwareGl = detectSoftwareGl(renderer.getContext());
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor('#0A0A0B', 1);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    camera.position.set(0, 0.7, 9.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 5.5;
    controls.maxDistance = 13.5;
    controls.target.set(0, 0.2, 0);

    // Clinical studio lighting
    scene.add(new THREE.AmbientLight('#7ae7dc', 0.65));
    const key = new THREE.DirectionalLight('#e8fffe', 2.2);
    key.position.set(5, 8, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#23b7b0', 1.4);
    rim.position.set(-6, -2, -5);
    scene.add(rim);

    const disposables: Array<{ dispose: () => void }> = [];

    const colorForStatus = (st: OrganSystemSummary['status']) => {
      if (st === 'out_of_range') return { base: '#f59e0b', emissive: '#b45309' };
      if (st === 'in_range') return { base: '#14b8a6', emissive: '#0f766e' };
      return { base: '#64748b', emissive: '#1e293b' };
    };

    const makeOrganMaterial = (id: OrganSystemId) => {
      const c = colorForStatus(statusBySystem[id]);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(c.base),
        emissive: new THREE.Color(c.emissive),
        emissiveIntensity: selectedSystemId === id ? 0.65 : 0.22,
        roughness: 0.24,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      });
      disposables.push(mat);
      return mat;
    };

    const atlasRoot = new THREE.Group();
    scene.add(atlasRoot);

    // Translucent frosted clinical anatomical torso shell (LatheGeometry silhouette)
    const torsoProfile = [
      new THREE.Vector2(0.01, -2.6),
      new THREE.Vector2(1.45, -2.5),
      new THREE.Vector2(1.62, -1.5),
      new THREE.Vector2(1.42, -0.3),
      new THREE.Vector2(1.78, 0.9),
      new THREE.Vector2(1.92, 1.85),
      new THREE.Vector2(1.15, 2.35),
      new THREE.Vector2(0.55, 2.55),
      new THREE.Vector2(0.52, 3.05),
      new THREE.Vector2(0.01, 3.1),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoProfile, 32);
    const torsoMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#6fe2db'),
      roughness: 0.18,
      metalness: 0.02,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(torsoGeo, torsoMat);
    const torsoShell = new THREE.Mesh(torsoGeo, torsoMat);
    torsoShell.scale.set(1.0, 1.0, 0.62);
    atlasRoot.add(torsoShell);

    // Spine column backbone reference
    const spineGeo = new THREE.CylinderGeometry(0.11, 0.13, 5.2, 12);
    const spineMat = new THREE.MeshStandardMaterial({
      color: '#1b4f58',
      roughness: 0.5,
      transparent: true,
      opacity: 0.45,
    });
    disposables.push(spineGeo, spineMat);
    const spine = new THREE.Mesh(spineGeo, spineMat);
    spine.position.set(0, 0.1, -0.48);
    atlasRoot.add(spine);

    const clickableMeshes: THREE.Object3D[] = [];
    const registerOrganGroup = (group: THREE.Group, id: OrganSystemId) => {
      group.userData.systemId = id;
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData.systemId = id;
          clickableMeshes.push(child);
        }
      });
      atlasRoot.add(group);
    };

    // 1. Thyroid Butterfly Gland (Composite 4-part Group)
    const thyroidGroup = new THREE.Group();
    const thyroidMat = makeOrganMaterial('thyroid');
    const lobeGeo = new THREE.CapsuleGeometry(0.16, 0.24, 8, 12);
    const isthmusGeo = new THREE.BoxGeometry(0.32, 0.11, 0.14);
    const tracheaRingGeo = new THREE.TorusGeometry(0.19, 0.03, 8, 18);
    disposables.push(lobeGeo, isthmusGeo, tracheaRingGeo);

    const leftLobe = new THREE.Mesh(lobeGeo, thyroidMat);
    leftLobe.position.set(-0.22, 2.42, 0.18);
    leftLobe.rotation.z = 0.25;
    const rightLobe = new THREE.Mesh(lobeGeo, thyroidMat);
    rightLobe.position.set(0.22, 2.42, 0.18);
    rightLobe.rotation.z = -0.25;
    const isthmus = new THREE.Mesh(isthmusGeo, thyroidMat);
    isthmus.position.set(0, 2.36, 0.2);
    const ring = new THREE.Mesh(tracheaRingGeo, thyroidMat);
    ring.position.set(0, 2.68, 0.08);
    ring.rotation.x = Math.PI / 2;
    thyroidGroup.add(leftLobe, rightLobe, isthmus, ring);
    registerOrganGroup(thyroidGroup, 'thyroid');

    // 2. Cardiovascular Heart + Aortic Arch (Composite 5-part Group)
    const cardioGroup = new THREE.Group();
    const cardioMat = makeOrganMaterial('cardio');
    const ventricleGeo = new THREE.SphereGeometry(0.52, 20, 16);
    const atriumGeo = new THREE.SphereGeometry(0.32, 16, 12);
    const aortaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.05, 1.32, 0.14),
      new THREE.Vector3(0.12, 1.88, 0.12),
      new THREE.Vector3(-0.18, 1.98, 0.0),
      new THREE.Vector3(-0.22, 1.45, -0.18),
    ]);
    const aortaGeo = new THREE.TubeGeometry(aortaCurve, 24, 0.11, 10, false);
    const vesselGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.55, 10);
    disposables.push(ventricleGeo, atriumGeo, aortaGeo, vesselGeo);

    const heartBody = new THREE.Mesh(ventricleGeo, cardioMat);
    heartBody.scale.set(0.95, 1.18, 0.85);
    heartBody.position.set(0.24, 1.08, 0.24);
    heartBody.rotation.z = 0.24;
    const rightAtrium = new THREE.Mesh(atriumGeo, cardioMat);
    rightAtrium.position.set(-0.16, 1.34, 0.18);
    const aorta = new THREE.Mesh(aortaGeo, cardioMat);
    const venaCava = new THREE.Mesh(vesselGeo, cardioMat);
    venaCava.position.set(-0.28, 1.62, 0.08);
    cardioGroup.add(heartBody, rightAtrium, aorta, venaCava);
    registerOrganGroup(cardioGroup, 'cardio');

    // 3. Hepatic & Metabolic Liver Lobes + Pancreas Bar (Composite 4-part Group)
    const hepaticGroup = new THREE.Group();
    const hepaticMat = makeOrganMaterial('hepatic');
    const liverRightGeo = new THREE.SphereGeometry(0.62, 20, 16);
    const liverLeftGeo = new THREE.ConeGeometry(0.45, 0.95, 16);
    const pancreasGeo = new THREE.CapsuleGeometry(0.14, 0.65, 8, 12);
    disposables.push(liverRightGeo, liverLeftGeo, pancreasGeo);

    const liverRight = new THREE.Mesh(liverRightGeo, hepaticMat);
    liverRight.scale.set(1.22, 0.72, 0.72);
    liverRight.position.set(-0.56, 0.05, 0.26);
    const liverLeft = new THREE.Mesh(liverLeftGeo, hepaticMat);
    liverLeft.position.set(0.14, 0.14, 0.24);
    liverLeft.rotation.z = -1.35;
    const pancreas = new THREE.Mesh(pancreasGeo, hepaticMat);
    pancreas.position.set(0.18, -0.38, 0.16);
    pancreas.rotation.z = 1.42;
    hepaticGroup.add(liverRight, liverLeft, pancreas);
    registerOrganGroup(hepaticGroup, 'hepatic');

    // 4. Bilateral Renal System (Composite 4-part Group)
    const renalGroup = new THREE.Group();
    const renalMat = makeOrganMaterial('renal');
    const kidneyGeo = new THREE.CapsuleGeometry(0.23, 0.36, 10, 14);
    const ureterGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.95, 8);
    disposables.push(kidneyGeo, ureterGeo);

    const leftKidney = new THREE.Mesh(kidneyGeo, renalMat);
    leftKidney.position.set(0.62, -0.82, -0.14);
    leftKidney.rotation.z = -0.22;
    const rightKidney = new THREE.Mesh(kidneyGeo, renalMat);
    rightKidney.position.set(-0.62, -0.94, -0.14);
    rightKidney.rotation.z = 0.22;
    const leftUreter = new THREE.Mesh(ureterGeo, renalMat);
    leftUreter.position.set(0.42, -1.42, -0.08);
    leftUreter.rotation.z = -0.2;
    const rightUreter = new THREE.Mesh(ureterGeo, renalMat);
    rightUreter.position.set(-0.42, -1.48, -0.08);
    rightUreter.rotation.z = 0.2;
    renalGroup.add(leftKidney, rightKidney, leftUreter, rightUreter);
    registerOrganGroup(renalGroup, 'renal');

    // 5. Hematologic Circulating Blood Corpuscles (InstancedMesh orbital stream)
    const hemaMat = makeOrganMaterial('hematology');
    const cellGeo = new THREE.TorusGeometry(0.11, 0.055, 8, 16);
    disposables.push(cellGeo);
    const cellCount = isSoftwareGl ? 18 : 30;
    const cellMesh = new THREE.InstancedMesh(cellGeo, hemaMat, cellCount);
    cellMesh.userData.systemId = 'hematology';
    atlasRoot.add(cellMesh);
    clickableMeshes.push(cellMesh);

    const dummy = new THREE.Object3D();

    // Raycaster for direct 3D organ selection
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const handlePointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const sysId = hits[0].object.userData?.systemId as OrganSystemId | undefined;
        if (sysId) setSelectedSystemId(sysId);
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 360);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    const startTime = performance.now();

    const afterDraw = (fn: () => void) => {
      if (disposed) return;
      if (isSoftwareGl) {
        rafId = window.requestAnimationFrame(() => {
          if (!disposed) {
            timerId = window.setTimeout(fn, 280);
          }
        });
      } else {
        rafId = window.requestAnimationFrame(fn);
      }
    };

    const tick = () => {
      if (disposed) return;
      const t = (performance.now() - startTime) * 0.001;

      // Subtle systolic pulse on cardiovascular group
      const beat = 1 + Math.sin(t * 4.2) * 0.025;
      cardioGroup.scale.setScalar(beat);

      // Orbiting hematologic blood cells around torso
      for (let i = 0; i < cellCount; i++) {
        const angle = (i / cellCount) * Math.PI * 2 + t * 0.45;
        const y = -2.0 + ((i / cellCount) * 4.2 + Math.sin(t + i) * 0.18);
        const rad = 1.95 + Math.sin(i * 1.7 + t * 0.8) * 0.25;
        dummy.position.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad * 0.65);
        dummy.rotation.set(t * 0.7 + i, angle, 0.4);
        dummy.scale.setScalar(0.85 + (i % 3) * 0.15);
        dummy.updateMatrix();
        cellMesh.setMatrixAt(i, dummy.matrix);
      }
      cellMesh.instanceMatrix.needsUpdate = true;

      atlasRoot.rotation.y = Math.sin(t * 0.25) * 0.18;
      controls.update();
      renderer.render(scene, camera);
      afterDraw(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [statusBySystem, selectedSystemId, resetTick]);

  return (
    <div className="space-y-4 pb-8" data-testid="health-anatomy-3d-view">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Interactive 3D Viewport (Zero backdrop-filter over WebGL; collapsible bottom dock) */}
        <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-[#1a525b] bg-[#071d22] min-h-[460px] flex flex-col">
          {/* Compact Top Title Strip */}
          <div className="px-4 py-3 bg-[#05161a] border-b border-zinc-400/20 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#6ef7ea]" />
                <span>3D Biomarker Organ Atlas</span>
              </h2>
              <p className="text-[11px] text-zinc-200/75">
                Drag to orbit · Click any organ system to inspect real report markers
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResetTick((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0d353e] hover:bg-[#134a56] text-zinc-200 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset View</span>
            </button>
          </div>

          {/* 3D Canvas Container */}
          <div ref={mountRef} className="w-full h-[380px] sm:h-[420px] relative" />

          {/* Collapsible Bottom Control Dock (Opaque, zero backdrop-blur) */}
          <div className="bg-[#05161a] border-t border-zinc-400/20 px-4 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-200">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-zinc-300" />
                  In Range
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  Out of Range
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                  No Report Data
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDockExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-300 hover:text-white cursor-pointer"
              >
                <span>{dockExpanded ? 'Hide Systems' : 'Select System'}</span>
                {dockExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
            </div>

            {dockExpanded && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {organSystems.map((sys) => {
                  const active = sys.id === selectedSystemId;
                  return (
                    <button
                      key={sys.id}
                      type="button"
                      onClick={() => setSelectedSystemId(sys.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border ${
                        active
                          ? 'bg-[#14b8a6] text-white border-white/[0.10]'
                          : 'bg-[#0b2a32] text-zinc-200 border-zinc-400/20 hover:bg-[#113b46]'
                      }`}
                    >
                      {sys.label} ({sys.parameters.length})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Clinical Inspector Panel (100% Real Report Data) */}
        <div className="lg:col-span-5 bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-2xs">
          <div className="space-y-4">
            <div className="border-b border-white/[0.10] pb-3">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-300">
                Selected Organ System
              </span>
              <h3 className="text-lg font-extrabold text-white mt-0.5">
                {selectedSystem.label}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">{selectedSystem.subtitle}</p>
            </div>

            {selectedSystem.parameters.length === 0 ? (
              <div className="p-5 rounded-xl bg-white/[0.03] border border-white/[0.09] text-xs text-zinc-400 space-y-2">
                <div className="flex items-center gap-2 font-bold text-white">
                  <Info className="w-4 h-4 text-zinc-300" />
                  <span>No Extracted Markers Yet for This System</span>
                </div>
                <p className="leading-relaxed">
                  LabLens only maps biomarkers extracted from your actual uploaded laboratory reports. Upload a report containing {selectedSystem.label.toLowerCase()} tests to populate this organ system.
                </p>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('upload')}
                    className="mt-1 px-3.5 py-2 rounded-lg bg-[#232329] text-white text-xs font-bold cursor-pointer"
                  >
                    Upload Lab Report
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {selectedSystem.parameters.map((p, idx) => {
                  const isFlagged = p.status === 'Above Range' || p.status === 'Below Range';
                  return (
                    <div
                      key={`${p.canonicalCode}-${idx}`}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                        isFlagged
                          ? 'bg-amber-500/12/70 border-amber-400/25'
                          : 'bg-white/[0.03] border-white/[0.08]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{p.testName}</div>
                        <div className="text-[11px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                          {p.valueDisplay} · <span className="text-[10px]">{p.reportDate}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            isFlagged
                              ? 'bg-rose-500/12 text-rose-300 border-rose-400/25'
                              : 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25'
                          }`}
                        >
                          {isFlagged ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          {p.status}
                        </span>
                        {onInspectTrend && (
                          <button
                            type="button"
                            onClick={() => onInspectTrend(p.canonicalCode)}
                            className="p-1.5 rounded-lg bg-[#141417]/90 hover:bg-[#2C2C33] text-zinc-300 hover:text-white border border-white/[0.10] cursor-pointer"
                            title="Inspect marker timeline"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-white/[0.10] text-[11px] text-zinc-400">
            Visual guide linked strictly to your verified laboratory archive — not a diagnostic scan.
          </div>
        </div>
      </div>
    </div>
  );
};
