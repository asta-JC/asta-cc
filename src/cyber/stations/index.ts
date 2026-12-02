import type { WorldZone } from '../types';
import { createCommunicationNexusStation } from './CommunicationNexus';
import { createMushiromCinemaStation } from './MushiromCinema';
import { createMysteryMonolithStation } from './MysteryMonolith';
import type { OceanStation, OceanStationOptions } from './types';

export type {
  MonolithWaterData,
  OceanStation,
  OceanStationOptions,
  StationAudioTelemetry,
  StationCollider,
  StationDockArea,
  StationPylon,
  StationUpdateContext,
  StationWaterLightData,
} from './types';
export { resolveCircleColliders } from './shared';

/**
 * Factory mapping portfolio destination zones to dedicated 3D ocean stations
 * by zone identifier/kind (never by array order), leaving un-upgraded points
 * to render their standard diamond beacon.
 */
export function createCustomStationForZone(
  zone: WorldZone,
  options: OceanStationOptions
): OceanStation | null {
  if (zone.id === 'comms' || zone.kind === 'comms') {
    return createCommunicationNexusStation(zone, options);
  }
  if (
    zone.project?.id === 'mushirom' ||
    zone.id === 'project-mushirom' ||
    /mushirom/i.test(zone.title)
  ) {
    return createMushiromCinemaStation(zone, options);
  }
  if (
    zone.project?.id === 'mysterious-project' ||
    zone.id === 'project-mysterious-project' ||
    /myster/i.test(zone.title)
  ) {
    return createMysteryMonolithStation(zone, options);
  }
  return null;
}
