#!/usr/bin/env node
// StealthDrop Secure CLI (G1) — offline, zero network calls, uses same core as web app.
import fs from 'node:fs';
import { getTechnique } from '../lib/stego/registry';
import { decodePngToCover, encodeCoverToPng } from '../lib/stego/png-codec';
import { runStegoSelfTest } from '../lib/analysis/steganalysis';
import { runForensicsInspection } from '../lib/analysis/forensics';
import type { EccLevel } from '../lib/stego/ecc';
import type { StegoCover } from '../lib/stego/types';

function parseFlags(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function loadCover(path: string, method: string): StegoCover {
  if (method.startsWith('text-')) {
    return { kind: 'text', text: fs.readFileSync(path, 'utf8') };
  }
  const bytes = new Uint8Array(fs.readFileSync(path));
  if (method.startsWith('audio-')) {
    return { kind: 'audio', wavBytes: bytes };
  }
  if (method.startsWith('doc-')) {
    return { kind: 'document', pdfBytes: bytes };
  }
  return decodePngToCover(bytes);
}

function saveCover(path: string, cover: StegoCover): void {
  if (cover.kind === 'text') fs.writeFileSync(path, cover.text, 'utf8');
  else if (cover.kind === 'audio') fs.writeFileSync(path, cover.wavBytes);
  else if (cover.kind === 'document') fs.writeFileSync(path, cover.pdfBytes);
  else fs.writeFileSync(path, encodeCoverToPng(cover));
}

export async function runCli(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const { flags } = parseFlags(rest);
  const asJson = Boolean(flags.json);

  const print = (obj: unknown) => {
    console.log(asJson ? JSON.stringify(obj, null, 2) : obj);
  };

  try {
    if (cmd === 'encode') {
      const method = String(flags.method || 'image-keyed-lsb');
      const coverPath = String(flags.cover || '');
      const outPath = String(flags.out || '');
      const password = String(flags.password || '');
      const ecc = (flags.ecc ? String(flags.ecc) : 'low') as EccLevel;
      const payloadBytes = flags.text
        ? new TextEncoder().encode(String(flags.text))
        : new Uint8Array(fs.readFileSync(String(flags.in || '')));

      if (!coverPath || !outPath || !password) {
        throw new Error('Usage: stealthdrop encode --cover <file> --out <file> --password <pw> [--text <str> | --in <file>] [--method <id>] [--ecc none|low|high] [--json]');
      }

      const tech = getTechnique(method);
      const cover = loadCover(coverPath, method);
      const { stego, metrics } = await tech.embed(cover, payloadBytes, {
        passwords: password,
        ecc,
      });
      saveCover(outPath, stego);
      print({ ok: true, method, out: outPath, metrics });
      return 0;
    }

    if (cmd === 'decode') {
      const method = String(flags.method || 'image-keyed-lsb');
      const inPath = String(flags.in || '');
      const password = String(flags.password || '');
      const ecc = (flags.ecc ? String(flags.ecc) : 'low') as EccLevel;

      if (!inPath || !password) {
        throw new Error('Usage: stealthdrop decode --in <file> --password <pw> [--out <file>] [--method <id>] [--ecc none|low|high] [--json]');
      }

      const tech = getTechnique(method);
      const stego = loadCover(inPath, method);
      const plaintext = await tech.extract(stego, { passwords: password, ecc });
      if (flags.out) {
        fs.writeFileSync(String(flags.out), plaintext);
        print({ ok: true, out: String(flags.out), bytes: plaintext.length });
      } else {
        print({ ok: true, text: new TextDecoder().decode(plaintext), bytes: plaintext.length });
      }
      return 0;
    }

    if (cmd === 'analyze') {
      const inPath = String(flags.in || '');
      if (!inPath) throw new Error('Usage: stealthdrop analyze --in <png> [--json]');
      const cover = decodePngToCover(new Uint8Array(fs.readFileSync(inPath)));
      const report = runStegoSelfTest(cover);
      print(report);
      return 0;
    }

    if (cmd === 'inspect') {
      const inPath = String(flags.in || '');
      if (!inPath) throw new Error('Usage: stealthdrop inspect --in <file> [--json]');
      const bytes = new Uint8Array(fs.readFileSync(inPath));
      const report = runForensicsInspection(bytes);
      print(report);
      return 0;
    }

    console.error('Commands: encode | decode | analyze | inspect');
    return 2;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (asJson) console.error(JSON.stringify({ ok: false, error: message }));
    else console.error(`Error: ${message}`);
    return 1;
  }
}

const isDirect =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, '/').endsWith('cli/stealthdrop.ts');
if (isDirect) {
  runCli(process.argv.slice(2)).then((code) => process.exit(code));
}
