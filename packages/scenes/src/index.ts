/**
 * @muqarnas/scenes — GSAP ScrollTrigger choreography over the locked
 * lighting language and the rising-vault rig.
 */
export { RisingVaultRig, cascadeTiers, type RigOptions } from './rig.js';
export { createScene1, makeScene1Objects, type Scene1Objects } from './scene1.js';
export {
  createScene2,
  makeScene2Objects,
  toSexagesimal,
  type Scene2Dom,
  type Scene2Objects,
} from './scene2.js';
export { createScene3, makeScene3Objects, type Scene3Objects } from './scene3.js';
export { createScene4, makeScene4Objects, type Scene4Objects } from './scene4.js';
export { climbCurve, createScene6, type Scene6Parts } from './scene6.js';
export {
  DAY_START_DEG,
  createScene8,
  dayAzimuth,
  dayState,
  
  type Scene8Parts,
} from './scene8.js';
export {
  createExplorer,
  explorerLight,
  poseFor,
  slicePlane,
  tierLevel,
  type ExplorerController,
  type ExplorerVault,
  type ExplorerView,
  type Pick,
  type Pose,
} from './explorer.js';
export {
  createScene9,
  makeScene9Objects,
  returnDescent,
  
  type Scene9Objects,
  type Scene9Parts,
} from './scene9.js';
export { createScene5, type Scene5Extras } from './scene5.js';
export { createScene7, type Scene7Parts } from './scene7.js';
export { makePlanLines } from './planLines.js';
export { bindCutDissolve, bindScrubbedScene, gsap, ScrollTrigger } from './scroll.js';
export { prefersReducedMotion } from './motion.js';
