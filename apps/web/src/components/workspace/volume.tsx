import type { Player } from "../../lib/player/player.ts";
import { useStore } from "../../lib/use-store.ts";
import { VolumeSlider } from "../ui/volume-slider.tsx";

/** For the recording, and for the clicks and the tab sound on top of it. */
export function VolumeControl({ player, disabled }: { player: Player; disabled: boolean }) {
  const volume = useStore(player.state, (state) => state.volume);
  return (
    <VolumeSlider volume={volume} onChange={(next) => player.setVolume(next)} disabled={disabled} />
  );
}
