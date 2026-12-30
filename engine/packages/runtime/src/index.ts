export { Avatar } from './model';
export { Behaviors, BODY_MOTION, EAR_MOTION, type BehaviorOptions } from './behaviors';
export { compileBinding, keyformWeights, locate } from './interpolate';
export { applyChain, applyLocal, makeDeformerState, finalizeDeformerState, resolveWorld, type DeformerState } from './deformers';
export { PhysicsStrand, normalizeParameter, upgradeLegacyPhysics } from './physics';
export { inspectDeformation, type DeformationReport } from './validation';
