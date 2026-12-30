import data from '../standard-parameters.json';
import type { Parameter } from './types';

/** The v1 standard parameter set: the contract between tracking and every model. */
export const STANDARD_PARAMETERS: readonly Parameter[] = data.parameters as Parameter[];

export const STANDARD_PARAMETER_IDS = new Set(STANDARD_PARAMETERS.map((p) => p.id));

/** HandPose preset indices. */
export const HAND_POSES = ['open', 'fist', 'point', 'peace', 'wave'] as const;
