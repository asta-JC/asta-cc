import * as THREE from 'three';
import { createKrakenShip, type KrakenShipInstance } from './shipBuilder';
import type { FlightPacket } from './types';

interface RemoteShipEntry {
  id: string;
  username: string;
  color: string;
  ship: KrakenShipInstance;
  target: FlightPacket;
  receivedAtMs: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  rx: number;
  rz: number;
  speed: number;
  smoothBoost: number;
  thrusterTilt: number;
  thrusterYaw0: number;
  thrusterYaw1: number;
  initialized: boolean;
}

export interface RemoteShipsManager {
  group: THREE.Group;
  pushFlight: (packet: FlightPacket) => void;
  removePilot: (id: string) => void;
  setPilotSpeaking: (id: string, speaking: boolean) => void;
  update: (time: number, delta: number, cameraPos: THREE.Vector3) => void;
  setNameplatesVisible: (visible: boolean) => void;
  dispose: () => void;
}

function shortestAngleDiff(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function createRemoteShipsManager(
  bumpMap: THREE.Texture,
  roughnessMap: THREE.Texture
): RemoteShipsManager {
  const group = new THREE.Group();
  const ships = new Map<string, RemoteShipEntry>();
  const tmpShipPos = new THREE.Vector3();

  const pushFlight = (packet: FlightPacket) => {
    const nowMs = performance.now();
    const existing = ships.get(packet.id);
    if (existing) {
      if (existing.username !== packet.u || existing.color !== packet.c) {
        existing.username = packet.u;
        existing.color = packet.c;
        existing.ship.setAccentColor(packet.c, packet.u);
      }
      existing.target = packet;
      existing.receivedAtMs = nowMs;
      return;
    }

    const ship = createKrakenShip({
      bumpMap,
      roughnessMap,
      accentColor: packet.c || '#00f0ff',
      isRemote: true,
      username: packet.u || 'guest',
      includeWireframe: false,
    });
    ship.shipRoot.position.set(packet.x, packet.y, packet.z);
    ship.shipRoot.rotation.set(packet.rx, packet.yaw, packet.rz);
    group.add(ship.shipRoot);

    ships.set(packet.id, {
      id: packet.id,
      username: packet.u,
      color: packet.c,
      ship,
      target: packet,
      receivedAtMs: nowMs,
      x: packet.x,
      y: packet.y,
      z: packet.z,
      yaw: packet.yaw,
      rx: packet.rx,
      rz: packet.rz,
      speed: packet.spd,
      smoothBoost: packet.bst,
      thrusterTilt: packet.tilt,
      thrusterYaw0: packet.ty0,
      thrusterYaw1: packet.ty1,
      initialized: true,
    });
  };

  const removePilot = (id: string) => {
    const entry = ships.get(id);
    if (!entry) return;
    group.remove(entry.ship.shipRoot);
    entry.ship.dispose();
    ships.delete(id);
  };

  const setPilotSpeaking = (id: string, speaking: boolean) => {
    const entry = ships.get(id);
    if (!entry) return;
    entry.ship.setSpeaking(speaking);
  };

  const update = (time: number, delta: number, cameraPos: THREE.Vector3) => {
    const nowMs = performance.now();
    const posLerp = 1 - Math.exp(-delta * 16);
    const rotLerp = 1 - Math.exp(-delta * 14);
    const boostLerp = 1 - Math.exp(-delta * 8);

    for (const [id, entry] of ships) {
      // Safety expiry if a peer vanished silently without a leave event
      if (nowMs - entry.receivedAtMs > 25000) {
        removePilot(id);
        continue;
      }

      const t = entry.target;
      // Short-horizon forward dead reckoning for tight 1:1 side-by-side sync
      const elapsedSec = Math.min(0.16, Math.max(0, (nowMs - entry.receivedAtMs) / 1000));
      const predX = t.x + Math.sin(t.yaw) * t.spd * elapsedSec;
      const predZ = t.z + Math.cos(t.yaw) * t.spd * elapsedSec;

      const distJump = Math.hypot(predX - entry.x, predZ - entry.z);
      if (distJump > 30) {
        entry.x = predX;
        entry.y = t.y;
        entry.z = predZ;
        entry.yaw = t.yaw;
      } else {
        entry.x = THREE.MathUtils.lerp(entry.x, predX, posLerp);
        entry.y = THREE.MathUtils.lerp(entry.y, t.y, posLerp);
        entry.z = THREE.MathUtils.lerp(entry.z, predZ, posLerp);
        entry.yaw += shortestAngleDiff(entry.yaw, t.yaw) * rotLerp;
      }

      entry.rx = THREE.MathUtils.lerp(entry.rx, t.rx, rotLerp);
      entry.rz = THREE.MathUtils.lerp(entry.rz, t.rz, rotLerp);
      entry.speed = THREE.MathUtils.lerp(entry.speed, t.spd, posLerp);
      entry.smoothBoost = THREE.MathUtils.lerp(entry.smoothBoost, t.bst, boostLerp);
      entry.thrusterTilt = THREE.MathUtils.lerp(entry.thrusterTilt, t.tilt, rotLerp);
      entry.thrusterYaw0 = THREE.MathUtils.lerp(entry.thrusterYaw0, t.ty0, rotLerp);
      entry.thrusterYaw1 = THREE.MathUtils.lerp(entry.thrusterYaw1, t.ty1, rotLerp);

      const { ship } = entry;
      ship.shipRoot.position.set(entry.x, entry.y, entry.z);
      ship.shipRoot.rotation.y = entry.yaw;
      ship.shipRoot.rotation.x = entry.rx;
      ship.shipRoot.rotation.z = entry.rz;

      if (ship.thrusterGroups[0]) {
        ship.thrusterGroups[0].rotation.x = entry.thrusterTilt;
        ship.thrusterGroups[0].rotation.y = entry.thrusterYaw0;
      }
      if (ship.thrusterGroups[1]) {
        ship.thrusterGroups[1].rotation.x = entry.thrusterTilt;
        ship.thrusterGroups[1].rotation.y = entry.thrusterYaw1;
      }

      const speedNorm = THREE.MathUtils.clamp(entry.speed / 16, 0, 1.4);
      const plumeScaleTarget = 0.62 + speedNorm * 0.62 + entry.smoothBoost * 0.68;
      const radialScale = 0.84 + speedNorm * 0.18 + entry.smoothBoost * 0.18;
      const flicker = 1.0 + Math.sin(time * 36 + entry.x) * 0.045 + Math.cos(time * 23) * 0.035;
      const thrustVal = 0.78 + speedNorm * 0.32 + entry.smoothBoost * 0.38;

      for (const pm of ship.plasmaMaterials) {
        pm.uniforms.uTime.value = time;
        pm.uniforms.uSpeedNorm.value = THREE.MathUtils.lerp(pm.uniforms.uSpeedNorm.value, speedNorm, delta * 8);
        pm.uniforms.uThrust.value = THREE.MathUtils.lerp(pm.uniforms.uThrust.value, thrustVal * flicker, delta * 9);
      }

      ship.exhaustPlumes.forEach((p) => {
        p.scale.set(
          THREE.MathUtils.lerp(p.scale.x, radialScale, delta * 8),
          THREE.MathUtils.lerp(p.scale.y, radialScale, delta * 8),
          THREE.MathUtils.lerp(p.scale.z, plumeScaleTarget * flicker, delta * 9)
        );
      });

      ship.exhaustCores.forEach((c) => {
        c.scale.set(
          THREE.MathUtils.lerp(c.scale.x, radialScale, delta * 8),
          THREE.MathUtils.lerp(c.scale.y, radialScale, delta * 8),
          THREE.MathUtils.lerp(c.scale.z, plumeScaleTarget * 1.06 * flicker, delta * 9)
        );
      });

      ship.blinkingLights.forEach(({ mat, offset }) => {
        const pulse = Math.pow(Math.max(0, Math.sin(time * 4.5 + offset)), 6);
        mat.emissiveIntensity = 1.2 + pulse * 6.5;
      });

      if (ship.nameplateSprite) {
        tmpShipPos.set(entry.x, entry.y, entry.z);
        const camDist = cameraPos.distanceTo(tmpShipPos);
        const distFactor = THREE.MathUtils.clamp(camDist / 20, 0.85, 2.4);
        ship.nameplateSprite.position.y = 3.6 + (distFactor - 0.85) * 0.6;
        ship.nameplateSprite.scale.set(6.2 * distFactor, 1.55 * distFactor, 1);
      }
    }
  };

  const setNameplatesVisible = (visible: boolean) => {
    for (const entry of ships.values()) {
      if (entry.ship.nameplateSprite) {
        entry.ship.nameplateSprite.visible = visible;
      }
    }
  };

  const dispose = () => {
    for (const entry of ships.values()) {
      group.remove(entry.ship.shipRoot);
      entry.ship.dispose();
    }
    ships.clear();
  };

    return {
    group,
    pushFlight,
    removePilot,
    setPilotSpeaking,
    update,
    setNameplatesVisible,
    dispose,
  };
}
