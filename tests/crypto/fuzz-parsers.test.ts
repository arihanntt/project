import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { openContainerV2, openStegoEnvelope } from '@/lib/crypto/v2/container';
import { rsDecode } from '@/lib/stego/ecc';
import { parsePcmWav } from '@/lib/stego/techniques/audio-wav-lsb';
import { decodePngToCover } from '@/lib/stego/png-codec';
import { runForensicsInspection } from '@/lib/analysis/forensics';

describe('Parser fuzzing & malformed-input safety', () => {
  it('openContainerV2 and openStegoEnvelope reject arbitrary malformed bytes without crashing', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ minLength: 0, maxLength: 512 }), async (bytes) => {
        await expect(openContainerV2(bytes, { password: 'pw' })).rejects.toThrow();
        await expect(openStegoEnvelope(new Uint8Array(32), bytes)).rejects.toThrow();
      }),
      { numRuns: 30 }
    );
  });

  it('rsDecode, parsePcmWav, and decodePngToCover fail safely on arbitrary bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 512 }), (bytes) => {
        expect(() => rsDecode(bytes, 'low')).toThrow();
        expect(() => parsePcmWav(bytes)).toThrow();
        expect(() => decodePngToCover(bytes)).toThrow();
      }),
      { numRuns: 50 }
    );
  });

  it('runForensicsInspection never throws on arbitrary hostile inputs', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 1024 }), (bytes) => {
        const report = runForensicsInspection(bytes);
        expect(report.sizeBytes).toBe(bytes.length);
        expect(report.magic.format).toBeTypeOf('string');
      }),
      { numRuns: 50 }
    );
  });
});
