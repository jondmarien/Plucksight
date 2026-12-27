import { useRef, useState } from "react";
import { canSetVolume, savedAudibleVolume, saveVolume } from "../../lib/player/volume.ts";
import { MutedIcon, VolumeIcon } from "./icons.tsx";

interface VolumeSliderProps {
  volume: number;
  onChange: (volume: number) => void;
  disabled?: boolean;
}

/** Remembers what was set, for the next song. Not shown where only the device can change the volume. */
export function VolumeSlider({ volume, onChange, disabled = false }: VolumeSliderProps) {
  const [usable] = useState(canSetVolume);
  const beforeMute = useRef(savedAudibleVolume());
  if (!usable) return null;

  const change = (next: number): void => {
    onChange(next);
    saveVolume(next);
  };
  const muted = volume === 0;
  const percent = `${Math.round(volume * 100)}%`;
  return (
    <div className="volume">
      <button
        type="button"
        className="btn btn-quiet btn-square"
        aria-label="Mute"
        aria-pressed={muted}
        title={muted ? "Sound on" : "Mute"}
        disabled={disabled}
        onClick={() => {
          if (!muted) beforeMute.current = volume;
          change(muted ? beforeMute.current : 0);
        }}
        data-testid="mute"
      >
        {muted ? <MutedIcon /> : <VolumeIcon />}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        disabled={disabled}
        aria-label="Volume"
        aria-valuetext={percent}
        title={`Volume ${percent}`}
        onChange={(event) => change(event.target.valueAsNumber)}
        data-testid="volume"
      />
    </div>
  );
}
