import RAPIER from '@dimforge/rapier3d-compat';
import { GROUPS_MARBLE, GROUPS_PERSON, GROUPS_TRACK } from '../physics/groups';
import { MARBLE_RADIUS, trackMesh, type TrackKind, type TrackPose } from './track';

/** Physics bodies for the marble run and the little characters. */

/** A fixed piece of half-pipe starting at `pose`, its end at height `y`. */
export function addTrack(world: RAPIER.World, k: TrackKind, flip: boolean, pose: TrackPose, y: number): RAPIER.RigidBody {
  const half = -pose.yaw / 2;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(pose.x, y, pose.z)
      .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }),
  );
  const { positions, indices } = trackMesh(k, flip);
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.5).setRestitution(0).setCollisionGroups(GROUPS_TRACK),
    body,
  );
  return body;
}

/** Damped, so it rolls at an easy speed and soon stops on the flat table. */
export function addMarble(world: RAPIER.World, p: RAPIER.Vector): RAPIER.RigidBody {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setLinearDamping(2.4).setAngularDamping(1).setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.ball(MARBLE_RADIUS).setDensity(1.5).setFriction(0.5).setRestitution(0.1).setCollisionGroups(GROUPS_MARBLE), body);
  return body;
}

/** A little character: an upright capsule that can turn but never fall over. `p` is where its feet are. */
export function addPerson(world: RAPIER.World, p: RAPIER.Vector, yaw: number, radius: number, height: number): RAPIER.RigidBody {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(p.x, p.y, p.z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .enabledRotations(false, true, false)
      .setLinearDamping(0.3)
      .setAngularDamping(6)
      .setCcdEnabled(true),
  );
  world.createCollider(
    RAPIER.ColliderDesc.capsule(height / 2 - radius, radius).setTranslation(0, height / 2, 0).setDensity(0.5).setFriction(0.9).setRestitution(0).setCollisionGroups(GROUPS_PERSON),
    body,
  );
  return body;
}
