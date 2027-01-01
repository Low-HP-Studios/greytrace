import { INLET } from "./inlet";
import type { MovementMap, MovementMapId } from "./movement-map";
import { STANDPIPE } from "./standpipe";

export const MOVEMENT_MAPS: readonly MovementMap[] = [INLET, STANDPIPE];

/** The one after it in the list; after the last one the first. */
export const getNextMap = (id: MovementMapId): MovementMap => MOVEMENT_MAPS[(MOVEMENT_MAPS.findIndex((map) => map.id === id) + 1) % MOVEMENT_MAPS.length];

export const getMovementMap = (id: MovementMapId): MovementMap => MOVEMENT_MAPS.find((map) => map.id === id) ?? INLET;
