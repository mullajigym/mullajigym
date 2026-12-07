# Mullaji Gym companion artwork provenance

Mori remains the gym companion, using the original approved Review 01 character design and the original authored animation pixels. No artwork was regenerated or retouched during cleanup.

The member app ships only:
- `companion/mori_atlas.png`: original six-state atlas, generated during the approved Stage 1 implementation.
- `companion/life/daily_atlas.png`: original daily-life atlas; the meal row is used for saved nutrition reactions.
- `companion/life/active_atlas.png`: original activity atlas; the training row is used for completed gym workouts.
- `sprite-geometry.json`: original daily/active crop coordinates, with the unused care entry removed.

Unused campsite/night backgrounds, all five extra worlds/map, the care atlas, legacy manifests and cosmetic-rendering code were removed from the active web package. Their source bytes are retained in the pre-cleanup source checkpoint recorded in `reports/MULLAJI_CLEANUP_BASELINE.json`. The original native Android artwork and source masters remain unchanged.

These images were produced with the built-in image-generation tool, using the user-approved original Mori design as reference. Original production prompts/provenance are preserved in the root reports and archived source checkpoint. No third-party game character was imported. There is no runtime image generation or remote artwork dependency.

The login/hero image provenance is in `brand/MULLAJI_LOGIN_POSTER.md`; the user-supplied reminder tone is documented in `audio/PROVENANCE.md`. Bundled font licenses remain under `fonts/`.
