import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ARENA_RADIUS } from './worldLayout';
import type { ControlInput, CraftState, WorldZone } from './types';

interface HoverbikeProps {
  inputRef: React.MutableRefObject<ControlInput>;
  craftRef: React.MutableRefObject<CraftState>;
  teleportTarget: [number, number, number] | null;
  onTeleportDone: () => void;
  zones: WorldZone[];
  onActiveZoneChange: (zoneId: string | null) => void;
  paused: boolean;
  isMobile: boolean;
}

export function Hoverbike({
  inputRef,
  craftRef,
  teleportTarget,
  onTeleportDone,
  zones,
  onActiveZoneChange,
  paused,
  isMobile,
}: HoverbikeProps) {
  const bikeRef = useRef<THREE.Group>(null);
  const thrusterRef = useRef<THREE.Mesh>(null);
  const velocityRef = useRef(0);
  const activeZoneRef = useRef<string | null>(null);
  const orbitYawRef = useRef(0);
  const draggingRef = useRef(false);
  const lastPointerXRef = useRef(0);
  const { camera, gl } = useThree();

  // Allow subtle mouse/touch drag on the canvas background to peek around
  useEffect(() => {
    const dom = gl.domElement;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      draggingRef.current = true;
      lastPointerXRef.current = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const dx = e.clientX - lastPointerXRef.current;
      lastPointerXRef.current = e.clientX;
      orbitYawRef.current -= dx * 0.0045;
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [gl]);

  // Handle instant teleport from HUD nav
  useEffect(() => {
    if (!teleportTarget) return;
    const [tx, , tz] = teleportTarget;
    // Land slightly in front of the zone center
    const angle = Math.atan2(tz, tx);
    const offset = Math.hypot(tx, tz) > 2 ? 3.2 : 5.5;
    craftRef.current.x = tx - Math.cos(angle) * offset;
    craftRef.current.z = tz - Math.sin(angle) * offset;
    craftRef.current.yaw = Math.atan2(tx - craftRef.current.x, tz - craftRef.current.z);
    velocityRef.current = 0;
    orbitYawRef.current = 0;
    onTeleportDone();
  }, [teleportTarget, craftRef, onTeleportDone]);

  const targetCamPos = useRef(new THREE.Vector3(0, 8, 16));
  const lookTarget = useRef(new THREE.Vector3(0, 1.2, 0));

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const craft = craftRef.current;
    const input = paused ? { forward: 0, turn: 0, boost: false } : inputRef.current;

    const maxSpeed = input.boost ? 24 : 15;
    const accel = input.boost ? 34 : 22;

    if (Math.abs(input.forward) > 0.05) {
      velocityRef.current += input.forward * accel * dt;
    } else {
      // Smooth inertia damping
      velocityRef.current *= Math.pow(0.06, dt);
      if (Math.abs(velocityRef.current) < 0.05) velocityRef.current = 0;
    }
    velocityRef.current = THREE.MathUtils.clamp(velocityRef.current, -9, maxSpeed);

    // Turning scales gently with movement or allows stationary pivot
    const turnDir = velocityRef.current < -0.5 ? -1 : 1;
    const turnRate = 2.6;
    craft.yaw -= input.turn * turnRate * turnDir * dt;

    // Slowly recenter manual camera orbit while driving
    if (!draggingRef.current && Math.abs(input.forward) > 0.1) {
      orbitYawRef.current *= Math.pow(0.25, dt);
    }

    craft.x += Math.sin(craft.yaw) * velocityRef.current * dt;
    craft.z += Math.cos(craft.yaw) * velocityRef.current * dt;
    craft.speed = Math.abs(velocityRef.current);

    // Soft arena boundary
    const distFromCenter = Math.hypot(craft.x, craft.z);
    if (distFromCenter > ARENA_RADIUS - 1.5) {
      const clampR = ARENA_RADIUS - 1.5;
      craft.x = (craft.x / distFromCenter) * clampR;
      craft.z = (craft.z / distFromCenter) * clampR;
      velocityRef.current *= 0.5;
    }

    // Update 3D bike transform
    if (bikeRef.current) {
      const hoverY = 0.52 + Math.sin(clock.getElapsedTime() * 4.2) * 0.07;
      bikeRef.current.position.set(craft.x, hoverY, craft.z);
      bikeRef.current.rotation.y = craft.yaw;
      // Dynamic banking & pitch
      bikeRef.current.rotation.z = THREE.MathUtils.lerp(
        bikeRef.current.rotation.z,
        input.turn * 0.28,
        dt * 8
      );
      bikeRef.current.rotation.x = THREE.MathUtils.lerp(
        bikeRef.current.rotation.x,
        -velocityRef.current * 0.012,
        dt * 8
      );
    }

    if (thrusterRef.current) {
      const pulse = input.boost ? 1.7 + Math.sin(clock.getElapsedTime() * 35) * 0.3 : 0.8 + craft.speed * 0.05;
      thrusterRef.current.scale.set(1, 1, pulse);
    }

    // Smooth third-person follow camera
    const camAngle = craft.yaw + orbitYawRef.current;
    const camDist = isMobile ? 12.5 : 10.5;
    const camHeight = isMobile ? 6.8 : 5.4;
    targetCamPos.current.set(
      craft.x - Math.sin(camAngle) * camDist,
      camHeight,
      craft.z - Math.cos(camAngle) * camDist
    );
    camera.position.lerp(targetCamPos.current, 1 - Math.pow(0.015, dt));

    lookTarget.current.set(
      craft.x + Math.sin(craft.yaw) * 2.5,
      1.3,
      craft.z + Math.cos(craft.yaw) * 2.5
    );
    camera.lookAt(lookTarget.current);

    // Proximity zone detection (only fires callback when changed)
    let foundId: string | null = null;
    for (const zone of zones) {
      const d = Math.hypot(craft.x - zone.position[0], craft.z - zone.position[2]);
      if (d <= zone.radius + 0.8) {
        foundId = zone.id;
        break;
      }
    }
    if (foundId !== activeZoneRef.current) {
      activeZoneRef.current = foundId;
      onActiveZoneChange(foundId);
    }
  });

  return (
    <group ref={bikeRef} position={[0, 0.52, 8]}>
      {/* Main Sleek Chassis */}
      <mesh position={[0, 0.05, 0]}>
        <boxGeometry args={[0.85, 0.34, 2.3]} />
        <meshStandardMaterial color="#14151b" metalness={0.85} roughness={0.22} />
      </mesh>
      {/* Front Nose Cone */}
      <mesh position={[0, 0.08, 1.32]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.42, 0.8, 4]} />
        <meshStandardMaterial color="#1b1c24" metalness={0.9} roughness={0.18} />
      </mesh>
      {/* Gold Trim Rails */}
      <mesh position={[0.45, 0.08, 0]}>
        <boxGeometry args={[0.07, 0.12, 2.0]} />
        <meshStandardMaterial color="#dfbc68" emissive="#dfbc68" emissiveIntensity={0.9} />
      </mesh>
      <mesh position={[-0.45, 0.08, 0]}>
        <boxGeometry args={[0.07, 0.12, 2.0]} />
        <meshStandardMaterial color="#dfbc68" emissive="#dfbc68" emissiveIntensity={0.9} />
      </mesh>
      {/* Canopy / Cockpit */}
      <mesh position={[0, 0.3, 0.1]}>
        <boxGeometry args={[0.56, 0.24, 1.05]} />
        <meshStandardMaterial color="#00f0ff" emissive="#00f0ff" emissiveIntensity={0.45} metalness={0.9} roughness={0.1} />
      </mesh>
      {/* Rear Thruster Glow */}
      <mesh ref={thrusterRef} position={[0, 0.06, -1.35]}>
        <boxGeometry args={[0.48, 0.18, 0.45]} />
        <meshBasicMaterial color="#00f0ff" />
      </mesh>
      {/* Underbody Neon Glow */}
      <pointLight position={[0, -0.2, 0]} intensity={3.5} distance={6} color="#00f0ff" />
    </group>
  );
}
