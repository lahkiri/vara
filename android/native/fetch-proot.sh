#!/bin/sh
# Rebuilds android/app/src/main/jniLibs/*/lib{proot,proot-loader,proot-loader32,talloc,android-shmem}.so from Termux's
# packages, checking each package's SHA-256 against the list below (taken from Termux's signed package index).
#
# Android 10+ does not let an app run programs from its own data folder; programs packaged as lib*.so are extracted
# to the app's native library folder, where it may. So proot and its loader ship as "libraries", and talloc's
# file name and proot's reference to it are changed to fit that pattern (patchelf). Nothing else is modified.
#
# Licenses: proot GPL-2.0-or-later, talloc LGPL-3.0-or-later, libandroid-shmem BSD-3-Clause. A new version here needs
# its source and recipe in android/native/sources/ (tests/licences.test.ts compares them). See android/native/README.md.
set -eu
BASE=https://packages.termux.dev/apt/termux-main
OUT="$(cd "$(dirname "$0")/.." && pwd)/app/src/main/jniLibs"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
P=data/data/com.termux/files/usr
while read -r arch abi pkg file sha; do
  mkdir -p "$WORK/$arch/$pkg"
  curl -fsSL "$BASE/$file" -o "$WORK/$arch/$pkg.deb"
  echo "$sha  $WORK/$arch/$pkg.deb" | sha256sum -c - >/dev/null
  (cd "$WORK/$arch/$pkg" && ar x "../$pkg.deb" && tar xf data.tar.*)
  mkdir -p "$OUT/$abi"
  case "$pkg" in
    proot)
      cp "$WORK/$arch/$pkg/$P/bin/proot" "$OUT/$abi/libproot.so"
      patchelf --replace-needed libtalloc.so.2 libtalloc.so --remove-rpath "$OUT/$abi/libproot.so"
      cp "$WORK/$arch/$pkg/$P/libexec/proot/loader" "$OUT/$abi/libproot-loader.so"
      if [ -f "$WORK/$arch/$pkg/$P/libexec/proot/loader32" ]; then cp "$WORK/$arch/$pkg/$P/libexec/proot/loader32" "$OUT/$abi/libproot-loader32.so"; fi ;;
    libtalloc)
      cp "$WORK/$arch/$pkg/$P/lib/libtalloc.so.2.5.0" "$OUT/$abi/libtalloc.so"
      patchelf --set-soname libtalloc.so --remove-rpath "$OUT/$abi/libtalloc.so" ;;
    libandroid-shmem)
      cp "$WORK/$arch/$pkg/$P/lib/libandroid-shmem.so" "$OUT/$abi/libandroid-shmem.so"
      patchelf --remove-rpath "$OUT/$abi/libandroid-shmem.so" ;;
  esac
done <<'LIST'
aarch64 arm64-v8a proot pool/main/p/proot/proot_5.1.107.105_aarch64.deb da329490a50b9708d3be17357013cb3cd1c20b84c1849b51d437cb19ea2b1439
aarch64 arm64-v8a libtalloc pool/main/libt/libtalloc/libtalloc_2.5.0_aarch64.deb 556591f43bb773ad8777e1a29522640866a55f95dab71914418b94a8c58ad5a7
aarch64 arm64-v8a libandroid-shmem pool/main/liba/libandroid-shmem/libandroid-shmem_0.7_aarch64.deb 0da3a24d558b93c92bcf8d611e0826a99ff96e396b148e6cdf33b47c47c57ff6
arm armeabi-v7a proot pool/main/p/proot/proot_5.1.107.105_arm.deb 6f09d7c90c516b1d83a4260fa7cb6735d3b80bb672b2a7a94cecb2f72382d72e
arm armeabi-v7a libtalloc pool/main/libt/libtalloc/libtalloc_2.5.0_arm.deb 98ace4f1fcbb04b75e859a12b689a9ae4ac91ff8fd34ab221e5359c95ba47f52
arm armeabi-v7a libandroid-shmem pool/main/liba/libandroid-shmem/libandroid-shmem_0.7_arm.deb 5832fd11dca9be2a288dd8fbc2b2799b289c812c7a8764f1f8234c425aa64ce5
x86_64 x86_64 proot pool/main/p/proot/proot_5.1.107.105_x86_64.deb 34ffe5451db21351365202c4932b0713d668628c34aad4a04046fe2dacc9e388
x86_64 x86_64 libtalloc pool/main/libt/libtalloc/libtalloc_2.5.0_x86_64.deb b8c6d95f20075dc1f9ec6573575b2444e8d526e48e0d8d6d5cf4e071e6e06530
x86_64 x86_64 libandroid-shmem pool/main/liba/libandroid-shmem/libandroid-shmem_0.7_x86_64.deb ffa9e4c87467b158b148d0ff92dda796aa038276c2075af3269cdcdb06f25797
LIST
ls -la "$OUT"/*
