# StealthDrop CLI

Built on the exact same `lib/crypto/v2`, `lib/stego`, and `lib/analysis` core as the web app. Zero network calls.

## Commands (Node 22+)
```powershell
node --experimental-strip-types cli/stealthdrop.ts encode --cover cover.png --out stego.png --password "pw" --text "secret" --json
node --experimental-strip-types cli/stealthdrop.ts decode --in stego.png --password "pw" --json
node --experimental-strip-types cli/stealthdrop.ts analyze --in stego.png --json
node --experimental-strip-types cli/stealthdrop.ts inspect --in stego.png --json
```

Supported `--method` values: `image-keyed-lsb`, `image-adaptive-lsb`, `text-zero-width`, `audio-wav-lsb`, `doc-pdf-comment`.
