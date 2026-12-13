import { type Component, onMount, onCleanup } from 'solid-js';
import * as THREE from 'three';

interface QuantumVolumetricCanvasProps {
  opacity?: number;
}

export const QuantumVolumetricCanvas: Component<QuantumVolumetricCanvasProps> = (props) => {
  let containerRef: HTMLDivElement | undefined;

  onMount(() => {
    if (!containerRef) return;
    const container = containerRef;

    let width = container.clientWidth || window.innerWidth;
    let height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x09090d, 0.0018);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 2000);
    camera.position.set(0, 0, 480);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.pointerEvents = 'none';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    // Główna grupa obracającej się wolumetrycznej litery N oraz pierścieni
    const nGroup = new THREE.Group();
    scene.add(nGroup);

    const particleCount = 2800;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const basePositions: Array<{
      x: number;
      y: number;
      z: number;
      speed: number;
      phase: number;
      amp: number;
    }> = [];

    const cyan = new THREE.Color(0x38bdf8);
    const indigo = new THREE.Color(0x6366f1);
    const amber = new THREE.Color(0xf59e0b);

    const h = 260; // wysokość N
    const w = 190; // szerokość N
    const depth = 55; // głębia 3D

    // 1. Lewy pionowy filar
    for (let i = 0; i < 800; i++) {
      const t = (Math.random() - 0.5) * h;
      const x = -w / 2 + (Math.random() - 0.5) * 28;
      const y = t;
      const z = (Math.random() - 0.5) * depth;
      basePositions.push({
        x,
        y,
        z,
        speed: 0.8 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        amp: 4 + Math.random() * 6,
      });
    }

    // 2. Przekątna litery N (od lewej góry do prawego dołu)
    for (let i = 0; i < 1200; i++) {
      const t = Math.random();
      const x = -w / 2 + t * w + (Math.random() - 0.5) * 26;
      const y = h / 2 - t * h + (Math.random() - 0.5) * 26;
      const z = (Math.random() - 0.5) * depth;
      basePositions.push({
        x,
        y,
        z,
        speed: 1.0 + Math.random() * 1.0,
        phase: Math.random() * Math.PI * 2,
        amp: 5 + Math.random() * 7,
      });
    }

    // 3. Prawy pionowy filar
    for (let i = 0; i < 800; i++) {
      const t = (Math.random() - 0.5) * h;
      const x = w / 2 + (Math.random() - 0.5) * 28;
      const y = t;
      const z = (Math.random() - 0.5) * depth;
      basePositions.push({
        x,
        y,
        z,
        speed: 0.8 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        amp: 4 + Math.random() * 6,
      });
    }

    // Wypełnianie buforów geometrii
    for (let i = 0; i < particleCount; i++) {
      const p = basePositions[i];
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;

      const colorMix = (p.y / (h / 2) + 1.0) * 0.5;
      const pCol = new THREE.Color().lerpColors(indigo, cyan, colorMix);
      if (Math.random() < 0.12) {
        pCol.lerp(amber, 0.45); // subtelne złote iskry
      }

      colors[i * 3] = pCol.r;
      colors[i * 3 + 1] = pCol.g;
      colors[i * 3 + 2] = pCol.b;
    }

    // Generowanie promienistej tekstury cząsteczki
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.25, 'rgba(165,243,252,0.85)');
      gradient.addColorStop(0.6, 'rgba(99,102,241,0.3)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 64, 64);
    }
    const pTexture = new THREE.CanvasTexture(canvas);

    const pGeometry = new THREE.BufferGeometry();
    pGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const pMaterial = new THREE.PointsMaterial({
      size: 6.5,
      map: pTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const particleSystem = new THREE.Points(pGeometry, pMaterial);
    nGroup.add(particleSystem);

    // Koncentryczne pierścienie orbitalne i żyroskop astrolabium
    const ringsGroup = new THREE.Group();
    nGroup.add(ringsGroup);

    const ringGeom1 = new THREE.RingGeometry(210, 212, 128);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
    });
    const ring1 = new THREE.Mesh(ringGeom1, ringMat1);
    ring1.rotation.x = Math.PI * 0.42;
    ringsGroup.add(ring1);

    const ringGeom2 = new THREE.RingGeometry(250, 251.5, 128);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0x6366f1,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
    });
    const ring2 = new THREE.Mesh(ringGeom2, ringMat2);
    ring2.rotation.y = Math.PI * 0.35;
    ring2.rotation.z = Math.PI * 0.15;
    ringsGroup.add(ring2);

    // Zewnętrzny przerywany pierścień
    const outerCurve = new THREE.EllipseCurve(0, 0, 280, 280, 0, 2 * Math.PI, false, 0);
    const outerPoints = outerCurve.getPoints(100);
    const outerGeom = new THREE.BufferGeometry().setFromPoints(outerPoints);
    const outerMat = new THREE.LineDashedMaterial({
      color: 0x818cf8,
      dashSize: 8,
      gapSize: 12,
      transparent: true,
      opacity: 0.28,
    });
    const outerRing = new THREE.Line(outerGeom, outerMat);
    outerRing.computeLineDistances();
    outerRing.rotation.x = Math.PI * 0.58;
    ringsGroup.add(outerRing);

    // Gwiezdny pył kosmiczny w tle
    const dustCount = 450;
    const dustPos = new Float32Array(dustCount * 3);
    const dustCol = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const radius = 180 + Math.random() * 320;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI;
      dustPos[i * 3] = radius * Math.cos(phi) * Math.cos(theta);
      dustPos[i * 3 + 1] = radius * Math.sin(phi);
      dustPos[i * 3 + 2] = radius * Math.cos(phi) * Math.sin(theta);

      const isCyan = Math.random() > 0.5;
      dustCol[i * 3] = isCyan ? 0.22 : 0.4;
      dustCol[i * 3 + 1] = isCyan ? 0.74 : 0.42;
      dustCol[i * 3 + 2] = isCyan ? 0.97 : 0.95;
    }
    const dustGeom = new THREE.BufferGeometry();
    dustGeom.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeom.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 4.2,
      map: pTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dustSystem = new THREE.Points(dustGeom, dustMat);
    scene.add(dustSystem);

    // Interakcja z ruchem myszy (Parallax z tłumieniem bezwładności)
    let targetRotationX = 0;
    let targetRotationY = 0;

    const handleMouseMove = (e: MouseEvent) => {
      const mouseX = (e.clientX / window.innerWidth) * 2 - 1;
      const mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
      targetRotationY = mouseX * 0.45;
      targetRotationX = -mouseY * 0.35;
    };
    window.addEventListener('mousemove', handleMouseMove);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Główna pętla animacji (60 FPS)
    const startTime = performance.now();
    let animId: number;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const elapsedTime = (performance.now() - startTime) * 0.001;

      // Płynny obrót litery N
      nGroup.rotation.y += (targetRotationY - nGroup.rotation.y) * 0.05 + 0.0035;
      nGroup.rotation.x += (targetRotationX - nGroup.rotation.x) * 0.05 + Math.sin(elapsedTime * 0.4) * 0.001;

      // Niezależny obrót pierścieni
      ring1.rotation.z += 0.004;
      ring2.rotation.z -= 0.003;
      outerRing.rotation.z += 0.0015;
      dustSystem.rotation.y += 0.0008;

      // Organiczna fala sinusoidalna (oddychanie cząsteczek)
      const posAttr = pGeometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        const p = basePositions[i];
        const wave = Math.sin(elapsedTime * p.speed + p.phase) * p.amp;
        posAttr.array[i * 3] = p.x + wave * 0.3;
        posAttr.array[i * 3 + 1] = p.y + Math.cos(elapsedTime * p.speed * 0.8 + p.phase) * (p.amp * 0.4);
        posAttr.array[i * 3 + 2] = p.z + wave * 0.7;
      }
      posAttr.needsUpdate = true;

      renderer.render(scene, camera);
    };
    animate();

    onCleanup(() => {
      cancelAnimationFrame(animId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);

      pGeometry.dispose();
      pMaterial.dispose();
      pTexture.dispose();
      ringGeom1.dispose();
      ringMat1.dispose();
      ringGeom2.dispose();
      ringMat2.dispose();
      outerGeom.dispose();
      outerMat.dispose();
      dustGeom.dispose();
      dustMat.dispose();

      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    });
  });

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        'pointer-events': 'none',
        'z-index': 0,
        overflow: 'hidden',
        opacity: props.opacity ?? 0.85,
        transition: 'opacity 0.4s ease',
      }}
    />
  );
};
