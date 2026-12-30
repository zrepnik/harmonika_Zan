"""Oceni tonaliteto in tempo posnetka (samo numpy + ffmpeg)."""
import subprocess

import numpy as np

SR = 22050
MAX_SECONDS = 240

# Slovenska imena: B = Bb, H = B
MAJOR = ["C", "Des", "D", "Es", "E", "F", "Ges", "G", "As", "A", "B", "H"]
MINOR = ["c", "cis", "d", "es", "e", "f", "fis", "g", "gis", "a", "b", "h"]

# Temperleyjeva profila: teža posamezne stopnje v duru oz. molu. Od znanih profilov
# ta najbolje loči toniko od dominante, ki je v polkah in valčkih zelo pogosta.
PROFILE_MAJOR = np.array([5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4])
PROFILE_MINOR = np.array([5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4])


def decode(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-t", str(MAX_SECONDS),
         "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True, capture_output=True, timeout=120,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def spectrogram(y, size, hop):
    frames = np.lib.stride_tricks.sliding_window_view(y, size)[::hop]
    window = np.hanning(size).astype(np.float32)
    # Po kosih, da poraba pomnilnika ostane majhna
    return np.concatenate([
        np.abs(np.fft.rfft(frames[i:i + 256] * window, axis=1)).astype(np.float32)
        for i in range(0, len(frames), 256)
    ])


def detect_key(y):
    size = 8192
    spec = spectrogram(y, size, 4096)
    freqs = np.fft.rfftfreq(size, 1 / SR)
    band = (freqs > 100) & (freqs < 2000)
    spec, freqs = spec[:, band], freqs[band]

    # Samo spektralni vrhovi: to so dejanski toni, ne šum med njimi
    peaks = np.zeros_like(spec)
    mid = spec[:, 1:-1]
    peaks[:, 1:-1] = np.where((mid > spec[:, :-2]) & (mid > spec[:, 2:]), mid, 0)
    # Vsak trenutek šteje enako, ne glede na glasnost
    weights = np.sqrt(peaks / (peaks.max(axis=1, keepdims=True) + 1e-9)).sum(axis=0)

    midi = 69 + 12 * np.log2(freqs / 440)
    # Posnetek ni nujno uglašen na 440 Hz (npr. harmonika na 442), zato odmik izračunamo
    offset = np.angle(np.sum(weights * np.exp(2j * np.pi * midi))) / (2 * np.pi)
    # Vrh je lahko tudi alikvotni ton nižjega tona. Brez tega bi 3. alikvot (kvinta)
    # pogosto prevesil oceno na dominanto, npr. F-dur namesto B-dur.
    chroma = np.zeros(12)
    for harmonic in range(1, 6):
        pitch = np.round(midi - offset - 12 * np.log2(harmonic)).astype(int) % 12
        chroma += np.bincount(pitch, weights=weights * 0.7 ** (harmonic - 1), minlength=12)

    scores = [
        (np.corrcoef(chroma, np.roll(profile, tonic))[0, 1], names[tonic] + suffix)
        for profile, names, suffix in ((PROFILE_MAJOR, MAJOR, "-dur"), (PROFILE_MINOR, MINOR, "-mol"))
        for tonic in range(12)
    ]
    return max(scores)[1]


def detect_tempo(y):
    hop = 256
    spec = np.log1p(100 * spectrogram(y, 1024, hop))
    onset = np.maximum(0, np.diff(spec, axis=0)).sum(axis=1)
    onset = onset - onset.mean()

    n = len(onset)
    f = np.fft.rfft(onset, 2 * n)
    corr = np.fft.irfft(f * np.conj(f))[:n] / np.arange(n, 0, -1)

    bpms = np.arange(60, 220.5, 0.5)
    lag = 60 * SR / hop / bpms
    grid = np.arange(n)
    # Dobo potrdijo tudi njeni večkratniki; rahlo dajemo prednost tempu okoli 135
    score = sum(np.interp(lag * k, grid, corr) for k in (1, 2, 3, 4))
    prior = np.exp(-0.5 * (np.log2(bpms / 135) / 0.8) ** 2)
    return int(round(float(bpms[np.argmax(np.maximum(score, 0) * prior)])))


def analyze(path):
    y = decode(path)
    if len(y) < 10 * SR or np.abs(y).max() < 1e-4:
        raise ValueError("Posnetek je prekratek ali prazen.")
    return {"key": detect_key(y), "tempo": detect_tempo(y)}
