import {
  AmbientLight, CanvasTexture, CatmullRomCurve3, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PCFSoftShadowMap, PlaneGeometry,
  Scene, TubeGeometry, Vector3, WebGLRenderer, type Material, type Object3D, Shape,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { codeDisplay, runDisplay } from './displays';

const mix = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const ease = (n: number) => n * n * (3 - 2 * n);
const pulse = (n: number) => Math.sin(n * Math.PI) ** 2;

export function workstation(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setSize(1280, 960, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene();
  const camera = new OrthographicCamera(-4.4, 4.4, 3.3, -3.3, 0.1, 40);
  const sun = new DirectionalLight(0xfff5e9, 2.05);
  sun.position.set(4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { top: 5, bottom: -5, left: -5, right: 5, near: 0.5, far: 24 });
  sun.shadow.normalBias = 0.012;
  const rim = new DirectionalLight(0xfff9ec, 1.8);
  rim.position.set(-4, 5, -5);
  scene.add(sun, rim, new HemisphereLight(0xfffcf1, 0xb29c90, 1.45), new AmbientLight(0xfff7eb, 0.28));
  const plastic = (color: number) => new MeshStandardMaterial({ color, roughness: 0.52 });
  const shell = plastic(0xe9dfca);
  const seam = plastic(0xb6a991);
  const trim = plastic(0x716e66);
  const graphite = plastic(0x24262a);
  const black = plastic(0x101213);
  const keycap = plastic(0xfff6e0);
  const red = plastic(0xe8421a);
  const code = codeDisplay();
  const run = runDisplay();
  const tube = new MeshBasicMaterial({ map: code.texture });
  const glass = new MeshBasicMaterial({ map: run.texture });

  function place<T extends Object3D>(parent: Object3D, item: T, x: number, y: number, z: number) {
    item.position.set(x, y, z);
    parent.add(item);
    return item;
  }
  function box(parent: Object3D, material: Material, w: number, h: number, d: number, r: number, x: number, y: number, z: number) {
    const piece = new Mesh(new RoundedBoxGeometry(w, h, d, r < 0.05 ? 2 : 5, r), material);
    piece.castShadow = piece.receiveShadow = true;
    return place(parent, piece, x, y, z);
  }

  // Independent corner and edge radii keep the thin screen glass and metal band concentric.
  function panel(parent: Object3D, material: Material, w: number, h: number, d: number, r: number, bevel: number, y: number, z: number) {
    const a = w / 2 - bevel, b = h / 2 - bevel;
    const shape = new Shape();
    shape.moveTo(-a + r, -b);
    shape.lineTo(a - r, -b);
    shape.quadraticCurveTo(a, -b, a, -b + r);
    shape.lineTo(a, b - r);
    shape.quadraticCurveTo(a, b, a - r, b);
    shape.lineTo(-a + r, b);
    shape.quadraticCurveTo(-a, b, -a, b - r);
    shape.lineTo(-a, -b + r);
    shape.quadraticCurveTo(-a, -b, -a + r, -b);
    const geometry = new ExtrudeGeometry(shape, {
      depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4,
    });
    const uv = geometry.getAttribute('uv');
    const pos = geometry.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
    const piece = new Mesh(geometry, material);
    piece.castShadow = piece.receiveShadow = bevel > 0;
    return place(parent, piece, 0, y, z);
  }

  // Soft contact shading stays transparent over either paper colour.
  const shadowMap = document.createElement('canvas');
  shadowMap.width = shadowMap.height = 256;
  const shade = shadowMap.getContext('2d')!;
  shade.filter = 'blur(20px)';
  shade.beginPath();
  shade.roundRect(52, 52, 152, 152, 38);
  shade.fill();
  const shadow = new CanvasTexture(shadowMap);
  function ground(parent: Object3D, w: number, d: number, opacity: number, x = 0, z = 0) {
    const mat = new MeshBasicMaterial({ map: shadow, transparent: true, opacity, depthWrite: false });
    const plane = new Mesh(new PlaneGeometry(w * 1.7, d * 1.7), mat);
    place(parent, plane, x, 0, z).rotation.x = -Math.PI / 2;
  }

  // The monitor and keyboard share a desk coordinate system. The keyboard is closer to the camera.
  const desk = place(scene, new Group(), -1.46, 0, -0.67);
  desk.rotation.y = 0.42;
  ground(desk, 4, 2.5, 0.21, -0.24, 0.02);
  ground(desk, 3.49, 2.02, 0.5);
  const computer = place(desk, new Group(), 0, 0, 0);
  box(computer, trim, 3.37, 0.2, 1.95, 0.09, 0, 0.12, 0);
  box(computer, shell, 3.61, 0.32, 2, 0.12, 0, 0.29, 0);
  box(computer, seam, 3.79, 3.32, 1.81, 0.26, 0, 2.02, -0.24);
  box(computer, shell, 3.8, 3.34, 1.69, 0.22, 0, 2.02, -0.31);
  box(computer, trim, 3.76, 3.27, 0.13, 0.06, 0, 2.02, 0.62);
  box(computer, shell, 3.95, 3.51, 0.63, 0.23, 0, 2.025, 0.94);
  for (let i = 0; i < 10; i++) {
    box(computer, trim, 0.026, 1.08, 0.057, 0.012, -1.902, 2.76, -0.89 + i * 0.132);
  }
  panel(computer, seam, 3.53, 2.71, 0.04, 0.24, 0.044, 2.21, 1.24);
  panel(computer, trim, 3.39, 2.57, 0.035, 0.23, 0.025, 2.21, 1.32);
  panel(computer, black, 3.29, 2.48, 0.04, 0.23, 0.043, 2.21, 1.368);
  panel(computer, tube, 3.12, 2.27, 0.006, 0.22, 0, 2.21, 1.452);
  box(computer, trim, 1.08, 0.095, 0.05, 0.023, 1.1, 0.616, 1.25);
  box(computer, black, 0.98, 0.045, 0.018, 0.008, 1.1, 0.616, 1.275);
  const light = new MeshBasicMaterial({ color: 0xff5020 });
  box(computer, light, 0.122, 0.086, 0.054, 0.025, 0.346, 0.616, 1.25);
  // A raised vermilion proof mark on the case.
  box(computer, red, 0.15, 0.065, 0.043, 0.015, -1.56, 0.597, 1.262).rotation.z = -0.79;
  box(computer, red, 0.255, 0.065, 0.043, 0.015, -1.435, 0.64, 1.262).rotation.z = 0.88;

  ground(desk, 3.95, 1.48, 0.4, -0.43, 2.49);
  const keyboard = place(desk, new Group(), -0.4, 0.17, 2.49);
  keyboard.rotation.x = 0.086;
  box(keyboard, seam, 3.83, 0.19, 1.37, 0.08, 0, -0.035, 0);
  box(keyboard, shell, 3.86, 0.15, 1.38, 0.072, 0, 0.035, 0);
  box(keyboard, trim, 3.63, 0.045, 1.16, 0.02, 0, 0.103, 0);
  const keys: Mesh[] = [];
  const rows = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
    [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
    [1.5, 1.5, 7, 1.5, 1.5],
  ];
  rows.forEach((row, i) => {
    let col = -6.5;
    row.forEach((span, j) => {
      const mat = (i === 0 && j === 0) || (i === 2 && j === 10) ? red : span > 1 && span < 7 ? seam : keycap;
      keys.push(box(keyboard, mat, span * 0.275 - 0.027, 0.147, 0.25, 0.041, (col + span / 2) * 0.275, 0.18, (i - 1.5) * 0.279));
      col += span;
    });
  });
  const cable = new CatmullRomCurve3([
    [-1.65, 0.53, -0.55], [-2.18, 0.19, -0.54], [-2.48, 0.054, -0.21],
    [-2.51, 0.05, 0.88], [-2.25, 0.05, 1.43], [-1.69, 0.055, 1.53], [-1.48, 0.13, 1.88],
  ].map(([x,y,z]) => new Vector3(x, y, z)));
  place(desk, new Mesh(new TubeGeometry(cable, 64, 0.046, 10, false), red), 0, 0, 0);

  const stand = place(scene, new Group(), 2.35, 0, 0.53);
  stand.rotation.y = -0.34;
  ground(stand, 2.3, 1.48, 0.32);
  ground(stand, 2.12, 1.17, 0.44);
  box(stand, trim, 2.05, 0.135, 1.14, 0.063, 0, 0.086, 0);
  box(stand, shell, 2.24, 0.28, 1.26, 0.12, 0, 0.228, 0);
  box(stand, graphite, 2.02, 0.06, 0.4, 0.028, 0, 0.354, 0.23);
  const phone = place(stand, new Group(), 0, 0.32, 0.24);
  phone.rotation.x = -0.175;
  panel(phone, trim, 1.97, 3.96, 0.16, 0.29, 0.05, 1.98, -0.12);
  panel(phone, graphite, 1.985, 3.975, 0.113, 0.31, 0.028, 1.98, -0.087);
  panel(phone, black, 1.94, 3.93, 0.028, 0.3, 0.035, 1.98, 0.047);
  panel(phone, glass, 1.807, 3.79, 0.005, 0.283, 0, 1.98, 0.112);
  box(phone, black, 0.535, 0.114, 0.058, 0.028, 0, 3.732, 0.094);
  box(phone, trim, 0.052, 0.5, 0.09, 0.021, 0.992, 2.55, -0.012);

  function render(ms: number) {
    const arrival = ease(mix(ms, 0, 2100));
    camera.position.set(-3.2 * (1 - arrival), 8.6 - 1.6 * arrival, 12);
    camera.lookAt(0, 1.61, 0);
    camera.zoom = 0.885 + 0.115 * arrival;
    camera.updateProjectionMatrix();
    const power = ease(mix(ms, 240, 560));
    tube.color.setScalar(0.28 + power * 0.72);
    code.draw(mix(ms, 320, 1450));
    for (const [index, k] of [15, 20, 6, 29, 11, 16, 8, 26, 35].entries()) {
      keys[k]!.position.y = 0.18 - 0.076 * pulse(mix(ms, 260 + index * 144, 440 + index * 144));
    }
    const wake = ease(mix(ms, 1500, 1940));
    glass.color.setScalar(0.009 + wake * 0.991);
    light.color.setRGB(1 - wake * 0.86, 0.1 + wake * 0.79, 0.03 + wake * 0.27);
    run.draw(ease(mix(ms, 1900, 3200)));
    renderer.render(scene, camera);
  }

  function dispose() {
    const materials = new Set<Material>();
    scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        materials.add(object.material);
      }
    });
    materials.forEach((material) => material.dispose());
    code.texture.dispose();
    run.texture.dispose();
    shadow.dispose();
    sun.shadow.dispose();
    renderer.dispose();
  }
  return { render, dispose };
}
