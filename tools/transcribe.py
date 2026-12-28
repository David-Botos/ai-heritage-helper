#!/usr/bin/env python3
"""Writes down a family recording, with who is speaking. Everything runs on this machine, so no voice is sent anywhere.

Set it up once, outside the repository:
  python3 -m venv ~/stt && ~/stt/bin/pip install openai-whisper silero-vad onnxruntime resemblyzer scikit-learn "setuptools<80"
Then:
  ~/stt/bin/python tools/transcribe.py talk.m4a --speakers 2 --out talk.txt [--language id] [--names "Ana, Ben, Harbour"]

Needs ffmpeg. Whisper (OpenAI, MIT) writes the words, Silero (MIT) finds the speech, and Resemblyzer (Apache-2.0) tells voices apart.
Voices come out as A, B, C: work out who each is from what they say, and check names and unclear words by listening.
Words marked (?) are ones Whisper was unsure of. Where people talk over each other it hears the louder one.
"""
import argparse, json, os, re, subprocess, sys, time
import numpy as np

RATE = 16000


def sound(path, clean):
    # Rumble out and quiet voices up. The noise filter is only for telling voices apart: Whisper hears more in the untouched sound.
    chain = "highpass=f=70," + ("afftdn=nr=12:nf=-30," if clean else "") + "dynaudnorm=f=250:g=15:m=8"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(RATE), "-af", chain, "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def voices(wav, speech, count):
    """A voice for every half second of speech: [(start, end, voice)]."""
    from resemblyzer import VoiceEncoder
    from sklearn.cluster import AgglomerativeClustering
    from sklearn.metrics import silhouette_score
    # Its voice model comes inside the package, in a format torch only opens when told to.
    os.environ["TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD"] = "1"
    encoder, spots, prints = VoiceEncoder("cpu", verbose=False), [], []
    del os.environ["TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD"]
    for a, b in speech:
        for at in np.arange(a, max(a + 0.01, b - 0.4), 0.5):
            middle, half = min(at + 0.25, b), 0.8
            piece = wav[int(max(0, middle - half) * RATE): int((middle + half) * RATE)]
            if len(piece) < RATE * 0.5: continue
            spots.append((float(at), float(min(at + 0.5, b))))
            prints.append(encoder.embed_utterance(piece))
    if len(prints) < 4 or count == 1: return [(a, b, 0) for a, b in spots]
    prints = np.array(prints)
    group = lambda n: AgglomerativeClustering(n_clusters=n, metric="cosine", linkage="average").fit_predict(prints)
    if not count:
        # Guessing is much weaker than being told. Below this, one voice sounds like several.
        scores = {n: silhouette_score(prints, group(n), metric="cosine") for n in range(2, min(6, len(prints) - 1) + 1)}
        count = max(scores, key=scores.get)
        if scores[count] < 0.12: return [(a, b, 0) for a, b in spots]
    label = group(count)
    # Then each half second goes to the voice it is nearest to, looking at its neighbours too, so one odd sound doesn't change the speaker.
    for _ in range(3):
        centres = np.array([prints[label == n].mean(0) if (label == n).any() else np.zeros(prints.shape[1]) for n in range(count)])
        near = prints @ (centres / (np.linalg.norm(centres, axis=1, keepdims=True) + 1e-9)).T
        soft = near.copy()
        for i in range(len(spots)):
            for j in (i - 1, i + 1):
                if 0 <= j < len(spots) and abs(spots[j][0] - spots[i][0]) < 0.8: soft[i] += near[j] / 2
        label = soft.argmax(1)
    return [(a, b, int(n)) for (a, b), n in zip(spots, label)]


def main():
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("file"); ask.add_argument("--out", required=True)
    ask.add_argument("--speakers", type=int, default=0, help="how many people talk; guessed if left out")
    ask.add_argument("--language", help="id, en, jv, zh…; heard from the start if left out")
    ask.add_argument("--names", default="", help="names and places to expect, so they're spelled right")
    ask.add_argument("--model", default="turbo"); ask.add_argument("--models", help="where to keep the model")
    q = ask.parse_args()
    import torch, whisper
    from silero_vad import get_speech_timestamps, load_silero_vad
    torch.set_num_threads(os.cpu_count() or 1)
    began, wav, clean = time.time(), sound(q.file, False), sound(q.file, True)
    speech = [(x["start"], x["end"]) for x in get_speech_timestamps(torch.from_numpy(clean), load_silero_vad(onnx=True), return_seconds=True, min_silence_duration_ms=400, speech_pad_ms=150)]
    if not speech: sys.exit("No speech in it.")
    print(f"{len(wav) / RATE / 60:.1f} minutes, {sum(b - a for a, b in speech) / 60:.1f} of them speech", file=sys.stderr)
    who = voices(clean, speech, q.speakers)
    # Each word is its own guess from here on. Carrying text over makes Whisper repeat itself in a long recording.
    heard = whisper.load_model(q.model, "cpu", download_root=q.models).transcribe(
        wav, language=q.language, word_timestamps=True, condition_on_previous_text=False, initial_prompt=q.names or None, carry_initial_prompt=bool(q.names), hallucination_silence_threshold=2, fp16=False, verbose=None)
    spoken = lambda a, b: any(a < y + 0.3 and b > x - 0.3 for x, y in speech)
    words = [w for s in heard["segments"] for w in s.get("words", []) if spoken(w["start"], w["end"])]

    def voice(w):
        near = {}
        for a, b, n in who:
            near[n] = near.get(n, 0) + max(0, min(b, w["end"]) - max(a, w["start"]))
        if near and max(near.values()) > 0: return max(near, key=near.get)
        return min(who, key=lambda x: abs(x[0] - w["start"]))[2] if who else 0
    turns = []
    for w in words:
        n, text = voice(w), w["word"] + (" (?)" if w["probability"] < 0.35 and re.search(r"\w{3}", w["word"]) else "")
        if turns and turns[-1]["voice"] == n and w["start"] - turns[-1]["end"] < 3: turns[-1]["text"] += text; turns[-1]["end"] = w["end"]; turns[-1]["n"] += 1
        else: turns.append({"voice": n, "start": w["start"], "end": w["end"], "text": text, "n": 1})
    # One stray word inside someone else's sentence is nearly always the same person.
    tidy = []
    for i, x in enumerate(turns):
        between = 0 < i < len(turns) - 1 and tidy and tidy[-1]["voice"] == turns[i + 1]["voice"] and x["n"] == 1 and x["end"] - x["start"] < 0.5
        if tidy and (between or tidy[-1]["voice"] == x["voice"]) and x["start"] - tidy[-1]["end"] < 3: tidy[-1]["text"] += x["text"]; tidy[-1]["end"] = x["end"]
        else: tidy.append(dict(x))
    names = {}
    for x in tidy: names.setdefault(x["voice"], chr(65 + len(names)))
    lines = [f"[{int(x['start'] // 60)}:{int(x['start'] % 60):02d}] {names[x['voice']]}: {x['text'].strip()}" for x in tidy]
    with open(q.out, "w") as f: f.write("\n".join(lines) + "\n")
    print(json.dumps({"saved": q.out, "language": heard["language"], "voices": len(names), "turns": len(lines), "minutes_taken": round((time.time() - began) / 60, 1)}))


if __name__ == "__main__": main()
