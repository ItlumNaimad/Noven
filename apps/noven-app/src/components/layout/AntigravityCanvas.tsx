import { type Component, onMount, onCleanup } from 'solid-js';

interface AntigravityCanvasProps {
  opacity?: number;
}

interface Particle3D {
  // Pozycja w literze "N" (3D volume)
  nx: number;
  ny: number;
  nz: number;
  // Pozycja w rozszerzonej konstelacji sferycznej
  ex: number;
  ey: number;
  ez: number;
  // Aktualna pozycja i rotacja
  x: number;
  y: number;
  z: number;
  size: number;
  colorType: 'cyan' | 'indigo' | 'violet' | 'amber';
  isStructural: boolean; // Czy to główna krawędź litery N
  segmentId: number; // 0: lewa kolumna, 1: przekątna, 2: prawa kolumna, 3: orbita/tło
  indexInSegment: number;
}

export const AntigravityCanvas: Component<AntigravityCanvasProps> = (props) => {
  let canvasRef: HTMLCanvasElement | undefined;
  let animationFrameId: number;

  onMount(() => {
    if (!canvasRef) return;
    const canvas = canvasRef;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = canvas.clientWidth || window.innerWidth || 1280);
    let height = (canvas.height = canvas.clientHeight || window.innerHeight || 720);

    function syncSize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth || 1280;
      const h = canvas.clientHeight || window.innerHeight || 720;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        width = w;
        height = h;
      }
    }

    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(canvas);
    syncSize();

    // Inicjalizacja chmury punktów układającej się w trójwymiarową bryłę litery "N"
    const particles: Particle3D[] = [];
    const zLayers = [-0.32, 0.0, 0.32]; // 3 warstwy głębi 3D dla wolumetrycznej litery N

    // 1. Lewa kolumna "N" (x = -1.0, y od -1.45 do +1.45)
    const columnSteps = 14;
    for (let l = 0; l < zLayers.length; l++) {
      const z = zLayers[l];
      for (let i = 0; i < columnSteps; i++) {
        const t = i / (columnSteps - 1);
        const y = -1.45 + t * 2.9;
        const x = -1.0;
        
        // Obliczenie rozszerzonej pozycji na sferze
        const theta = (t * Math.PI) - Math.PI / 2;
        const phi = (l / zLayers.length) * Math.PI * 2;
        const r = 2.6 + (i % 3) * 0.4;
        
        particles.push({
          nx: x,
          ny: y,
          nz: z,
          ex: r * Math.cos(theta) * Math.cos(phi) - 0.4,
          ey: r * Math.sin(theta),
          ez: r * Math.cos(theta) * Math.sin(phi),
          x,
          y,
          z,
          size: l === 1 ? 2.8 : 2.2,
          colorType: l === 1 ? 'cyan' : 'indigo',
          isStructural: true,
          segmentId: 0,
          indexInSegment: l * columnSteps + i,
        });
      }
    }

    // 2. Przekątna "N" (od lewej góry x=-1.0, y=1.45 do prawej dołu x=1.0, y=-1.45)
    const diagSteps = 18;
    for (let l = 0; l < zLayers.length; l++) {
      const z = zLayers[l];
      for (let i = 0; i < diagSteps; i++) {
        const t = i / (diagSteps - 1);
        const x = -1.0 + t * 2.0;
        const y = 1.45 - t * 2.9;
        
        const theta = (t * Math.PI) - Math.PI / 2;
        const phi = (l / zLayers.length) * Math.PI * 2 + Math.PI / 3;
        const r = 2.7 + (i % 2) * 0.5;

        particles.push({
          nx: x,
          ny: y,
          nz: z,
          ex: r * Math.cos(theta) * Math.sin(phi),
          ey: r * Math.sin(theta) + 0.3,
          ez: r * Math.cos(theta) * Math.cos(phi),
          x,
          y,
          z,
          size: l === 1 ? 3.0 : 2.4,
          colorType: l === 1 ? 'violet' : 'cyan',
          isStructural: true,
          segmentId: 1,
          indexInSegment: l * diagSteps + i,
        });
      }
    }

    // 3. Prawa kolumna "N" (x = +1.0, y od -1.45 do +1.45)
    for (let l = 0; l < zLayers.length; l++) {
      const z = zLayers[l];
      for (let i = 0; i < columnSteps; i++) {
        const t = i / (columnSteps - 1);
        const y = -1.45 + t * 2.9;
        const x = 1.0;
        
        const theta = (t * Math.PI) - Math.PI / 2;
        const phi = (l / zLayers.length) * Math.PI * 2 + Math.PI;
        const r = 2.6 + (i % 3) * 0.4;

        particles.push({
          nx: x,
          ny: y,
          nz: z,
          ex: r * Math.cos(theta) * Math.cos(phi) + 0.4,
          ey: r * Math.sin(theta),
          ez: r * Math.cos(theta) * Math.sin(phi),
          x,
          y,
          z,
          size: l === 1 ? 2.8 : 2.2,
          colorType: l === 1 ? 'cyan' : 'indigo',
          isStructural: true,
          segmentId: 2,
          indexInSegment: l * columnSteps + i,
        });
      }
    }

    // 4. Wolumetryczne punkty orbitalne i halo (satelity i głębia)
    const haloCount = 42;
    for (let i = 0; i < haloCount; i++) {
      const angle = (i / haloCount) * Math.PI * 2;
      const radius = 1.6 + (i % 5) * 0.35;
      const heightOffset = Math.sin(angle * 3) * 0.7;
      
      const nx = Math.cos(angle) * radius;
      const ny = heightOffset;
      const nz = Math.sin(angle) * radius * 0.6;
      
      const ex = Math.cos(angle) * (radius * 1.8);
      const ey = Math.sin(angle * 2) * 1.5;
      const ez = Math.sin(angle) * (radius * 1.8);

      particles.push({
        nx,
        ny,
        nz,
        ex,
        ey,
        ez,
        x: nx,
        y: ny,
        z: nz,
        size: 1.5 + (i % 3) * 0.6,
        colorType: i % 4 === 0 ? 'amber' : i % 2 === 0 ? 'violet' : 'cyan',
        isStructural: false,
        segmentId: 3,
        indexInSegment: i,
      });
    }

    // Płynne śledzenie myszy z wygładzaniem (lerp)
    let mouseTargetX = 0;
    let mouseTargetY = 0;
    let mouseCurrentX = 0;
    let mouseCurrentY = 0;

    const handleMouseMove = (event: MouseEvent) => {
      const halfW = window.innerWidth / 2;
      const halfH = window.innerHeight / 2;
      mouseTargetX = (event.clientX - halfW) / halfW;
      mouseTargetY = (event.clientY - halfH) / halfH;
    };
    window.addEventListener('mousemove', handleMouseMove);

    let startTime = performance.now();

    function render(currentTime: number) {
      if (!canvas || !ctx) return;
      const elapsed = (currentTime - startTime) * 0.001; // czas w sekundach

      syncSize();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.save();
      ctx.scale(dpr, dpr);

      // Wygładzanie myszy
      mouseCurrentX += (mouseTargetX - mouseCurrentX) * 0.04;
      mouseCurrentY += (mouseTargetY - mouseCurrentY) * 0.04;

      // Cykl morfingu:
      // - 0s..4s: Litera "N" obraca się w 3D, krystalicznie zwarta
      // - 4s..6s: Płynne rozszerzanie do sferycznej konstelacji
      // - 6s..8.5s: Pulsująca konstelacja w 3D
      // - 8.5s..10.5s: Magnetyczny powrót i re-krystalizacja do litery "N"
      const cyclePeriod = 11.0;
      const cycleTime = elapsed % cyclePeriod;

      let expansionFactor = 0.0;
      if (cycleTime < 4.0) {
        // Stabilna litera N z lekkim oddechem
        expansionFactor = 0.0 + Math.sin(cycleTime * 1.5) * 0.03;
      } else if (cycleTime < 6.0) {
        // Rozszerzanie (smoothstep easing)
        const t = (cycleTime - 4.0) / 2.0;
        expansionFactor = t * t * (3 - 2 * t);
      } else if (cycleTime < 8.5) {
        // Maksymalne rozszerzenie z harmoniczną pulsacją
        const t = (cycleTime - 6.0) / 2.5;
        expansionFactor = 1.0 + Math.sin(t * Math.PI * 2) * 0.08;
      } else {
        // Płynny powrót do litery N
        const t = (cycleTime - 8.5) / 2.0;
        const ease = t * t * (3 - 2 * t);
        expansionFactor = 1.0 - ease;
      }

      // Kąty obrotu 3D
      // Płynny, stały majestatyczny obrót wokół osi Y
      const rotY = elapsed * 0.38;
      // Delikatne kołysanie w osi X z uwzględnieniem pozycji kursora
      const rotX = 0.22 + Math.sin(elapsed * 0.25) * 0.08 - mouseCurrentY * 0.32;
      // Lekki przechył w osi Z
      const rotZ = Math.sin(elapsed * 0.18) * 0.05 + mouseCurrentX * 0.22;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosZ = Math.cos(rotZ);
      const sinZ = Math.sin(rotZ);

      // Czyszczenie tła z subtelną poświatą głębi
      ctx.clearRect(0, 0, width, height);

      // Centralne współrzędne i skala projekcji perspektywicznej
      const centerX = width * 0.5;
      const centerY = height * 0.5;
      const scaleBase = Math.min(width, height) * 0.24;
      const cameraDistance = 4.2;

      // Tablica przetworzonych punktów do projekcji 2D
      interface ProjectedNode {
        px: number;
        py: number;
        pz: number;
        depthScale: number;
        alpha: number;
        particle: Particle3D;
      }

      const projected: ProjectedNode[] = [];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        
        // Morfowanie między literą "N" a rozszerzoną konstelacją
        const rawX = p.nx * (1 - expansionFactor) + p.ex * expansionFactor;
        const rawY = p.ny * (1 - expansionFactor) + p.ey * expansionFactor;
        const rawZ = p.nz * (1 - expansionFactor) + p.ez * expansionFactor;

        // 1. Rotacja Y
        const x1 = rawX * cosY + rawZ * sinY;
        const y1 = rawY;
        const z1 = -rawX * sinY + rawZ * cosY;

        // 2. Rotacja X
        const x2 = x1;
        const y2 = y1 * cosX - z1 * sinX;
        const z2 = y1 * sinX + z1 * cosX;

        // 3. Rotacja Z
        const x3 = x2 * cosZ - y2 * sinZ;
        const y3 = x2 * sinZ + y2 * cosZ;
        const z3 = z2;

        // Projekcja perspektywiczna (z uwzględnieniem głębi)
        const depth = cameraDistance - z3;
        const depthScale = cameraDistance / Math.max(0.8, depth);

        const px = centerX + x3 * scaleBase * depthScale;
        const py = centerY - y3 * scaleBase * depthScale;

        // Jasność zależna od odległości od kamery
        const normZ = (z3 + 1.8) / 3.6; // 0 (daleko) do 1 (blisko)
        const alpha = Math.max(0.18, Math.min(1.0, 0.35 + normZ * 0.65));

        projected.push({
          px,
          py,
          pz: z3,
          depthScale,
          alpha,
          particle: p,
        });
      }

      // 1. RYSOWANIE WIĄZAŃ STRUKTURALNYCH I FILAMENTÓW (Linie łączące w 3D)
      ctx.lineWidth = 1.0;
      ctx.globalCompositeOperation = 'lighter';

      const maxDistConnect = 0.52 + expansionFactor * 0.15;
      const maxDistSq = maxDistConnect * maxDistConnect;

      // Łączenie sąsiadów w segmentach (główny szkielet litery N)
      for (let i = 0; i < projected.length; i++) {
        const pA = projected[i];
        for (let j = i + 1; j < projected.length; j++) {
          const pB = projected[j];

          // Sprawdzamy odległość w przestrzeni 3D modelu (przed projekcją, z uwzględnieniem ekspansji)
          const dx = pA.particle.nx - pB.particle.nx;
          const dy = pA.particle.ny - pB.particle.ny;
          const dz = pA.particle.nz - pB.particle.nz;
          const distSq = dx * dx + dy * dy + dz * dz;

          const isSameSegment = pA.particle.segmentId === pB.particle.segmentId;
          const isNearby = distSq < maxDistSq;

          if (isNearby) {
            const distance = Math.sqrt(distSq);
            const lineStrength = (1 - distance / maxDistConnect);
            const combinedAlpha = Math.min(pA.alpha, pB.alpha) * lineStrength * 0.45;

            if (combinedAlpha > 0.02) {
              ctx.beginPath();
              ctx.moveTo(pA.px, pA.py);
              ctx.lineTo(pB.px, pB.py);

              if (pA.particle.isStructural && pB.particle.isStructural && isSameSegment) {
                // Szkielet bryły N: żywy cyjan/indygo z wyrazistszym akcentem
                ctx.strokeStyle = `rgba(129, 140, 248, ${combinedAlpha * 1.4})`;
              } else {
                // Połączenia poprzeczne / konstelacja
                ctx.strokeStyle = `rgba(56, 189, 248, ${combinedAlpha * 0.8})`;
              }
              ctx.stroke();
            }
          }
        }
      }

      // 2. RYSOWANIE ŚWIECĄCYCH WĘZŁÓW / KROPEK (Posortowane według głębokości Z)
      projected.sort((a, b) => a.pz - b.pz);

      for (let i = 0; i < projected.length; i++) {
        const node = projected[i];
        const r = node.particle.size * node.depthScale;
        if (r <= 0.2) continue;

        // Dobór palety neonowej
        let coreColor = '#ffffff';
        let glowColor = 'rgba(99, 102, 241, ';
        if (node.particle.colorType === 'cyan') {
          glowColor = 'rgba(56, 189, 248, ';
          coreColor = '#e0f2fe';
        } else if (node.particle.colorType === 'violet') {
          glowColor = 'rgba(168, 85, 247, ';
          coreColor = '#f3e8ff';
        } else if (node.particle.colorType === 'amber') {
          glowColor = 'rgba(251, 146, 60, ';
          coreColor = '#ffedd5';
        }

        // Zewnętrzna poświata cząstki (Radial Glow)
        const glowRadius = Math.max(r * 3.5, 4);
        const grad = ctx.createRadialGradient(node.px, node.py, r * 0.4, node.px, node.py, glowRadius);
        grad.addColorStop(0, `${glowColor}${node.alpha * 0.85})`);
        grad.addColorStop(0.5, `${glowColor}${node.alpha * 0.3})`);
        grad.addColorStop(1, `${glowColor}0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(node.px, node.py, glowRadius, 0, Math.PI * 2);
        ctx.fill();

        // Krystaliczny rdzeń punktu
        ctx.fillStyle = coreColor;
        ctx.globalAlpha = node.alpha;
        ctx.beginPath();
        ctx.arc(node.px, node.py, Math.max(0.8, r * 0.9), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      ctx.restore();
      animationFrameId = requestAnimationFrame(render);
    }

    animationFrameId = requestAnimationFrame(render);

    onCleanup(() => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      resizeObserver.disconnect();
    });
  });

  return (
    <div
      style={{
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        'pointer-events': 'none',
        opacity: props.opacity ?? 0.65,
        'z-index': 0,
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
};
