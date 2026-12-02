import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { ARENA_RADIUS } from './worldLayout';
import type { WorldZone } from './types';

interface CyberArenaProps {
  zones: WorldZone[];
  activeZoneId: string | null;
  theme: 'dark' | 'light';
  isMobile: boolean;
  onSelectZone: (zone: WorldZone) => void;
}

function CentralAMark({ gold }: { gold: string }) {
  const groupRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.position.y = 3.1 + Math.sin(t * 1.4) * 0.22;
      groupRef.current.rotation.y = Math.sin(t * 0.45) * 0.35;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.5;
      ringRef.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.6) * 0.2;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.z = -t * 0.35;
      ring2Ref.current.rotation.y = t * 0.4;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      <group ref={groupRef} position={[0, 3.1, 0]}>
        {/* Left & Right legs of calligraphic A */}
        <mesh position={[-0.68, 0, 0]} rotation={[0, 0, -0.32]}>
          <boxGeometry args={[0.28, 3.1, 0.28]} />
          <meshStandardMaterial color={gold} emissive={gold} emissiveIntensity={0.85} metalness={0.8} roughness={0.2} />
        </mesh>
        <mesh position={[0.68, 0, 0]} rotation={[0, 0, 0.32]}>
          <boxGeometry args={[0.28, 3.1, 0.28]} />
          <meshStandardMaterial color={gold} emissive={gold} emissiveIntensity={0.85} metalness={0.8} roughness={0.2} />
        </mesh>
        {/* Crossbar */}
        <mesh position={[0, -0.25, 0]}>
          <boxGeometry args={[1.45, 0.22, 0.24]} />
          <meshStandardMaterial color="#00f0ff" emissive="#00f0ff" emissiveIntensity={1.2} />
        </mesh>
        {/* Apex diamond */}
        <mesh position={[0, 1.55, 0]} rotation={[0, Math.PI / 4, Math.PI / 4]}>
          <boxGeometry args={[0.35, 0.35, 0.35]} />
          <meshStandardMaterial color={gold} emissive={gold} emissiveIntensity={1.4} />
        </mesh>
      </group>

      {/* Orbiting cyber rings */}
      <mesh ref={ringRef} position={[0, 2.8, 0]}>
        <torusGeometry args={[2.5, 0.04, 12, 48]} />
        <meshBasicMaterial color={gold} transparent opacity={0.65} />
      </mesh>
      <mesh ref={ring2Ref} position={[0, 2.8, 0]}>
        <torusGeometry args={[3.1, 0.03, 12, 48]} />
        <meshBasicMaterial color="#00f0ff" transparent opacity={0.4} />
      </mesh>
    </group>
  );
}

function ZoneArtifact({ zone, active }: { zone: WorldZone; active: boolean }) {
  const spinRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (spinRef.current) {
      spinRef.current.rotation.y = t * (active ? 1.1 : 0.45);
      spinRef.current.position.y = 2.2 + Math.sin(t * 1.8 + zone.position[0]) * 0.18;
    }
  });

  if (zone.kind === 'plaza') return null;

  const isMushirom = zone.project?.featuredType === 'mushirom' || zone.project?.id === 'mushirom';
  const isCherry = zone.project?.featuredType === 'cherryapps' || zone.project?.id === 'cherryapps';

  return (
    <group ref={spinRef} position={[0, 2.2, 0]}>
      {zone.kind === 'project' && isMushirom && (
        <group>
          {/* Glossy cinema screen */}
          <mesh>
            <boxGeometry args={[2.8, 1.65, 0.12]} />
            <meshStandardMaterial color="#0c1018" metalness={0.85} roughness={0.15} />
          </mesh>
          <mesh position={[0, 0, 0.07]}>
            <planeGeometry args={[2.55, 1.4]} />
            <meshBasicMaterial color={zone.color} transparent opacity={active ? 0.42 : 0.24} />
          </mesh>
          <mesh position={[0, 0, -0.07]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[2.55, 1.4]} />
            <meshBasicMaterial color={zone.color} transparent opacity={0.18} />
          </mesh>
        </group>
      )}

      {zone.kind === 'project' && isCherry && (
        <group rotation={[0.15, 0, -0.1]}>
          {/* Android phone frame */}
          <mesh>
            <boxGeometry args={[1.15, 2.2, 0.14]} />
            <meshStandardMaterial color="#18181d" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0, 0.08]}>
            <planeGeometry args={[0.98, 1.95]} />
            <meshBasicMaterial color={zone.color} transparent opacity={active ? 0.5 : 0.28} />
          </mesh>
          {/* Floating Material 3 cards */}
          <mesh position={[0.75, 0.35, 0.28]} rotation={[0, -0.3, 0]}>
            <boxGeometry args={[0.7, 0.45, 0.04]} />
            <meshStandardMaterial color="#dfbc68" emissive="#dfbc68" emissiveIntensity={0.6} />
          </mesh>
          <mesh position={[-0.75, -0.3, 0.28]} rotation={[0, 0.3, 0]}>
            <boxGeometry args={[0.7, 0.45, 0.04]} />
            <meshStandardMaterial color="#00f0ff" emissive="#00f0ff" emissiveIntensity={0.6} />
          </mesh>
        </group>
      )}

      {zone.kind === 'project' && !isMushirom && !isCherry && (
        <group rotation={[0.4, 0.4, 0.2]}>
          {/* Obsidian monolith */}
          <mesh>
            <boxGeometry args={[1.45, 1.45, 1.45]} />
            <meshStandardMaterial color="#0e0e12" metalness={0.9} roughness={0.15} />
          </mesh>
          <mesh>
            <boxGeometry args={[1.5, 1.5, 1.5]} />
            <meshBasicMaterial color={zone.color} wireframe transparent opacity={active ? 0.85 : 0.45} />
          </mesh>
        </group>
      )}

      {zone.kind === 'notes' && (
        <group>
          {/* Data archive obelisk */}
          <mesh>
            <octahedronGeometry args={[1.05, 0]} />
            <meshStandardMaterial color="#0d1721" metalness={0.75} roughness={0.2} />
          </mesh>
          <mesh>
            <octahedronGeometry args={[1.12, 0]} />
            <meshBasicMaterial color={zone.color} wireframe transparent opacity={0.7} />
          </mesh>
        </group>
      )}

      {zone.kind === 'comms' && (
        <group>
          {/* Comms relay spire */}
          <mesh>
            <coneGeometry args={[0.85, 2.2, 6]} />
            <meshStandardMaterial color="#181018" metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.65, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.25, 0.04, 8, 32]} />
            <meshBasicMaterial color={zone.color} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function Embers({ count, color }: { count: number; color: string }) {
  const pointsRef = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * (ARENA_RADIUS - 4);
      arr[i * 3] = Math.cos(angle) * r;
      arr[i * 3 + 1] = Math.random() * 14 + 0.5;
      arr[i * 3 + 2] = Math.sin(angle) * r;
    }
    return arr;
  }, [count]);

  useFrame((_, delta) => {
    if (!pointsRef.current) return;
    const pos = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) + delta * (0.7 + (i % 5) * 0.2);
      if (y > 15) y = 0.4;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial color={color} size={0.18} transparent opacity={0.72} sizeAttenuation />
    </points>
  );
}

export function CyberArena({ zones, activeZoneId, theme, isMobile, onSelectZone }: CyberArenaProps) {
  const isDark = theme === 'dark';
  const bg = isDark ? '#060609' : '#ebe7de';
  const floorColor = isDark ? '#090a0f' : '#e0dbd0';
  const gridColor = isDark ? '#1d2233' : '#c6bfb0';
  const gold = isDark ? '#dfbc68' : '#89631c';

  // Procedural outer cyberpunk skyline towers outside the driving boundary
  const skyline = useMemo(() => {
    const towers: { x: number; z: number; w: number; h: number; d: number; neon: string }[] = [];
    const total = isMobile ? 22 : 38;
    const neons = ['#00f0ff', '#ff2a85', '#dfbc68'];
    for (let i = 0; i < total; i++) {
      const angle = (i / total) * Math.PI * 2 + (i % 3) * 0.05;
      const dist = ARENA_RADIUS + 9 + (i % 4) * 7;
      const h = 12 + ((i * 7) % 28);
      towers.push({
        x: Math.cos(angle) * dist,
        z: Math.sin(angle) * dist,
        w: 4.5 + (i % 3) * 2.2,
        h,
        d: 4.5 + ((i + 1) % 3) * 2.2,
        neon: neons[i % neons.length],
      });
    }
    return towers;
  }, [isMobile]);

  return (
    <>
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 34, 105]} />

      <ambientLight intensity={isDark ? 0.55 : 1.1} />
      <directionalLight position={[18, 32, 16]} intensity={isDark ? 1.1 : 1.4} color={isDark ? '#fff1d0' : '#ffffff'} />
      <pointLight position={[0, 7, 0]} intensity={isDark ? 18 : 8} distance={28} color={gold} />

      {/* Ground Plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <circleGeometry args={[ARENA_RADIUS + 40, 64]} />
        <meshStandardMaterial color={floorColor} roughness={0.85} metalness={0.2} />
      </mesh>

      {/* Neon Cyber Grid */}
      <gridHelper args={[140, 56, gold, gridColor]} position={[0, 0.01, 0]} />

      {/* Arena Perimeter Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <ringGeometry args={[ARENA_RADIUS - 0.35, ARENA_RADIUS, 72]} />
        <meshBasicMaterial color="#00f0ff" transparent opacity={isDark ? 0.45 : 0.65} />
      </mesh>

      {/* Central Hero Monogram */}
      <CentralAMark gold={gold} />

      {/* Rising Embers */}
      <Embers count={isMobile ? 65 : 130} color={gold} />

      {/* Skyline Towers */}
      {skyline.map((t, i) => (
        <group key={i} position={[t.x, t.h / 2, t.z]}>
          <mesh>
            <boxGeometry args={[t.w, t.h, t.d]} />
            <meshStandardMaterial color={isDark ? '#0c0d14' : '#cfc9bc'} roughness={0.7} metalness={0.3} />
          </mesh>
          <mesh position={[0, t.h * 0.25, t.d / 2 + 0.03]}>
            <planeGeometry args={[t.w * 0.55, t.h * 0.35]} />
            <meshBasicMaterial color={t.neon} transparent opacity={isDark ? 0.42 : 0.25} />
          </mesh>
          <mesh position={[0, t.h / 2 + 0.06, 0]}>
            <boxGeometry args={[t.w * 0.92, 0.12, t.d * 0.92]} />
            <meshBasicMaterial color={t.neon} />
          </mesh>
        </group>
      ))}

      {/* Interactive Zones */}
      {zones.map((zone) => {
        const active = zone.id === activeZoneId;
        return (
          <group
            key={zone.id}
            position={zone.position}
            onClick={(e) => {
              e.stopPropagation();
              onSelectZone(zone);
            }}
          >
            {/* Landing Pad Ring */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
              <ringGeometry args={[zone.radius - 0.35, zone.radius, 8]} />
              <meshBasicMaterial color={zone.color} transparent opacity={active ? 0.95 : 0.48} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
              <circleGeometry args={[zone.radius - 0.4, 8]} />
              <meshBasicMaterial color={zone.color} transparent opacity={active ? 0.16 : 0.05} />
            </mesh>

            {/* Vertical Beacon Beam */}
            {zone.kind !== 'plaza' && (
              <mesh position={[0, 5.5, 0]}>
                <cylinderGeometry args={[0.04, 0.16, 11, 8]} />
                <meshBasicMaterial color={zone.color} transparent opacity={active ? 0.42 : 0.16} />
              </mesh>
            )}

            <ZoneArtifact zone={zone} active={active} />

            {/* Floating Cyber Label */}
            <Html
              position={[0, zone.kind === 'plaza' ? 5.6 : 4.2, 0]}
              center
              distanceFactor={18}
              style={{ pointerEvents: 'auto' }}
            >
              <button
                type="button"
                className={`cyber-zone-tag${active ? ' is-active' : ''}`}
                style={{ '--zone-color': zone.color } as React.CSSProperties}
                onClick={() => onSelectZone(zone)}
              >
                <span className="cyber-zone-title">{zone.title}</span>
                {active && <span className="cyber-zone-cta">OPEN TERMINAL ↗</span>}
              </button>
            </Html>
          </group>
        );
      })}
    </>
  );
}
