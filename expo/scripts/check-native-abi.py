#!/usr/bin/env python3
"""Fail if any Mach-O in an .app/.ipa has non-weak @rpath undefined symbols
missing from the referenced framework (TF15–17 dyld abort class).

Static-linked apps (no Frameworks/*.framework, or no broken @rpath binds) PASS.
"""
from __future__ import annotations

import os
import plistlib
import struct
import sys
import tempfile
import zipfile

MH_MAGIC_64, MH_CIGAM_64 = 0xFEEDFACF, 0xCFFAEDFE
FAT_MAGIC, FAT_CIGAM = 0xCAFEBABE, 0xBEBAFECA
LC_SYMTAB, LC_LOAD_DYLIB, LC_LOAD_WEAK_DYLIB, LC_REEXPORT_DYLIB = 0x2, 0xC, 0x18, 0x1F
N_UNDF, N_EXT, N_TYPE = 0x0, 0x1, 0x0E
N_WEAK_REF = 0x0040
MH_TWOLEVEL = 0x80
ORD_DYNAMIC, ORD_EXECUTABLE = 0xFE, 0xFF


def u32(b, off, swap):
    return struct.unpack_from(">I" if swap else "<I", b, off)[0]


def u16(b, off, swap):
    return struct.unpack_from(">H" if swap else "<H", b, off)[0]


def machos(data: bytes):
    """Yield (offset, size, swap) for each arm64/x86_64 thin slice."""
    if len(data) < 8:
        return
    magic = struct.unpack_from(">I", data, 0)[0]
    if magic in (FAT_MAGIC, FAT_CIGAM):
        swap = magic == FAT_CIGAM
        nfat = u32(data, 4, swap)
        for i in range(nfat):
            off = 8 + i * 20
            cputype = u32(data, off, swap)
            offset = u32(data, off + 8, swap)
            size = u32(data, off + 12, swap)
            if cputype in (0x0100000C, 0x01000007, 0xC, 0x7):  # ARM64 / X86_64 (+ abi64)
                yield offset, size, False  # thin header has own endian
        return
    if magic in (MH_MAGIC_64, MH_CIGAM_64):
        yield 0, len(data), magic == MH_CIGAM_64


def parse_slice(data: bytes, base: int, size: int):
    """Return (dylibs[1-based], exports:set, undefs:[(name, ordinal)])."""
    blob = data[base : base + size]
    if len(blob) < 32:
        return [], set(), []
    magic = struct.unpack_from("<I", blob, 0)[0]
    swap = magic == MH_CIGAM_64
    if magic not in (MH_MAGIC_64, MH_CIGAM_64):
        return [], set(), []
    flags = u32(blob, 24, swap)
    ncmds = u32(blob, 16, swap)
    if not (flags & MH_TWOLEVEL):
        return [], set(), []
    dylibs = []
    symoff = nsyms = stroff = strsize = 0
    off = 32
    for _ in range(ncmds):
        cmd, cmdsize = u32(blob, off, swap), u32(blob, off + 4, swap)
        if cmd in (LC_LOAD_DYLIB, LC_LOAD_WEAK_DYLIB, LC_REEXPORT_DYLIB):
            name_off = u32(blob, off + 8, swap)
            end = blob.find(b"\0", off + name_off)
            dylibs.append(blob[off + name_off : end].decode("utf-8", "replace"))
        elif cmd == LC_SYMTAB:
            symoff, nsyms, stroff, strsize = (
                u32(blob, off + 8, swap),
                u32(blob, off + 12, swap),
                u32(blob, off + 16, swap),
                u32(blob, off + 20, swap),
            )
        off += cmdsize
    exports, undefs = set(), []
    if not nsyms or stroff + strsize > len(blob):
        return dylibs, exports, undefs
    for i in range(nsyms):
        so = symoff + i * 16
        if so + 16 > len(blob):
            break
        n_strx = u32(blob, so, swap)
        n_type = blob[so + 4]
        n_desc = u16(blob, so + 6, swap)
        if n_strx >= strsize:
            continue
        end = blob.find(b"\0", stroff + n_strx)
        name = blob[stroff + n_strx : end].decode("utf-8", "replace")
        if not name or name.startswith("b."):
            continue
        if (n_type & N_TYPE) == N_UNDF and (n_type & N_EXT):
            if n_desc & N_WEAK_REF:
                continue
            ordinal = (n_desc >> 8) & 0xFF
            if ordinal in (0, ORD_DYNAMIC, ORD_EXECUTABLE):
                continue
            undefs.append((name, ordinal))
        elif n_type & N_EXT:
            exports.add(name)
    return dylibs, exports, undefs


def binaries(app: str):
    out = []
    main = os.path.join(app, os.path.basename(app).replace(".app", ""))
    if os.path.isfile(main):
        out.append(main)
    fw = os.path.join(app, "Frameworks")
    if os.path.isdir(fw):
        for name in os.listdir(fw):
            if not name.endswith(".framework"):
                continue
            bin_path = os.path.join(fw, name, name[: -len(".framework")])
            if os.path.isfile(bin_path):
                out.append(bin_path)
    return out


def resolve_app(target: str, tmp: str) -> str:
    if target.endswith(".ipa"):
        with zipfile.ZipFile(target) as z:
            z.extractall(tmp)
        for root, dirs, _ in os.walk(tmp):
            for d in dirs:
                if d.endswith(".app"):
                    return os.path.join(root, d)
        raise SystemExit(f"check-native-abi FAIL: no .app in {target}")
    if os.path.isdir(target):
        return target
    raise SystemExit(f"check-native-abi FAIL: not an .app or .ipa: {target}")


def check_app(app: str) -> int:
    by_path = {}
    for path in binaries(app):
        data = open(path, "rb").read()
        exports_all = set()
        # Prefer arm64 slice exports when fat.
        for offset, size, _ in machos(data) or [(0, len(data), False)]:
            dylibs, exports, undefs = parse_slice(data, offset, size)
            exports_all |= exports
            by_path[path] = (dylibs, exports_all, undefs, data)
            break  # first thin/fat arm slice is enough for TF arm64 IPAs
        else:
            by_path[path] = ([], set(), [], data)

    # Index framework basename → exports
    fw_exports = {}
    for path, (dylibs, exports, undefs, _) in by_path.items():
        base = os.path.basename(path)
        fw_exports[base] = exports
        # Also key by framework file name when path ends with .framework/Name
        parent = os.path.basename(os.path.dirname(path))
        if parent.endswith(".framework"):
            fw_exports[parent[: -len(".framework")]] = exports

    missing = []
    for path, (dylibs, exports, undefs, data) in by_path.items():
        # Re-parse all slices for undefs (arm64 primary)
        for offset, size, _ in machos(data) or [(0, len(data), False)]:
            dylibs, _, undefs = parse_slice(data, offset, size)
            for name, ordinal in undefs:
                if ordinal < 1 or ordinal > len(dylibs):
                    continue
                lib = dylibs[ordinal - 1]
                if not lib.startswith("@rpath/"):
                    continue
                # @rpath/Foo.framework/Foo → Foo
                leaf = lib.split("/")[-1]
                target_exports = fw_exports.get(leaf)
                if target_exports is None:
                    # Referenced framework not present in the app bundle (e.g. system) — skip.
                    continue
                if name not in target_exports:
                    missing.append((os.path.basename(path), leaf, name))
            break

    if missing:
        print(f"check-native-abi FAIL: {len(missing)} missing @rpath symbol(s)", file=sys.stderr)
        for src, dst, sym in missing[:20]:
            print(f"  {src} → {dst}: {sym}", file=sys.stderr)
        if len(missing) > 20:
            print(f"  … +{len(missing) - 20} more", file=sys.stderr)
        return 1
    nfw = sum(1 for p in by_path if ".framework/" in p.replace(os.sep, "/"))
    print(f"check-native-abi PASS app={os.path.basename(app)} binaries={len(by_path)} frameworks={nfw} missing=0")
    return 0



def check_update_channel(app: str) -> int:
    """Fail a device build whose Expo.plist has no production expo-channel-name.

    iOS 1.0.3-1.0.5 local archives shipped without EXUpdatesRequestHeaders, so EAS Update
    rejected their update checks (HTTP 400). Simulator apps are skipped: gates pin their
    EXUpdatesURL to one update and do not use the channel.
    """
    info_path = os.path.join(app, "Info.plist")
    try:
        with open(info_path, "rb") as f:
            platform = plistlib.load(f).get("DTPlatformName", "")
    except Exception:
        platform = ""
    if platform == "iphonesimulator":
        print("update-channel SKIP simulator app")
        return 0
    expo_plist = os.path.join(app, "Expo.plist")
    if not os.path.isfile(expo_plist):
        print("update-channel SKIP no Expo.plist (not an expo-updates app)")
        return 0
    with open(expo_plist, "rb") as f:
        headers = plistlib.load(f).get("EXUpdatesRequestHeaders") or {}
    if headers.get("expo-channel-name") == "production":
        print("update-channel PASS expo-channel-name=production")
        return 0
    print(
        "update-channel FAIL: Expo.plist has no expo-channel-name=production. "
        "This build cannot download OTA updates. Run: node scripts/ensure-ios-update-channel.mjs "
        "after expo prebuild, then rebuild.",
        file=sys.stderr,
    )
    return 1

def main():
    if len(sys.argv) != 2:
        print("usage: check-native-abi.py <ZenMessage.app|build.ipa>", file=sys.stderr)
        return 2
    target = sys.argv[1]
    with tempfile.TemporaryDirectory() as tmp:
        try:
            app = resolve_app(target, tmp)
        except SystemExit as e:
            print(e, file=sys.stderr)
            return 1
        abi = check_app(app)
        channel = check_update_channel(app)
        return 1 if abi or channel else 0


if __name__ == "__main__":
    sys.exit(main())
