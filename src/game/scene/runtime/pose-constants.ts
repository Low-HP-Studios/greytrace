import * as THREE from "three";

export const MENU_LOOK_HEIGHT = 1.12;
export const MENU_FRONT_DISTANCE = 1.72;
export const MENU_FRONT_HEIGHT = 1.25;
export const MENU_SIDE_DRIFT = 0.08;
export const MENU_VERTICAL_DRIFT = 0.025;
export const MENU_LOOK_DRIFT = 0.05;
export const MENU_SHOULDER_OFFSET = 0.54;
export const MENU_LOOK_SHOULDER_OFFSET = 0.04;
export const MENU_FOV = 31;
// Aligned with PlayerController: CAMERA_ARM_LENGTH=2.25, CAMERA_DEFAULT_ELEVATION=0.35
// horizontalDist = 2.25 * cos(0.35) ≈ 2.11, verticalDist = 2.25 * sin(0.35) ≈ 0.77
// camera.y = LOOK_AT_HEIGHT(1.2) + verticalDist(0.77) ≈ 1.97
export const TRANSITION_BACK_DISTANCE = 2.11;
export const TRANSITION_BACK_HEIGHT = 1.97;
export const TRANSITION_SHOULDER = 0.5;
export const TRANSITION_LOOK_DISTANCE = 14;
export const BOOT_REVEAL_BACK_DISTANCE = 2.75;
export const BOOT_REVEAL_BACK_HEIGHT = 1.38;
export const BOOT_REVEAL_SHOULDER = 0.22;
export const BOOT_REVEAL_LOOK_HEIGHT = 0.86;
export const BOOT_REVEAL_LOOK_DISTANCE = 0.42;
export const HEAD_YAW_AXIS = new THREE.Vector3(0, 1, 0);
export const X_AXIS = new THREE.Vector3(1, 0, 0);
export const HEAD_YAW_QUAT = new THREE.Quaternion();
export const HEAD_PITCH_QUAT = new THREE.Quaternion();
export const UPPER_TORSO_LEAN_QUAT = new THREE.Quaternion();
export const UPPER_TORSO_PITCH_QUAT = new THREE.Quaternion();
export const SLIDE_UPPER_TORSO_PITCH_QUAT = new THREE.Quaternion();
export const UPPER_TORSO_LEAN_ANGLE = THREE.MathUtils.degToRad(18);
export const LOWER_TORSO_LEAN_ANGLE = THREE.MathUtils.degToRad(10);
export const LOWER_TORSO_LEAN_QUAT = new THREE.Quaternion();
export const SLIDE_LOWER_TORSO_PITCH_QUAT = new THREE.Quaternion();
export const CROUCH_AIM_HEAD_LIFT_ANGLE = THREE.MathUtils.degToRad(12);
export const CROUCH_AIM_UPPER_TORSO_LIFT_ANGLE = THREE.MathUtils.degToRad(16);
export const SLIDE_UPPER_TORSO_BACK_ANGLE = THREE.MathUtils.degToRad(30);
export const SLIDE_LOWER_TORSO_BACK_ANGLE = THREE.MathUtils.degToRad(18);
export const SLIDE_CHARACTER_DROP = 0.08;

// Aim follow: distribute camera pitch/yaw across spine and head for natural look
export const AIM_PITCH_TORSO_FRACTION = 0.55;
export const AIM_PITCH_HEAD_FRACTION = 0.35;
export const AIM_YAW_TORSO_FRACTION = 0.6;
export const RIFLE_READY_PITCH_TORSO_FRACTION = 0.82;
export const AIM_PITCH_TORSO_QUAT = new THREE.Quaternion();
export const AIM_PITCH_HEAD_QUAT = new THREE.Quaternion();
export const AIM_YAW_TORSO_QUAT = new THREE.Quaternion();
export const RIFLE_READY_YAW_OFFSET = THREE.MathUtils.degToRad(-3.5);
export const RIFLE_READY_YAW_QUAT = new THREE.Quaternion();
export const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ADS weapon positioning: camera-local offsets so the sight aligns with screen center.
// x = right, y = up, z = forward (in camera space). Will be tuned iteratively.
export const RIFLE_ADS_CAMERA_OFFSET = { x: 0, y: -0.05, z: 0.264 };
export const SNIPER_ADS_CAMERA_OFFSET = { x: 0.007, y: 0.016, z: 0.105 };
