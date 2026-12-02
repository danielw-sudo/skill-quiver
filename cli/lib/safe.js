'use strict';

// Validation for names and paths that come from the (remote) skill index,
// so a tampered index cannot write or read outside the intended folders.

const BAD_SEGMENT_CHARS = /[\\/:*?"<>|\x00-\x1f]/;

// One directory or file name: no separators, no traversal, no control chars.
function isSafeSegment(s) {
  return typeof s === 'string'
    && s.length > 0 && s.length <= 128
    && s.trim() === s
    && !/^\.+$/.test(s)
    && !BAD_SEGMENT_CHARS.test(s);
}

// Index `path` field: "category/name/" — relative, forward slashes, trailing slash.
function isSafeRelDir(p) {
  if (typeof p !== 'string' || !p.endsWith('/') || p.startsWith('/')) return false;
  const segs = p.slice(0, -1).split('/');
  return segs.length >= 1 && segs.every(isSafeSegment);
}

function assertSafeSkill(skill) {
  if (!skill || !isSafeSegment(skill.name)) {
    throw new Error(`Refusing skill with unsafe name: ${JSON.stringify(skill && skill.name)}`);
  }
  if (!isSafeRelDir(skill.path)) {
    throw new Error(`Refusing skill "${skill.name}" with unsafe path: ${JSON.stringify(skill.path)}`);
  }
  return skill;
}

function assertSafeFilename(name) {
  if (!isSafeSegment(name)) throw new Error(`Refusing unsafe file name: ${JSON.stringify(name)}`);
  return name;
}

module.exports = { isSafeSegment, isSafeRelDir, assertSafeSkill, assertSafeFilename };
