import * as T from '/three/three.module.js';

const box = document.querySelector('#flight');
const stage = new T.Scene();
const camera = new T.PerspectiveCamera(40, 1, 0.1, 100);
const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
box.append(renderer.domElement);
camera.position.z = 17;

const bird = new T.Group();
const wings = [];
stage.add(bird);

const map = new T.TextureLoader().load('/wing.svg', () => {
  box.classList.add('ready');
  draw();
});
map.colorSpace = T.SRGBColorSpace;

for (const dir of [-1, 1]) {
  const wing = new T.Group();
  const geo = new T.PlaneGeometry(5, 8, 50, 60);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(
      i,
      0.32 * Math.sin(pos.getX(i) + 2.5) +
        0.05 * Math.sin(pos.getY(i) * 7) * Math.abs(pos.getX(i) + 2.5) / 5
    );
  }
  geo.computeVertexNormals();

  const mesh = new T.Mesh(
    geo,
    new T.MeshPhongMaterial({
      map,
      transparent: true,
      side: T.DoubleSide,
      specular: 0xb8a45f,
      shininess: 30,
    })
  );
  mesh.position.set(2.5, 0.24, 0);
  wing.add(mesh);
  wing.scale.x = dir;
  bird.add(wing);
  wings.push(wing);

  const curve = new T.QuadraticBezierCurve3(
    new T.Vector3(0, 0.55, 0),
    new T.Vector3(dir * 0.25, 2, 0),
    new T.Vector3(dir * 1, 2.3, 0.5)
  );
  bird.add(
    new T.Mesh(
      new T.TubeGeometry(curve, 26, 0.019, 6),
      new T.MeshBasicMaterial({ color: 0xebbf44 })
    )
  );
}

for (let i = 0; i < 14; i++) {
  const segment = new T.Mesh(
    new T.SphereGeometry(0.15 - i * 0.006, 18, 14),
    new T.MeshStandardMaterial({
      color: 0xc9a330,
      metalness: 0.62,
      roughness: 0.34,
    })
  );
  segment.position.set(0, 0.69 - i * 0.17, 0.08);
  segment.scale.y = 1.6;
  bird.add(segment);
}

stage.add(new T.AmbientLight(0xffeed6, 1.01));
const sun = new T.DirectionalLight(0xfff8dc, 1.58);
stage.add(sun);

const dust = new T.BufferGeometry();
dust.setAttribute(
  'position',
  new T.Float32BufferAttribute(
    Array.from({ length: 3300 }, () => Math.random() * 22 - 11),
    3
  )
);
const sparks = new T.Points(
  dust,
  new T.PointsMaterial({
    size: 0.026,
    color: 0xffcc00,
    transparent: true,
    opacity: 0.56,
  })
);
stage.add(sparks);

let targetX = 0;
let targetY = 0;
let curX = 0;
let curY = 0;
let scrollTilt = 0;

addEventListener(
  'pointermove',
  (e) => {
    targetX = e.clientX / innerWidth - 0.5;
    targetY = e.clientY / innerHeight - 0.5;
  },
  { passive: true }
);

addEventListener(
  'scroll',
  () => {
    scrollTilt = Math.min(0.4, scrollY / Math.max(1, innerHeight)) * 0.6;
  },
  { passive: true }
);

function resize() {
  const w = box.clientWidth;
  const h = box.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.position.z = Math.max(15.5, 16 * (h / w));
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
  renderer.setSize(w, h);
  draw();
}

function draw() {
  const t = performance.now() / 1000;
  curX += (targetX - curX) * 0.09;
  curY += (targetY - curY) * 0.09;

  bird.rotation.set(-0.26 + curY * 0.35 + scrollTilt * 0.25, 0.3 + curX * 0.65, -0.24 + 0.07 * Math.sin(t));
  bird.position.y = 0.22 * Math.sin(t) - scrollTilt * 0.4;
  bird.position.x = curX * 0.45;
  wings.forEach((wing, i) => {
    wing.rotation.y = (i ? 1 : -1) * (-0.42 + 0.38 * Math.cos(t * 2.1) + 0.09 * Math.sin(t * 4.2));
  });

  sun.position.set(4 * Math.cos(t * 0.8), 3.2, 5);
  sparks.rotation.z = t * 0.024;
  sparks.rotation.y = curX * 0.12;
  renderer.render(stage, camera);
}

bird.scale.setScalar(0.84);
resize();
addEventListener('resize', resize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(resize).observe(box);
}

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  renderer.setAnimationLoop(() => {
    if (document.hidden || box.offsetParent === null) return;
    if (box.getBoundingClientRect().bottom > 0) draw();
  });
}
