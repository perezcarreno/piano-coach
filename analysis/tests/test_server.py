import json
import threading

import pytest
from fastapi.testclient import TestClient

from piano_coach import library, pipeline, server
from piano_coach.jobs import Analysis


def write_song(folder, title="My Song"):
    folder.mkdir(parents=True)
    chart = {
        "title": title,
        "duration": 10.0,
        "tempo": 100.0,
        "beats": [0.0, 0.6],
        "division": 4,
        "notes": [{"t": 1.0, "d": 0.5, "pitch": 57, "name": "A", "hand": "left", "velocity": 70}],
        "raw_notes": [],
        "sections": [{"start": 0.0, "end": 10.0, "label": "A"}],
    }
    (folder / "song.json").write_text(json.dumps(chart))


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setattr(pipeline, "LIBRARY", tmp_path / "library")
    monkeypatch.setattr(server, "SONGS", tmp_path / "songs")
    gate = threading.Event()

    def fake_analyze(song, title, progress):
        progress.plan(["Finding the notes", "Finding the beat"])
        progress.song_lasts(100.0)
        progress.start("Finding the notes")
        gate.wait(5)
        if "broken" in song.name:
            raise RuntimeError("could not read it")
        write_song(pipeline.LIBRARY / pipeline.slugify(song.stem), title)

    analysis = Analysis(fake_analyze)
    client = TestClient(server.create_app(analysis, web=tmp_path / "no-web"))
    client.gate, client.analysis = gate, analysis
    return client


def upload(client, name):
    return client.post("/api/songs", files={"file": (name, b"audio", "audio/mpeg")})


def test_new_song_shows_as_working_then_ready(app):
    job = upload(app, "Night Drive.mp3").json()
    assert (job["id"], job["title"]) == ("night-drive", "Night Drive")
    assert job["state"] in ("queued", "working")
    assert app.get("/api/songs").json()["working"][0]["id"] == "night-drive"
    app.gate.set()
    app.analysis.wait()
    songs = app.get("/api/songs").json()
    assert songs["working"] == []
    assert [song["title"] for song in songs["ready"]] == ["Night Drive"]


def test_failed_song_keeps_its_error(app):
    app.gate.set()
    upload(app, "broken.mp3")
    app.analysis.wait()
    job = app.get("/api/songs").json()["working"][0]
    assert (job["state"], job["error"]) == ("failed", "could not read it")


def test_failed_song_can_be_tried_again_or_removed(app):
    app.gate.set()
    upload(app, "broken.mp3")
    app.analysis.wait()
    assert app.post("/api/songs/broken/analysis").json()["id"] == "broken"
    app.analysis.wait()
    assert app.delete("/api/songs/broken").json() == {"deleted": "broken"}
    assert app.get("/api/songs").json()["working"] == []
    assert app.delete("/api/songs/broken").status_code == 404


def test_detecting_again_keeps_the_title(app):
    app.gate.set()
    write_song(pipeline.LIBRARY / "my-song", title="My Song (live)")
    assert app.post("/api/songs/my-song/analysis").json()["title"] == "My Song (live)"
    assert app.post("/api/songs/nope/analysis").status_code == 404


def test_file_that_is_not_audio_is_refused(app):
    assert upload(app, "notes.txt").status_code == 415


def test_upload_name_cannot_escape_the_songs_folder(app, tmp_path):
    app.gate.set()
    upload(app, "../../evil.mp3")
    app.analysis.wait()
    assert (tmp_path / "songs" / "evil.mp3").exists()


def test_corrected_notes_replace_the_automatic_ones_until_discarded(app):
    write_song(pipeline.LIBRARY / "my-song")
    fixed = [{"t": 2.0, "d": 0.25, "pitch": 66, "hand": "right", "velocity": 90}, {"t": 0.5, "d": 0.25, "pitch": 40, "hand": "left"}]
    saved = app.put("/api/songs/my-song/notes", json=fixed).json()
    assert [(note["t"], note["pitch"], note["name"], note["hand"], note["velocity"]) for note in saved] == [
        (0.5, 40, "E", "left", 64),
        (2.0, 66, "F#", "right", 90),
    ]
    chart = app.get("/api/songs/my-song").json()
    assert chart["edited"] and len(chart["notes"]) == 2
    restored = app.delete("/api/songs/my-song/notes").json()
    assert not restored["edited"] and restored["notes"][0]["pitch"] == 57


@pytest.mark.parametrize(
    "bad",
    [
        {"t": 2.0, "d": 0.25, "pitch": 120, "hand": "left"},
        {"t": 2.0, "d": 0.25, "pitch": 60, "hand": "middle"},
        {"t": 2.0, "d": 0.0, "pitch": 60, "hand": "left"},
        {"t": 2.0, "d": 0.25, "hand": "left"},
    ],
)
def test_impossible_note_is_refused(app, bad):
    write_song(pipeline.LIBRARY / "my-song")
    assert app.put("/api/songs/my-song/notes", json=[bad]).status_code == 422
    assert not app.get("/api/songs/my-song").json()["edited"]


def test_unknown_song_is_not_found(app):
    assert app.get("/api/songs/nope").status_code == 404
    assert app.get("/api/songs/..%2Fsongs").status_code == 404
    assert app.get("/api/songs/nope/audio").status_code == 404


def test_deleting_a_song_removes_it(app):
    write_song(pipeline.LIBRARY / "my-song")
    assert app.delete("/api/songs/my-song").json() == {"deleted": "my-song"}
    assert app.get("/api/songs").json()["ready"] == []


def test_full_speed_audio_is_the_stored_mix_and_odd_speeds_are_refused(app):
    write_song(pipeline.LIBRARY / "my-song")
    (pipeline.LIBRARY / "my-song" / "stems.flac").write_bytes(b"flac")
    assert app.get("/api/songs/my-song/audio").content == b"flac"
    assert app.get("/api/songs/my-song/audio?speed=33").status_code == 422


def test_slowing_stretches_all_channels_together():
    command = library.stretch_command("in.flac", "out.flac", 75)
    assert "rubberband=tempo=0.75:channels=together" in command


def test_the_page_is_checked_for_a_newer_build_on_every_visit(tmp_path):
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<html></html>")
    client = TestClient(server.create_app(Analysis(lambda *_, **__: None), web=web))
    assert client.get("/").headers["cache-control"] == "no-cache"


def test_working_song_reports_its_step_and_how_long_is_left(app):
    upload(app, "Night Drive.mp3")
    for _ in range(200):
        job = app.get("/api/songs").json()["working"][0]
        if job["state"] == "working" and job["step"]:
            break
    assert (job["stage"], job["step"], job["steps"]) == ("Finding the notes", 1, 2)
    assert job["remaining"] > 0 and 0 <= job["progress"] < 1 and not job["slow"]
    app.gate.set()
    app.analysis.wait()
