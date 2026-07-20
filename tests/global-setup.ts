import fs from 'node:fs';
import https from 'node:https';
import type { FullConfig } from '@playwright/test';

const sourceUrl = 'https://dldata-public.s3.us-east-2.amazonaws.com/2086-149220-0033.wav';
const output = '/tmp/parakeet-e2e-long.wav';

function download(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    https.get(url, (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        download(response.headers.location).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error(`audio fixture download failed: ${response.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    }).on('error', reject);
  });
}

export default async function globalSetup(_config: FullConfig) {
  if (fs.existsSync(output)) return;
  try {
    const source = await download(sourceUrl);
    // The public fixture is PCM WAV. Repeat its data section to exercise
    // multiple speech/silence boundaries without committing a recording.
    const dataMarker = source.indexOf(Buffer.from('data'));
    if (dataMarker < 0) throw new Error('fixture is not a WAV file');
    const dataStart = dataMarker + 8;
    const pcm = source.subarray(dataStart);
    const repeated = Buffer.concat([pcm, pcm, pcm, pcm]);
    const header = Buffer.from(source.subarray(0, dataStart));
    header.writeUInt32LE(36 + repeated.length, 4);
    header.writeUInt32LE(repeated.length, dataMarker + 4);
    fs.writeFileSync(output, Buffer.concat([header, repeated]));
  } catch (error) {
    // Basic UI tests remain useful offline. The long-stream test will report
    // a clear skip when the runtime fixture cannot be downloaded.
    console.warn(`Could not prepare long audio fixture: ${error}`);
  }
}
