import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSafePrebuildDirectory, installNativeAddonFile, validateNativeArtifactHeader} from '../scripts/package-native-addon.mjs';

function makeX64PeDll() {
  const header = Buffer.alloc(90);
  header.write('MZ', 0, 'ascii');
  header.writeUInt32LE(64, 0x3c);
  header.write('PE\0\0', 64, 'ascii');
  header.writeUInt16LE(0x8664, 68); // IMAGE_FILE_MACHINE_AMD64
  header.writeUInt16LE(240, 84); // SizeOfOptionalHeader
  header.writeUInt16LE(0x2000, 86); // IMAGE_FILE_DLL
  header.writeUInt16LE(0x20b, 88); // PE32+
  return header;
}

function makeX64ElfSharedObject() {
  const header = Buffer.alloc(64);
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  header.writeUInt16LE(3, 16); // ET_DYN
  header.writeUInt16LE(62, 18); // EM_X86_64
  return header;
}

test('native addon packager accepts an x64 PE DLL and rejects other PE targets and files', () => {
  const valid = makeX64PeDll();
  assert.equal(validateNativeArtifactHeader('pe', valid), true);

  const arm64 = Buffer.from(valid);
  arm64.writeUInt16LE(0xaa64, 68);
  assert.equal(validateNativeArtifactHeader('pe', arm64), false);

  const executable = Buffer.from(valid);
  executable.writeUInt16LE(0x0002, 86);
  assert.equal(validateNativeArtifactHeader('pe', executable), false);

  const invalidOffset = Buffer.from(valid);
  invalidOffset.writeUInt32LE(0xfffffff0, 0x3c);
  assert.equal(validateNativeArtifactHeader('pe', invalidOffset), false);
  assert.equal(validateNativeArtifactHeader('pe', Buffer.alloc(4096, 0x4d)), false);
});

test('native addon packager accepts an x64 ELF shared object and rejects other ELF targets and files', () => {
  const valid = makeX64ElfSharedObject();
  assert.equal(validateNativeArtifactHeader('elf', valid), true);

  const arm64 = Buffer.from(valid);
  arm64.writeUInt16LE(183, 18);
  assert.equal(validateNativeArtifactHeader('elf', arm64), false);

  const executable = Buffer.from(valid);
  executable.writeUInt16LE(2, 16);
  assert.equal(validateNativeArtifactHeader('elf', executable), false);

  assert.equal(validateNativeArtifactHeader('elf', Buffer.alloc(4096, 0x7f)), false);
  assert.equal(validateNativeArtifactHeader('unknown', valid), false);
});

test('native addon packager refuses a symlinked prebuild destination', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dz23-native-path-'));
  const root = path.join(temp, 'project');
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(path.join(root, 'native'), {recursive: true});
  fs.mkdirSync(outside);
  try {
    fs.symlinkSync(outside, path.join(root, 'native', 'prebuilds'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    fs.rmSync(temp, {recursive: true, force: true});
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip(`directory symlink unavailable: ${error.code}`);
    throw error;
  }
  try {
    assert.throws(() => createSafePrebuildDirectory(fs.realpathSync.native(root), 'win32-x64'), /not a real directory/);
    assert.deepEqual(fs.readdirSync(outside), [], 'no file is written outside the project');
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

test('native addon installation refuses a hard-linked destination without changing either link', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dz23-native-hardlink-'));
  const source = path.join(temp, 'source.node');
  const external = path.join(temp, 'external-file');
  const destination = path.join(temp, 'destination.node');
  fs.writeFileSync(source, 'new addon bytes');
  fs.writeFileSync(external, 'preserve external bytes');
  try {
    fs.linkSync(external, destination);
  } catch (error) {
    fs.rmSync(temp, {recursive: true, force: true});
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip(`hard links unavailable: ${error.code}`);
    throw error;
  }
  try {
    assert.throws(() => installNativeAddonFile(source, destination), /refusing to overwrite/);
    assert.equal(fs.readFileSync(destination, 'utf8'), 'preserve external bytes');
    assert.equal(fs.readFileSync(external, 'utf8'), 'preserve external bytes');
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});
