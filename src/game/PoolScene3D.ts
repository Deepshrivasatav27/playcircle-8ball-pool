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
import { createStandardRack } from './rules';
import {
  createBallRoughnessTexture,
  createBallTexture,
  createContactShadowTexture,
  createCueButtTexture,
  createCueShaftTexture,
  createCueWrapTexture,
  createFeltTextures,
  createFloorTextures,
  createWallTexture,
  createWoodTextures,
} from './textures';
import type {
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

const TABLE_OUTER_HALF_X = HALF_LENGTH + RAIL_WIDTH + 0.04;
const TABLE_OUTER_HALF_Z = HALF_WIDTH + RAIL_WIDTH + 0.04;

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
  private aimLine!: THREE.Line;
  private objLine!: THREE.Line;
  private objLineMat!: THREE.LineDashedMaterial;
  private deflectLine!: THREE.Line;
  private deflectLineMat!: THREE.LineDashedMaterial;
  private ghostRing!: THREE.Mesh;
  private ghostRingMat!: THREE.MeshBasicMaterial;
  private lastAimGuide: {
    distance: number;
    targetBallId: number | null;
    hitX: number;
    hitZ: number;
    hitCushion: boolean;
    hitPocketIndex: number | null;
    targetPocketIndex: number | null;
  } | null = null;
  private handHalo!: THREE.Mesh;
  private handHaloMat!: THREE.MeshBasicMaterial;
  private kitchenZone!: THREE.Mesh;
  private aimLinePositions: Float32Array;
  private objLinePositions: Float32Array;
  private deflectLinePositions: Float32Array;

  // Pooled zero-GC chalk/impact particles
  private particleMesh!: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Game & camera state
  private mode: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  private phase: MatchPhase = 'aiming';
  private gameplayPhase = 'BREAK_SETUP';
  private isAITurn = false;
  private ballInHand = false;
  private kitchenOnly = false;
  private isPowerAdjusting = false;
  private aimAngle = 0;
  private power = 0.62;
  private spin: SpinInput = { x: 0, y: 0 };
  private guidelineLength = 0.85;
  private trajectoryAssist = true;
  private aimSensitivity = 1.0;
  private fineAim = false;
  private touchMode: 'aim' | 'orbit' = 'aim';
  private cameraMode: CameraMode = 'standard';
  private screenOrientation: ScreenOrientationPreference = 'landscape';
  private placementInvalid = false;

  // Safe-area insets (pixels) so all 6 pockets fit strictly between top HUD & bottom dock
  private safeTopPx = 72;
  private safeBottomPx = 112;
  private safeSidePx = 24;

  // Camera rig damping state (elevated standard 3/4 default, precision aim & full-table overhead presets)
  private cameraDistance = 1.0;
  private cameraSensitivity = 1.0;
  private camYaw = Math.PI;
  private camPitch = 0.78;
  private camZoom = 1.0;
  private topZoom = 1.0;
  private userOrbitActive = false;
  private cameraDirtySnap = true;
  private lastCameraMode: CameraMode = 'standard';
  private lastAspectPortrait = false;
  private lookTarget = new THREE.Vector3(0.4, TABLE_SURFACE_Y, 0);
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
  private dragStartPointerAngle = 0;
  private dragStartAimAngle = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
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
    this.screenOrientation = initialSettings.screenOrientation ?? 'landscape';
    this.guidelineLength = initialSettings.guidelineLength;
    this.trajectoryAssist = initialSettings.trajectoryAssist ?? true;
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

    // Camera (natural 40° desktop / 54° portrait FOV to avoid fisheye distortion)
    const initAspect = width / height;
    const initFov = initAspect < 1.05 ? 54 : 40;
    this.camera = new THREE.PerspectiveCamera(initFov, initAspect, 0.05, 28);
    this.camera.position.set(-1.5, 1.15, 0.0);
    this.camera.lookAt(0.25, TABLE_SURFACE_Y, 0);

    // Subtle selective bloom post-processing (hardware WebGL only; bypassed on software WebGL)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.13,
        0.32,
        0.94,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // Pre-allocate guide geometry buffers
    this.aimLinePositions = new Float32Array(6);
    this.objLinePositions = new Float32Array(6);
    this.deflectLinePositions = new Float32Array(6);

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
    this.onLostPointerCaptureBound = this.handlePointerCancel.bind(this);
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

    // Expose read-only diagnostic state for automated testing & inspection (no visible UI)
    if (typeof window !== 'undefined') {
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
            trajectoryAssist: this.trajectoryAssist,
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

    // Primary overhead table key light (single shadow caster with tight frustum)
    this.keyLight = new THREE.DirectionalLight(env.keyColor, env.keyIntensity);
    this.keyLight.position.set(0.28, 3.6, 0.42);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 1024;
    this.keyLight.shadow.mapSize.height = 1024;
    this.keyLight.shadow.camera.near = 0.8;
    this.keyLight.shadow.camera.far = 7.0;
    this.keyLight.shadow.camera.left = -1.85;
    this.keyLight.shadow.camera.right = 1.85;
    this.keyLight.shadow.camera.top = 1.3;
    this.keyLight.shadow.camera.bottom = -1.3;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.018;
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
      roughness: 0.24,
      metalness: 0.88,
      envMapIntensity: 0.92,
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

      // Sleek antique-brass pocket casting rim hugging only the outer back rail lip
      const casting = new THREE.Mesh(
        new THREE.TorusGeometry(
          p.isCorner ? 0.076 : 0.070,
          0.011,
          10,
          24,
          p.isCorner ? Math.PI * 1.08 : Math.PI,
        ),
        this.trimMat,
      );
      casting.rotation.x = Math.PI / 2;
      let rotZ = 0;
      if (p.id === 0) rotZ = Math.PI * 0.21;
      else if (p.id === 1) rotZ = Math.PI;
      else if (p.id === 2) rotZ = -Math.PI * 0.29;
      else if (p.id === 3) rotZ = Math.PI * 0.71;
      else if (p.id === 4) rotZ = 0;
      else if (p.id === 5) rotZ = -Math.PI * 0.79;
      casting.rotation.z = rotZ;
      casting.position.set(p.x, TABLE_SURFACE_Y + RAIL_HEIGHT + 0.015, p.z);
      table.add(casting);
    });

    // 3. Six rubber K-66 cushions + polished hardwood rails
    const cushionThickness = 0.032;
    const railTopY = TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5;
    const longSegLen = HALF_LENGTH - CORNER_MOUTH_GAP - SIDE_MOUTH_GAP;
    const endSegLen = TABLE_WIDTH - CORNER_MOUTH_GAP * 2;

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

    // 4. Sleek rounded mitered hardwood corner housings flush with rails & brass pocket castings
    const cornerRadius = 0.062;
    const cornerBodyGeo = new THREE.CylinderGeometry(cornerRadius, cornerRadius, RAIL_HEIGHT + 0.022, 16);
    const darkLeatherMat = new THREE.MeshStandardMaterial({
      color: '#1b1411',
      roughness: 0.7,
      metalness: 0.06,
    });
    const outerCornerX = HALF_LENGTH + cushionThickness + RAIL_WIDTH * 0.56;
    const outerCornerZ = HALF_WIDTH + cushionThickness + RAIL_WIDTH * 0.56;
    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].forEach(([sx, sz]) => {
      const capCorner = new THREE.Mesh(cornerBodyGeo, this.railWoodMat);
      capCorner.position.set(
        sx * outerCornerX,
        TABLE_SURFACE_Y + RAIL_HEIGHT * 0.5 + 0.008,
        sz * outerCornerZ,
      );
      capCorner.castShadow = true;
      capCorner.receiveShadow = true;
      table.add(capCorner);

      // Subtle low-profile dark leather outer trim ring matching rail height
      const trimRing = new THREE.Mesh(
        new THREE.CylinderGeometry(cornerRadius * 0.86, cornerRadius * 0.86, 0.006, 16),
        darkLeatherMat,
      );
      trimRing.position.set(
        sx * outerCornerX,
        TABLE_SURFACE_Y + RAIL_HEIGHT + 0.019,
        sz * outerCornerZ,
      );
      table.add(trimRing);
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
        clearcoat: 0.85,
        clearcoatRoughness: 0.06,
        envMapIntensity: 0.58,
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

  /** Build full-length primary aiming line, distinct dashed target & bank-rebound trajectories, and subtle endpoint dot */
  private buildAimingGuides(): void {
    this.aimGroup = new THREE.Group();

    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimLinePositions, 3));
    this.aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({
        color: '#f7f3eb',
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    );
    this.aimLine.renderOrder = 4;
    this.aimGroup.add(this.aimLine);

    const objGeo = new THREE.BufferGeometry();
    objGeo.setAttribute('position', new THREE.BufferAttribute(this.objLinePositions, 3));
    this.objLineMat = new THREE.LineDashedMaterial({
      color: '#e8cb84',
      transparent: true,
      opacity: 0.72,
      dashSize: 0.036,
      gapSize: 0.022,
      depthWrite: false,
    });
    this.objLine = new THREE.Line(objGeo, this.objLineMat);
    this.objLine.renderOrder = 4;
    this.aimGroup.add(this.objLine);

    const defGeo = new THREE.BufferGeometry();
    defGeo.setAttribute('position', new THREE.BufferAttribute(this.deflectLinePositions, 3));
    this.deflectLineMat = new THREE.LineDashedMaterial({
      color: '#a8d6f0',
      transparent: true,
      opacity: 0.56,
      dashSize: 0.028,
      gapSize: 0.024,
      depthWrite: false,
    });
    this.deflectLine = new THREE.Line(defGeo, this.deflectLineMat);
    this.deflectLine.renderOrder = 4;
    this.aimGroup.add(this.deflectLine);

    // Subtle crisp endpoint marker (tiny dot-ring, never oversized) tinted to collision type
    this.ghostRingMat = new THREE.MeshBasicMaterial({
      color: '#f7f3eb',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 0.16, BALL_RADIUS * 0.30, 24),
      this.ghostRingMat,
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = TABLE_SURFACE_Y + 0.0055;
    this.ghostRing.renderOrder = 5;
    this.aimGroup.add(this.ghostRing);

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
    options: { isAITurn: boolean; ballInHand: boolean; kitchenOnly: boolean; gameplayPhase?: string },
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
    this.camYaw = this.aimAngle + Math.PI;
    this.camPitch = isPortrait ? 0.72 : 0.68;
    this.camZoom = 1.0;
    this.topZoom = 1.0;
  }

  public resetCameraView(): void {
    this.applyDefaultCameraAngles();
    this.cameraDirtySnap = true;
  }

  public setSafeAreaInsets(topPx: number, bottomPx: number, sidePx = 20): void {
    this.safeTopPx = Math.max(48, topPx);
    this.safeBottomPx = Math.max(64, bottomPx);
    this.safeSidePx = Math.max(16, sidePx);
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

  public setTrajectoryAssist(enabled: boolean): void {
    this.trajectoryAssist = enabled;
  }

  public setPower(power: number): void {
    this.power = Math.max(0.05, Math.min(1, power));
  }

  public setSpin(spin: SpinInput): void {
    this.spin = { x: spin.x, y: spin.y };
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    this.userOrbitActive = false;
    this.cameraDirtySnap = true;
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
      // Ultra-subtle HDR lamp glint only (threshold > 1.0 so balls/cue never glow white)
      this.useBloom = Boolean(this.composer && this.bloomPass);
      if (this.bloomPass) {
        this.bloomPass.strength = 0.05;
        this.bloomPass.threshold = 1.08;
        this.bloomPass.radius = 0.16;
      }
      this.pendantLights.forEach((l) => { l.intensity = 0.55; });
      this.sconceLights.forEach((l) => { l.intensity = 0.34; });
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
  }

  private getPointerTablePoint(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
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

  private isPlacementActive(): boolean {
    return this.ballInHand && !this.isAITurn && !this.isSimulatingShot && this.cueStrikeAnim === 0;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.mode !== 'playing' || this.isSimulatingShot || this.cueStrikeAnim > 0) return;
    if (this.activePointerId !== null && this.activePointerId !== e.pointerId) return;
    poolAudio.unlock();

    this.activePointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    // Acquire pointer capture so dragging outside canvas or fast mobile swipes never lose/lock ownership
    try {
      this.renderer.domElement.setPointerCapture?.(e.pointerId);
      this.pointerCaptured = Boolean(this.renderer.domElement.hasPointerCapture?.(e.pointerId));
    } catch {
      this.pointerCaptured = false;
    }

    // Explicit camera orbit controls (right mouse button, Shift key, or Orbit touch toggle)
    if (e.button === 2 || e.shiftKey || this.touchMode === 'orbit' || this.isAITurn) {
      if (this.cameraMode !== 'topdown') {
        if (!this.userOrbitActive) {
          this.camYaw = normalizeAngle(this.aimAngle + Math.PI);
          this.camPitch = 0.68;
          this.userOrbitActive = true;
        }
        this.isOrbitingCam = true;
      }
      return;
    }

    // During CUE_BALL_PLACEMENT, ANY click/drag on the table moves the cue ball — never aim!
    if (this.isPlacementActive()) {
      const pt = this.getPointerTablePoint(e.clientX, e.clientY);
      this.isDraggingCueBall = true;
      if (pt) this.applyCuePlacementAt(pt.x, pt.z);
      return;
    }

    const cue = this.ballsState.find((b) => b.id === 0);
    if (!cue || cue.pocketed) {
      this.resetPointerState(e.pointerId);
      return;
    }

    if (this.cameraMode === 'topdown') {
      // Exact table-plane raycast aiming in overhead Top-Down mode
      const pt = this.getPointerTablePoint(e.clientX, e.clientY);
      this.isDraggingAim = true;
      if (pt) {
        const distFromCue = Math.hypot(pt.x - cue.x, pt.z - cue.z);
        this.dragStartPointerAngle =
          distFromCue > 0.015 ? Math.atan2(pt.z - cue.z, pt.x - cue.x) : this.aimAngle;
        this.dragStartAimAngle = this.aimAngle;
      } else {
        this.dragStartPointerAngle = this.aimAngle;
        this.dragStartAimAngle = this.aimAngle;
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

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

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

    if (this.isDraggingAim && !this.isAITurn && !this.isSimulatingShot && !this.isPlacementActive()) {
      const cue = this.ballsState.find((b) => b.id === 0);
      if (!cue || cue.pocketed) return;
      const sens = (this.fineAim ? 0.24 : 1.0) * Math.max(0.4, Math.min(1.8, this.aimSensitivity));

      if (this.cameraMode === 'topdown') {
        const pt = this.getPointerTablePoint(e.clientX, e.clientY);
        if (pt) {
          const distFromCue = Math.hypot(pt.x - cue.x, pt.z - cue.z);
          if (distFromCue > 0.015) {
            const curPointerAngle = Math.atan2(pt.z - cue.z, pt.x - cue.x);
            const rawDelta = normalizeAngleDelta(curPointerAngle - this.dragStartPointerAngle);
            this.aimAngle = normalizeAngle(this.dragStartAimAngle + rawDelta * sens);
            this.callbacks.onAimChange(this.aimAngle);
          }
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
    this.resetPointerState(e?.pointerId);
  }

  private handlePointerCancel(e?: PointerEvent): void {
    if (e && this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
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
    this.camera.fov = isPortrait ? 54 : 40;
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
    if (
      this.mode === 'playing' &&
      !this.isAITurn &&
      !this.isSimulatingShot &&
      !this.isPlacementActive() &&
      this.cueStrikeAnim === 0
    ) {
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

    // 1. CUE_BALL_PLACEMENT state: HIDE cue stick & ALL aiming lines; show ONLY placement halo & kitchen zone
    if (inPlaying && this.isPlacementActive()) {
      this.cueGroup.visible = false;
      this.aimGroup.visible = false;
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
      this.lastAimGuide = null;
      return;
    }

    const pred = predictShotGuide(this.ballsState, this.aimAngle, undefined, this.spin);
    if (!pred) {
      this.aimGroup.visible = false;
      this.lastAimGuide = null;
      return;
    }

    this.lastAimGuide = {
      distance: Number(pred.distance.toFixed(4)),
      targetBallId: pred.targetBallId,
      hitX: Number(pred.hitX.toFixed(4)),
      hitZ: Number(pred.hitZ.toFixed(4)),
      hitCushion: pred.hitCushion,
      hitPocketIndex: pred.hitPocketIndex,
      targetPocketIndex: pred.targetPocketIndex,
    };

    this.aimGroup.visible = true;
    const y = TABLE_SURFACE_Y + 0.0048;
    const guideScale = Math.max(0.35, Math.min(1.0, this.guidelineLength));

    // Full-length physics-accurate primary aiming guideline:
    // ALWAYS starts at cue ball center and runs dynamically to the first object-ball collision,
    // pocket mouth, or playable cushion boundary — never arbitrarily shortened or piercing obstacles.
    this.aimLinePositions[0] = pred.cueStartX;
    this.aimLinePositions[1] = y;
    this.aimLinePositions[2] = pred.cueStartZ;
    this.aimLinePositions[3] = pred.hitX;
    this.aimLinePositions[4] = y;
    this.aimLinePositions[5] = pred.hitZ;
    this.aimLine.geometry.attributes.position.needsUpdate = true;

    // Subtle clearly visible endpoint marker at the exact collision/boundary/pocket point
    this.ghostRing.position.set(pred.hitX, y + 0.001, pred.hitZ);
    this.ghostRing.visible = true;
    if (pred.hitPocketIndex !== null) {
      this.ghostRingMat.color.set('#7be0a7');
    } else if (pred.hitCushion) {
      this.ghostRingMat.color.set('#a8d6f0');
    } else {
      this.ghostRingMat.color.set('#f7f3eb');
    }

    // When Trajectory Assistance is OFF, keep the full-length primary line + minimal endpoint dot only
    if (!this.trajectoryAssist) {
      this.objLine.visible = false;
      this.deflectLine.visible = false;
      return;
    }

    if (pred.targetBallId !== null) {
      // Distinct dashed target-ball trajectory from actual collision geometry
      const rawObjLen = Math.hypot(
        pred.targetEndX - pred.targetStartX,
        pred.targetEndZ - pred.targetStartZ,
      );
      const clampedObjLen = Math.min(rawObjLen, Math.max(0.28, 1.65 * guideScale));
      this.objLine.visible = clampedObjLen > 0.015;
      this.objLineMat.color.set(pred.targetPocketIndex !== null ? '#7be0a7' : '#e8cb84');
      this.objLinePositions[0] = pred.targetStartX;
      this.objLinePositions[1] = y;
      this.objLinePositions[2] = pred.targetStartZ;
      this.objLinePositions[3] = pred.targetStartX + pred.targetDirX * clampedObjLen;
      this.objLinePositions[4] = y;
      this.objLinePositions[5] = pred.targetStartZ + pred.targetDirZ * clampedObjLen;
      this.objLine.geometry.attributes.position.needsUpdate = true;
      this.objLine.computeLineDistances();

      // Subtle dashed cue-ball stun deflection path after impact
      const rawDefLen = Math.hypot(pred.deflectEndX - pred.hitX, pred.deflectEndZ - pred.hitZ);
      const clampedDefLen = Math.min(rawDefLen, Math.max(0.16, 0.52 * guideScale));
      this.deflectLine.visible = clampedDefLen > 0.025;
      this.deflectLineMat.color.set('#9cd6bd');
      this.deflectLinePositions[0] = pred.hitX;
      this.deflectLinePositions[1] = y;
      this.deflectLinePositions[2] = pred.hitZ;
      this.deflectLinePositions[3] = pred.hitX + pred.deflectDirX * clampedDefLen;
      this.deflectLinePositions[4] = y;
      this.deflectLinePositions[5] = pred.hitZ + pred.deflectDirZ * clampedDefLen;
      this.deflectLine.geometry.attributes.position.needsUpdate = true;
      this.deflectLine.computeLineDistances();
    } else if (pred.hitCushion) {
      this.objLine.visible = false;
      // Single accurate dashed bank-shot cushion rebound preview (never noisy multiple rebounds)
      const rawRebLen = Math.hypot(pred.deflectEndX - pred.hitX, pred.deflectEndZ - pred.hitZ);
      const clampedRebLen = Math.min(rawRebLen, Math.max(0.32, 1.45 * guideScale));
      this.deflectLine.visible = clampedRebLen > 0.025;
      this.deflectLineMat.color.set('#a8d6f0');
      this.deflectLinePositions[0] = pred.hitX;
      this.deflectLinePositions[1] = y;
      this.deflectLinePositions[2] = pred.hitZ;
      this.deflectLinePositions[3] = pred.hitX + pred.deflectDirX * clampedRebLen;
      this.deflectLinePositions[4] = y;
      this.deflectLinePositions[5] = pred.hitZ + pred.deflectDirZ * clampedRebLen;
      this.deflectLine.geometry.attributes.position.needsUpdate = true;
      this.deflectLine.computeLineDistances();
    } else {
      // Clean direct pocket shot: primary line ends right at the pocket capture marker
      this.objLine.visible = false;
      this.deflectLine.visible = false;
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
   * Mathematically compute the exact camera distance and lookAt offset so ALL 8 outer table corners
   * (and therefore ALL 6 pockets + hardwood rails) stay framed inside the unobstructed HUD safe area.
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
    const sideFrac = Math.min(0.14, this.safeSidePx / viewW);

    const usableV = Math.max(0.45, 1.0 - topFrac - bottomFrac);
    const usableH = Math.max(0.55, 1.0 - sideFrac * 2);
    // Vertical shift in NDC so table center lands centered between top HUD and bottom dock
    const centerOffsetNDCY = (bottomFrac - topFrac); // positive shifts look target down -> table moves slightly up

    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const tanV = Math.tan(vFov * 0.5);
    const tanH = tanV * aspect;

    const tableCenterY = TABLE_SURFACE_Y + 0.02;

    if (isTopDown) {
      outLook.set(0, tableCenterY, 0);
      if (isPortrait) {
        // Vertical portrait orientation: cue ball at bottom near thumbs, rack at top (ZERO gimbal lock!)
        outUp.set(1, 0, 0);
        const halfScreenH = TABLE_OUTER_HALF_X * 1.11;
        const halfScreenW = TABLE_OUTER_HALF_Z * 1.11;
        const distH = halfScreenH / (tanV * usableV);
        const distW = halfScreenW / (tanH * usableH);
        const dist = Math.max(distH, distW) * zoom;
        // Shift camera along screen-down (-X) slightly to keep centered between HUD bars
        const shiftX = -centerOffsetNDCY * dist * tanV;
        outPos.set(shiftX, tableCenterY + dist, 0);
        outLook.set(shiftX, tableCenterY, 0);
      } else {
        // Horizontal desktop/landscape orientation: cue ball left, rack right (all 6 pockets framed!)
        outUp.set(0, 0, -1);
        const halfScreenW = TABLE_OUTER_HALF_X * 1.12;
        const halfScreenH = TABLE_OUTER_HALF_Z * 1.12;
        const distW = halfScreenW / (tanH * usableH);
        const distH = halfScreenH / (tanV * usableV);
        const dist = Math.max(distW, distH) * zoom;
        const shiftZ = centerOffsetNDCY * dist * tanV;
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

    // Direction from table center TO camera
    const offsetX = cp * cy;
    const offsetY = sp;
    const offsetZ = cp * sy;

    _camForward.set(-offsetX, -offsetY, -offsetZ).normalize();
    _camRight.crossVectors(_camForward, outUp).normalize();
    _camUp.crossVectors(_camRight, _camForward).normalize();

    // Project all 8 outer table corners onto camera view axes to guarantee exact zero cropping
    const yMin = TABLE_SURFACE_Y - 0.03;
    const yMax = TABLE_SURFACE_Y + RAIL_HEIGHT + 0.04;
    let requiredDist = 1.6;
    const padX = 1.06;
    const padY = 1.08;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const cyCorner of [yMin, yMax]) {
          _vec3C.set(sx * TABLE_OUTER_HALF_X, cyCorner - tableCenterY, sz * TABLE_OUTER_HALF_Z);
          const px = Math.abs(_vec3C.dot(_camRight)) * padX;
          const py = Math.abs(_vec3C.dot(_camUp)) * padY;
          const pz = _vec3C.dot(_camForward); // positive when closer to camera
          const dForX = px / (tanH * usableH) - pz;
          const dForY = py / (tanV * usableV) - pz;
          if (dForX > requiredDist) requiredDist = dForX;
          if (dForY > requiredDist) requiredDist = dForY;
        }
      }
    }

    const finalDist = requiredDist * zoom;
    // Shift look target down along camera up axis to center table inside clear window between HUD bars
    const shiftUp = -centerOffsetNDCY * finalDist * tanV;
    outLook.set(0, tableCenterY, 0).addScaledVector(_camUp, shiftUp);
    outPos.copy(outLook).addScaledVector(_camForward, -finalDist);
  }

  /**
   * 1. STANDARD GAMEPLAY (Default): Natural elevated three-quarter player perspective.
   * Feels like standing comfortably back from the table rail — rich 3D depth, clear cue ball & target
   * separation, and keeps all six pockets comfortably framed inside the unobstructed viewport.
   */
  private computeStandardGameplayPose(
    isPortrait: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    const userDist = this.cameraDistance * this.camZoom;
    const fineMul = this.fineAim ? 0.94 : 1.0;
    const shotPush = this.cueStrikeAnim > 0 ? 0.96 : 1.0;

    // Natural elevated 3/4 view positioned directly behind the cue stick.
    // Using computeFittedTablePose guarantees all 6 pockets stay strictly visible
    // between the top HUD and bottom dock on desktop, mobile portrait, and landscape
    // at any 360-degree aiming angle without clipping.
    const yaw = this.aimAngle + Math.PI;
    const pitch = isPortrait ? 0.72 : 0.48;
    const zoom = Math.max(0.72, userDist * fineMul * shotPush) * (isPortrait ? 1.02 : 1.01);

    this.computeFittedTablePose(yaw, pitch, zoom, false, outPos, outLook, outUp);

    // Keep camera safely inside club room walls & well above table rails
    outPos.x = Math.max(-4.85, Math.min(4.85, outPos.x));
    outPos.z = Math.max(-3.75, Math.min(3.75, outPos.z));
    outPos.y = Math.max(TABLE_SURFACE_Y + RAIL_HEIGHT + 0.55, Math.min(4.2, outPos.y));
  }

  /**
   * 2. PRECISION AIM: Closer elevated view right behind the cue stick for fine cut angles & safeties.
   * Never changes the actual aiming angle or physics.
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

    const userDist = this.cameraDistance * this.camZoom;
    const shotPush = this.cueStrikeAnim > 0 ? 0.92 : 1.0;

    const distBehind = (isPortrait ? 1.38 : 1.24) * userDist * shotPush;
    const eyeHeight = (isPortrait ? 0.62 : 0.50) * Math.pow(userDist, 0.72);

    outPos.set(
      anchorX - dirX * distBehind,
      TABLE_SURFACE_Y + BALL_RADIUS + Math.max(0.32, eyeHeight),
      anchorZ - dirZ * distBehind,
    );

    outPos.x = Math.max(-4.85, Math.min(4.85, outPos.x));
    outPos.z = Math.max(-3.75, Math.min(3.75, outPos.z));
    outPos.y = Math.max(TABLE_SURFACE_Y + RAIL_HEIGHT + 0.20, Math.min(3.35, outPos.y));

    const lookDist = isPortrait ? 0.78 : 0.88;
    const lookDrop = isPortrait ? 0.04 : 0.06;
    outLook.set(
      anchorX + dirX * lookDist,
      TABLE_SURFACE_Y - lookDrop,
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
      } else if (this.cameraMode === 'precision') {
        // Closer shot view for precise cut angles
        this.computePrecisionAimPose(isPortrait, _vec3A, _vec3B, _camUp);
        dampK = this.isSoftwareGl ? 14 : 6.8 * Math.min(1.4, this.cameraSensitivity * 0.9 + 0.2);
      } else {
        // DEFAULT: Standard elevated three-quarter perspective framing full table & all 6 pockets
        this.computeStandardGameplayPose(isPortrait, _vec3A, _vec3B, _camUp);
        dampK = this.isSoftwareGl ? 14 : 6.4 * Math.min(1.4, this.cameraSensitivity * 0.9 + 0.2);
      }

      if (switchedMode || this.cameraDirtySnap) {
        this.camera.up.copy(_camUp);
      } else {
        this.camera.up.lerp(_camUp, Math.min(1, dt * 12)).normalize();
      }
      // Hide pendant lamp fixture whenever elevated camera approaches or rises past fixture bar height
      this.pendantGroup.visible = !isTopDown && _vec3A.y < 1.88;
    }

    if (this.cameraDirtySnap || !this.lookTargetInit) {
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

    if (shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }

    this.camera.lookAt(this.lookTarget);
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

    if (typeof window !== 'undefined') {
      try {
        delete (window as unknown as Record<string, unknown>).__POOL_DEBUG__;
      } catch {
        // Ignore cleanup errors
      }
    }

    this.ballTextures.forEach((t) => t.dispose());
    this.sharedBallRoughness?.dispose();
    this.composer?.dispose();
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
}
