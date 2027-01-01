import { INLET } from "./inlet";
import type { MovementMap, MovementMapId } from "./movement-map";
import { STANDPIPE } from "./standpipe";

export const MOVEMENT_MAPS: readonly MovementMap[] = [INLET, STANDPIPE];

export const getMovementMap = (id: MovementMapId): MovementMap => MOVEMENT_MAPS.find((map) => map.id === id) ?? INLET;
