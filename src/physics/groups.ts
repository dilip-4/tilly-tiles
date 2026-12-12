/** Rapier collision groups: (membership << 16) | filter. */
const G_FLOOR = 1;
const G_TILE = 2;
const G_HELD = 4;
const G_PERSON = 8;
const G_MARBLE = 16;
const G_TRACK = 32;
const groups = (member: number, filter: number): number => (member << 16) | filter;

export const GROUPS_FLOOR = groups(G_FLOOR, G_TILE | G_HELD | G_PERSON | G_MARBLE);
export const GROUPS_TILE = groups(G_TILE, G_FLOOR | G_TILE | G_PERSON | G_MARBLE);
export const GROUPS_HELD = groups(G_HELD, G_FLOOR);
export const GROUPS_PERSON = groups(G_PERSON, G_FLOOR | G_TILE | G_PERSON | G_MARBLE);
export const GROUPS_MARBLE = groups(G_MARBLE, G_FLOOR | G_TILE | G_PERSON | G_MARBLE | G_TRACK);
/** Marble run pieces stand on their own legs: only marbles touch them. */
export const GROUPS_TRACK = groups(G_TRACK, G_MARBLE);
/** Carried by a finger: touches nothing. */
export const GROUPS_NONE = 0;
