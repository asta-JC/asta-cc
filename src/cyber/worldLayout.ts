import type { CmsProject, Post, Settings } from '../cms/content';
import type { WorldZone } from './types';

export const ARENA_RADIUS = 175;

export function buildWorldZones(
  settings: Settings,
  projects: CmsProject[],
  _posts?: Post[]
): WorldZone[] {
  const zones: WorldZone[] = [];

  // 1. 01 — Communication Nexus (Comms & Stack) — spacious front-right ocean sector
  zones.push({
    id: 'comms',
    kind: 'comms',
    title: 'Comms & Stack',
    subtitle: settings.location || 'Andijan, Uzbekistan · UTC+5',
    position: [62, 0, 42],
    radius: 5.2,
    color: '#ff2a85',
  });

  // 2. MushiroM — colossal floating cinema nexus anchored cleanly in spacious front-left sector
  const mushirom = projects.find(
    (p) => p.id === 'mushirom' || /mushirom/i.test(p.title)
  );
  if (mushirom) {
    zones.push({
      id: `project-${mushirom.id}`,
      kind: 'project',
      title: mushirom.title,
      subtitle: mushirom.tag || 'PROJECT',
      position: [-78, 0, 92],
      radius: 5.2,
      color: '#00f0ff',
      project: mushirom,
    });
  }

  // 3. Mystery Project — distant looming obsidian landmark far ahead across deep ocean
  const mystery = projects.find(
    (p) => p.id === 'mysterious-project' || /myster/i.test(p.title)
  );
  if (mystery) {
    zones.push({
      id: `project-${mystery.id}`,
      kind: 'project',
      title: mystery.title,
      subtitle: mystery.tag || 'PROJECT',
      position: [18, 0, 152],
      radius: 5.2,
      color: '#a97bff',
      project: mystery,
    });
  }

  return zones;
}
