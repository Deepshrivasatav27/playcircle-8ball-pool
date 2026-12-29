import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  BALL_RADIUS,
  CUE_SKINS,
  ENVIRONMENT_PRESETS,
  FIXED_DT,
  HALF_LENGTH,
  HALF_WIDTH,
  HEAD_STRING_X,
  POCKETS,
  RAIL_HEIGHT,
  RAIL_WIDTH,
  SIDE_MOUTH_GAP,
  TABLE_LENGTH,
  TABLE_SKINS,
  TABLE_SURFACE_Y,
  TABLE_WIDTH,
  CORNER_MOUTH_GAP,
} from './constants';
import { poolAudio } from './audio';
import {
  applyCueStrike,
  getCuePlacementViolation,
  predictShotGuide,
  stepPhysics,
  type CuePlacementViolation,
} from './physics';
import { createStandardRack, isLegalFirstContactBall } from './rules';
import {
  createBallRoughnessTexture,
  createBallTexture,
  createContactShadowTexture,
  createCueButtTexture,
  createCueShaftTexture,
  createCueWrapTexture,
  createFeltTextures,
  createFloorTextures,
  createProhibitionMarkerTexture,
  createWallTexture,
  createWoodTextures,
} from './textures';
import type {
  BallGroup,
  BallState,
  CameraMode,
  CueSkin,
  EnvironmentPresetId,
  GameSettings,
  MatchPhase,
  PhysicsEvent,
  ScreenOrientationPreference,
  ShotResult,
  SpinInput,
  TableSkin,
} from './types';

export interface PoolSceneCallbacks {
  onAimChange: (angle: number) => void;
  onShotComplete: (result: ShotResult, commandId: string) => void;
  onCueBallMoved: (x: number, z: number) => void;
  onCuePlacementValidity?: (valid: boolean, reason: CuePlacementViolation) => void;
  onSimulationStart?: () => void;
  onRequestShoot: () => void;
  onCameraModeSync?: (mode: CameraMode) => void;
  onTargetBallSelect?: (ballId: number | null) => void;
}

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

// Pre-allocated scratch math objects (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TABLE_SURFACE_Y + BALL_RADIUS));
const _dummy = new THREE.Object3D();

const CUSHION_THICKNESS = 0.032;
const TABLE_OUTER_HALF_X = HALF_LENGTH + CUSHION_THICKNESS + RAIL_WIDTH;
const TABLE_OUTER_HALF_Z = HALF_WIDTH + CUSHION_THICKNESS + RAIL_WIDTH;

function createDashedRibbonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 8);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 38, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const PARTICLE_COUNT = 64;

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return false;
    (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export class PoolScene3D {
  private container: HTMLElement;
  private callbacks: PoolSceneCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private useBloom = false;
  private graphicsQuality: GameSettings['graphics'] = 'high';
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;

  // Lighting refs
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private pendantLights: THREE.PointLight[] = [];
  private sconceLights: THREE.PointLight[] = [];
  private lampBulbs: THREE.MeshBasicMaterial[] = [];
  private pendantGroup!: THREE.Group;

  // Room & table material refs for live skin swapping
  private roomGroup!: THREE.Group;
  private floorMat!: THREE.MeshStandardMaterial;
  private wallMat!: THREE.MeshStandardMaterial;
  private feltMat!: THREE.MeshStandardMaterial;
  private woodMat!: THREE.MeshStandardMaterial;
  private railWoodMat!: THREE.MeshStandardMaterial;
  private cushionMat!: THREE.MeshStandardMaterial;
  private trimMat!: THREE.MeshStandardMaterial;
  private tableSkin: TableSkin = TABLE_SKINS[0];
  private cueSkin: CueSkin = CUE_SKINS[0];
  private envPreset: EnvironmentPresetId = 'classic_club';

  // Balls & contact shadows
  private ballMeshes: THREE.Mesh[] = [];
  private ballShadows: THREE.Mesh[] = [];
  private ballTextures: THREE.Texture[] = [];
  private sharedBallRoughness!: THREE.CanvasTexture;
  private ballsState: BallState[] = [];
  private ballDropY: number[] = new Array(16).fill(0);

  // Cue stick composite group
  private cueGroup!: THREE.Group;
  private cueShaftMat!: THREE.MeshStandardMaterial;
  private cueButtMat!: THREE.MeshStandardMaterial;
  private cueWrapMat!: THREE.MeshStandardMaterial;
  private cueAccentMat!: THREE.MeshStandardMaterial;
  private cueTipMat!: THREE.MeshStandardMaterial;
  private cuePullOffset = 0;
  private cueStrikeAnim = 0; // 0..1 when striking

  // Aiming guides & ball-in-hand halo
  private aimGroup!: THREE.Group;
  private aimRibbon!: THREE.Mesh;
  private aimRibbonMat!: THREE.MeshBasicMaterial;
  private objRibbon!: THREE.Mesh;
  private objRibbonMat!: THREE.MeshBasicMaterial;
  private objDashTex!: THREE.CanvasTexture;
  private deflectRibbon!: THREE.Mesh;
  private deflectRibbonMat!: THREE.MeshBasicMaterial;
  private deflectDashTex!: THREE.CanvasTexture;
  private ghostRing!: THREE.Mesh;
  private ghostRingMat!: THREE.MeshBasicMaterial;
  private ghostOuterRing!: THREE.Mesh;
  private ghostOuterRingMat!: THREE.MeshBasicMaterial;
  private selectedBallRing!: THREE.Mesh;
  private selectedBallRingMat!: THREE.MeshBasicMaterial;
  private illegalMarker!: THREE.Sprite;
  private illegalMarkerTex!: THREE.CanvasTexture;
  private lastAimGuide: {
    distance: number;
    targetBallId: number | null;
    isTargetLegal: boolean | null;
    hitX: number;
    hitZ: number;
    hitCushion: boolean;
    hitPocketIndex: number | null;
    targetPocketIndex: number | null;
    reboundPocketIndex: number | null;
  } | null = null;
  private handHalo!: THREE.Mesh;
  private handHaloMat!: THREE.MeshBasicMaterial;
  private kitchenZone!: THREE.Mesh;

  // Pooled zero-GC chalk/impact particles
  private particleMesh!: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Game & camera state
  private mode: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  private phase: MatchPhase = 'aiming';
  private gameplayPhase = 'BREAK_SETUP';
  private activeGroup: BallGroup | null = null;
  private openTable = true;
  private isBreakShot = true;
  private isAITurn = false;
  private ballInHand = false;
  private kitchenOnly = false;
  private isPowerAdjusting = false;
  private aimAngle = 0;
  private power = 0.62;
  private spin: SpinInput = { x: 0, y: 0 };
  private guidelineLength = 0.92;
  private guidelineEnabled = true;
  private trajectoryAssist = true;
  private bankShotEnabled = true;
  private selectedBallId: number | null = null;
  private aimSensitivity = 1.0;
  private fineAim = false;
  private touchMode: 'aim' | 'orbit' = 'aim';
  private cameraMode: CameraMode = 'standard';
  private reducedMotion = false;
  private screenOrientation: ScreenOrientationPreference = 'landscape';
  private placementInvalid = false;

  // Safe-area insets (pixels) so all 6 pockets fit strictly between top HUD, bottom dock, and side sliders
  private safeTopPx = 76;
  private safeBottomPx = 104;
  private safeSidePx = 104;

  // Camera rig damping state (horizontal Standard view matching club reference, Precision aim & Overhead presets)
  private cameraDistance = 1.0;
  private cameraSensitivity = 1.0;
  private camYaw = Math.PI * 0.5;
  private camPitch = 1.08;
  private camZoom = 1.0;
  private topZoom = 1.0;
  private userOrbitActive = false;
  private cameraDirtySnap = true;
  private lastCameraMode: CameraMode = 'standard';
  private lastAspectPortrait = false;
  private lookTarget = new THREE.Vector3(0, TABLE_SURFACE_Y, 0);
  private lookTargetInit = false;
  private titleAngle = 0.45;
  private trauma = 0;

  // Active shot simulation state
  private isSimulatingShot = false;
  private simAccumulator = 0;
  private simElapsed = 0;
  private simEvents: PhysicsEvent[] = [];
  private simPlayedEventIdx = 0;
  private simTracker = {
    firstContactBallId: null as number | null,
    cushionContactsAfterFirstHit: 0,
    breakRailHitSet: new Set<number>(),
    pocketedIds: [] as number[],
    cueScratched: false,
  };
  private pendingCommandId = '';
  private pendingCuePower = 0.6;
  private pendingCueAngle = 0;
  private pendingCueSpin: SpinInput = { x: 0, y: 0 };

  // Pointer & keyboard state
  private isDraggingAim = false;
  private isOrbitingCam = false;
  private isDraggingCueBall = false;
  private lastTopdownAngle: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownTime = 0;
  private pointerDownBallId: number | null = null;
  private lastPointerEventTime = 0;
  private lastWorldHit: { x: number; z: number } | null = null;
  private activePointerId: number | null = null;
  private pointerCaptured = false;
  private keysHeld = new Set<string>();

  // Lifecycle
  private frameId = 0;
  private lastTime = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;
  private maxAniso = 4;

  // Bound event listeners
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onPointerCancelBound: (e: PointerEvent) => void;
  private onLostPointerCaptureBound: (e: PointerEvent) => void;
  private onWheelBound: (e: WheelEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onWindowBlurBound: () => void;
  private onVisibilityChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;

  constructor(container: HTMLElement, callbacks: PoolSceneCallbacks, initialSettings: GameSettings) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.cameraMode = initialSettings.cameraMode;
    this.reducedMotion = Boolean(initialSettings.reducedMotion);
    this.screenOrientation = initialSettings.screenOrientation ?? 'landscape';
    this.guidelineLength = initialSettings.guidelineLength;
    this.guidelineEnabled = initialSettings.guidelineEnabled ?? true;
    this.trajectoryAssist = initialSettings.trajectoryAssist ?? true;
    this.bankShotEnabled = initialSettings.bankShotEnabled ?? true;
    this.aimSensitivity = initialSettings.aimSensitivity;
    this.cameraDistance = Math.max(0.72, Math.min(1.45, initialSettings.cameraDistance ?? 1.0));
    this.cameraSensitivity = Math.max(0.4, Math.min(1.8, initialSettings.cameraSensitivity ?? 1.0));
    this.graphicsQuality = initialSettings.graphics;
    this.envPreset = initialSettings.environmentPreset;
    this.tableSkin = TABLE_SKINS.find((t) => t.id === initialSettings.tableSkinId) ?? TABLE_SKINS[0];
    this.cueSkin = CUE_SKINS.find((c) => c.id === initialSettings.cueSkinId) ?? CUE_SKINS[0];

    // Renderer setup (software-WebGL safe)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = ENVIRONMENT_PRESETS[this.envPreset].exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = this.isSoftwareGl ? 2 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const width = Math.max(320, container.clientWidth || window.innerWidth);
    const height = Math.max(240, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('data-testid', 'pool-canvas');
    container.appendChild(this.renderer.domElement);

    // Scene & fog
    this.scene = new THREE.Scene();
    const env = ENVIRONMENT_PRESETS[this.envPreset];
    this.scene.background = new THREE.Color(env.bgHex);
    this.scene.fog = new THREE.FogExp2(env.fogHex, 0.055);

    // Controlled studio PMREM environment map for realistic phenolic reflections without white washout
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.045);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.48;

    // Camera (natural 40° desktop / 52° portrait FOV to avoid fisheye distortion & near-clipping of cue stick)
    const initAspect = width / height;
    const initFov = initAspect < 1.05 ? 52 : 40;
    this.camera = new THREE.PerspectiveCamera(initFov, initAspect, 0.04, 28);
    this.camera.position.set(-1.5, 1.35, 0.0);
    this.camera.lookAt(0.25, TABLE_SURFACE_Y, 0);

    // Subtle selective bloom post-processing (hardware WebGL only; bypassed on software WebGL)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.04,
        0.18,
        1.15,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // Build scene hierarchy
    this.buildLighting();
    this.buildRoom();
    this.buildTable();
    this.buildPendantLights();
    this.buildBalls();
    this.buildCueStick();
    this.buildAimingGuides();
    this.buildParticlePool();

    // Immediately populate full 16-ball rack so frame 0 on Title Screen never stacks balls at center
    this.ballsState = createStandardRack();
    this.syncBallMeshes(0);

    this.applyGraphicsQuality(initialSettings.graphics);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind listeners
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onPointerCancelBound = this.handlePointerCancel.bind(this);
    this.onLostPointerCaptureBound = (e: Event) => {
      const pe = e as PointerEvent;
      if (this.activePointerId !== null && pe.pointerId === this.activePointerId) {
        this.pointerCaptured = false;
      }
    };
    this.onWheelBound = this.handleWheel.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onWindowBlurBound = () => {
      this.keysHeld.clear();
      this.resetPointerState();
    };
    this.onVisibilityChangeBound = () => {
      if (document.hidden) {
        this.keysHeld.clear();
        this.resetPointerState();
      }
    };
    this.onContextLostBound = (e: Event) => e.preventDefault();

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    dom.addEventListener('pointercancel', this.onPointerCancelBound);
    window.addEventListener('pointercancel', this.onPointerCancelBound);
    dom.addEventListener('lostpointercapture', this.onLostPointerCaptureBound);
    dom.addEventListener('wheel', this.onWheelBound, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    dom.addEventListener('webglcontextlost', this.onContextLostBound);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Expose read-only diagnostic state only in local development builds
    if (typeof window !== 'undefined' && import.meta.env.DEV) {
      Object.defineProperty(window, '__POOL_DEBUG__', {
        configurable: true,
        get: () => {
          const cue = this.ballsState.find((b) => b.id === 0);
          return {
            pointerX: this.lastPointerX,
            pointerY: this.lastPointerY,
            worldHit: this.lastWorldHit,
            aimAngleRad: Number(this.aimAngle.toFixed(5)),
            aimAngleDeg: Number(((this.aimAngle * 180) / Math.PI).toFixed(2)),
            cuePos: cue ? { x: Number(cue.x.toFixed(4)), z: Number(cue.z.toFixed(4)), pocketed: cue.pocketed } : null,
            phase: this.phase,
            gameplayPhase: this.gameplayPhase,
            pointerCaptured: this.pointerCaptured,
            activePointerId: this.activePointerId,
            isDraggingAim: this.isDraggingAim,
            isOrbitingCam: this.isOrbitingCam,
            isDraggingCueBall: this.isDraggingCueBall,
            aimingAllowed: this.isAimingAllowed(),
            ballInHand: this.ballInHand,
            cameraMode: this.cameraMode,
            screenOrientation: this.screenOrientation,
            effectiveOrientation:
              (this.container.clientWidth || window.innerWidth) <
              (this.container.clientHeight || window.innerHeight) * 1.05
                ? 'portrait'
                : 'landscape',
            viewport: {
              w: Math.round(this.container.clientWidth || window.innerWidth),
              h: Math.round(this.container.clientHeight || window.innerHeight),
            },
            ballCount: this.ballsState.filter((b) => !b.pocketed).length,
            aimGuide: this.lastAimGuide,
            cameraPose: {
              pos: {
                x: Number(this.camera.position.x.toFixed(4)),
                y: Number(this.camera.position.y.toFixed(4)),
                z: Number(this.camera.position.z.toFixed(4)),
              },
              look: {
                x: Number(this.lookTarget.x.toFixed(4)),
                y: Number(this.lookTarget.y.toFixed(4)),
                z: Number(this.lookTarget.z.toFixed(4)),
              },
              fov: this.camera.fov,
              aspect: Number(this.camera.aspect.toFixed(4)),
            },
            activeGroup: this.activeGroup,
            openTable: this.openTable,
            isBreakShot: this.isBreakShot,
            guidelineEnabled: this.guidelineEnabled,
            trajectoryAssist: this.trajectoryAssist,
            bankShotEnabled: this.bankShotEnabled,
            selectedBallId: this.selectedBallId,
            power: this.power,
            spin: { ...this.spin },
            fineAim: this.fineAim,
            touchMode: this.touchMode,
          };
        },
      });
    }

    this.lastTime = performance.now();
    this.tick();
  }

  private buildLighting(): void {
    const env = ENVIRONMENT_PRESETS[this.envPreset];

    // Cool sky / warm ground bounce
    this.hemiLight = new THREE.HemisphereLight(env.hemiSky, env.hemiGround, env.hemiIntensity);
    this.scene.add(this.hemiLight);

    // Primary overhead table key light (single shadow caster with tight frustum for crisp ball contact shadows)
    this.keyLight = new THREE.DirectionalLight(env.keyColor, env.keyIntensity);
    this.keyLight.position.set(0.24, 3.4, 0.36);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 1024;
    this.keyLight.shadow.mapSize.height = 1024;
    this.keyLight.shadow.camera.near = 0.8;
    this.keyLight.shadow.camera.far = 6.2;
    this.keyLight.shadow.camera.left = -1.6;
    this.keyLight.shadow.camera.right = 1.6;
    this.keyLight.shadow.camera.top = 1.05;
    this.keyLight.shadow.camera.bottom = -1.05;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.014;
    this.scene.add(this.keyLight);

    // 3 warm downward club lights seated directly beneath the overhead pendant shades (non-shadow!)
    [-0.68, 0, 0.68].forEach((px) => {
      const pl = new THREE.PointLight(env.lampGlow, 0.42, 3.8, 2);
      pl.position.set(px, 1.92, 0);
      this.scene.add(pl);
      this.pendantLights.push(pl);
    });

    // Subtle cool rim light separating dark wood & 8-ball from club walls without bleaching highlights
    this.rimLight = new THREE.DirectionalLight('#a9c6e8', 0.30);
    this.rimLight.position.set(-2.6, 2.3, -2.4);
    this.scene.add(this.rimLight);

    // Gentle warm ambient fill preserving wood grain contrast
    this.fillLight = new THREE.DirectionalLight('#f2cfa1', 0.24);
    this.fillLight.position.set(2.4, 1.7, 2.1);
    this.scene.add(this.fillLight);

    // Subtle wall sconce warm glow pools framing the downrange room
    [
      [4.9, 1.9, -1.6],
      [4.9, 1.9, 1.6],
    ].forEach(([sx, sy, sz]) => {
      const sl = new THREE.PointLight('#f2bc80', 0.24, 4.2, 2);
      sl.position.set(sx, sy, sz);
      this.scene.add(sl);
      this.sconceLights.push(sl);
    });
  }

  private buildRoom(): void {
    const env = ENVIRONMENT_PRESETS[this.envPreset];
    this.roomGroup = new THREE.Group();

    const floorTex = createFloorTextures(env.floorHex, this.maxAniso);
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: floorTex.map,
      roughnessMap: floorTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 0.42,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 12), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Textured billiards parlor perimeter walls
    const wallTex = createWallTexture(env.wallHex, Math.min(4, this.maxAniso));
    this.wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wallTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    const wallH = 3.8;
    const roomW = 10.6;
    const roomD = 8.4;

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, wallH), this.wallMat);
    backWall.position.set(0, wallH / 2, -roomD / 2);
    this.roomGroup.add(backWall);

    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, wallH), this.wallMat);
    frontWall.rotation.y = Math.PI;
    frontWall.position.set(0, wallH / 2, roomD / 2);
    this.roomGroup.add(frontWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(roomD, wallH), this.wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-roomW / 2, wallH / 2, 0);
    this.roomGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(roomD, wallH), this.wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(roomW / 2, wallH / 2, 0);
    this.roomGroup.add(rightWall);

    // Soft dark ceiling plane with subtle beams so looking up never hits empty fog
    const ceilingMat = new THREE.MeshStandardMaterial({ color: '#181412', roughness: 0.95 });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = wallH;
    this.roomGroup.add(ceiling);

    // Wainscoting wood dado paneling & chair rail molding on all 4 walls
    const dadoMat = new THREE.MeshStandardMaterial({
      color: '#342116',
      roughness: 0.56,
      metalness: 0.08,
    });
    const moldingMat = new THREE.MeshStandardMaterial({
      color: '#4a301f',
      roughness: 0.44,
      metalness: 0.12,
    });
    const dadoBack = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.98, 0.06), dadoMat);
    dadoBack.position.set(0, 0.49, -roomD / 2 + 0.03);
    this.roomGroup.add(dadoBack);
    const dadoFront = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.98, 0.06), dadoMat);
    dadoFront.position.set(0, 0.49, roomD / 2 - 0.03);
    this.roomGroup.add(dadoFront);
    const dadoRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, roomD), dadoMat);
    dadoRight.position.set(roomW / 2 - 0.03, 0.49, 0);
    this.roomGroup.add(dadoRight);
    const dadoLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, roomD), dadoMat);
    dadoLeft.position.set(-roomW / 2 + 0.03, 0.49, 0);
    this.roomGroup.add(dadoLeft);

    const railBack = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.07, 0.09), moldingMat);
    railBack.position.set(0, 0.99, -roomD / 2 + 0.045);
    this.roomGroup.add(railBack);
    const railRight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, roomD), moldingMat);
    railRight.position.set(roomW / 2 - 0.045, 0.99, 0);
    this.roomGroup.add(railRight);

    // Decorative framed club artwork (back wall + right wall visible downrange from break view!)
    const frameMat = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.42, metalness: 0.25 });
    const brassFrameMat = new THREE.MeshStandardMaterial({ color: '#c8a35a', roughness: 0.3, metalness: 0.85 });
    const artMat = new THREE.MeshStandardMaterial({ color: '#274238', roughness: 0.78 });
    const artGoldMat = new THREE.MeshStandardMaterial({ color: '#a88446', roughness: 0.65 });

    const addFramedPrint = (x: number, y: number, z: number, rotY: number) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.rotation.y = rotY;
      grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.82, 0.04), frameMat));
      const matTrim = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.7, 0.025), brassFrameMat);
      matTrim.position.z = 0.015;
      grp.add(matTrim);
      const art = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.64, 0.018), artMat);
      art.position.z = 0.024;
      grp.add(art);
      const emblem = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.16, 24), artGoldMat);
      emblem.position.z = 0.036;
      grp.add(emblem);
      this.roomGroup.add(grp);
    };

    [-2.4, 0, 2.4].forEach((x) => addFramedPrint(x, 1.62, -roomD / 2 + 0.04, 0));
    addFramedPrint(roomW / 2 - 0.04, 1.56, 0, -Math.PI / 2);

    // Warm brass wall sconces with frosted amber globes along back & right walls
    const sconceBrass = new THREE.MeshStandardMaterial({ color: '#d0a85c', roughness: 0.25, metalness: 0.9 });
    const sconceGlow = new THREE.MeshBasicMaterial({ color: '#ffe0aa' });
    const addWallSconce = (x: number, y: number, z: number, rotY: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rotY;
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.025, 16), sconceBrass);
      plate.rotation.x = Math.PI / 2;
      g.add(plate);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.14), sconceBrass);
      arm.position.set(0, -0.02, 0.07);
      g.add(arm);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), sconceGlow);
      globe.position.set(0, 0.05, 0.13);
      g.add(globe);
      this.roomGroup.add(g);
    };
    addWallSconce(-1.2, 1.64, -roomD / 2 + 0.02, 0);
    addWallSconce(1.2, 1.64, -roomD / 2 + 0.02, 0);
    addWallSconce(roomW / 2 - 0.02, 1.60, -1.35, -Math.PI / 2);
    addWallSconce(roomW / 2 - 0.02, 1.60, 1.35, -Math.PI / 2);

    // Wall-mounted cue racks on back & right walls (visible downrange when aiming from the break!)
    const extraCueMat = new THREE.MeshStandardMaterial({ color: '#d2ac74', roughness: 0.36 });
    const addCueRack = (x: number, z: number, rotY: number) => {
      const rackGroup = new THREE.Group();
      rackGroup.position.set(x, 0, z);
      rackGroup.rotation.y = rotY;
      const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.09), moldingMat);
      rackBar.position.y = 1.25;
      rackGroup.add(rackBar);
      const rackBase = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.14), moldingMat);
      rackBase.position.y = 0.08;
      rackGroup.add(rackBase);
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.015, 1.48, 8), extraCueMat);
        c.position.set(-0.22 + i * 0.145, 0.82, 0);
        rackGroup.add(c);
      }
      this.roomGroup.add(rackGroup);
    };
    addCueRack(3.4, -roomD / 2 + 0.14, 0);
    addCueRack(roomW / 2 - 0.14, -2.05, -Math.PI / 2);

    // Subtle soft contact shadow disc grounded underneath the pool table
    const shadowTex = createContactShadowTexture();
    const tableGroundShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE_LENGTH + 1.2, TABLE_WIDTH + 1.1),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.68,
      }),
    );
    tableGroundShadow.rotation.x = -Math.PI / 2;
    tableGroundShadow.position.y = 0.008;
    this.roomGroup.add(tableGroundShadow);

    this.scene.add(this.roomGroup);
  }

  /** Build realistic composite multi-part 9-foot tournament pool table */
  private buildTable(): void {
    const table = new THREE.Group();

    const feltTex = createFeltTextures(this.tableSkin, this.maxAniso);
    const woodTex = createWoodTextures(this.tableSkin.woodColor, this.maxAniso);

    this.feltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: feltTex.map,
      bumpMap: feltTex.bumpMap,
      bumpScale: 0.0032,
      roughnessMap: feltTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
    });

    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.0024,
      roughnessMap: woodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 0.18,
    });

    this.railWoodMat = new THREE.MeshStandardMaterial({
      color: this.tableSkin.railColor,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.0022,
      roughnessMap: woodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.12,
    });

    this.cushionMat = new THREE.MeshStandardMaterial({
      color: this.tableSkin.feltDarkColor,
      roughness: 0.88,
      metalness: 0.0,
    });

    this.trimMat = new THREE.MeshStandardMaterial({
      color: this.tableSkin.trimColor,
      roughness: 0.20,
      metalness: 0.94,
      envMapIntensity: 1.08,
    });

    const pocketLinerMat = new THREE.MeshStandardMaterial({
      color: '#111011',
      roughness: 0.88,
      metalness: 0.05,
    });

    // 1. Slate playing surface (slightly oversized so pocket beds sit dark underneath)
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE_LENGTH + 0.06, 0.05, TABLE_WIDTH + 0.06),
      this.feltMat,
    );
    bed.position.y = TABLE_SURFACE_Y - 0.025;
    bed.receiveShadow = true;
    table.add(bed);

    // 2. Recessed dark pocket wells nestled cleanly between the rail cushions
    const cupGeo = new THREE.CylinderGeometry(0.064, 0.056, 0.09, 24);
    const lipRingMat = new THREE.MeshStandardMaterial({
      color: '#181412',
      roughness: 0.76,
      metalness: 0.08,
    });
    POCKETS.forEach((p) => {
      // Deep drop well sunk cleanly below baize plane
      const cup = new THREE.Mesh(cupGeo, pocketLinerMat);
      cup.position.set(p.x, TABLE_SURFACE_Y - 0.044, p.z);
      table.add(cup);

      // Flush recessed hole circle right at slate surface (sits cleanly inside jaw gap)
      const holeDisc = new THREE.Mesh(
        new THREE.CircleGeometry(p.isCorner ? 0.062 : 0.056, 28),
        new THREE.MeshBasicMaterial({ color: '#050607' }),
      );
      holeDisc.rotation.x = -Math.PI / 2;
      holeDisc.position.set(p.x, TABLE_SURFACE_Y + 0.0015, p.z);
      table.add(holeDisc);

      // Flush outer leather pocket arc strictly on the OUTER rail side (never juts onto the green baize!)
      let outerArcStart = 0;
      let outerArcLen = Math.PI;
      if (p.id === 0) { outerArcStart = Math.PI * 0.65; outerArcLen = Math.PI * 1.15; }       // TL outer (-X,-Z)
      else if (p.id === 1) { outerArcStart = Math.PI * 0.5; outerArcLen = Math.PI; }         // Top-side (-Z)
      else if (p.id === 2) { outerArcStart = Math.PI * 0.2; outerArcLen = Math.PI * 1.15; }  // TR outer (+X,-Z)
      else if (p.id === 3) { outerArcStart = Math.PI * 1.15; outerArcLen = Math.PI * 1.15; } // BL outer (-X,+Z)
      else if (p.id === 4) { outerArcStart = -Math.PI * 0.5; outerArcLen = Math.PI; }        // Bottom-side (+Z)
      else if (p.id === 5) { outerArcStart = -Math.PI * 0.3; outerArcLen = Math.PI * 1.15; } // BR outer (+X,+Z)

      const outerWall = new THREE.Mesh(
        new THREE.CylinderGeometry(
          p.isCorner ? 0.072 : 0.067,
          p.isCorner ? 0.068 : 0.063,
          RAIL_HEIGHT + 0.018,
          20,
          1,
          true,
          outerArcStart,
          outerArcLen,
        ),
        lipRingMat,
      );
      outerWall.material.side = THREE.DoubleSide;
      outerWall.position.set(p.x, TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5 + 0.006, p.z);
      table.add(outerWall);

      // Single sleek gleaming gold metallic pocket casting rim hugging outer rail lip cleanly
      const casting = new THREE.Mesh(
        new THREE.TorusGeometry(
          p.isCorner ? 0.082 : 0.072,
          p.isCorner ? 0.017 : 0.014,
          14,
          28,
          p.isCorner ? Math.PI * 1.48 : Math.PI * 1.06,
        ),
        this.trimMat,
      );
      casting.rotation.x = Math.PI / 2;
      let rotZ = 0;
      if (p.id === 0) rotZ = Math.PI * 0.02;        // TL corner wraps outer top-left cleanly
      else if (p.id === 1) rotZ = Math.PI * 0.97;   // Top side pocket
      else if (p.id === 2) rotZ = -Math.PI * 0.50;  // TR corner wraps outer top-right cleanly
      else if (p.id === 3) rotZ = Math.PI * 0.50;   // BL corner wraps outer bottom-left cleanly
      else if (p.id === 4) rotZ = -Math.PI * 0.03;  // Bottom side pocket
      else if (p.id === 5) rotZ = -Math.PI * 0.98;  // BR corner wraps outer bottom-right cleanly
      casting.rotation.z = rotZ;
      casting.position.set(p.x, TABLE_SURFACE_Y + RAIL_HEIGHT + 0.016, p.z);
      table.add(casting);
    });

    // 3. Six rubber K-66 cushions + angled pocket jaw facings + polished hardwood rails
    const cushionThickness = CUSHION_THICKNESS;
    const railTopY = TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5;
    const longSegLen = HALF_LENGTH - CORNER_MOUTH_GAP - SIDE_MOUTH_GAP;
    const endSegLen = TABLE_WIDTH - CORNER_MOUTH_GAP * 2;
    const jawMat = new THREE.MeshStandardMaterial({
      color: '#1b1d1d',
      roughness: 0.72,
      metalness: 0.04,
    });
    const jawGeoLong = new THREE.BoxGeometry(0.014, RAIL_HEIGHT * 0.96, cushionThickness * 1.12);
    const jawGeoEnd = new THREE.BoxGeometry(cushionThickness * 1.12, RAIL_HEIGHT * 0.96, 0.014);

    const addLongRail = (xCenter: number, sideSign: number) => {
      // Inner rubber cushion
      const cush = new THREE.Mesh(
        new THREE.BoxGeometry(longSegLen, RAIL_HEIGHT, cushionThickness),
        this.cushionMat,
      );
      cush.position.set(xCenter, railTopY, sideSign * (HALF_WIDTH + cushionThickness * 0.5));
      cush.castShadow = true;
      cush.receiveShadow = true;
      table.add(cush);

      // Angled rubber pocket jaw facings flanking pocket mouth ends
      [-1, 1].forEach((endDir) => {
        const jaw = new THREE.Mesh(jawGeoLong, jawMat);
        jaw.position.set(
          xCenter + endDir * (longSegLen * 0.5 + 0.003),
          railTopY,
          sideSign * (HALF_WIDTH + cushionThickness * 0.52),
        );
        jaw.rotation.y = endDir * sideSign * 0.34;
        table.add(jaw);
      });

      // Hardwood rail cap
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(longSegLen + 0.03, RAIL_HEIGHT + 0.022, RAIL_WIDTH),
        this.railWoodMat,
      );
      cap.position.set(
        xCenter,
        TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5 + 0.008,
        sideSign * (HALF_WIDTH + cushionThickness + RAIL_WIDTH * 0.5 - 0.004),
      );
      cap.castShadow = true;
      cap.receiveShadow = true;
      table.add(cap);
    };

    const leftLongX = -(HALF_LENGTH - CORNER_MOUTH_GAP + SIDE_MOUTH_GAP) * 0.5;
    const rightLongX = (HALF_LENGTH - CORNER_MOUTH_GAP + SIDE_MOUTH_GAP) * 0.5;
    addLongRail(leftLongX, -1);
    addLongRail(rightLongX, -1);
    addLongRail(leftLongX, 1);
    addLongRail(rightLongX, 1);

    const addEndRail = (sideSign: number) => {
      const cush = new THREE.Mesh(
        new THREE.BoxGeometry(cushionThickness, RAIL_HEIGHT, endSegLen),
        this.cushionMat,
      );
      cush.position.set(sideSign * (HALF_LENGTH + cushionThickness * 0.5), railTopY, 0);
      cush.castShadow = true;
      cush.receiveShadow = true;
      table.add(cush);

      [-1, 1].forEach((endDir) => {
        const jaw = new THREE.Mesh(jawGeoEnd, jawMat);
        jaw.position.set(
          sideSign * (HALF_LENGTH + cushionThickness * 0.52),
          railTopY,
          endDir * (endSegLen * 0.5 + 0.003),
        );
        jaw.rotation.y = -endDir * sideSign * 0.34;
        table.add(jaw);
      });

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(RAIL_WIDTH, RAIL_HEIGHT + 0.022, endSegLen + 0.03),
        this.railWoodMat,
      );
      cap.position.set(
        sideSign * (HALF_LENGTH + cushionThickness + RAIL_WIDTH * 0.5 - 0.004),
        TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5 + 0.008,
        0,
      );
      cap.castShadow = true;
      cap.receiveShadow = true;
      table.add(cap);
    };
    addEndRail(-1);
    addEndRail(1);

    // 4. Clean rounded corner housings seated strictly UNDER the gold pocket casting arcs (zero double-ring overlap)
    const cornerRadius = 0.056;
    const cornerBodyGeo = new THREE.CylinderGeometry(cornerRadius, cornerRadius, RAIL_HEIGHT + 0.008, 18);
    const outerCornerX = HALF_LENGTH + cushionThickness + RAIL_WIDTH * 0.28;
    const outerCornerZ = HALF_WIDTH + cushionThickness + RAIL_WIDTH * 0.28;
    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].forEach(([sx, sz]) => {
      const capCorner = new THREE.Mesh(cornerBodyGeo, this.railWoodMat);
      capCorner.position.set(
        sx * outerCornerX,
        TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5,
        sz * outerCornerZ,
      );
      capCorner.castShadow = true;
      capCorner.receiveShadow = true;
      table.add(capCorner);
    });

    // 5. Inlaid brass diamond sights (InstancedMesh: 18 tournament markers!)
    const diamondGeo = new THREE.BoxGeometry(0.014, 0.004, 0.014);
    diamondGeo.rotateY(Math.PI / 4);
    const diamonds = new THREE.InstancedMesh(diamondGeo, this.trimMat, 18);
    let dIdx = 0;
    const sightY = TABLE_SURFACE_Y + RAIL_HEIGHT + 0.02;
    const longZOffset = HALF_WIDTH + cushionThickness + RAIL_WIDTH * 0.5;
    for (const sz of [-1, 1]) {
      for (const frac of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
        _dummy.position.set(frac * HALF_LENGTH, sightY, sz * longZOffset);
        _dummy.rotation.set(0, Math.PI / 4, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        diamonds.setMatrixAt(dIdx++, _dummy.matrix);
      }
    }
    const endXOffset = HALF_LENGTH + cushionThickness + RAIL_WIDTH * 0.5;
    for (const sx of [-1, 1]) {
      for (const frac of [-0.5, 0, 0.5]) {
        _dummy.position.set(sx * endXOffset, sightY, frac * HALF_WIDTH);
        _dummy.rotation.set(0, Math.PI / 4, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        diamonds.setMatrixAt(dIdx++, _dummy.matrix);
      }
    }
    diamonds.computeBoundingSphere();
    table.add(diamonds);

    // 6. Beveled wooden apron body & decorative brass trim molding
    const apronW = TABLE_LENGTH + (cushionThickness + RAIL_WIDTH) * 2 - 0.06;
    const apronD = TABLE_WIDTH + (cushionThickness + RAIL_WIDTH) * 2 - 0.06;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(apronW, 0.19, apronD), this.woodMat);
    apron.position.y = TABLE_SURFACE_Y - 0.14;
    apron.castShadow = true;
    apron.receiveShadow = true;
    table.add(apron);

    const trimBand = new THREE.Mesh(
      new THREE.BoxGeometry(apronW + 0.012, 0.016, apronD + 0.012),
      this.trimMat,
    );
    trimBand.position.y = TABLE_SURFACE_Y - 0.21;
    table.add(trimBand);

    // 7. Four turned pedestal legs with brass leveling feet grounded at y = 0
    const legHeight = TABLE_SURFACE_Y - 0.22;
    const legProfile = [
      new THREE.Vector2(0.068, 0),
      new THREE.Vector2(0.085, 0.04),
      new THREE.Vector2(0.064, 0.14),
      new THREE.Vector2(0.095, 0.34),
      new THREE.Vector2(0.072, 0.45),
      new THREE.Vector2(0.105, legHeight),
    ];
    const legGeo = new THREE.LatheGeometry(legProfile, 16);
    const footGeo = new THREE.CylinderGeometry(0.076, 0.082, 0.032, 16);
    [
      [-0.96, -0.49],
      [0.96, -0.49],
      [-0.96, 0.49],
      [0.96, 0.49],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, this.woodMat);
      leg.position.set(lx, 0, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      table.add(leg);

      const foot = new THREE.Mesh(footGeo, this.trimMat);
      foot.position.set(lx, 0.016, lz);
      table.add(foot);
    });

    this.scene.add(table);
  }

  /** Build classic 3-shade overhead billiard lamp fixture (auto-hidden in top-down camera) */
  private buildPendantLights(): void {
    this.pendantGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#c8a35a',
      metalness: 0.92,
      roughness: 0.22,
    });
    const shadeOuterMat = new THREE.MeshStandardMaterial({
      color: '#184231',
      metalness: 0.25,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.85, 12), brassMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 2.24, 0);
    this.pendantGroup.add(bar);

    [-0.72, 0.72].forEach((x) => {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.35, 8), brassMat);
      stem.position.set(x, 2.92, 0);
      this.pendantGroup.add(stem);
    });

    const env = ENVIRONMENT_PRESETS[this.envPreset];
    [-0.68, 0, 0.68].forEach((x) => {
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.19, 24, 1, true),
        shadeOuterMat,
      );
      shade.position.set(x, 2.13, 0);
      this.pendantGroup.add(shade);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 8, 24), brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 2.035, 0);
      this.pendantGroup.add(rim);

      const bulbMat = new THREE.MeshBasicMaterial({ color: env.lampGlow });
      this.lampBulbs.push(bulbMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), bulbMat);
      bulb.position.set(x, 2.06, 0);
      this.pendantGroup.add(bulb);
    });

    this.scene.add(this.pendantGroup);
  }

  /** Build all 16 glossy Aramith Pro-Cup PBR billiard balls with micro-polish roughness & contact shadows */
  private buildBalls(): void {
    const sphereGeo = new THREE.SphereGeometry(BALL_RADIUS, 40, 28);
    const shadowGeo = new THREE.PlaneGeometry(BALL_RADIUS * 2.45, BALL_RADIUS * 2.45);
    const shadowTex = createContactShadowTexture();
    this.sharedBallRoughness = createBallRoughnessTexture();

    for (let id = 0; id < 16; id++) {
      const tex = createBallTexture(id, this.maxAniso);
      this.ballTextures.push(tex);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: tex,
        roughnessMap: this.sharedBallRoughness,
        roughness: 1.0,
        metalness: 0.02,
        clearcoat: 0.72,
        clearcoatRoughness: 0.095,
        envMapIntensity: 0.44,
      });

      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = true;
      mesh.position.set(0, TABLE_SURFACE_Y + BALL_RADIUS, 0);
      this.scene.add(mesh);
      this.ballMeshes.push(mesh);

      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.64,
      });
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(0, TABLE_SURFACE_Y + 0.0025, 0);
      this.scene.add(shadow);
      this.ballShadows.push(shadow);
    }
  }

  /** Build multi-part wooden cue stick with procedural maple shaft, spliced butt & Irish linen wrap */
  private buildCueStick(): void {
    this.cueGroup = new THREE.Group();

    const shaftTex = createCueShaftTexture(this.cueSkin.shaftColor, this.maxAniso);
    const buttTex = createCueButtTexture(this.cueSkin.buttColor, this.cueSkin.accentColor, this.maxAniso);
    const wrapTex = createCueWrapTexture(this.cueSkin.wrapColor, this.maxAniso);

    this.cueShaftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: shaftTex,
      roughness: 0.48,
      metalness: 0.02,
      envMapIntensity: 0.14,
    });
    this.cueButtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: buttTex,
      roughness: 0.34,
      metalness: 0.06,
      envMapIntensity: 0.28,
    });
    this.cueWrapMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wrapTex.map,
      bumpMap: wrapTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.86,
      metalness: 0.0,
    });
    this.cueAccentMat = new THREE.MeshStandardMaterial({
      color: this.cueSkin.accentColor,
      roughness: 0.26,
      metalness: 0.86,
      envMapIntensity: 0.52,
    });
    this.cueTipMat = new THREE.MeshStandardMaterial({
      color: this.cueSkin.tipColor,
      roughness: 0.92,
      metalness: 0.0,
    });

    // Cue lies along local -X starting at x = -0.05 (gap behind cue ball)
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0068, 0.012, 12), this.cueTipMat);
    tip.rotation.z = Math.PI / 2;
    tip.position.x = -0.006;
    this.cueGroup.add(tip);

    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0068, 0.0072, 0.024, 12),
      new THREE.MeshStandardMaterial({ color: '#f2ece1', roughness: 0.28 }),
    );
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.x = -0.024;
    this.cueGroup.add(ferrule);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0108, 0.74, 14), this.cueShaftMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = -0.406;
    shaft.castShadow = !this.isSoftwareGl;
    this.cueGroup.add(shaft);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0112, 0.0114, 0.028, 14), this.cueAccentMat);
    collar.rotation.z = Math.PI / 2;
    collar.position.x = -0.79;
    this.cueGroup.add(collar);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.0114, 0.0135, 0.28, 14), this.cueButtMat);
    forearm.rotation.z = Math.PI / 2;
    forearm.position.x = -0.944;
    forearm.castShadow = !this.isSoftwareGl;
    this.cueGroup.add(forearm);

    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0136, 0.015, 0.24, 14), this.cueWrapMat);
    wrap.rotation.z = Math.PI / 2;
    wrap.position.x = -1.204;
    this.cueGroup.add(wrap);

    const buttSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.0162, 0.16, 14), this.cueButtMat);
    buttSleeve.rotation.z = Math.PI / 2;
    buttSleeve.position.x = -1.404;
    this.cueGroup.add(buttSleeve);

    const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.0152, 0.024, 14), this.cueAccentMat);
    buttCap.rotation.z = Math.PI / 2;
    buttCap.position.x = -1.496;
    this.cueGroup.add(buttCap);

    // Slight natural downward elevation angle like a player bridging over the rail
    this.cueGroup.visible = false;
    this.scene.add(this.cueGroup);
  }

  /** Build crisp anti-aliased aiming ribbons, contact pip, and red illegal-target prohibition marker */
  private buildAimingGuides(): void {
    this.aimGroup = new THREE.Group();

    // Unit horizontal strip geometry lying in XZ plane along +X from 0 to 1
    const unitRibbonGeo = new THREE.PlaneGeometry(1, 1);
    unitRibbonGeo.rotateX(-Math.PI / 2);
    unitRibbonGeo.translate(0.5, 0, 0);

    // Primary cue-ball aiming line: crisp thin semi-transparent white ribbon (DPI-consistent)
    this.aimRibbonMat = new THREE.MeshBasicMaterial({
      color: '#f8f5ee',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimRibbon = new THREE.Mesh(unitRibbonGeo, this.aimRibbonMat);
    this.aimRibbon.renderOrder = 4;
    this.aimGroup.add(this.aimRibbon);

    // Secondary target-ball trajectory: distinct dashed golden/emerald ribbon
    this.objDashTex = createDashedRibbonTexture();
    this.objRibbonMat = new THREE.MeshBasicMaterial({
      color: '#eccb78',
      map: this.objDashTex,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.objRibbon = new THREE.Mesh(unitRibbonGeo, this.objRibbonMat);
    this.objRibbon.renderOrder = 4;
    this.aimGroup.add(this.objRibbon);

    // Cue deflection / bank-shot rebound trajectory: distinct subtle dashed ice-blue ribbon
    this.deflectDashTex = createDashedRibbonTexture();
    this.deflectRibbonMat = new THREE.MeshBasicMaterial({
      color: '#92cef0',
      map: this.deflectDashTex,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.deflectRibbon = new THREE.Mesh(unitRibbonGeo, this.deflectRibbonMat);
    this.deflectRibbon.renderOrder = 4;
    this.aimGroup.add(this.deflectRibbon);

    // Crisp target-contact point pip + outer thin white alignment ring (matches reference contact reticle)
    this.ghostRingMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ghostRing = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_RADIUS * 0.24, 20),
      this.ghostRingMat,
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = TABLE_SURFACE_Y + 0.0058;
    this.ghostRing.renderOrder = 6;
    this.aimGroup.add(this.ghostRing);

    this.ghostOuterRingMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ghostOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 0.88, BALL_RADIUS * 1.04, 32),
      this.ghostOuterRingMat,
    );
    this.ghostOuterRing.rotation.x = -Math.PI / 2;
    this.ghostOuterRing.position.y = TABLE_SURFACE_Y + 0.0056;
    this.ghostOuterRing.renderOrder = 5;
    this.aimGroup.add(this.ghostOuterRing);

    // Subtle selection halo ring under tapped target ball (emerald/gold for legal, crimson for illegal/blocked)
    this.selectedBallRingMat = new THREE.MeshBasicMaterial({
      color: '#ecd095',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectedBallRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 1.16, BALL_RADIUS * 1.54, 36),
      this.selectedBallRingMat,
    );
    this.selectedBallRing.rotation.x = -Math.PI / 2;
    this.selectedBallRing.position.y = TABLE_SURFACE_Y + 0.0046;
    this.selectedBallRing.renderOrder = 3;
    this.selectedBallRing.visible = false;
    this.scene.add(this.selectedBallRing);

    // Small crisp red prohibition marker attached strictly to illegal predicted first-contact balls
    this.illegalMarkerTex = createProhibitionMarkerTexture();
    const illegalMat = new THREE.SpriteMaterial({
      map: this.illegalMarkerTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.illegalMarker = new THREE.Sprite(illegalMat);
    this.illegalMarker.scale.set(BALL_RADIUS * 1.48, BALL_RADIUS * 1.48, 1);
    this.illegalMarker.renderOrder = 8;
    this.illegalMarker.visible = false;
    this.aimGroup.add(this.illegalMarker);

    this.scene.add(this.aimGroup);

    // Ball-in-hand placement halo ring
    this.handHaloMat = new THREE.MeshBasicMaterial({
      color: '#7be0a7',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.handHalo = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 1.25, BALL_RADIUS * 1.72, 36),
      this.handHaloMat,
    );
    this.handHalo.rotation.x = -Math.PI / 2;
    this.handHalo.position.y = TABLE_SURFACE_Y + 0.005;
    this.handHalo.visible = false;
    this.scene.add(this.handHalo);

    // Subtle highlighted legal kitchen zone overlay shown during break-foul placement
    const kitchenLen = HEAD_STRING_X - (-HALF_LENGTH);
    this.kitchenZone = new THREE.Mesh(
      new THREE.PlaneGeometry(kitchenLen, TABLE_WIDTH - 0.02),
      new THREE.MeshBasicMaterial({
        color: '#7be0a7',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.kitchenZone.rotation.x = -Math.PI / 2;
    this.kitchenZone.position.set(-HALF_LENGTH + kitchenLen * 0.5, TABLE_SURFACE_Y + 0.002, 0);
    this.kitchenZone.visible = false;
    this.scene.add(this.kitchenZone);
  }

  private buildParticlePool(): void {
    const geo = new THREE.SphereGeometry(0.0065, 6, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: '#dfeef5',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(geo, mat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.35,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.scene.add(this.particleMesh);
  }

  private spawnBurst(x: number, z: number, count: number, speed = 0.75): void {
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
      const a = Math.random() * Math.PI * 2;
      const s = (0.35 + Math.random() * 0.65) * speed;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.25 + Math.random() * 0.28;
      slot.x = x;
      slot.y = TABLE_SURFACE_Y + BALL_RADIUS * 1.1;
      slot.z = z;
      slot.vx = Math.cos(a) * s;
      slot.vy = 0.35 + Math.random() * 0.6;
      slot.vz = Math.sin(a) * s;
      slot.scale = 0.7 + Math.random() * 0.9;
    }
  }

  // ==================== PUBLIC IMPERATIVE API ====================

  public syncMatchState(
    balls: BallState[],
    phase: MatchPhase,
    options: {
      isAITurn: boolean;
      ballInHand: boolean;
      kitchenOnly: boolean;
      gameplayPhase?: string;
      activeGroup?: BallGroup | null;
      openTable?: boolean;
      isBreakShot?: boolean;
    },
  ): void {
    if (!this.isSimulatingShot) {
      this.ballsState = balls.map((b) => ({ ...b }));
      for (let i = 0; i < 16; i++) {
        this.ballDropY[i] = 0;
      }
      this.syncBallMeshes();
    }
    this.phase = phase;
    if (options.gameplayPhase) this.gameplayPhase = options.gameplayPhase;
    if (options.activeGroup !== undefined) this.activeGroup = options.activeGroup;
    if (options.openTable !== undefined) this.openTable = options.openTable;
    if (options.isBreakShot !== undefined) this.isBreakShot = options.isBreakShot;
    this.isAITurn = options.isAITurn;
    const enteringPlacement = options.ballInHand && !this.ballInHand;
    const exitingPlacement = !options.ballInHand && this.ballInHand;
    this.ballInHand = options.ballInHand;
    this.kitchenOnly = options.kitchenOnly;
    if (!options.ballInHand) {
      if (exitingPlacement) this.resetPointerState();
      this.isDraggingCueBall = false;
      this.placementInvalid = false;
      this.handHaloMat.color.set('#7be0a7');
    } else if (enteringPlacement) {
      this.resetPointerState();
      const cue = this.ballsState.find((b) => b.id === 0);
      const violation =
        cue && !cue.pocketed
          ? getCuePlacementViolation(this.ballsState, cue.x, cue.z, options.kitchenOnly, HEAD_STRING_X)
          : 'bounds';
      const valid = violation === null;
      this.placementInvalid = !valid;
      this.handHaloMat.color.set(valid ? '#7be0a7' : '#e06458');
      this.callbacks.onCuePlacementValidity?.(valid, violation);
    }
  }

  public setAppMode(mode: 'title' | 'playing' | 'paused' | 'gameover'): void {
    const prevMode = this.mode;
    this.mode = mode;
    this.resetPointerState();
    if (mode === 'playing') {
      this.keysHeld.clear();
      if (prevMode !== 'paused') {
        const cue = this.ballsState.find((b) => b.id === 0);
        if (cue && !cue.pocketed) {
          this.aimAngle = normalizeAngle(Math.atan2(-cue.z, 0.635 - cue.x));
        }
        this.applyDefaultCameraAngles();
        this.cameraDirtySnap = true;
        this.lookTargetInit = false;
      }
    }
  }

  private applyDefaultCameraAngles(): void {
    const aspect = this.camera.aspect || 16 / 9;
    const isPortrait = aspect < 1.05;
    this.lastAspectPortrait = isPortrait;
    this.userOrbitActive = false;
    this.camYaw = isPortrait ? Math.PI : Math.PI * 0.5;
    this.camPitch = isPortrait ? 1.14 : 1.06;
    this.camZoom = 1.0;
    this.topZoom = 1.0;
  }

  public resetCameraView(): void {
    this.applyDefaultCameraAngles();
    this.cameraDirtySnap = true;
  }

  public setSafeAreaInsets(topPx: number, bottomPx: number, sidePx = 16): void {
    this.safeTopPx = Math.max(44, topPx);
    this.safeBottomPx = Math.max(58, bottomPx);
    this.safeSidePx = Math.max(12, sidePx);
  }

  public setTouchInteractionMode(mode: 'aim' | 'orbit'): void {
    this.touchMode = mode;
    this.isDraggingAim = false;
    this.isOrbitingCam = false;
    if (mode === 'orbit' && this.cameraMode !== 'topdown') {
      this.userOrbitActive = true;
    } else if (mode === 'aim') {
      this.userOrbitActive = false;
    }
  }

  public setFineAim(enabled: boolean): void {
    this.fineAim = enabled;
  }

  public setPowerAdjusting(active: boolean): void {
    this.isPowerAdjusting = active;
  }

  public setAimAngle(angle: number): void {
    this.aimAngle = normalizeAngle(angle);
  }

  public nudgeAimAngle(deltaRad: number): void {
    if (!this.isAimingAllowed()) return;
    const sens = (this.fineAim ? 0.35 : 1.0) * Math.max(0.4, Math.min(1.8, this.aimSensitivity));
    this.aimAngle = normalizeAngle(this.aimAngle + deltaRad * sens);
    this.callbacks.onAimChange(this.aimAngle);
  }

  public setGuidelineEnabled(enabled: boolean): void {
    this.guidelineEnabled = enabled;
  }

  public setTrajectoryAssist(enabled: boolean): void {
    this.trajectoryAssist = enabled;
  }

  public setBankShotEnabled(enabled: boolean): void {
    this.bankShotEnabled = enabled;
  }

  public setSelectedBallId(id: number | null): void {
    this.selectedBallId = id;
    if (id !== null) {
      const target = this.ballsState.find((b) => b.id === id && !b.pocketed);
      const cue = this.ballsState.find((b) => b.id === 0 && !b.pocketed);
      if (target && cue && this.isAimingAllowed()) {
        this.aimAngle = normalizeAngle(Math.atan2(target.z - cue.z, target.x - cue.x));
        this.callbacks.onAimChange(this.aimAngle);
      }
    }
  }

  public setPower(power: number): void {
    this.power = Math.max(0.05, Math.min(1, power));
  }

  public setSpin(spin: SpinInput): void {
    this.spin = { x: spin.x, y: spin.y };
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    // Cancel any active pointer gesture cleanly WITHOUT altering aimAngle, ball positions, power, spin, or match state.
    this.resetPointerState();
    this.cameraMode = mode;
    this.userOrbitActive = false;
    this.callbacks.onCameraModeSync?.(mode);
  }

  public setScreenOrientation(pref: ScreenOrientationPreference): void {
    if (this.screenOrientation === pref) return;
    this.screenOrientation = pref;
    // Preserve aimAngle, ball positions, power, spin, and match state; only recalculate framing & viewport.
    this.userOrbitActive = false;
    this.resetPointerState();
    this.handleResize();
    this.cameraDirtySnap = true;
  }

  public applyTableSkin(skinId: string): void {
    const skin = TABLE_SKINS.find((t) => t.id === skinId);
    if (!skin) return;
    this.tableSkin = skin;
    const felt = createFeltTextures(skin, this.maxAniso);
    this.feltMat.map?.dispose();
    this.feltMat.bumpMap?.dispose();
    this.feltMat.roughnessMap?.dispose();
    this.feltMat.map = felt.map;
    this.feltMat.bumpMap = felt.bumpMap;
    this.feltMat.roughnessMap = felt.roughnessMap;
    this.feltMat.needsUpdate = true;

    const wood = createWoodTextures(skin.woodColor, this.maxAniso);
    this.woodMat.map?.dispose();
    this.woodMat.bumpMap?.dispose();
    this.woodMat.roughnessMap?.dispose();
    this.woodMat.map = wood.map;
    this.woodMat.bumpMap = wood.bumpMap;
    this.woodMat.roughnessMap = wood.roughnessMap;
    this.woodMat.needsUpdate = true;
    this.railWoodMat.map = wood.map;
    this.railWoodMat.bumpMap = wood.bumpMap;
    this.railWoodMat.roughnessMap = wood.roughnessMap;
    this.railWoodMat.color.set(skin.railColor);
    this.railWoodMat.needsUpdate = true;

    this.cushionMat.color.set(skin.feltDarkColor);
    this.trimMat.color.set(skin.trimColor);
  }

  public applyCueSkin(skinId: string): void {
    const skin = CUE_SKINS.find((c) => c.id === skinId);
    if (!skin) return;
    this.cueSkin = skin;
    const shaftTex = createCueShaftTexture(skin.shaftColor, this.maxAniso);
    const buttTex = createCueButtTexture(skin.buttColor, skin.accentColor, this.maxAniso);
    const wrapTex = createCueWrapTexture(skin.wrapColor, this.maxAniso);

    this.cueShaftMat.map?.dispose();
    this.cueShaftMat.map = shaftTex;
    this.cueShaftMat.needsUpdate = true;

    this.cueButtMat.map?.dispose();
    this.cueButtMat.map = buttTex;
    this.cueButtMat.needsUpdate = true;

    this.cueWrapMat.map?.dispose();
    this.cueWrapMat.bumpMap?.dispose();
    this.cueWrapMat.map = wrapTex.map;
    this.cueWrapMat.bumpMap = wrapTex.bumpMap;
    this.cueWrapMat.needsUpdate = true;

    this.cueAccentMat.color.set(skin.accentColor);
    this.cueTipMat.color.set(skin.tipColor);
  }

  public applyEnvironment(presetId: EnvironmentPresetId): void {
    this.envPreset = presetId;
    const env = ENVIRONMENT_PRESETS[presetId];
    this.scene.background = new THREE.Color(env.bgHex);
    this.scene.fog = new THREE.FogExp2(env.fogHex, 0.055);
    this.renderer.toneMappingExposure = env.exposure;
    this.keyLight.color.set(env.keyColor);
    this.keyLight.intensity = env.keyIntensity;
    this.hemiLight.color.set(env.hemiSky);
    this.hemiLight.groundColor.set(env.hemiGround);
    this.hemiLight.intensity = env.hemiIntensity;

    const wallTex = createWallTexture(env.wallHex, Math.min(4, this.maxAniso));
    this.wallMat.map?.dispose();
    this.wallMat.map = wallTex;
    this.wallMat.color.set(0xffffff);
    this.wallMat.needsUpdate = true;

    this.lampBulbs.forEach((m) => m.color.set(env.lampGlow));
    this.pendantLights.forEach((l) => l.color.set(env.lampGlow));

    const floorTex = createFloorTextures(env.floorHex, this.maxAniso);
    this.floorMat.map?.dispose();
    this.floorMat.roughnessMap?.dispose();
    this.floorMat.map = floorTex.map;
    this.floorMat.roughnessMap = floorTex.roughnessMap;
    this.floorMat.needsUpdate = true;
  }

  public applyGraphicsQuality(q: GameSettings['graphics']): void {
    this.graphicsQuality = q;
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.useBloom = false;
      this.pendantLights.forEach((l) => { l.intensity = 0.42; });
      this.sconceLights.forEach((l) => { l.intensity = 0.24; });
      return;
    }

    if (q === 'low') {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.useBloom = false;
      this.pendantLights.forEach((l) => { l.intensity = 0.36; });
      this.sconceLights.forEach((l) => { l.intensity = 0.0; });
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      this.renderer.shadowMap.enabled = true;
      this.keyLight.shadow.mapSize.set(512, 512);
      this.useBloom = false;
      this.pendantLights.forEach((l) => { l.intensity = 0.44; });
      this.sconceLights.forEach((l) => { l.intensity = 0.20; });
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.shadowMap.enabled = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      // Avoid bloom washout/halos on cue stick and white cue ball
      this.useBloom = false;
      this.pendantLights.forEach((l) => { l.intensity = 0.50; });
      this.sconceLights.forEach((l) => { l.intensity = 0.28; });
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.keyLight.shadow.mapSize.set(2048, 2048);
      // Ultra-subtle HDR lamp glint only (threshold > 1.15 so balls/cue/lines never glow white)
      this.useBloom = Boolean(this.composer && this.bloomPass);
      if (this.bloomPass) {
        this.bloomPass.strength = 0.04;
        this.bloomPass.threshold = 1.15;
        this.bloomPass.radius = 0.14;
      }
      this.pendantLights.forEach((l) => { l.intensity = 0.55; });
      this.sconceLights.forEach((l) => { l.intensity = 0.30; });
    }
    this.keyLight.castShadow = this.renderer.shadowMap.enabled;
    this.keyLight.shadow.map?.dispose();
    this.keyLight.shadow.map = null;
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
  }

  public applyControlSettings(guidelineLength: number, sensitivity: number): void {
    this.guidelineLength = guidelineLength;
    this.aimSensitivity = sensitivity;
  }

  public applyCameraSettings(distance: number, sensitivity: number): void {
    this.cameraDistance = Math.max(0.72, Math.min(1.45, distance));
    this.cameraSensitivity = Math.max(0.4, Math.min(1.8, sensitivity));
  }

  /** Trigger visual cue strike pullback followed by deterministic real-time physics simulation */
  public launchShot(
    commandId: string,
    angle: number,
    power: number,
    spin: SpinInput,
  ): void {
    if (this.isSimulatingShot || this.cueStrikeAnim > 0) return;
    this.resetPointerState();
    this.aimAngle = normalizeAngle(angle);
    this.pendingCommandId = commandId;
    this.pendingCueAngle = angle;
    this.pendingCuePower = power;
    this.pendingCueSpin = { x: spin.x, y: spin.y };
    this.cueStrikeAnim = 0.001; // Kick off strike follow-through animation
    this.phase = 'shooting';
  }

  private beginPhysicsRoll(): void {
    this.isSimulatingShot = true;
    this.simAccumulator = 0;
    this.simElapsed = 0;
    this.simEvents = [];
    this.simPlayedEventIdx = 0;
    this.simTracker = {
      firstContactBallId: null,
      cushionContactsAfterFirstHit: 0,
      breakRailHitSet: new Set<number>(),
      pocketedIds: [],
      cueScratched: false,
    };

    const cue = this.ballsState.find((b) => b.id === 0);
    if (cue && !cue.pocketed) {
      this.spawnBurst(cue.x, cue.z, 8, 0.55);
    }

    applyCueStrike(
      this.ballsState,
      { angle: this.pendingCueAngle, power: this.pendingCuePower, spin: this.pendingCueSpin },
      0,
      this.simEvents,
    );
    poolAudio.playCueStrike(this.pendingCuePower);
    if (this.pendingCuePower > 0.78) {
      this.trauma = Math.min(1, this.trauma + 0.32 * this.pendingCuePower);
    }
    this.userOrbitActive = false;
    this.phase = 'simulating';
    this.callbacks.onSimulationStart?.();
  }

  // ==================== INPUT HANDLING ====================

  private resetPointerState(pointerId?: number): void {
    const dom = this.renderer?.domElement;
    const idToRelease = pointerId ?? this.activePointerId;
    if (dom && idToRelease !== null) {
      try {
        if (dom.hasPointerCapture?.(idToRelease)) {
          dom.releasePointerCapture(idToRelease);
        }
      } catch {
        // Ignore capture release errors for synthetic or already-released pointers
      }
    }
    this.activePointerId = null;
    this.pointerCaptured = false;
    this.isDraggingAim = false;
    this.isOrbitingCam = false;
    this.isDraggingCueBall = false;
    this.lastTopdownAngle = null;
    this.lastPointerEventTime = 0;
  }

  private getPointerTablePoint(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.camera.updateMatrixWorld();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);
    const out = new THREE.Vector3();
    const hit = _raycaster.ray.intersectPlane(_feltPlane, out);
    if (hit) {
      this.lastWorldHit = { x: Number(hit.x.toFixed(4)), z: Number(hit.z.toFixed(4)) };
    }
    return hit;
  }

  /** Accurate screen-to-world raycast picking against non-pocketed object balls (nearest-hit sorted) */
  private pickObjectBallAt(clientX: number, clientY: number): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.camera.updateMatrixWorld();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);

    const activeMeshes: THREE.Object3D[] = [];
    for (let id = 1; id <= 15; id++) {
      const b = this.ballsState.find((s) => s.id === id);
      const mesh = this.ballMeshes[id];
      if (b && !b.pocketed && mesh && mesh.visible) {
        activeMeshes.push(mesh);
      }
    }
    if (activeMeshes.length === 0) return null;

    const hits = _raycaster.intersectObjects(activeMeshes, false);
    if (hits.length > 0) {
      const nearestMesh = hits[0].object;
      const hitId = this.ballMeshes.indexOf(nearestMesh as THREE.Mesh);
      if (hitId >= 1 && hitId <= 15) return hitId;
    }

    // Small forgiving touch radius (1.42x ball radius) so fingertips reliably pick clustered balls on mobile
    let bestId: number | null = null;
    let bestRayDist = Infinity;
    for (let id = 1; id <= 15; id++) {
      const b = this.ballsState.find((s) => s.id === id);
      if (!b || b.pocketed) continue;
      _vec3A.set(b.x, TABLE_SURFACE_Y + BALL_RADIUS, b.z);
      const perpDist = _raycaster.ray.distanceToPoint(_vec3A);
      if (perpDist <= BALL_RADIUS * 1.48) {
        const camDist = _raycaster.ray.origin.distanceTo(_vec3A);
        if (camDist < bestRayDist) {
          bestRayDist = camDist;
          bestId = id;
        }
      }
    }
    return bestId;
  }

  private selectObjectBall(ballId: number): void {
    const cue = this.ballsState.find((b) => b.id === 0 && !b.pocketed);
    const target = this.ballsState.find((b) => b.id === ballId && !b.pocketed);
    if (!cue || !target || !this.isAimingAllowed()) return;
    this.selectedBallId = ballId;
    this.aimAngle = normalizeAngle(Math.atan2(target.z - cue.z, target.x - cue.x));
    this.callbacks.onAimChange(this.aimAngle);
    this.callbacks.onTargetBallSelect?.(ballId);
  }

  private isPlacementActive(): boolean {
    return this.ballInHand && !this.isAITurn && !this.isSimulatingShot && this.cueStrikeAnim === 0;
  }

  private isAimingAllowed(): boolean {
    return (
      this.mode === 'playing' &&
      this.phase === 'aiming' &&
      !this.isAITurn &&
      !this.isSimulatingShot &&
      !this.isPlacementActive() &&
      this.cueStrikeAnim === 0
    );
  }

  private isTopdownCameraSettled(): boolean {
    return (
      this.camera.position.y > TABLE_SURFACE_Y + 1.4 &&
      Math.hypot(
        this.camera.position.x - this.lookTarget.x,
        this.camera.position.z - this.lookTarget.z,
      ) < 0.25
    );
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.mode !== 'playing' || this.isSimulatingShot || this.cueStrikeAnim > 0) return;
    if (this.activePointerId !== null && this.activePointerId !== e.pointerId) {
      const now = performance.now();
      const stale =
        !this.pointerCaptured || now - this.lastPointerEventTime > 1500;
      const isSecondaryTouch = e.pointerType === 'touch' && !e.isPrimary;
      if (!stale || isSecondaryTouch) return;
      // Recover cleanly if a previous pointerup/pointercancel was dropped (e.g. WebView/iframe edge)
      this.resetPointerState();
    }
    poolAudio.unlock();

    this.activePointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerDownTime = performance.now();
    this.pointerDownBallId = this.isAimingAllowed() ? this.pickObjectBallAt(e.clientX, e.clientY) : null;
    this.lastPointerEventTime = this.pointerDownTime;

    // Acquire pointer capture so dragging outside canvas or fast mobile swipes never lose ownership
    try {
      this.renderer.domElement.setPointerCapture?.(e.pointerId);
      this.pointerCaptured = Boolean(this.renderer.domElement.hasPointerCapture?.(e.pointerId));
    } catch {
      this.pointerCaptured = false;
    }

    // Explicit camera orbit controls in 3D modes (right mouse button, Shift key, or Orbit touch toggle).
    // In Overhead (topdown) mode the orbit toggle is hidden, so primary left/touch always aims instead of locking!
    if (
      this.cameraMode !== 'topdown' &&
      (e.button === 2 || e.shiftKey || this.touchMode === 'orbit' || this.isAITurn)
    ) {
      if (!this.userOrbitActive) {
        const isPortrait = this.camera.aspect < 1.05;
        this.camYaw = isPortrait ? Math.PI : Math.PI * 0.5;
        this.camPitch = isPortrait ? 1.08 : 0.96;
        this.userOrbitActive = true;
      }
      this.isOrbitingCam = true;
      return;
    }

    if (this.cameraMode === 'topdown' && (e.button === 2 || this.isAITurn)) {
      this.resetPointerState(e.pointerId);
      return;
    }

    // During CUE_BALL_PLACEMENT, ANY click/drag on the table moves the cue ball — never aim!
    if (this.isPlacementActive()) {
      const pt = this.getPointerTablePoint(e.clientX, e.clientY);
      this.isDraggingCueBall = true;
      if (pt) this.applyCuePlacementAt(pt.x, pt.z);
      return;
    }

    if (!this.isAimingAllowed()) {
      this.resetPointerState(e.pointerId);
      return;
    }

    const cue = this.ballsState.find((b) => b.id === 0);
    if (!cue || cue.pocketed) {
      this.resetPointerState(e.pointerId);
      return;
    }

    if (this.cameraMode === 'topdown') {
      // Incremental table-plane raycast aiming in settled overhead Top-Down mode
      const pt = this.getPointerTablePoint(e.clientX, e.clientY);
      this.isDraggingAim = true;
      if (pt && this.isTopdownCameraSettled()) {
        const distFromCue = Math.hypot(pt.x - cue.x, pt.z - cue.z);
        this.lastTopdownAngle =
          distFromCue > 0.12 ? Math.atan2(pt.z - cue.z, pt.x - cue.x) : null;
      } else {
        this.lastTopdownAngle = null;
      }
    } else {
      // Responsive continuous 360° screen-space aiming in close-up immersive player view
      this.userOrbitActive = false;
      this.isDraggingAim = true;
      this.getPointerTablePoint(e.clientX, e.clientY);
    }
  }

  private applyCuePlacementAt(rawX: number, rawZ: number): void {
    const clampedX = Math.max(
      -HALF_LENGTH + BALL_RADIUS + 0.008,
      Math.min(this.kitchenOnly ? HEAD_STRING_X : HALF_LENGTH - BALL_RADIUS - 0.008, rawX),
    );
    const clampedZ = Math.max(
      -HALF_WIDTH + BALL_RADIUS + 0.008,
      Math.min(HALF_WIDTH - BALL_RADIUS - 0.008, rawZ),
    );
    const violation = getCuePlacementViolation(
      this.ballsState,
      clampedX,
      clampedZ,
      this.kitchenOnly,
      HEAD_STRING_X,
    );
    if (violation === null) {
      const cue = this.ballsState.find((b) => b.id === 0);
      if (cue) {
        cue.x = clampedX;
        cue.z = clampedZ;
        this.placementInvalid = false;
        this.handHaloMat.color.set('#7be0a7');
        this.callbacks.onCueBallMoved(clampedX, clampedZ);
        this.callbacks.onCuePlacementValidity?.(true, null);
      }
    } else {
      this.placementInvalid = true;
      this.handHaloMat.color.set('#e06458');
      this.callbacks.onCuePlacementValidity?.(false, violation);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.mode !== 'playing') return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    // Release stuck mouse drag if pointerup was missed outside the viewport/iframe
    if (
      this.activePointerId !== null &&
      e.pointerType === 'mouse' &&
      e.buttons === 0 &&
      (this.isDraggingAim || this.isOrbitingCam || this.isDraggingCueBall)
    ) {
      this.resetPointerState(e.pointerId);
      return;
    }

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastPointerEventTime = performance.now();

    if (this.isDraggingCueBall && this.isPlacementActive()) {
      const pt = this.getPointerTablePoint(e.clientX, e.clientY);
      if (pt) this.applyCuePlacementAt(pt.x, pt.z);
      return;
    }

    if (this.isOrbitingCam && this.cameraMode !== 'topdown') {
      const camSens = this.cameraSensitivity;
      this.camYaw -= dx * 0.0052 * camSens;
      this.camPitch = Math.max(0.24, Math.min(1.22, this.camPitch + dy * 0.0046 * camSens));
      return;
    }

    if (this.isDraggingAim && this.isAimingAllowed()) {
      const cue = this.ballsState.find((b) => b.id === 0);
      if (!cue || cue.pocketed) return;
      const modeSens = this.cameraMode === 'precision' ? 0.62 : 1.0;
      const sens = (this.fineAim ? 0.24 : 1.0) * modeSens * Math.max(0.4, Math.min(1.8, this.aimSensitivity));

      if (this.cameraMode === 'topdown') {
        const pt = this.getPointerTablePoint(e.clientX, e.clientY);
        if (pt && this.isTopdownCameraSettled()) {
          const distFromCue = Math.hypot(pt.x - cue.x, pt.z - cue.z);
          if (distFromCue > 0.12) {
            const curPointerAngle = Math.atan2(pt.z - cue.z, pt.x - cue.x);
            if (this.lastTopdownAngle !== null) {
              const rawDelta = normalizeAngleDelta(curPointerAngle - this.lastTopdownAngle);
              this.aimAngle = normalizeAngle(this.aimAngle + rawDelta * sens);
              this.callbacks.onAimChange(this.aimAngle);
            }
            this.lastTopdownAngle = curPointerAngle;
          } else {
            this.lastTopdownAngle = null;
            this.aimAngle = normalizeAngle(
              this.aimAngle + dx * 0.0048 * sens - dy * 0.0012 * sens,
            );
            this.callbacks.onAimChange(this.aimAngle);
          }
        } else {
          // Camera still transitioning into overhead view: fall back smoothly to screen-space drag
          this.lastTopdownAngle = null;
          this.aimAngle = normalizeAngle(
            this.aimAngle + dx * 0.0048 * sens - dy * 0.0012 * sens,
          );
          this.callbacks.onAimChange(this.aimAngle);
        }
      } else {
        // Responsive 360° free aiming with horizontal primary control + gentle vertical micro-adjustment
        this.aimAngle = normalizeAngle(
          this.aimAngle + dx * 0.0048 * sens - dy * 0.0012 * sens,
        );
        this.getPointerTablePoint(e.clientX, e.clientY);
        this.callbacks.onAimChange(this.aimAngle);
      }
    }
  }

  private handlePointerUp(e?: PointerEvent): void {
    if (e && this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    if (e && this.isDraggingAim && this.isAimingAllowed() && this.pointerDownBallId !== null) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      const elapsed = performance.now() - this.pointerDownTime;
      if (moved < 9 && elapsed < 380) {
        this.selectObjectBall(this.pointerDownBallId);
      }
    }
    this.pointerDownBallId = null;
    this.resetPointerState(e?.pointerId);
  }

  private handlePointerCancel(e?: PointerEvent): void {
    if (e && this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    this.pointerDownBallId = null;
    this.resetPointerState(e?.pointerId);
  }

  private handleWheel(e: WheelEvent): void {
    if (this.mode !== 'playing') return;
    e.preventDefault();
    if (this.cameraMode !== 'topdown') {
      this.camZoom = Math.max(0.72, Math.min(1.38, this.camZoom + e.deltaY * 0.0007));
    } else {
      this.topZoom = Math.max(0.72, Math.min(1.4, this.topZoom + e.deltaY * 0.0007));
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.keysHeld.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysHeld.delete(e.code);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    const isPortrait = this.camera.aspect < 1.05;
    this.camera.fov = isPortrait ? 52 : 40;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
    this.bloomPass?.resolution.set(width, height);

    if (isPortrait !== this.lastAspectPortrait) {
      this.applyDefaultCameraAngles();
      this.cameraDirtySnap = true;
    }
  }

  // ==================== LOOP ====================

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.update(dt);
    if (this.useBloom && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private update(dt: number): void {
    // Keyboard continuous fine-aiming during player turn (NEVER moves camera!)
    if (this.isAimingAllowed()) {
      const fineMul =
        this.fineAim || this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight')
          ? 0.25
          : 0.92;
      const fineSpeed = fineMul * this.aimSensitivity;
      if (this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA')) {
        this.aimAngle = normalizeAngle(this.aimAngle - fineSpeed * dt);
        this.callbacks.onAimChange(this.aimAngle);
      }
      if (this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD')) {
        this.aimAngle = normalizeAngle(this.aimAngle + fineSpeed * dt);
        this.callbacks.onAimChange(this.aimAngle);
      }
    }

    // Cue strike pullback -> snap forward animation
    if (this.cueStrikeAnim > 0) {
      this.cueStrikeAnim += dt * 4.2;
      if (this.cueStrikeAnim >= 1.0) {
        this.cueStrikeAnim = 0;
        this.cuePullOffset = 0;
        this.beginPhysicsRoll();
      } else {
        const p = this.cueStrikeAnim;
        this.cuePullOffset =
          p < 0.52
            ? 0.03 + p * 0.28 * this.pendingCuePower
            : (1 - p) * 0.36 * this.pendingCuePower - 0.015;
      }
    } else if (this.isPowerAdjusting) {
      // Smooth dynamic pullback when dragging power slider (matches exact applied shot strength!)
      const targetPull = this.power * 0.22;
      this.cuePullOffset = THREE.MathUtils.damp(this.cuePullOffset, targetPull, 14, dt);
    } else {
      // Subtle realistic resting bridge pullback proportional to set power (tip stays near cue ball)
      const targetPull = 0.012 + this.power * 0.055;
      this.cuePullOffset = THREE.MathUtils.damp(this.cuePullOffset, targetPull, 10, dt);
    }

    // Advance deterministic 240Hz physics while balls are rolling
    if (this.isSimulatingShot && this.mode === 'playing') {
      this.simAccumulator += dt;
      let settled = false;
      while (this.simAccumulator >= FIXED_DT && !settled) {
        this.simAccumulator -= FIXED_DT;
        this.simElapsed += FIXED_DT;
        settled = stepPhysics(
          this.ballsState,
          FIXED_DT,
          this.simElapsed,
          this.simEvents,
          this.simTracker,
        );
        if (this.simElapsed >= 10.0) settled = true;
      }

      // Trigger audio & particle bursts for newly generated physics events
      while (this.simPlayedEventIdx < this.simEvents.length) {
        const ev = this.simEvents[this.simPlayedEventIdx++];
        if (ev.type === 'ball_ball') {
          if (ev.intensity > 0.04) {
            poolAudio.playBallCollision(ev.intensity);
            if (ev.intensity > 0.35) {
              this.spawnBurst(ev.x, ev.z, 5, 0.55);
              this.trauma = Math.min(1, this.trauma + ev.intensity * 0.14);
            }
          }
        } else if (ev.type === 'cushion') {
          poolAudio.playCushion(ev.intensity);
        } else if (ev.type === 'pocket') {
          poolAudio.playPocketDrop();
        }
      }

      if (settled) {
        this.isSimulatingShot = false;
        const result: ShotResult = {
          balls: this.ballsState.map((b) => ({ ...b })),
          events: this.simEvents,
          firstContactBallId: this.simTracker.firstContactBallId,
          pocketedIds: this.simTracker.pocketedIds,
          cueScratched: this.simTracker.cueScratched,
          cushionContactsAfterFirstHit: this.simTracker.cushionContactsAfterFirstHit,
          breakRailHitBallIds: Array.from(this.simTracker.breakRailHitSet),
          settled: true,
          duration: this.simElapsed,
        };
        this.callbacks.onShotComplete(result, this.pendingCommandId);
      }
    }

    this.syncBallMeshes(dt);
    this.updateCueAndGuides();
    this.updateParticles(dt);
    this.updateCamera(dt);
  }

  private syncBallMeshes(dt = 0.016): void {
    for (let i = 0; i < this.ballsState.length; i++) {
      const b = this.ballsState[i];
      const mesh = this.ballMeshes[b.id];
      const shadow = this.ballShadows[b.id];
      if (!mesh || !shadow) continue;

      if (b.pocketed) {
        // Animate subtle drop into pocket depth before hiding cleanly
        this.ballDropY[b.id] = Math.min(0.16, this.ballDropY[b.id] + dt * 0.85);
        mesh.visible = this.ballDropY[b.id] < 0.14;
        shadow.visible = false;
        mesh.position.set(b.x, TABLE_SURFACE_Y + BALL_RADIUS - this.ballDropY[b.id], b.z);
      } else {
        mesh.visible = true;
        shadow.visible = true;
        mesh.position.set(b.x, TABLE_SURFACE_Y + BALL_RADIUS, b.z);
        _quat.set(b.qx, b.qy, b.qz, b.qw);
        mesh.quaternion.copy(_quat);
        shadow.position.set(b.x, TABLE_SURFACE_Y + 0.0025, b.z);
      }
    }
  }

  private updateCueAndGuides(): void {
    const cueBall = this.ballsState.find((b) => b.id === 0);
    const inPlaying = this.mode === 'playing' && !this.isSimulatingShot && cueBall && !cueBall.pocketed;

    // 1. CUE_BALL_PLACEMENT state: HIDE cue stick, selection ring & ALL aiming lines; show ONLY placement halo & kitchen zone
    if (inPlaying && this.isPlacementActive()) {
      this.cueGroup.visible = false;
      this.aimGroup.visible = false;
      this.selectedBallRing.visible = false;
      this.handHalo.visible = true;
      this.handHalo.position.set(cueBall.x, TABLE_SURFACE_Y + 0.005, cueBall.z);
      const pulse = 1.0 + Math.sin(performance.now() * 0.006) * 0.08;
      this.handHalo.scale.set(pulse, pulse, 1);
      this.handHaloMat.color.set(this.placementInvalid ? '#e06458' : '#7be0a7');
      this.kitchenZone.visible = this.kitchenOnly;
      return;
    }

    this.handHalo.visible = false;
    this.kitchenZone.visible = false;

    const showCue =
      inPlaying &&
      (this.phase === 'aiming' || this.phase === 'shooting' || this.phase === 'ai_thinking');

    if (!showCue || !cueBall) {
      this.cueGroup.visible = false;
      this.aimGroup.visible = false;
      this.selectedBallRing.visible = false;
      return;
    }

    // 2. Cue stick collinear with exact shot vector (tip stops at BALL_RADIUS + pullback gap)
    this.cueGroup.visible = true;
    const dirX = Math.cos(this.aimAngle);
    const dirZ = Math.sin(this.aimAngle);
    const tipDistBehindCenter = BALL_RADIUS + 0.004 + this.cuePullOffset;

    this.cueGroup.position.set(
      cueBall.x - dirX * tipDistBehindCenter,
      TABLE_SURFACE_Y + BALL_RADIUS,
      cueBall.z - dirZ * tipDistBehindCenter,
    );
    // Local +X is aim direction -> rotate Y by -aimAngle; slight natural bridge elevation
    this.cueGroup.rotation.set(0, -this.aimAngle, -0.032);

    // 3. Aiming prediction lines (hidden when AI is thinking or cue is mid-strike)
    if (this.isAITurn || this.phase === 'shooting') {
      this.aimGroup.visible = false;
      this.selectedBallRing.visible = false;
      this.lastAimGuide = null;
      return;
    }

    const pred = predictShotGuide(this.ballsState, this.aimAngle, undefined, this.spin);
    if (!pred) {
      this.aimGroup.visible = false;
      this.selectedBallRing.visible = false;
      this.illegalMarker.visible = false;
      this.lastAimGuide = null;
      return;
    }

    const isTargetLegal =
      pred.targetBallId !== null
        ? isLegalFirstContactBall(
            pred.targetBallId,
            this.ballsState,
            this.activeGroup,
            this.openTable,
            this.isBreakShot,
          )
        : null;

    this.lastAimGuide = {
      distance: Number(pred.distance.toFixed(4)),
      targetBallId: pred.targetBallId,
      isTargetLegal,
      hitX: Number(pred.hitX.toFixed(4)),
      hitZ: Number(pred.hitZ.toFixed(4)),
      hitCushion: pred.hitCushion,
      hitPocketIndex: pred.hitPocketIndex,
      targetPocketIndex: pred.targetPocketIndex,
      reboundPocketIndex: pred.reboundPocketIndex,
    };

    this.aimGroup.visible = true;
    const y = TABLE_SURFACE_Y + 0.0052;
    const guideScale = Math.max(0.35, Math.min(1.0, this.guidelineLength));

    const placeRibbon = (
      mesh: THREE.Mesh,
      startX: number,
      startZ: number,
      endX: number,
      endZ: number,
      width: number,
      dashTex?: THREE.CanvasTexture,
      dashLen = 0.068,
    ) => {
      const dx = endX - startX;
      const dz = endZ - startZ;
      const len = Math.hypot(dx, dz);
      if (len < 0.012) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.position.set(startX, y, startZ);
      mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
      mesh.scale.set(len, 1, width);
      if (dashTex) {
        dashTex.repeat.set(len / dashLen, 1);
      }
    };

    // Highlight tapped target ball with subtle halo ring (stays strictly on non-pocketed target ball)
    if (this.selectedBallId !== null) {
      const selBall = this.ballsState.find((b) => b.id === this.selectedBallId && !b.pocketed);
      if (selBall) {
        const selLegal = isLegalFirstContactBall(
          selBall.id,
          this.ballsState,
          this.activeGroup,
          this.openTable,
          this.isBreakShot,
        );
        const pulse = 1.0 + Math.sin(performance.now() * 0.0065) * 0.04;
        this.selectedBallRing.visible = true;
        this.selectedBallRing.position.set(selBall.x, TABLE_SURFACE_Y + 0.0046, selBall.z);
        this.selectedBallRing.scale.set(pulse, pulse, 1);
        this.selectedBallRingMat.color.set(selLegal ? '#ecd095' : '#ef4444');
      } else {
        this.selectedBallRing.visible = false;
        this.selectedBallId = null;
      }
    } else {
      this.selectedBallRing.visible = false;
    }

    // 1. Primary cue-ball aiming guideline (controlled by Guideline toggle)
    if (this.guidelineEnabled) {
      this.aimRibbonMat.color.set('#ffffff');
      this.aimRibbonMat.opacity = isTargetLegal === false ? 0.62 : 0.90;
      placeRibbon(this.aimRibbon, pred.cueStartX, pred.cueStartZ, pred.hitX, pred.hitZ, 0.0046);
    } else {
      this.aimRibbon.visible = false;
    }

    // 2. Crisp contact reticle (white ring + tiny colored center dot matching reference screenshot)
    const showReticle = this.guidelineEnabled || this.trajectoryAssist;
    this.ghostRing.visible = showReticle;
    this.ghostOuterRing.visible = showReticle;
    if (showReticle) {
      this.ghostRing.position.set(pred.hitX, y + 0.0008, pred.hitZ);
      this.ghostOuterRing.position.set(pred.hitX, y + 0.0006, pred.hitZ);
      if (isTargetLegal === false) {
        this.ghostRingMat.color.set('#ef4444');
        this.ghostOuterRingMat.color.set('#fca5a5');
      } else if (pred.hitPocketIndex !== null) {
        this.ghostRingMat.color.set('#6fe0a4');
        this.ghostOuterRingMat.color.set('#d1fae5');
      } else if (pred.hitCushion) {
        this.ghostRingMat.color.set('#92cef0');
        this.ghostOuterRingMat.color.set('#e0f2fe');
      } else {
        this.ghostRingMat.color.set('#ef4444');
        this.ghostOuterRingMat.color.set('#ffffff');
      }
    }

    // 3. Red prohibition marker attached cleanly to the actual predicted first-contact illegal ball ONLY
    if (pred.targetBallId !== null && isTargetLegal === false) {
      const targetBall = this.ballsState.find((b) => b.id === pred.targetBallId);
      if (targetBall && !targetBall.pocketed) {
        this.illegalMarker.visible = true;
        this.illegalMarker.position.set(
          targetBall.x,
          TABLE_SURFACE_Y + BALL_RADIUS,
          targetBall.z,
        );
      } else {
        this.illegalMarker.visible = false;
      }
    } else {
      this.illegalMarker.visible = false;
    }

    // 4. Target-ball trajectory (Aim Assist toggle) & cushion rebound (Bank Shot toggle) — independent!
    if (pred.targetBallId !== null) {
      if (this.trajectoryAssist) {
        const rawObjLen = Math.hypot(
          pred.targetEndX - pred.targetStartX,
          pred.targetEndZ - pred.targetStartZ,
        );
        const maxObjLen =
          pred.targetPocketIndex !== null
            ? rawObjLen
            : Math.min(rawObjLen, Math.max(0.45, 2.85 * guideScale));
        const endObjX = pred.targetStartX + pred.targetDirX * maxObjLen;
        const endObjZ = pred.targetStartZ + pred.targetDirZ * maxObjLen;
        this.objRibbonMat.color.set(
          isTargetLegal === false
            ? '#ef7373'
            : pred.targetPocketIndex !== null
              ? '#e8fff3'
              : '#f6f3ec',
        );
        this.objRibbonMat.opacity = isTargetLegal === false ? 0.48 : 0.88;
        placeRibbon(
          this.objRibbon,
          pred.targetStartX,
          pred.targetStartZ,
          endObjX,
          endObjZ,
          0.0040,
          this.objDashTex,
          0.072,
        );

        // Short stun deflection line for cue ball (suppressed on illegal shots for clarity)
        if (isTargetLegal === false) {
          this.deflectRibbon.visible = false;
        } else {
          const rawDefLen = Math.hypot(pred.deflectEndX - pred.hitX, pred.deflectEndZ - pred.hitZ);
          const clampedDefLen = Math.min(rawDefLen, Math.max(0.14, 0.44 * guideScale));
          this.deflectRibbonMat.color.set('#b8ead4');
          this.deflectRibbonMat.opacity = 0.62;
          placeRibbon(
            this.deflectRibbon,
            pred.hitX,
            pred.hitZ,
            pred.hitX + pred.deflectDirX * clampedDefLen,
            pred.hitZ + pred.deflectDirZ * clampedDefLen,
            0.0030,
            this.deflectDashTex,
            0.056,
          );
        }
      } else {
        this.objRibbon.visible = false;
        this.deflectRibbon.visible = false;
      }
    } else if (pred.hitCushion) {
      this.objRibbon.visible = false;
      if (this.bankShotEnabled) {
        const rawRebLen = Math.hypot(pred.deflectEndX - pred.hitX, pred.deflectEndZ - pred.hitZ);
        const clampedRebLen =
          pred.reboundPocketIndex !== null
            ? rawRebLen
            : Math.min(rawRebLen, Math.max(0.36, 2.2 * guideScale));
        this.deflectRibbonMat.color.set(
          pred.reboundPocketIndex !== null ? '#6fe0a4' : '#92cef0',
        );
        this.deflectRibbonMat.opacity = pred.reboundPocketIndex !== null ? 0.88 : 0.78;
        placeRibbon(
          this.deflectRibbon,
          pred.hitX,
          pred.hitZ,
          pred.hitX + pred.deflectDirX * clampedRebLen,
          pred.hitZ + pred.deflectDirZ * clampedRebLen,
          0.0036,
          this.deflectDashTex,
          0.068,
        );
      } else {
        this.deflectRibbon.visible = false;
      }
    } else {
      this.objRibbon.visible = false;
      this.deflectRibbon.visible = false;
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= 2.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const s = p.scale * (1 - p.life / p.maxLife);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Exact perspective NDC frustum fitter: binary-searches the tightest camera distance so ALL outer table
   * rail corners and all 6 pocket rims sit snugly inside the unobstructed HUD safe area with minimal floor waste.
   */
  private computeFittedTablePose(
    yaw: number,
    pitch: number,
    zoom: number,
    isTopDown: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    const viewW = Math.max(320, this.container.clientWidth || window.innerWidth);
    const viewH = Math.max(240, this.container.clientHeight || window.innerHeight);
    const aspect = viewW / viewH;
    const isPortrait = aspect < 1.05;

    const topFrac = Math.min(0.28, this.safeTopPx / viewH);
    const bottomFrac = Math.min(0.32, this.safeBottomPx / viewH);
    const sideFrac = Math.min(isPortrait ? 0.24 : 0.20, this.safeSidePx / viewW);

    const usableV = Math.max(0.46, 1.0 - topFrac - bottomFrac);
    const usableH = Math.max(isPortrait ? 0.48 : 0.56, 1.0 - sideFrac * 2);
    const ndcBottom = -1 + 2 * bottomFrac;
    const ndcTop = 1 - 2 * topFrac;
    const ndcCenterY = (ndcBottom + ndcTop) * 0.5;

    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const tanV = Math.tan(vFov * 0.5);
    const tanH = tanV * aspect;

    const tableCenterY = TABLE_SURFACE_Y + 0.02;

    if (isTopDown) {
      // True centered vertical top-down view with tight clean border so the table fills the viewport
      const tightMargin = 1.035;
      if (isPortrait) {
        // Portrait top-down: align long table axis vertically (+X toward top of screen)
        outUp.set(1, 0, 0);
        const halfScreenH = TABLE_OUTER_HALF_X * tightMargin;
        const halfScreenW = TABLE_OUTER_HALF_Z * tightMargin;
        const distH = halfScreenH / (tanV * usableV);
        const distW = halfScreenW / (tanH * usableH);
        const dist = Math.max(distH, distW) * zoom;
        const shiftX = -ndcCenterY * dist * tanV;
        outPos.set(shiftX, tableCenterY + dist, 0);
        outLook.set(shiftX, tableCenterY, 0);
      } else {
        // Landscape top-down: align long table axis horizontally (-Z toward top of screen)
        outUp.set(0, 0, -1);
        const halfScreenW = TABLE_OUTER_HALF_X * tightMargin;
        const halfScreenH = TABLE_OUTER_HALF_Z * tightMargin;
        const distW = halfScreenW / (tanH * usableH);
        const distH = halfScreenH / (tanV * usableV);
        const dist = Math.max(distW, distH) * zoom;
        const shiftZ = ndcCenterY * dist * tanV;
        outPos.set(0, tableCenterY + dist, shiftZ);
        outLook.set(0, tableCenterY, shiftZ);
      }
      return;
    }

    // Elevated three-quarter perspective camera basis
    outUp.set(0, 1, 0);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);

    const offsetX = cp * cy;
    const offsetY = sp;
    const offsetZ = cp * sy;

    _camForward.set(-offsetX, -offsetY, -offsetZ).normalize();
    _camRight.crossVectors(_camForward, outUp).normalize();
    _camUp.crossVectors(_camRight, _camForward).normalize();

    const yMin = TABLE_SURFACE_Y - 0.01;
    const yMax = TABLE_SURFACE_Y + RAIL_HEIGHT + 0.032;
    const hx = TABLE_OUTER_HALF_X + 0.015;
    const hz = TABLE_OUTER_HALF_Z + 0.015;
    const maxSpanX = usableH * 1.94; // [-usableH*0.97, +usableH*0.97]
    const maxSpanY = usableV * 1.92; // vertical span inside safe window [ndcBottom, ndcTop]

    // Measure actual projected NDC bounding box at distance d along view ray from table center
    const measureBounds = (d: number) => {
      _vec3A.set(0, tableCenterY, 0).addScaledVector(_camForward, -d);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (const py of [yMin, yMax]) {
            _vec3C.set(sx * hx - _vec3A.x, py - _vec3A.y, sz * hz - _vec3A.z);
            const zCam = _vec3C.dot(_camForward);
            if (zCam <= 0.14) return null;
            const nx = _vec3C.dot(_camRight) / (zCam * tanH);
            const ny = _vec3C.dot(_camUp) / (zCam * tanV);
            if (nx < minX) minX = nx;
            if (nx > maxX) maxX = nx;
            if (ny < minY) minY = ny;
            if (ny > maxY) maxY = ny;
          }
        }
      }
      return { minX, maxX, minY, maxY };
    };

    const fitsAt = (d: number): boolean => {
      const b = measureBounds(d);
      if (!b) return false;
      return b.maxX - b.minX <= maxSpanX && b.maxY - b.minY <= maxSpanY;
    };

    // Binary search the tightest camera distance fitting all outer table rails & 6 pockets cleanly
    let lo = 0.95;
    let hi = 7.4;
    if (!fitsAt(hi)) {
      lo = hi;
    } else {
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) * 0.5;
        if (fitsAt(mid)) hi = mid;
        else lo = mid;
      }
    }

    const finalDist = hi * zoom;
    const finalBounds = measureBounds(finalDist);
    // Shift camera target along _camUp so the actual projected table midpoint lands exactly at ndcCenterY
    // (eliminates wasted background/wall space caused by perspective foreshortening of the far rail).
    const projectedMidY = finalBounds ? (finalBounds.minY + finalBounds.maxY) * 0.5 : 0;
    const shiftUp = (projectedMidY - ndcCenterY) * finalDist * tanV;
    outLook.set(0, tableCenterY, 0).addScaledVector(_camUp, shiftUp);
    outPos.copy(outLook).addScaledVector(_camForward, -finalDist);
  }

  /**
   * 1. STANDARD GAMEPLAY (Default): Stationary elevated horizontal club perspective matching
   * the reference layout — large centered table between left Power bar and right Aim Slider,
   * all six gold-trimmed pockets clearly visible, cue stick rotates freely 360° around the cue ball.
   */
  private computeStandardGameplayPose(
    isPortrait: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    const userDist = this.cameraDistance * this.camZoom;
    const fineMul = this.fineAim ? 0.96 : 1.0;
    const shotPush = this.cueStrikeAnim > 0 ? 0.98 : 1.0;

    // Landscape: true horizontal rectangular table framing (side-on elevated view matching reference image).
    // Portrait: vertically oriented table framing so long axis fits tall mobile screens cleanly.
    const yaw = isPortrait ? Math.PI : Math.PI * 0.5;
    const pitch = isPortrait ? 1.14 : 1.06;
    const zoom = Math.max(0.76, userDist * fineMul * shotPush);

    this.computeFittedTablePose(yaw, pitch, zoom, false, outPos, outLook, outUp);

    // Keep camera safely inside club room walls & comfortably elevated above table rails
    outPos.x = Math.max(-4.85, Math.min(4.85, outPos.x));
    outPos.z = Math.max(-3.75, Math.min(3.75, outPos.z));
    outPos.y = Math.max(TABLE_SURFACE_Y + RAIL_HEIGHT + 0.68, Math.min(4.3, outPos.y));
  }

  /**
   * 2. PRECISION AIM: Dedicated close-up aiming camera aligned strictly along the world-space shot vector.
   * Keeps the cue ball, cue stick shaft/tip, and predicted target ball clearly visible without clipping.
   */
  private computePrecisionAimPose(
    isPortrait: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    outUp.set(0, 1, 0);
    const cue = this.ballsState.find((b) => b.id === 0);
    const anchorX = cue && !cue.pocketed ? cue.x : -0.635;
    const anchorZ = cue && !cue.pocketed ? cue.z : 0;

    const dirX = Math.cos(this.aimAngle);
    const dirZ = Math.sin(this.aimAngle);

    const viewW = Math.max(320, this.container.clientWidth || window.innerWidth);
    const viewH = Math.max(240, this.container.clientHeight || window.innerHeight);
    const topFrac = Math.min(0.26, this.safeTopPx / viewH);
    const bottomFrac = Math.min(0.32, this.safeBottomPx / viewH);
    const ndcCenterY = bottomFrac - topFrac;

    // Slight target-aware framing so nearby and mid-range target balls stay comfortably in view
    const targetDist = this.lastAimGuide?.targetBallId !== null && this.lastAimGuide
      ? Math.min(1.65, Math.max(0.45, this.lastAimGuide.distance))
      : 1.05;

    const userDist = this.cameraDistance * this.camZoom;
    const shotPush = this.cueStrikeAnim > 0 ? 0.94 : 1.0;

    // Position comfortably behind & elevated above cue stick shaft so neither butt nor tip clips the near plane
    const distBehind = (isPortrait ? 1.32 : 1.18) * userDist * shotPush;
    const eyeHeight = (isPortrait ? 0.56 : 0.44) * Math.pow(userDist, 0.72);

    outPos.set(
      anchorX - dirX * distBehind,
      TABLE_SURFACE_Y + BALL_RADIUS + Math.max(0.36, eyeHeight),
      anchorZ - dirZ * distBehind,
    );

    outPos.x = Math.max(-4.85, Math.min(4.85, outPos.x));
    outPos.z = Math.max(-3.75, Math.min(3.75, outPos.z));
    outPos.y = Math.max(TABLE_SURFACE_Y + RAIL_HEIGHT + 0.28, Math.min(3.2, outPos.y));

    // Shift look forward along shot line and slightly downward to place cue ball cleanly above the bottom dock
    const lookDist = isPortrait ? Math.max(0.55, targetDist * 0.65) : Math.max(0.62, targetDist * 0.72);
    const hudBiasDrop = Math.max(0.0, ndcCenterY * 0.45);
    outLook.set(
      anchorX + dirX * lookDist,
      TABLE_SURFACE_Y + BALL_RADIUS - hudBiasDrop,
      anchorZ + dirZ * lookDist,
    );
  }

  /**
   * Intelligent dynamic shot-follow camera while balls are rolling:
   * elevates cleanly to frame active collisions, with subtle close-up bias near pocket mouths.
   */
  private computeShotFollowPose(
    isPortrait: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    outUp.set(0, 1, 0);
    let sumX = 0;
    let sumZ = 0;
    let weight = 0;
    let nearPocketX = 0;
    let nearPocketZ = 0;
    let pocketBias = 0;

    for (const b of this.ballsState) {
      if (b.pocketed) continue;
      const spd = Math.hypot(b.vx, b.vz);
      if (spd > 0.08) {
        const w = Math.min(2.5, spd);
        sumX += b.x * w;
        sumZ += b.z * w;
        weight += w;

        // Subtle pocket close-up bias when a rolling ball enters mouth approach zone
        for (const p of POCKETS) {
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d < 0.28) {
            const strength = (1 - d / 0.28) * 0.55;
            if (strength > pocketBias) {
              pocketBias = strength;
              nearPocketX = p.x;
              nearPocketZ = p.z;
            }
          }
        }
      }
    }

    const focusX = weight > 0 ? sumX / weight : 0.25;
    const focusZ = weight > 0 ? sumZ / weight : 0;

    const targetX = THREE.MathUtils.lerp(focusX, nearPocketX, pocketBias);
    const targetZ = THREE.MathUtils.lerp(focusZ, nearPocketZ, pocketBias);

    const dirX = Math.cos(this.aimAngle);
    const dirZ = Math.sin(this.aimAngle);
    const pullBack = (isPortrait ? 1.85 : 1.55) * (1 - pocketBias * 0.28) * this.cameraDistance;
    const elev = (isPortrait ? 1.25 : 1.02) * (1 - pocketBias * 0.22);

    outLook.set(targetX, TABLE_SURFACE_Y + 0.02, targetZ);
    outPos.set(
      Math.max(-4.6, Math.min(4.6, targetX - dirX * pullBack)),
      TABLE_SURFACE_Y + elev,
      Math.max(-3.6, Math.min(3.6, targetZ - dirZ * pullBack)),
    );
  }

  private updateCamera(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.45);
    const shake = this.trauma * this.trauma * 0.025;
    const viewW = Math.max(320, this.container.clientWidth || window.innerWidth);
    const viewH = Math.max(240, this.container.clientHeight || window.innerHeight);
    const isPortrait = viewW / viewH < 1.05;

    let dampK = this.isSoftwareGl ? 14 : 6.2;

    if (this.mode === 'title') {
      // Closer, richer billiards hall hero orbit showing gleaming balls & woven baize
      this.camera.up.set(0, 1, 0);
      this.titleAngle += dt * 0.14;
      const r = isPortrait ? 2.65 : 2.18;
      _vec3A.set(
        Math.cos(this.titleAngle) * r + 0.22,
        TABLE_SURFACE_Y + 0.82,
        Math.sin(this.titleAngle) * r * 0.84,
      );
      _vec3B.set(0.32, TABLE_SURFACE_Y + 0.01, 0);
      this.pendantGroup.visible = true;
    } else {
      const isTopDown = this.cameraMode === 'topdown';
      const switchedMode = this.cameraMode !== this.lastCameraMode;
      this.lastCameraMode = this.cameraMode;

      if (isTopDown) {
        this.computeFittedTablePose(
          this.camYaw,
          this.camPitch,
          this.topZoom,
          true,
          _vec3A,
          _vec3B,
          _camUp,
        );
      } else if (this.isPlacementActive()) {
        // Elevated unobstructed full-table 3/4 view so placing cue ball anywhere is effortless
        this.computeFittedTablePose(
          isPortrait ? Math.PI : Math.PI * 0.5 - 0.12,
          isPortrait ? 0.92 : 0.82,
          1.0,
          false,
          _vec3A,
          _vec3B,
          _camUp,
        );
      } else if (this.isSimulatingShot) {
        this.computeShotFollowPose(isPortrait, _vec3A, _vec3B, _camUp);
        dampK = this.isSoftwareGl ? 12 : 4.2;
      } else if (this.userOrbitActive) {
        // Free player orbit inspection decoupled cleanly from aimAngle
        this.computeFittedTablePose(
          this.camYaw,
          this.camPitch,
          this.camZoom * 0.92,
          false,
          _vec3A,
          _vec3B,
          _camUp,
        );
      } else if (this.cameraMode === 'follow') {
        // Explicit Ball-Follow Camera: tracks cue ball closely during aiming and follows active balls/pockets dynamically
        const cue = this.ballsState.find((b) => b.id === 0);
        const dirX = Math.cos(this.aimAngle);
        const dirZ = Math.sin(this.aimAngle);
        if (cue && !cue.pocketed) {
          const pullBack = (isPortrait ? 1.48 : 1.18) * this.cameraDistance;
          const elev = isPortrait ? 0.72 : 0.56;
          _vec3B.set(
            cue.x + dirX * 0.42,
            TABLE_SURFACE_Y + BALL_RADIUS * 1.1,
            cue.z + dirZ * 0.42,
          );
          _vec3A.set(
            Math.max(-4.5, Math.min(4.5, cue.x - dirX * pullBack)),
            TABLE_SURFACE_Y + elev,
            Math.max(-3.5, Math.min(3.5, cue.z - dirZ * pullBack)),
          );
          _camUp.set(0, 1, 0);
        } else {
          this.computeShotFollowPose(isPortrait, _vec3A, _vec3B, _camUp);
        }
        dampK = this.isSoftwareGl ? 14 : 7.2 * Math.min(1.4, this.cameraSensitivity * 0.9 + 0.2);
      } else if (this.cameraMode === 'precision') {
        // Closer shot view for precise cut angles
        this.computePrecisionAimPose(isPortrait, _vec3A, _vec3B, _camUp);
        dampK = this.isSoftwareGl ? 14 : 6.8 * Math.min(1.4, this.cameraSensitivity * 0.9 + 0.2);
      } else {
        // DEFAULT: Standard elevated three-quarter perspective framing full table & all 6 pockets
        this.computeStandardGameplayPose(isPortrait, _vec3A, _vec3B, _camUp);
        dampK = this.isSoftwareGl ? 14 : 6.4 * Math.min(1.4, this.cameraSensitivity * 0.9 + 0.2);
      }

      if (this.cameraDirtySnap) {
        this.camera.up.copy(_camUp);
      } else {
        const upLerp = switchedMode ? Math.min(1, dt * 10) : Math.min(1, dt * 12);
        this.camera.up.lerp(_camUp, upLerp).normalize();
      }
      // Hide pendant lamp fixture whenever elevated camera approaches or rises past fixture bar height
      this.pendantGroup.visible = !isTopDown && _vec3A.y < 1.88 && this.camera.position.y < 1.92;
    }

    if (this.reducedMotion || this.cameraDirtySnap || !this.lookTargetInit) {
      this.camera.position.copy(_vec3A);
      this.lookTarget.copy(_vec3B);
      this.cameraDirtySnap = false;
      this.lookTargetInit = true;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _vec3A.x, dampK, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _vec3A.y, dampK, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _vec3A.z, dampK, dt);

      this.lookTarget.x = THREE.MathUtils.damp(this.lookTarget.x, _vec3B.x, dampK * 1.15, dt);
      this.lookTarget.y = THREE.MathUtils.damp(this.lookTarget.y, _vec3B.y, dampK * 1.15, dt);
      this.lookTarget.z = THREE.MathUtils.damp(this.lookTarget.z, _vec3B.z, dampK * 1.15, dt);
    }

    if (!this.reducedMotion && shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }

    this.camera.lookAt(this.lookTarget);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    dom.removeEventListener('pointercancel', this.onPointerCancelBound);
    window.removeEventListener('pointercancel', this.onPointerCancelBound);
    dom.removeEventListener('lostpointercapture', this.onLostPointerCaptureBound);
    dom.removeEventListener('wheel', this.onWheelBound);
    dom.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    dom.removeEventListener('webglcontextlost', this.onContextLostBound);

    if (typeof window !== 'undefined' && import.meta.env.DEV) {
      try {
        delete (window as unknown as Record<string, unknown>).__POOL_DEBUG__;
      } catch {
        // Ignore cleanup errors
      }
    }

    // Thorough GPU cleanup: dispose all geometries, materials, and attached textures across scene graph
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          const std = m as THREE.MeshStandardMaterial;
          for (const tex of [std.map, std.bumpMap, std.roughnessMap, std.normalMap, std.metalnessMap]) {
            if (tex && !disposedTexs.has(tex)) {
              disposedTexs.add(tex);
              tex.dispose();
            }
          }
          m.dispose();
        }
      }
    });

    this.ballTextures.forEach((t) => {
      if (!disposedTexs.has(t)) t.dispose();
    });
    this.sharedBallRoughness?.dispose();
    this.objDashTex?.dispose();
    this.deflectDashTex?.dispose();
    this.illegalMarkerTex?.dispose();
    this.composer?.dispose();
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
}
