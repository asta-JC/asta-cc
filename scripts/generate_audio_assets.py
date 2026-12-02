#!/usr/bin/env python3
"""Generate seamless PCM WAV sound assets for the Kraken-09 3D cyber-ocean portfolio."""

from __future__ import annotations

import os
import wave
import numpy as np


OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "audio")


def write_wav(filename: str, samples: np.ndarray, sample_rate: int, peak: float = 0.88) -> None:
  os.makedirs(OUT_DIR, exist_ok=True)
  path = os.path.join(OUT_DIR, filename)

  arr = np.asarray(samples, dtype=np.float64)
  if arr.ndim == 1:
    channels = 1
    data = arr
  else:
    # Expect shape (channels, N) -> interleave to (N, channels)
    channels = arr.shape[0]
    data = arr.T

  max_abs = float(np.max(np.abs(data)))
  if max_abs > 1e-8:
    data = data * (peak / max_abs)

  pcm = np.clip(np.round(data * 32767.0), -32768, 32767).astype(np.int16)
  with wave.open(path, "wb") as wf:
    wf.setnchannels(channels)
    wf.setsampwidth(2)
    wf.setframerate(sample_rate)
    wf.writeframes(pcm.tobytes())

  size_kb = os.path.getsize(path) / 1024.0
  print(f"  wrote {filename:28s} ({channels}ch, {sample_rate}Hz, {size_kb:6.1f} KB)")


def circular_band_noise(
  n: int,
  sr: int,
  f_low: float,
  f_high: float,
  slope: float = -1.0,
  rng: np.random.Generator | None = None,
) -> np.ndarray:
  """Synthesize sample-accurate seamlessly wrapping noise filtered cleanly in the frequency domain."""
  if rng is None:
    rng = np.random.default_rng()
  freqs = np.fft.rfftfreq(n, d=1.0 / sr)
  spec = np.zeros_like(freqs, dtype=np.complex128)

  # Smooth Tukey/raised-cosine spectral mask to eliminate ringing and harsh edges
  mask = np.zeros_like(freqs, dtype=np.float64)
  bw = max(8.0, (f_high - f_low) * 0.22)
  for i, f in enumerate(freqs):
    if f <= 0.0:
      continue
    lo_env = 1.0 if f >= f_low else np.exp(-((f_low - f) / max(4.0, f_low * 0.35)) ** 2)
    hi_env = 1.0 if f <= f_high else np.exp(-((f - f_high) / bw) ** 2)
    tilt = (f / max(f_low, 20.0)) ** (slope * 0.5)
    mask[i] = lo_env * hi_env * tilt

  phases = rng.uniform(0.0, 2.0 * np.pi, size=len(freqs))
  phases[0] = 0.0
  if n % 2 == 0:
    phases[-1] = 0.0
  spec = mask * np.exp(1j * phases)
  out = np.fft.irfft(spec, n=n)
  std = float(np.std(out))
  return out / max(std, 1e-8)


def circular_gaussian_formant(
  n: int,
  sr: int,
  center_hz: float,
  q: float,
  rng: np.random.Generator,
) -> np.ndarray:
  """Generate narrowband resonant airflow turbulence around center_hz with exact loop continuity."""
  freqs = np.fft.rfftfreq(n, d=1.0 / sr)
  sigma = max(2.5, center_hz / max(q, 1.0))
  mag = np.exp(-0.5 * ((freqs - center_hz) / sigma) ** 2)
  mag[0] = 0.0
  phases = rng.uniform(0.0, 2.0 * np.pi, size=len(freqs))
  phases[0] = 0.0
  if n % 2 == 0:
    phases[-1] = 0.0
  out = np.fft.irfft(mag * np.exp(1j * phases), n=n)
  return out / max(float(np.std(out)), 1e-8)


def periodic_cycle_freq(target_hz: float, duration_sec: float) -> float:
  """Snap frequency to the nearest exact integer cycle inside duration_sec for seamless looping."""
  cycles = max(1, int(round(target_hz * duration_sec)))
  return cycles / duration_sec


def bandpass_fft(signal: np.ndarray, sr: int, f_low: float, f_high: float) -> np.ndarray:
  n = len(signal)
  freqs = np.fft.rfftfreq(n, d=1.0 / sr)
  spec = np.fft.rfft(signal)
  lo = 1.0 / (1.0 + (np.maximum(freqs, 1.0) / max(f_low, 1.0)) ** -4)
  hi = 1.0 / (1.0 + (freqs / max(f_high, 2.0)) ** 4)
  lo[0] = 0.0
  return np.fft.irfft(spec * lo * hi, n=n)


def one_pole_lpf(signal: np.ndarray, sr: int, cutoff_hz: float) -> np.ndarray:
  alpha = 1.0 - np.exp(-2.0 * np.pi * cutoff_hz / sr)
  out = np.empty_like(signal)
  y = 0.0
  for i in range(len(signal)):
    y += alpha * (signal[i] - y)
    out[i] = y
  return out


def schroeder_tail(mono: np.ndarray, sr: int, mix: float = 0.25, decay_sec: float = 0.65) -> np.ndarray:
  """Create lush stereo sci-fi metallic/glass chamber tail on one-shot SFX."""
  # Pad slightly so tail rings cleanly
  pad = int(sr * min(1.2, decay_sec * 1.6))
  src = np.concatenate([mono, np.zeros(pad, dtype=np.float64)])
  n = len(src)

  comb_delays_l = [int(sr * d) for d in (0.0297, 0.0371, 0.0411, 0.0437)]
  comb_delays_r = [int(sr * d) for d in (0.0313, 0.0389, 0.0423, 0.0451)]

  def render_side(delays: list[int]) -> np.ndarray:
    acc = np.zeros(n, dtype=np.float64)
    for d in delays:
      fb = 10.0 ** (-3.0 * (d / sr) / max(decay_sec, 0.1))
      buf = np.zeros(n, dtype=np.float64)
      y = 0.0
      for i in range(n):
        prev = buf[i - d] if i >= d else 0.0
        # Slight HF damping in feedback loop for warm atmospheric reflections
        y = y * 0.42 + prev * 0.58
        buf[i] = src[i] + y * fb
      acc += buf
    return acc / len(delays)

  wet_l = render_side(comb_delays_l)
  wet_r = render_side(comb_delays_r)
  out_l = src * (1.0 - mix) + wet_l * mix
  out_r = src * (1.0 - mix) + wet_r * mix
  return np.vstack([out_l, out_r])


def generate_all() -> None:
  print(f"Generating seamless audio assets in {OUT_DIR} ...")
  rng = np.random.default_rng(20261201)

  # ------------------------------------------------------------------
  # 1. engine-sub-rumble.wav (6.0s, mono 24 kHz): deep reactor core rumble
  # ------------------------------------------------------------------
  sr, dur = 24000, 6.0
  n = int(sr * dur)
  t = np.arange(n) / sr

  f1 = periodic_cycle_freq(36.0, dur)
  f2 = periodic_cycle_freq(54.0, dur)
  f3 = periodic_cycle_freq(72.0, dur)
  drift = 0.18 * np.sin(2 * np.pi * periodic_cycle_freq(0.33, dur) * t)
  drift2 = 0.14 * np.cos(2 * np.pi * periodic_cycle_freq(0.5, dur) * t + 1.1)

  core = (
    0.58 * np.sin(2 * np.pi * f1 * t + drift)
    + 0.34 * np.sin(2 * np.pi * f2 * t + drift2)
    + 0.20 * np.sin(2 * np.pi * f3 * t - 0.6 * drift)
  )
  # Warm asymmetric tube compression then clean lowpass to keep zero sawtooth buzz
  warm_core = np.tanh(core * 1.45 + 0.08) - np.tanh(0.08)
  warm_core = bandpass_fft(warm_core, sr, 24.0, 155.0)

  sub_turb = circular_band_noise(n, sr, 28.0, 130.0, slope=-1.4, rng=rng)
  flutter_env = 1.0 + 0.28 * np.sin(2 * np.pi * periodic_cycle_freq(5.5, dur) * t) * circular_gaussian_formant(n, sr, 4.0, 1.5, rng)
  hull_mode = circular_gaussian_formant(n, sr, 96.0, 3.8, rng)

  engine_sub = warm_core * 0.56 + sub_turb * flutter_env * 0.38 + hull_mode * 0.20
  write_wav("engine-sub-rumble.wav", engine_sub, sr, peak=0.86)

  # ------------------------------------------------------------------
  # 2. engine-turbine-loop.wav (4.7s, mono 32 kHz): smooth futuristic ducted ion turbine
  # ------------------------------------------------------------------
  sr, dur = 32000, 4.7
  n = int(sr * dur)
  t = np.arange(n) / sr

  air_bed = circular_band_noise(n, sr, 120.0, 1850.0, slope=-1.1, rng=rng) * 0.25
  # Swirled blade-passing narrowband formants (airflow harmonics, NOT static oscillators)
  blade_bands = (
    0.34 * circular_gaussian_formant(n, sr, 168.0, 14.0, rng)
    + 0.28 * circular_gaussian_formant(n, sr, 252.0, 18.0, rng)
    + 0.24 * circular_gaussian_formant(n, sr, 336.0, 20.0, rng)
    + 0.18 * circular_gaussian_formant(n, sr, 504.0, 24.0, rng)
    + 0.14 * circular_gaussian_formant(n, sr, 672.0, 26.0, rng)
    + 0.10 * circular_gaussian_formant(n, sr, 1008.0, 30.0, rng)
  )
  # Subtle pure tonal anchor embedded inside airflow so pitch glide reads clearly
  mod = 0.08 * np.sin(2 * np.pi * periodic_cycle_freq(0.64, dur) * t)
  tone = (
    0.10 * np.sin(2 * np.pi * periodic_cycle_freq(168.0, dur) * t + mod)
    + 0.06 * np.sin(2 * np.pi * periodic_cycle_freq(336.0, dur) * t - mod)
  )
  breathe = 1.0 + 0.12 * np.sin(2 * np.pi * periodic_cycle_freq(0.85, dur) * t)
  turbine = (air_bed + blade_bands * 0.78 + tone) * breathe
  write_wav("engine-turbine-loop.wav", turbine, sr, peak=0.85)

  # ------------------------------------------------------------------
  # 3. engine-plasma-loop.wav (5.6s, mono 32 kHz): electromagnetic containment & plasma glow
  # ------------------------------------------------------------------
  sr, dur = 32000, 5.6
  n = int(sr * dur)
  t = np.arange(n) / sr

  mag_hum = (
    0.30 * circular_gaussian_formant(n, sr, 118.0, 9.0, rng)
    + 0.26 * circular_gaussian_formant(n, sr, 236.0, 12.0, rng)
    + 0.20 * circular_gaussian_formant(n, sr, 395.0, 15.0, rng)
  )
  plasma_shimmer = (
    0.22 * circular_gaussian_formant(n, sr, 1450.0, 8.0, rng)
    + 0.18 * circular_gaussian_formant(n, sr, 2380.0, 10.0, rng)
    + 0.13 * circular_gaussian_formant(n, sr, 3720.0, 12.0, rng)
  )
  # Organic low-frequency ion turbulence modulation
  ion_mod = 0.82 + 0.22 * circular_band_noise(n, sr, 1.5, 9.0, slope=0.0, rng=rng)
  plasma_bed = circular_band_noise(n, sr, 220.0, 3200.0, slope=-1.2, rng=rng) * 0.22
  # Micro phase chorus around 118 Hz
  chorus = 0.14 * np.sin(2 * np.pi * periodic_cycle_freq(118.0, dur) * t + 0.35 * np.sin(2 * np.pi * periodic_cycle_freq(0.36, dur) * t))
  plasma = (mag_hum + plasma_shimmer * ion_mod + plasma_bed + chorus)
  write_wav("engine-plasma-loop.wav", plasma, sr, peak=0.84)

  # ------------------------------------------------------------------
  # 4. wind-aero-loop.wav (8.8s, stereo 24 kHz): nocturnal breeze + smooth rushing airflow
  # ------------------------------------------------------------------
  sr, dur = 24000, 8.8
  n = int(sr * dur)
  t = np.arange(n) / sr

  wind_l = (
    0.52 * circular_band_noise(n, sr, 95.0, 720.0, slope=-1.3, rng=rng)
    + 0.28 * circular_gaussian_formant(n, sr, 340.0, 2.2, rng)
    + 0.22 * circular_band_noise(n, sr, 500.0, 2400.0, slope=-1.0, rng=rng)
  )
  wind_r = (
    0.52 * circular_band_noise(n, sr, 95.0, 720.0, slope=-1.3, rng=rng)
    + 0.28 * circular_gaussian_formant(n, sr, 370.0, 2.2, rng)
    + 0.22 * circular_band_noise(n, sr, 500.0, 2400.0, slope=-1.0, rng=rng)
  )
  # Natural asynchronous gust swells (strictly periodic over 8.8s)
  gust_l = 0.72 + 0.28 * np.sin(2 * np.pi * periodic_cycle_freq(0.227, dur) * t + 0.3)
  gust_r = 0.72 + 0.28 * np.sin(2 * np.pi * periodic_cycle_freq(0.227, dur) * t + 1.8)
  write_wav("wind-aero-loop.wav", np.vstack([wind_l * gust_l, wind_r * gust_r]), sr, peak=0.84)

  # ------------------------------------------------------------------
  # 5. ocean-swell-a.wav (11.1s) & ocean-swell-b.wav (13.9s): prime-length organic moonlit ocean waves
  # ------------------------------------------------------------------
  for idx, (fname, dur_w, seed_offset) in enumerate([
    ("ocean-swell-a.wav", 11.1, 10),
    ("ocean-swell-b.wav", 13.9, 20),
  ]):
    sr_w = 24000
    nw = int(sr_w * dur_w)
    tw = np.arange(nw) / sr_w
    local_rng = np.random.default_rng(7700 + seed_offset)

    # Deep dark sea floor rumble
    deep = circular_band_noise(nw, sr_w, 28.0, 145.0, slope=-1.4, rng=local_rng) * 0.48
    mid_swash = circular_band_noise(nw, sr_w, 130.0, 780.0, slope=-1.2, rng=local_rng)
    foam_crest = circular_band_noise(nw, sr_w, 650.0, 2800.0, slope=-1.35, rng=local_rng)

    # Sum 4 Gaussian-like periodic wave crests at irregular wrap-around phases
    env_mid = np.full(nw, 0.26, dtype=np.float64)
    env_foam = np.full(nw, 0.08, dtype=np.float64)
    centers = [0.14, 0.43, 0.71, 0.91] if idx == 0 else [0.11, 0.36, 0.62, 0.87]
    widths = [0.095, 0.115, 0.085, 0.105]
    amps = [0.78, 0.62, 0.88, 0.56]
    for c, w, a in zip(centers, widths, amps):
      # Wrap distance around [0, 1) cleanly!
      u = tw / dur_w
      d_wrap = np.abs(((u - c + 0.5) % 1.0) - 0.5)
      env_mid += a * 0.62 * np.exp(-0.5 * (d_wrap / w) ** 2)
      # Foam peaks slightly after the swell peak
      d_foam = np.abs(((u - (c + 0.035) + 0.5) % 1.0) - 0.5)
      env_foam += a * 0.32 * np.exp(-0.5 * (d_foam / (w * 0.75)) ** 2)

    ocean = deep + mid_swash * env_mid + foam_crest * env_foam
    write_wav(fname, ocean, sr_w, peak=0.84)

  # ------------------------------------------------------------------
  # 6. water-turbulence-loop.wav (5.9s, mono 32 kHz): thruster downwash & frothy wake spray
  # ------------------------------------------------------------------
  sr, dur = 32000, 5.9
  n = int(sr * dur)
  spray = circular_band_noise(n, sr, 260.0, 4200.0, slope=-1.15, rng=rng) * 0.58
  boil = circular_band_noise(n, sr, 75.0, 340.0, slope=-0.9, rng=rng) * 0.48

  # Embed ~420 soft hydro-cavitation micro-bubbles wrapped circularly!
  bubbles = np.zeros(n, dtype=np.float64)
  tb = np.arange(int(sr * 0.055)) / sr
  for _ in range(420):
    start = int(rng.integers(0, n))
    f0 = float(rng.uniform(280.0, 1150.0))
    f1 = f0 * float(rng.uniform(1.25, 1.85))
    decay = float(rng.uniform(45.0, 130.0))
    amp = float(rng.uniform(0.05, 0.16))
    phase = 2.0 * np.pi * (f0 * tb + 0.5 * (f1 - f0) / tb[-1] * tb * tb)
    grain = amp * np.exp(-decay * tb) * np.sin(phase) * np.minimum(1.0, tb / 0.003)
    idxs = (start + np.arange(len(tb))) % n
    bubbles[idxs] += grain

  turbulence = spray + boil + bubbles * 0.45
  write_wav("water-turbulence-loop.wav", turbulence, sr, peak=0.85)

  # ------------------------------------------------------------------
  # 7. boost-ignite.wav (2.3s, stereo 44.1 kHz): cinematic sub impact + plasma roar
  # ------------------------------------------------------------------
  sr, dur = 44100, 2.3
  n = int(sr * dur)
  t = np.arange(n) / sr

  # Sub drop (impact chest punch 112Hz -> 33Hz)
  f_sub = 33.0 + 82.0 * np.exp(-t * 14.0)
  sub_phase = 2.0 * np.pi * np.cumsum(f_sub) / sr
  sub_env = np.minimum(1.0, t / 0.008) * np.exp(-t * 3.1)
  sub_punch = np.sin(sub_phase) * sub_env * 0.95

  # Expanding plasma shockwave sweep
  raw_sw = np.random.default_rng(9101).standard_normal(n)
  low_roar = bandpass_fft(raw_sw, sr, 70.0, 620.0) * np.minimum(1.0, t / 0.025) * np.exp(-t * 1.45)
  mid_flare = bandpass_fft(raw_sw, sr, 420.0, 2800.0) * np.minimum(1.0, t / 0.035) * np.exp(-np.maximum(0.0, t - 0.03) * 2.9)
  turbine_surge = np.sin(2.0 * np.pi * np.cumsum(160.0 + 380.0 * (1.0 - np.exp(-t * 5.0))) / sr) * np.exp(-t * 2.2) * 0.24

  mono_boost = sub_punch + low_roar * 0.65 + mid_flare * 0.55 + turbine_surge
  mono_boost = np.tanh(mono_boost * 1.15)
  stereo_boost = schroeder_tail(mono_boost, sr, mix=0.22, decay_sec=0.55)[:, :n]
  # Smooth tail fade
  fade_len = int(sr * 0.25)
  stereo_boost[:, -fade_len:] *= np.linspace(1.0, 0.0, fade_len)
  write_wav("boost-ignite.wav", stereo_boost, sr, peak=0.90)

  # ------------------------------------------------------------------
  # 8. cruise-ignite.wav (1.2s, mono 44.1 kHz): controlled forward thruster engagement
  # ------------------------------------------------------------------
  sr, dur = 44100, 1.2
  n = int(sr * dur)
  t = np.arange(n) / sr
  f_thump = 38.0 + 48.0 * np.exp(-t * 11.0)
  thump = np.sin(2.0 * np.pi * np.cumsum(f_thump) / sr) * np.minimum(1.0, t / 0.015) * np.exp(-t * 4.2) * 0.65
  air = bandpass_fft(rng.standard_normal(n), sr, 140.0, 1150.0) * np.minimum(1.0, t / 0.06) * np.exp(-t * 2.6) * 0.55
  cruise = np.tanh((thump + air) * 1.1)
  cruise[-int(sr * 0.15):] *= np.linspace(1.0, 0.0, int(sr * 0.15))
  write_wav("cruise-ignite.wav", cruise, sr, peak=0.84)

  # ------------------------------------------------------------------
  # 9. decel-release.wav (1.35s, mono 32 kHz): turbine spool-down & pressure bleed
  # ------------------------------------------------------------------
  sr, dur = 32000, 1.35
  n = int(sr * dur)
  t = np.arange(n) / sr
  bleed_raw = rng.standard_normal(n)
  bleed_hi = bandpass_fft(bleed_raw, sr, 580.0, 2200.0) * np.exp(-t * 4.5) * np.minimum(1.0, t / 0.02)
  bleed_lo = bandpass_fft(bleed_raw, sr, 110.0, 480.0) * np.exp(-t * 2.0) * np.minimum(1.0, t / 0.05)
  spool_down = np.sin(2.0 * np.pi * np.cumsum(310.0 * np.exp(-t * 1.1) + 75.0) / sr) * np.minimum(1.0, t / 0.04) * np.exp(-t * 2.3) * 0.25
  decel = bleed_hi * 0.45 + bleed_lo * 0.62 + spool_down
  decel[-int(sr * 0.18):] *= np.linspace(1.0, 0.0, int(sr * 0.18))
  write_wav("decel-release.wav", decel, sr, peak=0.82)

  # ------------------------------------------------------------------
  # 10. vtol-servo.wav (0.58s, mono 44.1 kHz): vectored thruster pivot & magnetic latch
  # ------------------------------------------------------------------
  sr, dur = 44100, 0.58
  n = int(sr * dur)
  t = np.arange(n) / sr
  servo = (
    np.sin(2.0 * np.pi * np.cumsum(145.0 + 95.0 * np.sin(np.pi * np.minimum(t / 0.32, 1.0))) / sr)
    * np.minimum(1.0, t / 0.02)
    * np.exp(-np.maximum(0.0, t - 0.18) * 9.0)
    * 0.35
  )
  mech = bandpass_fft(rng.standard_normal(n), sr, 240.0, 950.0) * np.minimum(1.0, t / 0.025) * np.exp(-t * 6.5) * 0.45
  # Subtle magnetic lock clunk at 0.28s
  latch_t = np.maximum(0.0, t - 0.28)
  latch = np.where(t >= 0.28, np.sin(2.0 * np.pi * (92.0 * np.exp(-latch_t * 18.0) + 55.0) * latch_t) * np.exp(-latch_t * 24.0) * 0.45, 0.0)
  vtol = servo + mech + latch
  vtol[-int(sr * 0.06):] *= np.linspace(1.0, 0.0, int(sr * 0.06))
  write_wav("vtol-servo.wav", vtol, sr, peak=0.82)

  # ------------------------------------------------------------------
  # 11. boot-ready.wav (1.85s, stereo 44.1 kHz): cinematic cockpit power-up
  # ------------------------------------------------------------------
  sr, dur = 44100, 1.85
  n = int(sr * dur)
  t = np.arange(n) / sr
  # Sub anchor + warm glass suspended fifths
  chord_freqs = [(73.42, 0.0, 0.50, 1.6), (146.83, 0.04, 0.32, 2.0), (220.0, 0.10, 0.26, 2.2), (329.63, 0.17, 0.20, 2.5), (440.0, 0.24, 0.12, 3.0)]
  boot = np.zeros(n, dtype=np.float64)
  for f, t0, amp, dec in chord_freqs:
    lt = np.maximum(0.0, t - t0)
    gate = (t >= t0).astype(np.float64)
    env = np.minimum(1.0, lt / 0.045) * np.exp(-lt * dec) * gate
    # Gentle odd-harmonic warmth rather than dry pure sine
    boot += (np.sin(2 * np.pi * f * lt) + 0.16 * np.sin(4 * np.pi * f * lt)) * env * amp
  boot_stereo = schroeder_tail(boot, sr, mix=0.36, decay_sec=0.85)[:, :n]
  fade = int(sr * 0.22)
  boot_stereo[:, -fade:] *= np.linspace(1.0, 0.0, fade)
  write_wav("boot-ready.wav", boot_stereo, sr, peak=0.85)

  # ------------------------------------------------------------------
  # 12. hud-marker.wav (0.95s, mono 44.1 kHz): clean holographic navigation lock
  # ------------------------------------------------------------------
  sr, dur = 44100, 0.95
  n = int(sr * dur)
  t = np.arange(n) / sr
  ping1 = (np.sin(2 * np.pi * 660.0 * t) + 0.22 * np.sin(2 * np.pi * 1320.0 * t)) * np.minimum(1.0, t / 0.008) * np.exp(-t * 8.5) * 0.42
  t2 = np.maximum(0.0, t - 0.085)
  ping2 = np.where(t >= 0.085, (np.sin(2 * np.pi * 990.0 * t2) + 0.18 * np.sin(2 * np.pi * 1980.0 * t2)) * np.minimum(1.0, t2 / 0.008) * np.exp(-t2 * 5.2) * 0.48, 0.0)
  sub_ping = np.sin(2 * np.pi * 165.0 * t) * np.minimum(1.0, t / 0.006) * np.exp(-t * 10.0) * 0.25
  marker = schroeder_tail(ping1 + ping2 + sub_ping, sr, mix=0.28, decay_sec=0.45)[0, :n]
  marker[-int(sr * 0.10):] *= np.linspace(1.0, 0.0, int(sr * 0.10))
  write_wav("hud-marker.wav", marker, sr, peak=0.80)

  # ------------------------------------------------------------------
  # 13. holo-open.wav (0.55s) & holo-close.wav (0.42s)
  # ------------------------------------------------------------------
  sr, dur = 44100, 0.55
  n = int(sr * dur)
  t = np.arange(n) / sr
  air_open = bandpass_fft(rng.standard_normal(n), sr, 600.0, 2600.0) * np.minimum(1.0, t / 0.015) * np.exp(-t * 11.0) * 0.22
  glass_up = (
    np.sin(2 * np.pi * np.cumsum(380.0 + 380.0 * (1.0 - np.exp(-t * 14.0))) / sr) * np.minimum(1.0, t / 0.008) * np.exp(-t * 7.5) * 0.42
    + np.sin(2 * np.pi * 1140.0 * np.maximum(0.0, t - 0.05)) * np.where(t >= 0.05, np.exp(-np.maximum(0.0, t - 0.05) * 9.0), 0.0) * 0.24
  )
  h_open = schroeder_tail(air_open + glass_up, sr, mix=0.24, decay_sec=0.35)[0, :n]
  h_open[-int(sr * 0.06):] *= np.linspace(1.0, 0.0, int(sr * 0.06))
  write_wav("holo-open.wav", h_open, sr, peak=0.80)

  sr, dur = 44100, 0.42
  n = int(sr * dur)
  t = np.arange(n) / sr
  air_close = bandpass_fft(rng.standard_normal(n), sr, 350.0, 1400.0) * np.minimum(1.0, t / 0.012) * np.exp(-t * 13.0) * 0.20
  glass_dn = (
    np.sin(2 * np.pi * np.cumsum(540.0 * np.exp(-t * 8.0) + 170.0) / sr) * np.minimum(1.0, t / 0.006) * np.exp(-t * 9.5) * 0.44
    + np.sin(2 * np.pi * 110.0 * t) * np.exp(-t * 16.0) * 0.20
  )
  h_close = schroeder_tail(air_close + glass_dn, sr, mix=0.20, decay_sec=0.28)[0, :n]
  h_close[-int(sr * 0.05):] *= np.linspace(1.0, 0.0, int(sr * 0.05))
  write_wav("holo-close.wav", h_close, sr, peak=0.78)

  # ------------------------------------------------------------------
  # 14. ui-click.wav (0.11s) & ui-hover.wav (0.055s): tactile glass micro-ticks
  # ------------------------------------------------------------------
  sr, dur = 44100, 0.11
  n = int(sr * dur)
  t = np.arange(n) / sr
  in_fade = np.minimum(1.0, t / 0.002)
  click_noise = bandpass_fft(rng.standard_normal(n), sr, 950.0, 3200.0) * in_fade * np.exp(-t * 95.0) * 0.35
  click_tap = (np.sin(2 * np.pi * 880.0 * t) + 0.35 * np.sin(2 * np.pi * 1760.0 * t)) * in_fade * np.exp(-t * 48.0) * 0.55
  ui_click = click_noise + click_tap
  ui_click[-int(sr * 0.015):] *= np.linspace(1.0, 0.0, int(sr * 0.015))
  write_wav("ui-click.wav", ui_click, sr, peak=0.78)

  sr, dur = 44100, 0.055
  n = int(sr * dur)
  t = np.arange(n) / sr
  hover_fade = np.minimum(1.0, t / 0.002)
  hover_tick = (
    bandpass_fft(rng.standard_normal(n), sr, 1200.0, 3400.0) * hover_fade * np.exp(-t * 140.0) * 0.42
    + np.sin(2 * np.pi * 1240.0 * t) * hover_fade * np.exp(-t * 88.0) * 0.38
  )
  hover_tick[-int(sr * 0.01):] *= np.linspace(1.0, 0.0, int(sr * 0.01))
  write_wav("ui-hover.wav", hover_tick, sr, peak=0.72)

  print("All audio assets generated successfully.")


if __name__ == "__main__":
  generate_all()
