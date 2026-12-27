"""Verses and choruses by their sound: SongFormer (Hao et al., 2025).

Their code and weights are CC BY 4.0. SongFormer listens through two larger models: MusicFM (Won et
al., 2023, MIT) and MuQ (Zhu et al., 2025, code MIT, weights CC BY-NC 4.0). One file has all three.

Written again here, with the same results. Their code needs an older PyTorch and a dozen packages,
runs both large models to the end, and keeps everything in memory at once: up to 10 GB for a song.
Only the first ten of the twelve layers are used, so this stops there, and one large model is gone
before the next one is read.
"""

# ruff: noqa: PLC0415 - heavy packages load only when a song needs them

from __future__ import annotations

from collections.abc import Callable
from itertools import pairwise
from typing import Any, Protocol

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from numpy.typing import NDArray

from fretsight_worker.models.device import Movable, half_precision, run_model
from fretsight_worker.models.download import Weights, fetch_checkpoint
from fretsight_worker.models.loading import Lazy, import_librosa
from fretsight_worker.models.pcm import Samples, read_stereo
from fretsight_worker.models.progress import forward_only
from fretsight_worker.types import SAMPLE_RATE, Audio, RawSection, Report

WEIGHTS = Weights(
    name="songformer.safetensors",
    url="https://huggingface.co/ASLP-lab/SongFormer/resolve/"
    "a75880ed1b7375ac71860ec6c4fc9c899cf99515/model.safetensors",
    sha256="8dcabf4ea19973edd51b9e5794004775fa7e8de3ecfa07eb1dbce00f516ce7f7",
    size=2_755_035_132,
)

MODEL_RATE = 24_000
FRAMES_PER_SECOND = 25 / 3
LONG_SECONDS = 420
"""What the model hears at once. A longer recording is heard in several parts."""
SHORT_SECONDS = 30
"""The same sound again in windows of this length, for the details."""
SHORTEST = 1024
"""Samples. The spectrum of less than that cannot be taken."""

NAMES = {
    0: "Intro",
    1: "Verse",
    2: "Chorus",
    3: "Bridge",
    4: "Instrumental",
    5: "Outro",
    6: None,  # Silence belongs to the part next to it.
    26: "Pre-chorus",
}
"""The classes that the model was trained for in the end, out of its 128."""
_TRAINED_FOR = 5
"""The number of the data set with these classes. The model wants to know it."""

_AROUND = 99
"""Frames, 12 seconds. A border must be the clearest one that near to it."""
_TINY = 1.0
"""Seconds. A first or last part that short is a mistake."""
_SHORT_END = 10.0
"""Seconds. The same name twice in a row at an end is one part when the outer one is no longer."""

Signal = NDArray[np.float32]
Frames = NDArray[np.float32]


class SectionModel(Movable, Protocol):
    def prepare(self, samples: Samples) -> Signal:
        """Mono, at `MODEL_RATE`."""
        ...

    def hear(self, signal: Signal, report: Report) -> tuple[Frames, Frames]:
        """How likely each frame is a border, and how likely each class of `NAMES` in each frame."""
        ...


def load_song_former() -> SectionModel:
    import torch
    from safetensors import safe_open
    from torch import nn
    from torch.nn import functional

    librosa = import_librosa()

    def turned(x: Any, angles: Any) -> Any:
        """Rotary position: pairs of numbers, turned further the later the frame."""
        a, b = x.unbind(-1)
        cos, sin = angles.cos(), angles.sin()
        return torch.stack((a * cos - b * sin, b * cos + a * sin), dim=-1)

    def angles_for(frames: int, speeds: Any) -> Any:
        return torch.arange(frames, device=speeds.device).float()[:, None] * speeds

    def attend(q: Any, k: Any, v: Any) -> Any:
        """(frame, head, size) each. PyTorch's own way needs no table of every frame by frame."""
        q, k, v = (x.transpose(0, 1)[None] for x in (q, k, v))
        return functional.scaled_dot_product_attention(q, k, v)[0].transpose(0, 1).flatten(1)

    class Residual(nn.Module):
        def __init__(self, before: int, after: int) -> None:
            super().__init__()
            self.conv1 = nn.Conv2d(before, after, 3, padding=1, stride=2)
            self.bn1 = nn.BatchNorm2d(after)
            self.conv2 = nn.Conv2d(after, after, 3, padding=1)
            self.bn2 = nn.BatchNorm2d(after)
            self.conv3 = nn.Conv2d(before, after, 3, padding=1, stride=2)
            self.bn3 = nn.BatchNorm2d(after)

        def forward(self, x: Any) -> Any:
            main = self.bn2(self.conv2(functional.relu_(self.bn1(self.conv1(x)))))
            return functional.relu_(main.add_(self.bn3(self.conv3(x))))

    class Subsampling(nn.Module):
        PIECE = 2048
        """Frames of the spectrum at a time: all at once would need gigabytes."""
        MARGIN = 32
        """Frames around a piece that have a part in its result."""

        def __init__(self) -> None:
            super().__init__()
            self.conv = nn.Sequential(Residual(1, 512), Residual(512, 512))
            self.linear = nn.Linear(16_384, 1024)

        def forward(self, mel: Any) -> Any:
            """(band, frame) to (a fourth of the frames, 1024)."""
            count = mel.shape[1]
            done = []
            for start in range(0, count, self.PIECE):
                first = max(0, start - self.MARGIN)
                last = min(count, start + self.PIECE + self.MARGIN)
                x = self.conv(mel[None, None, :, first:last])[0]
                x = x.permute(2, 0, 1).flatten(1)
                skip = (start - first) // 4
                keep = None if last == count else skip + self.PIECE // 4
                done.append(self.linear(x[skip:keep]))
                if last == count:
                    break
            return torch.cat(done)

    class Dense(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.intermediate_dense = nn.Linear(1024, 4096)
            self.output_dense = nn.Linear(4096, 1024)

        def forward(self, x: Any) -> Any:
            return self.output_dense(functional.silu(self.intermediate_dense(x)))

    class Attention(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.linear_q = nn.Linear(1024, 1024)
            self.linear_k = nn.Linear(1024, 1024)
            self.linear_v = nn.Linear(1024, 1024)
            self.linear_out = nn.Linear(1024, 1024)

        def forward(self, x: Any, angles: Any) -> Any:
            # Turned before the layers, and not after them as usual. The first half of the numbers
            # of a head pairs up with the second half.
            heads = x.unflatten(-1, (16, 2, 32)).transpose(-1, -2)
            at = turned(heads, angles[:, None]).transpose(-1, -2).flatten(-3)
            q, k, v = (
                layer(y).unflatten(-1, (16, 64))
                for layer, y in ((self.linear_q, at), (self.linear_k, at), (self.linear_v, x))
            )
            return self.linear_out(attend(q, k, v))

    class Convolution(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.layer_norm = nn.LayerNorm(1024)
            self.pointwise_conv1 = nn.Conv1d(1024, 2048, 1, bias=False)
            self.depthwise_conv = nn.Conv1d(1024, 1024, 31, padding=15, groups=1024, bias=False)
            self.batch_norm = nn.BatchNorm1d(1024)
            self.pointwise_conv2 = nn.Conv1d(1024, 1024, 1, bias=False)

        def forward(self, x: Any) -> Any:
            x = functional.glu(self.pointwise_conv1(self.layer_norm(x).T[None]), dim=1)
            x = functional.silu(self.batch_norm(self.depthwise_conv(x)))
            return self.pointwise_conv2(x)[0].T

    class Layer(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.ffn1_layer_norm = nn.LayerNorm(1024)
            self.ffn1 = Dense()
            self.self_attn_layer_norm = nn.LayerNorm(1024)
            self.self_attn = Attention()
            self.conv_module = Convolution()
            self.ffn2_layer_norm = nn.LayerNorm(1024)
            self.ffn2 = Dense()
            self.final_layer_norm = nn.LayerNorm(1024)

        def forward(self, x: Any, angles: Any) -> Any:
            x = x + self.ffn1(self.ffn1_layer_norm(x)) * 0.5
            x = x + self.self_attn(self.self_attn_layer_norm(x), angles)
            x = x + self.conv_module(x)
            x = x + self.ffn2(self.ffn2_layer_norm(x)) * 0.5
            return self.final_layer_norm(x)

    class Speeds(nn.Module):
        """How fast each pair of numbers turns. MusicFM learned with rounded ones."""

        def __init__(self, count: int) -> None:
            super().__init__()
            self.register_buffer("inv_freq", torch.empty(count))

    class Conformer(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.embed_positions = Speeds(32)
            self.layers = nn.ModuleList(Layer() for _ in range(10))

    class Listener(nn.Module):
        """MusicFM or MuQ. They differ only in their weights."""

        def __init__(self) -> None:
            super().__init__()
            self.conv = Subsampling()
            self.conformer = Conformer()

        def forward(self, mel: Any) -> Any:
            x = self.conv(mel)
            angles = angles_for(len(x), self.conformer.embed_positions.inv_freq)
            for layer in self.conformer.layers:
                x = layer(x, angles)
            return x

    class Norm(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.gamma = nn.Parameter(torch.empty(512))
            """How far from 1."""

        def forward(self, x: Any) -> Any:
            return functional.layer_norm(x, (512,)) * (self.gamma + 1)

    class HeadAttention(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.to_q = nn.Linear(512, 512, bias=False)
            self.to_k = nn.Linear(512, 512, bias=False)
            self.to_v = nn.Linear(512, 512, bias=False)
            self.to_out = nn.Linear(512, 512, bias=False)

        def forward(self, x: Any, angles: Any) -> Any:
            q, k, v = (y(x).unflatten(-1, (8, 64)) for y in (self.to_q, self.to_k, self.to_v))
            # Only the first half of each head is turned, and neighbours pair up.
            q, k = (
                torch.cat(
                    (
                        turned(y[..., :32].unflatten(-1, (16, 2)), angles[:, None]).flatten(-2),
                        y[..., 32:],
                    ),
                    dim=-1,
                )
                for y in (q, k)
            )
            return self.to_out(attend(q, k, v))

    class HeadDense(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.ff = nn.Sequential(
                nn.Sequential(nn.Linear(512, 2048), nn.GELU()),
                nn.Identity(),
                nn.Linear(2048, 512),
            )

        def forward(self, x: Any, _: Any) -> Any:
            return self.ff(x)

    class Transformer(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.layers = nn.ModuleList(
                nn.ModuleList([nn.ModuleList([Norm()]), HeadDense() if i % 2 else HeadAttention()])
                for i in range(8)
            )
            self.final_norm = Norm()
            self.rotary_pos_emb = Speeds(16)

        def forward(self, x: Any) -> Any:
            angles = angles_for(len(x), self.rotary_pos_emb.inv_freq)
            layers: Any = self.layers
            for norms, layer in layers:
                x = x + layer(norms[0](x), angles)
            return self.final_norm(x)

    class Encoder(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.input_proj = nn.Sequential(
                nn.Linear(1024, 512),
                nn.LayerNorm(512),
                nn.GELU(),
                nn.Identity(),
                nn.Linear(512, 512),
            )
            self.transformer = Transformer()

        def forward(self, x: Any) -> Any:
            return self.transformer(self.input_proj(x))

    class Downsampling(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.depthwise_conv = nn.Conv1d(2048, 2048, 3, stride=3, groups=2048, bias=False)
            self.pointwise_conv = nn.Conv1d(2048, 1024, 1, bias=False)
            self.residual_conv = nn.Conv1d(2048, 1024, 1, bias=False)
            self.norm1 = nn.LayerNorm(1024)

        def forward(self, x: Any) -> Any:
            x = x.T[None]
            main = self.pointwise_conv(self.depthwise_conv(x))
            main = main + self.residual_conv(functional.avg_pool1d(x, 3, 3))
            return functional.gelu(self.norm1(main[0].T))

    class Head(nn.Module):
        def __init__(self, classes: int) -> None:
            super().__init__()
            self.net = nn.Sequential(nn.Linear(512, classes))

        def forward(self, x: Any) -> Any:
            return self.net(x)

    class Judge(nn.Module):
        """SongFormer itself, which makes parts out of what the two others heard."""

        def __init__(self) -> None:
            super().__init__()
            self.mixed_win_downsample = nn.Linear(4096, 2048)
            self.input_norm = nn.LayerNorm(2048)
            self.down_sample_conv = Downsampling()
            self.dataset_class_prefix = nn.Embedding(64, 1024)
            self.transformer = Encoder()
            self.boundary_head = Head(1)
            self.function_head = Head(128)

        def forward(self, heard: Any) -> tuple[Any, Any]:
            x = self.down_sample_conv(self.input_norm(self.mixed_win_downsample(heard)))
            x = self.transformer(x + self.dataset_class_prefix.weight[_TRAINED_FOR])
            classes = self.function_head(x)[:, list(NAMES)].softmax(dim=-1)
            return torch.sigmoid(self.boundary_head(x)[:, 0]), classes

    class SongFormer:
        """The real model behind `SectionModel`."""

        def __init__(self) -> None:
            self._path = fetch_checkpoint(WEIGHTS)
            self._device = "cpu"
            with safe_open(self._path, framework="pt") as file:
                prefix = "musicfm.preprocessor_melspec_2048.mel_stft"
                rounded = (
                    file.get_tensor(f"{prefix}.spectrogram.window"),
                    file.get_tensor(f"{prefix}.mel_scale.fb"),
                )
            bands = librosa.filters.mel(sr=MODEL_RATE, n_fft=2048, n_mels=128, htk=True, norm=None)
            exact = (torch.hann_window(2048), torch.from_numpy(bands.T))
            self._listeners = {"musicfm.": rounded, "muq.model.": exact}
            """Where each is in the file, and the window and bands that it learned with."""

        def move_to(self, device: str) -> None:
            """The networks go there when it is their turn, and are gone after it."""
            self._device = device

        def _read(self, build: Callable[[], nn.Module], prefix: str) -> nn.Module:
            """Straight from the file, and only what the network has a place for."""
            with torch.device("meta"):
                network = build()
            with safe_open(self._path, framework="pt", device=self._device) as file:
                state = {name: file.get_tensor(prefix + name) for name in network.state_dict()}
            network.load_state_dict(state, assign=True)
            return network.eval()

        def prepare(self, samples: Samples) -> Signal:
            mono = samples.mean(axis=0)
            return librosa.resample(mono, orig_sr=SAMPLE_RATE, target_sr=MODEL_RATE)

        def _spectrum(self, signal: Any, window: Any, bands: Any) -> Any:
            """(band, frame), with the mean and spread of the music that both were trained on."""
            window, bands = window.to(self._device), bands.to(self._device)
            found = torch.stft(signal, 2048, 240, window=window, return_complex=True)
            power = found.real**2 + found.imag**2
            loud = 10 * torch.log10(torch.clamp(power.T @ bands, min=1e-10))
            return ((loud.T - 6.768444971712967) / 18.417922652295623)[:, :-1]

        def hear(self, signal: Signal, report: Report) -> tuple[Frames, Frames]:
            sound = torch.from_numpy(signal).to(self._device)
            parts = _cut(sound, LONG_SECONDS)
            done, steps = 0, 2 * sum(1 + len(_cut(part, SHORT_SECONDS)) for part in parts)

            def listen(network: nn.Module, tables: tuple[Any, Any], piece: Any) -> Any:
                nonlocal done
                spectrum = self._spectrum(piece, *tables)
                with half_precision(self._device):
                    heard = network(spectrum).float()
                done += 1
                report(done / steps * 0.95)
                return heard

            by_listener = []
            with torch.inference_mode():
                for prefix, tables in self._listeners.items():
                    network = self._read(Listener, prefix)
                    heard = []
                    for part in parts:
                        short = [listen(network, tables, x) for x in _cut(part, SHORT_SECONDS)]
                        heard.append((torch.cat(short), listen(network, tables, part)))
                    by_listener.append(heard)
                    del network
                judge = self._read(Judge, "songformer.")
                found = []
                for musicfm, muq in zip(*by_listener, strict=True):
                    heard = (musicfm[0], muq[0], musicfm[1], muq[1])
                    frames = min(len(x) for x in heard)
                    found.append(judge(torch.cat([x[:frames] for x in heard], dim=-1)))
            borders, classes = (torch.cat(x).cpu().numpy() for x in zip(*found, strict=True))
            return borders, classes

    return SongFormer()


def _cut(sound: Any, seconds: int) -> list[Any]:
    """Pieces of that length. What is left at the end counts too, unless it is next to nothing."""
    size = seconds * MODEL_RATE
    pieces = [sound[i : i + size] for i in range(0, len(sound), size)]
    return [piece for piece in pieces if len(piece) > SHORTEST]


class SongFormerSections:
    name = "songformer"
    version = "2025-10"

    def __init__(
        self, device: str = "cpu", *, load: Callable[[], SectionModel] = load_song_former
    ) -> None:
        self.device_used = device
        self._device = device
        self._model = Lazy(load, "the model for verses and choruses")

    def find(self, audio: Audio, report: Report) -> list[RawSection]:
        report(0.0)
        samples = read_stereo(audio.path)
        if samples.shape[1] / SAMPLE_RATE * MODEL_RATE <= 2 * SHORTEST:
            return []
        progress = forward_only(report)
        (borders, classes), self.device_used = run_model(
            self._model,
            self._device,
            lambda model: model.hear(model.prepare(samples), progress),
            task="Finding verses and choruses",
        )
        sections = to_sections(borders, classes)
        report(1.0)
        return sections


def find_borders(likely: Frames) -> list[int]:
    """The frames where a new part starts: the clearest within 12 seconds before and after."""
    # Only the tops of the curve count, also for what is usual around one.
    beside = np.pad(likely, 1, constant_values=-np.inf)
    tops = np.where((likely >= beside[:-2]) & (likely >= beside[2:]), likely, 0)
    padded = np.pad(tops, _AROUND)
    highest = sliding_window_view(padded, 2 * _AROUND + 1).max(axis=-1)
    before = sliding_window_view(padded[: -(_AROUND + 1)], _AROUND).mean(axis=-1)
    after = sliding_window_view(padded[_AROUND + 1 :], _AROUND).mean(axis=-1)
    clear = (tops > 0) & (tops == highest) & (tops > (before + after) / 2)
    return [int(frame) for frame in np.flatnonzero(clear) if frame > 0]


def to_sections(borders: Frames, classes: Frames) -> list[RawSection]:
    """Every part gets the name that fits it best as a whole."""
    edges = [0, *find_borders(borders), len(borders)]
    names = list(NAMES.values())
    parts = [
        (start / FRAMES_PER_SECOND, names[int(classes[start:end].mean(axis=0).argmax())])
        for start, end in pairwise(edges)
    ]
    end = len(borders) / FRAMES_PER_SECOND
    if len(parts) > 1 and parts[1][0] < _TINY:
        parts[:2] = [(0.0, parts[1][1])]
    if len(parts) > 1 and end - parts[-1][0] < _TINY:
        parts.pop()
    # Silence goes with what came before it, or with what comes when the recording starts with it.
    heard = [(start, name) for start, name in parts if name is not None]
    if heard:
        heard[0] = (0.0, heard[0][1])
    if len(heard) > 1 and heard[0][1] == heard[1][1] and heard[1][0] <= _SHORT_END:
        del heard[1]
    if len(heard) > 1 and heard[-1][1] == heard[-2][1] and end - heard[-1][0] <= _SHORT_END:
        heard.pop()
    return [RawSection(start * 1000, name) for start, name in heard]
