#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const configPath = path.join(root, 'native/workspace-napi/package-targets.json');

function platformKey() { return `${process.platform}-${process.arch}`; }

export function validateNativeArtifactHeader(format, header) {
  if (!Buffer.isBuffer(header)) throw new TypeError('native artifact header must be a Buffer');
  if (format === 'pe') {
    if (header.length < 64 || header[0] !== 0x4d || header[1] !== 0x5a) return false;
    const peOffset = header.readUInt32LE(0x3c);
    if (peOffset < 64 || peOffset + 26 > header.length) return false;
    if (header.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') return false;
    const machine = header.readUInt16LE(peOffset + 4);
    const optionalHeaderSize = header.readUInt16LE(peOffset + 20);
    const characteristics = header.readUInt16LE(peOffset + 22);
    const optionalMagicOffset = peOffset + 24;
    return machine === 0x8664 && optionalHeaderSize >= 2
      && header.readUInt16LE(optionalMagicOffset) === 0x20b
      && (characteristics & 0x2000) !== 0;
  }
  if (format === 'elf') {
    return header.length >= 64
      && header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46
      && header[4] === 2 // ELFCLASS64
      && header[5] === 1 // little-endian
      && header.readUInt16LE(16) === 3 // ET_DYN shared object
      && header.readUInt16LE(18) === 62; // EM_X86_64
  }
  return false;
}

function readNativeHeader(sourcePath, size, format) {
  const fd = fs.openSync(sourcePath, 'r');
  try {
    const initialLength = Math.min(size, 64);
    const header = Buffer.alloc(initialLength);
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    if (bytesRead !== header.length) return Buffer.alloc(0);
    if (format !== 'pe' || header.length < 64) return header;
    const peOffset = header.readUInt32LE(0x3c);
    if (peOffset < 64 || peOffset > 1024 * 1024 || peOffset + 26 > size) return Buffer.alloc(0);
    const peHeader = Buffer.alloc(peOffset + 26);
    const peBytesRead = fs.readSync(fd, peHeader, 0, peHeader.length, 0);
    return peBytesRead === peHeader.length ? peHeader : Buffer.alloc(0);
  } finally {
    fs.closeSync(fd);
  }
}

function isWithinRoot(rootPath, candidatePath) {
  const relative = path.relative(rootPath, candidatePath);
  return relative !== '' && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

export function createSafePrebuildDirectory(rootReal, target) {
  const prebuildRoot = path.join(rootReal, 'native', 'prebuilds');
  const targetDirectory = path.join(prebuildRoot, target);
  for (const directory of [prebuildRoot, targetDirectory]) {
    try {
      const stat = fs.lstatSync(directory);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`Native addon destination directory is not a real directory: ${path.relative(rootReal, directory)}`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      fs.mkdirSync(directory);
    }
    const realDirectory = fs.realpathSync.native(directory);
    if (!isWithinRoot(rootReal, realDirectory)) {
      throw new Error('Native addon destination resolves outside the project');
    }
  }
  return targetDirectory;
}

export function installNativeAddonFile(sourcePath, destinationPath, expectedDirectory) {
  const validatedDirectory = expectedDirectory ?? fs.realpathSync.native(path.dirname(destinationPath));
  if (fs.realpathSync.native(path.dirname(destinationPath)) !== validatedDirectory) {
    throw new Error('Native addon destination directory changed after validation');
  }
  const temporaryPath = path.join(path.dirname(destinationPath), `.dz23-addon-${randomBytes(16).toString('hex')}.tmp`);
  try {
    fs.copyFileSync(sourcePath, temporaryPath, fs.constants.COPYFILE_EXCL);
    try {
      fs.linkSync(temporaryPath, destinationPath);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const sameBytes = fs.readFileSync(sourcePath).equals(fs.readFileSync(destinationPath));
      if (!sameBytes) throw new Error('Native addon destination already exists with different content; refusing to overwrite it');
    }
    if (fs.realpathSync.native(path.dirname(destinationPath)) !== validatedDirectory) {
      try { fs.unlinkSync(destinationPath); } catch {}
      throw new Error('Native addon destination directory changed during installation');
    }
  } finally {
    try { fs.unlinkSync(temporaryPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function packageNativeAddon({target = platformKey()} = {}) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const artifact = config.artifacts[target];
  if (!artifact) throw new Error(`Native addon packaging is unsupported for ${target}`);
  if (typeof artifact.buildArtifact !== 'string' || path.isAbsolute(artifact.buildArtifact)) {
    throw new Error('Native addon build artifact path must be relative to the project');
  }
  const rootReal = fs.realpathSync.native(root);
  const sourcePath = path.resolve(rootReal, artifact.buildArtifact);
  const sourceReal = fs.realpathSync.native(sourcePath);
  if (!isWithinRoot(rootReal, sourceReal)) throw new Error('Native addon build artifact resolves outside the project');
  const stat = fs.lstatSync(sourcePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 4096) throw new Error('Native addon build artifact is missing or invalid');
  const header = readNativeHeader(sourcePath, stat.size, artifact.format);
  if (!validateNativeArtifactHeader(artifact.format, header)) {
    throw new Error(`Native addon build artifact is not an x64 ${artifact.format.toUpperCase()} shared library`);
  }
  const destinationDirectory = createSafePrebuildDirectory(rootReal, target);
  const destination = path.join(destinationDirectory, 'dz23_workspace_napi.node');
  try {
    const existing = fs.lstatSync(destination);
    if (!existing.isFile() || existing.isSymbolicLink()) throw new Error('Native addon destination is not a regular file');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  installNativeAddonFile(sourcePath, destination, fs.realpathSync.native(destinationDirectory));
  console.log(`NATIVE_ADDON_PACKAGE=PASS target=${target} bytes=${stat.size} path=${path.relative(rootReal, destination).split(path.sep).join('/')}`);
  return destination;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const values = new Map();
    for (let index = 0; index < args.length; index++) {
      if (args[index] !== '--target' || !args[index + 1]) throw new Error('usage: node scripts/package-native-addon.mjs [--target <platform-arch>]');
      values.set(args[index], args[++index]);
    }
    packageNativeAddon({target: values.get('--target')});
  } catch (error) {
    console.error(`NATIVE_ADDON_PACKAGE=FAIL ${error.message}`);
    process.exitCode = 1;
  }
}
