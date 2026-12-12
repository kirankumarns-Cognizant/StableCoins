const { buildRelease, writeRelease, SERVICES } = require('../scripts/runtime-release.cjs');
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
const revision = 'a'.repeat(40), digest = 'sha256:' + 'b'.repeat(64);
function fake(args: string[]) {
  if (args[0] === 'sts') return { Account: '640237069320' };
  if (args[1] === 'describe-images') return { imageDetails: [{ imageDigest: digest }] };
  expect(args).toContain('imageDigest=' + digest);
  return { imageId: { imageDigest: digest }, imageScanStatus: { status: 'COMPLETE' },
    imageScanFindings: { imageScanCompletedAt: '2026-12-12T00:00:00Z', findingSeverityCounts: {} } };
}
test('pins exactly six scanned digests and safely reuses an identical local manifest', () => {
  const release = buildRelease(revision, fake); expect(Object.keys(release.images)).toEqual(SERVICES);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stablecoins-release-')); const file = path.join(dir, 'release.json');
  try {
    writeRelease(release, file); writeRelease(release, file);
    expect(() => writeRelease({ ...release, sourceRevision: 'c'.repeat(40) }, file)).toThrow('RELEASE_FILE_DIFFERS');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(release);
  } finally { fs.unlinkSync(file); fs.rmdirSync(dir); }
});
test('refuses wrong account, missing images, incomplete or mismatched scans and any findings', () => {
  for (const override of [
    (a: string[]) => a[0] === 'sts' ? { Account: 'other' } : fake(a),
    (a: string[]) => a[1] === 'describe-images' ? { imageDetails: [] } : fake(a),
    (a: string[]) => a[1] === 'describe-image-scan-findings' ? { ...fake(a), imageScanStatus: { status: 'IN_PROGRESS' } } : fake(a),
    (a: string[]) => a[1] === 'describe-image-scan-findings' ? { ...fake(a), imageId: { imageDigest: 'sha256:' + 'c'.repeat(64) } } : fake(a),
    (a: string[]) => a[1] === 'describe-image-scan-findings' ? { ...fake(a), imageScanFindings: { imageScanCompletedAt: 'now', findingSeverityCounts: { HIGH: 1 } } } : fake(a),
  ]) expect(() => buildRelease(revision, override)).toThrow();
  expect(() => buildRelease('main', fake)).toThrow('RELEASE_EXACT_REVISION_REQUIRED');
});
