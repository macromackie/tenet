/** The command lines that show an overlay view to a command: through a mount namespace, or through Docker. */
export { buildOverlayCommand } from './build-overlay-command.mts';
export { buildVolumeArguments } from './build-volume-arguments.mts';
export type { View, ViewKind, ViewMount } from './mount-types.mts';
