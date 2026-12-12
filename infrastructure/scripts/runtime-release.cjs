'use strict';
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const SERVICES = ['payment-service', 'compliance-quote-service', 'blockchain-service',
  'settlement-ledger-service', 'reconciliation-service', 'visa-simulator'];
function buildRelease(revision, execute = (args) => JSON.parse(execFileSync('aws',
  [...args, '--region', 'us-west-2', '--output', 'json', '--no-cli-pager'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 }))) {
  if (!/^[a-f0-9]{40}$/.test(revision || '')) throw Error('RELEASE_EXACT_REVISION_REQUIRED');
  if (execute(['sts', 'get-caller-identity']).Account !== '640237069320') throw Error('RELEASE_ACCOUNT_MISMATCH');
  const images = {};
  for (const service of SERVICES) {
    const repository = 'stablecoins-test/' + service;
    const details = execute(['ecr', 'describe-images', '--repository-name', repository, '--image-ids', 'imageTag=' + revision]).imageDetails;
    if (details?.length !== 1 || !/^sha256:[a-f0-9]{64}$/.test(details[0].imageDigest || ''))
      throw Error('RELEASE_PINNED_IMAGE_REQUIRED');
    const digest = details[0].imageDigest;
    const scan = execute(['ecr', 'describe-image-scan-findings', '--repository-name', repository, '--image-id', 'imageDigest=' + digest]);
    if (scan.imageId?.imageDigest !== digest || scan.imageScanStatus?.status !== 'COMPLETE' ||
        !scan.imageScanFindings?.imageScanCompletedAt || !scan.imageScanFindings.findingSeverityCounts)
      throw Error('RELEASE_SCAN_NOT_COMPLETE');
    if (Object.values(scan.imageScanFindings.findingSeverityCounts).some(count => typeof count !== 'number' || count !== 0))
      throw Error('RELEASE_FINDINGS_REQUIRE_REVIEW');
    images[service] = digest;
  }
  return { sourceRevision: revision, images };
}
function writeRelease(release, file) {
  if (!file) throw Error('RELEASE_OUTPUT_REQUIRED');
  try { fs.writeFileSync(file, JSON.stringify(release, null, 2) + '\n', { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) !== JSON.stringify(release))
      throw Error('RELEASE_FILE_DIFFERS_DO_NOT_OVERWRITE');
  }
}
if (require.main === module) {
  try {
    const release = buildRelease(process.argv[2]); writeRelease(release, process.argv[3]);
    console.log(JSON.stringify({ status: 'SIX_SCANNED_IMAGES_PINNED', revision: release.sourceRevision, manifest: process.argv[3] }));
  } catch (error) {
    const code = /^RELEASE_[A-Z_]+$/.test(error.message || '') ? error.message : 'RELEASE_CHECK_FAILED';
    console.error(JSON.stringify({ status: 'RELEASE_NOT_CONFIRMED', code })); process.exitCode = 1;
  }
}
module.exports = { buildRelease, writeRelease, SERVICES };
